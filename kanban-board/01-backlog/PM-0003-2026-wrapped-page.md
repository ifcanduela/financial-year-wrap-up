---
title: 2026 Wrapped page
rank: "v"
created: 2026-12-05T07:55:01Z
updated: 2026-12-05T07:55:01Z
---

A fun, shareable-feeling summary of the year, in the style of a music-app "wrapped": one big stat per card.

## Acceptance criteria

- Cards for at least: most visited shop (by number of visits), biggest spending day, priciest and cheapest month, biggest single purchase, favourite takeaway, number of spending-free days, longest no-spend streak, total spent on the top category, savings rate.
- Each card has a headline number plus one line of context (e.g. "69 visits, €2.633 in total").
- Respects the year selector, and leaves out transfers and fixed costs where that makes sense (e.g. "biggest purchase" should not be the mortgage).
- Works on phones (one card per screen, swipe or scroll) and in both themes; the night theme can lean into the glow.
- Nothing leaves the browser.

## Notes

- Daily totals and quantiles already exist in `app/utils/heatmap.ts`; monthly totals in `app/utils/stats.ts`.
