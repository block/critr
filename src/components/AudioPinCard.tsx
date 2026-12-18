import type React from 'react';
import { useState } from 'react';
import { mediaUrl } from '../lib/api.ts';
import { soundEngine } from '../lib/soundEngine.ts';
import { PlayFilled, SpeakerHigh } from './icons.tsx';
import { type CardProps, PinActions, type PinEvents, SelectPin } from './PinControls.tsx';

export default function AudioPinCard({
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
}: CardProps & Pick<PinEvents, 'onSoundTrigger'>) {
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
