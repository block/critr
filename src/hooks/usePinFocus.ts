import { useState } from 'react';
import * as api from '../lib/api.ts';
import { extractPaletteFromUrl } from '../lib/palette.ts';
import type { AttentionEvent, Box, Item } from '../model.ts';
import type { Boards } from './useBoards.ts';

export type PinFocus = ReturnType<typeof usePinFocus>;

export function usePinFocus() {
  const [hoveredNoteItemId, setHoveredNoteItemId] = useState<string | null>(null);
  const [focusedItemId, setFocusedItemId] = useState<string | null>(null);
  const [liveBoxes, setLiveBoxes] = useState<Record<string, Box>>({});
  const clearPinFocus = (itemId: string) => {
    setFocusedItemId((current) => (current === itemId ? null : current));
    setHoveredNoteItemId((current) => (current === itemId ? null : current));
    setLiveBoxes((current) =>
      Object.fromEntries(Object.entries(current).filter(([id]) => id !== itemId))
    );
  };
  function resetFocus() {
    setFocusedItemId(null);
    setLiveBoxes({});
  }
  return {
    hoveredNoteItemId,
    setHoveredNoteItemId,
    focusedItemId,
    setFocusedItemId,
    liveBoxes,
    setLiveBoxes,
    clearPinFocus,
    resetFocus
  };
}

export function pinInteractions(
  { board, persistBoardEdit }: Boards,
  { setFocusedItemId, setLiveBoxes }: PinFocus,
  {
    isRecording,
    recordTimelineEvent
  }: { isRecording: boolean; recordTimelineEvent: (event: AttentionEvent) => void },
  showToast: (message: string) => void
) {
  // Attention timeline interactions
  const handleFocusItem = (item: Item) => {
    setFocusedItemId(item.id);
    if (isRecording) {
      recordTimelineEvent({ type: 'focus', itemId: item.id });
    }
  };

  const handleRegionBox = async (item: Item, box: Box) => {
    if (!board) return;
    setFocusedItemId(item.id);
    setLiveBoxes((prev) => ({ ...prev, [item.id]: box }));
    if (isRecording) {
      recordTimelineEvent({ type: 'region', itemId: item.id, box });
    }
    const regionSwatches = await extractPaletteFromUrl(
      api.mediaUrl(board.id, item.filename),
      4,
      box
    );
    if (regionSwatches.length) {
      persistBoardEdit(board.id, { type: 'add-swatches', swatches: regionSwatches });
    }
    showToast(
      isRecording
        ? `Highlighted region on ${item.title}`
        : `Boxed detail on ${item.title} — start Voice Critique to narrate it`
    );
  };

  const handleVideoMoment = (item: Item, mediaTime: number) => {
    setFocusedItemId(item.id);
    if (isRecording) {
      recordTimelineEvent({ type: 'video_frame', itemId: item.id, mediaTime });
      showToast(`Pinned ${item.title} @ ${mediaTime.toFixed(1)}s`);
    }
  };

  const handleSoundTrigger = (item: Item) => {
    setFocusedItemId(item.id);
    if (isRecording) {
      recordTimelineEvent({ type: 'sound_play', itemId: item.id });
    }
  };
  return {
    onFocusItem: handleFocusItem,
    onRegionBox: handleRegionBox,
    onVideoMoment: handleVideoMoment,
    onSoundTrigger: handleSoundTrigger
  };
}
