# Data layout

```
data/
  raw/       <- (optional, git-ignored) drop your full OOTP CSV export here, ~180 MB
  source/    <- trimmed CSVs, COMMITTED (~1.3 MB). The game is rebuilt from these.
public/data/
  dataset.json   <- generated from data/source, COMMITTED. This is what the OOTP game loads.
  fantasy.json   <- built by `npm run build-fantasy` from a private file outside this repo, COMMITTED.
                    Nicknames only. See the main README.
```

## What is in `data/source/`

Only what the game uses, MLB level only, seasons up to the cutoff year (2035):

| File | Columns kept |
| --- | --- |
| `teams.csv` | team id, city, abbreviation, nickname |
| `team_history.csv` | per-season abbreviation, playoff / title flags, division finish |
| `team_history_record.csv` | per-season wins and losses |
| `players.csv` | id, first/last name, nickname, position, bats, throws, date of birth |
| `players_career_batting_stats.csv` | MLB regular season (`split_id` 1) and playoffs (`split_id` 21) |
| `players_career_pitching_stats.csv` | same, for pitching |
| `players_awards.csv` | MLB awards (All-Star, MVP, Gold Glove, series MVP...) |

Not included on purpose: ratings, contracts, salaries, scouting, personality, birthplaces,
coaches/managers, trades, injuries, minor-league rows, per-game logs, images.

All players are generated names from the sim league (none carry a real-player id).

## Refreshing the data

After simming more seasons, or to change the cutoff year:

```bash
# 1. In OOTP: export the database to CSV (see the main README). Then trim it:
npm run trim -- --src "<save folder>/import_export/csv" --max-year 2035

# 2. Rebuild the website data from the trimmed files:
npm run build-data -- --max-year 2035

# 3. Check everything still works, then commit data/source and public/data/dataset.json
npm test
```

`--max-year` hides everything after that season (stats, awards, playoffs), so a save that has been
simmed to 2045 still plays as a game about 2024 to 2035.

Heads up: daily puzzles are generated from the date **and** the dataset. If you change the cutoff year
or re-export, the puzzle for a given past date will change.
