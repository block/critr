import React from 'react';
import type { Board, NoteChanges, Stance } from '../model.ts';
import { Compass, FolderOpen, Trash, X } from './icons.tsx';

function fmtMs(ms = 0) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

interface CritiquePanelProps {
  board: Board;
  onClose: () => void;
  onFocusItemId: (id: string) => void;
  onHoverItemId: (id: string | null) => void;
  onUpdateSegment: (critique: string, segment: string, changes: NoteChanges) => void;
  onDeleteSegment: (critique: string, segment: string) => void;
  onOpenExport: () => void;
  onOpenDiscover: () => void;
}

export default function CritiquePanel({
  board,
  onClose,
  onFocusItemId,
  onHoverItemId,
  onUpdateSegment,
  onDeleteSegment,
  onOpenExport,
  onOpenDiscover
}: CritiquePanelProps) {
  React.useEffect(() => () => onHoverItemId(null), [onHoverItemId]);

  const itemById = new Map((board?.items || []).map((i) => [i.id, i]));
  const critiques = board?.critiques || [];

  const cycleStance = (cur: Stance): Stance =>
    cur === 'keep' ? 'avoid' : cur === 'avoid' ? 'note' : 'keep';

  return (
    <aside className="critique-drawer">
      <div className="drawer-head">
        <h3>Critique Timeline</h3>
        <button
          type="button"
          className="circle-btn circle-btn-sm"
          onClick={onClose}
          aria-label="Close notes"
        >
          <X size={18} />
        </button>
      </div>

      {critiques.length === 0 ? (
        <div className="px-0.5 py-3 text-ui leading-[1.6] text-muted">
          No critique notes yet. Select <strong>Record Critique</strong> to talk through your
          references, or select the keyboard icon to type a note.
        </div>
      ) : (
        <>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-sm flex-1"
              onClick={onOpenDiscover}
              title="Pull fresh visual references matching what you liked"
            >
              <Compass size={16} />
              <span>Find More</span>
            </button>
            <button type="button" className="btn btn-primary btn-sm flex-1" onClick={onOpenExport}>
              <FolderOpen size={16} />
              <span>Export</span>
            </button>
          </div>

          {[...critiques].reverse().map((crit) => (
            <div key={crit.id} className="flex flex-col gap-2">
              <div className="text-[11.5px] font-medium text-muted">
                {crit.title} · {crit.segments?.length || 0} notes
              </div>

              {(crit.segments || []).map((seg) => {
                const refItem = seg.itemId ? itemById.get(seg.itemId) : null;
                const { mediaTime } = seg;
                const hasMediaTime = typeof mediaTime === 'number';
                return (
                  <article
                    key={seg.id}
                    className="seg-card relative"
                    onMouseEnter={() => onHoverItemId(refItem?.id ?? null)}
                    onMouseLeave={() => onHoverItemId(null)}
                  >
                    {refItem && (
                      <button
                        type="button"
                        aria-label={`Select ${refItem.title}`}
                        className="absolute inset-0 w-full cursor-pointer rounded-inner border-none bg-transparent p-0"
                        onClick={() => onFocusItemId(refItem.id)}
                      />
                    )}
                    <div className="flex items-center justify-between gap-1.5 text-[11px]">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          className={`relative stance-pill ${seg.stance}`}
                          title="Click to switch Do / Don’t / Note"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateSegment(crit.id, seg.id, { stance: cycleStance(seg.stance) });
                          }}
                        >
                          {seg.stance === 'keep' ? 'Do' : seg.stance === 'avoid' ? 'Don’t' : 'Note'}
                        </button>
                        <span className="font-mono text-detail text-subtle">
                          {fmtMs(seg.startMs)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {(seg.box || hasMediaTime) && (
                          <span className="whitespace-nowrap text-muted">
                            {seg.box && 'Crop'}
                            {seg.box && hasMediaTime && ' · '}
                            {hasMediaTime && `@${mediaTime.toFixed(1)}s`}
                          </span>
                        )}
                        <button
                          type="button"
                          className="relative btn btn-ghost btn-sm icon-btn size-[22px] p-0"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteSegment(crit.id, seg.id);
                          }}
                          aria-label="Delete note"
                        >
                          <Trash size={14} />
                        </button>
                      </div>
                    </div>

                    <textarea
                      className="seg-textarea relative"
                      aria-label="Edit critique note"
                      rows={Math.max(2, Math.ceil((seg.text?.length || 20) / 38))}
                      value={seg.text}
                      onChange={(e) => onUpdateSegment(crit.id, seg.id, { text: e.target.value })}
                    />
                  </article>
                );
              })}
            </div>
          ))}
        </>
      )}
    </aside>
  );
}
