// The fantasy baseball topic: turns fantasy.json into an index, and holds its prompt templates.
//
// People ("owners") are followed across years by nickname, whatever their team was called that season.
// A co-owned team counts for each of its owners. Stats credited to an owner are what a player did in that
// owner's starting lineup: bench days never count (the data is built that way).
import { CONFIG } from '../config.js';
import { rankByStanding, rankPool } from './game.js';
import { createGenerator } from './generator.js';
import { pick } from './rng.js';
import { normalize } from './search.js';

const s = (n) => (n === 1 ? '' : 's');
export const poss = (name) => (/s$/i.test(name) ? `${name}’` : `${name}’s`);
const listOf = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]);
const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'}`;

const MLB = {
  ARI: 'Diamondbacks', ATL: 'Braves', BAL: 'Orioles', BOS: 'Red Sox', CHC: 'Cubs', CHW: 'White Sox', CIN: 'Reds',
  CLE: 'Guardians/Indians', COL: 'Rockies', DET: 'Tigers', HOU: 'Astros', KC: 'Royals', LAA: 'Angels', LAD: 'Dodgers',
  MIA: 'Marlins', MIL: 'Brewers', MIN: 'Twins', NYM: 'Mets', NYY: 'Yankees', PHI: 'Phillies', PIT: 'Pirates',
  SD: 'Padres', SEA: 'Mariners', SF: 'Giants', STL: 'Cardinals', TB: 'Rays', TEX: 'Rangers', TOR: 'Blue Jays',
  WSH: 'Nationals', ATH: 'Athletics', OAK: 'Athletics',
};

// Prompt stats. `season` / `career` are the thresholds a prompt may ask for.
const STATS = {
  HR: { verb: (n) => `hit ${n}+ home runs`, season: [5, 10, 15, 20, 25, 30], career: [15, 25, 40, 50] },
  RBI: { verb: (n) => `drove in ${n}+ runs`, season: [30, 50, 70, 90], career: [60, 100, 150] },
  R: { verb: (n) => `scored ${n}+ runs`, season: [30, 50, 70, 90], career: [60, 100, 150] },
  H: { verb: (n) => `had ${n}+ hits`, season: [50, 80, 110, 140], career: [100, 150, 250] },
  SB: { verb: (n) => `stole ${n}+ bases`, season: [5, 10, 20, 30], career: [10, 20, 40] },
  K: { verb: (n) => `struck out ${n}+ batters`, season: [50, 80, 120, 160], career: [100, 150, 250] },
  W: { verb: (n) => `won ${n}+ games on the mound`, season: [4, 7, 10], career: [8, 12, 20] },
  SV: { verb: (n) => `saved ${n}+ games`, season: [3, 8, 15, 25], career: [10, 20, 40] },
  QS: { verb: (n) => `threw ${n}+ quality starts`, season: [5, 8, 12, 15], career: [10, 20, 30] },
  HLD: { verb: (n) => `recorded ${n}+ holds`, season: [3, 5, 10], career: [5, 10, 15] },
};
const STAT_KEYS = Object.keys(STATS);
const LINEUP_NOTE = 'Only days in the starting lineup count.';

const addStats = (into, from) => {
  for (const k of STAT_KEYS) into[k] = (into[k] || 0) + (from[k] || 0);
  return into;
};
function statText(st) {
  const parts = ['HR', 'RBI', 'SB', 'W', 'SV', 'K', 'HLD'].filter((k) => st[k] > 0).map((k) => `${st[k]} ${k}`);
  return parts.slice(0, 3).join(', ');
}

// How well known a player is to this league: real-life production, how early people drafted them, and how
// much of each season someone had them rostered. The shortened 2020 season is scaled up.
function seasonFame(st, year) {
  const score = st.HR + 0.25 * (st.R + st.RBI) + 0.6 * st.SB + 0.25 * st.K + 2.5 * st.W + 1.5 * st.SV + 0.3 * st.HLD;
  return (score * (year === 2020 ? 2.5 : 1)) / 20;
}

// One player's fame from what each season was worth. The best season counts most and older ones fade, so a
// young star outranks a veteran who was ordinary for seven years.
const SEASON_WEIGHTS = [1, 0.6, 0.35, 0.2, 0.1, 0.05, 0.05];
const FADE_PER_YEAR = 0.94;
function fameFrom(seasons, maxYear) {
  return [...seasons]
    .map(([year, v]) => v * FADE_PER_YEAR ** (maxYear - year))
    .sort((a, b) => b - a)
    .reduce((sum, v, i) => sum + v * (SEASON_WEIGHTS[i] ?? 0.05), 0);
}

// Famous for what they did in baseball before 2020, which this data can't see.
// They count as at least this well known.
export const HOUSEHOLD_NAMES = [
  'Miguel Cabrera', 'Buster Posey', 'Yadier Molina', 'Joey Votto', 'Zack Greinke', 'Stephen Strasburg',
  'Madison Bumgarner', 'Robinson Cano', 'Ryan Braun', 'David Price', 'Jon Lester', 'Jake Arrieta', 'Corey Kluber',
  'Andrew McCutchen', 'Josh Donaldson', 'Evan Longoria', 'Adam Wainwright', 'Jason Heyward', 'Ryan Zimmerman',
  'Edwin Encarnacion', 'Yasiel Puig', 'Johnny Cueto', 'Dallas Keuchel', 'Khris Davis',
];
const HOUSEHOLD_FAME = 12; // roughly the 250th best-known player

// "Elly De La Cruz" -> "De La Cruz", "Hyun Jin Ryu" -> "Ryu", "Luis Garcia Jr." -> "Garcia"
const TWO_WORD_LAST = ['Woods Richardson', 'Ponce de Leon'];
export function lastNameOf(name) {
  const bare = name.replace(/\s(Jr\.?|Sr\.?|II|III|IV)$/, '');
  const known = TWO_WORD_LAST.find((l) => bare.endsWith(` ${l}`));
  if (known) return known;
  const words = bare.split(' ');
  const particle = words.findIndex((w, i) => i > 0 && /^(de|la|del|van|von|st\.)$/i.test(w));
  return words.slice(particle > 0 ? particle : -1).join(' ');
}

export function buildFantasyIndex(raw) {
  const cols = raw.columns;
  const toStats = (bat, pit) => {
    const o = {};
    cols.bat.forEach((c, i) => (o[c] = bat ? bat[i] : 0));
    cols.pit.forEach((c, i) => (o[c] = pit ? pit[i] : 0));
    return o;
  };

  const players = new Map();
  for (const [id, [name, pos]] of Object.entries(raw.players)) {
    players.set(Number(id), { id: Number(id), name, matchName: name, nick: '', pos, fame: 0, fameBefore: 0, standing: 1, mlb: '' });
  }
  // What each season adds to a player's fame. `fameBefore` is the older plain sum, kept for past dailies.
  const seasonValue = new Map();
  const addFame = (pid, year, v) => {
    players.get(pid).fameBefore += v;
    if (!seasonValue.has(pid)) seasonValue.set(pid, new Map());
    const m = seasonValue.get(pid);
    m.set(year, (m.get(year) || 0) + v);
  };
  const totals = []; // full MLB seasons, whoever had the player

  const teams = new Map(); // "2023:6" -> season team
  const stints = [];
  const drafts = [];
  for (const [y, season] of Object.entries(raw.seasons)) {
    const year = Number(y);
    const size = Object.keys(season.teams).length;
    const [first, last] = season.days;
    const length = last - first + 1;
    for (const [id, [name, owners, finish, record]] of Object.entries(season.teams)) {
      teams.set(`${year}:${id}`, { year, name, owners, finish, record, size, playoffs: season.playoffs.includes(Number(id)) });
    }
    for (const [pid, tid, from, to, how, mlb, bat, pit] of season.stints) {
      stints.push({ pid, team: teams.get(`${year}:${tid}`), year, from, to, days: to - from + 1, atEnd: to === last, allYear: from === first && to === last, how, mlb, st: toStats(bat, pit) });
      addFame(pid, year, (2 * (to - from + 1)) / length);
    }
    for (const [round, tid, pid] of season.draft) {
      drafts.push({ pid, round, year, team: teams.get(`${year}:${tid}`) });
      addFame(pid, year, Math.max(0, 26 - round) / 5);
    }
    for (const [pid, [mlb, bat, pit]] of Object.entries(season.totals)) {
      const p = players.get(Number(pid));
      if (!p) continue;
      const st = toStats(bat, pit);
      totals.push({ pid: p.id, year, st });
      addFame(p.id, year, seasonFame(st, year));
      if (mlb.length) p.mlb = mlb[mlb.length - 1];
    }
  }

  for (const [pid, seasons] of seasonValue) {
    const p = players.get(pid);
    p.fame = fameFrom(seasons, raw.meta.maxYear);
    if (HOUSEHOLD_NAMES.includes(p.name)) p.fame = Math.max(p.fame, HOUSEHOLD_FAME);
  }
  [...players.values()]
    .sort((a, b) => b.fame - a.fame || a.id - b.id)
    .forEach((p, i, all) => (p.standing = i / (all.length - 1)));

  // Two players can share a name (Max Muncy, Will Smith): show each one's MLB team to tell them apart.
  const byName = new Map();
  for (const p of players.values()) {
    const key = normalize(p.name);
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(p);
  }
  for (const same of byName.values()) {
    if (same.length < 2) continue;
    for (const p of same) {
      p.name = `${p.matchName} (${p.mlb && same.filter((q) => q.mlb === p.mlb).length === 1 ? p.mlb : p.pos})`;
      p.nick = p.name;
    }
  }

  const ownerSeasons = [...teams.values()].flatMap((t) => t.owners.map((owner) => ({ owner, team: t, year: t.year })));
  const owners = [...new Set(ownerSeasons.map((o) => o.owner))].sort((a, b) => a.localeCompare(b));
  return {
    players, teams, stints, drafts, totals, ownerSeasons, owners,
    meta: { ...raw.meta, league: 'our league', game: 'fantasy baseball' },
  };
}

// Lookups built once: everything each owner got out of each player, by season and in total.
export function makeFantasyContext(index) {
  const byOwner = new Map(); // owner -> pid -> { total, seasons: Map(year -> {st, days}), stints: [] }
  for (const o of index.owners) byOwner.set(o, new Map());
  for (const x of index.stints) {
    for (const owner of x.team.owners) {
      const m = byOwner.get(owner);
      let r = m.get(x.pid);
      if (!r) m.set(x.pid, (r = { total: {}, seasons: new Map(), stints: [] }));
      addStats(r.total, x.st);
      if (!r.seasons.has(x.year)) r.seasons.set(x.year, { st: {}, days: 0 });
      const ys = r.seasons.get(x.year);
      addStats(ys.st, x.st);
      ys.days += x.days;
      r.stints.push(x);
    }
  }

  // The same by team and season, so league-wide prompts don't count a co-owned team twice.
  const bySeason = new Map();
  for (const x of index.stints) {
    const key = `${x.year}:${x.team.owners[0]}:${x.pid}`;
    let r = bySeason.get(key);
    if (!r) bySeason.set(key, (r = { pid: x.pid, team: x.team, year: x.year, st: {}, days: 0, stints: [] }));
    addStats(r.st, x.st);
    r.days += x.days;
    r.stints.push(x);
  }
  return { index, byOwner, teamSeasons: [...bySeason.values()] };
}

// Picking a random owner-season (not a random owner) means people who have played longer come up more.
function chooseSeason(ctx, rng, opts, test = () => true) {
  const list = ctx.index.ownerSeasons.filter((o) => (!opts.teamId || o.owner === opts.teamId) && test(o));
  return list.length ? pick(rng, list) : null;
}
const chooseOwner = (ctx, rng, opts) => chooseSeason(ctx, rng, opts)?.owner ?? null;

const teamOwners = (t) => listOf(t.owners);
const yearsText = (years) => [...years].sort((a, b) => a - b).join(', ');
function teamContext(t) {
  const [w, l, d] = t.record;
  return `${t.name} · ${w}–${l}–${d} · ${t.finish === 1 ? 'league champions' : `finished ${ordinal(t.finish)} of ${t.size}`}`;
}

// Everyone on one team in one season; `test` picks which stints count.
function rosterPool(ctx, team, test = () => true) {
  const m = new Map();
  for (const x of ctx.index.stints) {
    if (x.team !== team || !test(x)) continue;
    const r = m.get(x.pid) || { st: {}, days: 0 };
    addStats(r.st, x.st);
    r.days += x.days;
    m.set(x.pid, r);
  }
  return new Map([...m].map(([pid, r]) => [pid, `${statText(r.st) || 'no lineup stats'} · ${r.days} day${s(r.days)}`]));
}

// Players who finished a season on any of these teams.
function finishedOn(ctx, test) {
  const m = new Map();
  for (const x of ctx.index.stints) {
    if (!x.atEnd || !test(x.team)) continue;
    if (!m.has(x.pid)) m.set(x.pid, []);
    m.get(x.pid).push(`${x.year} ${teamOwners(x.team)}`);
  }
  return new Map([...m].map(([pid, list]) => [pid, list.join(', ')]));
}

// Collects a pool from a list: `note` returns the evidence for an item, or a falsy value to leave it out.
function poolFrom(list, note) {
  const m = new Map();
  for (const x of list) {
    const text = note(x);
    if (!text) continue;
    if (!m.has(x.pid)) m.set(x.pid, new Set());
    m.get(x.pid).add(text);
  }
  return new Map([...m].map(([pid, set]) => [pid, [...set].join(', ')]));
}
const ownedBy = (team, owner) => !owner || team.owners.includes(owner);
const inYear = (x) => `${teamOwners(x.team)} ${x.year}`;
const pickYear = (ctx, rng) => pick(rng, [...new Set(ctx.index.stints.map((x) => x.year))]);

// Pairs of stats asked for together, with the thresholds for each.
const COMBOS = [
  ['HR', 'SB', [[10, 10], [15, 5], [15, 15], [20, 10], [20, 20]]],
  ['HR', 'RBI', [[15, 50], [20, 70], [25, 80]]],
  ['R', 'SB', [[40, 10], [60, 15], [70, 20]]],
  ['W', 'K', [[5, 60], [8, 100], [10, 150]]],
  ['QS', 'K', [[8, 80], [12, 120]]],
  ['SV', 'K', [[5, 30], [10, 40], [20, 50]]],
  ['W', 'SV', [[2, 5], [3, 10]]],
];
function pickCombo(rng) {
  const [a, b, levels] = pick(rng, COMBOS);
  const [n, m] = pick(rng, levels);
  return {
    params: `${a}${n}+${b}${m}`, verb: `${STATS[a].verb(n)} and ${STATS[b].verb(m)}`,
    test: (st) => st[a] >= n && st[b] >= m, text: (st) => `${st[a]} ${a}, ${st[b]} ${b}`,
  };
}

const LETTERS = [...'ABCDEFGHIJKLMNOPRSTVWY'];
const startsWith = (ctx, pid, letter) => normalize(lastNameOf(ctx.index.players.get(pid).matchName)).startsWith(letter.toLowerCase());

const GROUPS = [
  ['catcher', ['C']], ['first baseman', ['1B']], ['second baseman', ['2B']], ['third baseman', ['3B']],
  ['shortstop', ['SS']], ['outfielder', ['LF', 'CF', 'RF']], ['starting pitcher', ['SP']], ['relief pitcher', ['RP']],
];

export const TEMPLATES = {
  // ------------------------------------------------------------------ regular season
  'owner-year': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const o = chooseSeason(ctx, rng, opts);
      if (!o) return null;
      return {
        params: `${o.team.owners.join('+')}:${o.year}`, subjects: o.team.owners,
        prompt: `Name a player who was on ${poss(teamOwners(o.team))} team at any point in ${o.year}`,
        pool: rosterPool(ctx, o.team), context: teamContext(o.team),
      };
    },
  },

  'owner-season-stat': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const owner = chooseOwner(ctx, rng, opts);
      if (!owner) return null;
      const stat = pick(rng, STAT_KEYS);
      const n = pick(rng, STATS[stat].season);
      const pool = new Map();
      for (const [pid, r] of ctx.byOwner.get(owner)) {
        const best = [...r.seasons].reduce((a, b) => (b[1].st[stat] > a[1].st[stat] ? b : a));
        if (best[1].st[stat] >= n) pool.set(pid, `${best[1].st[stat]} ${stat} in ${best[0]}`);
      }
      return {
        params: `${owner}:${stat}:${n}`, subjects: [owner], pool, context: LINEUP_NOTE,
        prompt: `Name a player who ${STATS[stat].verb(n)} for ${owner} in a single season`,
      };
    },
  },

  'owner-career-stat': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const owner = chooseOwner(ctx, rng, opts);
      if (!owner) return null;
      const stat = pick(rng, STAT_KEYS);
      const n = pick(rng, STATS[stat].career);
      const pool = new Map();
      for (const [pid, r] of ctx.byOwner.get(owner)) {
        if (r.total[stat] >= n) pool.set(pid, `${r.total[stat]} ${stat} (${yearsText(r.seasons.keys())})`);
      }
      return {
        params: `${owner}:${stat}:${n}`, subjects: [owner], pool, context: `All seasons added together. ${LINEUP_NOTE}`,
        prompt: `Name a player who ${STATS[stat].verb(n)} for ${owner} across all seasons combined`,
      };
    },
  },

  'owner-drafted': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const owner = chooseOwner(ctx, rng, opts);
      if (!owner) return null;
      const max = pick(rng, [3, 5, 10, 25]);
      const seen = new Map();
      for (const d of ctx.index.drafts) {
        if (d.round > max || !d.team.owners.includes(owner)) continue;
        if (!seen.has(d.pid)) seen.set(d.pid, []);
        seen.get(d.pid).push(`${d.year} round ${d.round}`);
      }
      return {
        params: `${owner}:${max}`, subjects: [owner], pool: new Map([...seen].map(([pid, l]) => [pid, l.join(', ')])),
        prompt: max === 25 ? `Name a player ${owner} has drafted in any year` : `Name a player ${owner} has drafted in the first ${max} rounds`,
      };
    },
  },

  'owner-loyal': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const owner = chooseOwner(ctx, rng, opts);
      if (!owner) return null;
      const n = pick(rng, [2, 3, 4]);
      const pool = new Map();
      for (const [pid, r] of ctx.byOwner.get(owner)) if (r.seasons.size >= n) pool.set(pid, yearsText(r.seasons.keys()));
      return {
        params: `${owner}:${n}`, subjects: [owner], pool,
        prompt: `Name a player who has been on ${poss(owner)} team in ${n} or more different seasons`,
      };
    },
  },

  'owner-position': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const owner = chooseOwner(ctx, rng, opts);
      if (!owner) return null;
      const g = pick(rng, GROUPS);
      const pool = new Map();
      for (const [pid, r] of ctx.byOwner.get(owner)) {
        if (g[1].includes(ctx.index.players.get(pid).pos)) pool.set(pid, `${yearsText(r.seasons.keys())}${statText(r.total) ? ` · ${statText(r.total)}` : ''}`);
      }
      return {
        params: `${owner}:${g[0]}`, subjects: [owner], pool, context: 'Position is the player’s main one on ESPN.',
        prompt: `Name a ${g[0]} who has been on ${poss(owner)} team in any season`,
      };
    },
  },

  'owner-mlb': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const owner = chooseOwner(ctx, rng, opts);
      if (!owner) return null;
      const club = pick(rng, [...new Set(Object.values(MLB))]);
      const years = new Map();
      for (const [pid, r] of ctx.byOwner.get(owner)) {
        for (const x of r.stints) {
          if (!x.mlb.some((a) => MLB[a] === club)) continue;
          if (!years.has(pid)) years.set(pid, new Set());
          years.get(pid).add(x.year);
        }
      }
      return {
        params: `${owner}:${club}`, subjects: [owner], pool: new Map([...years].map(([pid, y]) => [pid, yearsText(y)])),
        context: 'The player had to appear for that MLB club while on the fantasy team.',
        prompt: `Name a player who was on ${poss(owner)} team while playing for the ${club}`,
      };
    },
  },

  'two-owners': {
    category: 'regular', usesTeam: true, maxPool: 300,
    build(ctx, rng, opts) {
      const a = chooseOwner(ctx, rng, opts);
      const b = chooseSeason(ctx, rng, {}, (o) => o.owner !== a)?.owner;
      if (!a || !b) return null;
      const [x, y] = opts.teamId ? [a, b] : [a, b].sort();
      const stat = pick(rng, ['HR', 'RBI', 'K', 'SV', 'SB']);
      const n = STATS[stat].season[pick(rng, [0, 1])];
      const pool = new Map();
      for (const [pid, r] of ctx.byOwner.get(x)) {
        const q = ctx.byOwner.get(y).get(pid);
        if (q && r.total[stat] >= n && q.total[stat] >= n) pool.set(pid, `${x} ${r.total[stat]} ${stat}, ${y} ${q.total[stat]} ${stat}`);
      }
      return {
        params: `${[x, y].sort().join('+')}:${stat}:${n}`, subjects: [x, y], pool, context: `All seasons added together. ${LINEUP_NOTE}`,
        prompt: `Name a player who ${STATS[stat].verb(n)} for ${x} and also for ${y}`,
      };
    },
  },

  'pickup-stat': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const owner = opts.teamId || (rng() < 0.6 ? chooseOwner(ctx, rng, opts) : null);
      const stat = pick(rng, ['HR', 'RBI', 'SB', 'K', 'W', 'SV']);
      const n = pick(rng, STATS[stat].season);
      const pool = new Map();
      const best = new Map();
      for (const x of ctx.index.stints) {
        if (x.how !== 'P' || x.st[stat] < n || (owner && !x.team.owners.includes(owner))) continue;
        if (x.st[stat] <= (best.get(x.pid) || 0)) continue;
        best.set(x.pid, x.st[stat]);
        pool.set(x.pid, `${x.st[stat]} ${stat} for ${teamOwners(x.team)} in ${x.year}`);
      }
      return {
        params: `${owner || 'any'}:${stat}:${n}`, subjects: owner ? [owner] : [], pool,
        context: `One continuous stay after a free agent or waiver pickup. ${LINEUP_NOTE}`,
        prompt: owner ? `Name a player ${owner} picked up in-season who then ${STATS[stat].verb(n)} for ${owner}` : `Name an in-season pickup who then ${STATS[stat].verb(n)} for the team that added them`,
      };
    },
  },

  traded: {
    category: 'regular', usesTeam: true, minPool: 8,
    build(ctx, rng, opts) {
      const owner = opts.teamId || (rng() < 0.6 ? chooseOwner(ctx, rng, opts) : null);
      const seen = new Map();
      for (const x of ctx.index.stints) {
        if (x.how !== 'T' || (owner && !x.team.owners.includes(owner))) continue;
        if (!seen.has(x.pid)) seen.set(x.pid, []);
        seen.get(x.pid).push(`to ${teamOwners(x.team)} in ${x.year}`);
      }
      return {
        params: owner || 'any', subjects: owner ? [owner] : [], pool: new Map([...seen].map(([pid, l]) => [pid, l.join(', ')])),
        prompt: owner ? `Name a player ${owner} has acquired in a trade` : 'Name a player who has been traded in our league',
      };
    },
  },

  journeyman: {
    category: 'regular', usesTeam: false,
    build(ctx, rng) {
      const n = pick(rng, [7, 8, 9, 10]);
      const who = new Map();
      for (const [owner, m] of ctx.byOwner) {
        for (const pid of m.keys()) {
          if (!who.has(pid)) who.set(pid, []);
          who.get(pid).push(owner);
        }
      }
      const pool = new Map([...who].filter(([, l]) => l.length >= n).map(([pid, l]) => [pid, `${l.length} people: ${l.join(', ')}`]));
      return { params: `${n}`, pool, prompt: `Name a player who has been on teams run by ${n} or more different people` };
    },
  },

  'draft-year': {
    category: 'regular', usesTeam: false,
    build(ctx, rng) {
      const { minYear, maxYear } = ctx.index.meta;
      const year = pick(rng, [null, ...Array.from({ length: maxYear - minYear + 1 }, (_, i) => minYear + i)]);
      const max = year ? pick(rng, [2, 3, 5]) : 1;
      const seen = new Map();
      for (const d of ctx.index.drafts) {
        if (d.round > max || (year && d.year !== year)) continue;
        if (!seen.has(d.pid)) seen.set(d.pid, []);
        seen.get(d.pid).push(year ? `round ${d.round}, ${teamOwners(d.team)}` : `${d.year} ${teamOwners(d.team)}`);
      }
      return {
        params: `${year || 'any'}:${max}`, pool: new Map([...seen].map(([pid, l]) => [pid, l.join(', ')])),
        prompt: year ? `Name a player taken in the first ${max} rounds of our ${year} draft` : 'Name a player taken in the first round of any of our drafts',
      };
    },
  },

  // ------------------------------------------------------------------ postseason
  champion: {
    category: 'postseason', usesTeam: true,
    build(ctx, rng, opts) {
      const o = chooseSeason(ctx, rng, opts, (x) => x.team.finish === 1);
      if (!o) return null;
      return {
        params: `${o.year}`, subjects: o.team.owners, context: teamContext(o.team),
        prompt: `Name a player who finished the season on ${poss(teamOwners(o.team))} ${o.year} championship team`,
        pool: rosterPool(ctx, o.team, (x) => x.atEnd),
      };
    },
  },

  'runner-up': {
    category: 'postseason', usesTeam: true,
    build(ctx, rng, opts) {
      const o = chooseSeason(ctx, rng, opts, (x) => x.team.finish === 2);
      if (!o) return null;
      return {
        params: `${o.year}`, subjects: o.team.owners, context: teamContext(o.team),
        prompt: `Name a player who finished ${o.year} on ${poss(teamOwners(o.team))} team, which lost in the final`,
        pool: rosterPool(ctx, o.team, (x) => x.atEnd),
      };
    },
  },

  'champion-stat': {
    category: 'postseason', usesTeam: false,
    build(ctx, rng) {
      const stat = pick(rng, STAT_KEYS);
      const n = pick(rng, STATS[stat].season);
      const pool = new Map();
      for (const m of ctx.byOwner) {
        for (const [pid, r] of m[1]) {
          for (const [year, ys] of r.seasons) {
            const t = r.stints.find((x) => x.year === year).team;
            if (t.finish === 1 && ys.st[stat] >= n) pool.set(pid, `${pool.has(pid) ? `${pool.get(pid)}, ` : ''}${ys.st[stat]} ${stat} for ${m[0]} in ${year}`);
          }
        }
      }
      return {
        params: `${stat}:${n}`, pool, context: LINEUP_NOTE,
        prompt: `Name a player who ${STATS[stat].verb(n)} in a season for that year’s league champion`,
      };
    },
  },

  'any-champion': {
    category: 'postseason', usesTeam: false,
    build(ctx) {
      return {
        params: 'any', prompt: 'Name a player who finished a season on a league championship team',
        pool: finishedOn(ctx, (t) => t.finish === 1),
      };
    },
  },

  'playoff-team': {
    category: 'postseason', usesTeam: true,
    build(ctx, rng, opts) {
      const o = chooseSeason(ctx, rng, opts, (x) => x.team.playoffs && x.team.finish > 2);
      if (!o) return null;
      return {
        params: `${o.team.owners.join('+')}:${o.year}`, subjects: o.team.owners, context: teamContext(o.team),
        prompt: `Name a player who finished the season on ${poss(teamOwners(o.team))} ${o.year} playoff team`,
        pool: rosterPool(ctx, o.team, (x) => x.atEnd),
      };
    },
  },

  'playoff-stat': {
    category: 'postseason', usesTeam: true,
    build(ctx, rng, opts) {
      const owner = chooseSeason(ctx, rng, opts, (x) => x.team.playoffs)?.owner;
      if (!owner) return null;
      const years = new Set(ctx.index.ownerSeasons.filter((x) => x.owner === owner && x.team.playoffs).map((x) => x.year));
      const stat = pick(rng, STAT_KEYS);
      const n = pick(rng, STATS[stat].season);
      const pool = new Map();
      for (const [pid, r] of ctx.byOwner.get(owner)) {
        const hits = [...r.seasons].filter(([year, ys]) => years.has(year) && ys.st[stat] >= n);
        if (hits.length) pool.set(pid, hits.map(([year, ys]) => `${ys.st[stat]} ${stat} in ${year}`).join(', '));
      }
      return {
        params: `${owner}:${stat}:${n}`, subjects: [owner], pool, context: `Playoff seasons: ${yearsText(years)}. ${LINEUP_NOTE}`,
        prompt: `Name a player who ${STATS[stat].verb(n)} for ${owner} in a season ${owner} made the playoffs`,
      };
    },
  },

  'owner-playoffs': {
    category: 'postseason', usesTeam: true,
    build(ctx, rng, opts) {
      const owner = chooseSeason(ctx, rng, opts, (x) => x.team.playoffs)?.owner;
      if (!owner) return null;
      const years = ctx.index.ownerSeasons.filter((x) => x.owner === owner && x.team.playoffs).map((x) => x.year);
      if (years.length < 2) return null; // same as playoff-team
      return {
        params: owner, subjects: [owner], context: `Playoff seasons: ${yearsText(years)}`,
        prompt: `Name a player who finished a season on one of ${poss(owner)} playoff teams`,
        pool: finishedOn(ctx, (t) => t.playoffs && t.owners.includes(owner)),
      };
    },
  },

  // ------------------------------------------------------------------ added 2026-12-23: regular season
  'owner-year-stat': {
    category: 'regular', usesTeam: true, minPool: 10,
    build(ctx, rng, opts) {
      const o = chooseSeason(ctx, rng, opts);
      if (!o) return null;
      const stat = pick(rng, STAT_KEYS);
      const n = pick(rng, STATS[stat].season.slice(0, 2));
      return {
        params: `${o.team.owners.join('+')}:${o.year}:${stat}:${n}`, subjects: o.team.owners, context: `${teamContext(o.team)}. ${LINEUP_NOTE}`,
        prompt: `Name a player who ${STATS[stat].verb(n)} for ${teamOwners(o.team)} in ${o.year}`,
        pool: poolFrom(ctx.teamSeasons, (x) => x.team === o.team && x.st[stat] >= n && `${x.st[stat]} ${stat}`),
      };
    },
  },

  'owner-combo': {
    category: 'regular', usesTeam: true, minPool: 10,
    build(ctx, rng, opts) {
      const owner = chooseOwner(ctx, rng, opts);
      if (!owner) return null;
      const c = pickCombo(rng);
      return {
        params: `${owner}:${c.params}`, subjects: [owner], context: `Both in the same season. ${LINEUP_NOTE}`,
        prompt: `Name a player who ${c.verb} for ${owner} in one season`,
        pool: poolFrom(ctx.teamSeasons, (x) => ownedBy(x.team, owner) && c.test(x.st) && `${c.text(x.st)} in ${x.year}`),
      };
    },
  },

  'league-combo': {
    category: 'regular', usesTeam: false,
    build(ctx, rng) {
      const c = pickCombo(rng);
      return {
        params: c.params, context: `Both in the same season, for the same person. ${LINEUP_NOTE}`,
        prompt: `Name a player who ${c.verb} in one season for anyone in our league`,
        pool: poolFrom(ctx.teamSeasons, (x) => c.test(x.st) && `${c.text(x.st)} for ${inYear(x)}`),
      };
    },
  },

  'owner-letter': {
    category: 'regular', usesTeam: true, minPool: 10,
    build(ctx, rng, opts) {
      const owner = chooseOwner(ctx, rng, opts);
      if (!owner) return null;
      const letter = pick(rng, LETTERS);
      return {
        params: `${owner}:${letter}`, subjects: [owner], context: 'Any season, any length of stay.',
        prompt: `Name a player whose last name starts with ${letter} who has been on ${poss(owner)} team`,
        pool: poolFrom(ctx.teamSeasons, (x) => ownedBy(x.team, owner) && startsWith(ctx, x.pid, letter) && String(x.year)),
      };
    },
  },

  'league-letter': {
    category: 'regular', usesTeam: false,
    build(ctx, rng) {
      const letter = pick(rng, LETTERS);
      const stat = pick(rng, ['HR', 'SB', 'K', 'SV', 'W']);
      const n = STATS[stat].season[pick(rng, [0, 1])];
      return {
        params: `${letter}:${stat}:${n}`, context: LINEUP_NOTE,
        prompt: `Name a player whose last name starts with ${letter} who ${STATS[stat].verb(n)} in a season for anyone in our league`,
        pool: poolFrom(ctx.teamSeasons, (x) => x.st[stat] >= n && startsWith(ctx, x.pid, letter) && `${x.st[stat]} ${stat} for ${inYear(x)}`),
      };
    },
  },

  'owner-brief': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const owner = chooseOwner(ctx, rng, opts);
      if (!owner) return null;
      const max = pick(rng, [3, 7, 14]);
      const stat = pick(rng, ['HR', 'RBI', 'K', 'W', 'SV', 'SB']);
      return {
        params: `${owner}:${max}:${stat}`, subjects: [owner], context: `All of that season's days on the team added together. ${LINEUP_NOTE}`,
        prompt: `Name a player who spent ${max} days or fewer on ${poss(owner)} team in a season but still ${{ HR: 'homered', RBI: 'drove in a run', K: 'struck out a batter', W: 'won a game', SV: 'got a save', SB: 'stole a base' }[stat]} for ${owner}`,
        pool: poolFrom(ctx.teamSeasons, (x) => ownedBy(x.team, owner) && x.days <= max && x.st[stat] > 0 && `${x.st[stat]} ${stat} in ${x.days} day${s(x.days)}, ${x.year}`),
      };
    },
  },

  'owner-returned': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const owner = chooseOwner(ctx, rng, opts);
      if (!owner) return null;
      // a gap between stays: the data can split one stay in two
      const stays = (x) => {
        const l = [...x.stints].sort((a, b) => a.from - b.from);
        return l.filter((y, i) => i === 0 || y.from > l[i - 1].to + 1).length;
      };
      return {
        params: owner, subjects: [owner], context: 'Dropped or traded away, then brought back before the season ended.',
        prompt: `Name a player who left ${poss(owner)} team and came back in the same season`,
        pool: poolFrom(ctx.teamSeasons, (x) => ownedBy(x.team, owner) && stays(x) > 1 && `${stays(x)} stays in ${x.year}`),
      };
    },
  },

  'owner-all-year': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const owner = opts.teamId || (rng() < 0.7 ? chooseOwner(ctx, rng, opts) : null);
      const year = owner ? null : pickYear(ctx, rng);
      return {
        params: owner || `any:${year}`, subjects: owner ? [owner] : [], context: 'On the roster from the first day of the season to the last.',
        prompt: owner ? `Name a player ${owner} kept for an entire season, first day to last` : `Name a player who spent all of ${year} on one team, first day to last`,
        pool: poolFrom(ctx.index.stints, (x) => x.allYear && ownedBy(x.team, owner) && (!year || x.year === year) && (owner ? String(x.year) : teamOwners(x.team))),
      };
    },
  },

  'both-owners': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const a = chooseOwner(ctx, rng, opts);
      const b = chooseSeason(ctx, rng, {}, (o) => o.owner !== a)?.owner;
      if (!a || !b) return null;
      const [x, y] = opts.teamId ? [a, b] : [a, b].sort();
      const [label, spots] = pick(rng, [['hitter', null], ['starting pitcher', ['SP']], ['relief pitcher', ['RP']]]);
      const pool = new Map();
      for (const [pid, r] of ctx.byOwner.get(x)) {
        const q = ctx.byOwner.get(y).get(pid);
        const { pos } = ctx.index.players.get(pid);
        if (q && (spots ? spots.includes(pos) : !/P$/.test(pos))) pool.set(pid, `${x} ${yearsText(r.seasons.keys())}; ${y} ${yearsText(q.seasons.keys())}`);
      }
      return {
        params: `${[x, y].sort().join('+')}:${label}`, subjects: [x, y], pool, context: 'Any seasons, not necessarily the same one.',
        prompt: `Name a ${label} who has been on both ${poss(x)} and ${poss(y)} teams`,
      };
    },
  },

  'same-season-owners': {
    category: 'regular', usesTeam: true, minPool: 10,
    build(ctx, rng, opts) {
      const a = chooseOwner(ctx, rng, opts);
      const b = chooseSeason(ctx, rng, {}, (o) => o.owner !== a)?.owner;
      if (!a || !b) return null;
      const [x, y] = opts.teamId ? [a, b] : [a, b].sort();
      const pool = new Map();
      for (const [pid, r] of ctx.byOwner.get(x)) {
        const q = ctx.byOwner.get(y).get(pid);
        // two different teams: co-owners sharing one doesn't count
        const years = [...r.seasons.keys()].filter((yr) => q?.stints.some((m) => m.year === yr && r.stints.some((n) => n.year === yr && n.team !== m.team)));
        if (years.length) pool.set(pid, yearsText(years));
      }
      return {
        params: [x, y].sort().join('+'), subjects: [x, y], pool, context: 'Any season, but both teams in the same one.',
        prompt: `Name a player who was on both ${poss(x)} and ${poss(y)} teams in the same season`,
      };
    },
  },

  'draft-rounds': {
    category: 'regular', usesTeam: false,
    build(ctx, rng) {
      const year = pickYear(ctx, rng);
      const rounds = Math.max(...ctx.index.drafts.filter((d) => d.year === year).map((d) => d.round));
      const from = pick(rng, [6, 9, 12, 15, 18, 21].filter((r) => r + 2 <= rounds));
      return {
        params: `${year}:${from}`, prompt: `Name a player taken in rounds ${from} to ${from + 2} of our ${year} draft`,
        pool: poolFrom(ctx.index.drafts, (d) => d.year === year && d.round >= from && d.round <= from + 2 && `round ${d.round}, ${teamOwners(d.team)}`),
      };
    },
  },

  'draft-steal': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const owner = opts.teamId || (rng() < 0.4 ? chooseOwner(ctx, rng, opts) : null);
      const min = pick(rng, [10, 15, 20]);
      const stat = pick(rng, STAT_KEYS);
      const n = pick(rng, STATS[stat].season);
      const round = new Map(ctx.index.drafts.map((d) => [`${d.year}:${d.team.owners[0]}:${d.pid}`, d.round]));
      return {
        params: `${owner || 'any'}:${min}:${stat}:${n}`, subjects: owner ? [owner] : [], context: `Same season as the draft. ${LINEUP_NOTE}`,
        prompt: `Name a player ${owner ? `${owner} drafted` : 'drafted'} in round ${min} or later who ${STATS[stat].verb(n)} for ${owner || 'the team that drafted them'} that season`,
        pool: poolFrom(ctx.teamSeasons, (x) => {
          const r = round.get(`${x.year}:${x.team.owners[0]}:${x.pid}`);
          return r >= min && ownedBy(x.team, owner) && x.st[stat] >= n && `round ${r}, ${x.st[stat]} ${stat} for ${inYear(x)}`;
        }),
      };
    },
  },

  'draft-gone': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const owner = opts.teamId || (rng() < 0.5 ? chooseOwner(ctx, rng, opts) : null);
      const max = pick(rng, owner ? [5, 10, 15] : [3, 5, 8]);
      const year = owner ? null : pickYear(ctx, rng);
      const kept = new Set(ctx.index.stints.filter((x) => x.atEnd).map((x) => `${x.year}:${x.team.owners[0]}:${x.pid}`));
      return {
        params: `${owner || year}:${max}`, subjects: owner ? [owner] : [], context: 'Traded or dropped, and not on that team on the last day.',
        prompt: owner
          ? `Name a player ${owner} drafted in the first ${max} rounds who wasn’t on ${poss(owner)} team by the end of that season`
          : `Name a player drafted in the first ${max} rounds in ${year} who didn’t finish the season with the team that drafted them`,
        pool: poolFrom(ctx.index.drafts, (d) => d.round <= max && (!year || d.year === year) && ownedBy(d.team, owner)
          && !kept.has(`${d.year}:${d.team.owners[0]}:${d.pid}`) && `round ${d.round}, ${inYear(d)}`),
      };
    },
  },

  'draft-repeat': {
    category: 'regular', usesTeam: false,
    build(ctx, rng) {
      const people = rng() < 0.5;
      const n = pick(rng, people ? [3, 4, 5] : [4, 5, 6]);
      const seen = new Map();
      for (const d of ctx.index.drafts) {
        if (!seen.has(d.pid)) seen.set(d.pid, new Set());
        if (people) d.team.owners.forEach((o) => seen.get(d.pid).add(o));
        else seen.get(d.pid).add(d.year);
      }
      return {
        params: `${people ? 'people' : 'years'}:${n}`, context: people ? 'A co-owned team counts for each owner.' : '',
        prompt: people ? `Name a player who has been drafted by ${n} or more different people` : `Name a player who has been taken in ${n} or more of our drafts`,
        pool: new Map([...seen].filter(([, set]) => set.size >= n).map(([pid, set]) => [pid, people ? [...set].join(', ') : yearsText(set)])),
      };
    },
  },

  undrafted: {
    category: 'regular', usesTeam: false,
    build(ctx, rng) {
      const year = pickYear(ctx, rng);
      const stat = pick(rng, STAT_KEYS);
      const n = pick(rng, STATS[stat].season);
      const drafted = new Set(ctx.index.drafts.filter((d) => d.year === year).map((d) => d.pid));
      const owned = new Set(ctx.index.stints.filter((x) => x.year === year).map((x) => x.pid));
      return {
        params: `${year}:${stat}:${n}`, context: 'Full MLB season stats. Someone in our league had to roster them that year.',
        prompt: `Name a player who went undrafted in our ${year} draft, got picked up, and ${STATS[stat].verb(n)} in MLB that year`,
        pool: poolFrom(ctx.index.totals, (x) => x.year === year && owned.has(x.pid) && !drafted.has(x.pid) && x.st[stat] >= n && `${x.st[stat]} ${stat}`),
      };
    },
  },

  'traded-year': {
    category: 'regular', usesTeam: false, minPool: 10,
    build(ctx, rng) {
      const year = pickYear(ctx, rng);
      return {
        params: `${year}`, prompt: `Name a player who was traded in our league during ${year}`,
        pool: poolFrom(ctx.index.stints, (x) => x.how === 'T' && x.year === year && `to ${teamOwners(x.team)}`),
      };
    },
  },

  'stat-many-owners': {
    category: 'regular', usesTeam: false,
    build(ctx, rng) {
      const people = pick(rng, [2, 3, 4]);
      const stat = pick(rng, STAT_KEYS);
      const n = pick(rng, STATS[stat].season.slice(0, 3));
      const who = new Map();
      for (const [owner, m] of ctx.byOwner) {
        for (const [pid, r] of m) {
          if (r.total[stat] < n) continue;
          if (!who.has(pid)) who.set(pid, []);
          who.get(pid).push(`${owner} ${r.total[stat]}`);
        }
      }
      return {
        params: `${people}:${stat}:${n}`, context: `All seasons with each person added together. ${LINEUP_NOTE}`,
        prompt: `Name a player who ${STATS[stat].verb(n)} for each of ${people} or more different people`,
        pool: new Map([...who].filter(([, l]) => l.length >= people).map(([pid, l]) => [pid, `${stat}: ${l.join(', ')}`])),
      };
    },
  },

  'league-top': {
    category: 'regular', usesTeam: false,
    build(ctx, rng) {
      const year = pickYear(ctx, rng);
      const stat = pick(rng, STAT_KEYS);
      const top = pick(rng, [25, 40]);
      const sums = new Map();
      for (const x of ctx.teamSeasons) if (x.year === year) sums.set(x.pid, (sums.get(x.pid) || 0) + x.st[stat]);
      const cut = [...sums.values()].sort((a, b) => b - a)[top - 1];
      if (!cut) return null;
      return {
        params: `${year}:${stat}:${top}`, context: `Everyone they played for that year added together, ties included. ${LINEUP_NOTE}`,
        prompt: `Name a player who was top ${top} in our league in ${{ HR: 'home runs', RBI: 'RBI', R: 'runs', H: 'hits', SB: 'stolen bases', K: 'pitching strikeouts', W: 'wins', SV: 'saves', QS: 'quality starts', HLD: 'holds' }[stat]} in ${year}`,
        pool: new Map([...sums].filter(([, v]) => v >= cut).map(([pid, v]) => [pid, `${v} ${stat}`])),
      };
    },
  },

  'league-mlb': {
    category: 'regular', usesTeam: false,
    build(ctx, rng) {
      const club = pick(rng, [...new Set(Object.values(MLB))]);
      const [label, test] = pick(rng, [
        ['pitcher', (p) => /P$/.test(p.pos)], ['hitter', (p) => !/P$/.test(p.pos)],
      ]);
      const year = rng() < 0.4 ? pickYear(ctx, rng) : null;
      return {
        params: `${club}:${label}:${year || 'any'}`, context: 'The player had to appear for that MLB club while on someone’s roster.',
        prompt: `Name a ${label} someone in our league rostered while they played for the ${club}${year ? ` in ${year}` : ''}`,
        pool: poolFrom(ctx.index.stints, (x) => (!year || x.year === year) && x.mlb.some((a) => MLB[a] === club) && test(ctx.index.players.get(x.pid)) && inYear(x)),
      };
    },
  },

  teammates: {
    category: 'regular', usesTeam: false,
    build(ctx, rng) {
      const year = pickYear(ctx, rng);
      // stars only: the prompt is hopeless if nobody remembers who had them
      const stars = ctx.index.stints.filter((x) => x.year === year && x.days >= 60 && ctx.index.players.get(x.pid).standing < 0.03);
      const star = pick(rng, [...new Set(stars.map((x) => x.pid))]);
      const his = ctx.index.stints.filter((x) => x.pid === star && x.year === year);
      const overlaps = (x) => x.pid !== star && his.some((h) => h.team === x.team && x.from <= h.to && x.to >= h.from);
      const { name } = ctx.index.players.get(star);
      return {
        params: `${star}:${year}`, context: 'On the same fantasy team at the same time, for any number of days.',
        prompt: `Name a player who was a fantasy teammate of ${name} in ${year}`,
        pool: poolFrom(ctx.index.stints, (x) => overlaps(x) && `${poss(teamOwners(x.team))} team`),
      };
    },
  },

  'last-place': {
    category: 'regular', usesTeam: false,
    build(ctx, rng) {
      const last = [...ctx.index.teams.values()].filter((t) => t.finish === t.size);
      const team = rng() < 0.7 ? pick(rng, last) : null;
      return {
        params: team ? `${team.year}` : 'any', subjects: team ? team.owners : [], context: team ? teamContext(team) : '',
        prompt: team ? `Name a player who finished ${team.year} on ${poss(teamOwners(team))} last-place team` : 'Name a player who finished a season on our league’s last-place team',
        pool: finishedOn(ctx, (t) => (team ? t === team : last.includes(t))),
      };
    },
  },

  // ------------------------------------------------------------------ added 2026-12-23: postseason
  'champion-drafted': {
    category: 'postseason', usesTeam: false,
    build(ctx, rng) {
      const min = pick(rng, [1, 10, 15]);
      return {
        params: `${min}`, context: 'Whether or not they were still there at the end.',
        prompt: `Name a player drafted ${min > 1 ? `in round ${min} or later ` : ''}by a team that won the title that same year`,
        pool: poolFrom(ctx.index.drafts, (d) => d.team.finish === 1 && d.round >= min && `round ${d.round}, ${inYear(d)}`),
      };
    },
  },

  'champion-pickup': {
    category: 'postseason', usesTeam: false,
    build(ctx, rng) {
      const finalists = rng() < 0.4;
      return {
        params: finalists ? 'finalists' : 'champions', context: 'Free agent and waiver pickups, still on the team on the last day.',
        prompt: `Name an in-season pickup who finished the year on ${finalists ? 'a team that reached our final' : 'our championship team'}`,
        pool: poolFrom(ctx.index.stints, (x) => x.how === 'P' && x.atEnd && x.team.finish <= (finalists ? 2 : 1) && inYear(x)),
      };
    },
  },

  'finalist-position': {
    category: 'postseason', usesTeam: false,
    build(ctx, rng) {
      const [label, spots] = pick(rng, GROUPS);
      const pool = finishedOn(ctx, (t) => t.finish <= 2);
      for (const pid of [...pool.keys()]) if (!spots.includes(ctx.index.players.get(pid).pos)) pool.delete(pid);
      return {
        params: label, pool, context: 'Champions and runners-up, any year. Position is the player’s main one on ESPN.',
        prompt: `Name ${/^[aeiou]/.test(label) ? 'an' : 'a'} ${label} who finished a season on a team that reached our final`,
      };
    },
  },

  'final-year': {
    category: 'postseason', usesTeam: false,
    build(ctx, rng) {
      const year = pickYear(ctx, rng);
      const [a, b] = [1, 2].map((f) => [...ctx.index.teams.values()].find((t) => t.year === year && t.finish === f));
      return {
        params: `${year}`, subjects: [...a.owners, ...b.owners], context: `${teamOwners(a)} beat ${teamOwners(b)}.`,
        prompt: `Name a player who finished ${year} on either team in the final: ${poss(teamOwners(a))} or ${poss(teamOwners(b))}`,
        pool: finishedOn(ctx, (t) => t === a || t === b),
      };
    },
  },

  'playoff-year-stat': {
    category: 'postseason', usesTeam: false,
    build(ctx, rng) {
      const year = pickYear(ctx, rng);
      const stat = pick(rng, STAT_KEYS);
      const n = pick(rng, STATS[stat].season);
      return {
        params: `${year}:${stat}:${n}`, context: `Full-season totals for that team. ${LINEUP_NOTE}`,
        prompt: `Name a player who ${STATS[stat].verb(n)} in ${year} for a team that made our playoffs`,
        pool: poolFrom(ctx.teamSeasons, (x) => x.year === year && x.team.playoffs && x.st[stat] >= n && `${x.st[stat]} ${stat} for ${teamOwners(x.team)}`),
      };
    },
  },

  'playoff-letter': {
    category: 'postseason', usesTeam: false,
    build(ctx, rng) {
      const letter = pick(rng, LETTERS);
      const pool = finishedOn(ctx, (t) => t.playoffs);
      for (const pid of [...pool.keys()]) if (!startsWith(ctx, pid, letter)) pool.delete(pid);
      return { params: letter, pool, prompt: `Name a player whose last name starts with ${letter} who finished a season on a playoff team` };
    },
  },

  'playoff-regular': {
    category: 'postseason', usesTeam: false,
    build(ctx, rng) {
      const n = pick(rng, [2, 3, 4]);
      const years = new Map();
      for (const x of ctx.index.stints) {
        if (!x.atEnd || !x.team.playoffs) continue;
        if (!years.has(x.pid)) years.set(x.pid, new Set());
        years.get(x.pid).add(x.year);
      }
      return {
        params: `${n}`, context: 'Any mix of teams.',
        prompt: `Name a player who finished ${n} or more different seasons on a playoff team`,
        pool: new Map([...years].filter(([, y]) => y.size >= n).map(([pid, y]) => [pid, yearsText(y)])),
      };
    },
  },

  'missed-playoffs': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const owner = opts.teamId || (rng() < 0.5 ? chooseOwner(ctx, rng, opts) : null);
      const stat = pick(rng, STAT_KEYS);
      const n = pick(rng, STATS[stat].season);
      return {
        params: `${owner || 'any'}:${stat}:${n}`, subjects: owner ? [owner] : [], context: LINEUP_NOTE,
        prompt: owner ? `Name a player who ${STATS[stat].verb(n)} for ${owner} in a season ${owner} missed the playoffs` : `Name a player who ${STATS[stat].verb(n)} for a team that missed the playoffs`,
        pool: poolFrom(ctx.teamSeasons, (x) => !x.team.playoffs && ownedBy(x.team, owner) && x.st[stat] >= n && `${x.st[stat]} ${stat} for ${inYear(x)}`),
      };
    },
  },
};

const current = createGenerator({
  templates: TEMPLATES,
  weights: CONFIG.fantasyWeights,
  rank: (ctx, pids) => rankByStanding(pids, (pid) => ctx.index.players.get(pid).fame, (pid) => ctx.index.players.get(pid).standing),
  needKrillion: true,
  tries: 25,
  maxPerKind: 1,
});
const before = createGenerator({
  templates: TEMPLATES,
  weights: CONFIG.fantasyWeightsBefore,
  rank: (ctx, pids) => rankPool(pids, (pid) => ctx.index.players.get(pid).fameBefore),
});

export const { finalize, generatePuzzle } = current;

// Dailies from before the bigger prompt set keep their original prompts and scoring. Free dives have no
// date and always use the current ones.
export function generateDive(ctx, seed, { date, ...opts } = {}) {
  return (date && date < CONFIG.fantasyExpandedFrom ? before : current).generateDive(ctx, seed, opts);
}
