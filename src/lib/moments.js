// Hand-written notes shown after a puzzle ends, for notable postseason moments.
//
// Every fact here was verified against the saved box scores / play-by-play in the league's
// news folder (only some playoff games are saved, so coverage is partial). Add more entries
// as you find moments worth remembering.
//
// A moment attaches to a puzzle when the puzzle is about the given year AND one of the teams
// (by abbreviation), and the puzzle kind is one of `kinds`.

export const MOMENTS = [
  {
    year: 2034,
    teams: ['WSH', 'MIN'],
    kinds: ['champion', 'po-team-year'],
    title: '2034 World Series',
    text:
      'Washington beat Minnesota 4–3 for the third title in Nationals history. ' +
      'In Game 5 pinch hitter Brandon Glassman hit a 2-run homer in a 5–2 Nationals win. ' +
      'In Game 6 Danny Montoya hit a 2-run walk-off homer in the 12th for a 5–4 Twins win. ' +
      'Washington took Game 7, 11–7 at Target Field, and first baseman Dan Shuppert was series MVP.',
  },
];

export function momentsFor({ year, abbrs, kind }) {
  if (!year) return [];
  return MOMENTS.filter(
    (m) => m.year === year && m.kinds.includes(kind) && abbrs.some((a) => m.teams.includes(a)),
  );
}
