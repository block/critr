import type { Angle, SearchHit } from '../../src/discovery.ts';
import { fetchCosmosElements } from './cosmos.ts';
import { fetchArenaV3Images, fetchOpenverseImages, fetchWikimediaImages } from './providers.ts';

type Provider = (query: string, count: number) => Promise<SearchHit[]>;

export type Search = (provider: Provider, query: string, count: number) => Promise<SearchHit[]>;

export async function fetchForAngle(
  angle: Angle,
  { mode, sourcePreset, search }: { mode: string; sourcePreset: string; search: Search }
) {
  const baseQuery = angle.query.trim().replace(/\s+/g, ' ');
  const scopeQuery = (query: string) => {
    if (sourcePreset === 'ui' && !/\b(ui|interface|app|product)\b/i.test(query))
      return `${query} ui`;
    if (sourcePreset === 'editorial' && !/\b(editorial|collage|print|poster|art)\b/i.test(query)) {
      return `${query} editorial`;
    }
    return query;
  };
  let providers: [Provider, number][];
  if (sourcePreset === 'openverse') {
    providers = [
      [fetchOpenverseImages, 12],
      [fetchWikimediaImages, 6]
    ];
  } else if (sourcePreset === 'cosmos') {
    providers = [[fetchCosmosElements, 16]];
  } else {
    providers = [[fetchCosmosElements, 14]];
    if (process.env.ARENA_ACCESS_TOKEN) providers.push([fetchArenaV3Images, 8]);
    if (mode === 'editorial' || sourcePreset === 'editorial')
      providers.push([fetchOpenverseImages, 5]);
  }

  const query = scopeQuery(baseQuery);
  const batches = await Promise.all(
    providers.map(([provider, count]) => search(provider, query, count))
  );
  const hits = batches.flat();

  if (hits.length < 4) {
    const shorter = scopeQuery(baseQuery.split(' ').slice(0, 3).join(' '));
    const fallback: [Provider, number][] =
      sourcePreset === 'openverse' || sourcePreset === 'cosmos'
        ? providers
        : [
            [fetchCosmosElements, 10],
            [fetchOpenverseImages, 6]
          ];
    const fresh = fallback.filter(
      ([provider]) => shorter !== query || !providers.some(([primary]) => primary === provider)
    );
    const extra = await Promise.all(
      fresh.map(([provider, count]) => search(provider, shorter, count))
    );
    hits.push(...extra.flat());
  }

  return hits.map((hit) => ({ ...hit, angleId: angle.id, angleLabel: angle.label }));
}
