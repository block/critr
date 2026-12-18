import type React from 'react';
import { useMemo, useRef, useState } from 'react';
import { mediaUrl } from '../lib/api.ts';
import { soundEngine } from '../lib/soundEngine.ts';
import type { Board, Box, Item, Segment } from '../model.ts';
import {
  ArrowRight,
  Bookmark,
  FilmStrip,
  ImageIcon,
  Pause,
  Play,
  PlayFilled,
  Sparkle,
  SpeakerHigh,
  Trash,
  UploadSimple,
  X
} from './icons.tsx';

interface PinControls {
  onDelete: PinUpWallProps['onDeleteItem'];
  onMove: PinUpWallProps['onMoveItem'];
}
interface CardProps extends PinControls {
  item: Item;
  index: number;
  boardId: string;
  isFocused: boolean;
  isRecording: boolean;
  notes: Segment[];
  onFocus: PinUpWallProps['onFocusItem'];
}

// Put a native selection button behind the media and controls so the card's
// remaining surface is clickable without nesting interactive elements.
function SelectPin({ item, onFocus }: Pick<CardProps, 'item' | 'onFocus'>) {
  return (
    <button
      type="button"
      aria-label={`Select ${item.title}`}
      className="absolute inset-0 w-full rounded-outer border-none bg-transparent p-0"
      onClick={() => onFocus(item)}
    />
  );
}

function PinActions({ itemId, onDelete, onMove }: PinControls & { itemId: string }) {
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

function AudioPinCard({
  item,
  index,
  boardId,
  isFocused,
  isRecording,
  notes,
  onFocus,
  onSoundTrigger,
  onDelete,
  onMove
}: CardProps & Pick<PinUpWallProps, 'onSoundTrigger'>) {
  const [playing, setPlaying] = useState(false);

  const handlePlay = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setPlaying(true);
    onSoundTrigger(item);
    await soundEngine.playOneShot(mediaUrl(boardId, item.filename), 0.85);
    setTimeout(
      () => setPlaying(false),
      Math.min(2400, Math.max(350, (item.duration || 0.6) * 1000))
    );
  };

  const bars = item.waveform?.length ? item.waveform : Array<number>(36).fill(0.35);

  return (
    <article
      className={`pin-card ${isFocused ? (isRecording ? 'is-recording-target' : 'is-focused') : ''}`}
      style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}
      onMouseEnter={() => onFocus(item)}
    >
      <SelectPin item={item} onFocus={onFocus} />
      <div className={`audio-pad relative ${playing ? 'playing' : ''}`}>
        <div className="flex items-center justify-between">
          <span
            className={`pin-kind-pill always-visible ${
              isFocused && isRecording ? 'pin-live-badge' : ''
            }`}
          >
            <SpeakerHigh size={14} />
            <span>
              {isFocused && isRecording
                ? 'Talking about this'
                : `Sound · ${(item.duration || 0).toFixed(1)}s`}
            </span>
          </span>
          <PinActions itemId={item.id} onDelete={onDelete} onMove={onMove} />
        </div>

        <button
          type="button"
          className="absolute inset-0 w-full cursor-pointer rounded-inner border-none bg-transparent p-0"
          onClick={handlePlay}
          aria-label="Play sound"
          aria-description={item.title}
        />
        <div className="flex h-[52px] items-center gap-[3px]">
          {bars.map((amp, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: Each bar represents a fixed time bin, including identical amplitudes.
              key={i}
              className="waveform-bar"
              style={{ height: `${Math.max(14, Math.round(amp * 100))}%` }}
            />
          ))}
        </div>

        <div className="flex items-center justify-between gap-2.5">
          <span className="pin-title-pill">{item.title}</span>
          <span className="audio-play-circle pointer-events-none" aria-hidden="true">
            <PlayFilled size={18} className="ml-0.5" />
          </span>
        </div>
      </div>

      {notes.length > 0 && (
        <div className="flex flex-col gap-2 px-1.5 pt-3 pb-1">
          {notes.slice(0, 2).map((n) => (
            <div key={n.id} className={`pin-note-preview ${n.stance}`}>
              “{n.text}”
            </div>
          ))}
        </div>
      )}
    </article>
  );
}

function VideoPinCard({
  item,
  index,
  boardId,
  isFocused,
  isRecording,
  notes,
  onFocus,
  onVideoMoment,
  onDelete,
  onMove
}: CardProps & Pick<PinUpWallProps, 'onVideoMoment'>) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(item.duration || 0);

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
      setPlaying(true);
    } else {
      v.pause();
      setPlaying(false);
      onVideoMoment(item, v.currentTime);
    }
  };

  const handleScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation();
    const t = Number(e.target.value);
    setCurrentTime(t);
    if (videoRef.current) {
      videoRef.current.currentTime = t;
    }
  };

  const handlePinMoment = (e: React.MouseEvent) => {
    e.stopPropagation();
    const t = videoRef.current ? videoRef.current.currentTime : currentTime;
    onVideoMoment(item, t);
  };

  return (
    <article
      className={`pin-card ${isFocused ? (isRecording ? 'is-recording-target' : 'is-focused') : ''}`}
      style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}
      onMouseEnter={() => {
        onFocus(item);
        if (videoRef.current?.paused && !isRecording) {
          videoRef.current
            .play()
            .then(() => setPlaying(true))
            .catch(() => {});
        }
      }}
      onMouseLeave={() => {
        if (videoRef.current && !isRecording) {
          videoRef.current.pause();
          setPlaying(false);
        }
      }}
    >
      <SelectPin item={item} onFocus={onFocus} />
      <div className="relative overflow-hidden rounded-inner bg-[#eaeae8] select-none">
        <video
          ref={videoRef}
          className="block h-auto max-h-[540px] w-full rounded-inner object-cover"
          src={mediaUrl(boardId, item.filename)}
          poster={item.poster ? mediaUrl(boardId, item.poster) : undefined}
          muted
          loop
          playsInline
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || item.duration || 0)}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onClick={togglePlay}
        />

        <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex items-center justify-between">
          <span className={`pin-kind-pill ${isFocused && isRecording ? 'pin-live-badge' : ''}`}>
            <FilmStrip size={14} />
            <span>
              {isFocused && isRecording
                ? `Talking · ${currentTime.toFixed(1)}s`
                : `Motion · ${(duration || 0).toFixed(1)}s`}
            </span>
          </span>
          <PinActions itemId={item.id} onDelete={onDelete} onMove={onMove} />
        </div>
      </div>

      <div className="relative flex items-center gap-2 px-1 pt-2 pb-0.5">
        <button
          type="button"
          className="circle-btn circle-btn-dark circle-btn-sm"
          onClick={togglePlay}
          title="Play / Pause"
          aria-label="Play or pause video"
        >
          {playing ? <Pause size={15} /> : <Play size={15} className="ml-px" />}
        </button>
        <input
          className="h-1 flex-1 cursor-pointer accent-ink"
          type="range"
          aria-label="Video position"
          min={0}
          max={Math.max(0.1, duration)}
          step={0.05}
          value={currentTime}
          onChange={handleScrub}
          onMouseUp={handlePinMoment}
        />
        <button
          type="button"
          className="btn btn-sm px-[9px] py-1 text-[11px]"
          onClick={handlePinMoment}
          title="Pin this video moment"
        >
          <Bookmark size={14} />
          <span className="font-mono">{currentTime.toFixed(1)}s</span>
        </button>
      </div>

      <div className="flex flex-col gap-2 px-1.5 pt-3 pb-1">
        <div className="flex items-center justify-between gap-2.5">
          <span className="pin-title-pill">{item.title}</span>
          {item.palette && item.palette.length > 0 && (
            <span className="relative inline-flex items-center gap-1">
              {item.palette.slice(0, 4).map((hex) => (
                <span
                  key={hex}
                  className="size-3 rounded-[50%] border border-solid border-[rgba(44,44,44,0.14)]"
                  style={{ background: hex }}
                  title={hex}
                />
              ))}
            </span>
          )}
        </div>
        {notes.slice(0, 2).map((n) => (
          <div key={n.id} className={`pin-note-preview ${n.stance}`}>
            {typeof n.mediaTime === 'number' && (
              <span className="mr-1.5 font-mono text-[10px] text-muted">
                @{n.mediaTime.toFixed(1)}s
              </span>
            )}
            “{n.text}”
          </div>
        ))}
      </div>
    </article>
  );
}

function ImagePinCard({
  item,
  index,
  boardId,
  isFocused,
  isRecording,
  showSavedBoxes,
  notes,
  liveBox,
  onFocus,
  onRegionBox,
  onDelete,
  onMove
}: CardProps &
  Pick<PinUpWallProps, 'onRegionBox'> & { showSavedBoxes: boolean; liveBox: Box | null }) {
  const [dragBox, setDragBox] = useState<Box | null>(null);
  const startRef = useRef<Pick<Box, 'x' | 'y'> | null>(null);

  const getNorm = (e: React.MouseEvent) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
    };
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || (e.target instanceof Element && e.target.closest('button'))) return;
    onFocus(item);
    const pt = getNorm(e);
    startRef.current = pt;
    setDragBox({ x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!startRef.current) return;
    const pt = getNorm(e);
    const s = startRef.current;
    setDragBox({
      x: Math.min(s.x, pt.x),
      y: Math.min(s.y, pt.y),
      w: Math.abs(pt.x - s.x),
      h: Math.abs(pt.y - s.y)
    });
  };

  const finishDrag = () => {
    if (!startRef.current) return;
    const finalBox = dragBox;
    startRef.current = null;
    setDragBox(null);
    if (finalBox && finalBox.w > 0.04 && finalBox.h > 0.04) {
      onRegionBox(item, finalBox);
    }
  };

  const savedBoxes = notes.filter((n): n is Segment & { box: Box } => Boolean(n.box));

  return (
    <article
      className={`pin-card ${isFocused ? (isRecording ? 'is-recording-target' : 'is-focused') : ''} ${showSavedBoxes ? 'show-boxes' : ''}`}
      style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}
      onMouseEnter={() => onFocus(item)}
    >
      <SelectPin item={item} onFocus={onFocus} />
      <figure
        className="relative m-0 overflow-hidden rounded-inner bg-[#eaeae8] select-none cursor-crosshair"
        aria-label={`Select a detail on ${item.title}`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={finishDrag}
        onMouseLeave={finishDrag}
      >
        <img
          className="block h-auto max-h-[540px] w-full rounded-inner object-cover"
          src={mediaUrl(boardId, item.filename)}
          alt={item.title}
          draggable={false}
        />

        {savedBoxes.map((n, idx) => (
          <div
            key={n.id}
            className="pin-region-box saved"
            style={{
              left: `${n.box.x * 100}%`,
              top: `${n.box.y * 100}%`,
              width: `${n.box.w * 100}%`,
              height: `${n.box.h * 100}%`
            }}
          >
            <span className="pin-region-tag">0{idx + 1}</span>
          </div>
        ))}

        {liveBox && (
          <div
            className="pin-region-box"
            style={{
              left: `${liveBox.x * 100}%`,
              top: `${liveBox.y * 100}%`,
              width: `${liveBox.w * 100}%`,
              height: `${liveBox.h * 100}%`
            }}
          >
            <span className="pin-region-tag">DETAIL</span>
          </div>
        )}

        {dragBox && dragBox.w > 0.01 && (
          <div
            className="pin-region-box"
            style={{
              left: `${dragBox.x * 100}%`,
              top: `${dragBox.y * 100}%`,
              width: `${dragBox.w * 100}%`,
              height: `${dragBox.h * 100}%`
            }}
          />
        )}

        <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex items-center justify-between">
          <span className={`pin-kind-pill ${isFocused && isRecording ? 'pin-live-badge' : ''}`}>
            <ImageIcon size={14} />
            <span>{isFocused && isRecording ? 'Talking · drag to box' : 'Drag to box detail'}</span>
          </span>
          <PinActions itemId={item.id} onDelete={onDelete} onMove={onMove} />
        </div>
      </figure>

      <div className="flex flex-col gap-2 px-1.5 pt-3 pb-1">
        <div className="flex items-center justify-between gap-2.5">
          <span className="pin-title-pill">{item.title}</span>
          {item.palette && item.palette.length > 0 && (
            <span className="relative inline-flex items-center gap-1">
              {item.palette.slice(0, 4).map((hex) => (
                <span
                  key={hex}
                  className="size-3 rounded-[50%] border border-solid border-[rgba(44,44,44,0.14)]"
                  style={{ background: hex }}
                  title={hex}
                />
              ))}
            </span>
          )}
        </div>
        {notes.slice(0, 2).map((n) => (
          <div key={n.id} className={`pin-note-preview ${n.stance}`}>
            “{n.text}”
          </div>
        ))}
      </div>
    </article>
  );
}

interface PinUpWallProps {
  board: Board;
  focusedItemId: string | null;
  liveBoxes: Record<string, Box>;
  isRecording: boolean;
  drawerOpen: boolean;
  onRenameBoard: (title: string) => void;
  onUploadFiles: (files: File[]) => void;
  onLoadDemo: () => void;
  onFocusItem: (item: Item) => void;
  onRegionBox: (item: Item, box: Box) => void;
  onVideoMoment: (item: Item, time: number) => void;
  onSoundTrigger: (item: Item) => void;
  onDeleteItem: (id: string) => void;
  onMoveItem: ((id: string) => void) | null;
  canUndo: boolean;
  onUndo: () => void;
  onDismissUndo: () => void;
  saveFailed: boolean;
  onRetrySave: () => void;
  loadingDemo: boolean;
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
  const emptyFileInputRef = useRef<HTMLInputElement>(null);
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
            Drop files onto the canvas, paste screenshots with ⌘V, or load a sample board. Then
            record a voice critique to bind notes directly to your references.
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
      ) : (
        <div className="columns-3 gap-x-[22px] min-[1480px]:columns-4 narrow:columns-2 compact:columns-1">
          {board.items.map((item, idx) => {
            const notes = notesByItem.get(item.id) || [];
            const focused = focusedItemId === item.id;
            if (item.kind === 'audio') {
              return (
                <AudioPinCard
                  key={item.id}
                  item={item}
                  index={idx}
                  boardId={board.id}
                  isFocused={focused}
                  isRecording={isRecording}
                  notes={notes}
                  onFocus={onFocusItem}
                  onSoundTrigger={onSoundTrigger}
                  onDelete={onDeleteItem}
                  onMove={onMoveItem}
                />
              );
            }
            if (item.kind === 'video') {
              return (
                <VideoPinCard
                  key={item.id}
                  item={item}
                  index={idx}
                  boardId={board.id}
                  isFocused={focused}
                  isRecording={isRecording}
                  notes={notes}
                  onFocus={onFocusItem}
                  onVideoMoment={onVideoMoment}
                  onDelete={onDeleteItem}
                  onMove={onMoveItem}
                />
              );
            }
            return (
              <ImagePinCard
                key={item.id}
                item={item}
                index={idx}
                boardId={board.id}
                isFocused={focused}
                isRecording={isRecording}
                showSavedBoxes={drawerOpen}
                notes={notes}
                liveBox={liveBoxes[item.id] || null}
                onFocus={onFocusItem}
                onRegionBox={onRegionBox}
                onDelete={onDeleteItem}
                onMove={onMoveItem}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
