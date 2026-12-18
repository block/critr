import { useMemo, useRef } from 'react';
import type { Board, Box, Segment } from '../model.ts';
import AudioPinCard from './AudioPinCard.tsx';
import ImagePinCard from './ImagePinCard.tsx';
import { Sparkle, UploadSimple, X } from './icons.tsx';
import type { PinEvents } from './PinControls.tsx';
import VideoPinCard from './VideoPinCard.tsx';

interface PinUpWallProps extends PinEvents {
  board: Board;
  focusedItemId: string | null;
  liveBoxes: Record<string, Box>;
  isRecording: boolean;
  drawerOpen: boolean;
  onRenameBoard: (title: string) => void;
  onUploadFiles: (files: File[]) => void;
  onLoadDemo: () => void;
  canUndo: boolean;
  onUndo: () => void;
  onDismissUndo: () => void;
  saveFailed: boolean;
  onRetrySave: () => void;
  loadingDemo: boolean;
}

function EmptyWall({
  onUploadFiles,
  onLoadDemo,
  loadingDemo
}: Pick<PinUpWallProps, 'onUploadFiles' | 'onLoadDemo' | 'loadingDemo'>) {
  const emptyFileInputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="empty-wall">
      <input
        ref={emptyFileInputRef}
        type="file"
        multiple
        accept="image/*,video/*,audio/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) onUploadFiles(Array.from(e.target.files));
          e.target.value = '';
        }}
      />
      <h2>Pin visuals, motion clips, and sounds</h2>
      <p>
        Drop files onto the canvas, paste screenshots with ⌘V, or load a sample board. Then record a
        voice critique to bind notes directly to your references.
      </p>
      <div className="flex flex-wrap justify-center gap-2.5">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => emptyFileInputRef.current?.click()}
        >
          <UploadSimple size={18} />
          <span>Upload Files</span>
        </button>
        <button type="button" className="btn" onClick={onLoadDemo} disabled={loadingDemo}>
          <Sparkle size={18} />
          <span>{loadingDemo ? 'Generating…' : 'Load Sample Board'}</span>
        </button>
      </div>
    </div>
  );
}

export default function PinUpWall({
  board,
  focusedItemId,
  liveBoxes,
  isRecording,
  drawerOpen,
  onRenameBoard,
  onUploadFiles,
  onLoadDemo,
  onFocusItem,
  onRegionBox,
  onVideoMoment,
  onSoundTrigger,
  onDeleteItem,
  onMoveItem,
  canUndo,
  onUndo,
  onDismissUndo,
  saveFailed,
  onRetrySave,
  loadingDemo
}: PinUpWallProps) {
  const notesByItem = useMemo(() => {
    const notes = new Map<string, Segment[]>();
    for (const critique of board?.critiques || []) {
      for (const segment of critique.segments || []) {
        if (!segment.itemId) continue;
        const itemNotes = notes.get(segment.itemId);
        if (itemNotes) itemNotes.push(segment);
        else notes.set(segment.itemId, [segment]);
      }
    }
    return notes;
  }, [board?.critiques]);
  const count = board?.items?.length || 0;

  return (
    <div className="min-w-0 flex-1 px-7 pt-4 pb-[136px]">
      <div className="mb-5 flex items-baseline justify-between gap-4 px-0.5 compact:flex-wrap compact:gap-1.5">
        <div className="flex min-w-0 items-baseline gap-3">
          <div className="wall-title-sizer" data-value={board?.title || 'Untitled board'}>
            <input
              className="wall-board-title"
              size={1}
              value={board?.title || ''}
              onChange={(e) => onRenameBoard(e.target.value)}
              placeholder="Untitled board"
              aria-label="Board title"
            />
          </div>
          {count > 0 && (
            <span className="flex items-center gap-2.5 text-control text-muted">
              {count} {count === 1 ? 'reference' : 'references'}
            </span>
          )}
        </div>
        {count > 0 && (
          <div className="flex items-center gap-2.5 text-control text-muted">
            <span>
              Drop files or press{' '}
              <span className="rounded-md bg-[rgba(44,44,44,0.055)] px-1.5 py-0.5 font-mono text-detail text-body">
                ⌘V
              </span>{' '}
              to pin
            </span>
          </div>
        )}
      </div>

      {(canUndo || saveFailed) && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {canUndo && (
            <>
              <button type="button" className="btn btn-sm" onClick={onUndo}>
                Undo remove pin
              </button>
              <button
                type="button"
                className="circle-btn circle-btn-sm"
                aria-label="Dismiss undo"
                onClick={onDismissUndo}
              >
                <X size={12} />
              </button>
            </>
          )}
          {saveFailed && (
            <button type="button" className="btn btn-sm" onClick={onRetrySave}>
              Retry save
            </button>
          )}
        </div>
      )}

      {!count ? (
        <EmptyWall
          onUploadFiles={onUploadFiles}
          onLoadDemo={onLoadDemo}
          loadingDemo={loadingDemo}
        />
      ) : (
        <div className="columns-3 gap-x-[22px] min-[1480px]:columns-4 narrow:columns-2 compact:columns-1">
          {board.items.map((item, idx) => {
            const notes = notesByItem.get(item.id) || [];
            const focused = focusedItemId === item.id;
            const common = {
              item,
              index: idx,
              boardId: board.id,
              isFocused: focused,
              isRecording,
              notes,
              onFocus: onFocusItem,
              onDelete: onDeleteItem,
              onMove: onMoveItem
            };
            if (item.kind === 'audio')
              return <AudioPinCard key={item.id} {...common} onSoundTrigger={onSoundTrigger} />;
            if (item.kind === 'video')
              return <VideoPinCard key={item.id} {...common} onVideoMoment={onVideoMoment} />;
            return (
              <ImagePinCard
                key={item.id}
                {...common}
                showSavedBoxes={drawerOpen}
                liveBox={liveBoxes[item.id] || null}
                onRegionBox={onRegionBox}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
