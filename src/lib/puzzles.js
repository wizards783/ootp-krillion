// Puzzle templates. Each template builds an answer pool (Map playerId -> evidence text) from the
// dataset. `generatePuzzle` picks templates at random (seeded), rejects pools that are too small
// or too large, then ranks the pool by fame to assign depths.
import { CONFIG } from '../config.js';
import { makeRng, pick, shuffle, weightedPick } from './rng.js';
import { momentsFor } from './moments.js';
import { LEADER_STATS } from './dataset.js';
import { rankPool } from './game.js';

const an = (word) => (/^[aeiou]/i.test(word) ? 'an' : 'a');
const yrs = (a, b) => (a === b ? `${a}` : `${a}–${b}`);
const ip = (outs) => `${Math.floor(outs / 3)}.${outs % 3}`;
const s = (n) => (n === 1 ? '' : 's');

// ---------------------------------------------------------------------------------------------
// Context: lookups built once from the index
// ---------------------------------------------------------------------------------------------
export function makeContext(index) {
  const teamPlayers = new Map(); // tid -> Map(pid -> {y0, y1})
  const poTeamYear = new Map(); // "tid:year" -> Map(pid -> postseason line)
  const teamPoYears = new Map(); // tid -> sorted years the team made the playoffs

  const addTeamPlayer = (tid, pid, year) => {
    let m = teamPlayers.get(tid);
    if (!m) teamPlayers.set(tid, (m = new Map()));
    const cur = m.get(pid);
    if (!cur) m.set(pid, { y0: year, y1: year });
    else {
      if (year < cur.y0) cur.y0 = year;
      if (year > cur.y1) cur.y1 = year;
    }
  };
  const poLine = (tid, year, pid) => {
    const key = `${tid}:${year}`;
    let m = poTeamYear.get(key);
    if (!m) poTeamYear.set(key, (m = new Map()));
    let l = m.get(pid);
    if (!l) m.set(pid, (l = { ab: 0, h: 0, hr: 0, rbi: 0, sb: 0, g: 0, w: 0, sv: 0, outs: 0, k: 0 }));
    return l;
  };

  for (const p of index.players.values()) {
    for (const r of p.bat) addTeamPlayer(r.tid, p.id, r.year);
    for (const r of p.pit) addTeamPlayer(r.tid, p.id, r.year);
    for (const r of p.batPO) {
      const l = poLine(r.tid, r.year, p.id);
      l.ab += r.ab; l.h += r.h; l.hr += r.hr; l.rbi += r.rbi; l.sb += r.sb; l.g += r.g;
    }
    for (const r of p.pitPO) {
      const l = poLine(r.tid, r.year, p.id);
      l.w += r.w; l.sv += r.sv; l.outs += r.outs; l.k += r.k; l.g += r.g;
    }
  }
  for (const ty of index.teamYears.values()) {
    if (!ty.madePlayoffs) continue;
    if (!teamPoYears.has(ty.tid)) teamPoYears.set(ty.tid, []);
    teamPoYears.get(ty.tid).push(ty.year);
  }
  for (const arr of teamPoYears.values()) arr.sort((a, b) => a - b);

  const focus = index.teams.filter((t) => !CONFIG.focusOnly || CONFIG.focusAbbrs.includes(t.abbr));
  const focusIds = new Set(focus.map((t) => t.id));
  // "the Twins, Brewers, Nationals, Orioles, Rangers or Blue Jays"
  const nicks = focus.map((t) => t.nick);
  const focusPhrase = `the ${nicks.length > 1 ? `${nicks.slice(0, -1).join(', ')} or ${nicks[nicks.length - 1]}` : nicks[0]}`;

  return { index, teamPlayers, poTeamYear, teamPoYears, focus, focusIds, focusPhrase };
}

function poText(l) {
  const parts = [];
  if (l.ab) parts.push(`${l.h}-for-${l.ab}`);
  if (l.hr) parts.push(`${l.hr} HR`);
  if (l.rbi) parts.push(`${l.rbi} RBI`);
  if (l.outs) parts.push(`${ip(l.outs)} IP`);
  if (l.w) parts.push(`${l.w} W`);
  if (l.sv) parts.push(`${l.sv} SV`);
  if (l.outs && l.k) parts.push(`${l.k} K`);
  if (!parts.length) parts.push(`${l.g} G`);
  return parts.join(', ');
}

// "2034 Washington Nationals: 98–64 · World Series champions"
function seasonContext(ctx, team, year) {
  const ty = ctx.index.teamYears.get(`${team.id}:${year}`);
  if (!ty) return '';
  const parts = [];
  if (ty.w || ty.l) parts.push(`${ty.w}–${ty.l}`);
  if (ty.wonTitle) parts.push('World Series champions');
  else if (ty.madePlayoffs) parts.push('made the playoffs');
  return `${year} ${team.full}${parts.length ? `: ${parts.join(' · ')}` : ''}`;
}

function chooseTeam(ctx, rng, opts, filterFn = () => true) {
  const { teams, teamById } = ctx.index;
  if (opts.teamId) {
    const t = teamById.get(opts.teamId);
    return t && (!CONFIG.focusOnly || ctx.focusIds.has(t.id)) && filterFn(t) ? t : null;
  }
  const list = (CONFIG.focusOnly ? ctx.focus : teams).filter(filterFn);
  return list.length ? pick(rng, list) : null;
}

const randomYear = (ctx, rng) => {
  const { minYear, maxYear } = ctx.index.meta;
  return minYear + Math.floor(rng() * (maxYear - minYear + 1));
};

// ---------------------------------------------------------------------------------------------
// Stat definitions for "team-stat"
// ---------------------------------------------------------------------------------------------
const STATS = {
  hr: { src: ['bat'], field: 'hr', unit: 'HR', vals: [10, 15, 20, 25, 30, 35, 40], verb: (n) => `hit ${n}+ home runs in a season` },
  sb: { src: ['bat'], field: 'sb', unit: 'SB', vals: [10, 20, 30, 40, 50], verb: (n) => `stole ${n}+ bases in a season` },
  rbi: { src: ['bat'], field: 'rbi', unit: 'RBI', vals: [60, 80, 100, 120], verb: (n) => `drove in ${n}+ runs in a season` },
  h: { src: ['bat'], field: 'h', unit: 'H', vals: [150, 170, 190, 200], verb: (n) => `collected ${n}+ hits in a season` },
  k: { src: ['pit'], field: 'k', unit: 'K', vals: [100, 150, 180, 200], verb: (n) => `struck out ${n}+ batters in a season` },
  w: { src: ['pit'], field: 'w', unit: 'W', vals: [10, 12, 15, 18], verb: (n) => `won ${n}+ games in a season` },
  sv: { src: ['pit'], field: 'sv', unit: 'SV', vals: [15, 25, 30, 40], verb: (n) => `saved ${n}+ games in a season` },
  war: { src: ['bat', 'pit'], field: 'war', unit: 'WAR', vals: [2, 3, 4, 5, 6, 7, 8], verb: (n) => `posted ${n}+ WAR in a season` },
};

// ---------------------------------------------------------------------------------------------
// Award asks
// ---------------------------------------------------------------------------------------------
const AWARD_ASKS = {
  as: { key: 'as', test: () => true, label: 'All-Star', teamText: (t) => `was an All-Star for the ${t.full}`, anyText: 'was an All-Star' },
  gg: { key: 'gg', test: (a) => a.finish === 1, label: 'Gold Glove', teamText: (t) => `won a Gold Glove with the ${t.full}`, anyText: 'won a Gold Glove' },
  allleague: { key: 'allleague', test: (a) => a.finish === 1, label: 'All-League', teamText: (t) => `made an All-League team with the ${t.full}`, anyText: 'made an All-League team' },
  mvp3: { key: 'mvp', test: (a) => a.finish >= 1 && a.finish <= 3, label: 'MVP vote', teamText: (t) => `finished top three in MVP voting with the ${t.full}`, anyText: 'finished top three in MVP voting' },
  mvp1: { key: 'mvp', test: (a) => a.finish === 1, label: 'MVP', teamText: (t) => `won an MVP award with the ${t.full}`, anyText: 'won an MVP award', minPool: 10 },
  cy3: { key: 'cy', test: (a) => a.finish >= 1 && a.finish <= 3, label: 'Pitcher of the Year vote', teamText: (t) => `finished top three for Pitcher of the Year with the ${t.full}`, anyText: 'finished top three for Pitcher of the Year' },
  roy3: { key: 'roy', test: (a) => a.finish >= 1 && a.finish <= 3, label: 'Rookie of the Year vote', teamText: (t) => `finished top three for Rookie of the Year with the ${t.full}`, anyText: 'finished top three for Rookie of the Year' },
  botm: { key: 'botm', test: () => true, label: 'Batter of the Month', teamText: (t) => `won Batter of the Month with the ${t.full}`, anyText: 'won Batter of the Month' },
  potw: { key: 'potw', test: () => true, label: 'Player of the Week', teamText: (t) => `won Player of the Week with the ${t.full}`, anyText: 'won Player of the Week' },
};

function awardEvidence(ask, a) {
  const place = a.finish > 1 && ask.label.includes('vote') ? ` (#${a.finish})` : '';
  return `${a.year} ${ask.label}${place}`;
}

// Collect Map(pid -> evidence) from awards, keeping the best/earliest example per player.
function awardPool(ctx, ask, teamId, teamIds = null) {
  const pool = new Map();
  for (const p of ctx.index.players.values()) {
    for (const a of p.awards) {
      if (a.key !== ask.key || !ask.test(a)) continue;
      if (teamId && a.tid !== teamId) continue;
      if (teamIds && !teamIds.has(a.tid)) continue;
      const cur = pool.get(p.id);
      if (!cur || a.finish < cur.finish || (a.finish === cur.finish && a.year > cur.year)) {
        pool.set(p.id, { finish: a.finish, year: a.year, text: awardEvidence(ask, a) });
      }
    }
  }
  return new Map([...pool].map(([pid, v]) => [pid, v.text]));
}

// ---------------------------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------------------------
// build(ctx, rng, opts) -> { params, prompt, pool, year?, teams? } | null
export const TEMPLATES = {
  'team-career': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const team = chooseTeam(ctx, rng, opts, (t) => ctx.teamPlayers.has(t.id));
      if (!team) return null;
      const pool = new Map([...ctx.teamPlayers.get(team.id)].map(([pid, v]) => [pid, `${team.abbr} ${yrs(v.y0, v.y1)}`]));
      return { params: `${team.id}`, prompt: `Name a player who played for the ${team.full}`, pool };
    },
  },

  'team-year': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const team = chooseTeam(ctx, rng, opts);
      if (!team) return null;
      const year = randomYear(ctx, rng);
      const pool = new Map();
      for (const p of ctx.index.players.values()) {
        if ([...p.bat, ...p.pit].some((r) => r.tid === team.id && r.year === year)) pool.set(p.id, `${year} ${team.abbr}`);
      }
      return { params: `${team.id}:${year}`, prompt: `Name a player who played for the ${year} ${team.full}`, pool, year, teams: [team.abbr], context: seasonContext(ctx, team, year) };
    },
  },

  'team-pos': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const team = chooseTeam(ctx, rng, opts, (t) => ctx.teamPlayers.has(t.id));
      if (!team) return null;
      const groups = [
        { label: 'pitcher', test: (p) => p.pos === 1 },
        { label: 'catcher', test: (p) => p.pos === 2 },
        { label: 'infielder', test: (p) => p.pos >= 3 && p.pos <= 6 },
        { label: 'outfielder', test: (p) => p.pos >= 7 && p.pos <= 9 },
      ];
      const g = pick(rng, groups);
      const pool = new Map();
      for (const [pid, v] of ctx.teamPlayers.get(team.id)) {
        const p = ctx.index.players.get(pid);
        if (p && g.test(p)) pool.set(pid, `${p.posName} · ${team.abbr} ${yrs(v.y0, v.y1)}`);
      }
      return { params: `${team.id}:${g.label}`, prompt: `Name ${an(g.label)} ${g.label} who played for the ${team.full}`, pool };
    },
  },

  'team-stat': {
    category: 'regular', usesTeam: true, maxPool: 250,
    build(ctx, rng, opts) {
      const team = chooseTeam(ctx, rng, opts);
      if (!team) return null;
      const statKey = pick(rng, Object.keys(STATS));
      const def = STATS[statKey];
      const best = new Map(); // pid -> {val, year}
      for (const p of ctx.index.players.values()) {
        for (const src of def.src) {
          for (const r of p[src]) {
            if (r.tid !== team.id) continue;
            const cur = best.get(p.id);
            if (!cur || r[def.field] > cur.val) best.set(p.id, { val: r[def.field], year: r.year });
          }
        }
      }
      for (const n of shuffle(rng, def.vals)) {
        const pool = new Map();
        for (const [pid, b] of best) {
          if (b.val >= n) pool.set(pid, `${def.field === 'war' ? b.val.toFixed(1) : b.val} ${def.unit} (${b.year})`);
        }
        if (pool.size >= CONFIG.minPool && pool.size <= 250) {
          return { params: `${team.id}:${statKey}:${n}`, prompt: `Name a player who ${def.verb(n)} for the ${team.full}`, pool };
        }
      }
      return null;
    },
  },

  'team-award': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const team = chooseTeam(ctx, rng, opts);
      if (!team) return null;
      const askKey = pick(rng, Object.keys(AWARD_ASKS));
      const ask = AWARD_ASKS[askKey];
      const pool = awardPool(ctx, ask, team.id);
      return { params: `${team.id}:${askKey}`, prompt: `Name a player who ${ask.teamText(team)}`, pool, minPool: ask.minPool };
    },
  },

  'award-any': {
    category: 'regular', usesTeam: false,
    build(ctx, rng) {
      const askKey = pick(rng, ['mvp1', 'mvp3', 'cy3', 'roy3', 'gg', 'allleague', 'botm']);
      const ask = AWARD_ASKS[askKey];
      return {
        params: askKey,
        prompt: `Name a player who ${ask.anyText} with ${ctx.focusPhrase}`,
        pool: awardPool(ctx, ask, null, ctx.focusIds),
        minPool: ask.minPool ?? 10,
      };
    },
  },

  'two-teams': {
    category: 'regular', usesTeam: true,
    build(ctx, rng, opts) {
      const a = chooseTeam(ctx, rng, opts);
      if (!a) return null;
      const others = (CONFIG.focusOnly ? ctx.focus : ctx.index.teams).filter((t) => t.id !== a.id);
      const b = pick(rng, others);
      const ma = ctx.teamPlayers.get(a.id);
      const mb = ctx.teamPlayers.get(b.id);
      if (!ma || !mb) return null;
      const pool = new Map();
      for (const [pid, va] of ma) {
        const vb = mb.get(pid);
        if (vb) pool.set(pid, `${a.abbr} ${yrs(va.y0, va.y1)} · ${b.abbr} ${yrs(vb.y0, vb.y1)}`);
      }
      return { params: `${a.id}:${b.id}`, prompt: `Name a player who played for both the ${a.full} and the ${b.full}`, pool, minPool: 10 };
    },
  },

  'po-team-year': {
    category: 'postseason', usesTeam: true,
    build(ctx, rng, opts) {
      const team = chooseTeam(ctx, rng, opts, (t) => ctx.teamPoYears.has(t.id));
      if (!team) return null;
      const year = pick(rng, ctx.teamPoYears.get(team.id));
      const m = ctx.poTeamYear.get(`${team.id}:${year}`);
      if (!m) return null;
      const pool = new Map([...m].map(([pid, l]) => [pid, `${year} postseason: ${poText(l)}`]));
      return { params: `${team.id}:${year}`, prompt: `Name a player who played for the ${year} ${team.full} in the postseason`, pool, year, teams: [team.abbr], context: seasonContext(ctx, team, year) };
    },
  },

  'po-team-career': {
    category: 'postseason', usesTeam: true,
    build(ctx, rng, opts) {
      const team = chooseTeam(ctx, rng, opts, (t) => ctx.teamPoYears.has(t.id));
      if (!team) return null;
      const seen = new Map(); // pid -> Set(years)
      for (const year of ctx.teamPoYears.get(team.id)) {
        for (const pid of ctx.poTeamYear.get(`${team.id}:${year}`)?.keys() ?? []) {
          if (!seen.has(pid)) seen.set(pid, new Set());
          seen.get(pid).add(year);
        }
      }
      const pool = new Map([...seen].map(([pid, ys]) => [pid, `${team.abbr} postseason${ys.size > 1 ? 's' : ''}: ${[...ys].join(', ')}`]));
      return { params: `${team.id}`, prompt: `Name a player who played in the postseason for the ${team.full}`, pool };
    },
  },

  'po-hr': {
    category: 'postseason', usesTeam: true,
    build(ctx, rng, opts) {
      const team = chooseTeam(ctx, rng, opts, (t) => ctx.teamPoYears.has(t.id));
      if (!team) return null;
      const tally = new Map();
      for (const year of ctx.teamPoYears.get(team.id)) {
        for (const [pid, l] of ctx.poTeamYear.get(`${team.id}:${year}`) ?? []) {
          if (l.hr > 0) tally.set(pid, (tally.get(pid) || 0) + l.hr);
        }
      }
      const pool = new Map([...tally].map(([pid, n]) => [pid, `${n} postseason HR for ${team.abbr}`]));
      return { params: `t${team.id}`, prompt: `Name a player who homered in the postseason for the ${team.full}`, pool };
    },
  },

  'po-pitcher': {
    category: 'postseason', usesTeam: true,
    build(ctx, rng, opts) {
      const team = chooseTeam(ctx, rng, opts, (t) => ctx.teamPoYears.has(t.id));
      if (!team) return null;
      const tally = new Map();
      for (const year of ctx.teamPoYears.get(team.id)) {
        for (const [pid, l] of ctx.poTeamYear.get(`${team.id}:${year}`) ?? []) {
          if (l.w > 0) tally.set(pid, (tally.get(pid) || 0) + l.w);
        }
      }
      const pool = new Map([...tally].map(([pid, n]) => [pid, `${n} postseason win${s(n)} for ${team.abbr}`]));
      return { params: `${team.id}`, prompt: `Name a pitcher who won a postseason game for the ${team.full}`, pool };
    },
  },

  champion: {
    category: 'postseason', usesTeam: true,
    build(ctx, rng, opts) {
      const titles = [...ctx.index.champions].map(([year, tid]) => ({ year, team: ctx.index.teamById.get(tid) })).filter((t) => t.team);
      const eligible = titles.filter((t) => !CONFIG.focusOnly || ctx.focusIds.has(t.team.id));
      const pool0 = opts.teamId ? eligible.filter((t) => t.team.id === opts.teamId) : eligible;
      if (!pool0.length) return null;
      const t = pick(rng, pool0);
      const m = ctx.poTeamYear.get(`${t.team.id}:${t.year}`);
      if (!m) return null;
      const pool = new Map([...m].map(([pid, l]) => [pid, `${t.year} title run: ${poText(l)}`]));
      return {
        params: `${t.team.id}:${t.year}`,
        prompt: `Name a player who played for the ${t.year} World Series champion ${t.team.full}`,
        pool, year: t.year, teams: [t.team.abbr], context: seasonContext(ctx, t.team, t.year),
      };
    },
  },

  'champion-team': {
    category: 'postseason', usesTeam: true,
    build(ctx, rng, opts) {
      const titleYears = (tid) => [...ctx.index.champions].filter(([, t]) => t === tid).map(([y]) => y);
      const team = chooseTeam(ctx, rng, opts, (t) => titleYears(t.id).length > 0);
      if (!team) return null;
      const years = titleYears(team.id).sort((a, b) => a - b);
      const seen = new Map();
      for (const y of years) {
        for (const pid of ctx.poTeamYear.get(`${team.id}:${y}`)?.keys() ?? []) {
          if (!seen.has(pid)) seen.set(pid, []);
          seen.get(pid).push(y);
        }
      }
      const pool = new Map([...seen].map(([pid, ys]) => [pid, `${team.abbr} champion${ys.length > 1 ? 's' : ''}: ${ys.join(', ')}`]));
      return { params: `${team.id}`, prompt: `Name a player who won a World Series with the ${team.full}`, pool };
    },
  },

  'leader-stat': {
    category: 'regular', usesTeam: false, minPool: 8,
    build(ctx, rng) {
      const stat = pick(rng, Object.keys(LEADER_STATS));
      const { label, unit } = LEADER_STATS[stat];
      const pool = new Map();
      for (const p of ctx.index.players.values()) {
        const mine = p.leads.filter((l) => l.stat === stat && ctx.focusIds.has(l.tid));
        if (!mine.length) continue;
        const best = mine.reduce((a, b) => (b.year > a.year ? b : a));
        const abbr = ctx.index.teamById.get(best.tid).abbr;
        pool.set(p.id, `${best.year}: ${best.value} ${unit} (${abbr})${mine.length > 1 ? ` +${mine.length - 1} more` : ''}`);
      }
      return { params: stat, prompt: `Name a player who led MLB in ${label} in a season for ${ctx.focusPhrase}`, pool };
    },
  },

  'leader-any': {
    category: 'regular', usesTeam: false,
    build(ctx) {
      const pool = new Map();
      for (const p of ctx.index.players.values()) {
        const mine = p.leads.filter((l) => ctx.focusIds.has(l.tid));
        if (!mine.length) continue;
        const l = mine.reduce((a, b) => (b.year > a.year ? b : a));
        pool.set(p.id, `${l.year}: led MLB in ${LEADER_STATS[l.stat].label} (${l.value}, ${ctx.index.teamById.get(l.tid).abbr})`);
      }
      return { params: 'any', prompt: `Name a player who led MLB in a major stat category in a season for ${ctx.focusPhrase}`, pool };
    },
  },

  'series-mvp': {
    category: 'postseason', usesTeam: false,
    build(ctx, rng) {
      const wsOnly = rng() < 0.4;
      const pool = new Map();
      for (const p of ctx.index.players.values()) {
        for (const a of p.awards) {
          if (a.key !== 'seriesmvp' || !ctx.focusIds.has(a.tid)) continue;
          if (wsOnly && a.position !== 0) continue;
          const label = a.position === 0 ? 'World Series MVP' : `Round ${a.position} series MVP`;
          if (!pool.has(p.id) || a.position === 0) pool.set(p.id, `${a.year} ${label}`);
        }
      }
      return {
        params: wsOnly ? 'ws' : 'any',
        prompt: wsOnly
          ? `Name a World Series MVP who played for ${ctx.focusPhrase}`
          : `Name a postseason series MVP (any round) who played for ${ctx.focusPhrase}`,
        pool, minPool: wsOnly ? 8 : undefined,
      };
    },
  },
};

// ---------------------------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------------------------
export function generatePuzzle(ctx, rng, opts = {}) {
  let keys = Object.keys(TEMPLATES).filter((k) => CONFIG.templateWeights[k] > 0);
  if (opts.category) keys = keys.filter((k) => TEMPLATES[k].category === opts.category);
  if (opts.teamId) keys = keys.filter((k) => TEMPLATES[k].usesTeam);

  for (let attempt = 0; attempt < 400; attempt++) {
    const key = weightedPick(rng, keys, (k) => CONFIG.templateWeights[k]);
    const tpl = TEMPLATES[key];
    const built = tpl.build(ctx, rng, opts);
    if (!built) continue;
    const min = built.minPool ?? tpl.minPool ?? CONFIG.minPool;
    const max = tpl.maxPool ?? CONFIG.maxPool;
    if (built.pool.size < min || built.pool.size > max) continue;
    return finalize(ctx, key, built);
  }
  throw new Error('Could not generate a puzzle from this dataset. Is it empty, or filtered too narrowly?');
}

// Rebuild a specific puzzle (used by tests and for sharing links).
export function finalize(ctx, kind, built) {
  const answers = rankPool([...built.pool.keys()], (pid) => ctx.index.players.get(pid).fame);
  for (const [pid, ev] of built.pool) answers.get(pid).evidence = ev;
  const moments = momentsFor({ year: built.year, abbrs: built.teams || [], kind });
  return {
    id: `${kind}:${built.params}`,
    kind,
    category: TEMPLATES[kind].category,
    prompt: built.prompt,
    size: built.pool.size,
    context: built.context || '',
    answers,
    moments,
  };
}

// A full dive: CONFIG.promptsPerDive distinct prompts from one seed (the daily dive uses the date).
// Variety rules: no repeated prompt, at most CONFIG.maxPerKind of any one template, and the
// postseason slots are always postseason prompts (unless a category filter overrides that).
export function generateDive(ctx, seed, opts = {}) {
  const count = opts.count ?? CONFIG.promptsPerDive;
  const used = new Set();
  const perKind = new Map();
  const puzzles = [];
  for (let i = 0; i < count; i++) {
    const rng = makeRng(`${seed}|${i}`);
    const category = opts.category || (CONFIG.postseasonSlots.includes(i) ? 'postseason' : undefined);
    let pick_ = null;
    for (let attempt = 0; attempt < 40; attempt++) {
      let p;
      try {
        p = generatePuzzle(ctx, rng, { category, teamId: opts.teamId });
      } catch {
        break;
      }
      pick_ = p;
      if (!used.has(p.id) && (perKind.get(p.kind) || 0) < CONFIG.maxPerKind) break;
    }
    if (!pick_) pick_ = generatePuzzle(ctx, rng, {}); // filter too narrow: fall back to anything
    used.add(pick_.id);
    perKind.set(pick_.kind, (perKind.get(pick_.kind) || 0) + 1);
    puzzles.push(pick_);
  }
  return puzzles;
}
