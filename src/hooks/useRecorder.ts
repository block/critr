import { useCallback, useRef, useState } from 'react';
import {
  type AttentionEvent,
  type Board,
  errorMessage,
  type Recording,
  type RecordingDraft,
  type TimelineEvent
} from '../model.ts';

interface RecorderOptions {
  board: Board | null;
  focusedItemId: string | null;
  failedRecording: RecordingDraft | null;
  isTranscribing: boolean;
  retryRecording: (draft: RecordingDraft) => Promise<void>;
  showToast: (message: string) => void;
}

export function useRecorder({
  board,
  focusedItemId,
  failedRecording,
  isTranscribing,
  retryRecording,
  showToast
}: RecorderOptions) {
  // Voice critique recording state
  const [recording, setRecording] = useState<Recording | null>(null);
  const isRecording = Boolean(recording);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startingRecording = useRef(false);
  const recStartRef = useRef(0);
  const timelineRef = useRef<TimelineEvent[]>([]);
  const recordTimelineEvent = useCallback((ev: AttentionEvent) => {
    if (!recStartRef.current) return;
    timelineRef.current.push({
      ...ev,
      t: Math.max(0, Date.now() - recStartRef.current)
    });
  }, []);
  // Start / Stop Voice Critique Recording
  const startRecording = async () => {
    if (!board || failedRecording || isRecording || isTranscribing || startingRecording.current)
      return;
    startingRecording.current = true;
    let stream: MediaStream | undefined;
    let audioCtx: AudioContext | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      timelineRef.current = [];
      recStartRef.current = Date.now();

      if (focusedItemId) {
        timelineRef.current.push({ t: 0, type: 'focus', itemId: focusedItemId });
      }

      const AC = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AC();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        recorderRef.current = null;
        audioCtx?.close().catch(() => {});
        for (const track of stream?.getTracks() ?? []) track.stop();

        const durationMs = Date.now() - recStartRef.current;
        recStartRef.current = 0;
        setRecording(null);

        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 200) {
          showToast('Recording was too short—try speaking for a couple seconds.');
          return;
        }

        await retryRecording({
          id: crypto.randomUUID(),
          boardId: board.id,
          blob,
          durationMs,
          timeline: [...timelineRef.current]
        });
      };

      recorder.start(250);
      setRecording({ analyser, startedAt: recStartRef.current });
    } catch (err) {
      recorderRef.current = null;
      recStartRef.current = 0;
      audioCtx?.close().catch(() => {});
      for (const track of stream?.getTracks() ?? []) track.stop();
      showToast(`Mic permission needed (${errorMessage(err)}) — or use the note icon below.`);
    } finally {
      startingRecording.current = false;
    }
  };
  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };
  return { recording, isRecording, startRecording, stopRecording, recordTimelineEvent };
}
