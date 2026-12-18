import { useCallback, useEffect, useRef, useState } from 'react';
import * as api from '../lib/api.ts';
import { applyBoardEdit } from '../lib/boardEdits.ts';
import { type Board, type BoardEdit, type BoardSummary, errorMessage } from '../model.ts';

function useBoardEdits(
  setBoard: React.Dispatch<React.SetStateAction<Board | null>>,
  showToast: (message: string) => void
) {
  const [failedSaves, setFailedSaves] = useState<Record<string, boolean>>({});
  const pendingEdits = useRef(new Map<string, BoardEdit[]>());
  const saveQueue = useRef(Promise.resolve());
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const updateActiveBoard = useCallback(
    (id: string, update: (board: Board) => Board) => {
      setBoard((current) => (current?.id === id ? update(current) : current));
    },
    [setBoard]
  );

  const flushBoardEdits = useCallback(
    (id: string) => {
      const save = saveQueue.current.then(async () => {
        const edits = pendingEdits.current.get(id);
        if (!edits?.length) return;
        pendingEdits.current.delete(id);
        try {
          await api.saveBoardEdits(id, edits);
          setFailedSaves((current) => ({ ...current, [id]: false }));
        } catch (error) {
          pendingEdits.current.set(id, [...edits, ...(pendingEdits.current.get(id) || [])]);
          setFailedSaves((current) => ({ ...current, [id]: true }));
          throw error;
        }
      });
      saveQueue.current = save.catch((error) =>
        showToast(`Could not save board changes: ${errorMessage(error)}`)
      );
      return save;
    },
    [showToast]
  );

  const persistBoardEdit = useCallback(
    (id: string, edit: BoardEdit) => {
      updateActiveBoard(id, (current) => applyBoardEdit(current, edit) ?? current);
      const pending = pendingEdits.current.get(id) || [];
      const last = pending.at(-1);
      if (edit.type === 'rename' && last?.type === 'rename') {
        last.title = edit.title;
      } else if (
        edit.type === 'edit-note' &&
        last?.type === 'edit-note' &&
        last.critiqueId === edit.critiqueId &&
        last.segmentId === edit.segmentId
      ) {
        last.changes = { ...last.changes, ...edit.changes };
      } else {
        // Keep the object used by the React updater independent from the queue.
        pending.push({ ...edit });
      }
      pendingEdits.current.set(id, pending);
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        for (const boardId of pendingEdits.current.keys()) flushBoardEdits(boardId);
      }, 350);
    },
    [flushBoardEdits, updateActiveBoard]
  );
  return { persistBoardEdit, flushBoardEdits, updateActiveBoard, failedSaves };
}

export type Boards = ReturnType<typeof useBoards>;

export function useBoards(showToast: (message: string) => void, resetFocus: () => void) {
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [board, setBoard] = useState<Board | null>(null);
  const [exportSnapshot, setExportSnapshot] = useState<Board | null>(null);
  const edits = useBoardEdits(setBoard, showToast);
  const { persistBoardEdit, flushBoardEdits } = edits;
  // Load boards on startup; create one if empty
  useEffect(() => {
    (async () => {
      try {
        const { boards: list } = await api.listBoards();
        if (list.length > 0) {
          setBoards(list);
          const { board: first } = await api.getBoard(list[0].id);
          setBoard(first);
        } else {
          const { board: fresh } = await api.createBoard('My First Moodboard');
          setBoards([{ id: fresh.id, title: fresh.title }]);
          setBoard(fresh);
        }
      } catch (err) {
        showToast(`Failed to connect to local studio: ${errorMessage(err)}`);
      }
    })();
  }, [showToast]);
  // Board management
  const handleSelectBoard = async (id: string) => {
    try {
      await flushBoardEdits(id);
      const { board: loaded } = await api.getBoard(id);
      setBoard(loaded);
      setExportSnapshot(null);
      resetFocus();
    } catch (error) {
      showToast(`Could not load board: ${errorMessage(error)}`);
    }
  };

  const handleCreateBoard = async (customName: string) => {
    const name =
      (typeof customName === 'string' && customName.trim()) || `Board ${boards.length + 1}`;
    const { board: fresh } = await api.createBoard(name);
    setBoards((prev) => [{ id: fresh.id, title: fresh.title }, ...prev]);
    setBoard(fresh);
    setExportSnapshot(null);
    showToast(`Created "${fresh.title}"`);
  };
  const handleOpenExport = async (isRecording: boolean) => {
    if (!board) return;
    if (isRecording) return showToast('Stop recording before exporting.');
    try {
      const snapshot = await api.getExportSnapshot(board.id, flushBoardEdits);
      setExportSnapshot(snapshot);
    } catch (error) {
      showToast(`Could not load board for export: ${errorMessage(error)}`);
    }
  };
  const handleRenameBoard = (title: string) => {
    if (!board) return;
    persistBoardEdit(board.id, { type: 'rename', title });
    setBoards((current) =>
      current.map((entry) => (entry.id === board.id ? { ...entry, title } : entry))
    );
  };
  return {
    ...edits,
    board,
    boards,
    handleCreateBoard,
    handleSelectBoard,
    handleRenameBoard,
    handleOpenExport,
    exportSnapshot,
    setExportSnapshot
  };
}
