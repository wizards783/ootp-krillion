// The dive generator shared by every topic. A topic supplies its templates and their weights; ranking,
// scoring, pool-size limits and variety rules are the same for all of them.
import { CONFIG } from '../config.js';
import { rankPool } from './game.js';
import { makeRng, weightedPick } from './rng.js';

// Optional extras a topic can pass: `rank` (its own scoring), `needKrillion` (skip prompts without a 100-point
// answer, so a perfect dive is always possible), `tries` (attempts per chosen template before another is
// chosen; more makes the weights truer) and `maxPerKind`.
const rankByFame = (ctx, pids) => rankPool(pids, (pid) => ctx.index.players.get(pid).fame);

export function createGenerator({
  templates, weights, momentsFor = () => [], rank = rankByFame, needKrillion = false, tries = 1, maxPerKind = CONFIG.maxPerKind,
}) {
  function finalize(ctx, kind, built) {
    const answers = rank(ctx, [...built.pool.keys()]);
    for (const [pid, ev] of built.pool) answers.get(pid).evidence = ev;
    const moments = momentsFor({ year: built.year, abbrs: built.teams || [], kind });
    return {
      id: `${kind}:${built.params}`,
      kind,
      category: templates[kind].category,
      prompt: built.prompt,
      size: built.pool.size,
      context: built.context || '',
      subjects: built.subjects || [], // who the prompt is about, for topics that spread prompts around
      answers,
      moments,
    };
  }

  function generatePuzzle(ctx, rng, opts = {}) {
    let keys = Object.keys(templates).filter((k) => weights[k] > 0);
    if (opts.category) keys = keys.filter((k) => templates[k].category === opts.category);
    if (opts.teamId) keys = keys.filter((k) => templates[k].usesTeam);

    for (let attempt = 0; attempt < (tries > 1 ? 60 : 400); attempt++) {
      const key = weightedPick(rng, keys, (k) => weights[k]);
      const tpl = templates[key];
      if (!tpl) break; // no template fits the filter
      for (let t = 0; t < tries; t++) {
        const built = tpl.build(ctx, rng, opts);
        if (!built) continue;
        const min = built.minPool ?? tpl.minPool ?? CONFIG.minPool;
        const max = tpl.maxPool ?? CONFIG.maxPool;
        if (built.pool.size < min || built.pool.size > max) continue;
        const puzzle = finalize(ctx, key, built);
        if (needKrillion && ![...puzzle.answers.values()].some((a) => a.tier === 'krillion')) continue;
        return puzzle;
      }
    }
    throw new Error('Could not generate a puzzle from this dataset. Is it empty, or filtered too narrowly?');
  }

  // A full dive: CONFIG.promptsPerDive distinct prompts from one seed (the daily dive uses the date).
  // Variety rules: no repeated prompt, at most `maxPerKind` of any one template (and CONFIG.maxPerKind of any one
  // subject, unless the player filtered to it), and the postseason slots are always postseason prompts
  // (unless a category filter overrides that).
  function generateDive(ctx, seed, opts = {}) {
    const count = opts.count ?? CONFIG.promptsPerDive;
    const used = new Set();
    const perKind = new Map();
    const perSubject = new Map();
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
        // Keep the latest try as a fallback, but never swap a new prompt for one already in the dive.
        if (!pick_ || !used.has(p.id) || used.has(pick_.id)) pick_ = p;
        const crowded = !opts.teamId && p.subjects.some((x) => (perSubject.get(x) || 0) >= CONFIG.maxPerKind);
        if (!used.has(p.id) && !crowded && (perKind.get(p.kind) || 0) < maxPerKind) break;
      }
      // Filter too narrow for a new prompt: loosen it step by step rather than repeat one.
      const looser = [{ teamId: opts.teamId }, { category: opts.category }, {}];
      for (let k = 0; k < 90 && (!pick_ || used.has(pick_.id)); k++) {
        try {
          pick_ = generatePuzzle(ctx, rng, looser[Math.floor(k / 30)]);
        } catch {
          /* try the next one */
        }
      }
      used.add(pick_.id);
      perKind.set(pick_.kind, (perKind.get(pick_.kind) || 0) + 1);
      for (const x of pick_.subjects) perSubject.set(x, (perSubject.get(x) || 0) + 1);
      puzzles.push(pick_);
    }
    return puzzles;
  }

  return { finalize, generatePuzzle, generateDive };
}
