---
title: Income → spending flow chart (Sankey)
rank: "i"
created: 2026-12-05T07:54:38Z
updated: 2026-12-05T07:54:38Z
---

Show where the year's money goes as a Sankey diagram on the Overview: income categories on the left, flowing into spending categories, with what was saved as its own band.

## Acceptance criteria

- Income categories (Salary, Interest, Other income) flow into a central "Income" node, which splits into spending categories plus a "Saved" node.
- Transfer categories (Own accounts, Investments) are left out, consistent with the other totals.
- Refunds net out inside their category; uncategorized rows appear as "Not categorized yet" so the totals match the stat tiles.
- Small categories fold into "Other" so the chart stays readable (at most ~10 spending nodes).
- Hover shows the amount and share of income; clicking a category opens Transactions filtered on it.
- Respects the year selector and both themes (paper and night, with glow at night).

## Notes

- ECharts has a Sankey series; register `SankeyChart` in `app/components/EChart.vue`.
- Totals come from `yearStats()` in `app/utils/stats.ts`; it may need a per-income-category breakdown.
