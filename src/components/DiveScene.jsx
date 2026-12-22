import React, { useEffect, useRef, useState } from 'react';
import { MAX_METERS, ZONES, landmarkFor, zoneFor } from '../config.js';

// Depth is drawn on a square-root scale so the shallow zones stay readable.
const pos = (m) => Math.sqrt(Math.min(Math.max(m, 0), MAX_METERS) / MAX_METERS);

// Counts a number up/down to `target` over `ms`. Respects prefers-reduced-motion.
function useCountTo(target, ms = 1900) {
  const [val, setVal] = useState(target);
  const valRef = useRef(target);
  useEffect(() => {
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce || valRef.current === target) {
      valRef.current = target;
      setVal(target);
      return undefined;
    }
    const from = valRef.current;
    const start = performance.now();
    let raf;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - t, 3);
      valRef.current = Math.round(from + (target - from) * eased);
      setVal(valRef.current);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return val;
}

// Fixed positions so server-render and client-render agree (no Math.random here).
const BUBBLES = Array.from({ length: 12 }, (_, i) => ({
  left: 8 + ((i * 37) % 70),
  size: 4 + ((i * 5) % 9),
  delay: (i * 0.9) % 7,
  dur: 6 + ((i * 7) % 6),
}));

export default function DiveScene({ meters }) {
  const shown = useCountTo(meters);
  const p = pos(meters);
  const moving = shown !== meters;
  const t = pos(shown);
  const water = `hsl(${200 + 28 * t} ${72 - 20 * t}% ${54 - 49 * t}%)`;
  const zone = zoneFor(shown);
  const landmark = landmarkFor(shown);

  return (
    <div className="scene" style={{ background: water }} role="img" aria-label={`Dive depth ${meters.toLocaleString()} meters, ${zone.name}`}>
      {ZONES.map((z) => (
        <div key={z.key} className="scene-line" style={{ top: `${pos(z.from) * 100}%`, '--zone': z.color }}>
          <span>{z.name.replace(' zone', '')}</span>
        </div>
      ))}

      <div className="bubbles" aria-hidden="true">
        {BUBBLES.map((b, i) => (
          <i key={i} style={{ left: `${b.left}%`, width: b.size, height: b.size, animationDelay: `${b.delay}s`, animationDuration: `${b.dur}s` }} />
        ))}
      </div>

      <div className="trail" style={{ height: `calc(10px + (100% - 56px) * ${p})` }} />
      <div className={`diver${moving ? ' moving' : ''}`} style={{ top: `calc(10px + (100% - 56px) * ${p})` }} aria-hidden="true">
        🦐
      </div>

      <div className="scene-readout">
        <b>{shown.toLocaleString()} m</b>
        <span>{landmark.text}</span>
      </div>
    </div>
  );
}
