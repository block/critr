import type React from 'react';
import { useRef, useState } from 'react';
import { mediaUrl } from '../lib/api.ts';
import type { Box } from '../model.ts';
import { ImageIcon } from './icons.tsx';
import { type CardProps, PinActions, type PinEvents, SelectPin } from './PinControls.tsx';

function RegionBox({ box, label, saved = false }: { box: Box; label?: string; saved?: boolean }) {
  return (
    <div
      className={saved ? 'pin-region-box saved' : 'pin-region-box'}
      style={{
        left: `${box.x * 100}%`,
        top: `${box.y * 100}%`,
        width: `${box.w * 100}%`,
        height: `${box.h * 100}%`
      }}
    >
      {label && <span className="pin-region-tag">{label}</span>}
    </div>
  );
}

export default function ImagePinCard({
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
}: CardProps & Pick<PinEvents, 'onRegionBox'> & { showSavedBoxes: boolean; liveBox: Box | null }) {
  const [dragBox, setDragBox] = useState<Box | null>(null);
  const startRef = useRef<Pick<Box, 'x' | 'y'> | null>(null);

  const imageRef = useRef<HTMLImageElement>(null);
  const getNorm = (e: React.MouseEvent) => {
    const rect = (imageRef.current ?? e.currentTarget).getBoundingClientRect();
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
    const bounds = imageRef.current?.getBoundingClientRect();
    if (finalBox && bounds && finalBox.w * bounds.width >= 8 && finalBox.h * bounds.height >= 8) {
      onRegionBox(item, { ...finalBox, coordinateSpace: 'image' });
    }
  };

  const imageBoxes: React.ReactElement[] = [];
  const previewBoxes: React.ReactElement[] = [];
  for (const { id, box } of notes) {
    if (!box) continue;
    const number = String(imageBoxes.length + previewBoxes.length + 1).padStart(2, '0');
    const legacy = !box.coordinateSpace;
    const label = legacy ? `${number} · Older selection` : number;
    const boxes = legacy ? previewBoxes : imageBoxes;
    boxes.push(<RegionBox key={id} box={box} label={label} saved />);
  }

  return (
    <article
      className={`pin-card ${isFocused ? (isRecording ? 'is-recording-target' : 'is-focused') : ''} ${showSavedBoxes ? 'show-boxes' : ''}`}
      style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}
      onMouseEnter={() => onFocus(item)}
    >
      <SelectPin item={item} onFocus={onFocus} />
      <figure
        className="relative m-0 flex max-h-[540px] items-center overflow-hidden rounded-inner bg-[#eaeae8] select-none cursor-crosshair"
        aria-label={`Select a detail on ${item.title}`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={finishDrag}
        onMouseLeave={finishDrag}
      >
        <div className="relative w-full shrink-0">
          <img
            ref={imageRef}
            className="block h-auto w-full rounded-inner"
            src={mediaUrl(boardId, item.filename)}
            alt={item.title}
            draggable={false}
          />

          {imageBoxes}
          {liveBox && <RegionBox box={liveBox} label="DETAIL" />}
          {dragBox && dragBox.w > 0.01 && <RegionBox box={dragBox} />}
        </div>
        {previewBoxes}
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
        {previewBoxes.length > 0 && (
          <p className="m-0 text-detail text-muted">
            Redraw older selections before exporting so the crops match the preview.
          </p>
        )}
        {notes.slice(0, 2).map((n) => (
          <div key={n.id} className={`pin-note-preview ${n.stance}`}>
            “{n.text}”
          </div>
        ))}
      </div>
    </article>
  );
}
