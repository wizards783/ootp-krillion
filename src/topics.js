// Every game on the splash page. The dive itself (7 prompts, clock, tiers, points, depth) is shared;
// a topic only supplies its data, its prompts and its wording.
import { CONFIG } from './config.js';
import { buildIndex } from './lib/dataset.js';
import { buildFantasyIndex, generateDive as generateFantasy, makeFantasyContext } from './lib/fantasy.js';
import { generateDive as generateOotp, makeContext } from './lib/puzzles.js';

export const TOPICS = [
  {
    id: 'ootp',
    title: 'OOTP Krillion', // also the first words of the share text
    icon: '🦐',
    blurb: 'Players, awards and October moments from our Out of the Park Baseball 25 sim league.',
    dataFile: 'dataset.json',
    buildCommand: 'npm run build-data',
    seed: 'ootp-krillion',
    storage: '', // the original game's saves have no prefix, so existing streaks carry over
    load(raw) {
      const index = buildIndex(raw);
      return { index, ctx: makeContext(index) };
    },
    generate: generateOotp,
    filterLabel: 'Team',
    filterAny: 'Any team',
    filters: (index) => index.teams.filter((t) => CONFIG.focusAbbrs.includes(t.abbr)).map((t) => ({ value: String(t.id), label: t.full })),
    parseFilter: Number,
    rankedBy: 'career WAR, awards, league leads and postseason play',
  },
  {
    id: 'fantasy',
    title: 'Fantasy Krillion',
    icon: '🏆',
    blurb: 'Seven seasons of our fantasy baseball league: who drafted, traded for, picked up and won with whom.',
    dataFile: 'fantasy.json',
    buildCommand: 'npm run build-fantasy',
    seed: 'fantasy-krillion',
    storage: 'fantasy:',
    load(raw) {
      const index = buildFantasyIndex(raw);
      return { index, ctx: makeFantasyContext(index) };
    },
    generate: generateFantasy,
    filterLabel: 'Person',
    filterAny: 'Anyone',
    // people with a single season don't have enough history for a dive of their own
    filters: (index) => index.owners.filter((o) => index.ownerSeasons.filter((x) => x.owner === o).length > 1).map((o) => ({ value: o, label: o })),
    parseFilter: String,
    rankedBy: 'their best and most recent real-life seasons, draft position and time on rosters',
    rankedNote: 'How well known they are league-wide counts too, so a star never scores big.',
  },
];

export const topicById = (id) => TOPICS.find((t) => t.id === id) || null;
