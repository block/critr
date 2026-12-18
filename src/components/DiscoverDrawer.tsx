import { type Discovery, type DiscoveryProps, useDiscovery } from '../hooks/useDiscovery.ts';
import DiscoveryResults from './DiscoveryResults.tsx';
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowRight,
  SlidersHorizontal,
  Sparkle,
  X
} from './icons.tsx';

const SOURCE_PRESETS = [
  { id: 'auto', label: 'Auto' },
  { id: 'ui', label: 'UI' },
  { id: 'editorial', label: 'Editorial' },
  { id: 'openverse', label: 'Openverse' }
];

function SearchControls({
  discovery,
  board
}: {
  discovery: Discovery;
  board: DiscoveryProps['board'];
}) {
  const {
    loading,
    handleSteerSubmit,
    extraPrompt,
    setExtraPrompt,
    sourcePreset,
    handlePresetChange,
    anglesOpen,
    setAnglesOpen,
    result,
    angles,
    anglesEdited,
    handleApplyAngles,
    handleResetAngles,
    handleAngleChange
  } = discovery;
  const critiqueCount = (board?.critiques || []).reduce(
    (sum, c) => sum + (c.segments?.length || 0),
    0
  );
  return (
    <>
      {/* Natural steering bar */}
      <form className="discover-steer-form" onSubmit={handleSteerSubmit}>
        <Sparkle size={16} color="var(--studio-accent)" className="shrink-0" />
        <input
          className="discover-steer-input"
          value={extraPrompt}
          onChange={(e) => setExtraPrompt(e.target.value)}
          placeholder="Steer the vibe… e.g. warmer grain, tactile dial"
        />
        <button
          type="submit"
          className="circle-btn circle-btn-dark circle-btn-sm"
          disabled={loading}
          aria-label="Search with steering"
        >
          <ArrowRight size={16} />
        </button>
      </form>

      {/* Curated source preset pills + angle editor toggle */}
      <div className="flex items-center justify-between gap-2">
        <div
          className="flex flex-nowrap items-center gap-[3px]"
          role="tablist"
          aria-label="Reference source"
        >
          {SOURCE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={sourcePreset === p.id}
              className={`discover-preset-pill ${sourcePreset === p.id ? 'active' : ''}`}
              disabled={loading}
              onClick={() => handlePresetChange(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className={`discover-angles-toggle ${anglesOpen ? 'active' : ''}`}
          onClick={() => setAnglesOpen((v) => !v)}
          title="View or edit synthesized search angles"
        >
          <SlidersHorizontal size={15} />
          <span>Angles</span>
        </button>
      </div>

      {/* Combined board direction summary (swatches + synthesized angles preview) */}
      {result && (
        <div className="flex items-center gap-[9px] px-0.5">
          {result.boardSwatches?.length > 0 && (
            <div className="flex items-center gap-[3px]" title="Ranking against your board palette">
              {result.boardSwatches.slice(0, 5).map((hex) => (
                <span
                  key={hex}
                  className="size-[11px] rounded-[50%] border border-solid border-[rgba(44,44,44,0.14)]"
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          )}
          <span className="truncate text-[11.5px] text-muted">
            {critiqueCount > 0
              ? `Combined from ${critiqueCount} critique ${critiqueCount === 1 ? 'note' : 'notes'} & palette`
              : `From "${board.title || 'board'}" & palette`}
          </span>
        </div>
      )}

      {/* Editable synthesized search angles */}
      {anglesOpen && angles.length > 0 && (
        <form
          className="flex flex-col gap-2 rounded-inner border border-solid border-hairline bg-white p-3"
          onSubmit={handleApplyAngles}
        >
          <div className="flex items-center justify-between text-detail font-semibold tracking-[0.04em] text-muted uppercase">
            <span>Synthesized Search Angles</span>
            {anglesEdited && (
              <button type="button" className="discover-link-btn" onClick={handleResetAngles}>
                <ArrowCounterClockwise size={14} />
                <span>Reset</span>
              </button>
            )}
          </div>
          {angles.map((a, idx) => (
            <div key={a.id || idx} className="flex flex-col gap-[3px]">
              <span className="text-detail font-medium text-subtle">{a.label}</span>
              <input
                className="discover-angle-input"
                value={a.query}
                onChange={(e) => handleAngleChange(idx, e.target.value)}
              />
            </div>
          ))}
          <button type="submit" className="btn btn-primary btn-sm mt-1 self-end" disabled={loading}>
            <span>Re-run angles</span>
          </button>
        </form>
      )}
    </>
  );
}

export default function DiscoverDrawer({
  onClose,
  ...props
}: DiscoveryProps & { onClose: () => void }) {
  const discovery = useDiscovery(props);
  const { result, loading, candidates, nextBatch } = discovery;
  return (
    <aside className="discover-drawer" aria-label="Find more visual references">
      <div className="drawer-head">
        <div className="flex items-center gap-2">
          <h3>Find More</h3>
          {result && !loading && (
            <span className="rounded-pill bg-[rgba(44,44,44,0.06)] px-2 py-0.5 font-mono text-detail text-muted">
              {candidates.length} {candidates.length === 1 ? 'hit' : 'hits'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className="circle-btn circle-btn-sm"
            disabled={loading}
            onClick={nextBatch}
            title="Pull a fresh batch"
            aria-label="Pull a fresh batch"
          >
            <ArrowClockwise size={16} className={loading ? 'spin-icon' : ''} />
          </button>
          <button
            type="button"
            className="circle-btn circle-btn-sm"
            onClick={onClose}
            aria-label="Close Find More"
          >
            <X size={18} />
          </button>
        </div>
      </div>
      <SearchControls discovery={discovery} board={props.board} />
      <DiscoveryResults discovery={discovery} />
    </aside>
  );
}
