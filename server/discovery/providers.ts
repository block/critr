import type { SearchHit } from '../../src/discovery.ts';

interface OpenverseImage {
  url: string;
  title?: string;
  width?: number;
  height?: number;
  license?: string;
  creator?: string;
  thumbnail?: string;
  foreign_landing_url?: string;
  tags?: { name: string }[];
}

interface WikimediaPage {
  title: string;
  imageinfo?: {
    url: string;
    mime: string;
    thumburl?: string;
    descriptionurl?: string;
    width?: number;
    height?: number;
    thumbwidth?: number;
    thumbheight?: number;
  }[];
}

interface ArenaBlock {
  id?: number;
  title?: string;
  generated_title?: string;
  description?: string;
  user?: { full_name?: string };
  source?: { url?: string };
  image?: Partial<
    Record<
      'original' | 'display' | 'large' | 'square',
      { url: string; width?: number; height?: number }
    >
  >;
}

function extractDomain(urlStr: string) {
  try {
    return new URL(urlStr).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

/**
 * Openverse CC public API — zero-auth photography, editorial prints, archival art & textures.
 */
export async function fetchOpenverseImages(query: string, maxResults = 12): Promise<SearchHit[]> {
  try {
    const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=${maxResults}&mature=false`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'Critr/0.1 (Moodboard Studio)' },
      signal: AbortSignal.timeout(8000)
    });
    if (!resp.ok) return [];
    const data: { results?: OpenverseImage[] } = await resp.json();
    return (data.results || [])
      .filter((r) => r.url && (!r.width || r.width >= 300) && (!r.height || r.height >= 240))
      .map((r) => ({
        title: r.title || 'Openverse image',
        caption: [r.title, ...(r.tags || []).map((t) => t.name).slice(0, 6)]
          .filter(Boolean)
          .join(', '),
        author: r.creator || '',
        kind: 'image',
        image: r.url,
        mediaUrl: r.url,
        thumbnail: r.thumbnail || r.url,
        sourceUrl: r.foreign_landing_url || r.url,
        originUrl: r.foreign_landing_url || null,
        sourceDomain: extractDomain(r.foreign_landing_url || r.url || 'openverse.org'),
        sourceName: r.license ? `Openverse · CC ${r.license.toUpperCase()}` : 'Openverse',
        width: Number(r.width || 0),
        height: Number(r.height || 0),
        aiGenerated: false,
        provider: 'openverse'
      }));
  } catch {
    return [];
  }
}

function wikimediaHits(pages: WikimediaPage[]) {
  const hits: SearchHit[] = [];
  for (const p of pages) {
    const info = p.imageinfo?.[0];
    if (!info?.mime?.startsWith('image/') || info.mime.includes('svg')) continue;
    if ((info.width || 0) < 300 || (info.height || 0) < 240) continue;
    const cleanTitle = String(p.title || '')
      .replace(/^File:/i, '')
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim();
    hits.push({
      title: cleanTitle || 'Wikimedia archival image',
      caption: cleanTitle,
      author: '',
      kind: 'image',
      image: info.thumburl || info.url,
      mediaUrl: info.thumburl || info.url,
      thumbnail: info.thumburl || info.url,
      sourceUrl: info.descriptionurl || info.url,
      originUrl: info.descriptionurl || null,
      sourceDomain: 'commons.wikimedia.org',
      sourceName: 'Wikimedia Archive',
      width: Number(info.thumbwidth || info.width || 0),
      height: Number(info.thumbheight || info.height || 0),
      aiGenerated: false,
      provider: 'wikimedia'
    });
  }
  return hits;
}

/**
 * Wikimedia Commons API — zero-auth fine art, vintage print, collage & archival photography.
 */
export async function fetchWikimediaImages(query: string, maxResults = 8): Promise<SearchHit[]> {
  try {
    const url =
      `https://commons.wikimedia.org/w/api.php?action=query&generator=search` +
      `&gsrsearch=${encodeURIComponent(query)}&gsrnamespace=6&gsrlimit=${maxResults}` +
      `&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=600&format=json`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'Critr/0.1 (Moodboard Studio)' },
      signal: AbortSignal.timeout(7000)
    });
    if (!resp.ok) return [];
    const data: { query?: { pages?: Record<string, WikimediaPage> } } = await resp.json();
    const pages = Object.values(data.query?.pages || {});
    return wikimediaHits(pages);
  } catch {
    return [];
  }
}

/**
 * Optional Are.na v3 search when ARENA_ACCESS_TOKEN is configured.
 */
export async function fetchArenaV3Images(query: string, maxResults = 10): Promise<SearchHit[]> {
  const token = process.env.ARENA_ACCESS_TOKEN;
  if (!token) return [];
  try {
    const url = `https://api.are.na/v3/search?q=${encodeURIComponent(query)}&per=${maxResults}`;
    const resp = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': 'Critr/0.1 (Moodboard Studio)'
      },
      signal: AbortSignal.timeout(8000)
    });
    if (!resp.ok) return [];
    const data: { data?: ArenaBlock[]; blocks?: ArenaBlock[] } = await resp.json();
    const blocks = data.data || data.blocks || [];
    return blocks
      .filter((b) => b.image?.original?.url || b.image?.display?.url || b.image?.large?.url)
      .map((b): SearchHit => {
        const img = b.image?.original?.url || b.image?.large?.url || b.image?.display?.url || '';
        const thumb = b.image?.display?.url || b.image?.square?.url || img;
        return {
          title: b.title || b.generated_title || 'Are.na block',
          caption: b.title || b.description || '',
          author: b.user?.full_name || '',
          kind: 'image',
          image: img,
          mediaUrl: img,
          thumbnail: thumb,
          sourceUrl: b.id ? `https://www.are.na/block/${b.id}` : 'https://www.are.na',
          originUrl: b.source?.url || null,
          sourceDomain: 'are.na',
          sourceName: 'Are.na',
          width: Number(b.image?.original?.width || 800),
          height: Number(b.image?.original?.height || 800),
          aiGenerated: false,
          provider: 'arena'
        };
      });
  } catch {
    return [];
  }
}
