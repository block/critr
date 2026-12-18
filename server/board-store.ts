import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Board } from '../src/model.ts';
import { createPinMoves } from './move-pin.ts';

const WORKSPACE_ROOT = path.join(os.homedir(), 'moodboards', '.workspace');
await fs.mkdir(WORKSPACE_ROOT, { recursive: true });

export function boardDir(id: string) {
  const safe = String(id).replace(/[^a-zA-Z0-9_-]/g, '');
  return path.join(WORKSPACE_ROOT, safe);
}

export async function readBoard(id: string): Promise<Board> {
  await pinMoves.recoverBoard(id);
  const file = path.join(boardDir(id), 'board.json');
  const raw = await fs.readFile(file, 'utf8');
  return JSON.parse(raw);
}

export async function writeBoard(board: Board) {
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

export async function queueBoardWrite<T>(id: string, write: () => Promise<T>, queue = boardWrites) {
  const pending = queue.get(id) || Promise.resolve();
  const next = pending.catch(() => {}).then(write);
  queue.set(id, next);
  try {
    return await next;
  } finally {
    if (queue.get(id) === next) queue.delete(id);
  }
}

export function updateBoard(id: string, edit: (board: Board) => Board | null) {
  return queueBoardWrite(id, async () => {
    const board = await readBoard(id);
    const updated = edit(board);
    return updated && writeBoard(updated);
  });
}

export const pinMoves = createPinMoves({
  root: WORKSPACE_ROOT,
  boardDir,
  readBoard,
  writeBoard,
  queueBoardWrite
});
await pinMoves.recover();

export async function listBoards() {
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
