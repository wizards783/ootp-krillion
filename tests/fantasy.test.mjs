import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CONFIG, TIERS } from '../src/config.js';
import { HOUSEHOLD_NAMES, TEMPLATES, buildFantasyIndex, finalize, generateDive, lastNameOf, makeFantasyContext, poss } from '../src/lib/fantasy.js';
import { buildSearch, resolveAnswer } from '../src/lib/search.js';
import { obscurity, shareText } from '../src/lib/game.js';
import { TOPICS } from '../src/topics.js';
import { findPrivate } from '../scripts/lib/privacy.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const text = fs.readFileSync(path.join(root, 'public', 'data', 'fantasy.json'), 'utf8');
const raw = JSON.parse(text);
const index = buildFantasyIndex(raw);
const ctx = makeFantasyContext(index);
const search = buildSearch(index);
const byName = (n) => [...index.players.values()].find((p) => p.name === n);
const days = Array.from({ length: 300 }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10));

// ---------------------------------------------------------------- privacy
test('fantasy.json holds nothing private and no unexpected fields', () => {
  assert.deepEqual(findPrivate(text), []);
  assert.deepEqual(Object.keys(raw).sort(), ['columns', 'meta', 'players', 'seasons']);
  assert.deepEqual(Object.keys(raw.meta).sort(), ['maxYear', 'minYear']);
  for (const s of Object.values(raw.seasons)) {
    assert.deepEqual(Object.keys(s).sort(), ['days', 'draft', 'playoffs', 'stints', 'teams', 'totals']);
    for (const t of Object.values(s.teams)) {
      assert.equal(t.length, 4);
      for (const o of t[1]) assert.match(o, /^\S+$/, 'owners are single-word nicknames, never first + last names');
    }
  }
});

test('the privacy check catches what it should', () => {
  for (const bad of ['{9AFE3F5C-0000-4015-9934-A224F29E2BFD}', 'espn_s2', 'someone@example.com', 'https://x.y', 'ESPNFAN123456', 'C:\\Users\\x', '"call_them"'])
    assert.equal(findPrivate(bad).length > 0, true, bad);
});

// ---------------------------------------------------------------- data
test('stats follow the player from team to team (Pete Alonso, 2023)', () => {
  const pid = byName('Pete Alonso').id;
  const st = index.stints.filter((x) => x.pid === pid && x.year === 2023);
  assert.deepEqual(st.map((x) => [x.team.owners[0], x.how, x.st.HR]), [['Yosh', 'D', 20], ['Insane', 'T', 26]]);
});

test('people are followed across years, and co-owned teams count for both owners', () => {
  const teamNames = new Set(index.ownerSeasons.filter((o) => o.owner === 'Luke').map((o) => o.team.name));
  assert.ok(teamNames.size > 2);
  const shared = index.ownerSeasons.filter((o) => o.year === 2022 && o.team.owners.length === 2);
  assert.deepEqual(shared.map((o) => o.owner).sort(), ['Shawn', 'Yosh']);
  assert.equal([...index.teams.values()].filter((t) => t.finish === 1).length, 7);
});

// ---------------------------------------------------------------- the daily dive
test('daily dives: 7 distinct prompts, same for everyone, postseason slots kept, scored by the shared tiers', () => {
  const tiers = new Map(TIERS.map((t) => [t.key, t.points]));
  const kinds = new Set();
  for (const d of days) {
    const dive = generateDive(ctx, `fantasy-krillion|daily|${d}`);
    assert.deepEqual(dive.map((p) => p.id), generateDive(ctx, `fantasy-krillion|daily|${d}`).map((p) => p.id));
    assert.equal(new Set(dive.map((p) => p.id)).size, CONFIG.promptsPerDive, d);
    for (const slot of CONFIG.postseasonSlots) assert.equal(dive[slot].category, 'postseason');
    const people = {};
    for (const p of dive) {
      kinds.add(p.kind);
      for (const x of p.subjects) people[x] = (people[x] || 0) + 1;
      assert.ok(p.size >= 8 && p.size <= CONFIG.maxPool);
      assert.ok(!/undefined|NaN|null/.test(p.prompt + p.context), p.prompt);
      for (const [pid, a] of p.answers) {
        assert.ok(index.players.has(pid));
        assert.ok(a.evidence && !/undefined|NaN/.test(a.evidence), `${p.id}: ${a.evidence}`);
        assert.equal(a.points, tiers.get(a.tier));
      }
    }
    assert.equal(new Set(dive.map((p) => p.kind)).size, CONFIG.promptsPerDive, `${d}: seven different kinds of prompt`);
    assert.ok(dive.every((p) => [...p.answers.values()].some((a) => a.points === CONFIG.maxPointsPerPrompt)), `${d}: a perfect dive is possible`);
    assert.ok(Math.max(0, ...Object.values(people)) <= CONFIG.maxPerKind, `${d}: ${JSON.stringify(people)}`);
  }
  const active = Object.keys(TEMPLATES).filter((k) => CONFIG.fantasyWeights[k] > 0);
  assert.deepEqual([...kinds].sort(), active.sort(), 'every active template gets used');
  assert.deepEqual(Object.keys(CONFIG.fantasyWeights).sort(), Object.keys(TEMPLATES).sort());
});

test('free dive: every person in the filter gets 7 distinct prompts, all about them', () => {
  const people = TOPICS.find((t) => t.id === 'fantasy').filters(index).map((f) => f.value);
  assert.ok(people.length > 10);
  for (const who of people) {
    const dive = generateDive(ctx, `f|${who}`, { teamId: who });
    assert.equal(new Set(dive.map((p) => p.id)).size, 7, who);
    assert.ok(dive.every((p) => p.subjects.includes(who)), `${who}: ${dive.map((p) => p.prompt).join(' | ')}`);
  }
});

test('dailies before the expansion keep their prompts and scoring; that day on and free dives get the new ones', () => {
  const seed = 'fantasy-krillion|daily|2026-12-22';
  const old = generateDive(ctx, seed, { date: '2026-12-22' });
  assert.deepEqual(old.map((p) => p.id), [
    'owner-loyal:Kona:2', 'champion-stat:W:7', 'playoff-stat:Insane:R:50', 'pickup-stat:any:SB:10',
    'owner-year:Brandoli:2020', 'champion:2020', 'draft-year:2024:3',
  ]);
  assert.equal(old[6].answers.get(byName('Spencer Strider').id).tier, 'krillion');
  const now = generateDive(ctx, seed).map((p) => p.id);
  assert.notDeepEqual(now, old.map((p) => p.id));
  assert.deepEqual(generateDive(ctx, seed, { date: '2026-12-23' }).map((p) => p.id), now);
});

// ---------------------------------------------------------------- scoring
test('scoring: well-known players are never worth much, and points follow fame within a prompt', () => {
  const stars = ['James Wood', 'Paul Skenes', 'Jackson Chourio', 'Shohei Ohtani', 'Spencer Strider'].map((n) => byName(n).id);
  let seen = 0;
  for (const d of days) {
    for (const p of generateDive(ctx, `fantasy-krillion|daily|${d}`)) {
      const ranked = [...p.answers].sort((a, b) => a[1].rank - b[1].rank);
      ranked.reduce((prev, [pid, a]) => (assert.ok(a.points >= prev, `${p.id}: ${pid}`), a.points), 0);
      for (const pid of stars) {
        if (!p.answers.has(pid)) continue;
        seen++;
        assert.ok(p.answers.get(pid).points <= 45, `${p.id}: ${index.players.get(pid).name} ${p.answers.get(pid).points}`);
      }
      for (const [pid, a] of p.answers) if (a.tier === 'krillion') assert.ok(index.players.get(pid).standing >= 0.4);
    }
  }
  assert.ok(seen > 100);
  // even as the least famous answer in the pool
  const top = [...index.players.values()].filter((p) => p.standing <= byName('James Wood').standing);
  const all = finalize(ctx, 'owner-year', { params: 'x', prompt: '', pool: new Map(top.map((p) => [p.id, 'x'])) });
  assert.ok(all.answers.get(byName('James Wood').id).points <= 45);
});

test('fame: standing covers everyone, and every household name is a real player here', () => {
  assert.equal(byName('Shohei Ohtani').standing, 0);
  assert.equal(Math.max(...[...index.players.values()].map((p) => p.standing)), 1);
  for (const n of HOUSEHOLD_NAMES) assert.ok(byName(n).standing < 0.25, n);
  assert.deepEqual([obscurity(0), obscurity(1)], [0, 1]);
  for (let x = 0; x < 1; x += 0.01) assert.ok(obscurity(x + 0.01) >= obscurity(x));
});

test('last names for the "starts with" prompts', () => {
  const want = {
    'Elly De La Cruz': 'De La Cruz', 'Hyun Jin Ryu': 'Ryu', 'Luis Garcia Jr.': 'Garcia', 'Daniel Ponce de Leon': 'Ponce de Leon',
    'Simeon Woods Richardson': 'Woods Richardson', 'Michael A. Taylor': 'Taylor', 'J.T. Realmuto': 'Realmuto', 'Tommy La Stella': 'La Stella',
  };
  for (const [name, last] of Object.entries(want)) assert.equal(lastNameOf(name), last);
});

// ---------------------------------------------------------------- answers
test('answers: accents, initials, multi-word last names, and players who share a name', () => {
  const pool = (...names) => ({ answers: new Map(names.map((n) => [byName(n).id, {}])) });
  const ok = (p, typed, name) => assert.deepEqual(resolveAnswer(search, p, typed), { status: 'match', pid: byName(name).id }, typed);
  const all = pool('Elly De La Cruz', 'J.T. Realmuto', 'Pete Crow-Armstrong', 'Ronald Acuna Jr.');
  ok(all, 'de la cruz', 'Elly De La Cruz');
  ok(all, 'jt realmuto', 'J.T. Realmuto');
  ok(all, 'crow armstrong', 'Pete Crow-Armstrong');
  ok(all, 'Ronald Acuña', 'Ronald Acuna Jr.');
  ok(pool('Max Muncy (ATH)'), 'max muncy', 'Max Muncy (ATH)');
  ok(pool('Max Muncy (LAD)'), 'muncy', 'Max Muncy (LAD)');
  ok(pool('Max Muncy (LAD)', 'Max Muncy (ATH)'), 'max muncy ath', 'Max Muncy (ATH)');
});

test('wording and saves: possessives, share title, and separate storage per topic', async () => {
  assert.equal(poss('Luke'), 'Luke’s');
  assert.equal(poss('Teeps'), 'Teeps’');
  assert.match(shareText([], { date: '2027-04-01', title: 'Fantasy Krillion' }), /^Fantasy Krillion 04\/01\/27\n/);
  const mem = new Map();
  globalThis.window = { localStorage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) } };
  const { loadStats, recordDaily, loadAttempt, saveAttempt } = await import('../src/lib/storage.js');
  recordDaily('2027-04-01', 'daily|2027-04-01', { points: 200, krillions: 0 }, 'fantasy:');
  saveAttempt('2027-04-01', 3, 'fantasy:');
  assert.equal(loadStats('fantasy:').best, 200);
  assert.equal(loadStats().best, 0, 'the OOTP game is untouched');
  assert.deepEqual([loadAttempt('2027-04-01', 'fantasy:'), loadAttempt('2027-04-01')], [3, 1]);
  delete globalThis.window;
});
