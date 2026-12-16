function rgbToHex(r, g, b) {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export function hexToRgb(hex = '#000000') {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0');
  const num = parseInt(full, 16);
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

export function relativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  const lin = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

export function saturationScore(hex) {
  const { r, g, b } = hexToRgb(hex);
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  if (max === min) return 0;
  const l = (max + min) / 2;
  return (max - min) / (1 - Math.abs(2 * l - 1));
}

export function colorDistance(h1, h2) {
  const a = hexToRgb(h1);
  const b = hexToRgb(h2);
  return Math.sqrt((a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2);
}

export function shiftWarmth(hex, warmth = 0.5) {
  const { r, g, b } = hexToRgb(hex);
  const delta = (warmth - 0.5) * 28;
  return rgbToHex(r + delta * 0.9, g + delta * 0.2, b - delta * 0.9);
}

export function mixHex(h1, h2, t = 0.5) {
  const a = hexToRgb(h1);
  const b = hexToRgb(h2);
  return rgbToHex(
    a.r + (b.r - a.r) * t,
    a.g + (b.g - a.g) * t,
    a.b + (b.b - a.b) * t
  );
}

export function legibleTextFor(bgHex) {
  return relativeLuminance(bgHex) > 0.44 ? '#191715' : '#F6F2EB';
}

/**
 * Extracts up to `count` distinct representative hex colors from an image URL,
 * optionally cropped to normalized `box` ({ x, y, w, h }).
 */
export function extractPaletteFromUrl(imgUrl, count = 5, box = null) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const size = 64;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const sx = box ? Math.floor(box.x * img.naturalWidth) : 0;
        const sy = box ? Math.floor(box.y * img.naturalHeight) : 0;
        const sw = box ? Math.max(4, Math.floor(box.w * img.naturalWidth)) : img.naturalWidth;
        const sh = box ? Math.max(4, Math.floor(box.h * img.naturalHeight)) : img.naturalHeight;
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, size, size);

        const data = ctx.getImageData(0, 0, size, size).data;
        const buckets = new Map();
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

        const picked = [];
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

/**
 * Given a pool of extracted swatches and surface mode ('light' | 'dark'),
 * picks balanced bg, surface, ink, and accent roles.
 */
export function pickRolesFromSwatches(swatches = [], surfaceMode = 'light') {
  const unique = [];
  for (const hex of swatches) {
    if (!hex) continue;
    if (unique.every((u) => colorDistance(u, hex) > 28)) unique.push(hex);
  }
  if (!unique.length) {
    return surfaceMode === 'dark'
      ? { bg: '#161817', surface: '#212421', ink: '#F5EFE6', accent: '#E08E45', swatches: ['#161817', '#E08E45', '#F5EFE6'] }
      : { bg: '#F4EFE6', surface: '#FFFBF5', ink: '#1C1917', accent: '#C86446', swatches: ['#F4EFE6', '#C86446', '#1C1917'] };
  }

  const byLum = [...unique].sort((a, b) => relativeLuminance(a) - relativeLuminance(b));
  const bySat = [...unique].sort((a, b) => {
    const scoreA = saturationScore(a) * (1 - Math.abs(relativeLuminance(a) - 0.42));
    const scoreB = saturationScore(b) * (1 - Math.abs(relativeLuminance(b) - 0.42));
    return scoreB - scoreA;
  });

  const accent = bySat[0] || '#C86446';

  if (surfaceMode === 'dark') {
    const darkest = byLum[0];
    const bg = relativeLuminance(darkest) < 0.14 ? darkest : mixHex(darkest, '#121314', 0.65);
    const surface = mixHex(bg, '#FFFFFF', 0.09);
    const ink = mixHex(byLum[byLum.length - 1], '#FAF6F0', 0.72);
    return { bg, surface, ink, accent, swatches: unique.slice(0, 8) };
  }

  const lightest = byLum[byLum.length - 1];
  const bg = relativeLuminance(lightest) > 0.72 ? lightest : mixHex(lightest, '#F7F3EC', 0.72);
  const surface = mixHex(bg, '#FFFFFF', 0.65);
  const ink = relativeLuminance(byLum[0]) < 0.15 ? byLum[0] : '#1C1917';
  return { bg, surface, ink, accent, swatches: unique.slice(0, 8) };
}
