# Session log
<!-- last_commit: 76701a137a2f6ab56e2c337721b4d5609928b2f3 -->

Append-only. One entry per work session, newest at the bottom. This exists
because work on this project happens across different machines, IDEs, and
tool sessions that don't share memory with each other -- this file is the
one thing that does.

**Mode: team.** Multiple commit authors detected. Attribute each entry (`**<name>**, 2026-01-01`) and write for someone else reading it, not just yourself.

---
## 2026-11-16

**<name>**, <!-- TODO: what happened, what was decided, what's unresolved/next. -->

Commits since last entry:
```
76701a1 2026-09-17 Run the test suite in CI
0081075 2026-09-17 Fix stored XSS, upload path traversal, and an exposed Flask debugger
7a46935 2026-08-16 Add a project description to the README
8cd86fd 2026-08-15 Gitignore local working notes (CLAUDE.md, observe.md)
88a4d1d 2026-08-15 Replace static token auth with signed sessions, fix broken artwork creation, add tests
f534a23 2026-05-06 Rename nlp-service to nlp, remove dashes from NLP section in README
18c75fc 2026-05-06 Add professional NLP search description to README
ee73109 2026-05-06 Fix README: correct setup instructions, remove student notes, update API table
7cdba43 2026-05-06 Remove project structure from README
91af8b9 2026-05-06 Add architecture diagram to README
4b3aaa9 2026-05-06 Remove emoji icons from README
ced45c8 2026-05-06 Initial commit: Saint Martin's Abbey artwork registry
```

---

## 2026-12-02

Engineering loop run by Claude (standard depth: baseline tests, UI and backend start check, ruff bug-class lint, passive secrets scan).

- Tests: **PASS** `npm test` - ℹ duration_ms 14433.62
- UI/backend: PASS: starts through the launcher and renders (own design by choice)
- Changed: 
  - nothing changed: the ZERO retheme was reverted at the owner request and a later lint cleanup was undone to keep it original
- Nothing committed. Report: `C:\Projects\engineering\projects\museum-collection-manager.md`

---
