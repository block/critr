import type { Angle, DiscoveryOptions } from '../../src/discovery.ts';
import type { Board, Segment } from '../../src/model.ts';
import { hexToRgb, perceptualDistance, summarizePalette } from './colors.ts';
import { STOPWORDS } from './stopwords.ts';
import {
  DESIGN_PHRASES,
  EDITORIAL_SIGNAL_WORDS,
  META_TOOL_PATTERNS,
  UI_SIGNAL_WORDS
} from './vocabulary.ts';

export type SearchBoard = Partial<Pick<Board, 'title' | 'description' | 'swatches' | 'items'>> & {
  critiques?: { segments: Pick<Segment, 'text' | 'stance'>[] }[];
};

export function isMetaToolRemark(text: string) {
  return META_TOOL_PATTERNS.some((re) => re.test(text));
}

function extractConceptsFromText(texts: string[] = []) {
  const combined = texts.join(' . ').toLowerCase();
  const phraseHits: string[] = [];
  const seen = new Set();

  for (const phrase of DESIGN_PHRASES) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${escaped}\\b`, 'i');
    if (re.test(combined) && !seen.has(phrase)) {
      // Avoid adding a shorter sub-phrase already covered by a richer phrase (e.g., "circle" after "circular buttons")
      const alreadyCovered = phraseHits.some(
        (existing) => existing.includes(phrase) || phrase.includes(existing)
      );
      if (!alreadyCovered) {
        seen.add(phrase);
        phraseHits.push(phrase);
      }
    }
  }

  const tokenFreq = new Map<string, number>();
  for (const text of texts) {
    const tokens = text
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
    for (const tok of tokens) {
      tokenFreq.set(tok, (tokenFreq.get(tok) || 0) + 1);
    }
  }

  const extraTokens = [...tokenFreq.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([w]) => w)
    .filter((w) => !phraseHits.some((p) => p.includes(w)))
    .slice(0, 10);

  return { phraseHits, extraTokens };
}

function detectDomainMode(board: SearchBoard, positiveTexts: string[]) {
  const corpus = [board.title || '', board.description || '', ...positiveTexts]
    .join(' ')
    .toLowerCase();

  let uiScore = 0;
  let edScore = 0;
  for (const w of UI_SIGNAL_WORDS) {
    if (new RegExp(`\\b${w.replace(/\s+/g, '\\s+')}\\b`).test(corpus)) uiScore += 1;
  }
  for (const w of EDITORIAL_SIGNAL_WORDS) {
    if (new RegExp(`\\b${w.replace(/\s+/g, '\\s+')}\\b`).test(corpus)) edScore += 1;
  }
  if (uiScore >= edScore + 2) return 'ui';
  if (edScore >= uiScore + 2) return 'editorial';
  if (uiScore > edScore && uiScore >= 2) return 'ui';
  if (edScore > uiScore && edScore >= 2) return 'editorial';
  return 'mixed';
}

function collectBoardSwatches(board: SearchBoard) {
  const raw = [...(board.swatches || []), ...(board.items || []).flatMap((it) => it.palette || [])];
  const unique: string[] = [];
  for (const hex of raw) {
    const rgb = hexToRgb(hex);
    if (!rgb) continue;
    if (unique.every((u) => perceptualDistance(hexToRgb(u), rgb) > 36)) {
      unique.push(hex.toUpperCase());
      if (unique.length >= 10) break;
    }
  }
  return unique;
}

function cleanQuery(parts: string[] = [], maxWords = 6) {
  const words = [];
  const seen = new Set();
  for (const part of parts) {
    if (!part) continue;
    const tokens = String(part)
      .trim()
      .split(/\s+/)
      .map((w) => w.replace(/[^a-zA-Z0-9-]/g, ''))
      .filter(Boolean);
    const fresh = tokens.filter((t) => !seen.has(t.toLowerCase()));
    if (!fresh.length) continue;
    // Keep multi-word phrases intact rather than chopping "corner radius" -> "corner"
    if (words.length > 0 && words.length + fresh.length > maxWords) continue;
    for (const w of fresh) {
      seen.add(w.toLowerCase());
      words.push(w);
      if (words.length >= maxWords) return words.join(' ');
    }
  }
  return words.join(' ');
}

function critiqueTexts(board: SearchBoard) {
  const segments = (board.critiques || []).flatMap((c) => c.segments || []);

  const positiveTexts = [];
  const avoidTexts = [];
  for (const seg of segments) {
    const txt = (seg.text || '').trim();
    if (!txt || isMetaToolRemark(txt)) continue;
    if (seg.stance === 'avoid') avoidTexts.push(txt);
    else positiveTexts.push(txt);
  }
  return { positiveTexts, avoidTexts };
}
const anchors = {
  ui: ['minimal ui', 'interface design', 'product design'],
  editorial: ['editorial collage', 'mixed media art', 'graphic design poster'],
  mixed: ['visual design', 'art direction', 'creative direction']
};

function uniqueAngles(angles: Angle[]) {
  const seenQ = new Set();
  const deduped = [];
  for (const a of angles) {
    const key = a.query.toLowerCase();
    if (!key || seenQ.has(key)) continue;
    seenQ.add(key);
    deduped.push(a);
    if (deduped.length >= 3) break;
  }
  return deduped;
}

function composeAngles(
  mode: keyof typeof anchors,
  pool: string[],
  colorTerms: string[],
  titleToken: string,
  extraPrompt: string
) {
  const [laneAnchor, secondAnchor, thirdAnchor] = anchors[mode];
  // Distribute distinct phrases cleanly across 3 intersecting angles (zero overlap!)
  const pick = (indices: number[]) => indices.map((i) => pool[i]).filter(Boolean);
  const g1 = pick([0, 1]);
  const g2 = pick([2, 3]);
  const g3 = pick([4, 5]);

  const angles = [];

  if (extraPrompt.trim()) {
    angles.push({
      id: 'angle_steer',
      label: 'Your Steer',
      query: cleanQuery([extraPrompt, g1[0] || laneAnchor, colorTerms[0]], 6),
      rationale: `Blends "${extraPrompt.trim()}" with your board direction`
    });
  }

  angles.push({
    id: 'angle_core',
    label: 'Combined Direction',
    query: cleanQuery([laneAnchor, g1[0], g1[1], colorTerms[0]], 6),
    rationale: g1.length
      ? `${g1.join(' + ')} in ${colorTerms[0] || 'your palette'}`
      : `Core direction from "${titleToken || 'board'}"`
  });

  angles.push({
    id: 'angle_craft',
    label: mode === 'ui' ? 'Tactile & Palette' : 'Texture & Craft',
    query: cleanQuery([secondAnchor, g2[0], g2[1], colorTerms[1] || colorTerms[0]], 6),
    rationale: g2.length
      ? `${g2.join(' + ')} with ${colorTerms[1] || colorTerms[0] || 'matching tones'}`
      : `Materiality and surface treatment`
  });

  angles.push({
    id: 'angle_form',
    label: mode === 'ui' ? 'Form & Interaction' : 'Composition & Mood',
    query: cleanQuery([thirdAnchor, g3[0], g3[1] || g1[0], colorTerms[0]], 6),
    rationale: g3.length
      ? `${g3.join(' + ')} in fresh compositions`
      : `Compositional riffs on the same mood`
  });
  return uniqueAngles(angles);
}

export function buildHeuristicAngles(
  board: SearchBoard,
  { extraPrompt = '', passedNotes = [] }: DiscoveryOptions = {}
) {
  const { positiveTexts, avoidTexts } = critiqueTexts(board);
  const swatches = collectBoardSwatches(board);
  const colorTerms = summarizePalette(swatches);
  const { phraseHits, extraTokens } = extractConceptsFromText([
    board.title || '',
    board.description || '',
    ...positiveTexts,
    extraPrompt
  ]);
  const { phraseHits: avoidPhrases, extraTokens: avoidTokens } =
    extractConceptsFromText(avoidTexts);
  const mode = detectDomainMode(board, positiveTexts);

  const titleToken =
    board.title && !/^(untitled|test|board\s*\d*|my first moodboard)$/i.test(board.title.trim())
      ? board.title.trim()
      : '';
  const angles = composeAngles(
    mode,
    [...phraseHits, ...extraTokens],
    colorTerms,
    titleToken,
    extraPrompt
  );
  return {
    mode,
    swatches,
    colorTerms,
    keepConcepts: [...new Set([...phraseHits, ...extraTokens])].slice(0, 14),
    avoidTerms: [...new Set([...avoidPhrases, ...avoidTokens, ...passedNotes])].slice(0, 12),
    angles
  };
}
