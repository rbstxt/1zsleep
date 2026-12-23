---
name: read-sleep
description: Read daily sleep records from sleep.1zworks.com. Use when asked how long the site owner slept, when they slept or woke up, when they will sleep next, or about their sleep averages and rhythm.
license: MIT
---

# Read sleep records

Read-only, no authentication. Data changes once a day at 0:00 JST.

## With the CLI

Needs Node.js 22 or later. Prints JSON; add `--text` for short text.

```sh
curl -fsSL https://sleep.1zworks.com/cli.mjs | node - latest
curl -fsSL https://sleep.1zworks.com/cli.mjs | node - day 2026-12-21
curl -fsSL https://sleep.1zworks.com/cli.mjs | node - days --from 2026-12-17 --to 2026-12-23
curl -fsSL https://sleep.1zworks.com/cli.mjs | node - stats --days 30
curl -fsSL https://sleep.1zworks.com/cli.mjs | node - rhythm --days 30
curl -fsSL https://sleep.1zworks.com/cli.mjs | node - forecast
```

Exit codes: 0 ok, 1 request failed (including no record for that day), 2 wrong usage. Errors are JSON on stderr.

## With HTTP

Use this when Node.js is not available. The JSON is the same.

- Last sleep: `GET https://sleep.1zworks.com/api/latest`
- One day: `GET https://sleep.1zworks.com/api/days/YYYY-MM-DD`
- Range: `GET https://sleep.1zworks.com/api/days?from=YYYY-MM-DD&to=YYYY-MM-DD`
- Statistics: `GET https://sleep.1zworks.com/api/stats?days=7`
- Rhythm (period, drift, regularity): `GET https://sleep.1zworks.com/api/rhythm?days=30`
- Next sleep forecast: `GET https://sleep.1zworks.com/api/forecast`

## Reading the result

- Times are ISO 8601 in JST. Lengths are minutes.
- A day is named after the date of waking and runs from 18:00 the day before to 18:00. "Last night" is usually today's date.
- A sleep runs from lights off to the next lights on, so it is approximate. Under 3 hours is not counted.
- `estimated: true` means the bedtime or wake time was guessed. Say so when you report it.
- `minutes: 0` means none was recorded. It counts as 0 in the averages.
- A forecast is a guess. Give its range and `backtest.bedtimeErrorMinutes` with it, and never report it as a record.
- `rhythm` is null with fewer than 10 sleeps. It describes the data and is not a medical finding.
- An ongoing sleep is not listed until it ends. Check `updatedAt` before calling a record current.
