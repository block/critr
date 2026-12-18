import { spawn } from 'node:child_process';
import type { SearchHit } from '../../src/discovery.ts';
import { resolveBin } from '../binaries.ts';
import { BROWSER_USER_AGENT } from '../user-agent.ts';
import { perceptualDistance, type RGB, rgbToHex } from './colors.ts';

const FFMPEG = resolveBin('FFMPEG_BIN', 'ffmpeg');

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

export async function sampleCandidatePalette(candidate: SearchHit) {
  const thumbUrl = candidate.thumbnail || candidate.image;
  if (!thumbUrl) return [];
  try {
    const resp = await fetch(thumbUrl, {
      headers: { 'User-Agent': BROWSER_USER_AGENT },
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
