import type { Segment } from '../../src/model.ts';
import type { References } from './references.ts';
import type { buildTokens } from './tokens.ts';

type Tokens = ReturnType<typeof buildTokens>;

function fmtTime(ms = 0) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function note(s: Segment, art: string | undefined) {
  const tag = s.stance === 'avoid' ? 'AVOID' : s.stance === 'keep' ? 'KEEP' : 'NOTE';
  const loc = [];
  if (s.box) {
    loc.push(art ? `cropped region \`./${art}\`` : 'crop unavailable');
    if (art && !s.box.coordinateSpace) loc.push('older selection may not match the preview');
  }
  if (typeof s.mediaTime === 'number')
    loc.push(`video @ ${s.mediaTime.toFixed(1)}s${art ? ` (\`./${art}\`)` : ''}`);
  if (s.anchorType === 'sound_play') loc.push('played sound');
  const locSuffix = loc.length ? ` _[${loc.join(', ')}]_` : '';
  return `- **[${tag} · ${(s.dimensions || ['mood']).join(', ')}]** "${s.text}"${locSuffix}`;
}

function appendReferences(
  lines: string[],
  { board, segments, copiedRefMap, segmentArtifacts }: References
) {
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
      for (const s of itemSegs) lines.push(note(s, segmentArtifacts.get(s)));
    } else {
      lines.push('- *(Pinned on board without spoken callouts.)*');
    }
    lines.push('');
  }

  appendBoardNotes(lines, segments);
}

function appendBoardNotes(lines: string[], segments: Segment[]) {
  const boardLevelSegs = segments.filter((s) => !s.itemId);
  if (boardLevelSegs.length) {
    lines.push('### Overall Board Notes');
    for (const s of boardLevelSegs) {
      const tag = s.stance === 'avoid' ? 'AVOID' : s.stance === 'keep' ? 'KEEP' : 'NOTE';
      lines.push(`- **[${tag}]** "${s.text}"`);
    }
    lines.push('');
  }
}

function appendTranscripts(lines: string[], { board, itemById }: References) {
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

function appendGuardrails(
  lines: string[],
  { keep: keepRules, avoid: avoidRules }: Tokens['principles']
) {
  lines.push('### Keep / Lean Into');
  if (keepRules.length) {
    for (const r of keepRules) lines.push(`- ${r}`);
  } else {
    lines.push(
      '- *(No explicit keep notes tagged yet — infer from per-reference critique below.)*'
    );
  }
  lines.push('');
  lines.push('### Ignore / Avoid (Anti-Patterns)');
  if (avoidRules.length) {
    for (const r of avoidRules) lines.push(`- ${r}`);
  } else {
    lines.push('- *(No explicit anti-patterns tagged.)*');
  }
  lines.push('');
}

export function renderDirection(references: References, tokens: Tokens, hasContactSheet: boolean) {
  const { board } = references;
  const {
    palette: { extractedSwatches },
    audioReferences
  } = tokens;
  const lines: string[] = [];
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
  appendGuardrails(lines, tokens.principles);
  nextSection('Per-Reference Breakdown');
  appendReferences(lines, references);
  if ((board.critiques || []).length) {
    nextSection('Raw Critique Transcripts');
    appendTranscripts(lines, references);
  }
  return lines.join('\n');
}
