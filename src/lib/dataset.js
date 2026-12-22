// Turns the compact dataset.json (arrays of arrays) into indexed objects the game can query.
import { computeFame } from './fame.js';

export const POS_NAMES = { 1: 'P', 2: 'C', 3: '1B', 4: '2B', 5: '3B', 6: 'SS', 7: 'LF', 8: 'CF', 9: 'RF', 10: 'DH' };

const toObjects = (cols, rows) =>
  rows.map((r) => {
    const o = {};
    for (let i = 0; i < cols.length; i++) o[cols[i]] = r[i];
    return o;
  });

// Stats a player can "lead MLB" in. Totals are summed across teams for players traded mid-year.
export const LEADER_STATS = {
  hr: { label: 'home runs', unit: 'HR' },
  rbi: { label: 'RBI', unit: 'RBI' },
  sb: { label: 'stolen bases', unit: 'SB' },
  h: { label: 'hits', unit: 'H' },
  r: { label: 'runs scored', unit: 'R' },
  bb: { label: 'walks', unit: 'BB' },
  w: { label: 'wins', unit: 'W' },
  sv: { label: 'saves', unit: 'SV' },
  pk: { label: 'strikeouts (pitching)', unit: 'K' },
  war: { label: 'WAR', unit: 'WAR' },
};
const BAT_LEADS = ['hr', 'rbi', 'sb', 'h', 'r', 'bb'];

// Fills p.leads = [{stat, year, value}] with every MLB-wide single-season league lead.
function computeLeaders(players) {
  const totals = new Map(); // "stat:year" -> Map(pid -> {sum, tid, best})
  const add = (stat, year, pid, v, tid) => {
    const key = `${stat}:${year}`;
    let m = totals.get(key);
    if (!m) totals.set(key, (m = new Map()));
    let e = m.get(pid);
    if (!e) m.set(pid, (e = { sum: 0, tid, best: -Infinity }));
    e.sum += v;
    if (v > e.best) {
      e.best = v; // the team he did the most of it for
      e.tid = tid;
    }
  };
  for (const p of players.values()) {
    p.leads = [];
    for (const r of p.bat) {
      for (const st of BAT_LEADS) add(st, r.year, p.id, r[st], r.tid);
      add('war', r.year, p.id, r.war, r.tid);
    }
    for (const r of p.pit) {
      add('w', r.year, p.id, r.w, r.tid);
      add('sv', r.year, p.id, r.sv, r.tid);
      add('pk', r.year, p.id, r.k, r.tid);
      add('war', r.year, p.id, r.war, r.tid);
    }
  }
  for (const [key, m] of totals) {
    const [stat, year] = key.split(':');
    let max = 0;
    for (const e of m.values()) if (e.sum > max) max = e.sum;
    if (max <= 0) continue;
    for (const [pid, e] of m) {
      if (Math.abs(e.sum - max) < 1e-9) {
        players.get(pid).leads.push({ stat, year: Number(year), value: stat === 'war' ? Math.round(e.sum * 10) / 10 : e.sum, tid: e.tid });
      }
    }
  }
}

export function buildIndex(raw) {
  const cols = raw.meta.columns;
  // teams.csv stores the city in `name` and the nickname separately
  const teams = raw.teams.map((t) => ({ ...t, full: `${t.name} ${t.nick}`.trim() }));
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const teamByAbbr = new Map(teams.map((t) => [t.abbr, t]));

  const players = new Map();
  for (const o of toObjects(cols.players, raw.players)) {
    players.set(o.id, {
      ...o,
      posName: POS_NAMES[o.pos] || '?',
      bat: [],
      pit: [],
      batPO: [],
      pitPO: [],
      awards: [],
      teamIds: new Set(),
      y0: Infinity,
      y1: -Infinity,
      fame: 0,
    });
  }

  const attach = (rows, colNames, field, regular) => {
    for (const o of toObjects(colNames, rows)) {
      const p = players.get(o.pid);
      if (!p) continue;
      p[field].push(o);
      if (regular) p.teamIds.add(o.tid);
      if (o.year < p.y0) p.y0 = o.year;
      if (o.year > p.y1) p.y1 = o.year;
    }
  };
  attach(raw.bat, cols.bat, 'bat', true);
  attach(raw.pit, cols.pit, 'pit', true);
  attach(raw.batPO, cols.bat, 'batPO', false);
  attach(raw.pitPO, cols.pit, 'pitPO', false);

  const awardMeta = raw.awardNames;
  for (const o of toObjects(cols.awards, raw.awards)) {
    const p = players.get(o.pid);
    if (!p) continue;
    const meta = awardMeta[o.awardId];
    p.awards.push({ ...o, key: meta.key, name: meta.name });
  }

  const teamYears = new Map();
  const champions = new Map(); // year -> team id
  for (const o of toObjects(cols.teamYears, raw.teamYears)) {
    teamYears.set(`${o.tid}:${o.year}`, o);
    if (o.wonTitle) champions.set(o.year, o.tid);
  }

  computeLeaders(players);
  for (const p of players.values()) {
    if (p.y0 === Infinity) p.y0 = p.y1 = 0;
    p.fame = computeFame(p);
  }

  return {
    meta: raw.meta,
    teams,
    teamById,
    teamByAbbr,
    players,
    teamYears,
    champions,
    awardNames: awardMeta,
  };
}

// "Andy Mason · 2B · MIN · 2024–2035" (used to tell same-named players apart)
export function playerLabel(index, p) {
  const abbrs = [...p.teamIds].map((id) => index.teamById.get(id)?.abbr).filter(Boolean);
  const years = p.y0 === p.y1 ? `${p.y0}` : `${p.y0}–${p.y1}`;
  return `${p.name} · ${p.posName} · ${abbrs.slice(0, 3).join('/')}${abbrs.length > 3 ? '+' : ''} · ${years}`;
}
