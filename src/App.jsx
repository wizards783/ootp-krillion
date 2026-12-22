import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CONFIG } from './config.js';
import Dive from './components/Dive.jsx';
import { HelpModal, StatsModal } from './components/Modals.jsx';
import { buildIndex } from './lib/dataset.js';
import { generateDive, makeContext } from './lib/puzzles.js';
import { buildSearch } from './lib/search.js';
import { emptyStats, loadAttempt, loadStats, recordDaily, saveAttempt } from './lib/storage.js';

const pad = (n) => String(n).padStart(2, '0');
const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// ?date=2026-12-25 previews any day's daily dive (handy for testing).
function dailyDate() {
  const q = new URLSearchParams(window.location.search).get('date');
  return q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : todayLocal();
}

export default function App() {
  const [data, setData] = useState({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    fetch(`${import.meta.env.BASE_URL}data/dataset.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((raw) => {
        if (cancelled) return;
        const index = buildIndex(raw);
        setData({ status: 'ready', index, ctx: makeContext(index), search: buildSearch(index) });
      })
      .catch((err) => !cancelled && setData({ status: 'error', message: String(err.message || err) }));
    return () => {
      cancelled = true;
    };
  }, []);

  if (data.status === 'loading') return <div className="splash">descending…</div>;
  if (data.status === 'error') {
    return (
      <div className="splash error">
        <p>Couldn't load the player data ({data.message}).</p>
        <p>
          Run <code>npm run build-data</code> to create <code>public/data/dataset.json</code>, then reload.
        </p>
      </div>
    );
  }
  return <Shell {...data} />;
}

function Shell({ index, ctx, search }) {
  const [mode, setMode] = useState(() => (new URLSearchParams(window.location.search).get('mode') === 'free' ? 'unlimited' : 'daily'));
  const [help, setHelp] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [stats, setStats] = useState(() => (typeof window === 'undefined' ? emptyStats() : loadStats()));

  const date = useMemo(dailyDate, []);
  // Daily replays: attempt 1 is the shared daily set; replays are unlimited and keep your best score.
  const [attempt, setAttempt] = useState(() => (typeof window === 'undefined' ? 1 : loadAttempt(dailyDate())));
  const [free, setFree] = useState({ seed: String(Math.random()), category: '', teamId: '', seconds: String(CONFIG.secondsPerPrompt) });

  const diveId = mode === 'daily' ? `daily|${date}${attempt > 1 ? `|r${attempt}` : ''}` : `free|${free.seed}`;
  const puzzles = useMemo(() => {
    const promptSeed = mode === 'daily' && CONFIG.replaySamePrompts ? `daily|${date}` : diveId;
    const seed = `ootp-krillion|${promptSeed}`;
    if (mode === 'daily') return generateDive(ctx, seed);
    try {
      return generateDive(ctx, seed, {
        category: free.category || undefined,
        teamId: free.teamId ? Number(free.teamId) : undefined,
      });
    } catch {
      return generateDive(ctx, seed); // that topic/team combination has no valid prompts
    }
  }, [ctx, mode, date, diveId, free.category, free.teamId]);

  const onFinish = useCallback(
    (summary) => {
      if (mode === 'daily') setStats(recordDaily(date, diveId, summary));
    },
    [mode, date, diveId],
  );

  const focusTeams = index.teams.filter((t) => CONFIG.focusAbbrs.includes(t.abbr));
  const label = mode === 'daily' ? `Dive ${date}${attempt > 1 ? ` · #${attempt}` : ''}` : 'Free Dive';
  const replay = () => {
    saveAttempt(date, attempt + 1);
    setAttempt(attempt + 1);
  };
  const shareSuffix = mode === 'daily' ? (attempt > 1 ? ` (dive #${attempt})` : '') : ' (Free Dive)';
  const reseed = (patch) => setFree((f) => ({ ...f, ...patch, seed: String(Math.random()) }));

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">🦐</span>
          <div>
            <div className="brand-name">OOTP KRILLION</div>
            <div className="brand-tag">the daily dive</div>
          </div>
        </div>
        <nav className="tabs">
          <button className={mode === 'daily' ? 'tab active' : 'tab'} onClick={() => setMode('daily')}>
            Daily
          </button>
          <button className={mode === 'unlimited' ? 'tab active' : 'tab'} onClick={() => setMode('unlimited')}>
            Free dive
          </button>
        </nav>
        <div className="icons">
          <button className="icon-btn" onClick={() => setShowStats(true)} aria-label="Stats">
            📊
          </button>
          <button className="icon-btn" onClick={() => setHelp(true)} aria-label="How to play">
            ?
          </button>
        </div>
      </header>

      {mode === 'unlimited' && (
        <div className="free-controls">
          <label>
            Topic
            <select value={free.category} onChange={(e) => reseed({ category: e.target.value })}>
              <option value="">Anything</option>
              <option value="postseason">Postseason only</option>
              <option value="regular">Regular season only</option>
            </select>
          </label>
          <label>
            Team
            <select value={free.teamId} onChange={(e) => reseed({ teamId: e.target.value })}>
              <option value="">Any team</option>
              {focusTeams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.full}
                </option>
              ))}
            </select>
          </label>
          <label>
            Clock
            <select value={free.seconds} onChange={(e) => reseed({ seconds: e.target.value })}>
              <option value={CONFIG.secondsPerPrompt}>{CONFIG.secondsPerPrompt} seconds (normal)</option>
              <option value="45">45 seconds (relaxed)</option>
              <option value="0">No clock (practice)</option>
            </select>
          </label>
        </div>
      )}

      <Dive
        key={`${mode}|${diveId}`}
        index={index}
        search={search}
        puzzles={puzzles}
        diveId={diveId}
        mode={mode}
        label={label}
        storageKey={mode === 'daily' ? `daily:${date}${attempt > 1 ? `:${attempt}` : ''}` : null}
        seconds={mode === 'daily' ? CONFIG.secondsPerPrompt : Number(free.seconds)}
        onFinish={onFinish}
        onNext={mode === 'daily' ? replay : () => reseed({})}
        shareDate={mode === 'daily' ? date : todayLocal()}
        shareSuffix={shareSuffix}
        bestToday={mode === 'daily' && stats.lastDate === date ? stats.dayBest : 0}
      />

      <footer className="footer">
        {index.players.size.toLocaleString()} players · seasons {index.meta.minYear}–{index.meta.maxYear} · {index.meta.league} ({index.meta.game})
      </footer>

      {help && <HelpModal meta={index.meta} onClose={() => setHelp(false)} />}
      {showStats && <StatsModal stats={stats} onClose={() => setShowStats(false)} />}
    </div>
  );
}
