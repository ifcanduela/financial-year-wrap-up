---
title: Detect subscriptions and recurring payments
rank: "r"
created: 2026-12-05T07:55:01Z
updated: 2026-12-05T07:55:01Z
---

Find recurring payments automatically (same counterparty and amount at a regular interval) and list them on their own page or Overview section, so subscriptions are easy to spot and categorize.

## Acceptance criteria

- Detects monthly, quarterly and yearly series: same counterparty, same (or nearly the same) amount, roughly regular gaps between payments, at least 3 occurrences.
- Works through PayPal: series are split by amount, so the €13,99 (Jan–Aug) and €12,99 (Aug–Nov) PayPal payments show up as two separate series.
- Each series shows: counterparty, amount, interval, first and last payment, total for the year, and whether it still looks active (a payment within the expected interval of the last statement date).
- Flags price changes when a series continues at a different amount.
- One click creates a rule for a series (counterparty + exact amount, using the existing amount rules), with a category and tags.
- Shows the yearly total of all active subscriptions.

## Notes

- Exact-amount rules already exist (`amount` on `Rule`, inserted at the top by `addRule`).
- Direct debits carry a mandate id (`MndtId`) in CAMT.053 that is not parsed yet; it would identify a series more reliably than amount alone.
