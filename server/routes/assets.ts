import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ImportOptions, Item } from '../../src/model.ts';
import { boardDir, readBoard, updateBoard } from '../board-store.ts';
import { type BoardRequest, readBodyBuffer, readJsonBody, sendJson } from '../http.ts';
import {
  detectKind,
  extractAudioWaveform,
  extractVideoPoster,
  generateDemoAssets,
  probeMedia
} from '../media.ts';
import { BROWSER_USER_AGENT } from '../user-agent.ts';

export async function addDemo({ id, res }: BoardRequest) {
  await readBoard(id);
  const mediaDir = path.join(boardDir(id), 'media');
  const demoItems = await generateDemoAssets(mediaDir);
  const board = await updateBoard(id, (current) => ({
    ...current,
    items: [...(current.items || []), ...demoItems]
  }));
  return sendJson(res, 200, { board, added: demoItems });
}

function mediaExtension(contentType: string, fallback: string) {
  if (contentType.includes('mp4')) return '.mp4';
  if (contentType.includes('webm')) return '.webm';
  if (contentType.includes('mpeg')) return '.mp3';
  if (contentType.includes('wav')) return '.wav';
  return fallback;
}

function remoteExtension(urlPath: string, contentType: string) {
  const ext = path.extname(urlPath).split('?')[0].toLowerCase();
  if (ext && ext.length <= 5) return ext;
  if (contentType.includes('png')) return '.png';
  if (contentType.includes('webp')) return '.webp';
  if (contentType.includes('gif')) return '.gif';
  return mediaExtension(contentType, '.jpg');
}

async function addMedia(
  id: string,
  fullPath: string,
  contentType: string,
  details: Pick<Item, 'title' | 'palette' | 'sourceUrl'>
) {
  const uniqueName = path.basename(fullPath);
  const mediaDir = path.dirname(fullPath);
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
    ...details,
    kind,
    filename: uniqueName,
    poster,
    waveform,
    duration: meta.duration,
    width: meta.width,
    height: meta.height,
    createdAt: Date.now()
  };

  const board = await updateBoard(id, (current) => ({
    ...current,
    items: [...(current.items || []), item]
  }));
  return { item, board };
}

export async function uploadAsset({ id, req, res }: BoardRequest) {
  await readBoard(id);
  const rawName = decodeURIComponent(String(req.headers['x-filename'] || 'upload.png'));
  const contentType = req.headers['content-type'] || 'application/octet-stream';
  const ext = path.extname(rawName) || mediaExtension(contentType, '.png');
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
  return sendJson(
    res,
    201,
    await addMedia(id, fullPath, contentType, {
      title:
        decodeURIComponent(String(req.headers['x-title'] || '')) ||
        path.basename(rawName, path.extname(rawName)),
      palette: []
    })
  );
}

export async function importAsset({ id, req, res }: BoardRequest) {
  await readBoard(id);
  const body = await readJsonBody<ImportOptions & { url: string; title?: string }>(req);
  const targetUrl = (body.url || '').trim();
  const fallbackUrl = (body.fallbackUrl || '').trim();
  if (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://')) {
    return sendJson(res, 400, { error: 'Provide an http(s) URL' });
  }
  const fetchOpts = {
    headers: {
      'User-Agent': BROWSER_USER_AGENT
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
  const ext = remoteExtension(urlPath, contentType);
  const safeBase = (path.basename(urlPath, path.extname(urlPath)) || 'clipped')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .slice(0, 36);
  const uniqueName = `${safeBase}-${randomUUID()}${ext}`;
  const mediaDir = path.join(boardDir(id), 'media');
  await fs.mkdir(mediaDir, { recursive: true });
  const fullPath = path.join(mediaDir, uniqueName);
  const ab = await resp.arrayBuffer();
  await fs.writeFile(fullPath, Buffer.from(ab));
  return sendJson(
    res,
    201,
    await addMedia(id, fullPath, contentType, {
      title: body.title || safeBase.replace(/-/g, ' '),
      sourceUrl: body.sourcePageUrl || targetUrl,
      palette: Array.isArray(body.swatches) ? body.swatches.slice(0, 5) : []
    })
  );
}
