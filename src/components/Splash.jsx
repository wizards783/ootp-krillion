import React from 'react';
import { CONFIG } from '../config.js';
import { TOPICS } from '../topics.js';

// The front page: pick which game to dive into. `statsFor(topic)` supplies this browser's saved stats.
export default function Splash({ onPick, statsFor, today }) {
  const max = CONFIG.promptsPerDive * CONFIG.maxPointsPerPrompt;
  return (
    <main className="picker">
      <div className="picker-head">
        <div className="picker-logo" aria-hidden="true">🦐</div>
        <h1>KRILLION</h1>
        <p>
          {CONFIG.promptsPerDive} prompts. {CONFIG.secondsPerPrompt} seconds each. The rarer your answer, the deeper you dive.
        </p>
        <h2>Pick your ocean</h2>
      </div>
      <div className="picker-cards">
        {TOPICS.map((t) => {
          const stats = statsFor(t);
          const done = stats.lastDate === today;
          return (
            <button key={t.id} type="button" className="picker-card" onClick={() => onPick(t.id)}>
              <span className="picker-icon" aria-hidden="true">{t.icon}</span>
              <span className="picker-title">{t.title}</span>
              <span className="picker-blurb">{t.blurb}</span>
              <span className={done ? 'picker-status done' : 'picker-status'}>
                {done ? `Best today: ${stats.dayBest} / ${max}` : 'Today’s dive is waiting'}
              </span>
            </button>
          );
        })}
      </div>
      <p className="muted">Both games score the same way. Each has its own daily dive, stats and streak.</p>
    </main>
  );
}
