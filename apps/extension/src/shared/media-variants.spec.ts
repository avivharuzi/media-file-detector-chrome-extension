import { MediaFile } from './media-file';
import {
  buildCandidates,
  getOriginalCandidates,
  getUrlsToMeasure,
  resolveFiles,
} from './media-variants';

const SHOP =
  'https://stevemadden.co.il/cdn/shop/files/STEVEMADDEN_MENS_NICO_BLACK_02';

const image = (src: string, width?: number, height?: number): MediaFile =>
  width && height
    ? { type: 'image', src, width, height }
    : { type: 'image', src };

describe('getOriginalCandidates', () => {
  it('guesses the Shopify original, with and without the query', () => {
    expect(getOriginalCandidates(`${SHOP}_grande.jpg?v=1796067855`)).toEqual(
      expect.arrayContaining([
        `${SHOP}_grande.jpg`,
        `${SHOP}.jpg?v=1796067855`,
        `${SHOP}.jpg`,
      ])
    );
  });

  it('only strips Shopify size words on Shopify URLs', () => {
    expect(
      getOriginalCandidates('https://example.com/img/sunset_large.jpg')
    ).toEqual([]);
  });

  it('strips WordPress -WxH suffixes', () => {
    expect(
      getOriginalCandidates(
        'https://blog.test/wp-content/uploads/cat-300x200.jpg'
      )
    ).toEqual(['https://blog.test/wp-content/uploads/cat.jpg']);
  });

  it('drops size params but keeps others, and tries no query at all', () => {
    expect(
      getOriginalCandidates('https://cdn.test/a.jpg?w=400&q=80&id=7')
    ).toEqual(['https://cdn.test/a.jpg?id=7', 'https://cdn.test/a.jpg']);
  });

  it('has nothing to guess for a plain URL', () => {
    expect(getOriginalCandidates('https://x.test/a.jpg')).toEqual([]);
    expect(getOriginalCandidates('data:image/png;base64,AAAA')).toEqual([]);
  });
});

describe('resolveFiles', () => {
  const pageFiles: MediaFile[] = [
    image(`${SHOP}_grande.jpg?v=1`),
    image(`${SHOP}_480x.jpg?v=1`),
    image(`${SHOP}_1200x.jpg?v=1`),
    image(`${SHOP}_480x.jpg?v=1`), // exact duplicate
    { type: 'video', src: 'https://x.test/clip.mp4' },
  ];

  it('keeps every distinct page URL, merging only identical ones', () => {
    const files = resolveFiles(buildCandidates(pageFiles), {});

    expect(files.map((f) => f.src)).toEqual([
      `${SHOP}_grande.jpg?v=1`,
      `${SHOP}_480x.jpg?v=1`,
      `${SHOP}_1200x.jpg?v=1`,
      'https://x.test/clip.mp4',
    ]);
    expect(files[0]?.width).toBeUndefined();
  });

  it('probes every URL, page URLs before guesses', () => {
    const urls = getUrlsToMeasure(buildCandidates(pageFiles), {
      [`${SHOP}_480x.jpg?v=1`]: { width: 480, height: 480 },
    });

    expect(urls.slice(0, 3)).toEqual([
      `${SHOP}_grande.jpg?v=1`,
      `${SHOP}_1200x.jpg?v=1`,
      'https://x.test/clip.mp4',
    ]);
    expect(urls).toContain(`${SHOP}.jpg`);
    expect(urls).not.toContain(`${SHOP}_480x.jpg?v=1`);
  });

  it('marks captured files, but not guesses made from them', () => {
    const files = resolveFiles(
      buildCandidates([
        image(`${SHOP}_480x.jpg`),
        { ...image(`${SHOP}.jpg`), captured: true },
        { ...image('https://x.test/gone.jpg?w=100'), captured: true },
      ]),
      {
        'https://x.test/gone.jpg?w=100': { width: 100, height: 100 },
        'https://x.test/gone.jpg': { width: 900, height: 900 },
      }
    );

    expect(files.map((f) => [f.src, f.generated, !!f.captured])).toEqual([
      [`${SHOP}_480x.jpg`, false, false],
      [`${SHOP}.jpg`, false, true],
      ['https://x.test/gone.jpg?w=100', false, true],
      ['https://x.test/gone.jpg', true, false],
    ]);
  });

  it('adds the probed file size', () => {
    const [img, video] = resolveFiles(
      buildCandidates([
        image('https://x.test/a.jpg'),
        { type: 'video', src: 'https://x.test/v.mp4' },
      ]),
      {
        'https://x.test/a.jpg': { width: 10, height: 10, bytes: 1234 },
        'https://x.test/v.mp4': { bytes: 999 },
      }
    );

    expect(img).toMatchObject({ width: 10, bytes: 1234 });
    expect(video).toMatchObject({ type: 'video', bytes: 999 });
    expect(video?.width).toBeUndefined();
  });

  it('shows each URL with its own measured size and adds larger guesses once', () => {
    const files = resolveFiles(buildCandidates(pageFiles), {
      [`${SHOP}_grande.jpg?v=1`]: { width: 600, height: 600 },
      [`${SHOP}_480x.jpg?v=1`]: { width: 480, height: 480 },
      [`${SHOP}_1200x.jpg?v=1`]: { width: 1200, height: 1200 },
      // Guesses: originals load at 2000 (with and without ?v), the
      // query-less page sizes load at the same size as their page URL.
      [`${SHOP}.jpg?v=1`]: { width: 2000, height: 2000 },
      [`${SHOP}.jpg`]: { width: 2000, height: 2000 },
      [`${SHOP}_grande.jpg`]: { width: 600, height: 600 },
      [`${SHOP}_480x.jpg`]: { width: 480, height: 480 },
      [`${SHOP}_1200x.jpg`]: null,
    });

    expect(files.map((f) => [f.src, f.width, f.generated])).toEqual([
      [`${SHOP}_grande.jpg?v=1`, 600, false],
      [`${SHOP}.jpg?v=1`, 2000, true],
      [`${SHOP}_480x.jpg?v=1`, 480, false],
      [`${SHOP}_1200x.jpg?v=1`, 1200, false],
      ['https://x.test/clip.mp4', undefined, false],
    ]);
  });

  it('waits for the page URL to be measured before showing a guess', () => {
    const candidates = buildCandidates([image('https://cdn.test/a.jpg?w=300')]);

    expect(
      resolveFiles(candidates, {
        'https://cdn.test/a.jpg': { width: 900, height: 600 },
      }).map((f) => f.src)
    ).toEqual(['https://cdn.test/a.jpg?w=300']);

    expect(
      resolveFiles(candidates, {
        'https://cdn.test/a.jpg?w=300': { width: 300, height: 200 },
        'https://cdn.test/a.jpg': { width: 900, height: 600 },
      }).map((f) => [f.src, f.width])
    ).toEqual([
      ['https://cdn.test/a.jpg?w=300', 300],
      ['https://cdn.test/a.jpg', 900],
    ]);
  });

  it('keeps page URLs that fail to load, so the card shows a placeholder', () => {
    const files = resolveFiles(
      buildCandidates([image('https://x.test/a.jpg')]),
      {
        'https://x.test/a.jpg': null,
      }
    );

    expect(files).toEqual([
      {
        type: 'image',
        src: 'https://x.test/a.jpg',
        key: 'https://x.test/a.jpg',
        generated: false,
      },
    ]);
  });

  it('trusts sizes the page reported for an exact URL', () => {
    const candidates = buildCandidates([
      image('https://x.test/a.jpg', 800, 600),
    ]);

    expect(resolveFiles(candidates, {})[0]).toMatchObject({
      width: 800,
      height: 600,
    });
    // A probe without a pixel size (only bytes) doesn't override it.
    expect(
      resolveFiles(candidates, { 'https://x.test/a.jpg': { bytes: 5 } })[0]
    ).toMatchObject({ width: 800, height: 600, bytes: 5 });
  });

  it('a page URL that was also guessed counts as a page URL', () => {
    const files = resolveFiles(
      buildCandidates([image(`${SHOP}_grande.jpg`), image(`${SHOP}.jpg`)]),
      {}
    );

    expect(files.map((f) => [f.src, f.generated])).toEqual([
      [`${SHOP}_grande.jpg`, false],
      [`${SHOP}.jpg`, false],
    ]);
  });
});
