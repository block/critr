import { useState } from 'react';
import * as api from '../lib/api.ts';
import type { RemovedPin } from '../model.ts';
import type { Boards } from './useBoards.ts';
import type { PinFocus } from './usePinFocus.ts';

export function usePins(
  { board, updateActiveBoard, persistBoardEdit, flushBoardEdits }: Boards,
  { clearPinFocus }: PinFocus,
  showToast: (message: string) => void
) {
  const [removedPins, setRemovedPins] = useState<Record<string, RemovedPin | null>>({});
  const [movingPin, setMovingPin] = useState<{ boardId: string; itemId: string } | null>(null);
  const handleDeleteItem = (itemId: string) => {
    if (!board) return;
    const index = board.items.findIndex((item) => item.id === itemId);
    if (index < 0) return;
    const removal = {
      item: board.items[index],
      beforeId: board.items[index + 1]?.id,
      afterId: board.items[index - 1]?.id
    };
    persistBoardEdit(board.id, { type: 'delete-item', itemId });
    clearPinFocus(itemId);
    setRemovedPins((current) => ({ ...current, [board.id]: removal }));
  };

  const handleUndoRemove = () => {
    if (!board) return;
    const id = board.id;
    const removal = removedPins[id];
    if (!removal) return;
    persistBoardEdit(id, { type: 'restore-item', ...removal });
    flushBoardEdits(id)
      .then(() => {
        setRemovedPins((current) =>
          current[id] === removal ? { ...current, [id]: null } : current
        );
      })
      .catch(() => {});
  };

  const handleMovePin = async (destinationId: string, operationId: string) => {
    if (!movingPin) return;
    const { boardId, itemId } = movingPin;
    await flushBoardEdits(boardId);
    await flushBoardEdits(destinationId);
    const { moved } = await api.trackBoardUpdate(
      boardId,
      api.moveItem(boardId, itemId, destinationId, operationId)
    );
    updateActiveBoard(boardId, (current) => ({
      ...current,
      items: current.items.filter((item) => item.id !== itemId),
      critiques: current.critiques.flatMap((critique) => {
        const segments = critique.segments.filter((segment) => segment.itemId !== itemId);
        return segments.length || !critique.segments.length ? [{ ...critique, segments }] : [];
      })
    }));
    clearPinFocus(itemId);
    setMovingPin(null);
    showToast(`Moved pin to ${moved.title}`);
  };
  return {
    movingPin,
    setMovingPin,
    removedPins,
    setRemovedPins,
    handleDeleteItem,
    handleUndoRemove,
    handleMovePin
  };
}
