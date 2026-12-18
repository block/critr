import type { SearchHit } from '../../src/discovery.ts';
import { BROWSER_USER_AGENT } from '../user-agent.ts';

function stripCaptionTags(text = '') {
  return String(text)
    .replace(/<\/?[a-z]+>/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function tileEnd(unescaped: string, idx: number) {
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
  return end;
}

function validSize(width: number, height: number) {
  if (width > 0 && height > 0) {
    if (width < 240 || height < 200) return false;
    const ratio = width / height;
    if (ratio > 3 || ratio < 0.32) return false;
  }
  return true;
}

function parseTile(json: string): SearchHit | null {
  const obj = JSON.parse(json);
  const el = obj.element;
  const media = el?.media;
  if (!el || !media) return null;
  if (media.notSafeForWorkStatus && media.notSafeForWorkStatus !== 'SAFE') return null;

  const isVideo = media.__typename === 'Video' || Boolean(media.mux?.mp4Url);
  const rawImage = isVideo ? media.thumbnail?.url : media.url;
  if (!rawImage?.startsWith('http')) return null;

  const width = Number(media.width || 0);
  const height = Number(media.height || 0);
  if (!validSize(width, height)) return null;
  const caption = stripCaptionTags(el.generatedCaption?.text || '');
  const author = el.source?.author?.fullName || el.source?.author?.username || '';
  const title = referenceTitle(caption, author);
  const cleanBase = rawImage.split('?')[0];
  const image = `${cleanBase}?format=webp`;
  const thumbnail = `${cleanBase}?format=webp&w=480`;
  return {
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
  };
}

/**
 * Primary high-taste moodboard source: Cosmos.so curated visual elements.
 * Parses SSR ElementTileResult payloads with real captions, dimensions, NSFW/AI flags, and CDN URLs.
 */
export async function fetchCosmosElements(query: string, maxResults = 16): Promise<SearchHit[]> {
  try {
    const url = `https://www.cosmos.so/search/elements/${encodeURIComponent(query)}`;
    const resp = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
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
      const end = tileEnd(unescaped, idx);
      if (end === -1) {
        pos = idx + needle.length;
        continue;
      }
      pos = end;

      try {
        const hit = parseTile(unescaped.slice(idx, end));
        if (hit) items.push(hit);
      } catch {
        // skip malformed chunk
      }
    }

    return items;
  } catch {
    return [];
  }
}

function referenceTitle(caption: string, author: string) {
  return caption ? caption.slice(0, 96) : author ? `Curated ref by ${author}` : 'Cosmos reference';
}
