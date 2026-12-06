# Expired discount code check (T-0002)

Read-only report that flags published discount codes that are probably expired or broken. It gives advice only: it never archives, edits or unpublishes anything.

## Status: delivered DISABLED

Not scheduled, no cron entry in `vercel.json`, no workflow. It runs only when someone runs the command below.

## Baseline and ROI (estimates)

- Baseline manual time: **~20 min/week** (estimate, not measured). Assumption: open each published code offer in /admin and the store site and try the code, ~2 min per offer, ~10 live code offers. Today there are only **2** published code offers (run 2026-12-06), so the real baseline today is ~4 min/week. The script pays off as the catalogue grows (affiliate import).
- Script run: ~1 min/week to run and read the report. Running cost: $0 (no AI, no paid APIs).
- To verify the saving: log minutes spent on code checks for 4 weeks before enabling, then 4 weeks after.

## Signals

| Signal | Confidence | Evidence |
|---|---|---|
| `ends_at_passed` | high | `ends_at` is in the past but status is still `published` |
| `terms_date_passed` | medium | a date in terms/description has passed and `ends_at` is empty |
| `negative_feedback` | medium | >= 5 visitor votes and < 40 % say the code worked |
| `store_page` | medium/low | (opt-in) the store page has an expiry phrase near the code (medium), or returns 404/410 (low) |
| `never_verified` | low | only added to an existing suspect: no human verification in 30 days |

Limitations: store pages are only fetched with `--store-pages`, from `stores.website_url` (never `affiliate_url`, which would register fake affiliate clicks). Many stores show codes only in their checkout or in JavaScript, so a clean store page is not proof that a code works.

## Run

```
node --env-file=.env.local ... (or set the variables)
npm run check:expired-codes -- [--store-pages] [--out report.md]
npm run check:expired-codes -- --input docs/automation/sample-offers.json
```

Needs `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (used for `GET` only). With `npm run`, pass them via `node --env-file`, e.g. `node --env-file=.env.local --import ./scripts/register-ts-resolver.mjs scripts/check-expired-codes.mjs`.

## Monitor

Exit code is 0 when the report was produced; a failed Supabase request throws and exits non-zero. Store page failures are recorded per offer and never abort the run.

## Disable

Nothing to disable while unscheduled. If it is scheduled later, remove that schedule entry. To remove the feature: delete `src/features/code-expiry-check/`, `scripts/check-expired-codes.mjs`, `scripts/test-code-expiry.mjs` and the two `package.json` entries.

## Manual fallback

Review offers in /admin by hand.

## Next step (not built)

Weekly schedule posting the report to Buzz; needs Hugo's approval to enable.
