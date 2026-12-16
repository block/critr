import { colorDistance } from './palette.js';

function dedupeSwatches(swatches) {
  const unique = [];
  for (const hex of swatches) {
    if (hex && unique.every((swatch) => colorDistance(swatch, hex) > 28)) {
      unique.push(hex);
      if (unique.length === 12) break;
    }
  }
  return unique;
}

export function applyBoardEdit(board, edit) {
  switch (edit.type) {
    case 'rename':
      return { ...board, title: edit.title };
    case 'delete-item':
      return { ...board, items: board.items.filter((item) => item.id !== edit.itemId) };
    case 'edit-note':
    case 'delete-note':
      return {
        ...board,
        critiques: board.critiques.map((critique) => {
          if (critique.id !== edit.critiqueId) return critique;
          const segments = edit.type === 'delete-note'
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
        ...(board.swatches || []), ...items.flatMap((item) => item.palette || [])
      ]);
      return { ...board, items, swatches };
    }
    case 'add-swatches':
      return { ...board, swatches: dedupeSwatches([...edit.swatches, ...(board.swatches || [])]) };
    default:
      return null;
  }
}
