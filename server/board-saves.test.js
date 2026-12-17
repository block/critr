import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

test('overlapping requests preserve notes, targeted edits, and export metadata', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'critr-board-test-'));
  const createServer = http.createServer;
  const readFile = fs.readFile;
  let server;
  t.mock.method(os, 'homedir', () => dir);
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  t.mock.method(http, 'createServer', (...args) => {
    server = createServer(...args);
    const listen = server.listen;
    server.listen = (_port, ...options) => listen.call(server, 0, ...options);
    return server;
  });
  t.after(async () => {
    if (server) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    await fs.rm(dir, { recursive: true, force: true });
  });

  await import('./index.js');
  if (!server.address()) await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api/boards`;

  const request = (route, method, body) => fetch(base + route, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const saved = async (route, method, body) => {
    const response = await request(route, method, body);
    assert.ok(response.ok, `${method} ${route}: ${response.status}`);
    return response.json();
  };

  const { board } = await saved('', 'POST', { title: 'Temporary board' });
  const route = '/' + board.id;
  let announceRead;
  let finishRead;
  const reading = new Promise((resolve) => { announceRead = resolve; });
  const release = new Promise((resolve) => { finishRead = resolve; });
  let holdRead = true;
  t.mock.method(fs, 'readFile', async (file, ...args) => {
    const contents = await readFile(file, ...args);
    if (holdRead && path.basename(file) === 'board.json') {
      holdRead = false;
      announceRead();
      await release;
    }
    return contents;
  });

  const earlier = saved(route + '/critiques', 'POST', { text: 'Keep the soft palette.' });
  try {
    await reading;
    const { critique } = await saved(route + '/critiques', 'POST', { text: 'Keep the spacing.' });
    await saved(route, 'PATCH', { edits: [
      { type: 'rename', title: 'Renamed board' },
      { type: 'edit-note', critiqueId: critique.id, segmentId: critique.segments[0].id,
        changes: { text: 'Keep the generous spacing.' } }
    ] });
  } finally {
    finishRead();
    await earlier;
  }
  assert.equal((await request(route, 'PUT', board)).status, 409);
  const pins = await Promise.all(['A', 'B'].map(async (title) => {
    const response = await fetch(base + route + '/assets', {
      method: 'POST',
      headers: { 'Content-Type': 'image/png', 'X-Filename': 'tile.png', 'X-Title': title },
      body: Buffer.from('fixture')
    });
    assert.equal(response.status, 201);
    return (await response.json()).item;
  }));
  assert.notEqual(pins[0].filename, pins[1].filename);
  await saved(route, 'PATCH', { edits: [{ type: 'delete-item', itemId: pins[0].id }] });

  const exported = await saved(route + '/export', 'POST', { board });
  const reread = (await saved(route, 'GET')).board;
  assert.equal(reread.title, 'Renamed board');
  assert.equal(reread.lastExportPath, exported.exportPath);
  assert.deepEqual(reread.items.map((item) => item.id), [pins[1].id]);
  assert.equal(new Set(reread.critiques.flatMap((critique) => critique.segments.map((segment) => segment.id))).size, 2);
  assert.deepEqual(reread.critiques.map((critique) => critique.segments[0].text), [
    'Keep the generous spacing.', 'Keep the soft palette.'
  ]);
});
