import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Segment, Stance, TimelineEvent, Transcript } from '../src/model.ts';

const execFileAsync = promisify(execFile);

function resolveBin(envKey: string, name: string): string {
  const configured = process.env[envKey];
  if (configured) return configured;
  for (const dir of ['/opt/homebrew/bin', '/usr/local/bin']) {
    const candidate = path.join(dir, name);
    if (fsSync.existsSync(candidate)) return candidate;
  }
  return name;
}

function resolveModelPath() {
  if (process.env.WHISPER_MODEL_PATH) return process.env.WHISPER_MODEL_PATH;
  const candidates = [
    path.join(os.homedir(), '.critr', 'models', 'ggml-base.en.bin'),
    path.join(os.homedir(), '.critr', 'models', 'ggml-tiny.en.bin'),
    path.join(os.homedir(), '.cache', 'whisper', 'ggml-tiny.en.bin')
  ];
  for (const p of candidates) {
    if (fsSync.existsSync(p)) return p;
  }
  return candidates[0];
}

const FFMPEG = resolveBin('FFMPEG_BIN', 'ffmpeg');
const WHISPER = resolveBin('WHISPER_BIN', 'whisper-cli');

export async function transcribeAudio(
  inputAudioPath: string,
  workDir: string
): Promise<Transcript[]> {
  const modelPath = resolveModelPath();
  if (!fsSync.existsSync(modelPath)) {
    throw new Error(
      `Whisper model not found at ${modelPath}. Download ggml-base.en.bin there or set WHISPER_MODEL_PATH.`
    );
  }
  const base = path.join(workDir, `critique-${randomUUID()}`);
  const wavPath = `${base}.wav`;
  const outPrefix = `${base}-out`;

  try {
    // Convert MediaRecorder webm/mp4/ogg to 16kHz mono wav
    await execFileAsync(FFMPEG, [
      '-y',
      '-i',
      inputAudioPath,
      '-af',
      'apad=pad_dur=0.5',
      '-ar',
      '16000',
      '-ac',
      '1',
      '-c:a',
      'pcm_s16le',
      wavPath
    ]);

    // Keep natural speech boundaries. Character limits can split a single instruction.
    await execFileAsync(WHISPER, [
      '-m',
      modelPath,
      '-f',
      wavPath,
      '-l',
      'en',
      '-oj',
      '-of',
      outPrefix
    ]);

    const jsonRaw = await fs.readFile(`${outPrefix}.json`, 'utf8');
    const parsed: {
      transcription?: { offsets?: { from?: number; to?: number }; text?: string }[];
    } = JSON.parse(jsonRaw);
    return (parsed.transcription || [])
      .map((seg) => ({
        startMs: seg.offsets?.from ?? 0,
        endMs: seg.offsets?.to ?? 0,
        text: (seg.text || '').trim()
      }))
      .filter((s) => s.text && !/^\[.*\]$/.test(s.text) && !/^\(.*\)$/.test(s.text));
  } finally {
    await Promise.allSettled([
      fs.rm(wavPath, { force: true }),
      fs.rm(`${outPrefix}.json`, { force: true })
    ]);
  }
}

const UNCERTAIN_RE =
  /\b((?:don'?t|do not) (?:really )?know (?:if|whether|how i feel)|not (?:quite |really )?sure|unsure|undecided|on the fence|mixed feelings|can'?t (?:decide|tell)|maybe|might like|or not)\b/i;
const AVOID_RE =
  /\b(avoid|(?:don'?t|do not)(?! know| mind)|shouldn't|never|hate|dislike|skip|drop the|dial back|less of|too (much|many|busy|dark|bright|loud|dense|heavy|small|big)|not a fan|doesn't work)\b|^(?:no|not)\s/i;
const KEEP_RE =
  /\b(love|prefer|want|great|perfect|gorgeous|really into|obsessed with|i (really )?like|we like|would like|should use|works well)\b|^(please |let's |do )?(keep|use|make|add|include|try|bring|increase|reduce|go with|more of|do)\b/i;

// Estimate clause times within Whisper's segment so separate directions can follow focus changes.
function splitDirections(segment: Transcript) {
  const { text, startMs, endMs } = segment;
  const parts = text.split(
    /(?<=[.!?;])\s+|\s+(?=but\b|and (?:i|we|not|no|don['’]?t|do|avoid|keep|use|make|add|skip|never)\b)|(?<=,)\s+(?=(?:don['’]?t|do not|avoid|keep|use|i (?:love|like|want))\b)/i
  );
  let offset = 0;
  const timeAt = (i: number) => startMs + Math.round(((endMs - startMs) * i) / text.length);
  return parts.map((part) => {
    const start = text.indexOf(part, offset);
    offset = start + part.length;
    return { text: part, startMs: timeAt(start), endMs: timeAt(offset) };
  });
}

const DIMENSION_RULES = [
  {
    dim: 'color',
    re: /\b(color|colour|palette|warm|cool|amber|terracotta|cobalt|green|blue|red|cream|beige|dark|light|contrast|shadow|glow|tone|tint|pastel|muted|saturated)\b/i
  },
  {
    dim: 'typography',
    re: /\b(type|font|typography|serif|sans|mono|editorial|headline|letter|spacing|tracking|text|bold|italic)\b/i
  },
  {
    dim: 'motion',
    re: /\b(motion|animation|bounce|spring|easing|snappy|fluid|smooth|pacing|fast|slow|floaty|overshoot|hover|transition|kinetic|stiff|calm)\b/i
  },
  {
    dim: 'sound',
    re: /\b(sound|audio|click|chime|tap|wood|woody|crisp|thock|tactile|ambient|pad|tone|hum|beep|noise|listen|hear)\b/i
  },
  {
    dim: 'texture',
    re: /\b(texture|grain|paper|linen|glass|frosted|matte|glossy|noise|film|rough|organic|flat|minimal|surface|border|shadow)\b/i
  },
  {
    dim: 'layout',
    re: /\b(layout|grid|spacing|dense|airy|whitespace|cards|composition|swiss|clean|cluttered|minimal|structure|aligned)\b/i
  }
];

export function classifySegment(text: string) {
  const phrase = text.replace(/’/g, "'").replace(/^(but|and)\s+/i, '');
  let stance: Stance = 'note';
  if (!UNCERTAIN_RE.test(phrase)) {
    if (AVOID_RE.test(phrase)) stance = 'avoid';
    else if (KEEP_RE.test(phrase)) stance = 'keep';
  }
  const dimensions = DIMENSION_RULES.filter((r) => r.re.test(text)).map((r) => r.dim);
  return {
    stance,
    dimensions: dimensions.length ? dimensions : ['mood']
  };
}

/**
 * Bind each spoken Whisper segment to the closest active asset, region box,
 * video timestamp, or sound trigger recorded on the Attention Timeline.
 */
export function bindTimelineToSegments(
  segments: Transcript[],
  timeline: TimelineEvent[] = []
): Segment[] {
  const sorted = [...timeline].sort((a, b) => a.t - b.t);

  return segments.flatMap(splitDirections).map((seg) => {
    const segStart = seg.startMs;
    const segEnd = Math.max(seg.endMs, segStart + 500);
    const segMid = (segStart + segEnd) / 2;

    // Events occurring inside [segStart - 1800ms, segEnd + 500ms]
    const windowEvents = sorted.filter((ev) => ev.t >= segStart - 1800 && ev.t <= segEnd + 500);

    // Prefer explicit interactions (region > video_frame > sound_play > focus)
    const priority = { region: 4, video_frame: 3, sound_play: 3, focus: 1 };
    let chosen: TimelineEvent | null = null;

    if (windowEvents.length > 0) {
      windowEvents.sort((a, b) => {
        const pd = (priority[b.type] || 0) - (priority[a.type] || 0);
        if (pd !== 0) return pd;
        return Math.abs(a.t - segMid) - Math.abs(b.t - segMid);
      });
      chosen = windowEvents[0];
    } else {
      // Fall back to most recent event before segment midpoint
      for (let i = sorted.length - 1; i >= 0; i--) {
        if (sorted[i].t <= segMid) {
          chosen = sorted[i];
          break;
        }
      }
    }

    const { stance, dimensions } = classifySegment(seg.text);

    return {
      id: `seg_${randomUUID()}`,
      startMs: segStart,
      endMs: segEnd,
      text: seg.text,
      itemId: chosen?.itemId || null,
      anchorType: chosen?.type || 'board',
      box: chosen?.box || null,
      mediaTime: typeof chosen?.mediaTime === 'number' ? chosen.mediaTime : null,
      keyframeFile: null,
      stance,
      dimensions
    };
  });
}
