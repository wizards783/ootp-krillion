// Free-response answer matching. There is no dropdown: the player types a name and we work out
// who they mean, forgiving accents, punctuation, typos, nicknames and last-name-only answers.

export function normalize(str) {
  return str
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Edit distance, bailing out early once it exceeds `max`.
export function editDistance(a, b, max = 3) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

// Generational suffixes are optional when matching ("Killian Gillis" finds "Killian Gillis Jr.").
const SUFFIX = /\s(jr|sr|ii|iii|iv)$/;

export function buildSearch(index) {
  const entries = [];
  const byId = new Map();
  for (const p of index.players.values()) {
    const norm = normalize(p.matchName || p.name); // matchName: the name without a display tag like "(LAD)"
    const bare = norm.replace(SUFFIX, '');
    const tokens = bare.split(' ');
    const e = { pid: p.id, name: p.name, norm, bare, tokens, last: tokens[tokens.length - 1], nick: p.nick ? normalize(p.nick) : '', fame: p.fame };
    entries.push(e);
    byId.set(p.id, e);
  }
  return { entries, byId };
}

// How many typos we forgive grows with the length of what was typed.
const allowedTypos = (q) => (q.length <= 4 ? 0 : q.length <= 8 ? 1 : 2);

// Find who `q` means among `candidates` (search entries). Returns
//   { status: 'match', pid } | { status: 'ambiguous', names } | null
function matchAmong(candidates, q) {
  const bareQ = q.replace(SUFFIX, '');
  const byFame = (list) => [...list].sort((a, b) => b.fame - a.fame || a.pid - b.pid);

  // 1. exact full name (or nickname)
  let hits = candidates.filter((e) => e.norm === q || e.bare === bareQ || (e.nick && e.nick === q));
  if (hits.length) return { status: 'match', pid: byFame(hits)[0].pid };

  // 2. last name only ("mason"); ambiguous if several candidates share it
  if (!q.includes(' ')) {
    hits = candidates.filter((e) => e.last === q);
    if (hits.length === 1) return { status: 'match', pid: hits[0].pid };
    if (hits.length > 1) return { status: 'ambiguous', names: hits.map((e) => e.name) };
  }

  // 2b. a multi-word last name ("de la cruz", "crow armstrong")
  if (q.includes(' ')) {
    hits = candidates.filter((e) => e.bare.endsWith(` ${bareQ}`));
    if (hits.length === 1) return { status: 'match', pid: hits[0].pid };
    if (hits.length > 1) return { status: 'ambiguous', names: hits.map((e) => e.name) };
  }

  // 3. typos: whole name, or just the last name when a single word was typed
  const max = allowedTypos(q);
  if (max > 0) {
    let best = null;
    let bestD = max + 1;
    let ties = [];
    for (const e of candidates) {
      let d = editDistance(bareQ, e.bare, max);
      if (!q.includes(' ')) d = Math.min(d, editDistance(q, e.last, max));
      if (d < bestD) {
        bestD = d;
        best = e;
        ties = [e];
      } else if (d === bestD && best) ties.push(e);
    }
    if (best && bestD <= max) {
      if (ties.length > 1 && !q.includes(' ')) return { status: 'ambiguous', names: ties.map((e) => e.name) };
      return { status: 'match', pid: byFame(ties)[0].pid };
    }
  }
  return null;
}

// Resolve typed text for one puzzle. Results:
//   { status: 'match', pid }        a valid answer to this prompt
//   { status: 'not-answer', pid }   a real player, but not an answer to this prompt
//   { status: 'ambiguous', names }  could be several valid answers: ask for the full name
//   { status: 'unknown' }           nobody by that name
//   { status: 'empty' }
export function resolveAnswer(search, puzzle, text) {
  const q = normalize(text || '');
  if (q.length < 2) return { status: 'empty' };

  const pool = [...puzzle.answers.keys()].map((pid) => search.byId.get(pid)).filter(Boolean);
  const inPool = matchAmong(pool, q);
  if (inPool) return inPool;

  // not in this prompt's pool: is it at least a real player? (exact or one-typo, to avoid false hits)
  const anywhere = matchAmong(search.entries, q);
  if (anywhere?.status === 'match') return { status: 'not-answer', pid: anywhere.pid };
  if (anywhere?.status === 'ambiguous') return { status: 'not-answer', pid: null, names: anywhere.names };
  return { status: 'unknown' };
}
