import fs from 'node:fs/promises';
import { applyBoardEdit } from '../../src/lib/boardEdits.ts';
import type { Board, BoardEdit, MoveRequest } from '../../src/model.ts';
import {
  boardDir,
  pinMoves,
  queueBoardWrite,
  readBoard,
  updateBoard,
  writeBoard
} from '../board-store.ts';
import { type BoardRequest, readJsonBody, sendJson } from '../http.ts';

export async function createBoard({ req, res }: Omit<BoardRequest, 'id'>) {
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

export async function getBoard({ id, res }: BoardRequest) {
  const board = await readBoard(id);
  return sendJson(res, 200, { board });
}

export async function replaceBoard({ id, req, res }: BoardRequest) {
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

export async function editBoard({ id, req, res }: BoardRequest) {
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

export async function moveItem({ id, req, res }: BoardRequest) {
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

export async function deleteBoard({ id, res }: BoardRequest) {
  await queueBoardWrite(id, async () => {
    await pinMoves.recoverBoard(id);
    await fs.rm(boardDir(id), { recursive: true, force: true });
  });
  return sendJson(res, 200, { ok: true });
}
