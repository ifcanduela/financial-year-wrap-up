# Year wrap-up

A local-first Nuxt app to categorize a year of ABN AMRO transactions and chart it.
Everything runs in the browser; data lives in IndexedDB and is never uploaded.

```sh
npm install
npm run dev      # http://localhost:3000
npm test         # parser + import/rules tests (uses ./import-data if present)
```

1. **Import**: drop the CAMT.053 XML files. Re-importing is safe (deduplicated per bank reference).
   Optionally drop PayPal activity exports (CSV, English or Spanish, one per account) too: each PayPal debit on the
   bank statement is linked to its PayPal payment (same euro amount, up to 8 days later), so it shows
   the merchant and item, groups by merchant in Review, and rules on the counterparty match it.
2. **Review**: uncategorized transactions grouped by counterparty. Pick a category and create a rule
   (or set it for just those rows).
3. **Overview**: income, spending, savings rate, fixed costs, monthly charts and spending by category.

Rules are checked top to bottom; the first one with a category wins, tags from all matching rules are
added, and categories set by hand always win. Transfers between your own accounts are left out of totals.
Use *Rules → Export backup* to keep your rules and manual choices.

Code: parser `app/utils/camt.ts`, storage `app/utils/db.ts`, rules `app/utils/rules.ts`, stats `app/utils/stats.ts`.
