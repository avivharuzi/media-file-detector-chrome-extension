import { parseImageSize } from './probe-media';

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(
    parts.flatMap((p) =>
      typeof p === 'string' ? Array.from(p, (c) => c.charCodeAt(0)) : p
    )
  );
const pad = (data: Uint8Array, length = 64) => {
  const out = new Uint8Array(Math.max(length, data.length));
  out.set(data);
  return out;
};
const be32 = (n: number) => [
  (n >>> 24) & 255,
  (n >>> 16) & 255,
  (n >>> 8) & 255,
  n & 255,
];
const be16 = (n: number) => [(n >> 8) & 255, n & 255];
const le16 = (n: number) => [n & 255, (n >> 8) & 255];
const le24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
const le32 = (n: number) => [...le16(n & 0xffff), ...le16(n >>> 16)];

describe('parseImageSize', () => {
  it('reads PNG', () => {
    const png = bytes(
      [0x89],
      'PNG',
      [13, 10, 26, 10],
      be32(13),
      'IHDR',
      be32(1620),
      be32(1080)
    );
    expect(parseImageSize(pad(png))).toEqual({ width: 1620, height: 1080 });
  });

  it('reads GIF', () => {
    expect(parseImageSize(pad(bytes('GIF89a', le16(320), le16(240))))).toEqual({
      width: 320,
      height: 240,
    });
  });

  it('reads JPEG, skipping APP segments before the frame header', () => {
    const app1 = [0xff, 0xe1, ...be16(2 + 100), ...new Array(100).fill(0)];
    const sof = [0xff, 0xc2, ...be16(17), 8, ...be16(600), ...be16(800), 3];
    const jpeg = bytes([0xff, 0xd8], app1, sof);

    expect(parseImageSize(pad(jpeg, jpeg.length + 16))).toEqual({
      width: 800,
      height: 600,
    });
  });

  it('asks for more JPEG data when the frame header is further in', () => {
    const app1 = [0xff, 0xe1, ...be16(2 + 5000)];
    expect(parseImageSize(pad(bytes([0xff, 0xd8], app1), 200))).toBe(
      'need-more'
    );
  });

  it('reads WebP (lossy, lossless and extended)', () => {
    const lossy = bytes(
      'RIFF',
      le32(0),
      'WEBP',
      'VP8 ',
      le32(0),
      [0, 0, 0, 0x9d, 0x01, 0x2a],
      le16(1200),
      le16(900)
    );
    expect(parseImageSize(pad(lossy))).toEqual({ width: 1200, height: 900 });

    // Lossless: 14-bit width-1 and height-1 packed after the 0x2f signature.
    const w = 1000 - 1;
    const h = 500 - 1;
    const packed = w | (h << 14);
    const lossless = bytes(
      'RIFF',
      le32(0),
      'WEBP',
      'VP8L',
      le32(0),
      [0x2f],
      le32(packed)
    );
    expect(parseImageSize(pad(lossless))).toEqual({ width: 1000, height: 500 });

    const extended = bytes(
      'RIFF',
      le32(0),
      'WEBP',
      'VP8X',
      le32(10),
      [0, 0, 0, 0],
      le24(2047),
      le24(1023)
    );
    expect(parseImageSize(pad(extended))).toEqual({
      width: 2048,
      height: 1024,
    });
  });

  it('reads BMP (including bottom-up negative height)', () => {
    const bmp = bytes('BM', new Array(16).fill(0), le32(640), le32(-480 >>> 0));
    expect(parseImageSize(pad(bmp))).toEqual({ width: 640, height: 480 });
  });

  it('reads AVIF, taking the largest ispe box', () => {
    const avif = bytes(
      be32(24),
      'ftypavif',
      new Array(12).fill(0),
      be32(20),
      'ispe',
      [0, 0, 0, 0],
      be32(512),
      be32(512),
      be32(20),
      'ispe',
      [0, 0, 0, 0],
      be32(4032),
      be32(3024)
    );
    expect(parseImageSize(pad(avif))).toEqual({ width: 4032, height: 3024 });
  });

  it("doesn't recognise HTML or SVG", () => {
    expect(parseImageSize(pad(bytes('<!DOCTYPE html><html>')))).toBe('unknown');
    expect(
      parseImageSize(pad(bytes('<svg xmlns="http://www.w3.org/2000/svg">')))
    ).toBe('unknown');
  });
});
