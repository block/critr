import fsSync from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardDir, listBoards } from './board-store.ts';
import { type BoardRequest, sendJson, serveFileWithRanges } from './http.ts';
import { addDemo, importAsset, uploadAsset } from './routes/assets.ts';
import {
  createBoard,
  deleteBoard,
  editBoard,
  getBoard,
  moveItem,
  replaceBoard
} from './routes/boards.ts';
import { submitCritique } from './routes/critiques.ts';
import { discover, exportPack } from './routes/references.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');
const PORT = Number(process.env.PORT || 4321);
const routes = new Map<string, (request: BoardRequest) => Promise<void>>([
  ['GET', getBoard],
  ['PUT', replaceBoard],
  ['PATCH', editBoard],
  ['DELETE', deleteBoard],
  ['POST /move-item', moveItem],
  ['POST /demo', addDemo],
  ['POST /assets', uploadAsset],
  ['POST /assets-url', importAsset],
  ['POST /discover', discover],
  ['POST /critiques', submitCritique],
  ['POST /export', exportPack]
]);

async function handleBoard({ id, req, res }: BoardRequest, sub: string) {
  // GET /api/boards/:id/media/:filename
  const mediaMatch = sub.match(/^\/media\/([^/]+)$/);
  if (req.method === 'GET' && mediaMatch) {
    const fname = path.basename(decodeURIComponent(mediaMatch[1]));
    const full = path.join(boardDir(id), 'media', fname);
    return serveFileWithRanges(req, res, full);
  }
  const handler = routes.get(sub ? `${req.method} ${sub}` : (req.method ?? ''));
  if (handler) return handler({ id, req, res });
  return sendJson(res, 404, { error: 'Unknown board endpoint' });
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
      await createBoard({ req, res });
      return;
    }

    // Match /api/boards/:id/...
    const m = p.match(/^\/api\/boards\/([a-zA-Z0-9_-]+)(\/.*)?$/);
    if (m) {
      const id = m[1];
      const sub = m[2] || '';
      await handleBoard({ id, req, res }, sub);
      return;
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
