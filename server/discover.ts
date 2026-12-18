import type {
  Angle,
  AngleHit,
  Candidate,
  DiscoveryOptions,
  DiscoveryResult,
  SearchHit
} from '../src/discovery.ts';
import type { Board, Segment } from '../src/model.ts';

type SearchBoard = Partial<Pick<Board, 'title' | 'description' | 'swatches' | 'items'>> & {
  critiques?: { segments: Pick<Segment, 'text' | 'stance'>[] }[];
};
type RGB = { r: number; g: number; b: number };
type Provider = (query: string, count: number) => Promise<SearchHit[]>;
type Search = (provider: Provider, query: string, count: number) => Promise<SearchHit[]>;
type RankedHit = AngleHit & { metadata: ReturnType<typeof scoreMetadata> };

interface OpenverseImage {
  url: string;
  title?: string;
  width?: number;
  height?: number;
  license?: string;
  creator?: string;
  thumbnail?: string;
  foreign_landing_url?: string;
  tags?: { name: string }[];
}
interface WikimediaPage {
  title: string;
  imageinfo?: {
    url: string;
    mime: string;
    thumburl?: string;
    descriptionurl?: string;
    width?: number;
    height?: number;
    thumbwidth?: number;
    thumbheight?: number;
  }[];
}
interface ArenaBlock {
  id?: number;
  title?: string;
  generated_title?: string;
  description?: string;
  user?: { full_name?: string };
  source?: { url?: string };
  image?: Partial<
    Record<
      'original' | 'display' | 'large' | 'square',
      { url: string; width?: number; height?: number }
    >
  >;
}

import { spawn } from 'node:child_process';
import fsSync from 'node:fs';

function resolveBin(envKey: string, name: string): string {
  const configured = process.env[envKey];
  if (configured) return configured;
  for (const dir of ['/opt/homebrew/bin', '/usr/local/bin']) {
    const candidate = `${dir}/${name}`;
    if (fsSync.existsSync(candidate)) return candidate;
  }
  return name;
}

const FFMPEG = resolveBin('FFMPEG_BIN', 'ffmpeg');

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'that',
  'this',
  'with',
  'from',
  'just',
  'like',
  'really',
  'very',
  'some',
  'here',
  'there',
  'then',
  'when',
  'where',
  'what',
  'which',
  'into',
  'onto',
  'over',
  'about',
  'also',
  'more',
  'most',
  'much',
  'many',
  'such',
  'only',
  'even',
  'still',
  'both',
  'each',
  'same',
  'other',
  'different',
  'kind',
  'sort',
  'thing',
  'things',
  'stuff',
  'way',
  'ways',
  'part',
  'overall',
  'general',
  'going',
  'have',
  'has',
  'had',
  'been',
  'being',
  'were',
  'was',
  'are',
  'its',
  'they',
  'them',
  'their',
  'your',
  'you',
  'our',
  'can',
  'could',
  'would',
  'should',
  'will',
  'want',
  'love',
  'cool',
  'good',
  'great',
  'nice',
  'pretty',
  'actually',
  'okay',
  'yeah',
  'sorry',
  'know',
  'think',
  'feel',
  'feels',
  'look',
  'looks',
  'looking',
  'make',
  'makes',
  'made',
  'using',
  'used',
  'use',
  'come',
  'comes',
  'coming',
  'create',
  'created',
  'little',
  'bit',
  'lot',
  'all',
  'one',
  'two',
  'three',
  'these',
  'those',
  'how',
  'why',
  'not',
  'don',
  'doesn',
  'didn',
  'isn',
  'aren',
  'cant',
  'wont',
  'example',
  'examples',
  'version',
  'play',
  'mind',
  'particular',
  'particularly',
  'similarly',
  'especially',
  'basically',
  'literally',
  'interesting',
  'behind',
  'front',
  'top',
  'around',
  'across',
  'between',
  'while',
  'through',
  'well',
  'too',
  'color',
  'colors',
  'coloring',
  'palette',
  'design',
  'image',
  'images',
  'photo',
  'photos',
  'style',
  'styling',
  'effect',
  'effects',
  'element',
  'elements',
  'background',
  'detail',
  'details',
  'simple',
  'clean',
  'beautiful',
  'solid',
  'applied',
  'manner',
  'regular',
  'non-regular',
  'individuals',
  'knowing',
  'heads',
  'turning',
  'treats',
  'stands',
  'clearly',
  'focuses',
  'important',
  'anytime',
  'itself',
  'primary',
  'secondary',
  'quarter',
  'writing',
  'tiny',
  'drawn',
  'highlight'
]);

const META_TOOL_PATTERNS = [
  /\b(drawing|draw)\s+(a\s+)?(to\s+)?box(es)?\b/i,
  /\b(tracking|chacking)\s+my\s+cursor\b/i,
  /\bpicking\s+up\s+on\s+what\s+i'?m\s+looking\s+at\b/i,
  /\brecord(ing)?\s+(the\s+)?critique\b/i,
  /\bcore\s+the\s+critique\b/i,
  /\bas\s+i'?m\s+talking\b/i,
  /\bso,?\s+way\s+where\s+i\s+can\s+just\s+talk\b/i,
  /\bi\s+just\s+read\s+it\b/i,
  /\bdraw\s+a\s+box\s+around\b/i
];

// High-signal design & visual concepts ordered with richer multi-word phrases first
const DESIGN_PHRASES = [
  'circular buttons',
  'round buttons',
  'pill buttons',
  'corner radius',
  'rounded corners',
  'rounded cards',
  'soft gray',
  'soft grey',
  'light gray',
  'warm gray',
  'restrained palette',
  'non-traditional ui',
  'minimalist ui',
  'clean ui',
  'tactile dial',
  'radial dial',
  'paper texture',
  'torn paper',
  'cut paper',
  'organic shapes',
  'cut out',
  'cutout',
  'layered stamps',
  'rubber stamps',
  'hand drawn',
  'hand-drawn',
  'handwritten',
  'text treatment',
  'type overlay',
  'photo collage',
  'mixed media',
  'swiss grid',
  'editorial layout',
  'masonry layout',
  'fixed width',
  'subtle motion',
  'spring motion',
  'micro interaction',
  'warm glow',
  'glassmorphism',
  'brutalist',
  'monochrome',
  'duotone',
  'risograph',
  'halftone',
  'grain texture',
  'analog film',
  'serif typography',
  'sans serif',
  'bold typography',
  'whitespace',
  'negative space',
  'pastel',
  'earthy',
  'editorial',
  'collage',
  'poster',
  'packaging',
  'hardware',
  'widget',
  'dashboard',
  'mobile app',
  'interface',
  'navigation',
  'gradient',
  'tactile',
  'playful',
  'minimal',
  'layered',
  'stamps',
  'circle',
  'circular',
  'dial',
  'grid',
  'texture',
  'overlaid',
  'masked',
  'illustration',
  'photography'
];

const UI_SIGNAL_WORDS = [
  'ui',
  'ux',
  'button',
  'buttons',
  'card',
  'cards',
  'corner radius',
  'widget',
  'interface',
  'app',
  'dashboard',
  'menu',
  'navigation',
  'dial',
  'cursor',
  'animation',
  'motion',
  'hover',
  'interaction',
  'component',
  'screen',
  'web',
  'fixed width',
  'grid',
  'slider',
  'toggle'
];

const EDITORIAL_SIGNAL_WORDS = [
  'collage',
  'paper',
  'torn',
  'stamp',
  'stamps',
  'cut out',
  'cutout',
  'photo',
  'photos',
  'photography',
  'print',
  'poster',
  'zine',
  'editorial',
  'hand drawn',
  'illustration',
  'paint',
  'ink',
  'sketch',
  'texture',
  'organic',
  'scrapbook',
  'magazine',
  'book',
  'risograph',
  'mixed media',
  'analog',
  'film',
  'art'
];

// ---------------------------------------------------------------------------
// Color utilities
// ---------------------------------------------------------------------------

function hexToRgb(hex: string) {
  const clean = String(hex || '')
    .replace('#', '')
    .trim();
  if (clean.length !== 6) return null;
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return null;
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function rgbToHex(r: number, g: number, b: number) {
  return (
    '#' +
    [r, g, b]
      .map((v) =>
        Math.max(0, Math.min(255, Math.round(v)))
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
      .toUpperCase()
  );
}

function rgbToHsl(r: number, g: number, b: number) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  switch (max) {
    case rn:
      h = (gn - bn) / d + (gn < bn ? 6 : 0);
      break;
    case gn:
      h = (bn - rn) / d + 2;
      break;
    default:
      h = (rn - gn) / d + 4;
      break;
  }
  return { h: h * 60, s, l };
}

function perceptualDistance(c1: RGB | null, c2: RGB | null) {
  if (!c1 || !c2) return 400;
  const rmean = (c1.r + c2.r) / 2;
  const dr = c1.r - c2.r;
  const dg = c1.g - c2.g;
  const db = c1.b - c2.b;
  return Math.sqrt((2 + rmean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rmean) / 256) * db * db);
}

function describeHexColor(hex: string) {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const { h, s, l } = rgbToHsl(rgb.r, rgb.g, rgb.b);

  if (l > 0.93 && s < 0.25) return 'white';
  if (l < 0.14) return 'black';
  if (s < 0.12) {
    if (l > 0.78) return 'soft gray';
    if (l > 0.48) return 'neutral gray';
    return 'charcoal';
  }
  if (s < 0.34 && l > 0.78) {
    if (h >= 20 && h <= 65) return 'warm cream';
    if (h >= 170 && h <= 240) return 'pale blue';
    return 'off-white';
  }
  if (h < 15 || h >= 345) return l > 0.65 ? 'blush' : 'coral';
  if (h < 35) {
    if (l > 0.66) return 'warm peach';
    if (s > 0.55) return 'terracotta';
    return 'warm brown';
  }
  if (h < 58) return l > 0.65 ? 'warm sand' : 'ochre';
  if (h < 85) return 'olive';
  if (h < 160) return s < 0.35 ? 'sage' : 'emerald';
  if (h < 205) return 'teal';
  if (h < 245) return l > 0.65 ? 'sky blue' : 'cobalt';
  if (h < 285) return l > 0.65 ? 'lavender' : 'indigo';
  return l > 0.65 ? 'dusty rose' : 'magenta';
}

function summarizePalette(swatches: string[] = []) {
  const labels = [];
  const seen = new Set();
  for (const hex of swatches) {
    const label = describeHexColor(hex);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    labels.push(label);
    if (labels.length >= 5) break;
  }
  const rich = labels.filter((l) => l !== 'white' && l !== 'black' && l !== 'off-white');
  return rich.length >= 2 ? rich.slice(0, 3) : labels.slice(0, 3);
}

// ---------------------------------------------------------------------------
// Step 1: Synthesize crisp, non-overlapping combined visual search angles
// ---------------------------------------------------------------------------

function isMetaToolRemark(text: string) {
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

function buildHeuristicAngles(
  board: SearchBoard,
  { extraPrompt = '', passedNotes = [] }: DiscoveryOptions = {}
) {
  const segments = (board.critiques || []).flatMap((c) => c.segments || []);

  const positiveTexts = [];
  const avoidTexts = [];
  for (const seg of segments) {
    const txt = (seg.text || '').trim();
    if (!txt || isMetaToolRemark(txt)) continue;
    if (seg.stance === 'avoid') avoidTexts.push(txt);
    else positiveTexts.push(txt);
  }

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

  // Distribute distinct phrases cleanly across 3 intersecting angles (zero overlap!)
  const pool = [...phraseHits, ...extraTokens];
  const pick = (indices: number[]) => indices.map((i) => pool[i]).filter(Boolean);

  const laneAnchor =
    mode === 'ui' ? 'minimal ui' : mode === 'editorial' ? 'editorial collage' : 'visual design';
  const secondAnchor =
    mode === 'ui' ? 'interface design' : mode === 'editorial' ? 'mixed media art' : 'art direction';
  const thirdAnchor =
    mode === 'ui'
      ? 'product design'
      : mode === 'editorial'
        ? 'graphic design poster'
        : 'creative direction';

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

  const seenQ = new Set();
  const deduped = [];
  for (const a of angles) {
    const key = a.query.toLowerCase();
    if (!key || seenQ.has(key)) continue;
    seenQ.add(key);
    deduped.push(a);
    if (deduped.length >= 3) break;
  }

  return {
    mode,
    swatches,
    colorTerms,
    keepConcepts: [...new Set([...phraseHits, ...extraTokens])].slice(0, 14),
    avoidTerms: [...new Set([...avoidPhrases, ...avoidTokens, ...passedNotes])].slice(0, 12),
    angles: deduped
  };
}

// Optional LLM synthesis when OPENAI_API_KEY or ANTHROPIC_API_KEY is configured
async function maybeSynthesizeWithLLM(
  board: SearchBoard,
  baseSynthesis: ReturnType<typeof buildHeuristicAngles>,
  extraPrompt = ''
): Promise<Angle[] | null> {
  const openaiKey = process.env.OPENAI_API_KEY;
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  if (!openaiKey && !anthropicKey) return null;

  const segments = (board.critiques || [])
    .flatMap((c) => c.segments || [])
    .filter((s) => s.text && !isMetaToolRemark(s.text));

  const keeps = segments
    .filter((s) => s.stance !== 'avoid')
    .map((s) => s.text.trim())
    .slice(0, 24);
  const avoids = segments
    .filter((s) => s.stance === 'avoid')
    .map((s) => s.text.trim())
    .slice(0, 12);

  const prompt = [
    `You are a creative director helping expand a moodboard titled "${board.title || 'Untitled'}".`,
    `Board palette mood: ${baseSynthesis.colorTerms.join(', ') || 'neutral'}.`,
    keeps.length ? `What the designer likes across references:\n- ${keeps.join('\n- ')}` : '',
    avoids.length ? `What to avoid:\n- ${avoids.join('\n- ')}` : '',
    extraPrompt ? `Additional steer from designer: "${extraPrompt}"` : '',
    `Return ONLY valid JSON: {"angles":[{"label":"2-3 word label","query":"3 to 5 concrete visual search keywords combining multiple traits","rationale":"short 8-word reason"}]} with exactly 3 distinct queries optimized for visual moodboard search (Cosmos, Openverse). Keep queries short (3-5 words) and visually specific.`
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    let text = '';
    if (anthropicKey) {
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': anthropicKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          model: process.env.CRITR_LLM_MODEL || 'claude-3-5-haiku-latest',
          max_tokens: 450,
          messages: [{ role: 'user', content: prompt }]
        }),
        signal: AbortSignal.timeout(10000)
      });
      if (resp.ok) {
        const data = await resp.json();
        text = data.content?.[0]?.text || '';
      }
    } else if (openaiKey) {
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openaiKey}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          model: process.env.CRITR_LLM_MODEL || 'gpt-4o-mini',
          response_format: { type: 'json_object' },
          messages: [{ role: 'user', content: prompt }],
          max_tokens: 450
        }),
        signal: AbortSignal.timeout(10000)
      });
      if (resp.ok) {
        const data = await resp.json();
        text = data.choices?.[0]?.message?.content || '';
      }
    }
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed: { angles?: Partial<Angle>[] } = JSON.parse(jsonMatch[0]);
    if (!Array.isArray(parsed.angles) || !parsed.angles.length) return null;
    return parsed.angles
      .slice(0, 3)
      .map((a, idx) => ({
        id: `angle_llm_${idx}`,
        label: String(a.label || `Angle ${idx + 1}`).slice(0, 32),
        query: String(a.query || '')
          .trim()
          .slice(0, 70),
        rationale: String(a.rationale || '').slice(0, 90)
      }))
      .filter((a) => a.query.length >= 3);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Step 2: High-taste curated visual sources
// ---------------------------------------------------------------------------

function extractDomain(urlStr: string) {
  try {
    return new URL(urlStr).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

function stripCaptionTags(text = '') {
  return String(text)
    .replace(/<\/?[a-z]+>/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Primary high-taste moodboard source: Cosmos.so curated visual elements.
 * Parses SSR ElementTileResult payloads with real captions, dimensions, NSFW/AI flags, and CDN URLs.
 */
async function fetchCosmosElements(query: string, maxResults = 16): Promise<SearchHit[]> {
  try {
    const url = `https://www.cosmos.so/search/elements/${encodeURIComponent(query)}`;
    const resp = await fetch(url, {
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9'
      },
      signal: AbortSignal.timeout(9000)
    });
    if (!resp.ok) return [];
    const html = await resp.text();
    const unescaped = html.replace(/\\"/g, '"');
    const needle = '{"__typename":"ElementTileResult"';
    const items: SearchHit[] = [];
    let pos = 0;

    while (items.length < maxResults) {
      const idx = unescaped.indexOf(needle, pos);
      if (idx === -1) break;
      // Find matching closing brace
      let depth = 0;
      let end = -1;
      let inStr = false;
      let esc = false;
      for (let i = idx; i < unescaped.length && i < idx + 8000; i++) {
        const ch = unescaped[i];
        if (esc) {
          esc = false;
          continue;
        }
        if (ch === '\\' && inStr) {
          esc = true;
          continue;
        }
        if (ch === '"') {
          inStr = !inStr;
          continue;
        }
        if (inStr) continue;
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) {
            end = i + 1;
            break;
          }
        }
      }
      if (end === -1) {
        pos = idx + needle.length;
        continue;
      }
      pos = end;

      try {
        const obj = JSON.parse(unescaped.slice(idx, end));
        const el = obj.element;
        const media = el?.media;
        if (!el || !media) continue;
        if (media.notSafeForWorkStatus && media.notSafeForWorkStatus !== 'SAFE') continue;

        const isVideo = media.__typename === 'Video' || Boolean(media.mux?.mp4Url);
        const rawImage = isVideo ? media.thumbnail?.url : media.url;
        if (!rawImage?.startsWith('http')) continue;

        const width = Number(media.width || 0);
        const height = Number(media.height || 0);
        if (width > 0 && height > 0) {
          if (width < 240 || height < 200) continue;
          const ratio = width / height;
          if (ratio > 3.0 || ratio < 0.32) continue;
        }

        const caption = stripCaptionTags(el.generatedCaption?.text || '');
        const author = el.source?.author?.fullName || el.source?.author?.username || '';
        const title = caption
          ? caption.slice(0, 96)
          : author
            ? `Curated ref by ${author}`
            : 'Cosmos reference';

        const cleanBase = rawImage.split('?')[0];
        const image = `${cleanBase}?format=webp`;
        const thumbnail = `${cleanBase}?format=webp&w=480`;

        items.push({
          title,
          caption,
          author,
          kind: isVideo ? 'video' : 'image',
          image: isVideo ? thumbnail : image,
          mediaUrl: isVideo && media.mux?.mp4Url ? media.mux.mp4Url : image,
          thumbnail,
          sourceUrl:
            el.shareUrl || (el.id ? `https://www.cosmos.so/e/${el.id}` : 'https://www.cosmos.so'),
          originUrl: el.source?.url || null,
          sourceDomain: 'cosmos.so',
          sourceName: 'Cosmos',
          width,
          height,
          aiGenerated: media.aiGenerated === true,
          provider: 'cosmos'
        });
      } catch {
        // skip malformed chunk
      }
    }

    return items;
  } catch {
    return [];
  }
}

/**
 * Openverse CC public API — zero-auth photography, editorial prints, archival art & textures.
 */
async function fetchOpenverseImages(query: string, maxResults = 12): Promise<SearchHit[]> {
  try {
    const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=${maxResults}&mature=false`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'Critr/0.1 (Moodboard Studio)' },
      signal: AbortSignal.timeout(8000)
    });
    if (!resp.ok) return [];
    const data: { results?: OpenverseImage[] } = await resp.json();
    return (data.results || [])
      .filter((r) => r.url && (!r.width || r.width >= 300) && (!r.height || r.height >= 240))
      .map((r) => ({
        title: r.title || 'Openverse image',
        caption: [r.title, ...(r.tags || []).map((t) => t.name).slice(0, 6)]
          .filter(Boolean)
          .join(', '),
        author: r.creator || '',
        kind: 'image',
        image: r.url,
        mediaUrl: r.url,
        thumbnail: r.thumbnail || r.url,
        sourceUrl: r.foreign_landing_url || r.url,
        originUrl: r.foreign_landing_url || null,
        sourceDomain: extractDomain(r.foreign_landing_url || r.url || 'openverse.org'),
        sourceName: r.license ? `Openverse · CC ${r.license.toUpperCase()}` : 'Openverse',
        width: Number(r.width || 0),
        height: Number(r.height || 0),
        aiGenerated: false,
        provider: 'openverse'
      }));
  } catch {
    return [];
  }
}

/**
 * Wikimedia Commons API — zero-auth fine art, vintage print, collage & archival photography.
 */
async function fetchWikimediaImages(query: string, maxResults = 8): Promise<SearchHit[]> {
  try {
    const url =
      `https://commons.wikimedia.org/w/api.php?action=query&generator=search` +
      `&gsrsearch=${encodeURIComponent(query)}&gsrnamespace=6&gsrlimit=${maxResults}` +
      `&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=600&format=json`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'Critr/0.1 (Moodboard Studio)' },
      signal: AbortSignal.timeout(7000)
    });
    if (!resp.ok) return [];
    const data: { query?: { pages?: Record<string, WikimediaPage> } } = await resp.json();
    const pages = Object.values(data.query?.pages || {});
    const hits: SearchHit[] = [];
    for (const p of pages) {
      const info = p.imageinfo?.[0];
      if (!info?.mime?.startsWith('image/') || info.mime.includes('svg')) continue;
      if ((info.width || 0) < 300 || (info.height || 0) < 240) continue;
      const cleanTitle = String(p.title || '')
        .replace(/^File:/i, '')
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim();
      hits.push({
        title: cleanTitle || 'Wikimedia archival image',
        caption: cleanTitle,
        author: '',
        kind: 'image',
        image: info.thumburl || info.url,
        mediaUrl: info.thumburl || info.url,
        thumbnail: info.thumburl || info.url,
        sourceUrl: info.descriptionurl || info.url,
        originUrl: info.descriptionurl || null,
        sourceDomain: 'commons.wikimedia.org',
        sourceName: 'Wikimedia Archive',
        width: Number(info.thumbwidth || info.width || 0),
        height: Number(info.thumbheight || info.height || 0),
        aiGenerated: false,
        provider: 'wikimedia'
      });
    }
    return hits;
  } catch {
    return [];
  }
}

/**
 * Optional Are.na v3 search when ARENA_ACCESS_TOKEN is configured.
 */
async function fetchArenaV3Images(query: string, maxResults = 10): Promise<SearchHit[]> {
  const token = process.env.ARENA_ACCESS_TOKEN;
  if (!token) return [];
  try {
    const url = `https://api.are.na/v3/search?q=${encodeURIComponent(query)}&per=${maxResults}`;
    const resp = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': 'Critr/0.1 (Moodboard Studio)'
      },
      signal: AbortSignal.timeout(8000)
    });
    if (!resp.ok) return [];
    const data: { data?: ArenaBlock[]; blocks?: ArenaBlock[] } = await resp.json();
    const blocks = data.data || data.blocks || [];
    return blocks
      .filter((b) => b.image?.original?.url || b.image?.display?.url || b.image?.large?.url)
      .map((b): SearchHit => {
        const img = b.image?.original?.url || b.image?.large?.url || b.image?.display?.url || '';
        const thumb = b.image?.display?.url || b.image?.square?.url || img;
        return {
          title: b.title || b.generated_title || 'Are.na block',
          caption: b.title || b.description || '',
          author: b.user?.full_name || '',
          kind: 'image',
          image: img,
          mediaUrl: img,
          thumbnail: thumb,
          sourceUrl: b.id ? `https://www.are.na/block/${b.id}` : 'https://www.are.na',
          originUrl: b.source?.url || null,
          sourceDomain: 'are.na',
          sourceName: 'Are.na',
          width: Number(b.image?.original?.width || 800),
          height: Number(b.image?.original?.height || 800),
          aiGenerated: false,
          provider: 'arena'
        };
      });
  } catch {
    return [];
  }
}

async function fetchForAngle(
  angle: Angle,
  { mode, sourcePreset, search }: { mode: string; sourcePreset: string; search: Search }
) {
  const baseQuery = angle.query.trim().replace(/\s+/g, ' ');
  const scopeQuery = (query: string) => {
    if (sourcePreset === 'ui' && !/\b(ui|interface|app|product)\b/i.test(query))
      return `${query} ui`;
    if (sourcePreset === 'editorial' && !/\b(editorial|collage|print|poster|art)\b/i.test(query)) {
      return `${query} editorial`;
    }
    return query;
  };
  let providers: [Provider, number][];
  if (sourcePreset === 'openverse') {
    providers = [
      [fetchOpenverseImages, 12],
      [fetchWikimediaImages, 6]
    ];
  } else if (sourcePreset === 'cosmos') {
    providers = [[fetchCosmosElements, 16]];
  } else {
    providers = [[fetchCosmosElements, 14]];
    if (process.env.ARENA_ACCESS_TOKEN) providers.push([fetchArenaV3Images, 8]);
    if (mode === 'editorial' || sourcePreset === 'editorial')
      providers.push([fetchOpenverseImages, 5]);
  }

  const query = scopeQuery(baseQuery);
  const batches = await Promise.all(
    providers.map(([provider, count]) => search(provider, query, count))
  );
  const hits = batches.flat();

  if (hits.length < 4) {
    const shorter = scopeQuery(baseQuery.split(' ').slice(0, 3).join(' '));
    const fallback: [Provider, number][] =
      sourcePreset === 'openverse' || sourcePreset === 'cosmos'
        ? providers
        : [
            [fetchCosmosElements, 10],
            [fetchOpenverseImages, 6]
          ];
    const fresh = fallback.filter(
      ([provider]) => shorter !== query || !providers.some(([primary]) => primary === provider)
    );
    const extra = await Promise.all(
      fresh.map(([provider, count]) => search(provider, shorter, count))
    );
    hits.push(...extra.flat());
  }

  return hits.map((hit) => ({ ...hit, angleId: angle.id, angleLabel: angle.label }));
}

// ---------------------------------------------------------------------------
// Step 3: Fast perceptual palette extraction + direction reranking
// ---------------------------------------------------------------------------

function extractPaletteFromBuffer(buf: Buffer): Promise<string[]> {
  return new Promise((resolve) => {
    const proc = spawn(
      FFMPEG,
      [
        '-loglevel',
        'error',
        '-i',
        'pipe:0',
        '-vf',
        'scale=16:16:flags=area',
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgb24',
        'pipe:1'
      ],
      { stdio: ['pipe', 'pipe', 'ignore'] }
    );

    const chunks: Buffer[] = [];
    let settled = false;
    const finish = (res: string[]) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };

    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      finish([]);
    }, 2200);

    proc.stdout.on('data', (c) => chunks.push(c));
    proc.on('error', () => {
      clearTimeout(timer);
      finish([]);
    });
    proc.on('close', () => {
      clearTimeout(timer);
      const raw = Buffer.concat(chunks);
      if (raw.length < 48) return finish([]);

      const buckets = new Map<string, RGB & { n: number }>();
      for (let i = 0; i + 2 < raw.length; i += 3) {
        const r = raw[i];
        const g = raw[i + 1];
        const b = raw[i + 2];
        const qr = Math.round(r / 28) * 28;
        const qg = Math.round(g / 28) * 28;
        const qb = Math.round(b / 28) * 28;
        const key = `${qr},${qg},${qb}`;
        const cur = buckets.get(key) || { r: 0, g: 0, b: 0, n: 0 };
        cur.r += r;
        cur.g += g;
        cur.b += b;
        cur.n += 1;
        buckets.set(key, cur);
      }

      const ranked = [...buckets.values()]
        .map((c) => ({
          r: Math.round(c.r / c.n),
          g: Math.round(c.g / c.n),
          b: Math.round(c.b / c.n),
          n: c.n
        }))
        .sort((a, b) => b.n - a.n);

      const swatches: RGB[] = [];
      for (const c of ranked) {
        if (swatches.every((s) => perceptualDistance(s, c) > 48)) {
          swatches.push(c);
          if (swatches.length >= 4) break;
        }
      }
      finish(swatches.map((c) => rgbToHex(c.r, c.g, c.b)));
    });

    proc.stdin.on('error', () => {});
    proc.stdin.end(buf);
  });
}

async function sampleCandidatePalette(candidate: SearchHit) {
  const thumbUrl = candidate.thumbnail || candidate.image;
  if (!thumbUrl) return [];
  try {
    const resp = await fetch(thumbUrl, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(3000)
    });
    if (!resp.ok) return [];
    const ab = await resp.arrayBuffer();
    if (ab.byteLength < 200 || ab.byteLength > 2_500_000) return [];
    return await extractPaletteFromBuffer(Buffer.from(ab));
  } catch {
    return [];
  }
}

async function runPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>
) {
  const results = new Array<R>(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const cur = idx++;
      results[cur] = await fn(items[cur], cur);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results;
}

function computePaletteHarmony(candidateHexes: string[], boardHexes: string[]) {
  if (!candidateHexes?.length || !boardHexes?.length) return 18;
  const candRgbs = candidateHexes.map(hexToRgb).filter(Boolean);
  const boardRgbs = boardHexes.map(hexToRgb).filter(Boolean);
  if (!candRgbs.length || !boardRgbs.length) return 18;

  let totalMin = 0;
  for (const c of candRgbs) {
    let best = Infinity;
    for (const b of boardRgbs) {
      const d = perceptualDistance(c, b);
      if (d < best) best = d;
    }
    totalMin += best;
  }
  const avgDist = totalMin / candRgbs.length;
  return Math.max(0, Math.min(45, Math.round(48 - avgDist * 0.17)));
}

function scoreMetadata(cand: SearchHit, keepConcepts: string[], avoidTerms: string[]) {
  let score = 0;
  const textCorpus = `${cand.title || ''} ${cand.caption || ''}`.toLowerCase();
  // 2. Source curation & media fidelity (0..22)
  if (cand.provider === 'cosmos' || cand.provider === 'arena') score += 16;
  else if (cand.provider === 'openverse') score += 10;
  else score += 9;

  if (cand.width >= 700 && cand.height >= 500) score += 6;
  else if (cand.width >= 400) score += 3;

  if (cand.aiGenerated) score -= 12;

  // 3. Caption & concept alignment against praised notes (0..28)
  const matchedConcepts = [];
  for (const concept of keepConcepts) {
    if (concept.length >= 4 && textCorpus.includes(concept.toLowerCase())) {
      matchedConcepts.push(concept);
      score += 7;
      if (matchedConcepts.length >= 4) break;
    }
  }

  // 4. Avoid & passed penalty
  for (const avoid of avoidTerms) {
    if (avoid.length >= 4 && textCorpus.includes(avoid.toLowerCase())) {
      score -= 22;
    }
  }

  return { score, matchedConcepts };
}

function rerankAndSelect(
  candidates: (RankedHit & { swatches: string[] })[],
  { boardSwatches, limit }: { boardSwatches: string[]; limit: number }
): Candidate[] {
  const scored = candidates.map(({ metadata, ...cand }) => {
    const paletteScore = computePaletteHarmony(cand.swatches, boardSwatches);
    const { score, matchedConcepts } = metadata;

    // Crisp human-readable reason line
    const topColors = summarizePalette(cand.swatches).slice(0, 2).join(' + ');
    let reason: string;
    if (matchedConcepts.length && paletteScore >= 30) {
      reason = `${matchedConcepts[0]} + palette match`;
    } else if (matchedConcepts.length) {
      reason = matchedConcepts.slice(0, 2).join(' · ');
    } else if (paletteScore >= 32 && topColors) {
      reason = `Palette harmony · ${topColors}`;
    } else {
      reason = cand.angleLabel || 'Direction match';
    }

    return {
      ...cand,
      id: `disc_${Math.random().toString(36).slice(2, 10)}`,
      score: score + paletteScore,
      paletteScore,
      matchedConcepts,
      reason
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return selectAcrossAngles(scored, limit);
}

function selectAcrossAngles<T extends AngleHit>(
  items: T[],
  limit: number,
  score?: (item: T) => number
) {
  const byAngle = new Map<string, T[]>();
  for (const item of items) {
    const key = item.angleId || 'default';
    const group = byAngle.get(key) ?? [];
    group.push(item);
    byAngle.set(key, group);
  }
  if (score) {
    for (const list of byAngle.values()) list.sort((a, b) => score(b) - score(a));
  }

  const selected: T[] = [];
  for (let round = 0; selected.length < limit; round += 1) {
    const previousLength = selected.length;
    for (const list of byAngle.values()) {
      if (list[round]) selected.push(list[round]);
      if (selected.length >= limit) break;
    }
    if (selected.length === previousLength) break;
  }
  return selected;
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

export async function discoverReferences(
  board: SearchBoard,
  options: DiscoveryOptions = {}
): Promise<DiscoveryResult> {
  const {
    customAngles = null,
    extraPrompt = '',
    sourcePreset = 'auto', // 'auto' | 'cosmos' | 'ui' | 'editorial' | 'openverse'
    excludeUrls = [],
    passedNotes = [],
    limit = 12
  } = options;

  const synthesis = buildHeuristicAngles(board, { extraPrompt, passedNotes });

  let angles: Angle[];
  let synthesizedBy = 'local';

  if (Array.isArray(customAngles) && customAngles.length > 0) {
    angles = customAngles
      .filter((a) => a && String(a.query || '').trim().length >= 2)
      .slice(0, 4)
      .map((a, idx) => ({
        id: a.id || `angle_custom_${idx}`,
        label: String(a.label || `Angle ${idx + 1}`).slice(0, 32),
        query: String(a.query).trim().slice(0, 90),
        rationale: String(a.rationale || 'Custom angle')
      }));
    synthesizedBy = 'custom';
  } else {
    const llmAngles = await maybeSynthesizeWithLLM(board, synthesis, extraPrompt);
    if (llmAngles?.length) {
      angles = llmAngles;
      synthesizedBy = 'llm';
    } else {
      angles = synthesis.angles;
    }
  }

  const seenUrls = new Set(
    [...(board.items || []).map((i) => i.sourceUrl).filter(Boolean), ...excludeUrls].map((u) =>
      String(u).split('?')[0].toLowerCase()
    )
  );

  const requests = new Map<string, Promise<SearchHit[]>>();
  const search: Search = (provider, query, count) => {
    const key = `${provider.name}:${query.toLowerCase()}`;
    const pending = requests.get(key) ?? provider(query, count);
    requests.set(key, pending);
    return pending;
  };
  const rawBatches = await Promise.all(
    angles.map((angle) => fetchForAngle(angle, { mode: synthesis.mode, sourcePreset, search }))
  );

  const unique: RankedHit[] = [];
  // Give each angle a chance to claim shared hits before the shortlist.
  const hits = selectAcrossAngles(rawBatches.flat(), Infinity);
  for (const hit of hits) {
    const normImg = String(hit.image || '')
      .split('?')[0]
      .toLowerCase();
    const normPage = String(hit.sourceUrl || '')
      .split('?')[0]
      .toLowerCase();
    if (!normImg || seenUrls.has(normImg) || (normPage && seenUrls.has(normPage))) continue;
    seenUrls.add(normImg);
    if (normPage) seenUrls.add(normPage);
    unique.push({
      ...hit,
      metadata: scoreMetadata(hit, synthesis.keepConcepts, synthesis.avoidTerms)
    });
  }

  const budget = Math.min(28, Math.ceil(limit * 1.5));
  const pool = selectAcrossAngles(unique, budget, (hit) => hit.metadata.score);
  const palettes = await runPool(pool, 8, sampleCandidatePalette);
  const enriched = pool.map((candidate, index) => ({
    ...candidate,
    swatches: palettes[index] || []
  }));
  const candidates = rerankAndSelect(enriched, { boardSwatches: synthesis.swatches, limit });

  return {
    mode: synthesis.mode,
    sourcePreset,
    synthesizedBy,
    paletteMood: synthesis.colorTerms,
    boardSwatches: synthesis.swatches.slice(0, 6),
    keepConcepts: synthesis.keepConcepts.slice(0, 8),
    angles,
    candidates,
    totalScanned: pool.length
  };
}
