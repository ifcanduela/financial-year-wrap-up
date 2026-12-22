---
title: Move a rule to the top when an amount is added to it
rank: "zr"
created: 2026-12-05T07:55:01Z
updated: 2026-12-05T07:55:01Z
---

New rules with an exact amount are inserted at the top so they beat broader rules, but adding an amount to an existing rule on the Rules page leaves it where it is, where a broader rule above it can still win.

## Acceptance criteria

- When an amount is added to an existing rule that has a broader rule above it matching the same transactions, either move it to the top automatically or show a warning with a "Move to top" button.
- Rules page shows a hint on any rule that never wins because an earlier rule always matches first (0 hits while it matches transactions).
