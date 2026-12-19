import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { Box, Item, MediaKind } from '../src/model.ts';
import { resolveBin } from './binaries.ts';

const execFileAsync = promisify(execFile);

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
  if (!box || ![box.x, box.y, box.w, box.h].every(Number.isFinite)) return false;
  const x = Math.max(0, box.x);
  const y = Math.max(0, box.y);
  const w = Math.min(1 - x, box.w);
  const h = Math.min(1 - y, box.h);
  if (w <= 0 || h <= 0) return false;

  // Use the decoded dimensions after rotation. Without exact, subsampled JPEGs
  // round odd sizes down to even numbers, including one pixel down to zero.
  const width = `'max(1,round(iw*${w}))'`;
  const height = `'max(1,round(ih*${h}))'`;
  try {
    await execFileAsync(FFMPEG, [
      '-y',
      '-i',
      imagePath,
      '-vf',
      `crop=${width}:${height}:iw*${x}:ih*${y}:exact=1`,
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

  const script = fileURLToPath(new URL('./demo-assets.py', import.meta.url));
  await execFileAsync(resolveBin('PYTHON_BIN', 'python3'), [script, mediaDir]);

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
