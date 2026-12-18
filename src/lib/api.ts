import type { DiscoveryOptions, DiscoveryResult } from '../discovery.ts';
import type {
  Board,
  BoardEdit,
  BoardSummary,
  Critique,
  CritiqueInput,
  ExportResult,
  ImportOptions,
  Item,
  MovedPin
} from '../model.ts';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

async function handle<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

export function mediaUrl(boardId: string, filename: string) {
  if (!boardId || !filename) return '';
  return `/api/boards/${encodeURIComponent(boardId)}/media/${encodeURIComponent(filename)}`;
}

export async function listBoards(): Promise<{ boards: BoardSummary[] }> {
  return handle(await fetch('/api/boards'));
}

export async function createBoard(title: string, description = ''): Promise<{ board: Board }> {
  return handle(
    await fetch('/api/boards', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ title, description })
    })
  );
}

export async function getBoard(id: string): Promise<{ board: Board }> {
  return handle(await fetch(`/api/boards/${encodeURIComponent(id)}`));
}

export async function saveBoardEdits(
  boardId: string,
  edits: BoardEdit[]
): Promise<{ updatedAt: number }> {
  return handle(
    await fetch(`/api/boards/${encodeURIComponent(boardId)}`, {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify({ edits })
    })
  );
}

export async function deleteBoard(id: string): Promise<{ ok: boolean }> {
  return handle(await fetch(`/api/boards/${encodeURIComponent(id)}`, { method: 'DELETE' }));
}

export async function moveItem(
  boardId: string,
  itemId: string,
  destinationId: string,
  operationId: string
): Promise<{ moved: MovedPin }> {
  return handle(
    await fetch(`/api/boards/${encodeURIComponent(boardId)}/move-item`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ itemId, destinationId, operationId })
    })
  );
}

export async function loadDemoAssets(boardId: string): Promise<{ board: Board; added: Item[] }> {
  return handle(await fetch(`/api/boards/${encodeURIComponent(boardId)}/demo`, { method: 'POST' }));
}

export async function uploadAssetFile(
  boardId: string,
  file: File,
  title?: string
): Promise<{ item: Item; board: Board }> {
  return handle(
    await fetch(`/api/boards/${encodeURIComponent(boardId)}/assets`, {
      method: 'POST',
      headers: {
        'Content-Type': file.type || 'application/octet-stream',
        'X-Filename': encodeURIComponent(file.name || 'pasted.png'),
        'X-Title': encodeURIComponent(title || '')
      },
      body: file
    })
  );
}

export async function importAssetUrl(
  boardId: string,
  url: string,
  title = '',
  extra: ImportOptions = {}
): Promise<{ item: Item; board: Board }> {
  return handle(
    await fetch(`/api/boards/${encodeURIComponent(boardId)}/assets-url`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ url, title, ...extra })
    })
  );
}

export async function discoverBoardReferences(
  boardId: string,
  payload: DiscoveryOptions
): Promise<DiscoveryResult> {
  return handle(
    await fetch(`/api/boards/${encodeURIComponent(boardId)}/discover`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(payload)
    })
  );
}

export async function submitCritique(
  boardId: string,
  payload: CritiqueInput
): Promise<{ critique: Critique; board: Board }> {
  return handle(
    await fetch(`/api/boards/${encodeURIComponent(boardId)}/critiques`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(payload)
    })
  );
}

export async function exportBoard(
  boardId: string,
  board: Board,
  contactSheetBase64: string | null
): Promise<ExportResult> {
  return handle(
    await fetch(`/api/boards/${encodeURIComponent(boardId)}/export`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ board, contactSheetBase64 })
    })
  );
}

// Track whole operations, including audio encoding and sequential file uploads.
const pendingUpdates = new Map<string, Set<Promise<unknown>>>();

export async function trackBoardUpdate<T>(id: string, operation: Promise<T>) {
  const pending = pendingUpdates.get(id) || new Set();
  pendingUpdates.set(id, pending);
  pending.add(operation);
  try {
    return await operation;
  } finally {
    pending.delete(operation);
    if (!pending.size) pendingUpdates.delete(id);
  }
}

export async function getExportSnapshot(id: string, flushEdits: (id: string) => Promise<unknown>) {
  let pending = pendingUpdates.get(id);
  while (pending) {
    await Promise.all(pending);
    pending = pendingUpdates.get(id);
  }
  await flushEdits(id);
  const { board } = await getBoard(id);
  return board;
}
