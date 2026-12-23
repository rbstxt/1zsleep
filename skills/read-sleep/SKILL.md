---
name: read-sleep
description: Read daily sleep records from sleep.1zworks.com. Use when asked how long the site owner slept, when they slept or woke up, when they will sleep next, or about their sleep averages and rhythm.
license: MIT
---

# Read sleep records

Start with `overview`: last sleep, 7- and 30-day averages, the change from the previous week, period and drift, forecast, and notes about caveats. Call more only if it lacks what you need.

CLI, Node 22, no dependencies:

```sh
curl -fsSL https://sleep.1zworks.com/cli.mjs | node - latest   # swap latest for any command below
```

Output is JSON; add `--text` for brief text, or `--fields a,b.c` to keep only some fields.

| Question                                           | Command                                                                     |
| -------------------------------------------------- | --------------------------------------------------------------------------- |
| What is going on / how is the forecast             | `overview`                                                                  |
| One date                                           | `day 2026-12-21`                                                            |
| A range of days, or older days                     | `days --from 2026-12-17 --to 2026-12-23 --limit 30` (follow `next`)         |
| Longest or shortest sleep, last N, estimated only  | `sleeps --sort -minutes --limit 1`, `--min-minutes 420`, `--estimated true` |
| Was the person asleep at a time                    | `at 2026-12-21T23:00:00+09:00` (offset required)                            |
| Averages for another range or vs the period before | `stats --days 30 --compare previous`                                        |
| Period, drift, regularity, concentration           | `rhythm --days 30 --include periodogram`                                    |
| Forecast only / compare methods / old guesses      | `forecast` / `forecast --methods` / `forecast --history`                    |
| Raw data / freshness                               | `csv --from 2026-12-17 --to 2026-12-23`, `health`                           |

HTTP fallback without Node: same JSON at `https://sleep.1zworks.com/api/overview`, `/api/sleeps`, `/api/at?time=...`, `/openapi.json`.

## Gotchas

- A day is named for the waking date and runs 18:00 to 18:00 JST. "Last night" is usually today's date.
- `estimated: true` means bedtime or wake time was guessed, not observed. Say so.
- `minutes: 0` means no sleep was recorded; it counts as 0 in averages, not as missing.
- A forecast is a guess, never a record. Give its range and error.
- An ongoing sleep is listed only after it ends. `notes` says when data is stale. Check `updatedAt` / `nextUpdateAt`.
- Low bedtime or wake-time concentration makes average clock times misleading; rely on the period, drift and individual sleeps instead.
- Errors exit 1 (JSON with `detail` and `hint` on stderr), wrong usage exits 2. Act on `hint` before retrying.
