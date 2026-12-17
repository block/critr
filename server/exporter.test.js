import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { exportBoardToLocalFolder } from './exporter.js';

test('legacy segment collisions export distinct frames while unique caches are reused', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'critr-export-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => dir);
  const item = { id: 'clip', kind: 'video', title: 'Clip', filename: 'clip.mp4' };
  execFileSync(process.env.FFMPEG_BIN || 'ffmpeg', [
    '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:duration=2',
    path.join(dir, item.filename)
  ]);
  await fs.writeFile(path.join(dir, 'shared.png'), 'ambiguous');
  await fs.writeFile(path.join(dir, 'unique.png'), 'cached');
  const segments = [0, 1, 1.5].map((mediaTime, i) => ({
    id: i === 2 ? 'unique' : 'shared', itemId: item.id, mediaTime, text: 'Keep this',
    keyframeFile: i === 2 ? 'unique.png' : 'shared.png'
  }));
  const { exportPath } = await exportBoardToLocalFolder({
    board: { title: 'Test', items: [item], critiques: [{ segments }] }, workspaceMediaDir: dir
  });
  const tokens = JSON.parse(await fs.readFile(path.join(exportPath, 'tokens.json'), 'utf8'));
  const notes = tokens.references[0].notes;
  const frames = await Promise.all(notes.map((note) => fs.readFile(path.join(exportPath, note.artifact))));
  assert.notDeepEqual(frames[0], frames[1]);
  for (const frame of frames.slice(0, 2)) assert.equal(frame.toString('ascii', 1, 4), 'PNG');
  assert.equal(frames[2].toString(), 'cached');
});
