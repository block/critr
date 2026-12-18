import { useCallback, useEffect, useRef, useState } from 'react';
import CritiqueBar from './components/CritiqueBar.tsx';
import CritiquePanel from './components/CritiquePanel.tsx';
import DiscoverDrawer from './components/DiscoverDrawer.tsx';
import ExportModal from './components/ExportModal.tsx';
import { UploadSimple } from './components/icons.tsx';
import MovePinDialog from './components/MovePinDialog.tsx';
import PinUpWall from './components/PinUpWall.tsx';
import TopBar from './components/TopBar.tsx';
import * as api from './lib/api.ts';
import { applyBoardEdit } from './lib/boardEdits.ts';
import { extractPaletteFromUrl } from './lib/palette.ts';
import {
  type AttentionEvent,
  type Board,
  type BoardEdit,
  type BoardSummary,
  type Box,
  type Critique,
  errorMessage,
  type Item,
  type NoteChanges,
  type Recording,
  type RecordingDraft,
  type RemovedPin,
  type TimelineEvent
} from './model.ts';

export default function App() {
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [board, setBoard] = useState<Board | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const [exportSnapshot, setExportSnapshot] = useState<Board | null>(null);
  const [hoveredNoteItemId, setHoveredNoteItemId] = useState<string | null>(null);
  const [focusedItemId, setFocusedItemId] = useState<string | null>(null);
  const [liveBoxes, setLiveBoxes] = useState<Record<string, Box>>({});
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [toast, setToast] = useState('');
  const [removedPins, setRemovedPins] = useState<Record<string, RemovedPin | null>>({});
  const [failedSaves, setFailedSaves] = useState<Record<string, boolean>>({});
  const [movingPin, setMovingPin] = useState<{ boardId: string; itemId: string } | null>(null);

  const pendingEdits = useRef(new Map<string, BoardEdit[]>());
  const saveQueue = useRef(Promise.resolve());

  // Voice critique recording state
  const [recording, setRecording] = useState<Recording | null>(null);
  const isRecording = Boolean(recording);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [failedRecording, setFailedRecording] = useState<RecordingDraft | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startingRecording = useRef(false);
  const recStartRef = useRef(0);
  const timelineRef = useRef<TimelineEvent[]>([]);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 3200);
  }, []);

  // Load boards on startup; create one if empty
  useEffect(() => {
    (async () => {
      try {
        const { boards: list } = await api.listBoards();
        if (list.length > 0) {
          setBoards(list);
          const { board: first } = await api.getBoard(list[0].id);
          setBoard(first);
        } else {
          const { board: fresh } = await api.createBoard('My First Moodboard');
          setBoards([{ id: fresh.id, title: fresh.title }]);
          setBoard(fresh);
        }
      } catch (err) {
        showToast(`Failed to connect to local studio: ${errorMessage(err)}`);
      }
    })();
  }, [showToast]);

  const updateActiveBoard = useCallback((id: string, update: (board: Board) => Board) => {
    setBoard((current) => (current?.id === id ? update(current) : current));
  }, []);

  const flushBoardEdits = useCallback(
    (id: string) => {
      const save = saveQueue.current.then(async () => {
        const edits = pendingEdits.current.get(id);
        if (!edits?.length) return;
        pendingEdits.current.delete(id);
        try {
          await api.saveBoardEdits(id, edits);
          setFailedSaves((current) => ({ ...current, [id]: false }));
        } catch (error) {
          pendingEdits.current.set(id, [...edits, ...(pendingEdits.current.get(id) || [])]);
          setFailedSaves((current) => ({ ...current, [id]: true }));
          throw error;
        }
      });
      saveQueue.current = save.catch((error) =>
        showToast(`Could not save board changes: ${errorMessage(error)}`)
      );
      return save;
    },
    [showToast]
  );

  const persistBoardEdit = useCallback(
    (id: string, edit: BoardEdit) => {
      updateActiveBoard(id, (current) => applyBoardEdit(current, edit) ?? current);
      const pending = pendingEdits.current.get(id) || [];
      const last = pending.at(-1);
      if (edit.type === 'rename' && last?.type === 'rename') {
        last.title = edit.title;
      } else if (
        edit.type === 'edit-note' &&
        last?.type === 'edit-note' &&
        last.critiqueId === edit.critiqueId &&
        last.segmentId === edit.segmentId
      ) {
        last.changes = { ...last.changes, ...edit.changes };
      } else {
        // Keep the object used by the React updater independent from the queue.
        pending.push({ ...edit });
      }
      pendingEdits.current.set(id, pending);
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        for (const boardId of pendingEdits.current.keys()) flushBoardEdits(boardId);
      }, 350);
    },
    [flushBoardEdits, updateActiveBoard]
  );

  const addItems = useCallback(
    (id: string, added: Item[]) => {
      updateActiveBoard(id, (current) => {
        const ids = new Set(current.items.map((item) => item.id));
        return {
          ...current,
          items: [...current.items, ...added.filter((item) => !ids.has(item.id))]
        };
      });
    },
    [updateActiveBoard]
  );

  const addCritique = (id: string, critique: Critique) => {
    updateActiveBoard(id, (current) =>
      current.critiques.some((entry) => entry.id === critique.id)
        ? current
        : { ...current, critiques: [...current.critiques, critique] }
    );
  };

  // Auto-extract color palettes for visual items that don't have swatches yet
  useEffect(() => {
    if (!board?.items?.length) return;
    const missing = board.items.filter(
      (it) => it.kind !== 'audio' && (!it.palette || it.palette.length === 0)
    );
    if (!missing.length) return;

    let cancelled = false;
    (async () => {
      const updates = new Map<string, string[]>();
      for (const it of missing) {
        const imgFile = it.kind === 'video' ? it.poster : it.filename;
        if (!imgFile) continue;
        const swatches = await extractPaletteFromUrl(api.mediaUrl(board.id, imgFile), 5);
        if (swatches.length) updates.set(it.id, swatches);
      }
      if (cancelled || !updates.size) return;

      persistBoardEdit(board.id, { type: 'item-palettes', palettes: [...updates] });
    })();

    return () => {
      cancelled = true;
    };
  }, [board?.id, board?.items, persistBoardEdit]);

  const recordTimelineEvent = useCallback((ev: AttentionEvent) => {
    if (!recStartRef.current) return;
    timelineRef.current.push({
      ...ev,
      t: Math.max(0, Date.now() - recStartRef.current)
    });
  }, []);

  // File upload handler (used by drag/drop, + tray, and Cmd+V paste)
  const uploadFiles = useCallback(
    async (boardId: string, files: File[]) => {
      let added = 0;
      const failures = [];
      for (const file of files) {
        try {
          const res = await api.uploadAssetFile(boardId, file);
          addItems(boardId, [res.item]);
          added += 1;
        } catch (err) {
          failures.push(`${file.name}: ${errorMessage(err)}`);
        }
      }
      if (failures.length) {
        const more = failures.length > 1 ? ` (+${failures.length - 1} more)` : '';
        showToast(`Added ${added} of ${files.length} files. Could not add ${failures[0]}${more}`);
      } else {
        showToast(`Added ${added} ${added === 1 ? 'item' : 'items'} to Pin-Up Wall`);
      }
    },
    [addItems, showToast]
  );

  const handleUploadFiles = useCallback(
    (files: File[]) =>
      board && files.length && api.trackBoardUpdate(board.id, uploadFiles(board.id, files)),
    [board, uploadFiles]
  );

  // Global Cmd+V paste support
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (!board) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const files = Array.from(e.clipboardData?.files || []);
      if (files.length) {
        e.preventDefault();
        handleUploadFiles(files);
        return;
      }
      const text = e.clipboardData?.getData('text')?.trim();
      if (text && /^https?:\/\/.+\.(png|jpe?g|webp|gif|mp4|webm|mp3|wav)(\?.*)?$/i.test(text)) {
        e.preventDefault();
        api
          .trackBoardUpdate(board.id, api.importAssetUrl(board.id, text))
          .then((res) => {
            addItems(board.id, [res.item]);
            showToast('Clipped asset from clipboard URL');
          })
          .catch((err) => showToast(errorMessage(err)));
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [board, handleUploadFiles, showToast, addItems]);

  // Board management
  const handleSelectBoard = async (id: string) => {
    try {
      await flushBoardEdits(id);
      const { board: loaded } = await api.getBoard(id);
      setBoard(loaded);
      setExportSnapshot(null);
      setFocusedItemId(null);
      setLiveBoxes({});
    } catch (error) {
      showToast(`Could not load board: ${errorMessage(error)}`);
    }
  };

  const handleCreateBoard = async (customName: string) => {
    const name =
      (typeof customName === 'string' && customName.trim()) || `Board ${boards.length + 1}`;
    const { board: fresh } = await api.createBoard(name);
    setBoards((prev) => [{ id: fresh.id, title: fresh.title }, ...prev]);
    setBoard(fresh);
    setExportSnapshot(null);
    showToast(`Created "${fresh.title}"`);
  };

  const handleOpenExport = async () => {
    if (!board) return;
    if (isRecording) return showToast('Stop recording before exporting.');
    try {
      const snapshot = await api.getExportSnapshot(board.id, flushBoardEdits);
      setExportSnapshot(snapshot);
    } catch (error) {
      showToast(`Could not load board for export: ${errorMessage(error)}`);
    }
  };

  const handleLoadDemo = async () => {
    if (!board) return;
    setLoadingDemo(true);
    try {
      const res = await api.trackBoardUpdate(board.id, api.loadDemoAssets(board.id));
      addItems(board.id, res.added);
      showToast('Loaded sample visuals, motion loop & tactile sounds');
    } catch (err) {
      showToast(`Demo load failed: ${errorMessage(err)}`);
    } finally {
      setLoadingDemo(false);
    }
  };

  const handleImportUrl = async (url: string) => {
    if (!board) return false;
    try {
      const res = await api.trackBoardUpdate(board.id, api.importAssetUrl(board.id, url));
      addItems(board.id, [res.item]);
      showToast('Clipped media onto board');
      return true;
    } catch (err) {
      showToast(`Could not clip URL: ${errorMessage(err)}`);
      return false;
    }
  };

  const clearPinFocus = (itemId: string) => {
    setFocusedItemId((current) => (current === itemId ? null : current));
    setHoveredNoteItemId((current) => (current === itemId ? null : current));
    setLiveBoxes((current) =>
      Object.fromEntries(Object.entries(current).filter(([id]) => id !== itemId))
    );
  };

  const handleDeleteItem = (itemId: string) => {
    if (!board) return;
    const index = board.items.findIndex((item) => item.id === itemId);
    if (index < 0) return;
    const removal = {
      item: board.items[index],
      beforeId: board.items[index + 1]?.id,
      afterId: board.items[index - 1]?.id
    };
    persistBoardEdit(board.id, { type: 'delete-item', itemId });
    clearPinFocus(itemId);
    setRemovedPins((current) => ({ ...current, [board.id]: removal }));
  };

  const handleUndoRemove = () => {
    if (!board) return;
    const id = board.id;
    const removal = removedPins[id];
    if (!removal) return;
    persistBoardEdit(id, { type: 'restore-item', ...removal });
    flushBoardEdits(id)
      .then(() => {
        setRemovedPins((current) =>
          current[id] === removal ? { ...current, [id]: null } : current
        );
      })
      .catch(() => {});
  };

  const handleMovePin = async (destinationId: string, operationId: string) => {
    if (!movingPin) return;
    const { boardId, itemId } = movingPin;
    await flushBoardEdits(boardId);
    await flushBoardEdits(destinationId);
    const { moved } = await api.trackBoardUpdate(
      boardId,
      api.moveItem(boardId, itemId, destinationId, operationId)
    );
    updateActiveBoard(boardId, (current) => ({
      ...current,
      items: current.items.filter((item) => item.id !== itemId),
      critiques: current.critiques.flatMap((critique) => {
        const segments = critique.segments.filter((segment) => segment.itemId !== itemId);
        return segments.length || !critique.segments.length ? [{ ...critique, segments }] : [];
      })
    }));
    clearPinFocus(itemId);
    setMovingPin(null);
    showToast(`Moved pin to ${moved.title}`);
  };

  const handleRenameBoard = (title: string) => {
    if (!board) return;
    persistBoardEdit(board.id, { type: 'rename', title });
    setBoards((current) =>
      current.map((entry) => (entry.id === board.id ? { ...entry, title } : entry))
    );
  };

  const openDiscover = async () => {
    try {
      if (board) await flushBoardEdits(board.id);
      setDrawerOpen(false);
      setDiscoverOpen(true);
    } catch {
      // The save failure is shown by flushBoardEdits. Keep the current drawer open.
    }
  };

  // Attention timeline interactions
  const handleFocusItem = (item: Item) => {
    setFocusedItemId(item.id);
    if (isRecording) {
      recordTimelineEvent({ type: 'focus', itemId: item.id });
    }
  };

  const handleRegionBox = async (item: Item, box: Box) => {
    if (!board) return;
    setFocusedItemId(item.id);
    setLiveBoxes((prev) => ({ ...prev, [item.id]: box }));
    if (isRecording) {
      recordTimelineEvent({ type: 'region', itemId: item.id, box });
    }
    const regionSwatches = await extractPaletteFromUrl(
      api.mediaUrl(board.id, item.filename),
      4,
      box
    );
    if (regionSwatches.length) {
      persistBoardEdit(board.id, { type: 'add-swatches', swatches: regionSwatches });
    }
    showToast(
      isRecording
        ? `Highlighted region on ${item.title}`
        : `Boxed detail on ${item.title} — start Voice Critique to narrate it`
    );
  };

  const handleVideoMoment = (item: Item, mediaTime: number) => {
    setFocusedItemId(item.id);
    if (isRecording) {
      recordTimelineEvent({ type: 'video_frame', itemId: item.id, mediaTime });
      showToast(`Pinned ${item.title} @ ${mediaTime.toFixed(1)}s`);
    }
  };

  const handleSoundTrigger = (item: Item) => {
    setFocusedItemId(item.id);
    if (isRecording) {
      recordTimelineEvent({ type: 'sound_play', itemId: item.id });
    }
  };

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
      setLiveBoxes({});
      setDiscoverOpen(false);
      setDrawerOpen(true);
      const n = res.critique.segments.length;
      showToast(`Bound ${n} voice ${n === 1 ? 'note' : 'notes'} to board`);
    } catch (err) {
      setFailedRecording(draft);
      showToast(`Transcription error: ${errorMessage(err)}`);
    } finally {
      setIsTranscribing(false);
    }
  }

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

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
      setLiveBoxes({});
      setDiscoverOpen(false);
      setDrawerOpen(true);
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

  const focusedItem = board?.items?.find((i) => i.id === focusedItemId) || null;

  return (
    <main
      className="app-canvas"
      onDragOver={(e) => {
        e.preventDefault();
        if (e.dataTransfer.types?.includes('Files')) setDraggingFiles(true);
      }}
      onDragLeave={(e) => {
        if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
        setDraggingFiles(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDraggingFiles(false);
        const files = Array.from(e.dataTransfer.files || []);
        if (files.length) handleUploadFiles(files);
      }}
    >
      <div className="app-grain" aria-hidden="true" />

      <TopBar
        boards={boards}
        board={board}
        drawerOpen={drawerOpen}
        discoverOpen={discoverOpen}
        onToggleDrawer={() => {
          setDiscoverOpen(false);
          setDrawerOpen((v) => !v);
        }}
        onToggleDiscover={() => {
          if (discoverOpen) setDiscoverOpen(false);
          else openDiscover();
        }}
        onSelectBoard={handleSelectBoard}
        onCreateBoard={handleCreateBoard}
        isRecording={isRecording}
        isTranscribing={isTranscribing}
        onToggleRecord={() => {
          if (isRecording) stopRecording();
          else startRecording();
        }}
        onOpenExport={handleOpenExport}
      />

      <div className="relative z-2 flex min-h-[calc(100vh-68px)]">
        {board && (
          <div className="relative flex min-w-0 flex-1">
            <PinUpWall
              board={board}
              focusedItemId={isRecording ? focusedItemId : (hoveredNoteItemId ?? focusedItemId)}
              liveBoxes={liveBoxes}
              isRecording={isRecording}
              drawerOpen={drawerOpen || discoverOpen}
              onRenameBoard={handleRenameBoard}
              onUploadFiles={handleUploadFiles}
              onLoadDemo={handleLoadDemo}
              onFocusItem={handleFocusItem}
              onRegionBox={handleRegionBox}
              onVideoMoment={handleVideoMoment}
              onSoundTrigger={handleSoundTrigger}
              onDeleteItem={handleDeleteItem}
              onMoveItem={
                boards.length > 1 && !isRecording && !isTranscribing
                  ? (itemId) => setMovingPin({ boardId: board.id, itemId })
                  : null
              }
              canUndo={Boolean(removedPins[board.id])}
              onUndo={handleUndoRemove}
              onDismissUndo={() => setRemovedPins((current) => ({ ...current, [board.id]: null }))}
              saveFailed={Boolean(failedSaves[board.id])}
              onRetrySave={() => flushBoardEdits(board.id).catch(() => {})}
              loadingDemo={loadingDemo}
            />

            {drawerOpen && (
              <CritiquePanel
                key={`notes-${board.id}`}
                board={board}
                onClose={() => setDrawerOpen(false)}
                onHoverItemId={setHoveredNoteItemId}
                onFocusItemId={(id) => setFocusedItemId(id)}
                onUpdateSegment={handleUpdateSegment}
                onDeleteSegment={handleDeleteSegment}
                onOpenExport={handleOpenExport}
                onOpenDiscover={openDiscover}
              />
            )}

            {discoverOpen && (
              <DiscoverDrawer
                board={board}
                onClose={() => setDiscoverOpen(false)}
                onPinnedItem={(id, item) => addItems(id, [item])}
                showToast={showToast}
              />
            )}

            <CritiqueBar
              key={board.id}
              recording={recording}
              failedRecording={failedRecording}
              onRetryRecording={() => {
                if (failedRecording?.boardId === board.id) retryRecording(failedRecording);
              }}
              canRetryRecording={failedRecording?.boardId === board.id}
              onDiscardRecording={() => setFailedRecording(null)}
              isTranscribing={isTranscribing}
              focusedItem={focusedItem}
              loadingDemo={loadingDemo}
              onStartRecord={startRecording}
              onStopRecord={stopRecording}
              onSubmitTypedNote={handleSubmitTypedNote}
              onUploadFiles={handleUploadFiles}
              onImportUrl={handleImportUrl}
              onLoadDemo={handleLoadDemo}
            />
          </div>
        )}
      </div>

      {movingPin && (
        <MovePinDialog
          boards={boards.filter((entry) => entry.id !== movingPin.boardId)}
          onMove={handleMovePin}
          onClose={() => setMovingPin(null)}
        />
      )}

      {exportSnapshot && exportSnapshot.id === board?.id && (
        <ExportModal
          board={exportSnapshot}
          onClose={() => setExportSnapshot(null)}
          onExported={(updated, pathStr) => {
            updateActiveBoard(updated.id, (current) => ({ ...current, lastExportPath: pathStr }));
            showToast(`Exported to ${pathStr}`);
          }}
        />
      )}

      {draggingFiles && (
        <div className="drop-overlay">
          <div className="drop-overlay-box">
            <UploadSimple size={38} color="#FAA164" />
            <h2 className="mx-0 mt-3 mb-1 font-heading text-[19px] font-medium">
              Drop onto your Pin-Up Wall
            </h2>
            <p className="m-0 text-ui text-muted">Images, short videos, GIFs, or audio clips</p>
          </div>
        </div>
      )}

      <div role="status">{toast && <div className="toast">{toast}</div>}</div>
    </main>
  );
}
