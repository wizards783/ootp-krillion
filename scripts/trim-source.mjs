#!/usr/bin/env node
// Trims a full OOTP "export database to CSV" folder down to just what the game needs, and writes
// it to data/source/ so it can be committed. The full export is ~180 MB and includes things the
// game never uses (contracts, salaries, scouting ratings, trades, per-game logs, managers...).
//
//   node scripts/trim-source.mjs --src "<path>/import_export/csv" [--max-year 2035] [--out data/source]
//
// Only READS the export folder. Keeps MLB-level rows, seasons <= max-year, and only the columns
// listed below (no ratings, contracts, personality, birthplace, etc.).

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
const SRC = args.src || process.env.OOTP_CSV_DIR;
const MAX_YEAR = Number(args['max-year'] || 2035);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(args.out || path.join(root, 'data', 'source'));
if (!SRC) {
  console.error('Missing --src (the OOTP export folder that contains players.csv).');
  process.exit(1);
}

const read = (name) => parseCsvObjects(fs.readFileSync(path.join(SRC, name), 'utf8'));
const esc = (v) => (/[",\n\r]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
function write(name, cols, rows) {
  fs.mkdirSync(OUT, { recursive: true });
  const lines = [cols.join(',')];
  for (const r of rows) lines.push(cols.map((c) => esc(r[c] ?? '')).join(','));
  fs.writeFileSync(path.join(OUT, name), lines.join('\n') + '\n');
  const kb = Math.round(fs.statSync(path.join(OUT, name)).size / 1024);
  console.log(`  ${name.padEnd(34)} ${String(rows.length).padStart(6)} rows  ${String(kb).padStart(6)} KB`);
}

console.log(`Trimming ${SRC}\n  -> ${OUT} (seasons <= ${MAX_YEAR}, MLB only)`);

// teams
const teams = read('teams.csv').filter((t) => t.level === '1' && t.league_id === MLB_LEAGUE && t.allstar_team !== '1');
const teamIds = new Set(teams.map((t) => t.team_id));
write('teams.csv', ['team_id', 'name', 'abbr', 'nickname', 'league_id', 'level', 'allstar_team'], teams);

const inRange = (r) => Number(r.year) <= MAX_YEAR;
const mlbRow = (r) => r.level_id === '1' && inRange(r) && teamIds.has(r.team_id) && (r.split_id === '1' || r.split_id === '21');

// stats
const BAT = ['player_id', 'year', 'team_id', 'level_id', 'split_id', 'g', 'ab', 'h', 'd', 't', 'hr', 'r', 'rbi', 'sb', 'bb', 'k', 'war'];
const PIT = ['player_id', 'year', 'team_id', 'level_id', 'split_id', 'g', 'gs', 'w', 'l', 's', 'outs', 'k', 'bb', 'er', 'war'];
const bat = read('players_career_batting_stats.csv').filter(mlbRow);
const pit = read('players_career_pitching_stats.csv').filter(mlbRow);
write('players_career_batting_stats.csv', BAT, bat);
write('players_career_pitching_stats.csv', PIT, pit);

// awards (MLB league, known award ids)
const awards = read('players_awards.csv').filter(
  (a) => a.league_id === MLB_LEAGUE && inRange(a) && Number(a.award_id) in AWARDS,
);
write('players_awards.csv', ['player_id', 'league_id', 'team_id', 'award_id', 'year', 'position', 'finish', 'month'], awards);

// team seasons
const th = read('team_history.csv').filter((r) => r.league_id === MLB_LEAGUE && inRange(r) && teamIds.has(r.team_id));
write('team_history.csv', ['team_id', 'year', 'league_id', 'abbr', 'name', 'nickname', 'made_playoffs', 'won_playoffs', 'position_in_division'], th);
const rec = read('team_history_record.csv').filter((r) => r.league_id === MLB_LEAGUE && inRange(r) && teamIds.has(r.team_id));
write('team_history_record.csv', ['team_id', 'year', 'g', 'w', 'l'], rec);

// players: only people who appear above, and only identity columns
const ids = new Set([...bat, ...pit, ...awards].map((r) => r.player_id));
const players = read('players.csv').filter((p) => ids.has(p.player_id));
write('players.csv', ['player_id', 'first_name', 'last_name', 'nick_name', 'position', 'bats', 'throws', 'date_of_birth'], players);

console.log('Done.');
