import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { Board, BoardSummary } from '../model.ts';
import { ArrowRight, CaretDown, Chat, Compass, FolderOpen, Plus, Stack, Stop } from './icons.tsx';

function focusBoardName(input: HTMLInputElement | null) {
  input?.focus();
}

interface TopBarProps {
  boards: BoardSummary[];
  board: Board | null;
  drawerOpen: boolean;
  discoverOpen: boolean;
  onToggleDrawer: () => void;
  onToggleDiscover: () => void;
  onSelectBoard: (id: string) => void;
  onCreateBoard: (title: string) => Promise<void>;
  isRecording: boolean;
  isTranscribing: boolean;
  onToggleRecord: () => void;
  onOpenExport: () => void;
}

export default function TopBar({
  boards,
  board,
  drawerOpen,
  discoverOpen,
  onToggleDrawer,
  onToggleDiscover,
  onSelectBoard,
  onCreateBoard,
  isRecording,
  isTranscribing,
  onToggleRecord,
  onOpenExport
}: TopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && e.target instanceof Node && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
        setCreating(false);
        setNewName('');
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setCreating(false);
        setNewName('');
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    await onCreateBoard(trimmed);
    setNewName('');
    setCreating(false);
    setMenuOpen(false);
  };

  return (
    <header className="topbar">
      <div className="flex items-center gap-3">
        <div className="mr-2 inline-flex items-center gap-2 font-heading text-[16px] font-bold tracking-tight text-ink">
          <span>Critr</span>
        </div>
      </div>

      <div className="topbar-right flex items-center gap-3 compact:flex-wrap compact:gap-1">
        {/* Clean Boards Switcher + Creator Popover */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            className={`btn btn-sm ${menuOpen ? 'btn-primary' : 'btn-ghost'}`}
            disabled={isRecording || isTranscribing}
            onClick={() => {
              setMenuOpen((v) => !v);
              setCreating(false);
            }}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
          >
            <Stack size={22} />
            <span>Boards</span>
            <CaretDown
              size={15}
              className="transition-[transform] duration-[220ms] ease-calm"
              style={{ transform: menuOpen ? 'rotate(180deg)' : 'rotate(0deg)' }}
            />
          </button>

          {menuOpen && (
            <div className="boards-popover" role="menu">
              <div className="px-2.5 py-1 font-mono text-[10px] font-semibold tracking-[0.08em] text-subtle uppercase">
                Your Boards
              </div>
              <div className="flex max-h-[220px] flex-col gap-0.5 overflow-y-auto">
                {boards.map((b) => {
                  const isCurrent = b.id === board?.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      className={`boards-popover-item ${isCurrent ? 'active' : ''}`}
                      onClick={() => {
                        onSelectBoard(b.id);
                        setMenuOpen(false);
                      }}
                    >
                      <span className="truncate">{b.title || 'Untitled'}</span>
                      {isCurrent && <span className="size-1.5 shrink-0 rounded-[50%] bg-accent" />}
                    </button>
                  );
                })}
              </div>

              <div className="mx-1.5 my-1 h-px bg-hairline" />

              {creating ? (
                <form className="flex items-center gap-1.5 p-0.5" onSubmit={handleCreateSubmit}>
                  <input
                    ref={focusBoardName}
                    className="field-input px-[11px] py-1.5 text-control"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Board name…"
                  />
                  <button
                    type="submit"
                    className="circle-btn circle-btn-dark circle-btn-sm"
                    disabled={!newName.trim()}
                    aria-label="Create board"
                  >
                    <ArrowRight size={16} />
                  </button>
                </form>
              ) : (
                <button type="button" className="boards-new-btn" onClick={() => setCreating(true)}>
                  <Plus size={18} />
                  <span>New board</span>
                </button>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          className={`btn btn-sm ${discoverOpen ? 'btn-primary' : 'btn-ghost'}`}
          disabled={!board}
          onClick={onToggleDiscover}
          title="Pull fresh visual references matching your combined direction"
        >
          <Compass size={22} />
          <span>Find More</span>
        </button>

        <button
          type="button"
          className={`btn btn-sm ${drawerOpen ? 'btn-primary' : 'btn-ghost'}`}
          onClick={onToggleDrawer}
          title="Toggle critique timeline"
        >
          <Chat size={22} />
          <span>Notes</span>
        </button>

        {isRecording && (
          <button
            type="button"
            className={`btn btn-sm btn-record ${isRecording ? 'recording' : ''}`}
            disabled={!board}
            onClick={onToggleRecord}
          >
            <Stop size={18} />
            <span>Stop Recording</span>
          </button>
        )}

        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={!board}
          onClick={onOpenExport}
        >
          <FolderOpen size={22} />
          <span>Export</span>
        </button>
      </div>
    </header>
  );
}
