import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import * as api from './lib/api.js';
import { extractPaletteFromUrl } from './lib/palette.js';
import { applyBoardEdit } from './lib/boardEdits.js';
import TopBar from './components/TopBar.jsx';
import PinUpWall from './components/PinUpWall.jsx';
import CritiqueBar from './components/CritiqueBar.jsx';
import CritiquePanel from './components/CritiquePanel.jsx';
import DiscoverDrawer from './components/DiscoverDrawer.jsx';
import ExportModal from './components/ExportModal.jsx';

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

  const pendingEdits = useRef(new Map());
  const saveQueue = useRef(Promise.resolve());

  // Voice critique recording state
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [micLevel, setMicLevel] = useState(0);

  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const streamRef = useRef(null);
  const recStartRef = useRef(0);
  const timelineRef = useRef([]);
  const timerRef = useRef(null);
  const analyserRafRef = useRef(null);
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
      } catch (error) {
        pendingEdits.current.set(id, [...edits, ...(pendingEdits.current.get(id) || [])]);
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
    for (const file of files) {
      try {
        const res = await api.uploadAssetFile(board.id, file);
        addItems(board.id, [res.item]);
      } catch (err) {
        showToast(`Upload error: ${err.message}`);
      }
    }
    showToast(`Added ${files.length} ${files.length === 1 ? 'item' : 'items'} to Pin-Up Wall`);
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
    if (!board) return;
    try {
      const res = await api.trackBoardUpdate(board.id, api.importAssetUrl(board.id, url));
      addItems(board.id, [res.item]);
      showToast('Clipped media onto board');
    } catch (err) {
      showToast(`Could not clip URL: ${err.message}`);
    }
  };

  const handleDeleteItem = (itemId) => {
    if (!board) return;
    persistBoardEdit(board.id, { type: 'delete-item', itemId });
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
    if (!board || isRecording || isTranscribing) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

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
      setElapsedSec(0);

      if (focusedItemId) {
        timelineRef.current.push({ t: 0, type: 'focus', itemId: focusedItemId });
      }

      const AC = window.AudioContext || window.webkitAudioContext;
      const audioCtx = new AC();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const dataArr = new Uint8Array(analyser.frequencyBinCount);
      const tickMeter = () => {
        analyser.getByteFrequencyData(dataArr);
        const avg = dataArr.reduce((a, b) => a + b, 0) / dataArr.length;
        setMicLevel(Math.min(1, avg / 90));
        analyserRafRef.current = requestAnimationFrame(tickMeter);
      };
      tickMeter();

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        cancelAnimationFrame(analyserRafRef.current);
        clearInterval(timerRef.current);
        audioCtx.close().catch(() => {});
        stream.getTracks().forEach((t) => t.stop());

        const durationMs = Date.now() - recStartRef.current;
        recStartRef.current = 0;
        setIsRecording(false);
        setMicLevel(0);

        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 200) {
          showToast('Recording was too short—try speaking for a couple seconds.');
          return;
        }

        await api.trackBoardUpdate(board.id, submitRecording(blob, durationMs));
      };

      async function submitRecording(blob, durationMs) {
        setIsTranscribing(true);
        try {
          const reader = new FileReader();
          const dataUrl = await new Promise((resolve, reject) => {
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });

          const res = await api.submitCritique(board.id, {
            audioBase64: dataUrl,
            mimeType: blob.type,
            durationMs,
            timeline: timelineRef.current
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
          addCritique(board.id, res.critique);
          if (praisedSwatches.length) {
            persistBoardEdit(board.id, { type: 'add-swatches', swatches: praisedSwatches });
          }
          setLiveBoxes({});
          setDiscoverOpen(false);
          setDrawerOpen(true);
          const n = res.critique.segments.length;
          showToast(`Bound ${n} voice ${n === 1 ? 'note' : 'notes'} to board`);
        } catch (err) {
          showToast(`Transcription error: ${err.message}`);
        } finally {
          setIsTranscribing(false);
        }
      }

      recorder.start(250);
      setIsRecording(true);
      timerRef.current = setInterval(() => {
        setElapsedSec(Math.floor((Date.now() - recStartRef.current) / 1000));
      }, 250);
    } catch (err) {
      showToast(`Mic permission needed (${err.message}) — or use the note icon below.`);
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const handleSubmitTypedNote = async (text) => {
    if (!board) return;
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
      setDrawerOpen(true);
      showToast('Critique note bound to board');
    } catch (err) {
      showToast(err.message);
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
              isRecording={isRecording}
              isTranscribing={isTranscribing}
              elapsedSec={elapsedSec}
              micLevel={micLevel}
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
            <Upload size={32} color="#FAA164" strokeWidth={1.6} />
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

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
