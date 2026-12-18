import type { Board, Critique, Item, Segment } from '../src/model.ts';

export function makeBoard(id: string, overrides: Partial<Board> = {}): Board {
  return {
    id,
    title: id,
    items: [],
    critiques: [],
    rules: [],
    swatches: [],
    createdAt: 0,
    ...overrides
  };
}

export function makeItem(id: string, overrides: Partial<Item> = {}): Item {
  return { id, title: id, kind: 'image', filename: `${id}.png`, ...overrides };
}

export function makeSegment(
  id: string,
  itemId: string | null,
  overrides: Partial<Segment> = {}
): Segment {
  return {
    id,
    itemId,
    text: 'A note',
    stance: 'note',
    startMs: 0,
    endMs: 1000,
    dimensions: ['mood'],
    anchorType: itemId ? 'focus' : 'board',
    ...overrides
  };
}

export function makeCritique(segments: Segment[]): Critique {
  return { id: 'session', title: 'Session', createdAt: 0, segments };
}

export function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
