import type { BoardSummary } from '../model.ts';
export function slugify(title = 'untitled-board') {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'untitled-board'
  );
}

export function exportFolderName(board: BoardSummary) {
  const suffix = `--${board.id}`;
  const previous = board.lastExportPath?.split(/[\\/]/).at(-1);
  if (previous?.endsWith(suffix) && /^[a-z0-9_-]+$/i.test(previous)) return previous;
  return `${slugify(board.title)}${suffix}`;
}
