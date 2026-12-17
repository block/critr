import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getExportSnapshot, trackBoardUpdate } from '../src/lib/api.js';

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

test('export waits for this board’s transcription and uploads before flushing edits and reading', async (t) => {
  const board = { id: 'a', critiques: [], items: [] };
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url);
    return Response.json({ board });
  });
  const audio = deferred();
  const upload = deferred();
  const other = deferred();
  const unrelated = trackBoardUpdate('b', other.promise);
  const voice = trackBoardUpdate('a', audio.promise.then(() => board.critiques.push('note')));
  const files = trackBoardUpdate('a', upload.promise.then(() => board.items.push('clip')));
  const preview = getExportSnapshot('a', async (id) => calls.push('flush ' + id));
  audio.resolve();
  await voice;
  assert.deepEqual(calls, []);
  upload.resolve();
  await files;
  assert.deepEqual(await preview, board);
  assert.deepEqual(calls, ['flush a', '/api/boards/a']);
  other.resolve();
  await unrelated;
});
