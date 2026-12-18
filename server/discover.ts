import type { Angle, DiscoveryOptions, DiscoveryResult, SearchHit } from '../src/discovery.ts';
import { buildHeuristicAngles, type SearchBoard } from './discovery/angles.ts';
import { maybeSynthesizeWithLLM } from './discovery/llm.ts';
import {
  type RankedHit,
  rerankAndSelect,
  scoreMetadata,
  selectAcrossAngles
} from './discovery/ranking.ts';
import { sampleCandidatePalette } from './discovery/sampling.ts';
import { fetchForAngle, type Search } from './discovery/search.ts';

async function runPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>
) {
  const results = new Array<R>(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const cur = idx++;
      results[cur] = await fn(items[cur], cur);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results;
}

export async function discoverReferences(
  board: SearchBoard,
  options: DiscoveryOptions = {}
): Promise<DiscoveryResult> {
  const {
    customAngles = null,
    extraPrompt = '',
    sourcePreset = 'auto', // 'auto' | 'cosmos' | 'ui' | 'editorial' | 'openverse'
    excludeUrls = [],
    passedNotes = [],
    limit = 12
  } = options;

  const synthesis = buildHeuristicAngles(board, { extraPrompt, passedNotes });

  let angles: Angle[];
  let synthesizedBy = 'local';

  if (Array.isArray(customAngles) && customAngles.length > 0) {
    angles = customAngles
      .filter((a) => a && String(a.query || '').trim().length >= 2)
      .slice(0, 4)
      .map((a, idx) => ({
        id: a.id || `angle_custom_${idx}`,
        label: String(a.label || `Angle ${idx + 1}`).slice(0, 32),
        query: String(a.query).trim().slice(0, 90),
        rationale: String(a.rationale || 'Custom angle')
      }));
    synthesizedBy = 'custom';
  } else {
    const llmAngles = await maybeSynthesizeWithLLM(board, synthesis, extraPrompt);
    if (llmAngles?.length) {
      angles = llmAngles;
      synthesizedBy = 'llm';
    } else {
      angles = synthesis.angles;
    }
  }

  const seenUrls = new Set(
    [...(board.items || []).map((i) => i.sourceUrl).filter(Boolean), ...excludeUrls].map((u) =>
      String(u).split('?')[0].toLowerCase()
    )
  );

  const requests = new Map<string, Promise<SearchHit[]>>();
  const search: Search = (provider, query, count) => {
    const key = `${provider.name}:${query.toLowerCase()}`;
    const pending = requests.get(key) ?? provider(query, count);
    requests.set(key, pending);
    return pending;
  };
  const rawBatches = await Promise.all(
    angles.map((angle) => fetchForAngle(angle, { mode: synthesis.mode, sourcePreset, search }))
  );

  const unique: RankedHit[] = [];
  // Give each angle a chance to claim shared hits before the shortlist.
  const hits = selectAcrossAngles(rawBatches.flat(), Infinity);
  for (const hit of hits) {
    const normImg = String(hit.image || '')
      .split('?')[0]
      .toLowerCase();
    const normPage = String(hit.sourceUrl || '')
      .split('?')[0]
      .toLowerCase();
    if (!normImg || seenUrls.has(normImg) || (normPage && seenUrls.has(normPage))) continue;
    seenUrls.add(normImg);
    if (normPage) seenUrls.add(normPage);
    unique.push({
      ...hit,
      metadata: scoreMetadata(hit, synthesis.keepConcepts, synthesis.avoidTerms)
    });
  }

  const budget = Math.min(28, Math.ceil(limit * 1.5));
  const pool = selectAcrossAngles(unique, budget, (hit) => hit.metadata.score);
  const palettes = await runPool(pool, 8, sampleCandidatePalette);
  const enriched = pool.map((candidate, index) => ({
    ...candidate,
    swatches: palettes[index] || []
  }));
  const candidates = rerankAndSelect(enriched, { boardSwatches: synthesis.swatches, limit });

  return {
    mode: synthesis.mode,
    sourcePreset,
    synthesizedBy,
    paletteMood: synthesis.colorTerms,
    boardSwatches: synthesis.swatches.slice(0, 6),
    keepConcepts: synthesis.keepConcepts.slice(0, 8),
    angles,
    candidates,
    totalScanned: pool.length
  };
}
