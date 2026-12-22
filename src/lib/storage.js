// localStorage persistence: the dive in progress and lifetime stats. Failures are non-fatal
// (private browsing etc.): the game still works, it just forgets.
import { CONFIG } from '../config.js';

const PREFIX = 'ootp-krillion:v2:';

function read(key, fallback) {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function write(key, value) {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

// A dive in progress. `results` are finished prompts, `seen` is how many reveal cards were
// dismissed, and `startedAt` is when the current prompt's clock started (null until it starts).
export const freshDive = (diveId) => ({ diveId, results: [], seen: 0, startedAt: null });
export const loadDive = (key) => read(`dive:${key}`, null);
export function clearDive(key) {
  try {
    window.localStorage.removeItem(`${PREFIX}dive:${key}`);
  } catch {
    /* ignore */
  }
}

// Which attempt of a daily date the player is on (1 = the shared daily set), so a reload resumes it.
// `scope` keeps each topic's saves apart ('' = the original OOTP game).
export const loadAttempt = (date, scope = '') => Math.max(1, Number(read(`${scope}attempt:${date}`, 1)) || 1);
export const saveAttempt = (date, n, scope = '') => write(`${scope}attempt:${date}`, n);
export const saveDive = (key, dive) => write(`dive:${key}`, dive);

export const emptyStats = () => ({
  played: 0, // days with at least one finished daily dive
  dives: 0, // every finished daily dive, replays included
  best: 0, // best single dive ever
  dayBest: 0, // best dive on lastDate
  totalPoints: 0, krillions: 0, perfect: 0, streak: 0, maxStreak: 0, lastDate: null, lastRunId: null,
});
export const loadStats = (scope = '') => ({ ...emptyStats(), ...read(`${scope}stats`, {}) });

const dayNumber = (d) => Math.floor(Date.parse(`${d}T00:00:00Z`) / 86400000);

// Record a finished daily dive. Replays all count toward `dives`, `best` and `dayBest`, but the streak
// and `played` move once per date. `runId` makes this idempotent: reloading a finished dive can't
// double-count it.
export function recordDaily(date, runId, summary, scope = '') {
  const st = loadStats(scope);
  if (st.lastRunId === runId) return st;
  if (st.lastDate !== date) {
    const consecutive = st.lastDate && dayNumber(date) - dayNumber(st.lastDate) === 1;
    st.streak = consecutive ? st.streak + 1 : 1;
    st.maxStreak = Math.max(st.maxStreak, st.streak);
    st.played += 1;
    st.dayBest = 0;
    st.lastDate = date;
  }
  st.dives += 1;
  st.dayBest = Math.max(st.dayBest, summary.points);
  st.best = Math.max(st.best, summary.points);
  st.totalPoints += summary.points;
  st.krillions += summary.krillions;
  if (summary.points >= CONFIG.promptsPerDive * CONFIG.maxPointsPerPrompt) st.perfect += 1;
  st.lastRunId = runId;
  write(`${scope}stats`, st);
  return st;
}
