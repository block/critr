import { useEffect, useState } from 'react';
import type { Recording } from '../model.ts';

function fmtTimer(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Minimalist radial tick audio gauge inspired by Laras Espresso's radial dial
 */
const meterTicks = 18;

function RadialMicMeter({ activeCount }: { activeCount: number }) {
  const ticks = meterTicks;
  return (
    <svg className="size-9 shrink-0" viewBox="0 0 40 40" aria-hidden="true">
      {Array.from({ length: ticks }).map((_, i) => {
        const angle = (i / ticks) * Math.PI * 2 - Math.PI / 2;
        const lit = i < activeCount;
        const inner = lit ? 10 : 12.5;
        const outer = lit ? 17.5 : 16;
        const x1 = 20 + Math.cos(angle) * inner;
        const y1 = 20 + Math.sin(angle) * inner;
        const x2 = 20 + Math.cos(angle) * outer;
        const y2 = 20 + Math.sin(angle) * outer;
        return (
          <line
            key={angle}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={lit ? '#FAA164' : 'rgba(255,255,255,0.24)'}
            strokeWidth={lit ? 1.8 : 1.1}
            strokeLinecap="round"
            className="transition-all duration-[80ms] ease-linear"
          />
        );
      })}
      <circle cx="20" cy="20" r="3" fill="#FAA164" />
    </svg>
  );
}

export default function RecordingReadout({ analyser, startedAt }: Recording) {
  const [activeCount, setActiveCount] = useState(2);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    const samples = new Uint8Array(analyser.frequencyBinCount);
    let frame: number;
    const readMeter = () => {
      analyser.getByteFrequencyData(samples);
      const average = samples.reduce((sum, value) => sum + value, 0) / samples.length;
      setActiveCount(Math.max(2, Math.min(meterTicks, Math.round((average / 90) * meterTicks))));
      frame = requestAnimationFrame(readMeter);
    };
    readMeter();
    const timer = setInterval(
      () => setElapsedSec(Math.floor((Date.now() - startedAt) / 1000)),
      250
    );
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(timer);
    };
  }, [analyser, startedAt]);

  return (
    <>
      <RadialMicMeter activeCount={activeCount} />
      <span className="min-w-[38px] font-mono text-ui font-semibold tabular-nums">
        {fmtTimer(elapsedSec)}
      </span>
    </>
  );
}
