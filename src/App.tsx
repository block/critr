import { type ReactNode, useCallback, useState } from 'react';
import CritiqueBar from './components/CritiqueBar.tsx';
import CritiquePanel from './components/CritiquePanel.tsx';
import DiscoverDrawer from './components/DiscoverDrawer.tsx';
import ExportModal from './components/ExportModal.tsx';
import { UploadSimple } from './components/icons.tsx';
import MovePinDialog from './components/MovePinDialog.tsx';
import PinUpWall from './components/PinUpWall.tsx';
import TopBar from './components/TopBar.tsx';
import { type Boards, useBoards } from './hooks/useBoards.ts';
import { useCritiques } from './hooks/useCritiques.ts';
import { useMedia } from './hooks/useMedia.ts';
import { type PinFocus, pinInteractions, usePinFocus } from './hooks/usePinFocus.ts';
import { usePins } from './hooks/usePins.ts';
import type { Board } from './model.ts';

function Canvas({
  children,
  handleUploadFiles
}: {
  children: ReactNode;
  handleUploadFiles: (files: File[]) => void;
}) {
  const [draggingFiles, setDraggingFiles] = useState(false);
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
      {children}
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
    </main>
  );
}

function useDrawers({ board, flushBoardEdits }: Boards) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const openDiscover = async () => {
    try {
      if (board) await flushBoardEdits(board.id);
      setDrawerOpen(false);
      setDiscoverOpen(true);
    } catch {
      // The save failure is shown by flushBoardEdits. Keep the current drawer open.
    }
  };
  function openNotes() {
    setDiscoverOpen(false);
    setDrawerOpen(true);
  }
  return { drawerOpen, setDrawerOpen, discoverOpen, setDiscoverOpen, openDiscover, openNotes };
}

interface WorkspaceProps {
  board: Board;
  workspace: Boards;
  media: ReturnType<typeof useMedia>;
  focus: PinFocus;
  pins: ReturnType<typeof usePins>;
  critique: ReturnType<typeof useCritiques>;
  drawers: ReturnType<typeof useDrawers>;
  showToast: (message: string) => void;
}

function Workspace({
  board,
  workspace,
  media,
  focus,
  pins,
  critique,
  drawers,
  showToast
}: WorkspaceProps) {
  const { boards, handleRenameBoard, failedSaves, flushBoardEdits } = workspace;
  const { handleUploadFiles, handleLoadDemo, loadingDemo, handleImportUrl, addItems } = media;
  const { focusedItemId, hoveredNoteItemId, liveBoxes, setHoveredNoteItemId, setFocusedItemId } =
    focus;
  const { handleDeleteItem, setMovingPin, removedPins, setRemovedPins, handleUndoRemove } = pins;
  const {
    isRecording,
    isTranscribing,
    handleUpdateSegment,
    handleDeleteSegment,
    recording,
    failedRecording,
    retryRecording,
    setFailedRecording,
    startRecording,
    stopRecording,
    handleSubmitTypedNote
  } = critique;
  const { drawerOpen, discoverOpen, setDrawerOpen, setDiscoverOpen, openDiscover } = drawers;
  const focusedItem = board?.items?.find((i) => i.id === focusedItemId) || null;
  return (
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
        {...pinInteractions(workspace, focus, critique, showToast)}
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
          onOpenExport={() => workspace.handleOpenExport(isRecording)}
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
  );
}

export default function App() {
  const [toast, setToast] = useState('');
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 3200);
  }, []);
  const focus = usePinFocus();
  const workspace = useBoards(showToast, focus.resetFocus);
  const {
    board,
    boards,
    handleCreateBoard,
    handleSelectBoard,
    exportSnapshot,
    setExportSnapshot,
    updateActiveBoard
  } = workspace;
  const media = useMedia(workspace, showToast);
  const pins = usePins(workspace, focus, showToast);
  const { movingPin, setMovingPin, handleMovePin } = pins;
  const drawers = useDrawers(workspace);
  const { drawerOpen, discoverOpen, setDrawerOpen, setDiscoverOpen, openDiscover } = drawers;
  const critique = useCritiques(workspace, focus, drawers.openNotes, showToast);
  const { isRecording, isTranscribing, startRecording, stopRecording } = critique;
  return (
    <Canvas handleUploadFiles={media.handleUploadFiles}>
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
        onOpenExport={() => workspace.handleOpenExport(isRecording)}
      />

      <div className="relative z-2 flex min-h-[calc(100vh-68px)]">
        {board && (
          <Workspace
            board={board}
            workspace={workspace}
            focus={focus}
            pins={pins}
            media={media}
            drawers={drawers}
            critique={critique}
            showToast={showToast}
          />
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
      <div role="status">{toast && <div className="toast">{toast}</div>}</div>
    </Canvas>
  );
}
