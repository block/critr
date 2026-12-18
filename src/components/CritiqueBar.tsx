import type React from 'react';
import { useState } from 'react';
import type { Item, Recording, RecordingDraft } from '../model.ts';
import { ArrowUp, Crosshair, Keyboard, Microphone, Plus, Stop, X } from './icons.tsx';
import { MediaTray, type MediaTrayProps, type Tray, useMediaTray } from './MediaTray.tsx';
import RecordingReadout from './RecordingReadout.tsx';

// These inputs only mount after a user opens the URL or note editor.
function focusInput(input: HTMLInputElement | null) {
  input?.focus();
}

interface CritiqueBarProps extends MediaTrayProps {
  recording: Recording | null;
  failedRecording: RecordingDraft | null;
  canRetryRecording: boolean;
  onRetryRecording: () => void;
  onDiscardRecording: () => void;
  isTranscribing: boolean;
  focusedItem: Item | null;
  onStartRecord: () => void;
  onStopRecord: () => void;
  onSubmitTypedNote: (text: string) => Promise<boolean>;
}

function useNoteEditor(onSubmitTypedNote: CritiqueBarProps['onSubmitTypedNote']) {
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
  return { typingOpen, setTypingOpen, typedText, setTypedText, sendingNote, handleSendNote };
}

function CritiqueInput({
  editor,
  tray,
  focusedItem,
  failedRecording,
  onStartRecord
}: { editor: ReturnType<typeof useNoteEditor>; tray: Tray } & Pick<
  CritiqueBarProps,
  'focusedItem' | 'failedRecording' | 'onStartRecord'
>) {
  const { typingOpen, setTypingOpen, typedText, setTypedText, sendingNote, handleSendNote } =
    editor;
  const { setTrayOpen, setUrlOpen } = tray;
  const notePlaceholder = focusedItem
    ? `Add note on "${focusedItem.title}"…`
    : 'Add a critique note…';
  return (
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
  );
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
  const tray = useMediaTray(onImportUrl);
  const { trayOpen, setTrayOpen, setUrlOpen } = tray;
  const editor = useNoteEditor(onSubmitTypedNote);
  const { sendingNote, setTypingOpen } = editor;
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
  return (
    <div className="director-dock-wrap">
      <MediaTray
        tray={tray}
        onUploadFiles={onUploadFiles}
        onLoadDemo={onLoadDemo}
        loadingDemo={loadingDemo}
      />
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
        <CritiqueInput
          tray={tray}
          editor={editor}
          focusedItem={focusedItem}
          failedRecording={failedRecording}
          onStartRecord={onStartRecord}
        />
      </div>
    </div>
  );
}
