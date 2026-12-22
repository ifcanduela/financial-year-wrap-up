---
title: Balance over time chart
rank: "x"
created: 2026-12-05T07:55:01Z
updated: 2026-12-05T07:55:01Z
---

Show the account balance through the year as a line chart, per account and combined.

## Acceptance criteria

- Uses the closing balances (`CLBD`) already stored in the `balances` table on import.
- One line per account plus a combined total, with a crosshair tooltip showing the date and balances.
- Days without a statement carry the previous balance forward (no gaps or drops to zero).
- Marks the year's highest and lowest point.
- Respects the year selector and both themes.

## Notes

- The importer has stored closing balances from the start, so no re-import is needed.
- Account names can be added to the `accounts` table (it already has an optional `name`) so the legend is not just IBANs.
