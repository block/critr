import { useCallback, useEffect, useState } from 'react';
import * as api from '../lib/api.ts';
import { extractPaletteFromUrl } from '../lib/palette.ts';
import { errorMessage, type Item } from '../model.ts';
import type { Boards } from './useBoards.ts';

function usePalettes({ board, persistBoardEdit }: Boards) {
  // Auto-extract color palettes for visual items that don't have swatches yet
  useEffect(() => {
    if (!board?.items?.length) return;
    const missing = board.items.filter(
      (it) => it.kind !== 'audio' && (!it.palette || it.palette.length === 0)
    );
    if (!missing.length) return;

    let cancelled = false;
    (async () => {
      const updates = new Map<string, string[]>();
      for (const it of missing) {
        const imgFile = it.kind === 'video' ? it.poster : it.filename;
        if (!imgFile) continue;
        const swatches = await extractPaletteFromUrl(api.mediaUrl(board.id, imgFile), 5);
        if (swatches.length) updates.set(it.id, swatches);
      }
      if (cancelled || !updates.size) return;

      persistBoardEdit(board.id, { type: 'item-palettes', palettes: [...updates] });
    })();

    return () => {
      cancelled = true;
    };
  }, [board?.id, board?.items, persistBoardEdit]);
}

function useUploads({ board, updateActiveBoard }: Boards, showToast: (message: string) => void) {
  const addItems = useCallback(
    (id: string, added: Item[]) => {
      updateActiveBoard(id, (current) => {
        const ids = new Set(current.items.map((item) => item.id));
        return {
          ...current,
          items: [...current.items, ...added.filter((item) => !ids.has(item.id))]
        };
      });
    },
    [updateActiveBoard]
  );
  // File upload handler (used by drag/drop, + tray, and Cmd+V paste)
  const uploadFiles = useCallback(
    async (boardId: string, files: File[]) => {
      let added = 0;
      const failures = [];
      for (const file of files) {
        try {
          const res = await api.uploadAssetFile(boardId, file);
          addItems(boardId, [res.item]);
          added += 1;
        } catch (err) {
          failures.push(`${file.name}: ${errorMessage(err)}`);
        }
      }
      if (failures.length) {
        const more = failures.length > 1 ? ` (+${failures.length - 1} more)` : '';
        showToast(`Added ${added} of ${files.length} files. Could not add ${failures[0]}${more}`);
      } else {
        showToast(`Added ${added} ${added === 1 ? 'item' : 'items'} to Pin-Up Wall`);
      }
    },
    [addItems, showToast]
  );

  const handleUploadFiles = useCallback(
    (files: File[]) =>
      board && files.length && api.trackBoardUpdate(board.id, uploadFiles(board.id, files)),
    [board, uploadFiles]
  );

  // Global Cmd+V paste support
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (!board) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const files = Array.from(e.clipboardData?.files || []);
      if (files.length) {
        e.preventDefault();
        handleUploadFiles(files);
        return;
      }
      const text = e.clipboardData?.getData('text')?.trim();
      if (text && /^https?:\/\/.+\.(png|jpe?g|webp|gif|mp4|webm|mp3|wav)(\?.*)?$/i.test(text)) {
        e.preventDefault();
        api
          .trackBoardUpdate(board.id, api.importAssetUrl(board.id, text))
          .then((res) => {
            addItems(board.id, [res.item]);
            showToast('Clipped asset from clipboard URL');
          })
          .catch((err) => showToast(errorMessage(err)));
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [board, handleUploadFiles, showToast, addItems]);
  return { addItems, handleUploadFiles };
}

export function useMedia(boards: Boards, showToast: (message: string) => void) {
  const { board } = boards;
  usePalettes(boards);
  const { addItems, handleUploadFiles } = useUploads(boards, showToast);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const handleLoadDemo = async () => {
    if (!board) return;
    setLoadingDemo(true);
    try {
      const res = await api.trackBoardUpdate(board.id, api.loadDemoAssets(board.id));
      addItems(board.id, res.added);
      showToast('Loaded sample visuals, motion loop & tactile sounds');
    } catch (err) {
      showToast(`Demo load failed: ${errorMessage(err)}`);
    } finally {
      setLoadingDemo(false);
    }
  };

  const handleImportUrl = async (url: string) => {
    if (!board) return false;
    try {
      const res = await api.trackBoardUpdate(board.id, api.importAssetUrl(board.id, url));
      addItems(board.id, [res.item]);
      showToast('Clipped media onto board');
      return true;
    } catch (err) {
      showToast(`Could not clip URL: ${errorMessage(err)}`);
      return false;
    }
  };
  return { loadingDemo, handleImportUrl, handleLoadDemo, handleUploadFiles, addItems };
}
