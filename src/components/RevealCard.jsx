import React from 'react';
import { tierByKey } from '../lib/game.js';

// Shown after each prompt while the diver sinks: what you scored, and the deepest answers you missed.
export default function RevealCard({ index, puzzle, result, isLast, onContinue }) {
  const tier = result.tier ? tierByKey(result.tier) : null;
  const answer = result.pid != null ? puzzle.answers.get(result.pid) : null;
  const player = result.pid != null ? index.players.get(result.pid) : null;

  const deepest = [...puzzle.answers]
    .sort((a, b) => b[1].rank - a[1].rank)
    .slice(0, 3)
    .map(([pid, a]) => ({ pid, ...a, player: index.players.get(pid) }));

  return (
    <section className="reveal" aria-live="polite">
      {tier ? (
        <div className="reveal-head" style={{ '--tier': tier.color }}>
          <div className="reveal-points">+{result.points}</div>
          <div>
            <div className="reveal-tier">{tier.name}</div>
            <div className="reveal-name">
              {player.name} <span className="muted">· {answer.evidence}</span>
            </div>
            <div className="muted">
              {result.tier === 'krillion'
                ? 'One of the rarest answers there is!'
                : `Rarer than ${Math.round(answer.rarity * 100)}% of the ${puzzle.size} answers${
                    answer.byStanding ? ` · better known than ${Math.floor((1 - player.standing) * 100)}% of all players` : ''
                  }`}
            </div>
          </div>
        </div>
      ) : (
        <div className="reveal-head" style={{ '--tier': '#8fa6b8' }}>
          <div className="reveal-points">+0</div>
          <div>
            <div className="reveal-tier">{result.status === 'timeout' ? 'blub! Time’s up' : 'Skipped'}</div>
            <div className="muted">No points for this one.</div>
          </div>
        </div>
      )}

      <div className="reveal-deep">
        <strong>Deepest answers</strong>
        <ul>
          {deepest.map((d) => (
            <li key={d.pid} className={d.pid === result.pid ? 'got' : ''}>
              <span className="tag" style={{ background: tierByKey(d.tier).color }}>
                {d.points}
              </span>
              {d.player.name}
              <span className="muted"> · {d.evidence}</span>
            </li>
          ))}
        </ul>
      </div>

      {puzzle.moments.map((m) => (
        <div className="moment" key={m.title}>
          <strong>{m.title}</strong>
          <p>{m.text}</p>
        </div>
      ))}

      <button type="button" className="btn primary wide" onClick={onContinue} autoFocus>
        {isLast ? 'Finish the dive ▼' : 'Keep descending ▼'}
      </button>
    </section>
  );
}
