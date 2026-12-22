// Pure game rules. No React, no DOM: easy to test.
import { CONFIG, KRILLION_SHARE, MAX_METERS, TIERS, zoneFor } from '../config.js';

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
