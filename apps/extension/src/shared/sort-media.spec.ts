import { DetectedFile } from './media-variants';
import { formatBytes, sortMedia } from './sort-media';

const file = (name: string, width?: number, bytes?: number): DetectedFile => {
  const f: DetectedFile = {
    type: 'image',
    src: `https://x.test/${name}`,
    key: name,
    generated: false,
  };

  if (width) {
    f.width = width;
    f.height = width;
  }

  if (bytes) {
    f.bytes = bytes;
  }

  return f;
};

const names = (files: DetectedFile[]) => files.map((f) => f.key);

describe('sortMedia', () => {
  const files = [
    file('b10.jpg', 600, 3000),
    file('a.jpg', undefined, 9000),
    file('b2.jpg', 1200),
    file('C.jpg', 300, 100),
  ];

  it('keeps page order by default', () => {
    expect(names(sortMedia(files, 'default'))).toEqual([
      'b10.jpg',
      'a.jpg',
      'b2.jpg',
      'C.jpg',
    ]);
  });

  it('sorts by resolution, unknown sizes last either way', () => {
    expect(names(sortMedia(files, 'resolution-desc'))).toEqual([
      'b2.jpg',
      'b10.jpg',
      'C.jpg',
      'a.jpg',
    ]);
    expect(names(sortMedia(files, 'resolution-asc'))).toEqual([
      'C.jpg',
      'b10.jpg',
      'b2.jpg',
      'a.jpg',
    ]);
  });

  it('sorts by file size, unknown last either way', () => {
    expect(names(sortMedia(files, 'size-desc'))).toEqual([
      'a.jpg',
      'b10.jpg',
      'C.jpg',
      'b2.jpg',
    ]);
    expect(names(sortMedia(files, 'size-asc'))).toEqual([
      'C.jpg',
      'b10.jpg',
      'a.jpg',
      'b2.jpg',
    ]);
  });

  it('sorts names naturally and case-insensitively', () => {
    expect(names(sortMedia(files, 'name-asc'))).toEqual([
      'a.jpg',
      'b2.jpg',
      'b10.jpg',
      'C.jpg',
    ]);
    expect(names(sortMedia(files, 'name-desc'))).toEqual([
      'C.jpg',
      'b10.jpg',
      'b2.jpg',
      'a.jpg',
    ]);
  });

  it("doesn't change the input array", () => {
    const copy = [...files];
    sortMedia(files, 'name-desc');
    expect(files).toEqual(copy);
  });
});

describe('formatBytes', () => {
  it('formats readable sizes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(250 * 1024)).toBe('250 KB');
    expect(formatBytes(3.2 * 1024 * 1024)).toBe('3.2 MB');
  });
});
