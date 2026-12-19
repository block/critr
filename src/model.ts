export interface Box {
  // Older boxes used the visible preview and didn't record its dimensions.
  coordinateSpace?: 'image';
  x: number;
  y: number;
  w: number;
  h: number;
}
export type Stance = 'keep' | 'avoid' | 'note';
export type MediaKind = 'image' | 'video' | 'audio';

export interface Item {
  id: string;
  kind: MediaKind;
  title: string;
  filename: string;
  sourceUrl?: string;
  poster?: string | null;
  waveform?: number[] | null;
  duration?: number;
  width?: number;
  height?: number;
  palette?: string[];
  createdAt?: number;
}

export interface AttentionEvent {
  type: 'focus' | 'region' | 'video_frame' | 'sound_play';
  itemId: string;
  box?: Box | null;
  mediaTime?: number;
}
export type TimelineEvent = AttentionEvent & { t: number };
export interface Transcript {
  startMs: number;
  endMs: number;
  text: string;
}
export interface Segment extends Transcript {
  id: string;
  itemId: string | null;
  stance: Stance;
  dimensions: string[];
  anchorType: AttentionEvent['type'] | 'board';
  mediaTime?: number | null;
  box?: Box | null;
  keyframeFile?: string | null;
}
export interface Critique {
  id: string;
  title: string;
  createdAt: number;
  requestId?: string;
  durationMs?: number;
  segments: Segment[];
}
export interface Rule {
  id: string;
  stance: Stance;
  text: string;
  dimensions: string[];
  itemId: string | null;
}
export interface BoardSummary {
  id: string;
  title: string;
  description?: string;
  lastExportPath?: string | null;
  updatedAt?: number;
  itemCount?: number;
  critiqueCount?: number;
}
export interface MoveRequest {
  itemId: string;
  destinationId: string;
  operationId: string;
}
export interface MovedPin {
  id: string;
  title: string;
  itemId: string;
}
export interface Board extends BoardSummary {
  items: Item[];
  critiques: Critique[];
  swatches: string[];
  rules: Rule[];
  createdAt: number;
  pinMoves?: Record<string, MovedPin>;
  vibe?: { swatches?: string[] };
}
export interface RemovedPin {
  item: Item;
  beforeId?: string;
  afterId?: string;
}
export type NoteChanges = Partial<Pick<Segment, 'stance' | 'text'>>;
export type BoardEdit =
  | { type: 'rename'; title: string }
  | { type: 'delete-item'; itemId: string }
  | ({ type: 'restore-item' } & RemovedPin)
  | { type: 'edit-note'; critiqueId: string; segmentId: string; changes: NoteChanges }
  | { type: 'delete-note'; critiqueId: string; segmentId: string }
  | { type: 'item-palettes'; palettes: [string, string[]][] }
  | { type: 'add-swatches'; swatches: string[] };

export interface Recording {
  analyser: AnalyserNode;
  startedAt: number;
}
export interface RecordingDraft {
  id: string;
  boardId: string;
  blob: Blob;
  durationMs: number;
  timeline: TimelineEvent[];
}
export interface CritiqueInput {
  title?: string;
  text?: string;
  timeline?: TimelineEvent[];
  audioBase64?: string;
  mimeType?: string;
  durationMs?: number;
  requestId?: string;
}
export interface ExportResult {
  board: Board;
  exportPath: string;
  files: string[];
  markdown: string;
}
export interface ImportOptions {
  fallbackUrl?: string;
  sourcePageUrl?: string;
  swatches?: string[];
}
export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
