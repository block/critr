import type { Board, BoardSummary } from '../model.ts';
import React, { useEffect, useRef, useState } from 'react';
import {
  Stop,
  FolderOpen,
  Plus,
  Chat,
  CaretDown,
  Stack,
  ArrowRight,
  Compass
} from './icons.tsx';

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
      <div className="topbar-left">
        <div className="brand-mark">
          <span>Critr</span>
        </div>
      </div>

      <div className="topbar-right">
        {/* Clean Boards Switcher + Creator Popover */}
        <div className="boards-menu-wrap" ref={menuRef}>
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
              style={{
                transform: menuOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                transition: 'transform 220ms cubic-bezier(0.4, 0, 0.2, 1)'
              }}
            />
          </button>

          {menuOpen && (
            <div className="boards-popover" role="menu">
              <div className="boards-popover-label">Your Boards</div>
              <div className="boards-popover-list">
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
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        {b.title || 'Untitled'}
                      </span>
                      {isCurrent && <span className="boards-popover-dot" />}
                    </button>
                  );
                })}
              </div>

              <div className="boards-popover-divider" />

              {creating ? (
                <form className="boards-new-form" onSubmit={handleCreateSubmit}>
                  <input
                    autoFocus
                    className="field-input"
                    style={{ padding: '6px 11px', fontSize: 12.5 }}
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
                <button
                  type="button"
                  className="boards-new-btn"
                  onClick={() => setCreating(true)}
                >
                  <Plus size={18} />
                  <span>New board</span>
                </button>
              )}
            </div>
          )}
        </div>

        <button
          className={`btn btn-sm ${discoverOpen ? 'btn-primary' : 'btn-ghost'}`}
          disabled={!board}
          onClick={onToggleDiscover}
          title="Pull fresh visual references matching your combined direction"
        >
          <Compass size={22} />
          <span>Find More</span>
        </button>

        <button
          className={`btn btn-sm ${drawerOpen ? 'btn-primary' : 'btn-ghost'}`}
          onClick={onToggleDrawer}
          title="Toggle critique timeline"
        >
          <Chat size={22} />
          <span>Notes</span>
        </button>

        {isRecording && (
          <button
            className={`btn btn-sm btn-record ${isRecording ? 'recording' : ''}`}
            disabled={!board}
            onClick={onToggleRecord}
          >
            <Stop size={18} />
            <span>Stop Recording</span>
          </button>
        )}

        <button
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
