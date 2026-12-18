import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { exportFolderName, slugify } from '../src/lib/exportPath.ts';
import type { Board, Segment } from '../src/model.ts';
import { cropImageRegion, extractVideoFrame } from './media.ts';

function fmtTime(ms = 0) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export async function exportBoardToLocalFolder({
  board,
  workspaceMediaDir,
  contactSheetBase64
}: {
  board: Board;
  workspaceMediaDir: string;
  contactSheetBase64?: string | null;
}) {
  const root = path.join(os.homedir(), 'moodboards');
  await fs.mkdir(root, { recursive: true });
  const name = exportFolderName(board);
  const destination = path.join(root, name);
  const backup = path.join(root, `.${name}-previous`);
  const staging = await fs.mkdtemp(path.join(root, `.${name}-staging-`));
  try {
    // A restart between renames leaves the last good export in the backup.
    if (await exists(backup)) {
      if (await exists(destination)) await fs.rm(backup, { recursive: true });
      else await fs.rename(backup, destination);
    }
    const result = await writeDirectionPack(board, workspaceMediaDir, contactSheetBase64, staging);
    const replace = await exists(destination);
    if (replace) await fs.rename(destination, backup);
    try {
      await fs.rename(staging, destination);
    } catch (error) {
      if (replace) await fs.rename(backup, destination);
      throw error;
    }
    if (replace) await fs.rm(backup, { recursive: true }).catch(() => {});
    return { ...result, exportPath: destination };
  } finally {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
  }
}

async function exists(file: string) {
  try {
    await fs.stat(file);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

async function writeDirectionPack(
  board: Board,
  workspaceMediaDir: string,
  contactSheetBase64: string | null | undefined,
  exportRoot: string
) {
  const slug = slugify(board.title);
  const refsDir = path.join(exportRoot, 'refs');
  await fs.mkdir(refsDir, { recursive: true });

  const itemById = new Map((board.items || []).map((it) => [it.id, it]));
  const copiedRefMap = new Map<string, string>();

  // Copy source assets into refs/
  for (const item of board.items || []) {
    const src = path.join(workspaceMediaDir, item.filename);
    const dst = path.join(refsDir, item.filename);
    await fs.copyFile(src, dst);
    copiedRefMap.set(item.id, `refs/${item.filename}`);
    if (item.poster) {
      const pSrc = path.join(workspaceMediaDir, item.poster);
      const pDst = path.join(refsDir, item.poster);
      await fs.copyFile(pSrc, pDst).catch(() => {});
    }
  }

  // Generate cropped region PNGs and video keyframes for critique segments
  const segments = (board.critiques || []).flatMap((c) =>
    (c.segments || []).map((s) => ({ ...s, critiqueTitle: c.title, critiqueAt: c.createdAt }))
  );

  // Legacy recordings can share segment IDs and overwrite each other's cached frame.
  const frameOwners = new Map<string, Segment | null>();
  for (const seg of segments) {
    if (!seg.keyframeFile) continue;
    const file = path.basename(seg.keyframeFile);
    const owner = frameOwners.get(file);
    if (owner === undefined) frameOwners.set(file, seg);
    else if (owner && (owner.itemId !== seg.itemId || owner.mediaTime !== seg.mediaTime)) {
      frameOwners.set(file, null);
    }
  }
  const segmentArtifacts = new Map<Segment, string>();
  let calloutIndex = 0;

  for (const seg of segments) {
    const item = seg.itemId ? itemById.get(seg.itemId) : null;
    if (!item) continue;
    const srcPath = path.join(workspaceMediaDir, item.filename);

    if (seg.box && item.kind === 'image') {
      calloutIndex += 1;
      const cropName = `callout-${String(calloutIndex).padStart(2, '0')}-${slugify(item.title)}.png`;
      const ok = await cropImageRegion(srcPath, seg.box, path.join(refsDir, cropName));
      if (ok) segmentArtifacts.set(seg, `refs/${cropName}`);
    } else if (typeof seg.mediaTime === 'number' && item.kind === 'video') {
      calloutIndex += 1;
      const frameName = `keyframe-${String(calloutIndex).padStart(2, '0')}-${slugify(item.title)}-${seg.mediaTime.toFixed(1)}s.png`;
      const framePath = path.join(refsDir, frameName);
      const file = seg.keyframeFile && path.basename(seg.keyframeFile);
      const copied =
        file &&
        frameOwners.get(file) &&
        (await fs.copyFile(path.join(workspaceMediaDir, file), framePath).then(
          () => true,
          () => false
        ));
      const ok = copied || (await extractVideoFrame(srcPath, seg.mediaTime, framePath));
      if (ok) segmentArtifacts.set(seg, `refs/${frameName}`);
    }
  }

  // Write annotated contact-sheet.png if provided by browser canvas
  let hasContactSheet = false;
  if (contactSheetBase64?.startsWith('data:image/png;base64,')) {
    const buf = Buffer.from(contactSheetBase64.replace(/^data:image\/png;base64,/, ''), 'base64');
    await fs.writeFile(path.join(exportRoot, 'contact-sheet.png'), buf);
    hasContactSheet = true;
  }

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
      keepRules.push({ text: clean, itemId: seg.itemId || null });
    } else if (seg.stance === 'avoid' && !avoidSeen.has(key)) {
      avoidSeen.add(key);
      avoidRules.push({ text: clean, itemId: seg.itemId || null });
    }
  }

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
  const tokens = {
    board: board.title,
    slug,
    exportedAt: new Date().toISOString(),
    palette: {
      extractedSwatches
    },
    audioReferences,
    principles: {
      keep: keepRules.map((r) => r.text),
      avoid: avoidRules.map((r) => r.text)
    },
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

  await fs.writeFile(path.join(exportRoot, 'tokens.json'), JSON.stringify(tokens, null, 2), 'utf8');

  // Build crisp, high-signal DIRECTION.md
  const lines = [];
  let sectionNum = 0;
  const nextSection = (title: string) => {
    sectionNum += 1;
    lines.push(`## ${sectionNum}. ${title}`);
    lines.push('');
  };

  lines.push(`# Creative Direction: ${board.title}`);
  lines.push('');
  lines.push(
    `> Exported from Critr on ${new Date().toISOString().slice(0, 10)}. Read this file alongside \`tokens.json\`${hasContactSheet ? ' and `contact-sheet.png`' : ''} before designing or building.`
  );
  lines.push('');
  if (board.description) {
    lines.push(board.description);
    lines.push('');
  }

  if (hasContactSheet) {
    nextSection('Visual Contact Sheet');
    lines.push(
      'Open `./contact-sheet.png` first for a numbered visual overview of every reference, highlighted crop, and video keyframe mentioned in the critique.'
    );
    lines.push('');
  }

  if (extractedSwatches.length || audioReferences.length) {
    nextSection('Extracted Palette & Sensory Cues');
    if (extractedSwatches.length) {
      lines.push(`- **Extracted Swatches:** ${extractedSwatches.map((c) => `\`${c}\``).join(' ')}`);
    }
    if (audioReferences.length) {
      const sParts = audioReferences.map(
        (a) =>
          `**${a.title}** (\`${a.file}\`${a.durationSec ? `, ${a.durationSec.toFixed(1)}s` : ''})`
      );
      lines.push(`- **Audio References:** ${sParts.join(' · ')}`);
    }
    lines.push('');
  }

  nextSection('Direction Guardrails (Keep vs. Avoid)');
  lines.push('### Keep / Lean Into');
  if (keepRules.length) {
    for (const r of keepRules) lines.push(`- ${r.text}`);
  } else {
    lines.push(
      '- *(No explicit keep notes tagged yet — infer from per-reference critique below.)*'
    );
  }
  lines.push('');
  lines.push('### Ignore / Avoid (Anti-Patterns)');
  if (avoidRules.length) {
    for (const r of avoidRules) lines.push(`- ${r.text}`);
  } else {
    lines.push('- *(No explicit anti-patterns tagged.)*');
  }
  lines.push('');

  nextSection('Per-Reference Breakdown');
  for (const item of board.items || []) {
    const itemSegs = segments.filter((s) => s.itemId === item.id);
    const refPath = copiedRefMap.get(item.id) || item.filename;
    lines.push(`### ${item.title} (${item.kind})`);
    lines.push(
      `- **File:** \`./${refPath}\`${
        item.palette?.length
          ? ` · **Swatches:** ${item.palette
              .slice(0, 5)
              .map((c) => `\`${c}\``)
              .join(' ')}`
          : ''
      }`
    );
    if (itemSegs.length) {
      for (const s of itemSegs) {
        const tag = s.stance === 'avoid' ? 'AVOID' : s.stance === 'keep' ? 'KEEP' : 'NOTE';
        const art = segmentArtifacts.get(s);
        const loc = [];
        if (s.box) loc.push(`cropped region \`./${art || ''}\``);
        if (typeof s.mediaTime === 'number')
          loc.push(`video @ ${s.mediaTime.toFixed(1)}s${art ? ` (\`./${art}\`)` : ''}`);
        if (s.anchorType === 'sound_play') loc.push('played sound');
        const locSuffix = loc.length ? ` _[${loc.join(', ')}]_` : '';
        lines.push(
          `- **[${tag} · ${(s.dimensions || ['mood']).join(', ')}]** "${s.text}"${locSuffix}`
        );
      }
    } else {
      lines.push('- *(Pinned on board without spoken callouts.)*');
    }
    lines.push('');
  }

  const boardLevelSegs = segments.filter((s) => !s.itemId);
  if (boardLevelSegs.length) {
    lines.push('### Overall Board Notes');
    for (const s of boardLevelSegs) {
      const tag = s.stance === 'avoid' ? 'AVOID' : s.stance === 'keep' ? 'KEEP' : 'NOTE';
      lines.push(`- **[${tag}]** "${s.text}"`);
    }
    lines.push('');
  }

  if ((board.critiques || []).length) {
    nextSection('Raw Critique Transcripts');
    for (const c of board.critiques) {
      lines.push(`### ${c.title || 'Voice Critique'} (${new Date(c.createdAt).toLocaleString()})`);
      for (const s of c.segments || []) {
        const refItem = s.itemId ? itemById.get(s.itemId) : null;
        const who = refItem ? ` → *${refItem.title}*` : '';
        lines.push(`- \`[${fmtTime(s.startMs)}]\`${who}: ${s.text}`);
      }
      lines.push('');
    }
  }

  const mdContent = lines.join('\n');
  await fs.writeFile(path.join(exportRoot, 'DIRECTION.md'), mdContent, 'utf8');

  return {
    files: [
      'DIRECTION.md',
      'tokens.json',
      ...(hasContactSheet ? ['contact-sheet.png'] : []),
      'refs/'
    ],
    markdown: mdContent
  };
}
