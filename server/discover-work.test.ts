import assert from 'node:assert/strict';
import { test } from 'node:test';
import { discoverReferences } from './discover.ts';

const board = { title: 'Board' };

test('sparse searches keep their preset and share equal provider queries', async (t) => {
  const requests: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (source: string) => {
    const url = new URL(source);
    requests.push(url);
    return Response.json({ results: [], query: { pages: {} } });
  });
  await discoverReferences(board, {
    sourcePreset: 'openverse',
    customAngles: [{ query: 'linen texture' }, { query: 'Linen  texture' }]
  });
  assert.deepEqual(requests.map((url) => url.hostname).sort(), [
    'api.openverse.org',
    'commons.wikimedia.org'
  ]);

  requests.length = 0;
  await discoverReferences(board, {
    sourcePreset: 'cosmos',
    customAngles: [{ query: 'warm linen texture samples' }]
  });
  assert.deepEqual(
    requests.map((url) => url.hostname),
    ['www.cosmos.so', 'www.cosmos.so']
  );
  assert.notEqual(requests[0].href, requests[1].href);

  requests.length = 0;
  await discoverReferences(board, {
    sourcePreset: 'editorial',
    customAngles: [{ query: 'warm linen fabric collage' }]
  });
  const openverse = requests.filter((url) => url.hostname === 'api.openverse.org');
  assert.deepEqual(
    openverse.map((url) => url.searchParams.get('q')),
    ['warm linen fabric collage', 'warm linen fabric editorial']
  );
});

test('default search samples at most 18 unique thumbnails and covers each angle', async (t) => {
  const downloads: string[] = [];
  const angles = ['linen', 'paper', 'stone'];
  const excluded = 'https://fixture.example/linen/0.png';
  t.mock.method(globalThis, 'fetch', async (source: string) => {
    const url = new URL(source);
    if (url.hostname === 'fixture.example') {
      downloads.push(url.href);
      return new Response(null, { status: 404 });
    }
    const query = url.searchParams.get('q');
    const results =
      url.hostname === 'api.openverse.org'
        ? Array.from({ length: 12 }, (_, index) => ({
            url: `https://fixture.example/${query}/${index}.png`,
            title: `${query} ${index}`,
            width: query === 'paper' ? 800 : 640,
            height: query === 'paper' ? 600 : 480
          }))
        : [];
    return Response.json({ results, query: { pages: {} } });
  });
  const result = await discoverReferences(board, {
    sourcePreset: 'openverse',
    customAngles: angles.map((query) => ({ id: query, query })),
    excludeUrls: [excluded]
  });
  assert.equal(downloads.length, 18);
  assert.equal(new Set(downloads).size, 18);
  assert.ok(!downloads.includes(excluded));
  assert.equal(result.candidates.length, 12);
  assert.deepEqual(new Set(result.candidates.map((item) => item.angleId)), new Set(angles));
  assert.equal(result.candidates[0].angleId, 'paper');
});

test('Cosmos skips malformed and unsuitable tiles without losing later motion references', async (t) => {
  function tile(id: number, media: object) {
    return JSON.stringify({
      __typename: 'ElementTileResult',
      element: { id, generatedCaption: { text: '<b>Paper</b> } texture' }, media }
    });
  }
  const image = { width: 640, height: 480, url: 'https://fixture.example/cover.jpg' };
  const page = [
    '{"__typename":"ElementTileResult",broken}',
    tile(1, { ...image, notSafeForWorkStatus: 'UNSAFE' }),
    tile(2, { ...image, width: 200 }),
    tile(3, { ...image, width: 2400 }),
    tile(4, { ...image, notSafeForWorkStatus: 'SAFE' }),
    tile(5, {
      __typename: 'Video',
      thumbnail: { url: 'https://fixture.example/still.jpg?old=1' },
      mux: { mp4Url: 'https://fixture.example/clip.mp4' }
    })
  ].join('');
  t.mock.method(globalThis, 'fetch', async (url: string) =>
    new URL(url).hostname === 'www.cosmos.so'
      ? new Response(JSON.stringify(page))
      : new Response(null, { status: 404 })
  );
  const { candidates } = await discoverReferences(board, {
    sourcePreset: 'cosmos',
    customAngles: [{ query: 'paper' }]
  });
  assert.equal(candidates.length, 2);
  const imageHit = candidates.find((hit) => hit.kind === 'image');
  const videoHit = candidates.find((hit) => hit.kind === 'video');
  assert.equal(imageHit?.sourceUrl, 'https://www.cosmos.so/e/4');
  assert.equal(imageHit?.caption, 'Paper } texture');
  assert.equal(videoHit?.mediaUrl, 'https://fixture.example/clip.mp4');
  assert.equal(videoHit?.thumbnail, 'https://fixture.example/still.jpg?format=webp&w=480');
});
