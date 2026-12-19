import type { Board } from '../model.ts';
import { mediaUrl } from './api.ts';

function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = 3) {
  const words = String(text || '').split(/\s+/);
  const lines = [];
  let current = '';
  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = w;
      if (lines.length >= maxLines - 1) break;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, -1)}…`;
  }
  return lines;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
const cols = 3;
const width = 1440;
const headerH = 152;
const pad = 36;
const gap = 24;
const cardW = Math.floor((width - pad * 2 - gap * (cols - 1)) / cols);
const inset = 12;
const mediaW = cardW - inset * 2;
const mediaH = 226;
const cardH = inset + mediaH + 112;

function collectCards(board: Board) {
  const itemById = new Map((board.items || []).map((i) => [i.id, i]));
  const allSegs = (board.critiques || []).flatMap((c) => c.segments || []);

  const cards = [];
  const coveredItems = new Set();

  for (const seg of allSegs) {
    if (!seg.itemId) continue;
    const item = itemById.get(seg.itemId);
    if (!item) continue;
    coveredItems.add(item.id);
    cards.push({
      item,
      text: seg.text,
      stance: seg.stance || 'note',
      box: seg.box || null,
      mediaTime: seg.mediaTime,
      keyframeFile: seg.keyframeFile || null,
      dimensions: seg.dimensions || []
    });
  }

  for (const item of board.items || []) {
    if (!coveredItems.has(item.id)) {
      cards.push({
        item,
        text: `${item.title} (${item.kind})`,
        stance: 'note',
        box: null,
        mediaTime: null,
        keyframeFile: null,
        dimensions: []
      });
    }
  }
  return { displayCards: cards.slice(0, 12), noteCount: allSegs.length };
}

type Card = ReturnType<typeof collectCards>['displayCards'][number];

function drawSwatches(ctx: CanvasRenderingContext2D, board: Board) {
  // Swatch strip (circular swatches extracted from board references!)
  const itemSwatches = (board.items || []).flatMap((it) => it.palette || []);
  const swatches = Array.from(
    new Set(
      [...(board.swatches || []), ...itemSwatches, ...(board.vibe?.swatches || [])].filter(Boolean)
    )
  ).slice(0, 8);
  swatches.forEach((hex, idx) => {
    const cx = pad + 12 + idx * 72;
    const cy = 114;
    ctx.beginPath();
    ctx.arc(cx, cy, 11, 0, Math.PI * 2);
    ctx.fillStyle = hex;
    ctx.fill();
    ctx.strokeStyle = 'rgba(44,44,44,0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#777777';
    ctx.font = '500 10px ui-monospace, Menlo, monospace';
    ctx.fillText(hex.toUpperCase(), cx - 12, cy + 25);
  });
}

async function drawMedia(
  ctx: CanvasRenderingContext2D,
  board: Board,
  c: Card,
  mx: number,
  my: number
) {
  if (c.item.kind === 'audio') {
    ctx.fillStyle = '#EFECE7';
    ctx.fillRect(mx, my, mediaW, mediaH);
    const bars = c.item.waveform?.length ? c.item.waveform : Array<number>(32).fill(0.4);
    const barW = (mediaW - 44) / bars.length;
    bars.forEach((amp, bi) => {
      const bh = Math.max(8, amp * (mediaH - 72));
      ctx.fillStyle = bi % 3 === 0 ? '#FAA164' : '#2C2C2C';
      ctx.fillRect(mx + 22 + bi * barW, my + (mediaH - bh) / 2, Math.max(2, barW - 3), bh);
    });
  } else {
    const imgFile = c.keyframeFile || (c.item.kind === 'video' ? c.item.poster : c.item.filename);
    const img = imgFile ? await loadImage(mediaUrl(board.id, imgFile)) : null;
    if (img) {
      const scale = Math.min(mediaW / img.naturalWidth, mediaH / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      const dx = mx + (mediaW - dw) / 2;
      const dy = my + (mediaH - dh) / 2;
      ctx.fillStyle = '#EAEAE8';
      ctx.fillRect(mx, my, mediaW, mediaH);
      ctx.drawImage(img, dx, dy, dw, dh);

      if (c.box) {
        ctx.fillStyle = 'rgba(241, 241, 241, 0.56)';
        ctx.fillRect(mx, my, mediaW, mediaH);
        const bx = dx + c.box.x * dw;
        const by = dy + c.box.y * dh;
        const bw = c.box.w * dw;
        const bh = c.box.h * dh;
        ctx.drawImage(
          img,
          c.box.x * img.naturalWidth,
          c.box.y * img.naturalHeight,
          c.box.w * img.naturalWidth,
          c.box.h * img.naturalHeight,
          bx,
          by,
          bw,
          bh
        );
        ctx.strokeStyle = '#FAA164';
        ctx.lineWidth = 3;
        ctx.strokeRect(bx, by, bw, bh);
      }
    } else {
      ctx.fillStyle = '#EAEAE8';
      ctx.fillRect(mx, my, mediaW, mediaH);
    }
  }
}

async function drawCard(ctx: CanvasRenderingContext2D, board: Board, c: Card, i: number) {
  const col = i % cols;
  const row = Math.floor(i / cols);
  const x = pad + col * (cardW + gap);
  const y = headerH + pad + row * (cardH + gap);

  // Crisp white elevated card
  roundRectPath(ctx, x, y, cardW, cardH, 20);
  ctx.fillStyle = '#FAFAFA';
  ctx.fill();
  ctx.strokeStyle = 'rgba(44, 44, 44, 0.08)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Inner media frame (concentric 14px radius)
  const mx = x + inset;
  const my = y + inset;
  ctx.save();
  roundRectPath(ctx, mx, my, mediaW, mediaH, 14);
  ctx.clip();
  await drawMedia(ctx, board, c, mx, my);
  ctx.restore();

  // Circular / pill index badge
  const badgeColor = c.stance === 'avoid' ? '#B84242' : c.stance === 'keep' ? '#171717' : '#777777';
  roundRectPath(ctx, mx + 10, my + 10, 38, 24, 12);
  ctx.fillStyle = badgeColor;
  ctx.fill();
  ctx.fillStyle = '#FAFAFA';
  ctx.font = '600 11.5px ui-monospace, Menlo, monospace';
  const numLabel = String(i + 1).padStart(2, '0');
  ctx.fillText(numLabel, mx + 22, my + 26);

  // Caption area
  const tag = c.stance === 'avoid' ? 'AVOID' : c.stance === 'keep' ? 'KEEP' : 'REF';
  const cropLabel = c.box?.coordinateSpace ? ' · CROP' : ' · CHECK OLDER CROP';
  const metaSuffix =
    typeof c.mediaTime === 'number' ? ` · @${c.mediaTime.toFixed(1)}s` : c.box ? cropLabel : '';
  ctx.fillStyle = c.stance === 'avoid' ? '#B84242' : '#777777';
  ctx.font = '600 10.5px ui-monospace, Menlo, monospace';
  ctx.fillText(`${tag}${metaSuffix} · ${c.item.title}`, x + 16, my + mediaH + 24);

  ctx.fillStyle = '#2C2C2C';
  ctx.font = '400 13px "Inter", -apple-system, sans-serif';
  const lines = wrapText(ctx, c.text, cardW - 32, 3);
  lines.forEach((ln, li) => {
    ctx.fillText(ln, x + 16, my + mediaH + 46 + li * 18);
  });
}

/**
 * Generates an annotated light-gallery contact-sheet.png (data URL) matching
 * the soft-gray + crisp-white concentric aesthetic.
 */
export async function renderContactSheet(board: Board) {
  const { displayCards, noteCount } = collectCards(board);
  const rows = Math.max(1, Math.ceil(displayCards.length / cols));
  const height = headerH + pad + rows * cardH + (rows - 1) * gap + pad;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas rendering unavailable');

  // Soft gray canvas (#F1F1F1) + whisper of warm peach glow
  ctx.fillStyle = '#F1F1F1';
  ctx.fillRect(0, 0, width, height);
  const glow = ctx.createRadialGradient(140, 80, 10, 140, 80, 620);
  glow.addColorStop(0, 'rgba(250, 161, 100, 0.16)');
  glow.addColorStop(1, 'rgba(241, 241, 241, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Header
  ctx.fillStyle = '#171717';
  ctx.font = '600 28px "Helvetica Neue", "Inter", -apple-system, sans-serif';
  ctx.fillText(`CONTACT SHEET — ${board.title || 'Moodboard'}`, pad, 56);

  ctx.fillStyle = '#777777';
  ctx.font = '400 14px "Inter", -apple-system, sans-serif';
  const itemCount = (board.items || []).length;
  const subtitleParts = [
    `${itemCount} ${itemCount === 1 ? 'reference' : 'references'}`,
    noteCount > 0
      ? `${noteCount} ${noteCount === 1 ? 'critique note' : 'critique notes'}`
      : `${displayCards.length} ${displayCards.length === 1 ? 'callout' : 'callouts'}`
  ];
  ctx.fillText(subtitleParts.join(' · '), pad, 82);
  drawSwatches(ctx, board);
  // Render cards with concentric corners (20px outer / 14px inner)
  for (let i = 0; i < displayCards.length; i++) {
    await drawCard(ctx, board, displayCards[i], i);
  }
  return canvas.toDataURL('image/png');
}
