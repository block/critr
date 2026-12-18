import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { Board, Critique, ExportResult, Item } from '../src/model.ts';
import { deferred } from './fixtures.ts';

test('overlapping requests preserve notes, targeted edits, and export metadata', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'critr-board-test-'));
  const readFile = fs.readFile;
  t.mock.method(os, 'homedir', () => dir);
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const previousPort = process.env.PORT;
  process.env.PORT = '0';
  t.after(() => {
    if (previousPort === undefined) delete process.env.PORT;
    else process.env.PORT = previousPort;
  });
  const { server } = await import('./index.ts');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(dir, { recursive: true, force: true });
  });

  if (!server.address()) await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/api/boards`;

  const request = (route: string, method: string, body?: unknown) =>
    fetch(base + route, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  const saved = async <T = { board: Board }>(
    route: string,
    method: string,
    body?: unknown
  ): Promise<T> => {
    const response = await request(route, method, body);
    assert.ok(response.ok, `${method} ${route}: ${response.status}`);
    return response.json();
  };

  const { board } = await saved('', 'POST', { title: 'Temporary board' });
  const route = `/${board.id}`;
  const { promise: reading, resolve: announceRead } = deferred();
  const { promise: release, resolve: finishRead } = deferred();
  let holdRead = true;
  t.mock.method(fs, 'readFile', async (file: string, options?: Parameters<typeof readFile>[1]) => {
    const contents = await readFile(file, options);
    if (holdRead && path.basename(file) === 'board.json') {
      holdRead = false;
      announceRead();
      await release;
    }
    return contents;
  });

  const earlier = saved(`${route}/critiques`, 'POST', { text: 'Keep the soft palette.' });
  try {
    await reading;
    const { critique } = await saved<{ critique: Critique }>(`${route}/critiques`, 'POST', {
      text: 'Keep the spacing.'
    });
    await saved(route, 'PATCH', {
      edits: [
        { type: 'rename', title: 'Renamed board' },
        {
          type: 'edit-note',
          critiqueId: critique.id,
          segmentId: critique.segments[0].id,
          changes: { text: 'Keep the generous spacing.' }
        }
      ]
    });
  } finally {
    finishRead();
    await earlier;
  }
  assert.equal((await request(route, 'PUT', board)).status, 409);
  const pins = await Promise.all(
    ['A', 'B'].map(async (title) => {
      const response = await fetch(`${base + route}/assets`, {
        method: 'POST',
        headers: { 'Content-Type': 'image/png', 'X-Filename': 'tile.png', 'X-Title': title },
        body: Buffer.from('fixture')
      });
      assert.equal(response.status, 201);
      const { item }: { item: Item } = await response.json();
      return item;
    })
  );
  assert.notEqual(pins[0].filename, pins[1].filename);
  await saved(route, 'PATCH', { edits: [{ type: 'delete-item', itemId: pins[0].id }] });

  const exported = await saved<ExportResult>(`${route}/export`, 'POST', { board });
  const reread = (await saved(route, 'GET')).board;
  assert.equal(reread.title, 'Renamed board');
  assert.equal(reread.lastExportPath, exported.exportPath);
  assert.deepEqual(
    reread.items.map((item) => item.id),
    [pins[1].id]
  );
  assert.equal(
    new Set(reread.critiques.flatMap((critique) => critique.segments.map((segment) => segment.id)))
      .size,
    2
  );
  assert.deepEqual(
    reread.critiques.map((critique) => critique.segments[0].text),
    ['Keep the generous spacing.', 'Keep the soft palette.']
  );
});
