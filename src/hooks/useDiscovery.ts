import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Angle, Candidate, DiscoveryResult } from '../discovery.ts';
import * as api from '../lib/api.ts';
import { type Board, errorMessage, type Item } from '../model.ts';

export interface DiscoveryProps {
  board: Board;
  onPinnedItem: (id: string, item: Item) => void;
  showToast: (message: string) => void;
}

function usePinCandidate({ board, showToast, onPinnedItem }: DiscoveryProps) {
  const [pinningIds, setPinningIds] = useState(() => new Set<string>());
  const [pinnedIds, setPinnedIds] = useState(() => new Set<string>());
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
  return { pinningIds, pinnedIds, setPinnedIds, handlePin };
}

function useSearchResults(
  board: Board,
  sourcePreset: string,
  extraPrompt: string,
  setAngles: (angles: Angle[]) => void
) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<DiscoveryResult | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const seenUrlsRef = useRef(new Set<string>());
  const passedNotesRef = useRef<string[]>([]);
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
    [board?.id, sourcePreset, extraPrompt, setAngles]
  );

  const handlePass = (cand: Candidate) => {
    if (cand.image) seenUrlsRef.current.add(cand.image);
    if (cand.sourceUrl) seenUrlsRef.current.add(cand.sourceUrl);
    if (cand.matchedConcepts?.length) {
      passedNotesRef.current.push(cand.matchedConcepts[0]);
    }
    setCandidates((prev) => prev.filter((c) => c.id !== cand.id));
  };
  function refresh() {
    seenUrlsRef.current = new Set<string>();
    runDiscover();
  }
  const clearHistory = useCallback(() => {
    seenUrlsRef.current = new Set<string>();
    passedNotesRef.current = [];
  }, []);
  return { loading, error, result, candidates, runDiscover, handlePass, refresh, clearHistory };
}

export type Discovery = ReturnType<typeof useDiscovery>;

export function useDiscovery(props: DiscoveryProps) {
  const { board } = props;
  const { pinningIds, pinnedIds, setPinnedIds, handlePin } = usePinCandidate(props);
  const [angles, setAngles] = useState<Angle[]>([]);
  const [anglesOpen, setAnglesOpen] = useState(false);
  const [anglesEdited, setAnglesEdited] = useState(false);
  const [sourcePreset, setSourcePreset] = useState('auto');
  const [extraPrompt, setExtraPrompt] = useState('');
  const lastBoardIdRef = useRef<string | null>(null);

  const { clearHistory, ...results } = useSearchResults(
    board,
    sourcePreset,
    extraPrompt,
    setAngles
  );
  const { runDiscover } = results;
  // Auto-run when opened or when active board changes
  useEffect(() => {
    if (!board?.id) return;
    if (lastBoardIdRef.current !== board.id) {
      lastBoardIdRef.current = board.id;
      clearHistory();
      setPinnedIds(new Set<string>());
      setAnglesEdited(false);
      setExtraPrompt('');
      setSourcePreset('auto');
      runDiscover({ preset: 'auto', steer: '' });
    }
  }, [board?.id, runDiscover, setPinnedIds, clearHistory]);
  const handleSteerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAnglesEdited(false);
    runDiscover();
  };
  const handlePresetChange = (presetId: string) => {
    setSourcePreset(presetId);
    runDiscover({ preset: presetId, customAngles: anglesEdited ? angles : null });
  };
  const handleAngleChange = (idx: number, nextQuery: string) => {
    setAnglesEdited(true);
    setAngles((prev) => prev.map((a, i) => (i === idx ? { ...a, query: nextQuery } : a)));
  };

  const handleApplyAngles = (e: React.FormEvent) => {
    e.preventDefault();
    runDiscover({ customAngles: angles });
  };
  const handleResetAngles = () => {
    setAnglesEdited(false);
    runDiscover();
  };
  function nextBatch() {
    runDiscover({ customAngles: anglesEdited ? angles : null, freshBatch: true });
  }
  return {
    ...results,
    angles,
    anglesOpen,
    setAnglesOpen,
    anglesEdited,
    sourcePreset,
    extraPrompt,
    setExtraPrompt,
    pinningIds,
    pinnedIds,
    handlePin,
    handleSteerSubmit,
    handlePresetChange,
    handleAngleChange,
    handleApplyAngles,
    handleResetAngles,
    nextBatch
  };
}
