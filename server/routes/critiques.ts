import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Board, Critique, CritiqueInput, Rule, Segment, Transcript } from '../../src/model.ts';
import { boardDir, readBoard, updateBoard } from '../board-store.ts';
import { type BoardRequest, readJsonBody, sendJson } from '../http.ts';
import { extractVideoFrame } from '../media.ts';
import { bindTimelineToSegments, transcribeAudio } from '../whisper.ts';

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

async function transcript(body: CritiqueInput, mediaDir: string) {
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
  return rawSegments;
}

async function extractKeyframes(original: Board, bound: Segment[], mediaDir: string) {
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
}

export async function submitCritique({ id, req, res }: BoardRequest) {
  const original = await readBoard(id);
  const body = await readJsonBody<CritiqueInput>(req);
  const recordingId =
    body.audioBase64 && typeof body.requestId === 'string' && /^[a-f0-9-]{36}$/.test(body.requestId)
      ? body.requestId
      : null;
  const saved =
    recordingId && original.critiques.find((critique) => critique.requestId === recordingId);
  if (saved) return sendJson(res, 200, { critique: saved, board: original });
  const mediaDir = path.join(boardDir(id), 'media');
  await fs.mkdir(mediaDir, { recursive: true });
  const rawSegments = await transcript(body, mediaDir);
  const bound = bindTimelineToSegments(rawSegments, body.timeline || []);

  if (body.audioBase64 && !bound.length) {
    return sendJson(res, 422, {
      error: 'No speech detected. Retry or discard the recording.'
    });
  }
  await extractKeyframes(original, bound, mediaDir);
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
    existing = recordingId ? critiques.find((entry) => entry.requestId === recordingId) : undefined;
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
