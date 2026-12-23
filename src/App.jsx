import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CONFIG } from './config.js';
import Dive from './components/Dive.jsx';
import Splash from './components/Splash.jsx';
import { HelpModal, StatsModal } from './components/Modals.jsx';
import { buildSearch } from './lib/search.js';
import { emptyStats, loadAttempt, loadStats, recordDaily, saveAttempt } from './lib/storage.js';
import { topicById } from './topics.js';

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

const topicFromUrl = () => (typeof window === 'undefined' || !window.location ? null : topicById(new URLSearchParams(window.location.search).get('topic')));

// The splash page, or one topic. The choice lives in the URL (?topic=fantasy), so Back and links work.
export default function App() {
  const [topic, setTopic] = useState(topicFromUrl);

  useEffect(() => {
    const onPop = () => setTopic(topicFromUrl());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    document.title = `${topic ? topic.title : 'Krillion'} — the daily dive`;
  }, [topic]);

  const go = (id) => {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('topic', id);
    else url.searchParams.delete('topic');
    window.history.pushState({}, '', url);
    setTopic(topicById(id));
    window.scrollTo(0, 0);
  };

  if (!topic) {
    const browser = typeof window !== 'undefined';
    return <Splash onPick={go} statsFor={(t) => (browser ? loadStats(t.storage) : emptyStats())} today={browser ? dailyDate() : todayLocal()} />;
  }
  return <TopicLoader key={topic.id} topic={topic} onHome={() => go(null)} />;
}

export function TopicLoader({ topic, onHome }) {
  const [data, setData] = useState({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    fetch(`${import.meta.env.BASE_URL}data/${topic.dataFile}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((raw) => {
        if (cancelled) return;
        const { index, ctx } = topic.load(raw);
        setData({ status: 'ready', index, ctx, search: buildSearch(index) });
      })
      .catch((err) => !cancelled && setData({ status: 'error', message: String(err.message || err) }));
    return () => {
      cancelled = true;
    };
  }, [topic]);

  if (data.status === 'loading') return <div className="splash">descending…</div>;
  if (data.status === 'error') {
    return (
      <div className="splash error">
        <p>Couldn't load the player data ({data.message}).</p>
        <p>
          Run <code>{topic.buildCommand}</code> to create <code>public/data/{topic.dataFile}</code>, then reload.
        </p>
        <button className="btn" onClick={onHome}>Pick another topic</button>
      </div>
    );
  }
  return <Shell {...data} topic={topic} onHome={onHome} />;
}

export function Shell({ index, ctx, search, topic, onHome }) {
  const [mode, setMode] = useState(() => (new URLSearchParams(window.location.search).get('mode') === 'free' ? 'unlimited' : 'daily'));
  const [help, setHelp] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [stats, setStats] = useState(() => (typeof window === 'undefined' ? emptyStats() : loadStats(topic.storage)));

  const date = useMemo(dailyDate, []);
  // Daily replays: attempt 1 is the shared daily set; replays are unlimited and keep your best score.
  const [attempt, setAttempt] = useState(() => (typeof window === 'undefined' ? 1 : loadAttempt(dailyDate(), topic.storage)));
  const [free, setFree] = useState({ seed: String(Math.random()), category: '', teamId: '', seconds: String(CONFIG.secondsPerPrompt) });

  const diveId = mode === 'daily' ? `daily|${date}${attempt > 1 ? `|r${attempt}` : ''}` : `free|${free.seed}`;
  const puzzles = useMemo(() => {
    const promptSeed = mode === 'daily' && CONFIG.replaySamePrompts ? `daily|${date}` : diveId;
    const seed = `${topic.seed}|${promptSeed}`;
    if (mode === 'daily') return topic.generate(ctx, seed, { date });
    try {
      return topic.generate(ctx, seed, {
        category: free.category || undefined,
        teamId: free.teamId ? topic.parseFilter(free.teamId) : undefined,
      });
    } catch {
      return topic.generate(ctx, seed); // that topic/team combination has no valid prompts
    }
  }, [ctx, topic, mode, date, diveId, free.category, free.teamId]);

  const onFinish = useCallback(
    (summary) => {
      if (mode === 'daily') setStats(recordDaily(date, diveId, summary, topic.storage));
    },
    [mode, date, diveId, topic],
  );

  const filters = useMemo(() => topic.filters(index), [topic, index]);
  const label = mode === 'daily' ? `Dive ${date}${attempt > 1 ? ` · #${attempt}` : ''}` : 'Free Dive';
  const replay = () => {
    saveAttempt(date, attempt + 1, topic.storage);
    setAttempt(attempt + 1);
  };
  const shareSuffix = mode === 'daily' ? (attempt > 1 ? ` (dive #${attempt})` : '') : ' (Free Dive)';
  const reseed = (patch) => setFree((f) => ({ ...f, ...patch, seed: String(Math.random()) }));

  return (
    <div className="app">
      <header className="topbar">
        <button type="button" className="brand" onClick={onHome} title="Pick another topic">
          <span className="logo">{topic.icon}</span>
          <span>
            <span className="brand-name">{topic.title.toUpperCase()}</span>
            <span className="brand-tag">← switch topic</span>
          </span>
        </button>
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
            Season
            <select value={free.category} onChange={(e) => reseed({ category: e.target.value })}>
              <option value="">Anything</option>
              <option value="postseason">Postseason only</option>
              <option value="regular">Regular season only</option>
            </select>
          </label>
          <label>
            {topic.filterLabel}
            <select value={free.teamId} onChange={(e) => reseed({ teamId: e.target.value })}>
              <option value="">{topic.filterAny}</option>
              {filters.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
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
        storageKey={mode === 'daily' ? `${topic.storage}daily:${date}${attempt > 1 ? `:${attempt}` : ''}` : null}
        seconds={mode === 'daily' ? CONFIG.secondsPerPrompt : Number(free.seconds)}
        onFinish={onFinish}
        onNext={mode === 'daily' ? replay : () => reseed({})}
        shareDate={mode === 'daily' ? date : todayLocal()}
        shareSuffix={shareSuffix}
        shareTitle={topic.title}
        bestToday={mode === 'daily' && stats.lastDate === date ? stats.dayBest : 0}
      />

      <footer className="footer">
        {index.players.size.toLocaleString()} players · seasons {index.meta.minYear}–{index.meta.maxYear} · {index.meta.league} ({index.meta.game})
      </footer>

      {help && <HelpModal topic={topic} meta={index.meta} onClose={() => setHelp(false)} />}
      {showStats && <StatsModal topic={topic} stats={stats} onClose={() => setShowStats(false)} />}
    </div>
  );
}
