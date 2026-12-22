---
title: Tag editor on review cards
rank: "zi"
created: 2026-12-05T07:55:01Z
updated: 2026-12-05T07:55:01Z
---

Reuse `TagEditor` (chips, Enter/comma to add, suggestions) on the Review page, instead of the comma-separated tags text box.

## Acceptance criteria

- Review cards use `app/components/TagEditor.vue` for the tags that a new rule (or "Only these") will add.
- Existing tags are suggested.
- The Rules page tag inputs (new rule form and rule list) use it too.
