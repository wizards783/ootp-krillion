import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CONFIG, TIERS } from '../src/config.js';
import { buildIndex } from '../src/lib/dataset.js';
import { answeredResult, emptyResult, metersFor, rankPool, shareText, shortDate, summarize } from '../src/lib/game.js';
import { makeRng } from '../src/lib/rng.js';
import { generateDive, generatePuzzle, makeContext } from '../src/lib/puzzles.js';
import { buildSearch, editDistance, normalize, resolveAnswer } from '../src/lib/search.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const raw = JSON.parse(fs.readFileSync(path.join(root, 'public', 'data', 'dataset.json'), 'utf8'));
const index = buildIndex(raw);
const ctx = makeContext(index);
const search = buildSearch(index);
const byName = (n) => [...index.players.values()].find((p) => p.name === n);

// ---------------------------------------------------------------- the rules match the real game
test('config matches the verified Krillion structure', () => {
  assert.equal(CONFIG.promptsPerDive, 7);
  assert.equal(CONFIG.secondsPerPrompt, 25);
  assert.equal(CONFIG.metersPerPoint, 10);
  assert.equal(TIERS[TIERS.length - 1].points, 100); // 7 x 100 = 700 = the trench
});

// ---------------------------------------------------------------- data sanity
test('dataset never contains seasons after the cutoff year', () => {
  const max = raw.meta.maxYear;
  for (const key of ['bat', 'pit', 'batPO', 'pitPO']) for (const row of raw[key]) assert.ok(row[1] <= max);
  for (const a of raw.awards) assert.ok(a[2] <= max);
});

test('real numbers from the OOTP save survive the pipeline (Andy Mason)', () => {
  const m = byName('Andy Mason');
  assert.ok(m);
  const y2025 = m.bat.find((r) => r.year === 2025);
  assert.equal(y2025.ab, 655);
  assert.equal(y2025.h, 205);
  const po2034 = m.batPO.find((r) => r.year === 2034);
  assert.equal(po2034.hr, 5);
  assert.equal(po2034.rbi, 19);
});

test('2034 champion is Washington and has a record', () => {
  const tid = index.champions.get(2034);
  assert.equal(index.teamById.get(tid).abbr, 'WSH');
  const ty = index.teamYears.get(`${tid}:2034`);
  assert.ok(ty.w + ty.l >= 150);
});

test('rng is deterministic per seed and differs across seeds', () => {
  const a = makeRng('x');
  const b = makeRng('x');
  const c = makeRng('y');
  const sa = [a(), a(), a()];
  assert.deepEqual(sa, [b(), b(), b()]);
  assert.notDeepEqual(sa, [c(), c(), c()]);
});

// ---------------------------------------------------------------- scoring
test('rankPool: famous answers float, rare ones sink, the rarest few are Krillions', () => {
  const ids = Array.from({ length: 100 }, (_, i) => i + 1);
  const a = rankPool(ids, (id) => 1000 - id); // id 1 is the most famous
  assert.equal(a.get(1).tier, 'plankton');
  assert.equal(a.get(1).points, 10);
  assert.equal(a.get(100).tier, 'krillion');
  assert.equal(a.get(100).points, 100);
  assert.equal([...a.values()].filter((x) => x.tier === 'krillion').length, 3); // 3% of 100
  let last = 0;
  for (let id = 1; id <= 100; id++) {
    assert.ok(a.get(id).points >= last, 'points never decrease as answers get rarer');
    last = a.get(id).points;
  }
  assert.equal(new Set([...a.values()].map((x) => x.tier)).size, TIERS.length, 'every tier is reachable');
  assert.equal([...rankPool([1, 2], (i) => i).values()].filter((x) => x.tier === 'krillion').length, 1); // tiny pools get one
});

test('summaries: 10 m per point, 700 points = 7,000 m', () => {
  const puzzle = { id: 'p', answers: rankPool([1, 2, 3], (id) => 10 - id) };
  const results = [answeredResult(puzzle, 1), answeredResult(puzzle, 3), emptyResult(puzzle, 'timeout')];
  const sum = summarize(results);
  assert.equal(sum.points, 10 + 100);
  assert.equal(sum.meters, 1100);
  assert.equal(metersFor(results), 1100);
  assert.equal(sum.krillions, 1);
  const perfect = Array.from({ length: 7 }, () => answeredResult(puzzle, 3));
  assert.equal(summarize(perfect).points, 700);
  assert.equal(summarize(perfect).meters, 7000);
  assert.equal(summarize([emptyResult(puzzle, 'timeout')]).title, 'Beached');
});

test('share text matches the Discord format, with every answer inside one spoiler', () => {
  const puzzle = { id: 'p', answers: rankPool([1, 2, 3], (id) => 10 - id) };
  const names = { 3: 'Andy Mason' };
  const text = shareText([answeredResult(puzzle, 3), emptyResult(puzzle, 'timeout')], {
    date: '2035-01-09',
    nameOf: (pid) => names[pid],
  });
  assert.deepEqual(text.split('\n'), ['OOTP Krillion 01/09/35', 'Score: 100', '🟥⬜', '|| Andy Mason, no answer ||']);
  // nothing outside the spoiler line names a player
  assert.ok(!text.split('\n').slice(0, 3).join('\n').includes('Mason'));
  assert.equal(shortDate('2026-12-22'), '12/22/26');
});

test('stats: replays raise best-of-day, count once per streak day, and never double-count a reload', async () => {
  const mem = new Map();
  globalThis.window = { localStorage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) } };
  const { recordDaily, loadStats, loadAttempt, saveAttempt } = await import('../src/lib/storage.js');
  const sum = (points, krillions = 0) => ({ points, krillions });
  recordDaily('2035-03-01', 'daily|2035-03-01', sum(300));
  recordDaily('2035-03-01', 'daily|2035-03-01', sum(300)); // a reload of the same finished dive
  let st = loadStats();
  assert.deepEqual([st.played, st.dives, st.dayBest, st.best, st.streak], [1, 1, 300, 300, 1]);
  recordDaily('2035-03-01', 'daily|2035-03-01|r2', sum(520, 1)); // replay
  recordDaily('2035-03-01', 'daily|2035-03-01|r3', sum(410)); // a worse replay
  st = loadStats();
  assert.deepEqual([st.played, st.dives, st.dayBest, st.best, st.streak, st.krillions], [1, 3, 520, 520, 1, 1]);
  recordDaily('2035-03-02', 'daily|2035-03-02', sum(100)); // next day
  st = loadStats();
  assert.deepEqual([st.played, st.dayBest, st.best, st.streak], [2, 100, 520, 2]);
  assert.equal(loadAttempt('2035-03-02'), 1);
  saveAttempt('2035-03-02', 4);
  assert.equal(loadAttempt('2035-03-02'), 4);
  delete globalThis.window;
});

test('replay prompts: the first dive is the shared set, later ones are fresh but deterministic', () => {
  const a = generateDive(ctx, 'ootp-krillion|daily|2035-03-01').map((p) => p.prompt);
  const r2 = generateDive(ctx, 'ootp-krillion|daily|2035-03-01|r2').map((p) => p.prompt);
  assert.deepEqual(generateDive(ctx, 'ootp-krillion|daily|2035-03-01|r2').map((p) => p.prompt), r2);
  assert.notDeepEqual(a, r2);
  assert.equal(new Set(r2).size, 7);
});

// ---------------------------------------------------------------- free-response matching
const minId = index.teamByAbbr.get('MIN').id;
const minPool = { answers: new Map([...ctx.teamPlayers.get(minId).keys()].map((pid) => [pid, {}])) };

test('normalize and editDistance', () => {
  assert.equal(normalize('Jérôme  Roger'), 'jerome roger');
  assert.equal(editDistance('masson', 'mason'), 1);
  assert.equal(editDistance('abc', 'xyz', 2), 3);
});

test('answers: exact, accent-free, last name, and typo all resolve to the right player', () => {
  const mason = byName('Andy Mason');
  assert.deepEqual(resolveAnswer(search, minPool, 'Andy Mason'), { status: 'match', pid: mason.id });
  assert.deepEqual(resolveAnswer(search, minPool, '  andy   MASON '), { status: 'match', pid: mason.id });
  assert.deepEqual(resolveAnswer(search, minPool, 'andy masson'), { status: 'match', pid: mason.id }); // typo
  assert.equal(resolveAnswer(search, minPool, 'andy mazon').pid, mason.id); // typo
  const r = resolveAnswer(search, minPool, 'mason');
  assert.ok(r.status === 'match' || r.status === 'ambiguous'); // two Masons exist in the league
  const adair = byName('Andy Adair');
  assert.equal(resolveAnswer(search, minPool, 'adair').pid, adair.id);
});

test('answers: real-but-wrong players, gibberish and empty input are told apart', () => {
  const outsider = [...index.players.values()].find((p) => !minPool.answers.has(p.id) && p.name.split(' ').length === 2);
  const wrong = resolveAnswer(search, minPool, outsider.name);
  assert.equal(wrong.status, 'not-answer');
  assert.equal(wrong.pid, outsider.id);
  assert.equal(resolveAnswer(search, minPool, 'zzqxv blorp').status, 'unknown');
  assert.equal(resolveAnswer(search, minPool, ' ').status, 'empty');
  assert.equal(resolveAnswer(search, minPool, 'a').status, 'empty');
});

test('answers: a short fuzzy name never matches the wrong person (no false positives for 4-letter input)', () => {
  assert.notEqual(resolveAnswer(search, minPool, 'andz').status, 'match');
});

test('answers: generational suffixes are optional', () => {
  const jr = [...index.players.values()].find((p) => / Jr\.$/.test(p.name));
  if (!jr) return;
  const pool = { answers: new Map([[jr.id, {}]]) };
  assert.equal(resolveAnswer(search, pool, jr.name.replace(/ Jr\.$/, '')).pid, jr.id);
});

// ---------------------------------------------------------------- the daily dive
test('a dive is 7 distinct prompts, deterministic, with variety and always some postseason', () => {
  let priorityPrompts = 0;
  let totalPrompts = 0;
  for (let d = 0; d < 60; d++) {
    const seed = `test|2036-02-${d}`;
    const dive = generateDive(ctx, seed);
    const again = generateDive(ctx, seed);
    assert.deepEqual(dive.map((p) => p.id), again.map((p) => p.id), 'same date -> same dive');
    assert.equal(dive.length, 7);
    assert.equal(new Set(dive.map((p) => p.id)).size, 7, 'no repeated prompt');
    const perKind = {};
    for (const p of dive) perKind[p.kind] = (perKind[p.kind] || 0) + 1;
    assert.ok(Math.max(...Object.values(perKind)) <= CONFIG.maxPerKind, JSON.stringify(perKind));
    for (const slot of CONFIG.postseasonSlots) assert.equal(dive[slot].category, 'postseason');
    for (const p of dive) {
      assert.ok(p.size >= 8 && p.size <= CONFIG.maxPool);
      assert.equal([...p.answers.values()].filter((a) => a.tier === 'krillion').length, Math.max(1, Math.round(p.size * 0.03)));
      assert.ok(!/undefined|NaN/.test(p.prompt + p.context));
      for (const [pid, a] of p.answers) {
        assert.ok(index.players.has(pid));
        assert.ok(a.evidence?.length > 0, `${p.id} missing evidence`);
      }
      totalPrompts++;
      if (CONFIG.focusAbbrs.some((a) => p.prompt.includes(index.teamByAbbr.get(a).full))) priorityPrompts++;
    }
  }
  assert.ok(priorityPrompts / totalPrompts > 0.3, `priority-team share ${(priorityPrompts / totalPrompts).toFixed(2)}`);
});

test('free dive filters: postseason-only and a forced team still give 7 prompts', () => {
  const post = generateDive(ctx, 'f1', { category: 'postseason' });
  assert.equal(post.length, 7);
  assert.ok(post.every((p) => p.category === 'postseason'));
  const min = generateDive(ctx, 'f2', { teamId: minId });
  assert.equal(min.length, 7);
  assert.ok(min.every((p) => p.prompt.includes('Minnesota Twins')), min.map((p) => p.prompt).join(' | '));
});

test('the 2034 World Series note attaches to Washington/Minnesota 2034 prompts', () => {
  const wsh = index.teamByAbbr.get('WSH');
  let found = null;
  for (let i = 0; i < 4000 && !found; i++) {
    const p = generatePuzzle(ctx, makeRng(`m|${i}`), { category: 'postseason', teamId: wsh.id });
    if (p.id === `champion:${wsh.id}:2034` || p.id === `po-team-year:${wsh.id}:2034`) found = p;
  }
  assert.ok(found);
  assert.equal(found.moments[0].title, '2034 World Series');
  assert.match(found.context, /\d+–\d+/);
});
