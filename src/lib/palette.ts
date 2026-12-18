import type { Box } from '../model.ts';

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

export function hexToRgb(hex = '#000000') {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0');
  const num = parseInt(full, 16);
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

export function colorDistance(h1: string, h2: string) {
  const a = hexToRgb(h1);
  const b = hexToRgb(h2);
  return Math.sqrt((a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2);
}

/**
 * Extracts up to `count` distinct representative hex colors from an image URL,
 * optionally cropped to normalized `box` ({ x, y, w, h }).
 */
export function extractPaletteFromUrl(imgUrl: string, count = 5, box: Box | null = null) {
  return new Promise<string[]>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const size = 64;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve([]);
        const sx = box ? Math.floor(box.x * img.naturalWidth) : 0;
        const sy = box ? Math.floor(box.y * img.naturalHeight) : 0;
        const sw = box ? Math.max(4, Math.floor(box.w * img.naturalWidth)) : img.naturalWidth;
        const sh = box ? Math.max(4, Math.floor(box.h * img.naturalHeight)) : img.naturalHeight;
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, size, size);

        const data = ctx.getImageData(0, 0, size, size).data;
        const buckets = new Map<string, { count: number; r: number; g: number; b: number }>();
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 120) continue;
          const r = Math.round(data[i] / 24) * 24;
          const g = Math.round(data[i + 1] / 24) * 24;
          const b = Math.round(data[i + 2] / 24) * 24;
          const key = `${r},${g},${b}`;
          const prev = buckets.get(key) || { count: 0, r: 0, g: 0, b: 0 };
          prev.count += 1;
          prev.r += data[i];
          prev.g += data[i + 1];
          prev.b += data[i + 2];
          buckets.set(key, prev);
        }

        const sorted = [...buckets.values()]
          .sort((a, b) => b.count - a.count)
          .map((b) => rgbToHex(b.r / b.count, b.g / b.count, b.b / b.count));

        const picked: string[] = [];
        for (const hex of sorted) {
          if (picked.every((p) => colorDistance(p, hex) > 42)) {
            picked.push(hex);
            if (picked.length >= count) break;
          }
        }
        resolve(picked);
      } catch {
        resolve([]);
      }
    };
    img.onerror = () => resolve([]);
    img.src = imgUrl;
  });
}
