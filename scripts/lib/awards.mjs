// OOTP award ids decoded from a real export (league_id 200 = MLB).
// `confidence: 'confirmed'` ids were verified against specific known events (messages / box
// scores). 'inferred' ids come from recipient profiles (positions, pitcher share, counts per
// season). If one turns out to mean something else, fix it here and re-run `npm run build-data`.
export const AWARDS = {
  0: { key: 'potw', name: 'Player of the Week', confidence: 'confirmed' },
  1: { key: 'potm_p', name: 'Pitcher of the Month', confidence: 'inferred' },
  2: { key: 'botm', name: 'Batter of the Month', confidence: 'confirmed' },
  3: { key: 'rotm', name: 'Rookie of the Month', confidence: 'inferred' },
  4: { key: 'cy', name: 'Pitcher of the Year', confidence: 'inferred' },
  5: { key: 'mvp', name: 'MVP', confidence: 'confirmed' },
  6: { key: 'roy', name: 'Rookie of the Year', confidence: 'inferred' },
  7: { key: 'gg', name: 'Gold Glove', confidence: 'inferred' },
  9: { key: 'as', name: 'All-Star', confidence: 'confirmed' },
  11: { key: 'allleague', name: 'All-League Team', confidence: 'inferred' },
  13: { key: 'reliever', name: 'Reliever of the Year', confidence: 'inferred' },
  15: { key: 'seriesmvp', name: 'Playoff Series MVP', confidence: 'confirmed' },
};

export const MLB_LEAGUE = '200';
