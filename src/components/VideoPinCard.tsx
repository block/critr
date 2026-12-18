import type React from 'react';
import { useRef, useState } from 'react';
import { mediaUrl } from '../lib/api.ts';

import { Bookmark, FilmStrip, Pause, Play } from './icons.tsx';
import { type CardProps, PinActions, type PinEvents, SelectPin } from './PinControls.tsx';

export default function VideoPinCard({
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
}: CardProps & Pick<PinEvents, 'onVideoMoment'>) {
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
