import { slugify } from '../../src/lib/exportPath.ts';
import type { Segment } from '../../src/model.ts';
import type { References } from './references.ts';

function principles(segments: Segment[]) {
  // Derive Keep / Avoid guardrails directly from current critique segments (so inline edits/deletes stay authoritative)
  const keepSeen = new Set();
  const avoidSeen = new Set();
  const keepRules = [];
  const avoidRules = [];

  for (const seg of segments) {
    const clean = String(seg.text || '').trim();
    if (clean.length < 4) continue;
    const key = clean.toLowerCase();
    if (seg.stance === 'keep' && !keepSeen.has(key)) {
      keepSeen.add(key);
      keepRules.push(clean);
    } else if (seg.stance === 'avoid' && !avoidSeen.has(key)) {
      avoidSeen.add(key);
      avoidRules.push(clean);
    }
  }
  return { keep: keepRules, avoid: avoidRules };
}

export function buildTokens({ board, segments, copiedRefMap, segmentArtifacts }: References) {
  const slug = slugify(board.title);
  // Collect real swatches extracted from references (prioritizing board.swatches and per-item palettes)
  const itemSwatches = (board.items || []).flatMap((it) => it.palette || []);
  const extractedSwatches = Array.from(
    new Set(
      [...(board.swatches || []), ...itemSwatches, ...(board.vibe?.swatches || [])].filter(Boolean)
    )
  ).slice(0, 12);

  // Collect pinned audio references directly from board items
  const audioReferences = (board.items || [])
    .filter((it) => it.kind === 'audio')
    .map((it) => ({
      id: it.id,
      title: it.title,
      file: copiedRefMap.get(it.id) || null,
      durationSec: it.duration || null
    }));

  // Build clean, grounded tokens.json (no synthetic preset defaults)
  return {
    board: board.title,
    slug,
    exportedAt: new Date().toISOString(),
    palette: {
      extractedSwatches
    },
    audioReferences,
    principles: principles(segments),
    references: (board.items || []).map((it) => ({
      id: it.id,
      title: it.title,
      kind: it.kind,
      file: copiedRefMap.get(it.id) || null,
      palette: it.palette || [],
      notes: segments
        .filter((s) => s.itemId === it.id)
        .map((s) => ({
          stance: s.stance,
          dimensions: s.dimensions,
          text: s.text,
          artifact: segmentArtifacts.get(s) || null,
          mediaTime: s.mediaTime,
          box: s.box
        }))
    }))
  };
}
