// "Fame" is how well-known a player is in this league. A puzzle ranks its answers by fame:
// the most famous answer is shallow and common, the least famous is the deepest ("the Krillion").
//
// It is built only from data in the export (WAR, awards, postseason games), nothing external,
// and only counts seasons up to the dataset's cutoff year.

const AWARD_POINTS = {
  mvp: { 1: 12, 2: 5, 3: 3 },
  cy: { 1: 8, 2: 3, 3: 2 },
  roy: { 1: 3, 2: 1, 3: 0.5 },
  reliever: { 1: 2, 2: 1, 3: 0.5 },
  gg: { 1: 1.5 },
  allleague: { 1: 2 },
  as: { 1: 2, 2: 2 }, // finish 2 = reserve selection, still an All-Star
  botm: { 1: 0.8 },
  potm_p: { 1: 0.8 },
  rotm: { 1: 0.4 },
  potw: { 1: 0.3 },
};

export function computeFame(p) {
  let fame = 0;

  // production: positive WAR only, so a long bad career doesn't read as "famous"
  const years = new Set();
  for (const r of p.bat) {
    fame += Math.max(0, r.war);
    years.add(r.year);
  }
  for (const r of p.pit) {
    fame += Math.max(0, r.war);
    years.add(r.year);
  }
  fame += years.size * 0.4; // longevity

  for (const a of p.awards) {
    if (a.key === 'seriesmvp') {
      fame += a.position === 0 ? 8 : 3; // position 0 = the World Series
      continue;
    }
    const table = AWARD_POINTS[a.key];
    if (table) fame += table[a.finish] ?? 0;
  }

  // league leads (HR title, saves leader, WAR leader...)
  for (const l of p.leads || []) fame += l.stat === 'war' ? 3 : 1.5;

  // postseason exposure: every playoff game played adds a little
  let poGames = 0;
  for (const r of p.batPO) poGames += r.g;
  for (const r of p.pitPO) poGames += r.g;
  fame += poGames * 0.05;

  return Math.round(fame * 100) / 100;
}
