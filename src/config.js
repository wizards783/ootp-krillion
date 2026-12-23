// All tunable game rules live here.
//
// Verified against krillion.io and independent write-ups: 7 prompts per dive, 25 seconds each,
// free-text answers (no choices), 10 meters per point, 700 points = the trench, one daily dive.
// Not verified (krillion.io doesn't publish them): the exact rarity tiers and point values below.

export const CONFIG = {
  // --- the dive ---
  promptsPerDive: 7,
  secondsPerPrompt: 25,
  introMs: 1800, // a brief look at the prompt before the clock starts
  metersPerPoint: 10,
  maxPointsPerPrompt: 100,

  // Replays: the first dive of the day is the shared daily set. true = every replay reuses those same 7
  // prompts (answers get memorised); false = each replay is a fresh, date-seeded set of 7.
  replaySamePrompts: false,

  // --- puzzle generation ---
  // Every prompt is about these six teams: Twins, Brewers, Nationals, Orioles, Rangers, Blue Jays.
  focusAbbrs: ['MIN', 'MIL', 'WSH', 'BAL', 'TEX', 'TOR'],
  focusOnly: true, // false = also draw prompts about the other 24 teams
  postseasonSlots: [2, 5], // prompt numbers (0-based) in a daily dive that are always postseason
  maxPerKind: 2, // at most this many prompts of the same template in one dive
  minPool: 14, // smallest allowed answer pool (some templates override)
  maxPool: 500, // largest allowed answer pool

  // Relative odds of each prompt type. Postseason types are boosted on purpose.
  templateWeights: {
    'team-career': 1,
    'team-year': 1.5,
    'team-pos': 1,
    'team-stat': 2.5,
    'team-award': 1.5,
    'award-any': 1,
    'two-teams': 1,
    'leader-stat': 1,
    'leader-any': 0.7,
    'po-team-year': 2.5,
    'po-team-career': 1,
    'po-hr': 1.5,
    'po-pitcher': 1,
    champion: 2,
    'champion-team': 1,
    'series-mvp': 1,
  },

  // The same, for the fantasy league topic. Each prompt type appears at most once per dive.
  fantasyWeights: {
    // one person
    'owner-year': 1.5,
    'owner-season-stat': 2,
    'owner-career-stat': 2,
    'owner-year-stat': 1.5,
    'owner-combo': 1.5,
    'owner-drafted': 1,
    'owner-loyal': 1,
    'owner-position': 1.5,
    'owner-mlb': 1.5,
    'owner-letter': 1.5,
    'owner-brief': 1,
    'owner-returned': 0.8,
    'owner-all-year': 1,
    // two people
    'two-owners': 0.2, // few pairs share enough players
    'both-owners': 1.5,
    'same-season-owners': 1,
    // drafts, pickups and trades
    'draft-year': 0, // early picks are all well known, so nobody in these pools is worth 100
    'draft-rounds': 1,
    'draft-steal': 1.5,
    'draft-gone': 1,
    'draft-repeat': 0.7,
    undrafted: 1.5,
    'pickup-stat': 1.5,
    traded: 0.7,
    'traded-year': 0.7,
    // the whole league
    journeyman: 0.5,
    'stat-many-owners': 0.8,
    'league-top': 1,
    'league-combo': 1,
    'league-mlb': 1.5,
    'league-letter': 1,
    teammates: 1.5,
    'last-place': 0.7,
    'missed-playoffs': 1.5,
    // postseason: two prompts of every dive come from these
    // (types with only a few possible prompts are kept rare so they don't repeat from day to day)
    champion: 0.6,
    'runner-up': 0.6,
    'champion-stat': 1.5,
    'any-champion': 0.1,
    'champion-drafted': 0.3,
    'champion-pickup': 0.3,
    'finalist-position': 0.7,
    'final-year': 0.6,
    'playoff-team': 1.5,
    'owner-playoffs': 0.7,
    'playoff-stat': 2.5,
    'playoff-year-stat': 2.5,
    'playoff-letter': 1,
    'playoff-regular': 0.2,
  },

  // Fantasy dailies before this date keep the prompts and scoring they were played with.
  fantasyExpandedFrom: '2026-12-23',
  fantasyWeightsBefore: {
    'owner-year': 2,
    'owner-season-stat': 4,
    'owner-career-stat': 5,
    'owner-drafted': 2,
    'owner-loyal': 1.5,
    'owner-position': 2,
    'owner-mlb': 2,
    'two-owners': 8, // most random pairs are rejected for having too few answers
    'pickup-stat': 3,
    traded: 0.8,
    journeyman: 0.5,
    'draft-year': 1,
    // postseason: two prompts of every dive come from these, so the other five lean regular season
    champion: 0.5,
    'runner-up': 0.4,
    'champion-stat': 1,
    'any-champion': 0.1,
    'playoff-team': 1,
    'owner-playoffs': 0.5,
    'playoff-stat': 3,
  },
};

// Rarity tiers. `from` is the minimum rarity (0 = the most famous answer in the pool, 1 = the least
// famous). The top tier is special: it goes to the rarest few answers of each prompt (see game.js).
export const TIERS = [
  { key: 'plankton', name: 'Plankton', points: 10, from: 0, emoji: '🟨', color: '#f2c14e' },
  { key: 'minnow', name: 'Minnow', points: 25, from: 0.15, emoji: '🟩', color: '#6ccf8e' },
  { key: 'schooler', name: 'Schooler', points: 45, from: 0.38, emoji: '🟦', color: '#3fa7d6' },
  { key: 'deepcut', name: 'Deep Cut', points: 65, from: 0.6, emoji: '🟪', color: '#8f6fe0' },
  { key: 'abyssal', name: 'Abyssal', points: 85, from: 0.8, emoji: '⬛', color: '#7a8cb3' },
  { key: 'krillion', name: 'One in a Krillion', points: 100, from: Infinity, emoji: '🟥', color: '#ff6a4d' },
];
export const KRILLION_SHARE = 0.03; // the rarest 3% of a pool (at least one answer) are "Krillions"

// Fantasy scoring also looks at how well known a player is league-wide (see rankByStanding in game.js).
export const STANDING = {
  weight: 0.6, // share of the rarity that comes from league-wide standing; the rest is the place in the pool
  krillionFrom: 0.4, // nobody in the most famous 40% of players can be "One in a Krillion"
  // [place among all players (0 = most famous), obscurity]: about 1,500 players, so 0.033 is the 50th
  curve: [[0, 0], [0.033, 0.08], [0.066, 0.18], [0.133, 0.38], [0.23, 0.6], [0.4, 0.8], [0.66, 1], [1, 1]],
};

export const MAX_METERS = CONFIG.promptsPerDive * CONFIG.maxPointsPerPrompt * CONFIG.metersPerPoint; // 7000

// Ocean zones by depth in meters.
export const ZONES = [
  { key: 'sunlight', name: 'Sunlight zone', from: 0, to: 200, color: '#f2c14e' },
  { key: 'twilight', name: 'Twilight zone', from: 200, to: 1000, color: '#3fa7d6' },
  { key: 'midnight', name: 'Midnight zone', from: 1000, to: 4000, color: '#7b61c4' },
  { key: 'abyss', name: 'Abyssal zone', from: 4000, to: 6000, color: '#4a5d8a' },
  { key: 'hadal', name: 'Hadal zone', from: 6000, to: Infinity, color: '#e4572e' },
];

export function zoneFor(meters) {
  return ZONES.find((z) => meters >= z.from && meters < z.to) || ZONES[ZONES.length - 1];
}

// Captions that appear as you pass these depths (real ocean facts).
export const LANDMARKS = [
  { at: 0, text: 'the surface' },
  { at: 100, text: 'most sunlight stops around here' },
  { at: 332, text: 'deepest scuba dive on record: 332 m' },
  { at: 1000, text: 'sperm whales hunt below here' },
  { at: 2000, text: 'giant squid territory' },
  { at: 3800, text: 'the Titanic rests here: 3,800 m' },
  { at: 5000, text: 'the abyssal plain stretches out' },
  { at: 6000, text: 'the hadal zone, named for Hades' },
  { at: 6900, text: 'the trench floor. A perfect dive ends here' },
];

export function landmarkFor(meters) {
  let cur = LANDMARKS[0];
  for (const l of LANDMARKS) if (meters >= l.at) cur = l;
  return cur;
}
