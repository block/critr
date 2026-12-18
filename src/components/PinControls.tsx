import type { Box, Item, Segment } from '../model.ts';
import { ArrowRight, Trash } from './icons.tsx';

export interface PinEvents {
  onFocusItem: (item: Item) => void;
  onRegionBox: (item: Item, box: Box) => void;
  onVideoMoment: (item: Item, time: number) => void;
  onSoundTrigger: (item: Item) => void;
  onDeleteItem: (id: string) => void;
  onMoveItem: ((id: string) => void) | null;
}

interface PinControls {
  onDelete: PinEvents['onDeleteItem'];
  onMove: PinEvents['onMoveItem'];
}

export interface CardProps extends PinControls {
  item: Item;
  index: number;
  boardId: string;
  isFocused: boolean;
  isRecording: boolean;
  notes: Segment[];
  onFocus: PinEvents['onFocusItem'];
}

// Put a native selection button behind the media and controls so the card's
// remaining surface is clickable without nesting interactive elements.

export function SelectPin({ item, onFocus }: Pick<CardProps, 'item' | 'onFocus'>) {
  return (
    <button
      type="button"
      aria-label={`Select ${item.title}`}
      className="absolute inset-0 w-full rounded-outer border-none bg-transparent p-0"
      onClick={() => onFocus(item)}
    />
  );
}

export function PinActions({ itemId, onDelete, onMove }: PinControls & { itemId: string }) {
  return (
    <div className="relative z-1 flex flex-wrap gap-1.5">
      {onMove && (
        <button
          type="button"
          className="pin-delete-btn"
          title="Move to board"
          aria-label="Move to board"
          onClick={(event) => {
            event.stopPropagation();
            onMove(itemId);
          }}
        >
          <ArrowRight size={16} />
        </button>
      )}
      <button
        type="button"
        className="pin-delete-btn"
        title="Remove from board"
        aria-label="Remove from board"
        onClick={(event) => {
          event.stopPropagation();
          onDelete(itemId);
        }}
      >
        <Trash size={15} />
      </button>
    </div>
  );
}
