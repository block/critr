import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { applyBoardEdit } from '../src/lib/boardEdits.ts';
import type { Board } from '../src/model.ts';
import { makeBoard, makeCritique, makeItem, makeSegment } from './fixtures.ts';
import { createPinMoves, type MoveStorage } from './move-pin.ts';

test('a move carries linked notes and recovers after one board was written', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'critr-move-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const pin = makeItem('clip', { kind: 'video', filename: 'clip.mp4', poster: 'poster.png' });
  const linked = makeSegment('linked', pin.id, { keyframeFile: 'frame.png', mediaTime: 1 });
  const unrelated = makeSegment('unrelated', 'other');
  const overall = makeSegment('overall', null);
  const boards = new Map<string, Board>([
    [
      'board_a',
      makeBoard('board_a', {
        items: [pin],
        critiques: [makeCritique([linked, unrelated, overall])]
      })
    ],
    ['board_b', makeBoard('board_b', { title: 'Destination' })]
  ]);
  const boardDir = (id: string) => path.join(root, id);
  const mediaDir = path.join(boardDir('board_a'), 'media');
  await fs.mkdir(mediaDir, { recursive: true });
  for (const filename of ['clip.mp4', 'poster.png', 'frame.png']) {
    await fs.writeFile(path.join(mediaDir, filename), filename);
  }
  let failSource = true;
  const options: MoveStorage = {
    root,
    boardDir,
    readBoard: async (id) => {
      const board = boards.get(id);
      assert.ok(board);
      return board;
    },
    writeBoard: async (board) => {
      if (failSource && board.id === 'board_a') throw new Error('Interrupted');
      boards.set(board.id, board);
    },
    queueBoardWrite: (_id, write) => write()
  };
  const beforeRestart = createPinMoves(options);
  await beforeRestart.recover();
  const request = {
    itemId: pin.id,
    destinationId: 'board_b',
    operationId: '614fd728-a054-4d3b-a720-fce795db882a'
  };
  await assert.rejects(beforeRestart.move('board_a', request), /Interrupted/);

  failSource = false;
  const afterRestart = createPinMoves(options);
  await afterRestart.recover();
  await afterRestart.move('board_a', request);
  const source = await options.readBoard('board_a');
  const destination = await options.readBoard('board_b');
  assert.deepEqual(source.items, []);
  assert.deepEqual(source.critiques[0].segments, [unrelated, overall]);
  assert.equal(destination.items.length, 1);
  const [note] = destination.critiques[0].segments;
  const [movedPin] = destination.items;
  assert.equal(note.itemId, movedPin.id);
  assert.equal(note.mediaTime, 1);
  assert.ok(note.keyframeFile && movedPin.poster);
  const target = path.join(boardDir('board_b'), 'media');
  assert.equal(await fs.readFile(path.join(target, movedPin.filename), 'utf8'), 'clip.mp4');
  assert.equal(await fs.readFile(path.join(target, movedPin.poster), 'utf8'), 'poster.png');
  assert.equal(await fs.readFile(path.join(target, note.keyframeFile), 'utf8'), 'frame.png');
});

test('undo inserts the original pin among current pins without duplicating it', () => {
  const item = makeItem('removed');
  const board = makeBoard('board', { items: ['before', 'after', 'new'].map((id) => makeItem(id)) });
  const edit = { type: 'restore-item', item, afterId: 'before', beforeId: 'after' } as const;
  const restored = applyBoardEdit(board, edit);
  assert.ok(restored);
  assert.deepEqual(
    restored.items.map((entry) => entry.id),
    ['before', 'removed', 'after', 'new']
  );
  assert.equal(applyBoardEdit(restored, edit), restored);
});
