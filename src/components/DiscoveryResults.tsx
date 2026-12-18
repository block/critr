import type { Candidate } from '../discovery.ts';
import type { Discovery } from '../hooks/useDiscovery.ts';
import { ArrowClockwise, ArrowSquareOut, Check, FilmStrip, Plus, X } from './icons.tsx';

function CandidateCard({ cand, discovery }: { cand: Candidate; discovery: Discovery }) {
  const { pinningIds, pinnedIds, handlePass, handlePin } = discovery;
  const isPinning = pinningIds.has(cand.id);
  const isPinned = pinnedIds.has(cand.id);
  return (
    <article className={`discover-card ${isPinned ? 'is-pinned' : ''}`}>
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
}

export default function DiscoveryResults({ discovery }: { discovery: Discovery }) {
  const { loading, error, result, candidates, nextBatch, runDiscover, refresh } = discovery;
  return (
    <>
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
            {candidates.map((cand) => (
              <CandidateCard key={cand.id} cand={cand} discovery={discovery} />
            ))}
          </div>

          <button type="button" className="btn btn-sm w-full justify-center" onClick={nextBatch}>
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
          <button type="button" className="btn btn-primary btn-sm" onClick={refresh}>
            <ArrowClockwise size={15} />
            <span>Refresh ideas</span>
          </button>
        </div>
      )}
    </>
  );
}
