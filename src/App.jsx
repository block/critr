import React, { useCallback, useEffect, useRef, useState } from 'react';
import { UploadSimple } from './components/icons.jsx';
import * as api from './lib/api.js';
import { extractPaletteFromUrl } from './lib/palette.js';
import { applyBoardEdit } from './lib/boardEdits.js';
import TopBar from './components/TopBar.jsx';
import PinUpWall from './components/PinUpWall.jsx';
import CritiqueBar from './components/CritiqueBar.jsx';
import CritiquePanel from './components/CritiquePanel.jsx';
import DiscoverDrawer from './components/DiscoverDrawer.jsx';
import ExportModal from './components/ExportModal.jsx';
import MovePinDialog from './components/MovePinDialog.jsx';

export default function App() {
  const [boards, setBoards] = useState([]);
  const [board, setBoard] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const [exportSnapshot, setExportSnapshot] = useState(null);
  const [hoveredNoteItemId, setHoveredNoteItemId] = useState(null);
  const [focusedItemId, setFocusedItemId] = useState(null);
  const [liveBoxes, setLiveBoxes] = useState({});
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [toast, setToast] = useState('');
  const [removedPins, setRemovedPins] = useState({});
  const [failedSaves, setFailedSaves] = useState({});
  const [movingPin, setMovingPin] = useState(null);

  const pendingEdits = useRef(new Map());
  const saveQueue = useRef(Promise.resolve());

  // Voice critique recording state
  const [recording, setRecording] = useState(null);
  const isRecording = Boolean(recording);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [failedRecording, setFailedRecording] = useState(null);

  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const startingRecording = useRef(false);
  const recStartRef = useRef(0);
  const timelineRef = useRef([]);
  const saveTimerRef = useRef(null);

  const showToast = useCallback((msg) => {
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
        showToast(`Failed to connect to local studio: ${err.message}`);
      }
    })();
  }, [showToast]);

  const updateActiveBoard = useCallback((id, update) => {
    setBoard((current) => current?.id === id ? update(current) : current);
  }, []);

  const flushBoardEdits = useCallback((id) => {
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
    saveQueue.current = save.catch((error) => showToast(`Could not save board changes: ${error.message}`));
    return save;
  }, [showToast]);

  const persistBoardEdit = useCallback((id, edit) => {
    updateActiveBoard(id, (current) => applyBoardEdit(current, edit));
    const pending = pendingEdits.current.get(id) || [];
    const last = pending.at(-1);
    if (edit.type === 'rename' && last?.type === 'rename') {
      last.title = edit.title;
    } else if (edit.type === 'edit-note' && last?.type === 'edit-note' &&
      last.critiqueId === edit.critiqueId && last.segmentId === edit.segmentId) {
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
  }, [flushBoardEdits, updateActiveBoard]);

  const addItems = useCallback((id, added) => {
    updateActiveBoard(id, (current) => {
      const ids = new Set(current.items.map((item) => item.id));
      return { ...current, items: [...current.items, ...added.filter((item) => !ids.has(item.id))] };
    });
  }, [updateActiveBoard]);

  const addCritique = (id, critique) => {
    updateActiveBoard(id, (current) => current.critiques.some((entry) => entry.id === critique.id)
      ? current
      : { ...current, critiques: [...current.critiques, critique] });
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
      const updates = new Map();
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
  }, [board?.id, board?.items?.length, persistBoardEdit]);

  const recordTimelineEvent = useCallback((ev) => {
    if (!recStartRef.current) return;
    timelineRef.current.push({
      ...ev,
      t: Math.max(0, Date.now() - recStartRef.current)
    });
  }, []);

  // File upload handler (used by drag/drop, + tray, and Cmd+V paste)
  const handleUploadFiles = useCallback(
    (files) => board && files.length && api.trackBoardUpdate(board.id, uploadFiles(files)),
    [board, showToast, addItems]
  );

  async function uploadFiles(files) {
    let added = 0;
    const failures = [];
    for (const file of files) {
      try {
        const res = await api.uploadAssetFile(board.id, file);
        addItems(board.id, [res.item]);
        added += 1;
      } catch (err) {
        failures.push(`${file.name}: ${err.message}`);
      }
    }
    if (failures.length) {
      const more = failures.length > 1 ? ` (+${failures.length - 1} more)` : '';
      showToast(`Added ${added} of ${files.length} files. Could not add ${failures[0]}${more}`);
    } else {
      showToast(`Added ${added} ${added === 1 ? 'item' : 'items'} to Pin-Up Wall`);
    }
  }

  // Global Cmd+V paste support
  useEffect(() => {
    const onPaste = (e) => {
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
        api.trackBoardUpdate(board.id, api.importAssetUrl(board.id, text))
          .then((res) => {
            addItems(board.id, [res.item]);
            showToast('Clipped asset from clipboard URL');
          })
          .catch((err) => showToast(err.message));
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [board, handleUploadFiles, showToast, addItems]);

  // Board management
  const handleSelectBoard = async (id) => {
    try {
      await flushBoardEdits(id);
      const { board: loaded } = await api.getBoard(id);
      setBoard(loaded);
      setExportSnapshot(null);
      setFocusedItemId(null);
      setLiveBoxes({});
    } catch (error) {
      showToast(`Could not load board: ${error.message}`);
    }
  };

  const handleCreateBoard = async (customName) => {
    const name =
      (typeof customName === 'string' && customName.trim()) ||
      `Board ${boards.length + 1}`;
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
      showToast(`Could not load board for export: ${error.message}`);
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
      showToast(`Demo load failed: ${err.message}`);
    } finally {
      setLoadingDemo(false);
    }
  };

  const handleImportUrl = async (url) => {
    if (!board) return false;
    try {
      const res = await api.trackBoardUpdate(board.id, api.importAssetUrl(board.id, url));
      addItems(board.id, [res.item]);
      showToast('Clipped media onto board');
      return true;
    } catch (err) {
      showToast(`Could not clip URL: ${err.message}`);
      return false;
    }
  };

  const clearPinFocus = (itemId) => {
    setFocusedItemId((current) => current === itemId ? null : current);
    setHoveredNoteItemId((current) => current === itemId ? null : current);
    setLiveBoxes((current) => Object.fromEntries(
      Object.entries(current).filter(([id]) => id !== itemId)
    ));
  };

  const handleDeleteItem = (itemId) => {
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
    const id = board.id;
    const removal = removedPins[id];
    persistBoardEdit(id, { type: 'restore-item', ...removal });
    flushBoardEdits(id).then(() => {
      setRemovedPins((current) => current[id] === removal ? { ...current, [id]: null } : current);
    }).catch(() => {});
  };

  const handleMovePin = async (destinationId, operationId) => {
    const { boardId, itemId } = movingPin;
    await flushBoardEdits(boardId);
    await flushBoardEdits(destinationId);
    const { moved } = await api.trackBoardUpdate(boardId, api.moveItem(boardId, itemId, destinationId, operationId));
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

  const handleRenameBoard = (title) => {
    if (!board) return;
    persistBoardEdit(board.id, { type: 'rename', title });
    setBoards((current) => current.map((entry) => entry.id === board.id ? { ...entry, title } : entry));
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
  const handleFocusItem = (item) => {
    setFocusedItemId(item.id);
    if (isRecording) {
      recordTimelineEvent({ type: 'focus', itemId: item.id });
    }
  };

  const handleRegionBox = async (item, box) => {
    setFocusedItemId(item.id);
    setLiveBoxes((prev) => ({ ...prev, [item.id]: box }));
    if (isRecording) {
      recordTimelineEvent({ type: 'region', itemId: item.id, box });
    }
    const regionSwatches = await extractPaletteFromUrl(api.mediaUrl(board.id, item.filename), 4, box);
    if (regionSwatches.length) {
      persistBoardEdit(board.id, { type: 'add-swatches', swatches: regionSwatches });
    }
    showToast(
      isRecording
        ? `Highlighted region on ${item.title}`
        : `Boxed detail on ${item.title} — start Voice Critique to narrate it`
    );
  };

  const handleVideoMoment = (item, mediaTime) => {
    setFocusedItemId(item.id);
    if (isRecording) {
      recordTimelineEvent({ type: 'video_frame', itemId: item.id, mediaTime });
      showToast(`Pinned ${item.title} @ ${mediaTime.toFixed(1)}s`);
    }
  };

  const handleSoundTrigger = (item) => {
    setFocusedItemId(item.id);
    if (isRecording) {
      recordTimelineEvent({ type: 'sound_play', itemId: item.id });
    }
  };

  // Start / Stop Voice Critique Recording
  const startRecording = async () => {
    if (!board || failedRecording || isRecording || isTranscribing || startingRecording.current) return;
    startingRecording.current = true;
    let stream;
    let audioCtx;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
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
        audioCtx.close().catch(() => {});
        stream.getTracks().forEach((t) => t.stop());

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
      stream?.getTracks().forEach((track) => track.stop());
      showToast(`Mic permission needed (${err.message}) — or use the note icon below.`);
    } finally {
      startingRecording.current = false;
    }
  };

  const retryRecording = async (draft) => {
    setIsTranscribing(true);
    await api.trackBoardUpdate(draft.boardId, submitRecording(draft));
  };

  async function submitRecording(draft) {
    try {
      const reader = new FileReader();
      const dataUrl = await new Promise((resolve, reject) => {
        reader.onload = () => resolve(reader.result);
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
      showToast(`Transcription error: ${err.message}`);
    } finally {
      setIsTranscribing(false);
    }
  }

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const handleSubmitTypedNote = async (text) => {
    if (!board || isTranscribing) return false;
    setIsTranscribing(true);
    try {
      const timeline = focusedItemId
        ? [
            {
              t: 0,
              type: liveBoxes[focusedItemId] ? 'region' : 'focus',
              itemId: focusedItemId,
              box: liveBoxes[focusedItemId] || null
            }
          ]
        : [];
      const res = await api.trackBoardUpdate(board.id, api.submitCritique(board.id, { text, timeline }));
      addCritique(board.id, res.critique);
      setLiveBoxes({});
      setDiscoverOpen(false);
      setDrawerOpen(true);
      showToast('Critique note bound to board');
      return true;
    } catch (err) {
      showToast(`Could not save note: ${err.message}`);
      return false;
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleUpdateSegment = (critId, segId, patch) => {
    if (!board) return;
    persistBoardEdit(board.id, { type: 'edit-note', critiqueId: critId, segmentId: segId, changes: patch });
  };

  const handleDeleteSegment = (critId, segId) => {
    if (!board) return;
    setHoveredNoteItemId(null);
    persistBoardEdit(board.id, { type: 'delete-note', critiqueId: critId, segmentId: segId });
  };

  const focusedItem = board?.items?.find((i) => i.id === focusedItemId) || null;

  return (
    <div
      className="app-canvas"
      onDragOver={(e) => {
        e.preventDefault();
        if (e.dataTransfer.types?.includes('Files')) setDraggingFiles(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return;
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

      <div className="studio-body">
        {board && (
          <div className="workspace-shell">
            <PinUpWall
              board={board}
              focusedItemId={isRecording ? focusedItemId : hoveredNoteItemId ?? focusedItemId}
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
              onMoveItem={boards.length > 1 && !isRecording && !isTranscribing
                ? (itemId) => setMovingPin({ boardId: board.id, itemId }) : null}
              canUndo={Boolean(removedPins[board.id])}
              onUndo={handleUndoRemove}
              onDismissUndo={() => setRemovedPins((current) => ({ ...current, [board.id]: null }))}
              saveFailed={Boolean(failedSaves[board.id])}
              onRetrySave={() => flushBoardEdits(board.id).catch(() => {})}
              loadingDemo={loadingDemo}
            />

            {drawerOpen && (
              <CritiquePanel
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
                if (failedRecording.boardId === board.id) retryRecording(failedRecording);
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
            <h2
              style={{
                margin: '12px 0 4px',
                fontFamily: 'var(--font-heading)',
                fontWeight: 500,
                fontSize: 19
              }}
            >
              Drop onto your Pin-Up Wall
            </h2>
            <p style={{ margin: 0, color: '#777777', fontSize: 13 }}>
              Images, short videos, GIFs, or audio clips
            </p>
          </div>
        </div>
      )}

      <div role="status">{toast && <div className="toast">{toast}</div>}</div>
    </div>
  );
}
