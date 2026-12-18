import type { Segment } from '../src/model.ts';

type Note = Pick<Segment, 'stance' | 'text'>;
interface TestBoard {
  title: string;
  rules: Note[];
  critiques: { segments: Note[] }[];
}

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { discoverReferences } from './discover.ts';

test('Find More takes search concepts from current notes', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ results: [], query: { pages: {} } })
  );
  const options = { sourcePreset: 'openverse', customAngles: [{ query: 'visual texture' }] };
  const board: TestBoard = {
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

test('editing or deleting an Avoid note removes its ranking penalty', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (new URL(url).hostname !== 'api.openverse.org') return new Response(null, { status: 404 });
    return Response.json({
      results: [{ title: 'Brutalist typography', url: 'https://example.org/type.png' }]
    });
  });
  const note: Note = { stance: 'avoid', text: 'brutalist typography' };
  const board: TestBoard = { title: 'Board', rules: [], critiques: [{ segments: [] }] };
  const segments = board.critiques[0].segments;
  const score = async () => {
    const result = await discoverReferences(board, {
      sourcePreset: 'openverse',
      customAngles: [{ query: 'visual texture' }]
    });
    return result.candidates[0].score;
  };
  const baseline = await score();
  board.rules.push({ ...note });
  segments.push(note);
  assert.ok((await score()) < baseline);
  note.text = 'floral patterns';
  assert.equal(await score(), baseline);
  note.text = 'brutalist typography';
  segments.pop();
  assert.equal(await score(), baseline);
});
