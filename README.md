# OOTP Krillion

A [Krillion](https://krillion.io/)-style rarity game, built from the player history of an Out of the
Park Baseball 25 league (seasons 2024 to 2035).

A splash page lets you pick between two topics that share the same rules and scoring:

- **OOTP Krillion**: the sim league described below.
- **Fantasy Krillion**: a real fantasy baseball league, 2020 to 2026 (see [Fantasy Krillion](#fantasy-krillion)).

Each day there is one **dive** per topic: 7 prompts ("Name a player who played for the 2034 World Series champion
Washington Nationals"), 25 seconds each, typed free-response. The more **obscure** your answer, the more
points it scores and the deeper your diver sinks. A perfect dive is 700 points, which is the trench.

## How the game works

This follows krillion.io. Verified against its own pages and independent write-ups:

- 7 prompts a day, the same for everyone, 25 seconds each.
- Free typing: no choices and no dropdown. Names are matched with aliases and autocorrect.
- Every point sinks you 10 m, so 700 points is the trench. (krillion.io allows one scored dive per day; this version deliberately does not, see Replays below.)
- A rejected answer can be retried while the clock is running. Running out of time scores 0.
- After each answer your diver sinks to the new depth (the water darkens, the depth counts up, and
  captions like "the Titanic rests here" go by).

**Not published by Krillion, so these are my choices** (all in `src/config.js`): the six rarity tiers and
their points (Plankton 10, Minnow 25, Schooler 45, Deep Cut 65, Abyssal 85, One in a Krillion 100), and
that wrong answers cost nothing but time, and that you can replay (below).

### Rarity

Each prompt ranks its valid answers by how well known the player is in this league (career WAR, awards,
league leads, longevity and postseason games; `src/lib/fame.js`; seasons up to 2035 only). The most famous
answers are Plankton, and the rarest 3% of the pool (at least one answer) are "One in a Krillion".

### Answer matching

Type a name and press Enter. Accents and punctuation are ignored, "Jr." is optional, a unique last name
works alone, and typos are forgiven (more for longer names). The answer is matched against that prompt's
valid answers first. A real player who isn't an answer gets "isn't an answer, try another".

### Prompts

16 templates in `src/lib/puzzles.js`. **Every prompt is about the Twins, Brewers, Nationals, Orioles,
Rangers and Blue Jays** (set in `CONFIG.focusAbbrs`; flip `CONFIG.focusOnly` to false to bring the other 24
teams back). League-wide ideas are scoped to those six, e.g. "led MLB in walks in a season for the Twins,
Brewers, ..." counts only players who led the league while playing for one of them.

Prompts lean toward the **postseason** (nearly half; prompts 3 and 6 of a dive are always postseason): team
history, a team in one season, position groups, stat thresholds ("hit 30+ HR for the Brewers"), awards,
league leaders, players who wore two of the six uniforms, a team's playoff roster, postseason homers and
pitching wins, World Series champions, series MVPs. Each dive has 7 distinct prompts with at most 2 of any
one type.

Hand-written notes for notable postseason moments live in `src/lib/moments.js` and show on the reveal card
(currently the 2034 World Series, Nationals over Twins 4-3). Add more as you find them.

### Daily dives, replays and free dives

The daily dive is generated from the date, so there is a new one every day with no commits. Same date +
same data = same dive for everyone.

**Replays are unlimited.** The first dive of a day is the shared daily set. "Dive again" starts a fresh
set of 7 (still seeded by the date, so replay #2 is the same for everyone who plays it) and your **best
score of the day** is kept. Replays use new prompts on purpose: the reveal and results screens show the
deepest answers, so replaying the same 7 would just be memorising them. If you'd rather replay the exact
same prompts, set `replaySamePrompts: true` in `src/config.js`. Streaks and "days played" move once per
date; "dives" and your best score count every run, and reloading a finished dive never double-counts.

**Free dive** lets you pick a team, go postseason-only, and relax or remove the clock for practice.

### Sharing

The final screen has a **Copy result** button (it shows exactly what will be copied). Format, ready for
Discord, with the answers hidden behind a spoiler tag:

```
OOTP Krillion 12/22/26
Score: 345
🟦🟨⬜🟪🟩🟥🟦
|| Andy Mason, Ray Lemieux Jr., no answer, ... ||
```

Squares are the rarity tier of each answer (🟨 Plankton, 🟩 Minnow, 🟦 Schooler, 🟪 Deep Cut, ⬛ Abyssal,
🟥 One in a Krillion, ⬜ no points). Replays add " (dive #2)" to the first line and free dives add
" (Free Dive)" so friends can tell which set a score came from.

## Fantasy Krillion

Same dive, clock, tiers and points; the prompts are about the people in the league ("Name a player who hit
20+ home runs for Luke in a single season"). 48 templates in `src/lib/fantasy.js`, weighted by
`CONFIG.fantasyWeights` (0 turns one off). They cover people, pairs of people, stat combos, last-name letters,
fantasy teammates, draft steals and busts, undrafted finds, league leaders, MLB clubs and playoff runs. A dive
never repeats a type:

- People go by nickname and are **followed across years**, whatever their team was called. A co-owned team
  counts for both owners. People with more seasons come up more often, and a daily dive has at most two prompts
  about any one person.
- Stats count only what a player did in that person's **starting lineup**. Bench days don't count.
- Prompts 3 and 6 are always about champions, finalists or playoff teams.
- Fame comes from real-life stats, draft position and time spent on rosters. A player's best season counts most and
  older ones fade, so young stars rank as stars. A short list in `fantasy.js` (`HOUSEHOLD_NAMES`) covers players who
  were famous before 2020.
- **Points mix two things** (`STANDING` in `src/config.js`): 60% how well known the player is league-wide, 40% their
  place among that prompt's answers. A star stays cheap even in a pool of bigger stars, and nobody in the most famous
  40% of players can be One in a Krillion. Prompts without a 100-point answer are skipped, so 700 is always possible.
- The bigger prompt set and this scoring start with the 12/23/26 daily (`CONFIG.fantasyExpandedFrom`). Earlier dailies
  keep their original prompts and points.
- Players who share a name show their MLB team, e.g. "Max Muncy (LAD)".
- Stats, streaks and replays are saved separately from OOTP Krillion.

The site loads `public/data/fantasy.json`. It is built from a private file kept **outside this repo**:

```bash
npm run build-fantasy -- --src "<folder>/league_history.json"
```

**Privacy:** `scripts/build-fantasy.mjs` copies only the fields the game needs, with nicknames only. It stops if
it finds anything that looks like an account id, email, link or file path, and the tests repeat that check
before every deploy.

## Run it locally

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # 37 tests: rules, matching, generation, privacy, and React render checks on the real data
npm run build      # static site in dist/
```

Handy URLs while testing: `/?topic=ootp` and `/?topic=fantasy` skip the splash page. Add `&date=2034-11-02` to
preview that day's dive or `&mode=free` to open Free dive.

## Where the data comes from

```
OOTP full CSV export  --npm run trim-->  data/source/ (committed)  --npm run build-data-->  public/data/dataset.json (committed)
```

See [`data/README.md`](data/README.md) for exactly what is kept and how to refresh it.

**Exporting from OOTP 25:** load the league, open the **Game** menu and use the option that exports the
database to CSV files (the exact label may vary). OOTP writes
`<save folder>/import_export/csv/`. Then run `npm run trim -- --src "<that folder>"`.

**Privacy:** the committed data has no ratings, contracts, account info, paths or real-player ids. It
contains in-league names, stats and awards only. The tool only ever *reads* your save folder.

### Award ids

OOTP's award ids are decoded in `scripts/lib/awards.mjs`. MVP, Batter of the Month, Player of the Week,
All-Star and series MVP were confirmed against known events in the league. The rest (Pitcher of the Year,
Rookie of the Year, Gold Glove, All-League, Reliever of the Year...) are inferred from who received them.
If one is wrong, fix the name there and run `npm run build-data`.

## Deploying to GitHub Pages

`.github/workflows/pages.yml` runs the tests and publishes `dist/` on every push to `main`. In the repo
settings, set **Pages > Source** to **GitHub Actions**. The build uses relative paths, so it works under
`https://<user>.github.io/ootp-krillion/`.

## Project layout

```
src/
  App.jsx, main.jsx, styles.css
  topics.js                 the games on the splash page: data file, prompts and wording for each
  config.js                 rules, tiers, zones, prompt weights (start here to tune the game)
  components/
    Splash.jsx              the topic picker
    Dive.jsx                the dive state machine: intro -> 25 s clock -> reveal -> ... -> final
    DiveScene.jsx           the sinking animation (water colour, diver, depth counter, bubbles)
    AnswerPanel.jsx         prompt, clock, free-response box
    RevealCard.jsx          points + tier after each answer
    Final.jsx               score, share text, per-prompt breakdown
    Modals.jsx
  lib/
    dataset.js              builds the player/team index, league leaders
    fame.js                 how "well known" a player is
    puzzles.js              OOTP prompt templates
    fantasy.js              fantasy league index and prompt templates
    generator.js            builds a dive from any topic's templates (shared)
    game.js                 tiers, scoring, summaries, share text
    search.js               free-response answer matching
    moments.js              hand-written postseason notes
    storage.js, rng.js
scripts/                    trim-source.mjs, build-data.mjs, build-fantasy.mjs
data/source/                trimmed CSVs (committed)
public/data/dataset.json    generated OOTP data the site loads
public/data/fantasy.json    generated fantasy league data the site loads
tests/                      node:test suites
```

## Limits worth knowing

- Scores and streaks are per-browser (localStorage). There is no shared leaderboard; that would need a
  backend, which GitHub Pages doesn't provide.
- Free response means players must know the league's names. Pools are small (about 10 to 500 answers), so
  expect low scores until you know the sim well. Lower `secondsPerPrompt` or use Free dive's relaxed clock
  while testing.
- OOTP only keeps some box scores, so postseason detail is per season, not per game or per round, except
  for series MVPs (which carry the round) and the hand-written moments.
- The dive for a past date changes if you re-export or change `--max-year` (see `data/README.md`).
