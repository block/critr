import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const execFileAsync = promisify(execFile);

function resolveBin(envKey, name) {
  if (process.env[envKey]) return process.env[envKey];
  for (const dir of ['/opt/homebrew/bin', '/usr/local/bin']) {
    const candidate = path.join(dir, name);
    if (fsSync.existsSync(candidate)) return candidate;
  }
  return name;
}

function resolveModelPath() {
  if (process.env.WHISPER_MODEL_PATH) return process.env.WHISPER_MODEL_PATH;
  const candidates = [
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

export async function transcribeAudio(inputAudioPath, workDir) {
  const modelPath = resolveModelPath();
  if (!fsSync.existsSync(modelPath)) {
    throw new Error(
      `Whisper model not found at ${modelPath}. Download ggml-tiny.en.bin there or set WHISPER_MODEL_PATH.`
    );
  }
  const base = path.join(workDir, `critique-${Date.now()}`);
  const wavPath = `${base}.wav`;
  const outPrefix = `${base}-out`;

  // Convert MediaRecorder webm/mp4/ogg to 16kHz mono wav
  await execFileAsync(FFMPEG, [
    '-y',
    '-i', inputAudioPath,
    '-ar', '16000',
    '-ac', '1',
    '-c:a', 'pcm_s16le',
    wavPath
  ]);

  // Run whisper-cli with phrase-length splitting so timeline bindings stay tight
  await execFileAsync(WHISPER, [
    '-m', modelPath,
    '-f', wavPath,
    '-ml', '72',
    '-sow',
    '-oj',
    '-of', outPrefix
  ]);

  const jsonRaw = await fs.readFile(`${outPrefix}.json`, 'utf8');
  const parsed = JSON.parse(jsonRaw);
  const rawSegments = (parsed.transcription || [])
    .map((seg) => ({
      startMs: seg.offsets?.from ?? 0,
      endMs: seg.offsets?.to ?? 0,
      text: (seg.text || '').trim()
    }))
    .filter((s) => s.text && !/^\[.*\]$/.test(s.text) && !/^\(.*\)$/.test(s.text));

  // Cleanup temp files
  await fs.rm(wavPath, { force: true }).catch(() => {});
  await fs.rm(`${outPrefix}.json`, { force: true }).catch(() => {});

  return rawSegments;
}

const AVOID_RE = /\b(ignore|avoid|not too|don't|do not|too much|hate|dislike|less of|no |skip|drop the|dial back|without|never|isn't|aren't|doesn't)\b/i;
const KEEP_RE = /\b(love|like|keep|want|great|nice|yes|awesome|perfect|really into|obsessed|feel like|vibe|gorgeous|clean|crisp|warm|soft|tactile)\b/i;

const DIMENSION_RULES = [
  { dim: 'color', re: /\b(color|colour|palette|warm|cool|amber|terracotta|cobalt|green|blue|red|cream|beige|dark|light|contrast|shadow|glow|tone|tint|pastel|muted|saturated)\b/i },
  { dim: 'typography', re: /\b(type|font|typography|serif|sans|mono|editorial|headline|letter|spacing|tracking|text|bold|italic)\b/i },
  { dim: 'motion', re: /\b(motion|animation|bounce|spring|easing|snappy|fluid|smooth|pacing|fast|slow|floaty|overshoot|hover|transition|kinetic|stiff|calm)\b/i },
  { dim: 'sound', re: /\b(sound|audio|click|chime|tap|wood|woody|crisp|thock|tactile|ambient|pad|tone|hum|beep|noise|listen|hear)\b/i },
  { dim: 'texture', re: /\b(texture|grain|paper|linen|glass|frosted|matte|glossy|noise|film|rough|organic|flat|minimal|surface|border|shadow)\b/i },
  { dim: 'layout', re: /\b(layout|grid|spacing|dense|airy|whitespace|cards|composition|swiss|clean|cluttered|minimal|structure|aligned)\b/i }
];

export function classifySegment(text) {
  const stance = AVOID_RE.test(text) ? 'avoid' : KEEP_RE.test(text) ? 'keep' : 'note';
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
export function bindTimelineToSegments(segments, timeline = []) {
  const sorted = [...timeline].sort((a, b) => a.t - b.t);

  return segments.map((seg, idx) => {
    const segStart = seg.startMs;
    const segEnd = Math.max(seg.endMs, segStart + 500);
    const segMid = (segStart + segEnd) / 2;

    // Events occurring inside [segStart - 1800ms, segEnd + 500ms]
    const windowEvents = sorted.filter(
      (ev) => ev.t >= segStart - 1800 && ev.t <= segEnd + 500
    );

    // Prefer explicit interactions (region > video_frame > sound_play > focus)
    const priority = { region: 4, video_frame: 3, sound_play: 3, focus: 1 };
    let chosen = null;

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
      id: `seg_${Date.now().toString(36)}_${idx}`,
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
