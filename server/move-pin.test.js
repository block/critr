import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createPinMoves } from './move-pin.js';
import { applyBoardEdit } from '../src/lib/boardEdits.js';

test('a move carries linked notes and recovers after one board was written', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'critr-move-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const pin = { id: 'clip', filename: 'clip.mp4', poster: 'poster.png' };
  const linked = { id: 'linked', itemId: pin.id, keyframeFile: 'frame.png', mediaTime: 1 };
  const unrelated = { id: 'unrelated', itemId: 'other' };
  const overall = { id: 'overall', itemId: null };
  const boards = new Map([
    ['board_a', {
      id: 'board_a', items: [pin], critiques: [{ id: 'session', segments: [linked, unrelated, overall] }]
    }],
    ['board_b', { id: 'board_b', title: 'Destination', items: [], critiques: [] }]
  ]);
  const boardDir = (id) => path.join(root, id);
  const mediaDir = path.join(boardDir('board_a'), 'media');
  await fs.mkdir(mediaDir, { recursive: true });
  for (const filename of ['clip.mp4', 'poster.png', 'frame.png']) {
    await fs.writeFile(path.join(mediaDir, filename), filename);
  }
  let failSource = true;
  const options = {
    root,
    boardDir,
    readBoard: async (id) => boards.get(id),
    writeBoard: async (board) => {
      if (failSource && board.id === 'board_a') throw new Error('Interrupted');
      boards.set(board.id, board);
    },
    queueBoardWrite: (_id, write) => write()
  };
  const beforeRestart = createPinMoves(options);
  await beforeRestart.recover();
  const request = {
    itemId: pin.id, destinationId: 'board_b', operationId: '614fd728-a054-4d3b-a720-fce795db882a'
  };
  await assert.rejects(beforeRestart.move('board_a', request), /Interrupted/);

  failSource = false;
  const afterRestart = createPinMoves(options);
  await afterRestart.recover();
  await afterRestart.move('board_a', request);
  const source = boards.get('board_a');
  const destination = boards.get('board_b');
  assert.deepEqual(source.items, []);
  assert.deepEqual(source.critiques[0].segments, [unrelated, overall]);
  assert.equal(destination.items.length, 1);
  const [note] = destination.critiques[0].segments;
  const [movedPin] = destination.items;
  assert.equal(note.itemId, movedPin.id);
  assert.equal(note.mediaTime, 1);
  const target = path.join(boardDir('board_b'), 'media');
  assert.equal(await fs.readFile(path.join(target, movedPin.filename), 'utf8'), 'clip.mp4');
  assert.equal(await fs.readFile(path.join(target, movedPin.poster), 'utf8'), 'poster.png');
  assert.equal(await fs.readFile(path.join(target, note.keyframeFile), 'utf8'), 'frame.png');
});

test('undo inserts the original pin among current pins without duplicating it', () => {
  const item = { id: 'removed' };
  const board = { items: [{ id: 'before' }, { id: 'after' }, { id: 'new' }] };
  const edit = { type: 'restore-item', item, afterId: 'before', beforeId: 'after' };
  const restored = applyBoardEdit(board, edit);
  assert.deepEqual(restored.items.map((entry) => entry.id), ['before', 'removed', 'after', 'new']);
  assert.equal(applyBoardEdit(restored, edit), restored);
});
