import { execFile } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Box, Item, MediaKind } from '../src/model.ts';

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

const FFMPEG = resolveBin('FFMPEG_BIN', 'ffmpeg');
const FFPROBE = resolveBin('FFPROBE_BIN', 'ffprobe');

export function detectKind(filename = '', mime = ''): MediaKind {
  const ext = path.extname(filename).toLowerCase();
  if (mime.startsWith('video/') || ['.mp4', '.webm', '.mov', '.m4v'].includes(ext)) return 'video';
  if (mime.startsWith('audio/') || ['.mp3', '.wav', '.m4a', '.ogg', '.aac', '.flac'].includes(ext))
    return 'audio';
  return 'image';
}

export async function probeMedia(filePath: string) {
  try {
    const { stdout } = await execFileAsync(FFPROBE, [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      filePath
    ]);
    const info: {
      format?: { duration?: string };
      streams?: { codec_type: string; duration?: string; width?: number; height?: number }[];
    } = JSON.parse(stdout);
    const vStream = (info.streams || []).find((s) => s.codec_type === 'video');
    const aStream = (info.streams || []).find((s) => s.codec_type === 'audio');
    const duration = Number(info.format?.duration || vStream?.duration || aStream?.duration || 0);
    return {
      duration: Number.isFinite(duration) ? Math.round(duration * 100) / 100 : 0,
      width: vStream?.width || 0,
      height: vStream?.height || 0
    };
  } catch {
    return { duration: 0, width: 0, height: 0 };
  }
}

export async function extractVideoPoster(videoPath: string, outPath: string) {
  try {
    await execFileAsync(FFMPEG, [
      '-y',
      '-ss',
      '0.25',
      '-i',
      videoPath,
      '-frames:v',
      '1',
      '-vf',
      'scale=720:-2',
      outPath
    ]);
    return true;
  } catch {
    try {
      await execFileAsync(FFMPEG, [
        '-y',
        '-i',
        videoPath,
        '-frames:v',
        '1',
        '-vf',
        'scale=720:-2',
        outPath
      ]);
      return true;
    } catch {
      return false;
    }
  }
}

export async function extractVideoFrame(videoPath: string, timeSec: number, outPath: string) {
  const safeTime = Math.max(0, Number(timeSec) || 0);
  try {
    await execFileAsync(FFMPEG, [
      '-y',
      '-ss',
      String(safeTime.toFixed(3)),
      '-i',
      videoPath,
      '-frames:v',
      '1',
      '-vf',
      'scale=960:-2',
      outPath
    ]);
    return true;
  } catch {
    return false;
  }
}

export async function cropImageRegion(imagePath: string, box: Box, outPath: string) {
  if (!box) return false;
  const x = Math.max(0, Math.min(0.95, Number(box.x) || 0));
  const y = Math.max(0, Math.min(0.95, Number(box.y) || 0));
  const w = Math.max(0.05, Math.min(1 - x, Number(box.w) || 0.25));
  const h = Math.max(0.05, Math.min(1 - y, Number(box.h) || 0.25));
  try {
    await execFileAsync(FFMPEG, [
      '-y',
      '-i',
      imagePath,
      '-vf',
      `crop=iw*${w.toFixed(4)}:ih*${h.toFixed(4)}:iw*${x.toFixed(4)}:ih*${y.toFixed(4)}`,
      outPath
    ]);
    return true;
  } catch {
    return false;
  }
}

export async function extractAudioWaveform(audioPath: string, bars = 48) {
  try {
    const { stdout } = await execFileAsync(
      FFMPEG,
      ['-i', audioPath, '-ac', '1', '-ar', '8000', '-f', 's16le', '-'],
      { encoding: 'buffer', maxBuffer: 20 * 1024 * 1024 }
    );
    const totalSamples = Math.floor(stdout.length / 2);
    if (totalSamples < 1) return Array<number>(bars).fill(0.25);
    const chunkSize = Math.max(1, Math.floor(totalSamples / bars));
    const peaks = [];
    for (let i = 0; i < bars; i++) {
      let maxVal = 0;
      const start = i * chunkSize;
      const end = Math.min(totalSamples, start + chunkSize);
      for (let j = start; j < end; j++) {
        const sample = Math.abs(stdout.readInt16LE(j * 2));
        if (sample > maxVal) maxVal = sample;
      }
      peaks.push(maxVal / 32768);
    }
    const peakMax = Math.max(0.05, ...peaks);
    return peaks.map((p) => Math.max(0.08, Math.round((p / peakMax) * 100) / 100));
  } catch {
    return Array.from(
      { length: bars },
      (_, i) => Math.round((0.25 + 0.55 * Math.abs(Math.sin(i * 0.45))) * 100) / 100
    );
  }
}

export async function generateDemoAssets(mediaDir: string) {
  await fs.mkdir(mediaDir, { recursive: true });
  const created: Item[] = [];

  // 1. Tactile Warm Editorial Still (SVG -> high-res PNG via python or pure SVG image)
  // Actually browsers render SVG images seamlessly AND canvas can draw them cleanly!
  // Let's create PNGs for universal ffmpeg/canvas/agent compatibility using python3 (standard library only, pure PNG!).
  const pyScript = `
import math, os, struct, wave, zlib, sys

out_dir = sys.argv[1]

def write_png(path, width, height, rgb_fn):
    raw = bytearray()
    for y in range(height):
        raw.append(0)
        for x in range(width):
            r, g, b = rgb_fn(x, y, width, height)
            raw.extend((max(0, min(255, int(r))), max(0, min(255, int(g))), max(0, min(255, int(b)))))
    def chunk(tag, data):
        return struct.pack('!I', len(data)) + tag + data + struct.pack('!I', zlib.crc32(tag + data) & 0xffffffff)
    ihdr = struct.pack('!IIBBBBB', width, height, 8, 2, 0, 0, 0)
    idat = zlib.compress(bytes(raw), 6)
    with open(path, 'wb') as f:
        f.write(b'\\x89PNG\\r\\n\\x1a\\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', idat) + chunk(b'IEND', b''))

# Image 1: Warm sunlit linen + terracotta ceramic shadows
def img_warm(x, y, w, h):
    nx, ny = x / w, y / h
    grain = ((math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1.0 - 0.5) * 9
    # base warm cream gradient
    r = 244 - ny * 20 - nx * 10 + grain
    g = 236 - ny * 26 - nx * 12 + grain
    b = 223 - ny * 32 - nx * 16 + grain
    # soft terracotta arch
    dx, dy = (nx - 0.52) / 0.30, (ny - 0.58) / 0.36
    if (dx * dx + dy * dy < 1.0 and ny < 0.78) or (abs(nx - 0.52) < 0.30 and 0.58 <= ny < 0.88):
        shade = max(0.0, min(1.0, (nx - 0.22) / 0.6))
        r = 204 - shade * 42 + grain
        g = 112 - shade * 30 + grain
        b = 82 - shade * 24 + grain
    # deep espresso ceramic bowl band
    if 0.68 < ny < 0.74 and 0.20 < nx < 0.82:
        r, g, b = 46 + grain * 0.5, 39 + grain * 0.5, 36 + grain * 0.5
    # warm sunlit highlight circle
    hx, hy = (nx - 0.33) / 0.14, (ny - 0.30) / 0.14
    dist = math.sqrt(hx*hx + hy*hy)
    if dist < 1.0:
        blend = (1.0 - dist) * 0.55
        r = r * (1 - blend) + 255 * blend
        g = g * (1 - blend) + 245 * blend
        b = b * (1 - blend) + 225 * blend
    return (r, g, b)

# Image 2: Crisp Swiss Studio Grid + Cobalt Accent
def img_swiss(x, y, w, h):
    nx, ny = x / w, y / h
    r, g, b = 247, 247, 245
    # fine hairlines
    if x % 64 == 0 or y % 64 == 0:
        r, g, b = 224, 224, 220
    # deep ink card
    if 0.10 < nx < 0.62 and 0.14 < ny < 0.56:
        r, g, b = 22, 24, 28
        if 0.15 < nx < 0.44 and 0.22 < ny < 0.28:
            r, g, b = 247, 247, 245
        if 0.15 < nx < 0.54 and 0.34 < ny < 0.37:
            r, g, b = 152, 158, 168
    # electric cobalt accent block
    if 0.48 < nx < 0.88 and 0.46 < ny < 0.84:
        r, g, b = 36, 92, 245
        cx, cy = (nx - 0.68) / 0.11, (ny - 0.65) / 0.11
        if cx*cx + cy*cy < 1.0:
            r, g, b = 245, 248, 255
    # sage micro tag
    if 0.10 < nx < 0.38 and 0.68 < ny < 0.80:
        r, g, b = 216, 232, 220
    return (r, g, b)

# Image 3: Nocturnal Moss & Amber Glow
def img_nocturne(x, y, w, h):
    nx, ny = x / w, y / h
    grain = ((math.sin(x * 9.13 + y * 51.7) * 29311.2) % 1.0 - 0.5) * 8
    r = 18 + ny * 12 + grain
    g = 28 + ny * 18 + grain
    b = 24 + ny * 12 + grain
    # amber radial glow
    gx, gy = (nx - 0.58) / 0.42, (ny - 0.44) / 0.42
    d = math.sqrt(gx*gx + gy*gy)
    if d < 1.0:
        fall = (1.0 - d) ** 2.2
        r += 225 * fall
        g += 148 * fall
        b += 54 * fall
    # soft frosted glass card overlay
    if 0.14 < nx < 0.72 and 0.52 < ny < 0.86:
        r = r * 0.72 + 255 * 0.14
        g = g * 0.72 + 250 * 0.14
        b = b * 0.72 + 235 * 0.12
        if abs(nx - 0.14) < 0.004 or abs(nx - 0.72) < 0.004 or abs(ny - 0.52) < 0.004 or abs(ny - 0.86) < 0.004:
            r, g, b = 232, 205, 160
    return (r, g, b)

write_png(os.path.join(out_dir, 'demo-warm-terracotta.png'), 420, 520, img_warm)
write_png(os.path.join(out_dir, 'demo-swiss-grid.png'), 480, 380, img_swiss)
write_png(os.path.join(out_dir, 'demo-nocturne-amber.png'), 440, 480, img_nocturne)

# Audio 1: Crisp Tactile Wood Click (0.35s)
sr = 44100
def write_wav(path, samples):
    with wave.open(path, 'w') as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        frames = bytearray()
        for s in samples:
            v = max(-1.0, min(1.0, s))
            frames.extend(struct.pack('<h', int(v * 32767)))
        wf.writeframes(bytes(frames))

click_samples = []
for i in range(int(sr * 0.42)):
    t = i / sr
    # double woody tap
    s1 = math.exp(-t * 48) * (0.7 * math.sin(2 * math.pi * (680 + 420 * math.exp(-t * 80)) * t) + 0.3 * math.sin(2 * math.pi * 1420 * t))
    t2 = t - 0.14
    s2 = 0.0
    if t2 > 0:
        s2 = 0.55 * math.exp(-t2 * 56) * math.sin(2 * math.pi * (920 + 260 * math.exp(-t2 * 90)) * t2)
    click_samples.append((s1 + s2) * 0.85)
write_wav(os.path.join(out_dir, 'demo-tactile-wood-click.wav'), click_samples)

# Audio 2: Warm Glass Chime Pad (2.4s)
chime_samples = []
freqs = [329.63, 415.30, 493.88, 659.25]
for i in range(int(sr * 2.4)):
    t = i / sr
    env = min(1.0, t / 0.06) * math.exp(-t * 1.45)
    val = 0.0
    for idx, f in enumerate(freqs):
        stagger = max(0.0, t - idx * 0.045)
        if stagger > 0:
            val += (0.28 / (idx * 0.25 + 1)) * math.sin(2 * math.pi * f * stagger) * math.exp(-stagger * (1.1 + idx * 0.2))
    chime_samples.append(val * env * 1.4)
write_wav(os.path.join(out_dir, 'demo-warm-chime.wav'), chime_samples)
`;

  await execFileAsync('/opt/homebrew/bin/python3', ['-c', pyScript, mediaDir]);

  // Video 1: Smooth Spring Motion Loop (3.2s MP4 via ffmpeg)
  const videoPath = path.join(mediaDir, 'demo-spring-motion.mp4');
  await execFileAsync(FFMPEG, [
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=c=0x16181c:s=480x360:d=3.2:r=30',
    '-vf',
    "drawbox=x='180+115*sin(2*PI*t/1.6)*exp(-0.35*mod(t,1.6))':y='120+28*cos(2*PI*t/1.6)':w=110:h=110:color=0xe07a5f@0.95:t=fill," +
      "drawbox=x='180+115*sin(2*PI*t/1.6)*exp(-0.35*mod(t,1.6))+18':y='120+28*cos(2*PI*t/1.6)+18':w=74:h=74:color=0xf4ece0@0.85:t=fill",
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    videoPath
  ]);

  const files: Pick<Item, 'title' | 'kind' | 'filename'>[] = [
    { filename: 'demo-warm-terracotta.png', title: 'Warm Terracotta Arch', kind: 'image' },
    { filename: 'demo-spring-motion.mp4', title: 'Spring Overshoot Loop', kind: 'video' },
    { filename: 'demo-swiss-grid.png', title: 'Swiss Grid + Cobalt', kind: 'image' },
    { filename: 'demo-tactile-wood-click.wav', title: 'Wood Tactile Click', kind: 'audio' },
    { filename: 'demo-nocturne-amber.png', title: 'Nocturne Amber Glow', kind: 'image' },
    { filename: 'demo-warm-chime.wav', title: 'Warm Glass Chime', kind: 'audio' }
  ];

  for (const f of files) {
    const full = path.join(mediaDir, f.filename);
    const meta = await probeMedia(full);
    let poster = null;
    let waveform = null;
    if (f.kind === 'video') {
      const posterName = f.filename.replace(/\.[^.]+$/, '-poster.png');
      const ok = await extractVideoPoster(full, path.join(mediaDir, posterName));
      if (ok) poster = posterName;
    }
    if (f.kind === 'audio') {
      waveform = await extractAudioWaveform(full, 44);
    }
    created.push({
      id: `item_${Math.random().toString(36).slice(2, 10)}`,
      title: f.title,
      kind: f.kind,
      filename: f.filename,
      poster,
      waveform,
      duration: meta.duration,
      width: meta.width,
      height: meta.height,
      palette: [],
      createdAt: Date.now()
    });
  }

  return created;
}
