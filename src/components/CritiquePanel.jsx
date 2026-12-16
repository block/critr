import React from 'react';
import { X, Trash2, FolderOutput, Compass } from 'lucide-react';

function fmtMs(ms = 0) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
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
}) {
  React.useEffect(() => () => onHoverItemId(null), [board.id, onHoverItemId]);

  const itemById = new Map((board?.items || []).map((i) => [i.id, i]));
  const critiques = board?.critiques || [];

  const cycleStance = (cur) => (cur === 'keep' ? 'avoid' : cur === 'avoid' ? 'note' : 'keep');

  return (
    <aside className="critique-drawer">
      <div className="drawer-head">
        <h3>Critique Timeline</h3>
        <button className="circle-btn circle-btn-sm" onClick={onClose} aria-label="Close notes">
          <X size={14} strokeWidth={1.6} />
        </button>
      </div>

      {critiques.length === 0 ? (
        <div
          style={{
            color: 'var(--studio-muted)',
            fontSize: 13,
            lineHeight: 1.6,
            padding: '12px 2px'
          }}
        >
          No voice critiques yet. Tap <strong>Record Critique</strong> below and walk through your
          references out loud—every remark binds automatically to the image, highlight box, video
          moment, or sound you were engaging with.
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn btn-sm"
              style={{ flex: 1 }}
              onClick={onOpenDiscover}
              title="Pull fresh visual references matching what you liked"
            >
              <Compass size={13} />
              <span>Find More</span>
            </button>
            <button className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={onOpenExport}>
              <FolderOutput size={13} />
              <span>Export</span>
            </button>
          </div>

          {[...critiques].reverse().map((crit) => (
            <div key={crit.id} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 11.5, color: 'var(--studio-muted)', fontWeight: 500 }}>
                {crit.title} · {crit.segments?.length || 0} notes
              </div>

              {(crit.segments || []).map((seg) => {
                const refItem = seg.itemId ? itemById.get(seg.itemId) : null;
                return (
                  <div
                    key={seg.id}
                    className="seg-card"
                    onMouseEnter={() => onHoverItemId(refItem?.id ?? null)}
                    onMouseLeave={() => onHoverItemId(null)}
                    onClick={() => refItem && onFocusItemId(refItem.id)}
                  >
                    <div className="seg-card-top">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <button
                          className={`stance-pill ${seg.stance}`}
                          title="Click to switch Do / Don’t / Note"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateSegment(crit.id, seg.id, { stance: cycleStance(seg.stance) });
                          }}
                        >
                          {seg.stance === 'keep' ? 'Do' : seg.stance === 'avoid' ? 'Don’t' : 'Note'}
                        </button>
                        <span
                          style={{
                            fontFamily: 'var(--font-mono)',
                            color: 'var(--studio-subtle)',
                            fontSize: 10.5
                          }}
                        >
                          {fmtMs(seg.startMs)}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span
                          style={{
                            color: 'var(--studio-muted)',
                            maxWidth: 130,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          {refItem ? refItem.title : 'Board'}
                          {seg.box ? ' · Crop' : ''}
                          {typeof seg.mediaTime === 'number'
                            ? ` · @${seg.mediaTime.toFixed(1)}s`
                            : ''}
                        </span>
                        <button
                          className="btn btn-ghost btn-sm icon-btn"
                          style={{ width: 22, height: 22, padding: 0 }}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteSegment(crit.id, seg.id);
                          }}
                          aria-label="Delete note"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>

                    <textarea
                      className="seg-textarea"
                      rows={Math.max(2, Math.ceil((seg.text?.length || 20) / 38))}
                      value={seg.text}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => onUpdateSegment(crit.id, seg.id, { text: e.target.value })}
                    />
                  </div>
                );
              })}
            </div>
          ))}
        </>
      )}
    </aside>
  );
}
