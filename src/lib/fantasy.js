// The fantasy baseball topic: turns fantasy.json into an index, and holds its prompt templates.
//
// People ("owners") are followed across years by nickname, whatever their team was called that season.
// A co-owned team counts for each of its owners. Stats credited to an owner are what a player did in that
// owner's starting lineup: bench days never count (the data is built that way).
import { CONFIG } from '../config.js';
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
    players.set(Number(id), { id: Number(id), name, matchName: name, nick: '', pos, fame: 0, mlb: '' });
  }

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
      stints.push({ pid, team: teams.get(`${year}:${tid}`), year, days: to - from + 1, atEnd: to === last, how, mlb, st: toStats(bat, pit) });
      players.get(pid).fame += (2 * (to - from + 1)) / length;
    }
    for (const [round, tid, pid] of season.draft) {
      drafts.push({ pid, round, year, team: teams.get(`${year}:${tid}`) });
      players.get(pid).fame += Math.max(0, 26 - round) / 5;
    }
    for (const [pid, [mlb, bat, pit]] of Object.entries(season.totals)) {
      const p = players.get(Number(pid));
      if (!p) continue;
      p.fame += seasonFame(toStats(bat, pit), year);
      if (mlb.length) p.mlb = mlb[mlb.length - 1];
    }
  }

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
    players, teams, stints, drafts, ownerSeasons, owners,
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
  return { index, byOwner };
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
      const g = pick(rng, [
        ['catcher', ['C']], ['first baseman', ['1B']], ['second baseman', ['2B']], ['third baseman', ['3B']],
        ['shortstop', ['SS']], ['outfielder', ['LF', 'CF', 'RF']], ['starting pitcher', ['SP']], ['relief pitcher', ['RP']],
      ]);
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
};

export const { finalize, generatePuzzle, generateDive } = createGenerator({
  templates: TEMPLATES,
  weights: CONFIG.fantasyWeights,
});
