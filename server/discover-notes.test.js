import assert from 'node:assert/strict';
import { test } from 'node:test';
import { discoverReferences } from './discover.js';

test('Find More takes search concepts from current notes', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ results: [], query: { pages: {} } })
  );
  const options = { sourcePreset: 'openverse', customAngles: [{ query: 'visual texture' }] };
  const board = {
    title: 'Board',
    rules: [
      { stance: 'keep', text: 'brutalist typography' },
      { stance: 'avoid', text: 'ink bleeds' }
    ],
    critiques: [{ segments: [{ stance: 'keep', text: 'generous spacing' }] }]
  };
  const edited = await discoverReferences(board, options);
  assert.ok(edited.keepConcepts.includes('spacing'));
  assert.ok(!edited.keepConcepts.includes('brutalist'));
  board.critiques[0].segments = [];
  const deleted = await discoverReferences(board, options);
  assert.ok(!deleted.keepConcepts.includes('spacing'));
  assert.ok(!deleted.keepConcepts.includes('typography'));
});
