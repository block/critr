const JSON_HEADERS = { 'Content-Type': 'application/json' };

async function handle(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export function mediaUrl(boardId, filename) {
  if (!boardId || !filename) return '';
  return `/api/boards/${encodeURIComponent(boardId)}/media/${encodeURIComponent(filename)}`;
}

export async function listBoards() {
  return handle(await fetch('/api/boards'));
}

export async function createBoard(title, description = '') {
  return handle(
    await fetch('/api/boards', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ title, description })
    })
  );
}

export async function getBoard(id) {
  return handle(await fetch(`/api/boards/${encodeURIComponent(id)}`));
}

export async function saveBoardEdits(boardId, edits) {
  return handle(
    await fetch(`/api/boards/${encodeURIComponent(boardId)}`, {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify({ edits })
    })
  );
}

export async function deleteBoard(id) {
  return handle(
    await fetch(`/api/boards/${encodeURIComponent(id)}`, { method: 'DELETE' })
  );
}

export async function moveItem(boardId, itemId, destinationId, operationId) {
  return handle(await fetch(`/api/boards/${encodeURIComponent(boardId)}/move-item`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ itemId, destinationId, operationId })
  }));
}

export async function loadDemoAssets(boardId) {
  return handle(
    await fetch(`/api/boards/${encodeURIComponent(boardId)}/demo`, { method: 'POST' })
  );
}

export async function uploadAssetFile(boardId, file, title) {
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

export async function importAssetUrl(boardId, url, title = '', extra = {}) {
  return handle(
    await fetch(`/api/boards/${encodeURIComponent(boardId)}/assets-url`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ url, title, ...extra })
    })
  );
}

export async function discoverBoardReferences(boardId, payload = {}) {
  return handle(
    await fetch(`/api/boards/${encodeURIComponent(boardId)}/discover`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(payload)
    })
  );
}

export async function submitCritique(boardId, payload) {
  return handle(
    await fetch(`/api/boards/${encodeURIComponent(boardId)}/critiques`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(payload)
    })
  );
}

export async function exportBoard(boardId, board, contactSheetBase64) {
  return handle(
    await fetch(`/api/boards/${encodeURIComponent(boardId)}/export`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ board, contactSheetBase64 })
    })
  );
}

// Track whole operations, including audio encoding and sequential file uploads.
const pendingUpdates = new Map();

export async function trackBoardUpdate(id, operation) {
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

export async function getExportSnapshot(id, flushEdits) {
  while (pendingUpdates.has(id)) {
    await Promise.all(pendingUpdates.get(id));
  }
  await flushEdits(id);
  const { board } = await getBoard(id);
  return board;
}
