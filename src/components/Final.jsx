import React, { useEffect, useState } from 'react';
import { CONFIG } from '../config.js';
import { shareText, summarize, tierByKey } from '../lib/game.js';

function useCountdownToMidnight(enabled) {
  const [left, setLeft] = useState('');
  useEffect(() => {
    if (!enabled) return undefined;
    const tick = () => {
      const now = new Date();
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      const s = Math.max(0, Math.floor((next - now) / 1000));
      const pad = (n) => String(n).padStart(2, '0');
      setLeft(`${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [enabled]);
  return left;
}

export default function Final({ index, puzzles, results, mode, onNext, shareDate, shareSuffix = '', shareTitle, bestToday = 0 }) {
  const [copied, setCopied] = useState(false);
  const sum = summarize(results);
  const countdown = useCountdownToMidnight(mode === 'daily');
  const max = CONFIG.promptsPerDive * CONFIG.maxPointsPerPrompt;

  const text = shareText(results, {
    date: shareDate || new Date(),
    nameOf: (pid) => index.players.get(pid)?.name,
    suffix: shareSuffix,
    title: shareTitle,
  });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt('Copy your result:', text);
    }
  };

  return (
    <section className="final" aria-live="polite">
      <div className="final-head">
        <div className="final-title">{sum.title}</div>
        <div className="final-score" style={{ color: sum.zone.color }}>
          {sum.points}
          <small>/{max}</small>
        </div>
        <div className="muted">
          {sum.meters.toLocaleString()} m · {sum.zone.name}
          {sum.krillions > 0 && ` · 🦐 ${sum.krillions} in a Krillion`}
        </div>
      </div>

      <div className="final-actions">
        <button className="btn primary" onClick={copy}>
          {copied ? 'Copied!' : 'Copy result'}
        </button>
        <button className="btn" onClick={onNext}>
          Dive again →
        </button>
        {mode === 'daily' && <span className="countdown">Next daily dive in {countdown}</span>}
      </div>
      {mode === 'daily' && bestToday > 0 && <p className="muted best-today">Best today: {bestToday} / {max}</p>}
      <pre className="share-preview" aria-label="Text that will be copied">{text}</pre>

      <ol className="breakdown">
        {puzzles.map((p, i) => {
          const r = results[i];
          const tier = r?.tier ? tierByKey(r.tier) : null;
          const player = r?.pid != null ? index.players.get(r.pid) : null;
          const top = [...p.answers].sort((a, b) => b[1].rank - a[1].rank).slice(0, 10);
          return (
            <li key={p.id}>
              <details>
                <summary>
                  <span className="bd-pts" style={{ color: tier?.color || 'var(--muted)' }}>
                    {r?.points ?? 0}
                  </span>
                  <span className="bd-main">
                    <span className="bd-prompt">{p.prompt}</span>
                    <span className="bd-answer">
                      {player ? `${player.name} · ${tier.name}` : r?.status === 'timeout' ? 'timed out' : 'skipped'}
                    </span>
                  </span>
                </summary>
                <ol className="answer-list">
                  {top.map(([pid, a]) => (
                    <li key={pid} className={pid === r?.pid ? 'got' : ''}>
                      <span className="a-depth" style={{ color: tierByKey(a.tier).color }}>
                        {a.points}
                      </span>
                      <span className="a-name">
                        {index.players.get(pid).name}
                        {pid === r?.pid && <span className="tick"> ✓</span>}
                      </span>
                      <span className="a-ev">{a.evidence}</span>
                    </li>
                  ))}
                </ol>
              </details>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
