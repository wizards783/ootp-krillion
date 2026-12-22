#!/usr/bin/env node
// Builds public/data/dataset.json from an OOTP "export database to CSV" folder.
//
//   node scripts/build-data.mjs [--src data/source] [--max-year 2035] [--out public/data/dataset.json]
//
// By default it reads the trimmed CSVs committed in data/source/ (made by `npm run trim`).
// You can also point --src straight at a full OOTP export folder. It only READS --src.
//
// OOTP conventions this relies on (verified against a real export):
//   level_id 1            = MLB
//   split_id 1            = regular season overall,  split_id 21 = playoffs overall
//   players.position      = 1 P, 2 C, 3 1B, 4 2B, 5 3B, 6 SS, 7 LF, 8 CF, 9 RF, 10 DH
//   league_id 200         = the MLB league (awards for other league ids are minor leagues)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsvObjects } from './lib/csv.mjs';
import { AWARDS, MLB_LEAGUE } from './lib/awards.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]]);
    return acc;
  }, []),
);

const MAX_YEAR = Number(args['max-year'] || 2035);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.resolve(args.src || process.env.OOTP_CSV_DIR || path.join(root, 'data', 'source'));
const OUT = path.resolve(args.out || path.join(root, 'public', 'data', 'dataset.json'));

const read = (name) => {
  const file = path.join(SRC, name);
  if (!fs.existsSync(file)) throw new Error(`Missing ${file}`);
  return parseCsvObjects(fs.readFileSync(file, 'utf8'));
};
const num = (v) => (v === '' || v == null ? 0 : Number(v) || 0);
const r2 = (v) => Math.round(num(v) * 100) / 100;

console.log(`Reading ${SRC}\nKeeping seasons <= ${MAX_YEAR}`);

// ---- teams (MLB only, excluding all-star squads) --------------------------------------------
const teamRows = read('teams.csv').filter((t) => t.level === '1' && t.league_id === MLB_LEAGUE && t.allstar_team !== '1');
const teams = teamRows.map((t) => ({ id: num(t.team_id), abbr: t.abbr, name: t.name, nick: t.nickname }));
const mlbTeamIds = new Set(teams.map((t) => t.id));

// ---- players --------------------------------------------------------------------------------
const playerRows = new Map(read('players.csv').map((p) => [p.player_id, p]));

// ---- stats ----------------------------------------------------------------------------------
const keep = (r) => r.level_id === '1' && Number(r.year) <= MAX_YEAR && mlbTeamIds.has(Number(r.team_id));

const bat = [];
const batPO = [];
for (const r of read('players_career_batting_stats.csv')) {
  if (!keep(r)) continue;
  if (r.split_id !== '1' && r.split_id !== '21') continue;
  const row = [
    num(r.player_id), num(r.year), num(r.team_id), num(r.g), num(r.ab), num(r.h), num(r.d), num(r.t),
    num(r.hr), num(r.r), num(r.rbi), num(r.sb), num(r.bb), num(r.k), r2(r.war),
  ];
  (r.split_id === '1' ? bat : batPO).push(row);
}

const pit = [];
const pitPO = [];
for (const r of read('players_career_pitching_stats.csv')) {
  if (!keep(r)) continue;
  if (r.split_id !== '1' && r.split_id !== '21') continue;
  const row = [
    num(r.player_id), num(r.year), num(r.team_id), num(r.g), num(r.gs), num(r.w), num(r.l), num(r.s),
    num(r.outs), num(r.k), num(r.bb), num(r.er), r2(r.war),
  ];
  (r.split_id === '1' ? pit : pitPO).push(row);
}

// ---- awards ---------------------------------------------------------------------------------
const awards = [];
for (const r of read('players_awards.csv')) {
  if (r.league_id !== MLB_LEAGUE) continue;
  if (Number(r.year) > MAX_YEAR) continue;
  if (!(Number(r.award_id) in AWARDS)) continue;
  awards.push([num(r.player_id), num(r.award_id), num(r.year), num(r.team_id), num(r.finish), num(r.position), num(r.month)]);
}

// ---- team seasons (record + playoff / champion flags) ------------------------------------------
const records = new Map(
  read('team_history_record.csv').map((r) => [`${r.team_id}:${r.year}`, [num(r.w), num(r.l)]]),
);
const teamYears = read('team_history.csv')
  .filter((r) => r.league_id === MLB_LEAGUE && Number(r.year) <= MAX_YEAR && mlbTeamIds.has(Number(r.team_id)))
  .map((r) => {
    const [w, l] = records.get(`${r.team_id}:${r.year}`) || [0, 0];
    return [num(r.team_id), num(r.year), r.abbr, `${r.name} ${r.nickname}`.trim(), num(r.made_playoffs), num(r.won_playoffs), num(r.position_in_division), w, l];
  });

// ---- players that actually appear in MLB through MAX_YEAR -------------------------------------
const seen = new Set();
for (const rows of [bat, pit, batPO, pitPO]) for (const r of rows) seen.add(r[0]);
for (const a of awards) seen.add(a[0]);

const players = [];
for (const id of [...seen].sort((a, b) => a - b)) {
  const p = playerRows.get(String(id));
  if (!p) continue;
  const birthYear = Number((p.date_of_birth || '').split('-')[0]) || 0;
  players.push([id, `${p.first_name} ${p.last_name}`.trim(), num(p.position), num(p.bats), num(p.throws), birthYear, (p.nick_name || '').trim()]);
}
const playerIds = new Set(players.map((p) => p[0]));
const clean = (rows) => rows.filter((r) => playerIds.has(r[0]));

const dataset = {
  meta: {
    league: 'Major League Baseball Sim1',
    game: 'OOTP Baseball 25',
    maxYear: MAX_YEAR,
    minYear: Math.min(...bat.map((r) => r[1])),
    generatedAt: new Date().toISOString(),
    columns: {
      players: ['id', 'name', 'pos', 'bats', 'throws', 'birthYear', 'nick'],
      bat: ['pid', 'year', 'tid', 'g', 'ab', 'h', 'd', 't', 'hr', 'r', 'rbi', 'sb', 'bb', 'k', 'war'],
      pit: ['pid', 'year', 'tid', 'g', 'gs', 'w', 'l', 'sv', 'outs', 'k', 'bb', 'er', 'war'],
      awards: ['pid', 'awardId', 'year', 'tid', 'finish', 'position', 'month'],
      teamYears: ['tid', 'year', 'abbr', 'name', 'madePlayoffs', 'wonTitle', 'divPos', 'w', 'l'],
    },
  },
  awardNames: Object.fromEntries(Object.entries(AWARDS).map(([id, a]) => [id, { key: a.key, name: a.name }])),
  teams,
  teamYears,
  players,
  bat: clean(bat),
  pit: clean(pit),
  batPO: clean(batPO),
  pitPO: clean(pitPO),
  awards: clean(awards),
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(dataset));
const kb = Math.round(fs.statSync(OUT).size / 1024);
console.log(`Wrote ${OUT} (${kb} KB)`);
console.log(
  `  players ${players.length}, teams ${teams.length}, bat ${dataset.bat.length}, pit ${dataset.pit.length}, ` +
    `batPO ${dataset.batPO.length}, pitPO ${dataset.pitPO.length}, awards ${dataset.awards.length}, teamYears ${teamYears.length}`,
);

// ---- sanity checks ---------------------------------------------------------------------------
const byAward = {};
for (const a of dataset.awards) byAward[a[1]] = (byAward[a[1]] || 0) + 1;
console.log('  awards by id:', JSON.stringify(byAward));
const champs = teamYears.filter((r) => r[5] === 1).map((r) => `${r[1]} ${r[2]}`);
console.log('  champions:', champs.join(', '));
