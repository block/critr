import type { Board, BoardEdit } from '../model.ts';
import { colorDistance } from './palette.ts';

function dedupeSwatches(swatches: string[]) {
  const unique: string[] = [];
  for (const hex of swatches) {
    if (hex && unique.every((swatch) => colorDistance(swatch, hex) > 28)) {
      unique.push(hex);
      if (unique.length === 12) break;
    }
  }
  return unique;
}

export function applyBoardEdit(board: Board, edit: BoardEdit): Board | null {
  switch (edit.type) {
    case 'rename':
      return { ...board, title: edit.title };
    case 'delete-item':
      return { ...board, items: board.items.filter((item) => item.id !== edit.itemId) };
    case 'restore-item': {
      if (!edit.item?.id) return null;
      if (board.items.some((item) => item.id === edit.item.id)) return board;
      const before = board.items.findIndex((item) => item.id === edit.beforeId);
      const after = board.items.findIndex((item) => item.id === edit.afterId);
      const index = before >= 0 ? before : after >= 0 ? after + 1 : board.items.length;
      return {
        ...board,
        items: [...board.items.slice(0, index), edit.item, ...board.items.slice(index)]
      };
    }
    case 'edit-note':
    case 'delete-note':
      return {
        ...board,
        critiques: board.critiques.map((critique) => {
          if (critique.id !== edit.critiqueId) return critique;
          const segments =
            edit.type === 'delete-note'
              ? critique.segments.filter((segment) => segment.id !== edit.segmentId)
              : critique.segments.map((segment) => {
                  if (segment.id !== edit.segmentId) return segment;
                  const { text = segment.text, stance = segment.stance } = edit.changes;
                  return { ...segment, text, stance };
                });
          return { ...critique, segments };
        })
      };
    case 'item-palettes': {
      const palettes = new Map(edit.palettes);
      const items = board.items.map((item) =>
        palettes.has(item.id) ? { ...item, palette: palettes.get(item.id) } : item
      );
      const swatches = dedupeSwatches([
        ...(board.swatches || []),
        ...items.flatMap((item) => item.palette || [])
      ]);
      return { ...board, items, swatches };
    }
    case 'add-swatches':
      return { ...board, swatches: dedupeSwatches([...edit.swatches, ...(board.swatches || [])]) };
    default:
      return null;
  }
}
