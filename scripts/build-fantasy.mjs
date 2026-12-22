// Builds public/data/fantasy.json (committed) from the fantasy league's private history file.
//
//   npm run build-fantasy -- --src "<folder>/league_history.json"
//
// The source file lives outside this repo. Only the fields listed here are copied, people appear only by
// nickname, and the build stops if anything that looks like an account id, email, link or path turns up.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPrivate } from './lib/privacy.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = process.argv.indexOf('--src');
const src = at > 0 ? process.argv[at + 1] : null;
if (!src || !fs.existsSync(src)) {
  console.error('Usage: npm run build-fantasy -- --src "<folder>/league_history.json"');
  process.exit(1);
}
const raw = JSON.parse(fs.readFileSync(src, 'utf8'));

const BAT = ['H', 'HR', 'R', 'RBI', 'SB'];
const PIT = ['K', 'W', 'SV', 'HLD', 'QS'];
const keep = (row, all, want) => (row ? want.map((c) => row[all.indexOf(c)]) : 0);
const bat = (row) => keep(row, raw.stat_columns.bat, BAT);
const pit = (row) => keep(row, raw.stat_columns.pit, PIT);
// Team names can hold invisible filler characters and double spaces.
const clean = (s) => s.replace(/[\u3164\u200b-\u200f\ufeff]/g, '').replace(/\s+/g, ' ').trim();

const seasons = {};
const used = new Set();
for (const [year, s] of Object.entries(raw.seasons)) {
  const teams = {};
  for (const [id, [name, owners, finish, , record]] of Object.entries(s.teams)) teams[id] = [clean(name), owners, finish, record];

  const playoffs = new Set();
  for (const [, bracket, home, , away] of s.matchups) if (bracket === 'W') [home, away].forEach((t) => t && playoffs.add(t));

  const stints = [];
  const totals = {};
  for (const [pid, rows] of Object.entries(s.history)) {
    rows.forEach(([team, from, to, how], i) => {
      if (!team) return; // free agency
      const [mlb, b, p] = s.stats[pid].stints[i];
      stints.push([Number(pid), team, from, to, how, mlb, bat(b), pit(p)]);
    });
  }
  for (const [pid, st] of Object.entries(s.stats)) {
    totals[pid] = [st.mlb, bat(st.bat), pit(st.pit)];
    used.add(pid);
  }
  const draft = s.draft.map(([round, , team, pid]) => [round, team, pid]);
  draft.forEach(([, , pid]) => used.add(String(pid)));
  seasons[year] = { days: s.days, teams, playoffs: [...playoffs], draft, stints, totals };
}

const years = Object.keys(seasons).map(Number);
const out = {
  meta: { minYear: Math.min(...years), maxYear: Math.max(...years) },
  columns: { bat: BAT, pit: PIT },
  players: Object.fromEntries([...used].filter((id) => raw.players[id]).map((id) => [id, raw.players[id]])),
  seasons,
};

const text = JSON.stringify(out);
const problems = findPrivate(text);
if (problems.length) {
  console.error('Stopped: this looks private, so nothing was written:', problems);
  process.exit(1);
}
const dest = path.join(root, 'public', 'data', 'fantasy.json');
fs.writeFileSync(dest, text);
console.log(`Wrote public/data/fantasy.json (${Math.round(text.length / 1024)} KB, ${Object.keys(out.players).length} players, ${years.length} seasons)`);
