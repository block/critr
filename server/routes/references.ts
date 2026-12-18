import path from 'node:path';
import type { DiscoveryOptions } from '../../src/discovery.ts';
import type { Board } from '../../src/model.ts';
import { boardDir, queueBoardWrite, readBoard, updateBoard } from '../board-store.ts';
import { discoverReferences } from '../discover.ts';
import { exportBoardToLocalFolder } from '../exporter.ts';
import { type BoardRequest, readJsonBody, sendJson } from '../http.ts';

const boardExports = new Map<string, Promise<unknown>>();

export async function discover({ id, req, res }: BoardRequest) {
  const board = await readBoard(id);
  const body = await readJsonBody<DiscoveryOptions>(req);
  const result = await discoverReferences(board, {
    customAngles: body.customAngles || null,
    extraPrompt: body.extraPrompt || '',
    sourcePreset: body.sourcePreset || 'auto',
    excludeUrls: Array.isArray(body.excludeUrls) ? body.excludeUrls : [],
    passedNotes: Array.isArray(body.passedNotes) ? body.passedNotes : [],
    limit: Number(body.limit || 12)
  });
  return sendJson(res, 200, result);
}

export async function exportPack({ id, req, res }: BoardRequest) {
  const body = await readJsonBody<{ board?: Board; contactSheetBase64?: string }>(req);
  const exported = await queueBoardWrite(
    id,
    async () => {
      const board = await readBoard(id);
      if (body.board) {
        Object.assign(board, {
          title: body.board.title ?? board.title,
          description: body.board.description ?? board.description,
          items: body.board.items ?? board.items,
          critiques: body.board.critiques ?? board.critiques,
          rules: body.board.rules ?? board.rules,
          swatches: body.board.swatches ?? board.swatches
        });
      }
      const mediaDir = path.join(boardDir(id), 'media');
      const result = await exportBoardToLocalFolder({
        board,
        workspaceMediaDir: mediaDir,
        contactSheetBase64: body.contactSheetBase64 || null
      });
      const updated = await updateBoard(id, (current) => ({
        ...current,
        lastExportPath: result.exportPath
      }));
      return { ...result, board: updated };
    },
    boardExports
  );
  return sendJson(res, 200, exported);
}
