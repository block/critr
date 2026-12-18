import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Angle, Candidate, DiscoveryResult } from '../discovery.ts';
import * as api from '../lib/api.ts';
import { type Board, errorMessage, type Item } from '../model.ts';
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowRight,
  ArrowSquareOut,
  Check,
  FilmStrip,
  Plus,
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

interface DiscoverDrawerProps {
  board: Board;
  onClose: () => void;
  onPinnedItem: (id: string, item: Item) => void;
  showToast: (message: string) => void;
}

export default function DiscoverDrawer({
  board,
  onClose,
  onPinnedItem,
  showToast
}: DiscoverDrawerProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<DiscoveryResult | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [angles, setAngles] = useState<Angle[]>([]);
  const [anglesOpen, setAnglesOpen] = useState(false);
  const [anglesEdited, setAnglesEdited] = useState(false);
  const [sourcePreset, setSourcePreset] = useState('auto');
  const [extraPrompt, setExtraPrompt] = useState('');
  const [pinningIds, setPinningIds] = useState(() => new Set<string>());
  const [pinnedIds, setPinnedIds] = useState(() => new Set<string>());

  const seenUrlsRef = useRef(new Set<string>());
  const passedNotesRef = useRef<string[]>([]);
  const lastBoardIdRef = useRef<string | null>(null);

  const runDiscover = useCallback(
    async ({
      preset = sourcePreset,
      steer = extraPrompt,
      customAngles = null,
      freshBatch = false
    }: {
      preset?: string;
      steer?: string;
      customAngles?: Angle[] | null;
      freshBatch?: boolean;
    } = {}) => {
      if (!board?.id) return;
      setLoading(true);
      setError('');
      try {
        const excludeUrls = freshBatch ? Array.from(seenUrlsRef.current) : [];
        const data = await api.discoverBoardReferences(board.id, {
          sourcePreset: preset,
          extraPrompt: steer.trim(),
          customAngles,
          excludeUrls,
          passedNotes: passedNotesRef.current.slice(-8),
          limit: 12
        });
        setResult(data);
        setAngles(data.angles || []);
        setCandidates(data.candidates || []);
        for (const c of data.candidates || []) {
          if (c.image) seenUrlsRef.current.add(c.image);
          if (c.sourceUrl) seenUrlsRef.current.add(c.sourceUrl);
        }
      } catch (err) {
        setError(errorMessage(err) || 'Discovery failed');
      } finally {
        setLoading(false);
      }
    },
    [board?.id, sourcePreset, extraPrompt]
  );

  // Auto-run when opened or when active board changes
  useEffect(() => {
    if (!board?.id) return;
    if (lastBoardIdRef.current !== board.id) {
      lastBoardIdRef.current = board.id;
      seenUrlsRef.current = new Set<string>();
      passedNotesRef.current = [];
      setPinnedIds(new Set<string>());
      setAnglesEdited(false);
      setExtraPrompt('');
      setSourcePreset('auto');
      runDiscover({ preset: 'auto', steer: '', customAngles: null, freshBatch: false });
    }
  }, [board?.id, runDiscover]);

  const handleSteerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAnglesEdited(false);
    runDiscover({
      preset: sourcePreset,
      steer: extraPrompt,
      customAngles: null,
      freshBatch: false
    });
  };

  const handlePresetChange = (presetId: string) => {
    setSourcePreset(presetId);
    runDiscover({
      preset: presetId,
      steer: extraPrompt,
      customAngles: anglesEdited ? angles : null,
      freshBatch: false
    });
  };

  const handleAngleChange = (idx: number, nextQuery: string) => {
    setAnglesEdited(true);
    setAngles((prev) => prev.map((a, i) => (i === idx ? { ...a, query: nextQuery } : a)));
  };

  const handleApplyAngles = (e: React.FormEvent) => {
    e.preventDefault();
    runDiscover({
      preset: sourcePreset,
      steer: extraPrompt,
      customAngles: angles,
      freshBatch: false
    });
  };

  const handleResetAngles = () => {
    setAnglesEdited(false);
    runDiscover({
      preset: sourcePreset,
      steer: extraPrompt,
      customAngles: null,
      freshBatch: false
    });
  };

  const handlePin = async (cand: Candidate) => {
    if (!board?.id || pinningIds.has(cand.id) || pinnedIds.has(cand.id)) return;
    setPinningIds((prev) => new Set(prev).add(cand.id));
    try {
      const targetUrl = cand.mediaUrl || cand.image;
      const pin = api.importAssetUrl(board.id, targetUrl, cand.title || 'Discovered ref', {
        fallbackUrl: cand.thumbnail || cand.image,
        sourcePageUrl: cand.sourceUrl,
        swatches: cand.swatches || []
      });
      const res = await api.trackBoardUpdate(board.id, pin);
      setPinnedIds((prev) => new Set(prev).add(cand.id));
      onPinnedItem(board.id, res.item);
      showToast(`Pinned from ${cand.sourceName || 'Discover'}`);
    } catch (err) {
      showToast(`Could not pin: ${errorMessage(err)}`);
    } finally {
      setPinningIds((prev) => {
        const next = new Set(prev);
        next.delete(cand.id);
        return next;
      });
    }
  };

  const handlePass = (cand: Candidate) => {
    if (cand.image) seenUrlsRef.current.add(cand.image);
    if (cand.sourceUrl) seenUrlsRef.current.add(cand.sourceUrl);
    if (cand.matchedConcepts?.length) {
      passedNotesRef.current.push(cand.matchedConcepts[0]);
    }
    setCandidates((prev) => prev.filter((c) => c.id !== cand.id));
  };

  const critiqueCount = (board?.critiques || []).reduce(
    (sum, c) => sum + (c.segments?.length || 0),
    0
  );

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
            onClick={() =>
              runDiscover({
                preset: sourcePreset,
                steer: extraPrompt,
                customAngles: anglesEdited ? angles : null,
                freshBatch: true
              })
            }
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

      {/* Error state */}
      {error && (
        <div className="flex flex-col items-center gap-2.5 rounded-inner border border-solid border-hairline bg-white px-3.5 py-[18px] text-center text-control text-muted">
          <p className="m-0 text-avoid">{error}</p>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => runDiscover({ freshBatch: false })}
          >
            Try again
          </button>
        </div>
      )}

      {/* Loading skeleton */}
      {loading && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2 p-0.5 text-caption text-muted">
            <span className="rec-dot" />
            <span>Synthesizing angles & palette-ranking references…</span>
          </div>
          <div className="columns-2 gap-x-[11px]">
            {Array.from({ length: 6 }, (_, slot) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: The loading skeleton has six fixed positions and no data identity.
              <div key={slot} className="discover-skeleton h-[156px] even:h-[196px]" />
            ))}
          </div>
        </div>
      )}

      {/* Results masonry grid */}
      {!loading && !error && candidates.length > 0 && (
        <>
          <div className="columns-2 gap-x-[11px]">
            {candidates.map((cand) => {
              const isPinning = pinningIds.has(cand.id);
              const isPinned = pinnedIds.has(cand.id);
              return (
                <article key={cand.id} className={`discover-card ${isPinned ? 'is-pinned' : ''}`}>
                  <div className="discover-card-media">
                    <img
                      src={cand.thumbnail || cand.image}
                      alt={cand.title || 'Discovered reference'}
                      loading="lazy"
                      onError={(e) => {
                        if (cand.image && e.currentTarget.src !== cand.image) {
                          e.currentTarget.src = cand.image;
                        }
                      }}
                    />

                    {cand.kind === 'video' && (
                      <span className="discover-kind-badge">
                        <FilmStrip size={14} />
                        <span>Motion</span>
                      </span>
                    )}

                    <div className="discover-card-overlay">
                      <button
                        type="button"
                        className={`discover-pin-btn ${isPinned ? 'pinned' : ''}`}
                        disabled={isPinning || isPinned}
                        onClick={() => handlePin(cand)}
                      >
                        {isPinned ? (
                          <>
                            <Check size={15} />
                            <span>Pinned</span>
                          </>
                        ) : (
                          <>
                            <Plus size={15} />
                            <span>{isPinning ? 'Pinning…' : 'Pin'}</span>
                          </>
                        )}
                      </button>

                      {!isPinned && (
                        <button
                          type="button"
                          className="discover-pass-btn"
                          onClick={() => handlePass(cand)}
                          title="Pass — steer away from this look"
                          aria-label="Pass"
                        >
                          <X size={15} />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5 px-[9px] py-2">
                    <div className="discover-card-reason" title={cand.title}>
                      {cand.reason}
                    </div>
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-[3px]">
                        {(cand.swatches || []).slice(0, 3).map((hex) => (
                          <span
                            key={hex}
                            className="size-[9px] rounded-[50%] border border-solid border-[rgba(44,44,44,0.12)]"
                            style={{ backgroundColor: hex }}
                            title={hex}
                          />
                        ))}
                      </div>
                      <a
                        className="discover-source-link"
                        href={cand.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Open on ${cand.sourceName}`}
                      >
                        <span>{cand.sourceName}</span>
                        <ArrowSquareOut size={14} />
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          <button
            type="button"
            className="btn btn-sm w-full justify-center"
            onClick={() =>
              runDiscover({
                preset: sourcePreset,
                steer: extraPrompt,
                customAngles: anglesEdited ? angles : null,
                freshBatch: true
              })
            }
          >
            <ArrowClockwise size={15} />
            <span>Pull fresh batch</span>
          </button>
        </>
      )}

      {/* Empty state after passing everything or no matches */}
      {!loading && !error && result && candidates.length === 0 && (
        <div className="flex flex-col items-center gap-2.5 rounded-inner border border-solid border-hairline bg-white px-3.5 py-[18px] text-center text-control text-muted">
          <p className="m-0">
            No fresh hits left in this batch. Try pulling another batch or steering with a few
            keywords above.
          </p>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              seenUrlsRef.current = new Set<string>();
              runDiscover({
                preset: sourcePreset,
                steer: extraPrompt,
                customAngles: null,
                freshBatch: false
              });
            }}
          >
            <ArrowClockwise size={15} />
            <span>Refresh ideas</span>
          </button>
        </div>
      )}
    </aside>
  );
}
