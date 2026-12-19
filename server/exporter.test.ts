import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { Board, Box } from '../src/model.ts';
import { exportBoardToLocalFolder } from './exporter.ts';
import { makeBoard, makeCritique, makeItem, makeSegment } from './fixtures.ts';
import { probeMedia } from './media.ts';

test('legacy segment collisions export distinct frames while unique caches are reused', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'critr-export-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => dir);
  const item = makeItem('clip', { kind: 'video', title: 'Clip', filename: 'clip.mp4' });
  execFileSync(process.env.FFMPEG_BIN || 'ffmpeg', [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=160x90:duration=2',
    path.join(dir, item.filename)
  ]);
  await fs.writeFile(path.join(dir, 'shared.png'), 'ambiguous');
  await fs.writeFile(path.join(dir, 'unique.png'), 'cached');
  const segments = [0, 1, 1.5].map((mediaTime, i) =>
    makeSegment(i === 2 ? 'unique' : 'shared', item.id, {
      mediaTime,
      text: 'Keep this',
      keyframeFile: i === 2 ? 'unique.png' : 'shared.png'
    })
  );
  const { exportPath } = await exportBoardToLocalFolder({
    board: makeBoard('board_test', {
      title: 'Test',
      items: [item],
      critiques: [makeCritique(segments)]
    }),
    workspaceMediaDir: dir
  });
  const tokens = JSON.parse(await fs.readFile(path.join(exportPath, 'tokens.json'), 'utf8'));
  const notes: { artifact: string }[] = tokens.references[0].notes;
  const frames = await Promise.all(
    notes.map((note) => fs.readFile(path.join(exportPath, note.artifact)))
  );
  assert.notDeepEqual(frames[0], frames[1]);
  for (const frame of frames.slice(0, 2)) assert.equal(frame.toString('ascii', 1, 4), 'PNG');
  assert.equal(frames[2].toString(), 'cached');
});

test('same-name boards export separately and a failed re-export preserves the last pack', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'critr-export-folders-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => dir);
  const first = makeBoard('board_first', { title: 'Same name' });
  const second = makeBoard('board_second', { title: 'Same name' });
  const legacy = path.join(dir, 'moodboards', 'same-name');
  await fs.mkdir(legacy, { recursive: true });
  await fs.writeFile(path.join(legacy, 'marker'), 'original');
  const save = (board: Board) => exportBoardToLocalFolder({ board, workspaceMediaDir: dir });

  const { exportPath } = await save(first);
  assert.notEqual((await save(second)).exportPath, exportPath);
  first.lastExportPath = exportPath;
  first.title = 'Renamed';
  assert.equal((await save(first)).exportPath, exportPath);
  const file = path.join(exportPath, 'DIRECTION.md');
  const saved = await fs.readFile(file, 'utf8');
  assert.match(saved, /Renamed/);
  first.items = [makeItem('missing')];
  await assert.rejects(save(first), { code: 'ENOENT' });
  assert.equal(await fs.readFile(file, 'utf8'), saved);
  assert.equal(await fs.readFile(path.join(legacy, 'marker'), 'utf8'), 'original');
});

test('the pack uses the same deduplicated principles and audio references in Markdown and JSON', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'critr-pack-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => dir);
  const sound = makeItem('click', { kind: 'audio', filename: 'click.wav', duration: 1.2 });
  await fs.writeFile(path.join(dir, sound.filename), 'audio fixture');
  const board = makeBoard('board_sound', {
    items: [sound],
    critiques: [
      makeCritique([
        makeSegment('one', sound.id, { stance: 'keep', text: 'Keep it quiet.' }),
        makeSegment('two', null, { stance: 'keep', text: 'keep it quiet.' }),
        makeSegment('three', null, { stance: 'avoid', text: 'Avoid reverb.' })
      ])
    ]
  });
  const { exportPath, markdown } = await exportBoardToLocalFolder({
    board,
    workspaceMediaDir: dir
  });
  const tokens = JSON.parse(await fs.readFile(path.join(exportPath, 'tokens.json'), 'utf8'));
  assert.deepEqual(tokens.principles, { keep: ['Keep it quiet.'], avoid: ['Avoid reverb.'] });
  assert.equal(tokens.audioReferences[0].file, 'refs/click.wav');
  assert.equal(tokens.references[0].notes.length, 1);
  assert.match(markdown, /refs\/click\.wav/);
  assert.deepEqual(
    markdown.split('\n').filter((line) => /^- (keep|avoid)/i.test(line)),
    ['- Keep it quiet.', '- Avoid reverb.']
  );
  assert.ok(markdown.includes('### Overall Board Notes'));
});

test('small JPEG selections export exact pixels and missing crops are reported', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'critr-crops-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => dir);
  const item = makeItem('thumbnail', { filename: 'thumbnail.jpg' });
  execFileSync(process.env.FFMPEG_BIN || 'ffmpeg', [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=green:size=40x40',
    '-frames:v',
    '1',
    '-pix_fmt',
    'yuvj420p',
    path.join(dir, item.filename)
  ]);
  const broken = makeItem('broken');
  await fs.writeFile(path.join(dir, broken.filename), 'invalid image');
  const box: Box = { coordinateSpace: 'image', x: 0.2, y: 0.2, w: 0.025, h: 0.025 };
  const segments = [
    makeSegment('pixel', item.id, { box }),
    makeSegment('corner', item.id, { box: { ...box, x: 0.999, y: 0.999, w: 0.001, h: 0.001 } }),
    makeSegment('failed', broken.id, { box, text: 'Missing detail' })
  ];
  const { exportPath, markdown } = await exportBoardToLocalFolder({
    board: makeBoard('board_crops', {
      items: [item, broken],
      critiques: [makeCritique(segments)]
    }),
    workspaceMediaDir: dir
  });
  const tokens = JSON.parse(await fs.readFile(path.join(exportPath, 'tokens.json'), 'utf8'));
  for (const note of tokens.references[0].notes) {
    assert.ok(note.artifact);
    const { width, height } = await probeMedia(path.join(exportPath, note.artifact));
    assert.deepEqual([width, height], [1, 1]);
    assert.ok(markdown.includes(`cropped region \`./${note.artifact}\``));
  }
  assert.equal(tokens.references[1].notes[0].artifact, null);
  assert.match(markdown, /Missing detail.*crop unavailable/);
  assert.doesNotMatch(markdown, /cropped region `\.\/`/);
});
