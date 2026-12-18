import type { AngleHit, Candidate, SearchHit } from '../../src/discovery.ts';
import { hexToRgb, perceptualDistance, summarizePalette } from './colors.ts';

export type RankedHit = AngleHit & { metadata: ReturnType<typeof scoreMetadata> };

function computePaletteHarmony(candidateHexes: string[], boardHexes: string[]) {
  if (!candidateHexes?.length || !boardHexes?.length) return 18;
  const candRgbs = candidateHexes.map(hexToRgb).filter(Boolean);
  const boardRgbs = boardHexes.map(hexToRgb).filter(Boolean);
  if (!candRgbs.length || !boardRgbs.length) return 18;

  let totalMin = 0;
  for (const c of candRgbs) {
    let best = Infinity;
    for (const b of boardRgbs) {
      const d = perceptualDistance(c, b);
      if (d < best) best = d;
    }
    totalMin += best;
  }
  const avgDist = totalMin / candRgbs.length;
  return Math.max(0, Math.min(45, Math.round(48 - avgDist * 0.17)));
}

function scoreSource(cand: SearchHit) {
  let score = 0;
  // 2. Source curation & media fidelity (0..22)
  if (cand.provider === 'cosmos' || cand.provider === 'arena') score += 16;
  else if (cand.provider === 'openverse') score += 10;
  else score += 9;

  if (cand.width >= 700 && cand.height >= 500) score += 6;
  else if (cand.width >= 400) score += 3;

  if (cand.aiGenerated) score -= 12;
  return score;
}

export function scoreMetadata(cand: SearchHit, keepConcepts: string[], avoidTerms: string[]) {
  let score = scoreSource(cand);
  const textCorpus = `${cand.title || ''} ${cand.caption || ''}`.toLowerCase();
  // 3. Caption & concept alignment against praised notes (0..28)
  const matchedConcepts = [];
  for (const concept of keepConcepts) {
    if (concept.length >= 4 && textCorpus.includes(concept.toLowerCase())) {
      matchedConcepts.push(concept);
      score += 7;
      if (matchedConcepts.length >= 4) break;
    }
  }

  // 4. Avoid & passed penalty
  for (const avoid of avoidTerms) {
    if (avoid.length >= 4 && textCorpus.includes(avoid.toLowerCase())) {
      score -= 22;
    }
  }

  return { score, matchedConcepts };
}

export function rerankAndSelect(
  candidates: (RankedHit & { swatches: string[] })[],
  { boardSwatches, limit }: { boardSwatches: string[]; limit: number }
): Candidate[] {
  const scored = candidates.map(({ metadata, ...cand }) => {
    const paletteScore = computePaletteHarmony(cand.swatches, boardSwatches);
    const { score, matchedConcepts } = metadata;

    // Crisp human-readable reason line
    const topColors = summarizePalette(cand.swatches).slice(0, 2).join(' + ');
    let reason: string;
    if (matchedConcepts.length && paletteScore >= 30) {
      reason = `${matchedConcepts[0]} + palette match`;
    } else if (matchedConcepts.length) {
      reason = matchedConcepts.slice(0, 2).join(' · ');
    } else if (paletteScore >= 32 && topColors) {
      reason = `Palette harmony · ${topColors}`;
    } else {
      reason = cand.angleLabel || 'Direction match';
    }

    return {
      ...cand,
      id: `disc_${Math.random().toString(36).slice(2, 10)}`,
      score: score + paletteScore,
      paletteScore,
      matchedConcepts,
      reason
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return selectAcrossAngles(scored, limit);
}

export function selectAcrossAngles<T extends AngleHit>(
  items: T[],
  limit: number,
  score?: (item: T) => number
) {
  const byAngle = new Map<string, T[]>();
  for (const item of items) {
    const key = item.angleId || 'default';
    const group = byAngle.get(key) ?? [];
    group.push(item);
    byAngle.set(key, group);
  }
  if (score) {
    for (const list of byAngle.values()) list.sort((a, b) => score(b) - score(a));
  }

  const selected: T[] = [];
  for (let round = 0; selected.length < limit; round += 1) {
    const previousLength = selected.length;
    for (const list of byAngle.values()) {
      if (list[round]) selected.push(list[round]);
      if (selected.length >= limit) break;
    }
    if (selected.length === previousLength) break;
  }
  return selected;
}
