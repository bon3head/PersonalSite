# Optimization and correctness pass (2026-12-01)

Baseline f202102 (production at the time). Branch claude/project-thread-t4ryvt. Evidence layer for everything here: FIXTURE (cloud container, SwiftShader, Node fakes, Playwright routes). Nothing was observed in production; production claims wait for Justin's SETUP 6 smoke.

- CLAIMS.md: the speed claims with denominators (helper re-pick about 75x to over 300x warm, 19x to 47x on the first re-pick after a layout change; visitor B5 about 2.2x main-thread script, wall time unchanged within noise) and the deletions.
- INVARIANTS.md: the invariant register, each labeled PROVED UNDER ASSUMPTIONS, EXHAUSTIVELY CHECKED, PROPERTY-TESTED, COUNTEREXAMPLE or OPEN.
- BUG-LEDGER.md: every historical fix found, with its disposition and the new checks.
- MUTANTS.md: red/green runs of every new check against a narrow mutant (all red, see the table).
- BENCHMARK-PROTOCOL.md: machine, browser, workloads, sample rules.
- mutate.py: the mutant runner. results/: raw benchmark and mutant output.

New tests: tests/tip-index.test.ts (T-OPT-1, T-OPT-1b, T-OPT-3), tests/tip-index.oracle.spec.ts (T-OPT-2), tests/pins.property.test.ts (P-PIN-1, P-PIN-2), tests/invariants.test.ts (I-ADMIT-1, I-ADMIT-2, I-PULL-1, P-SIGN-1).
