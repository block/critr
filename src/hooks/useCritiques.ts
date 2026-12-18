import { useState } from 'react';
import * as api from '../lib/api.ts';
import {
  type Critique,
  errorMessage,
  type NoteChanges,
  type RecordingDraft,
  type TimelineEvent
} from '../model.ts';
import type { Boards } from './useBoards.ts';
import type { PinFocus } from './usePinFocus.ts';
import { useRecorder } from './useRecorder.ts';

function useRecordingSubmission(
  { persistBoardEdit }: Boards,
  addCritique: (id: string, critique: Critique) => void,
  setIsTranscribing: (active: boolean) => void,
  showToast: (message: string) => void
) {
  const [failedRecording, setFailedRecording] = useState<RecordingDraft | null>(null);
  const retryRecording = async (draft: RecordingDraft) => {
    setIsTranscribing(true);
    await api.trackBoardUpdate(draft.boardId, submitRecording(draft));
  };

  async function submitRecording(draft: RecordingDraft) {
    try {
      const reader = new FileReader();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        reader.onload = () =>
          typeof reader.result === 'string'
            ? resolve(reader.result)
            : reject(new Error('Invalid audio data'));
        reader.onerror = reject;
        reader.readAsDataURL(draft.blob);
      });

      const res = await api.submitCritique(draft.boardId, {
        audioBase64: dataUrl,
        mimeType: draft.blob.type,
        durationMs: draft.durationMs,
        timeline: draft.timeline,
        requestId: draft.id
      });

      const updatedBoard = res.board;
      const praisedIds = new Set(
        (res.critique.segments || [])
          .filter((s) => s.stance !== 'avoid' && s.itemId)
          .map((s) => s.itemId)
      );
      const praisedSwatches = (updatedBoard.items || [])
        .filter((it) => praisedIds.size === 0 || praisedIds.has(it.id))
        .flatMap((it) => it.palette || []);
      addCritique(draft.boardId, res.critique);
      if (praisedSwatches.length) {
        persistBoardEdit(draft.boardId, { type: 'add-swatches', swatches: praisedSwatches });
      }
      setFailedRecording(null);
      const n = res.critique.segments.length;
      showToast(`Bound ${n} voice ${n === 1 ? 'note' : 'notes'} to board`);
    } catch (err) {
      setFailedRecording(draft);
      showToast(`Transcription error: ${errorMessage(err)}`);
    } finally {
      setIsTranscribing(false);
    }
  }
  return { failedRecording, setFailedRecording, retryRecording };
}

export function useCritiques(
  boards: Boards,
  focus: PinFocus,
  openNotes: () => void,
  showToast: (message: string) => void
) {
  const { board, persistBoardEdit, updateActiveBoard } = boards;
  const { focusedItemId, liveBoxes, setLiveBoxes, setHoveredNoteItemId } = focus;
  const [isTranscribing, setIsTranscribing] = useState(false);
  const addCritique = (id: string, critique: Critique) => {
    updateActiveBoard(id, (current) =>
      current.critiques.some((entry) => entry.id === critique.id)
        ? current
        : { ...current, critiques: [...current.critiques, critique] }
    );
    setLiveBoxes({});
    openNotes();
  };
  const submission = useRecordingSubmission(boards, addCritique, setIsTranscribing, showToast);
  const recorder = useRecorder({
    board,
    focusedItemId,
    isTranscribing,
    failedRecording: submission.failedRecording,
    retryRecording: submission.retryRecording,
    showToast
  });
  const handleSubmitTypedNote = async (text: string) => {
    if (!board || isTranscribing) return false;
    setIsTranscribing(true);
    try {
      const timeline: TimelineEvent[] = focusedItemId
        ? [
            {
              t: 0,
              type: liveBoxes[focusedItemId] ? 'region' : 'focus',
              itemId: focusedItemId,
              box: liveBoxes[focusedItemId] || null
            }
          ]
        : [];
      const res = await api.trackBoardUpdate(
        board.id,
        api.submitCritique(board.id, { text, timeline })
      );
      addCritique(board.id, res.critique);
      showToast('Critique note bound to board');
      return true;
    } catch (err) {
      showToast(`Could not save note: ${errorMessage(err)}`);
      return false;
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleUpdateSegment = (critId: string, segId: string, patch: NoteChanges) => {
    if (!board) return;
    persistBoardEdit(board.id, {
      type: 'edit-note',
      critiqueId: critId,
      segmentId: segId,
      changes: patch
    });
  };

  const handleDeleteSegment = (critId: string, segId: string) => {
    if (!board) return;
    setHoveredNoteItemId(null);
    persistBoardEdit(board.id, { type: 'delete-note', critiqueId: critId, segmentId: segId });
  };
  return {
    ...recorder,
    ...submission,
    isTranscribing,
    handleSubmitTypedNote,
    handleUpdateSegment,
    handleDeleteSegment
  };
}
