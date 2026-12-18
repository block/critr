export interface Angle {
  id: string;
  label: string;
  query: string;
  rationale: string;
}
export interface DiscoveryOptions {
  extraPrompt?: string;
  customAngles?: (Partial<Angle> & Pick<Angle, 'query'>)[] | null;
  sourcePreset?: string;
  excludeUrls?: string[];
  passedNotes?: string[];
  limit?: number;
}
export interface SearchHit {
  title: string;
  caption: string;
  author: string;
  kind: 'image' | 'video';
  image: string;
  mediaUrl: string;
  thumbnail: string;
  sourceUrl: string;
  originUrl: string | null;
  sourceDomain: string;
  sourceName: string;
  width: number;
  height: number;
  aiGenerated: boolean;
  provider: 'arena' | 'cosmos' | 'openverse' | 'wikimedia';
}
export interface AngleHit extends SearchHit {
  angleId: string;
  angleLabel: string;
}
export interface Candidate extends AngleHit {
  id: string;
  score: number;
  paletteScore: number;
  matchedConcepts: string[];
  reason: string;
  swatches: string[];
}
export interface DiscoveryResult {
  mode: string;
  sourcePreset: string;
  synthesizedBy: string;
  paletteMood: string[];
  boardSwatches: string[];
  keepConcepts: string[];
  angles: Angle[];
  candidates: Candidate[];
  totalScanned: number;
}
