import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { exportFolderName } from '../src/lib/exportPath.ts';
import type { Board } from '../src/model.ts';
import { renderDirection } from './export/direction.ts';
import { writeReferences } from './export/references.ts';
import { buildTokens } from './export/tokens.ts';

export async function exportBoardToLocalFolder({
  board,
  workspaceMediaDir,
  contactSheetBase64
}: {
  board: Board;
  workspaceMediaDir: string;
  contactSheetBase64?: string | null;
}) {
  const root = path.join(os.homedir(), 'moodboards');
  await fs.mkdir(root, { recursive: true });
  const name = exportFolderName(board);
  const destination = path.join(root, name);
  const backup = path.join(root, `.${name}-previous`);
  const staging = await fs.mkdtemp(path.join(root, `.${name}-staging-`));
  try {
    // A restart between renames leaves the last good export in the backup.
    if (await exists(backup)) {
      if (await exists(destination)) await fs.rm(backup, { recursive: true });
      else await fs.rename(backup, destination);
    }
    const result = await writeDirectionPack(board, workspaceMediaDir, contactSheetBase64, staging);
    const replace = await exists(destination);
    if (replace) await fs.rename(destination, backup);
    try {
      await fs.rename(staging, destination);
    } catch (error) {
      if (replace) await fs.rename(backup, destination);
      throw error;
    }
    if (replace) await fs.rm(backup, { recursive: true }).catch(() => {});
    return { ...result, exportPath: destination };
  } finally {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
  }
}

async function exists(file: string) {
  try {
    await fs.stat(file);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

async function writeDirectionPack(
  board: Board,
  workspaceMediaDir: string,
  contactSheetBase64: string | null | undefined,
  exportRoot: string
) {
  const references = await writeReferences(board, workspaceMediaDir, exportRoot);
  // Write annotated contact-sheet.png if provided by browser canvas
  let hasContactSheet = false;
  if (contactSheetBase64?.startsWith('data:image/png;base64,')) {
    const buf = Buffer.from(contactSheetBase64.replace(/^data:image\/png;base64,/, ''), 'base64');
    await fs.writeFile(path.join(exportRoot, 'contact-sheet.png'), buf);
    hasContactSheet = true;
  }
  const tokens = buildTokens(references);
  await fs.writeFile(path.join(exportRoot, 'tokens.json'), JSON.stringify(tokens, null, 2), 'utf8');
  const mdContent = renderDirection(references, tokens, hasContactSheet);
  await fs.writeFile(path.join(exportRoot, 'DIRECTION.md'), mdContent, 'utf8');

  return {
    files: [
      'DIRECTION.md',
      'tokens.json',
      ...(hasContactSheet ? ['contact-sheet.png'] : []),
      'refs/'
    ],
    markdown: mdContent
  };
}
