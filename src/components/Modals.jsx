import React from 'react';
import { CONFIG, TIERS } from '../config.js';

function Modal({ title, onClose, children }) {
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function HelpModal({ onClose, meta, topic }) {
  const max = CONFIG.promptsPerDive * CONFIG.maxPointsPerPrompt;
  return (
    <Modal title="How to play" onClose={onClose}>
      <p>
        {CONFIG.promptsPerDive} prompts a day, the same for everyone. You get {CONFIG.secondsPerPrompt} seconds to type
        one answer for each. <strong>Rare answers score big. Obvious ones float.</strong>
      </p>
      <ul>
        <li>
          Type a player’s name and press Enter. There are no choices. Accents don’t matter, typos are forgiven, and a
          unique last name works on its own.
        </li>
        <li>If the game doesn’t accept your answer you can try another while the clock runs. If time runs out you score 0.</li>
        <li>
          Your answer is ranked against every valid answer to that prompt (by {topic.rankedBy},{' '}
          {meta.minYear}–{meta.maxYear}). The more obscure, the more points, up to {CONFIG.maxPointsPerPrompt}.{topic.rankedNote ? ` ${topic.rankedNote}` : ''}
        </li>
        <li>
          Every point sinks you {CONFIG.metersPerPoint} m, so a perfect dive scores {max} and reaches the trench at{' '}
          {(max * CONFIG.metersPerPoint).toLocaleString()} m.
        </li>
        <li>Replay as often as you like. The first dive of the day is the same for everyone, each replay is a fresh set of prompts, and your best score of the day is kept. A new daily dive arrives at midnight.</li>
          <li>When you finish, copy the result to share in Discord. Your answers are hidden inside a spoiler tag. Free dive lets you pick a {topic.filterLabel.toLowerCase()}, go postseason-only, or relax the clock.</li>
      </ul>
      <div className="tier-legend">
        {TIERS.map((t) => (
          <span key={t.key} style={{ '--tier': t.color }}>
            <i /> {t.name} · {t.points}
          </span>
        ))}
      </div>
    </Modal>
  );
}

export function StatsModal({ onClose, stats, topic }) {
  return (
    <Modal title={topic ? `Your dive log: ${topic.title}` : 'Your dive log'} onClose={onClose}>
      <div className="stat-grid">
        <div><b>{stats.played}</b><span>Days played</span></div>
        <div><b>{stats.dives}</b><span>Dives (with replays)</span></div>
        <div><b>{stats.streak}</b><span>Current streak</span></div>
        <div><b>{stats.maxStreak}</b><span>Best streak</span></div>
        <div><b>{stats.krillions}</b><span>One in a Krillion</span></div>
        <div><b>{stats.best}</b><span>Best score</span></div>
        <div><b>{stats.perfect}</b><span>Perfect dives</span></div>
      </div>
      <p className="muted">Stats are stored in this browser only.</p>
    </Modal>
  );
}
