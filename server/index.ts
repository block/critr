import { randomUUID } from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DiscoveryOptions } from '../src/discovery.ts';
import { applyBoardEdit } from '../src/lib/boardEdits.ts';
import type {
  Board,
  BoardEdit,
  Critique,
  CritiqueInput,
  ImportOptions,
  Item,
  MoveRequest,
  Rule,
  Segment,
  Transcript
} from '../src/model.ts';
import { discoverReferences } from './discover.ts';
import { exportBoardToLocalFolder } from './exporter.ts';
import {
  detectKind,
  extractAudioWaveform,
  extractVideoFrame,
  extractVideoPoster,
  generateDemoAssets,
  probeMedia
} from './media.ts';
import { createPinMoves } from './move-pin.ts';
import { bindTimelineToSegments, transcribeAudio } from './whisper.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');
const WORKSPACE_ROOT = path.join(os.homedir(), 'moodboards', '.workspace');
const PORT = Number(process.env.PORT || 4321);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.json': 'application/json; charset=utf-8'
};

await fs.mkdir(WORKSPACE_ROOT, { recursive: true });

function boardDir(id: string) {
  const safe = String(id).replace(/[^a-zA-Z0-9_-]/g, '');
  return path.join(WORKSPACE_ROOT, safe);
}

async function readBoard(id: string): Promise<Board> {
  await pinMoves.recoverBoard(id);
  const file = path.join(boardDir(id), 'board.json');
  const raw = await fs.readFile(file, 'utf8');
  return JSON.parse(raw);
}

async function writeBoard(board: Board) {
  const dir = boardDir(board.id);
  await fs.mkdir(path.join(dir, 'media'), { recursive: true });
  board.updatedAt = Math.max(Date.now(), (board.updatedAt || 0) + 1);
  const temporary = path.join(dir, `board-${randomUUID()}.tmp`);
  try {
    await fs.writeFile(temporary, JSON.stringify(board, null, 2), 'utf8');
    await fs.rename(temporary, path.join(dir, 'board.json'));
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
  return board;
}

const boardWrites = new Map<string, Promise<unknown>>();
const boardExports = new Map<string, Promise<unknown>>();

async function queueBoardWrite<T>(id: string, write: () => Promise<T>, queue = boardWrites) {
  const pending = queue.get(id) || Promise.resolve();
  const next = pending.catch(() => {}).then(write);
  queue.set(id, next);
  try {
    return await next;
  } finally {
    if (queue.get(id) === next) queue.delete(id);
  }
}

function updateBoard(id: string, edit: (board: Board) => Board | null) {
  return queueBoardWrite(id, async () => {
    const board = await readBoard(id);
    const updated = edit(board);
    return updated && writeBoard(updated);
  });
}

const pinMoves = createPinMoves({
  root: WORKSPACE_ROOT,
  boardDir,
  readBoard,
  writeBoard,
  queueBoardWrite
});
await pinMoves.recover();

async function listBoards() {
  const entries = await fs.readdir(WORKSPACE_ROOT, { withFileTypes: true }).catch(() => []);
  const boards = [];
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    try {
      const b = await readBoard(ent.name);
      boards.push({
        id: b.id,
        title: b.title,
        description: b.description || '',
        itemCount: (b.items || []).length,
        critiqueCount: (b.critiques || []).length,
        lastExportPath: b.lastExportPath || null,
        updatedAt: b.updatedAt || b.createdAt || 0
      });
    } catch {
      // skip invalid
    }
  }
  return boards.sort((a, b) => b.updatedAt - a.updatedAt);
}

function sendJson(res: http.ServerResponse, status: number, data: unknown) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*'
  });
  res.end(body);
}

async function readBodyBuffer(req: http.IncomingMessage, maxBytes = 120 * 1024 * 1024) {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error('Payload too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJsonBody<T>(req: http.IncomingMessage): Promise<T> {
  const buf = await readBodyBuffer(req);
  if (!buf.length) return {} as T;
  return JSON.parse(buf.toString('utf8'));
}

function serveFileWithRanges(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  filePath: string
) {
  if (!fsSync.existsSync(filePath)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const stat = fsSync.statSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const range = req.headers.range;

  if (range) {
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    if (match) {
      const start = parseInt(match[1], 10);
      const end = match[2] ? Math.min(parseInt(match[2], 10), stat.size - 1) : stat.size - 1;
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': mime
      });
      fsSync.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
  }

  res.writeHead(200, {
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
    'Content-Type': mime
  });
  fsSync.createReadStream(filePath).pipe(res);
}

function mergeRulesFromSegments(existingRules: Rule[] = [], segments: Segment[] = []) {
  const seen = new Set(existingRules.map((r) => r.text.toLowerCase()));
  const next = [...existingRules];
  for (const seg of segments) {
    if (seg.stance === 'keep' || seg.stance === 'avoid') {
      const clean = seg.text.trim();
      if (clean.length >= 6 && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        next.push({
          id: `rule_${Math.random().toString(36).slice(2, 9)}`,
          stance: seg.stance,
          dimensions: seg.dimensions || ['mood'],
          text: clean,
          itemId: seg.itemId || null
        });
      }
    }
  }
  return next;
}

export const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,X-Filename,X-Title'
      });
      res.end();
      return;
    }

    const url = new URL(req.url || '/', `http://localhost:${PORT}`);
    const p = url.pathname;

    // GET /api/boards
    if (req.method === 'GET' && p === '/api/boards') {
      const boards = await listBoards();
      return sendJson(res, 200, { boards });
    }

    // POST /api/boards
    if (req.method === 'POST' && p === '/api/boards') {
      const body = await readJsonBody<Pick<Board, 'title' | 'description'>>(req);
      const id = `board_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const board: Board = {
        id,
        title: (body.title || 'Untitled Moodboard').trim(),
        description: body.description || '',
        items: [],
        critiques: [],
        rules: [],
        swatches: [],
        lastExportPath: null,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      await writeBoard(board);
      return sendJson(res, 201, { board });
    }

    // Match /api/boards/:id/...
    const m = p.match(/^\/api\/boards\/([a-zA-Z0-9_-]+)(\/.*)?$/);
    if (m) {
      const id = m[1];
      const sub = m[2] || '';

      // GET /api/boards/:id/media/:filename
      const mediaMatch = sub.match(/^\/media\/([^/]+)$/);
      if (req.method === 'GET' && mediaMatch) {
        const fname = path.basename(decodeURIComponent(mediaMatch[1]));
        const full = path.join(boardDir(id), 'media', fname);
        return serveFileWithRanges(req, res, full);
      }

      if (req.method === 'GET' && sub === '') {
        const board = await readBoard(id);
        return sendJson(res, 200, { board });
      }

      if (req.method === 'PUT' && sub === '') {
        const body = await readJsonBody<Partial<Board>>(req);
        const board = await updateBoard(id, (existing) => {
          if (body.updatedAt != null && body.updatedAt !== existing.updatedAt) return null;
          return {
            ...existing,
            ...body,
            id: existing.id,
            createdAt: existing.createdAt,
            updatedAt: existing.updatedAt
          };
        });
        if (!board) return sendJson(res, 409, { error: 'Board changed. Reload before saving.' });
        return sendJson(res, 200, { board });
      }

      if (req.method === 'PATCH' && sub === '') {
        const { edits } = await readJsonBody<{ edits: BoardEdit[] }>(req);
        if (!Array.isArray(edits) || !edits.length || edits.some((edit) => !edit?.type)) {
          return sendJson(res, 400, { error: 'Provide board edits' });
        }
        const board = await updateBoard(id, (existing) =>
          edits.reduce<Board | null>(
            (current, edit) => current && applyBoardEdit(current, edit),
            existing
          )
        );
        if (!board) return sendJson(res, 400, { error: 'Unknown board edit' });
        return sendJson(res, 200, { updatedAt: board.updatedAt });
      }

      if (req.method === 'POST' && sub === '/move-item') {
        const { itemId, destinationId, operationId } = await readJsonBody<MoveRequest>(req);
        if (
          typeof itemId !== 'string' ||
          typeof destinationId !== 'string' ||
          !/^board_[a-zA-Z0-9_-]+$/.test(destinationId) ||
          destinationId === id ||
          typeof operationId !== 'string' ||
          !/^[a-f0-9-]{36}$/.test(operationId)
        ) {
          return sendJson(res, 400, { error: 'Choose a valid destination board and pin' });
        }
        const moved = await pinMoves.move(id, { itemId, destinationId, operationId });
        if (!moved) return sendJson(res, 409, { error: 'The pin is no longer on this board' });
        return sendJson(res, 200, { moved });
      }

      if (req.method === 'DELETE' && sub === '') {
        await queueBoardWrite(id, async () => {
          await pinMoves.recoverBoard(id);
          await fs.rm(boardDir(id), { recursive: true, force: true });
        });
        return sendJson(res, 200, { ok: true });
      }

      // POST /api/boards/:id/demo — populate sample multi-modal references
      if (req.method === 'POST' && sub === '/demo') {
        await readBoard(id);
        const mediaDir = path.join(boardDir(id), 'media');
        const demoItems = await generateDemoAssets(mediaDir);
        const board = await updateBoard(id, (current) => ({
          ...current,
          items: [...(current.items || []), ...demoItems]
        }));
        return sendJson(res, 200, { board, added: demoItems });
      }

      // POST /api/boards/:id/assets — raw binary upload with X-Filename header
      if (req.method === 'POST' && sub === '/assets') {
        await readBoard(id);
        const rawName = decodeURIComponent(String(req.headers['x-filename'] || 'upload.png'));
        const contentType = req.headers['content-type'] || 'application/octet-stream';
        const ext =
          path.extname(rawName) ||
          (contentType.includes('mp4')
            ? '.mp4'
            : contentType.includes('webm')
              ? '.webm'
              : contentType.includes('mpeg')
                ? '.mp3'
                : contentType.includes('wav')
                  ? '.wav'
                  : '.png');
        const safeBase =
          path
            .basename(rawName, path.extname(rawName))
            .replace(/[^a-zA-Z0-9_-]+/g, '-')
            .slice(0, 40) || 'asset';
        const uniqueName = `${safeBase}-${randomUUID()}${ext.toLowerCase()}`;
        const mediaDir = path.join(boardDir(id), 'media');
        await fs.mkdir(mediaDir, { recursive: true });
        const fullPath = path.join(mediaDir, uniqueName);
        const buf = await readBodyBuffer(req);
        await fs.writeFile(fullPath, buf);

        const kind = detectKind(uniqueName, contentType);
        const meta = await probeMedia(fullPath);
        let poster = null;
        let waveform = null;

        if (kind === 'video') {
          const posterName = `${path.parse(uniqueName).name}-poster.png`;
          const ok = await extractVideoPoster(fullPath, path.join(mediaDir, posterName));
          if (ok) poster = posterName;
        } else if (kind === 'audio') {
          waveform = await extractAudioWaveform(fullPath, 44);
        }

        const item: Item = {
          id: `item_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          title:
            decodeURIComponent(String(req.headers['x-title'] || '')) ||
            path.basename(rawName, path.extname(rawName)),
          kind,
          filename: uniqueName,
          poster,
          waveform,
          duration: meta.duration,
          width: meta.width,
          height: meta.height,
          palette: [],
          createdAt: Date.now()
        };

        const board = await updateBoard(id, (current) => ({
          ...current,
          items: [...(current.items || []), item]
        }));
        return sendJson(res, 201, { item, board });
      }

      // POST /api/boards/:id/assets-url — fetch remote media URL directly into board
      if (req.method === 'POST' && sub === '/assets-url') {
        await readBoard(id);
        const body = await readJsonBody<ImportOptions & { url: string; title?: string }>(req);
        const targetUrl = (body.url || '').trim();
        const fallbackUrl = (body.fallbackUrl || '').trim();
        if (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://')) {
          return sendJson(res, 400, { error: 'Provide an http(s) URL' });
        }
        const fetchOpts = {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
          },
          signal: AbortSignal.timeout(15000)
        };
        let resp = await fetch(targetUrl, fetchOpts).catch(() => null);
        let fetchedUrl = targetUrl;
        if (!resp?.ok && fallbackUrl.startsWith('http')) {
          resp = await fetch(fallbackUrl, fetchOpts).catch(() => null);
          fetchedUrl = fallbackUrl;
        }
        if (!resp?.ok) {
          return sendJson(res, 400, { error: `Fetch failed (${resp?.status || 'network'})` });
        }
        const contentType = resp.headers.get('content-type') || 'application/octet-stream';
        const urlPath = new URL(fetchedUrl).pathname;
        let ext = path.extname(urlPath).split('?')[0].toLowerCase();
        if (!ext || ext.length > 5) {
          if (contentType.includes('png')) ext = '.png';
          else if (contentType.includes('webp')) ext = '.webp';
          else if (contentType.includes('gif')) ext = '.gif';
          else if (contentType.includes('mp4')) ext = '.mp4';
          else if (contentType.includes('webm')) ext = '.webm';
          else if (contentType.includes('mpeg')) ext = '.mp3';
          else if (contentType.includes('wav')) ext = '.wav';
          else ext = '.jpg';
        }
        const safeBase = (path.basename(urlPath, path.extname(urlPath)) || 'clipped')
          .replace(/[^a-zA-Z0-9_-]+/g, '-')
          .slice(0, 36);
        const uniqueName = `${safeBase}-${randomUUID()}${ext}`;
        const mediaDir = path.join(boardDir(id), 'media');
        await fs.mkdir(mediaDir, { recursive: true });
        const fullPath = path.join(mediaDir, uniqueName);
        const ab = await resp.arrayBuffer();
        await fs.writeFile(fullPath, Buffer.from(ab));

        const kind = detectKind(uniqueName, contentType);
        const meta = await probeMedia(fullPath);
        let poster = null;
        let waveform = null;
        if (kind === 'video') {
          const posterName = `${path.parse(uniqueName).name}-poster.png`;
          const ok = await extractVideoPoster(fullPath, path.join(mediaDir, posterName));
          if (ok) poster = posterName;
        } else if (kind === 'audio') {
          waveform = await extractAudioWaveform(fullPath, 44);
        }

        const item: Item = {
          id: `item_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          title: body.title || safeBase.replace(/-/g, ' '),
          kind,
          filename: uniqueName,
          sourceUrl: body.sourcePageUrl || targetUrl,
          poster,
          waveform,
          duration: meta.duration,
          width: meta.width,
          height: meta.height,
          palette: Array.isArray(body.swatches) ? body.swatches.slice(0, 5) : [],
          createdAt: Date.now()
        };
        const board = await updateBoard(id, (current) => ({
          ...current,
          items: [...(current.items || []), item]
        }));
        return sendJson(res, 201, { item, board });
      }

      // POST /api/boards/:id/discover — synthesize combined search angles & pull curated visual refs
      if (req.method === 'POST' && sub === '/discover') {
        const board = await readBoard(id);
        const body = await readJsonBody<DiscoveryOptions>(req);
        const result = await discoverReferences(board, {
          customAngles: body.customAngles || null,
          extraPrompt: body.extraPrompt || '',
          sourcePreset: body.sourcePreset || 'auto',
          excludeUrls: Array.isArray(body.excludeUrls) ? body.excludeUrls : [],
          passedNotes: Array.isArray(body.passedNotes) ? body.passedNotes : [],
          limit: Number(body.limit || 12)
        });
        return sendJson(res, 200, result);
      }

      // POST /api/boards/:id/critiques — transcribe voice critique + bind timeline
      if (req.method === 'POST' && sub === '/critiques') {
        const original = await readBoard(id);
        const body = await readJsonBody<CritiqueInput>(req);
        const recordingId =
          body.audioBase64 &&
          typeof body.requestId === 'string' &&
          /^[a-f0-9-]{36}$/.test(body.requestId)
            ? body.requestId
            : null;
        const saved =
          recordingId && original.critiques.find((critique) => critique.requestId === recordingId);
        if (saved) return sendJson(res, 200, { critique: saved, board: original });
        const mediaDir = path.join(boardDir(id), 'media');
        await fs.mkdir(mediaDir, { recursive: true });

        let rawSegments: Transcript[] = [];
        if (body.audioBase64) {
          const commaIdx = body.audioBase64.indexOf(',');
          const b64 = commaIdx >= 0 ? body.audioBase64.slice(commaIdx + 1) : body.audioBase64;
          const ext = body.mimeType?.includes('mp4')
            ? '.mp4'
            : body.mimeType?.includes('ogg')
              ? '.ogg'
              : '.webm';
          const audioFile = path.join(mediaDir, `critique-raw-${randomUUID()}${ext}`);
          await fs.writeFile(audioFile, Buffer.from(b64, 'base64'));
          try {
            rawSegments = await transcribeAudio(audioFile, mediaDir);
          } finally {
            await fs.rm(audioFile, { force: true }).catch(() => {});
          }
        } else if (body.text) {
          // Typed / quick follow-up critique note fallback
          const parts = String(body.text)
            .split(/(?<=[.!?])\s+/)
            .map((s) => s.trim())
            .filter(Boolean);
          rawSegments = parts.map((text, idx) => ({
            startMs: idx * 2500,
            endMs: (idx + 1) * 2500,
            text
          }));
        }

        const bound = bindTimelineToSegments(rawSegments, body.timeline || []);

        if (body.audioBase64 && !bound.length) {
          return sendJson(res, 422, {
            error: 'No speech detected. Retry or discard the recording.'
          });
        }

        // Extract keyframes immediately for any bound video moments so UI & contact sheet can render them
        const itemMap = new Map((original.items || []).map((it) => [it.id, it]));
        for (const seg of bound) {
          const item = seg.itemId ? itemMap.get(seg.itemId) : null;
          if (item && item.kind === 'video' && typeof seg.mediaTime === 'number') {
            const kfName = `kf-${seg.id}.png`;
            const ok = await extractVideoFrame(
              path.join(mediaDir, item.filename),
              seg.mediaTime,
              path.join(mediaDir, kfName)
            );
            if (ok) seg.keyframeFile = kfName;
          }
        }

        const critique: Critique = {
          id: `crit_${randomUUID()}`,
          title: body.title || '',
          ...(recordingId && { requestId: recordingId }),
          createdAt: Date.now(),
          durationMs: body.durationMs || 0,
          segments: bound
        };
        let existing: Critique | undefined;
        const board = await updateBoard(id, (current) => {
          const critiques = current.critiques || [];
          existing = recordingId
            ? critiques.find((entry) => entry.requestId === recordingId)
            : undefined;
          if (existing) return current;
          critique.title ||= `Critique #${critiques.length + 1}`;
          return {
            ...current,
            critiques: [...critiques, critique],
            rules: mergeRulesFromSegments(current.rules || [], bound)
          };
        });
        if (existing) {
          await Promise.allSettled(
            bound
              .flatMap((segment) => (segment.keyframeFile ? [segment.keyframeFile] : []))
              .map((file) => fs.rm(path.join(mediaDir, file), { force: true }))
          );
        }
        return sendJson(res, existing ? 200 : 201, { critique: existing || critique, board });
      }

      // POST /api/boards/:id/export
      if (req.method === 'POST' && sub === '/export') {
        const body = await readJsonBody<{ board?: Board; contactSheetBase64?: string }>(req);
        const exported = await queueBoardWrite(
          id,
          async () => {
            const board = await readBoard(id);
            if (body.board) {
              Object.assign(board, {
                title: body.board.title ?? board.title,
                description: body.board.description ?? board.description,
                items: body.board.items ?? board.items,
                critiques: body.board.critiques ?? board.critiques,
                rules: body.board.rules ?? board.rules,
                swatches: body.board.swatches ?? board.swatches
              });
            }
            const mediaDir = path.join(boardDir(id), 'media');
            const result = await exportBoardToLocalFolder({
              board,
              workspaceMediaDir: mediaDir,
              contactSheetBase64: body.contactSheetBase64 || null
            });
            const updated = await updateBoard(id, (current) => ({
              ...current,
              lastExportPath: result.exportPath
            }));
            return { ...result, board: updated };
          },
          boardExports
        );
        return sendJson(res, 200, exported);
      }

      return sendJson(res, 404, { error: 'Unknown board endpoint' });
    }

    // Static frontend from dist/
    if (fsSync.existsSync(DIST_DIR)) {
      let target = path.join(DIST_DIR, p === '/' ? 'index.html' : p);
      if (!fsSync.existsSync(target) || fsSync.statSync(target).isDirectory()) {
        target = path.join(DIST_DIR, 'index.html');
      }
      return serveFileWithRanges(req, res, target);
    }

    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Critr API running. Build frontend with npm run build.');
  } catch (err) {
    console.error('[server error]', err);
    sendJson(res, 500, { error: err instanceof Error ? err.message : 'Internal server error' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Critr listening at http://localhost:${PORT}`);
});
