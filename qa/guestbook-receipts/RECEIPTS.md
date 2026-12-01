# Guestbook mark receipts: receipts and release record

Date 2026-12-01. Base: f092745 (PR #12 head, unchanged since the brief). Release branch: astryx-polish-r2 at 2d75332 (Vercel production). Work branch: claude/project-thread-hagjno.

## What changed (f092745 to the release head)

- api/sign.js: a 201 carries `id` (the GitHub issue number) only when GitHub's create answer has a positive integer `number`.
- tools/pull-guestbook.mjs: identity is the issue number (twins with the same seed both list), `source: "github"` on a pulled file; the committed public/guestbook.json says `source: "none"`.
- .github/workflows/guestbook-deploy.yml: fails visibly when VERCEL_GUESTBOOK_HOOK is missing; concurrency moved to the job (after its `if`) so unrelated issue events never cancel a waiting deploy; records the hook answer.
- src/lib/guestbookStore.ts, src/chrome/GuestbookSheet.tsx, src/chrome/PinsLayer.tsx, src/motion/guestbook.ts, src/motion/pins.ts, src/chrome/chrome.css: waiting notes, the receipt (`?mark=<n>#guestbook`), the reveal, own-pin provenance, Edit mark, identity by number.
- spec/astryx/DESIGN.md 1.11.0 (6.14 Receipts), spec/astryx/specs/S09-copy-deck.md 1.9.0 (approved by Justin 2026-12-01), guestbook/shared/SETUP.md, DOCS-INGEST.md.
- tests/guestbook.receipts.spec.ts (new, T-GBR-1..16), tests/guestbook.shared.spec.ts (identity), tests/guestbook.spec.ts (aligned to 1.11.0, below).

## The reveal treatment

On a found receipt the field replays the writer's lock-in with the mark's own seed: the name resolves left to right through the seeded noise, the pin takes the mark's color, the camera pulls back. "Show on field" closes the sheet, hands the pin to the first shared slot for the rest of the visit (five newer marks never push it off), opens its line and moves focus to it. Reduced motion: same pin, color, spot and focus, no noise or camera move. No WebGL: the same name, line and status as text, control Close.

## Three states: code and copy

| State | Trigger | Copy (S09) | Code |
|---|---|---|---|
| Waiting | Lock in, no answer yet | C-GB-SENDING | GuestbookSheet lockIn |
| Waiting | 201 with id | C-GB-PUBLIC + C-GB-LINK | publishSignature result `public`; setSignatureId |
| Waiting | receipt, list lacks n | C-GB-ABSENT | receipt effect, readSnapshot |
| Waiting | receipt, read failed or source none | C-GB-READFAIL | readSnapshot null or source none |
| Waiting | receipt, list holds n | name, line, C-GB-FOUND | replay(); Show on field |
| Rejected | 422 held | C-GB-HELD, Edit mark | EDITABLE; again() keeps fields, removes the refused copy, keeps fill timer |
| Rejected | 422 empty | C-GB-EMPTY, Edit mark | same |
| Rejected | 429 limit | C-GB-LIMIT | publishSignature `limit` |
| Rejected | 429 not JSON (firewall) | C-GB-BURST | publishSignature `burst` |
| Rejected | 503, 502, timeout, network | C-GB-OFFLINE | publishSignature `offline` |
| Rejected | 2xx without id (incl. trap) | C-GB-UNCONFIRMED | publishSignature `unconfirmed` |
| Removed | list drops n | C-GB-ABSENT; the well clears; the shared pin leaves the field | forget(); SHARED_EVENT |
| Removed | writer's own pin | line + C-GB-LOCAL + C-GB-LINK | PinsLayer own pins |

## Review findings G01 to G16 (00-review.md)

| Id | Disposition | Evidence |
|---|---|---|
| G01 | OPEN for production: owner smoke | SETUP 6 rewritten; run after merge |
| G02 | FIXED | T-GBR-1, T-GBS-2 |
| G03 | FIXED | T-GBR-7 (8 variants) |
| G04 | FIXED in code; live two-browser smoke after merge | T-GBR-5, T-GBR-11 |
| G05 | OPEN, reproduced, not in scope: keymap overflows at 390px | T-S04-1 measures 607px right edge at 390; screenshots |
| G06 | NOT INVESTIGATED | none |
| G07 | FIXED | T-GBR-5, T-GBR-13 |
| G08 | DOCUMENTED best effort (DESIGN Rate limits), demonstrated | T-GBR-2; judge: 10 concurrent at 28 filed gave 38 |
| G09 | FIXED: absence names no cause | T-GBR-3, T-GBR-11 |
| G10 | FIXED: identity by issue number | T-GBR-3, T-GBR-9, T-GBR-12, T-GBS-6 |
| G11 | FIXED in file; live skip behavior UNVERIFIED | T-GBR-4 |
| G12 | FIXED for receipts (source none reads READFAIL) | T-GBR-5 |
| G13 | FIXED | T-GBR-8 |
| G14 | FIXED | T-GBR-14, T-GBS-4 |
| G15 | Simulated keyboard pass at 390 (visualViewport override, labelled simulated); real device OPEN; desktop restart on name focus remains BLOCKED (not reproduced) | T-GBR-13, 12-first-mark-keyboard-390.json |
| G16 | FIXED | T-GBR-6 |

The prior review's ancillary-file pass was not exhaustive, and this record does not claim that coverage.

## Independent judge (judge seat, fresh context, read-only, fixtures only)

- Loop 1 on 45b7706: REQUEST CHANGES. Major: a removed shared mark stayed on the field for the rest of the visit after the receipt read absent. Minors: visitor name rendered as the status; late 201 past the timeout lost; Edit mark reset the fill timer (bot trap); late refusal after Sign again dropped; address scene; legacy identity by seed and name; no-WebGL "on the field" claim; concurrency over the caps. Fixed in 4f63967: the major, name/status, fill timer, legacy identity, no-WebGL copy and seed readout. Written into DESIGN as known limits: late answer past the timeout, late refusal after Sign again. Address scene: DESIGN matched to code. Caps: already best effort.
- Loop 2 on 4f63967: APPROVE WITH MINORS. Fixed in 87c2b35: one persistent status region (found is announced), the page-load read can no longer overwrite a fresh read, a test for the featured-mark drop (mutation check: removing the fix fails T-GBR-16). Logged: legacy line whitespace can split one mark into two pins; changelogs (now updated).
- Judge evidence lived in /tmp/judge and /tmp/judge2 on the session machine (not kept).

## Commands and exit codes

| Command | Where | Result |
|---|---|---|
| git apply --check 01-mark-receipts.patch | isolated f092745 | exit 0 |
| npm run build; shared spec | f092745 | exit 0; 9 of 9 |
| guestbook.spec + chrome.spec | f092745 | exit 1; 18 of 19, T-GB-10 timeout (600 s) |
| npx tsc --noEmit | before and after | exit 0 both; no new diagnostics |
| npm run lint, build, theme:check, banned-scan dist | release head | exit 0 each |
| shared + receipts specs | 87c2b35 | exit 0; 32 of 32 |
| full gate sequence (build, lint, theme:check, banned-scan dist, every Playwright test) | 87c2b35, no GUESTBOOK_TOKEN | exit 1; 205 passed, 4 failed, 1 skipped (42.1 min) |
| guestbook.spec after aligning tests | release head | exit 1; 11 passed, T-GB-10 failed; T-GB-10 alone: pass (9.3 min), then fail |

The gate ran with qa/polish-2/playwright.local.config.ts (the repo config plus a local Chromium and SwiftShader flags), because the pinned Playwright wants Chromium 1248 and the cloud has 1243. `npm run gates` verbatim cannot launch a browser here.

The 4 failures on 87c2b35, all tests/guestbook.spec.ts:
- T-GB-2, T-GB-7: `text=Sign again` now also matches the C-GB-OFFLINE note ("...sign again."), so the click landed on the note. The tests now click the button by role. No assertion changed.
- T-GB-5: under reduced motion the taller panel (C-GB-DISCLOSE) puts the well's lane tip outside the free region, so DESIGN 6.14's existing fallback places the pin at the free region's center (lane -1). The test now checks that rule (on a tip, or lane -1, and in view above the panel).
- T-GB-10: the own pin's line now ends with C-GB-LOCAL (DESIGN 1.11.0); the test reads the line text and the provenance separately.

T-GB-10 remains intermittent: at 390px on LeafLink the pin re-picks with reason "fit" while it settles, and once the label ended past the right edge. qa/guestbook-receipts/pin-probe.cjs shows the same wandering and "fit" re-picks on a build of f092745 (base) as on the release head, so it predates this work. Traces: /mnt/project-files/guestbook-receipts/traces/T-GB-10-fail-1.zip and -2.zip (project files, too large for the repo).

## Screenshots (390 x 844, SwiftShader, fixtures)

01 sending, 02 filed with link, 03 receipt absent, 04 found without WebGL, 05 read failed, 06 held, 07 receipt replay, 08 revealed on the field, 09 reveal under reduced motion, 10 writer reads absent (well empty), 11 own pin provenance, 12 first mark with a simulated keyboard (12-first-mark-keyboard-390.json has the boxes).

## Rollback

- Before merge: `git checkout f092745 -- <files>` for the files above; delete tests/guestbook.receipts.spec.ts and qa/guestbook-receipts/.
- After merge: production rollback in Vercel to deployment dpl_A9Hi8a8TywyP4WPJLxp2pM9YH3KC (2d75332, the current production), then `git revert -m 1 <merge sha>` on astryx-polish-r2. To stop sharing without a revert: delete GUESTBOOK_TOKEN in Vercel and redeploy (SETUP 7).

## Unresolved

- Owner smoke (SETUP 6) in production: G01, G04 live, G11 live, GitHub's live `number`.
- G05 keymap overflow at 390px; G06; G15 real device; T-GB-10 intermittent pin settle (pre-existing).
- Known limits in DESIGN 6.14 Receipts.
