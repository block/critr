export type RGB = { r: number; g: number; b: number };

export function hexToRgb(hex: string) {
  const clean = String(hex || '')
    .replace('#', '')
    .trim();
  if (clean.length !== 6) return null;
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return null;
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

export function rgbToHex(r: number, g: number, b: number) {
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

export function perceptualDistance(c1: RGB | null, c2: RGB | null) {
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
  return describeHue(h, s, l);
}

function describeHue(h: number, s: number, l: number) {
  if (h < 15 || h >= 345) return l > 0.65 ? 'blush' : 'coral';
  if (h < 35) {
    if (l > 0.66) return 'warm peach';
    if (s > 0.55) return 'terracotta';
    return 'warm brown';
  }
  if (h < 58) return l > 0.65 ? 'warm sand' : 'ochre';
  return describeCoolHue(h, s, l);
}

function describeCoolHue(h: number, s: number, l: number) {
  if (h < 85) return 'olive';
  if (h < 160) return s < 0.35 ? 'sage' : 'emerald';
  if (h < 205) return 'teal';
  if (h < 245) return l > 0.65 ? 'sky blue' : 'cobalt';
  if (h < 285) return l > 0.65 ? 'lavender' : 'indigo';
  return l > 0.65 ? 'dusty rose' : 'magenta';
}

export function summarizePalette(swatches: string[] = []) {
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
