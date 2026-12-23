// Pure game rules. No React, no DOM: easy to test.
import { CONFIG, KRILLION_SHARE, MAX_METERS, STANDING, TIERS, zoneFor } from '../config.js';

// Rank a pool by fame (most famous first) and give every answer a rarity and a scoring tier.
//   rarity 0 = the most famous answer in the pool, 1 = the least famous.
export function rankPool(playerIds, fameOf) {
  const ids = [...playerIds].sort((a, b) => fameOf(b) - fameOf(a) || a - b);
  const n = ids.length;
  const krillionCount = Math.max(1, Math.round(n * KRILLION_SHARE));
  const answers = new Map();
  ids.forEach((pid, i) => {
    const rarity = n > 1 ? i / (n - 1) : 1;
    const tier = i >= n - krillionCount ? TIERS[TIERS.length - 1] : [...TIERS].slice(0, -1).reverse().find((t) => rarity >= t.from);
    answers.set(pid, { rank: i, rarity, tier: tier.key, points: tier.points });
  });
  return answers;
}

// How obscure a player is across the whole league: 0 = a household name, 1 = nobody remembers them.
// `standing` is the player's place among everyone, from 0 (most famous) to 1 (least).
export function obscurity(standing) {
  const pts = STANDING.curve;
  const i = pts.findIndex(([at]) => at >= standing);
  if (i <= 0) return i === 0 ? pts[0][1] : pts[pts.length - 1][1];
  const [[x0, y0], [x1, y1]] = [pts[i - 1], pts[i]];
  return y0 + ((standing - x0) / (x1 - x0)) * (y1 - y0);
}

// Like rankPool, but a player's league-wide standing counts as well as their place in this pool, so a star
// stays cheap even in a pool full of bigger stars. Only a genuinely obscure player can be a Krillion, which
// means a pool of nothing but well-known players has none (the fantasy generator skips those prompts).
export function rankByStanding(playerIds, fameOf, standingOf) {
  const answers = rankPool(playerIds, fameOf);
  const normal = TIERS.slice(0, -1).reverse();
  for (const [pid, a] of answers) {
    if (a.tier === 'krillion' && standingOf(pid) >= STANDING.krillionFrom) continue;
    const depth = (1 - STANDING.weight) * a.rarity + STANDING.weight * obscurity(standingOf(pid));
    const tier = normal.find((t) => depth >= t.from);
    Object.assign(a, { tier: tier.key, points: tier.points, byStanding: true });
  }
  return answers;
}

export const tierByKey = (key) => TIERS.find((t) => t.key === key);

// ---------------------------------------------------------------------------------------------
// A dive is an array of results, one per prompt:
//   { puzzleId, pid: number|null, points, tier: string|null, status: 'answered'|'timeout'|'skipped' }
// ---------------------------------------------------------------------------------------------
export const answeredResult = (puzzle, pid) => {
  const a = puzzle.answers.get(pid);
  return { puzzleId: puzzle.id, pid, points: a.points, tier: a.tier, status: 'answered' };
};
export const emptyResult = (puzzle, status) => ({ puzzleId: puzzle.id, pid: null, points: 0, tier: null, status });

export const totalPoints = (results) => results.reduce((s, r) => s + r.points, 0);
export const metersFor = (results) => Math.min(MAX_METERS, totalPoints(results) * CONFIG.metersPerPoint);

const TITLES = [
  { min: 600, name: 'Trench legend' },
  { min: 450, name: 'Abyssal explorer' },
  { min: 300, name: 'Deep diver' },
  { min: 150, name: 'Diver' },
  { min: 1, name: 'Snorkeler' },
  { min: 0, name: 'Beached' },
];

export function summarize(results) {
  const points = totalPoints(results);
  const meters = metersFor(results);
  const krillions = results.filter((r) => r.tier === 'krillion').length;
  return {
    points,
    meters,
    krillions,
    answered: results.filter((r) => r.status === 'answered').length,
    title: TITLES.find((t) => points >= t.min).name,
    zone: zoneFor(meters),
  };
}

// mm/dd/yy from "YYYY-MM-DD" (or a Date)
export function shortDate(d) {
  const [y, m, day] = typeof d === 'string' ? d.split('-') : [d.getFullYear(), d.getMonth() + 1, d.getDate()];
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(m)}/${pad(day)}/${pad(Number(y) % 100)}`;
}

// The Discord-ready result. Everything that could spoil the prompts sits inside one ||spoiler||:
//   OOTP Krillion 12/22/26
//   Score: 345
//   🟦🟨⬜🟪🟩🟥🟦
//   || Name, Name, no answer, Name, ... ||
export function shareText(results, { date, nameOf = () => null, suffix = '', title = 'OOTP Krillion' } = {}) {
  const sum = summarize(results);
  const squares = results.map((r) => (r.tier ? tierByKey(r.tier).emoji : '⬜')).join('');
  const answers = results.map((r) => (r.pid != null ? nameOf(r.pid) || 'unknown' : 'no answer')).join(', ');
  return [`${title} ${shortDate(date)}${suffix}`, `Score: ${sum.points}`, squares, `|| ${answers} ||`].join('\n');
}
