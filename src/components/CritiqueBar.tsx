import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { Item, Recording, RecordingDraft } from '../model.ts';
import {
  ArrowRight,
  ArrowUp,
  Crosshair,
  Keyboard,
  Link,
  Microphone,
  Plus,
  Sparkle,
  Stop,
  UploadSimple,
  X
} from './icons.tsx';

// These inputs only mount after a user opens the URL or note editor.
function focusInput(input: HTMLInputElement | null) {
  input?.focus();
}

function fmtTimer(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Minimalist radial tick audio gauge inspired by Laras Espresso's radial dial
 */
const meterTicks = 18;

function RadialMicMeter({ activeCount }: { activeCount: number }) {
  const ticks = meterTicks;
  return (
    <svg className="size-9 shrink-0" viewBox="0 0 40 40" aria-hidden="true">
      {Array.from({ length: ticks }).map((_, i) => {
        const angle = (i / ticks) * Math.PI * 2 - Math.PI / 2;
        const lit = i < activeCount;
        const inner = lit ? 10 : 12.5;
        const outer = lit ? 17.5 : 16;
        const x1 = 20 + Math.cos(angle) * inner;
        const y1 = 20 + Math.sin(angle) * inner;
        const x2 = 20 + Math.cos(angle) * outer;
        const y2 = 20 + Math.sin(angle) * outer;
        return (
          <line
            key={angle}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={lit ? '#FAA164' : 'rgba(255,255,255,0.24)'}
            strokeWidth={lit ? 1.8 : 1.1}
            strokeLinecap="round"
            className="transition-all duration-[80ms] ease-linear"
          />
        );
      })}
      <circle cx="20" cy="20" r="3" fill="#FAA164" />
    </svg>
  );
}

function RecordingReadout({ analyser, startedAt }: Recording) {
  const [activeCount, setActiveCount] = useState(2);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    const samples = new Uint8Array(analyser.frequencyBinCount);
    let frame: number;
    const readMeter = () => {
      analyser.getByteFrequencyData(samples);
      const average = samples.reduce((sum, value) => sum + value, 0) / samples.length;
      setActiveCount(Math.max(2, Math.min(meterTicks, Math.round((average / 90) * meterTicks))));
      frame = requestAnimationFrame(readMeter);
    };
    readMeter();
    const timer = setInterval(
      () => setElapsedSec(Math.floor((Date.now() - startedAt) / 1000)),
      250
    );
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(timer);
    };
  }, [analyser, startedAt]);

  return (
    <>
      <RadialMicMeter activeCount={activeCount} />
      <span className="min-w-[38px] font-mono text-ui font-semibold tabular-nums">
        {fmtTimer(elapsedSec)}
      </span>
    </>
  );
}

interface CritiqueBarProps {
  recording: Recording | null;
  failedRecording: RecordingDraft | null;
  canRetryRecording: boolean;
  onRetryRecording: () => void;
  onDiscardRecording: () => void;
  isTranscribing: boolean;
  focusedItem: Item | null;
  loadingDemo: boolean;
  onStartRecord: () => void;
  onStopRecord: () => void;
  onSubmitTypedNote: (text: string) => Promise<boolean>;
  onUploadFiles: (files: File[]) => void;
  onImportUrl: (url: string) => Promise<boolean>;
  onLoadDemo: () => void;
}

export default function CritiqueBar({
  recording,
  failedRecording,
  canRetryRecording,
  onRetryRecording,
  onDiscardRecording,
  isTranscribing,
  focusedItem,
  loadingDemo,
  onStartRecord,
  onStopRecord,
  onSubmitTypedNote,
  onUploadFiles,
  onImportUrl,
  onLoadDemo
}: CritiqueBarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [trayOpen, setTrayOpen] = useState(false);
  const [urlOpen, setUrlOpen] = useState(false);
  const [urlVal, setUrlVal] = useState('');
  const [importingUrl, setImportingUrl] = useState(false);
  const [typingOpen, setTypingOpen] = useState(false);
  const [typedText, setTypedText] = useState('');
  const [sendingNote, setSendingNote] = useState(false);

  const handleSendNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sendingNote || !typedText.trim()) return;
    setSendingNote(true);
    try {
      if (await onSubmitTypedNote(typedText.trim())) {
        setTypedText('');
        setTypingOpen(false);
      }
    } finally {
      setSendingNote(false);
    }
  };

  const handleUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlVal.trim()) return;
    setImportingUrl(true);
    try {
      if (await onImportUrl(urlVal.trim())) {
        setUrlVal('');
        setUrlOpen(false);
        setTrayOpen(false);
      }
    } finally {
      setImportingUrl(false);
    }
  };

  if (recording) {
    return (
      <div className="director-dock-wrap">
        <div className="critique-hud is-recording">
          <RecordingReadout analyser={recording.analyser} startedAt={recording.startedAt} />

          <div className="hud-focus-pill">
            <Crosshair size={15} />
            <span>{focusedItem ? focusedItem.title : 'Hover, box, scrub, or tap a sound'}</span>
          </div>

          <button
            type="button"
            className="btn btn-accent h-9 px-[15px] py-0 text-control"
            onClick={onStopRecord}
          >
            <Stop size={14} />
            <span>Finish Critique</span>
          </button>
        </div>
      </div>
    );
  }

  if (isTranscribing && !sendingNote) {
    return (
      <div className="director-dock-wrap">
        <div className="critique-hud px-[18px] py-0">
          <span className="rec-dot" />
          <span className="text-ui">Transcribing with local Whisper…</span>
        </div>
      </div>
    );
  }

  const notePlaceholder = focusedItem
    ? `Add note on "${focusedItem.title}"…`
    : 'Add a critique note…';

  return (
    <div className="director-dock-wrap">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,video/*,audio/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            onUploadFiles(Array.from(e.target.files));
            setTrayOpen(false);
          }
          e.target.value = '';
        }}
      />

      {/* Staggered frosted action tiles (animation ref homage) */}
      {trayOpen && !urlOpen && (
        <div className="flex flex-wrap items-stretch justify-center gap-2.5">
          <button
            type="button"
            className="action-tile"
            onClick={() => fileInputRef.current?.click()}
          >
            <UploadSimple size={32} />
            <span className="font-heading text-[13.5px] leading-tight font-medium tracking-[-0.01em]">
              Add
              <br />
              Media
            </span>
          </button>

          <button type="button" className="action-tile" onClick={() => setUrlOpen(true)}>
            <Link size={32} />
            <span className="font-heading text-[13.5px] leading-tight font-medium tracking-[-0.01em]">
              Clip
              <br />
              URL
            </span>
          </button>

          <button
            type="button"
            className="action-tile"
            disabled={loadingDemo}
            onClick={() => {
              onLoadDemo();
              setTrayOpen(false);
            }}
          >
            <Sparkle size={32} />
            <span className="font-heading text-[13.5px] leading-tight font-medium tracking-[-0.01em]">
              {loadingDemo ? (
                'Loading…'
              ) : (
                <>
                  Sample
                  <br />
                  Assets
                </>
              )}
            </span>
          </button>
        </div>
      )}

      {/* Clean inline URL clipper pill */}
      {urlOpen && (
        <form className="action-url-pop" onSubmit={handleUrlSubmit}>
          <Link size={18} color="#777777" />
          <input
            ref={focusInput}
            className="hud-input"
            readOnly={importingUrl}
            aria-label="Media URL"
            value={urlVal}
            onChange={(e) => setUrlVal(e.target.value)}
            placeholder="Paste image, video, or audio URL…"
          />
          <button
            className="circle-btn circle-btn-dark circle-btn-sm"
            type="submit"
            disabled={importingUrl || !urlVal.trim()}
            aria-label="Clip URL"
          >
            <ArrowRight size={16} />
          </button>
          <button
            className="circle-btn circle-btn-sm"
            type="button"
            onClick={() => setUrlOpen(false)}
            aria-label="Cancel URL clip"
          >
            <X size={16} />
          </button>
        </form>
      )}

      {failedRecording && (
        <div className="critique-hud">
          {canRetryRecording ? (
            <button type="button" className="btn btn-sm" onClick={onRetryRecording}>
              Retry transcription
            </button>
          ) : (
            <span>Return to the recording’s board to retry.</span>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={onDiscardRecording}>
            Discard recording
          </button>
        </div>
      )}

      {/* Primary Floating Director Dock — unified 50px pill with 38px concentric controls */}
      <div className="critique-hud">
        <button
          type="button"
          className="hud-add-btn"
          disabled={sendingNote}
          onClick={() => {
            setUrlOpen(false);
            setTypingOpen(false);
            setTrayOpen((v) => !v);
          }}
          title={trayOpen ? 'Close add menu' : 'Add visuals, video, or sound'}
          aria-label={trayOpen ? 'Close add menu' : 'Add media'}
        >
          {trayOpen ? <X size={28} /> : <Plus size={28} />}
        </button>

        <span className="h-5 w-px shrink-0 bg-hairline-strong" aria-hidden="true" />

        {/* Unified Voice ↔ Text Critique Capsule */}
        <div className={`critique-capsule ${typingOpen ? 'is-typing' : ''}`}>
          {typingOpen ? (
            <form className="capsule-text-form" onSubmit={handleSendNote}>
              <button
                type="button"
                className="capsule-icon-btn"
                disabled={sendingNote || Boolean(failedRecording)}
                onClick={() => {
                  setTypingOpen(false);
                  onStartRecord();
                }}
                title="Switch to voice critique"
                aria-label="Switch to voice critique"
              >
                <Microphone size={18} />
              </button>

              <input
                ref={focusInput}
                className="capsule-text-input"
                value={typedText}
                readOnly={sendingNote}
                aria-label="Critique note"
                onChange={(e) => setTypedText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && !sendingNote) setTypingOpen(false);
                }}
                placeholder={notePlaceholder}
              />

              <button
                type="submit"
                className={`capsule-icon-btn ${typedText.trim() ? 'is-send-ready' : ''}`}
                disabled={sendingNote || !typedText.trim()}
                title="Add critique note"
                aria-label="Send note"
              >
                <ArrowUp size={18} />
              </button>

              <button
                type="button"
                className="capsule-icon-btn"
                disabled={sendingNote}
                onClick={() => setTypingOpen(false)}
                title="Back to voice"
                aria-label="Close text input"
              >
                <X size={18} />
              </button>
            </form>
          ) : (
            <>
              <button
                type="button"
                className="capsule-voice-btn"
                disabled={Boolean(failedRecording)}
                onClick={() => {
                  setTrayOpen(false);
                  setUrlOpen(false);
                  onStartRecord();
                }}
              >
                <Microphone size={18} />
                <span>Record Critique</span>
              </button>

              <button
                type="button"
                className="capsule-icon-btn"
                onClick={() => {
                  setTrayOpen(false);
                  setUrlOpen(false);
                  setTypingOpen(true);
                }}
                title="Type a critique note instead"
                aria-label="Type a quick critique note"
              >
                <Keyboard size={18} />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
