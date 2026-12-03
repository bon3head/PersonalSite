# Claim cards (optimization pass)

Every number here is FIXTURE evidence from the cloud container (Chromium 1243 on SwiftShader, shared CPU), measured on both SHAs with the same scripts, seeds and fixtures (BENCHMARK-PROTOCOL.md). Nothing was measured in production or on a real device. Baseline f202102. Raw files: `results/`.

## C1. Pin re-pick (helper): about 75x to over 300x when warm, 19x to 47x on the first re-pick after a layout change (10 pins)

- Scope: `pinSpots` over the live field, 10 pins (the full 5 own + 5 shared ledger), accept always true, no blocked lanes, one layout at rest per run.
- Observable contract: the spots placed (lane, point, links for every pin) are identical. Placement hash (FNV-1a over all of them) per layout, base and candidate: server 75b31150 = 75b31150, leaflink 1666ec63 = 1666ec63, sidequests 93c0f721 = 93c0f721, scatter 3b45ccce = 3b45ccce.
- Differential oracle: T-OPT-1 (135,315 queries over 8 tip shapes against the shipped linear scan, in Node) and T-OPT-2 (11,187 queries x 3 exclude sets per layout against the f202102 loop over laneTip, on the real field). I-TIP-1 in INVARIANTS.md has the argument for why it holds beyond the tested points. The independent judge broke the first version with exact ties seen from far outside the grid (no strictly nearer lane was ever missed); the stop rule's slack was fixed in 0a41592 and T-OPT-1b replays the case. The timings in the table were taken before that fix; the fix only makes the loop stop later in the far-outside case, and QA re-measures on the final SHA.
- Change: `nearestLane` searched every lane on every call (6,144 laneTip blends per call; a re-pick makes hundreds of calls). It now searches a grid index of the tips, built once per layout state (`src/world/tipIndex.ts`) and rebuilt when the layout data or any weight changes.
- Measurement (median per re-pick, n = 20 samples of 10 calls each):

| layout | f202102 | candidate, warm | warm speedup | index build | first re-pick after a change (build + warm) | speedup |
|---|---|---|---|---|---|---|
| server | 51.8 ms | 0.52 ms | 100x | 0.64 ms | 1.16 ms | 45x |
| leaflink | 17.5 ms | 0.06 ms | 292x | 0.60 ms | 0.66 ms | 27x |
| sidequests | 15.9 ms | 0.09 ms | 176x | 0.61 ms | 0.70 ms | 23x |
| scatter | 13.3 ms | 0.08 ms | 166x | 0.62 ms | 0.70 ms | 19x |

- Denominator: one re-pick of 10 pins. The warm column is the steady state (pins change, the screen box changes, a fit re-pick) at an unchanged layout; the last column is what the first re-pick after a travel or a fresh page pays. A re-pick happens at most once per arrival (L41), so on a visit both kinds occur. No 100x floor is claimed: QA 4A re-measured server warm at 74x, 92x and 88x (the last at reps=50), so on server the warm gain sits near, not reliably above, 100x; on leaflink, sidequests and scatter QA saw 196x to 377x. The first re-pick after a layout change is 19x to 47x at 10 pins and 14x to 16x at 5 pins (QA). Timer resolution is 0.1 ms, so the candidate's warm medians on leaflink, sidequests and scatter are within one or two ticks; read them as "under 0.1 ms".
- Reproduce: `node qa/perf/bench.mjs <port> <label> "pins=10&runs=20&reps=10&scene=<scene>"` against `vite` on each SHA (the `build` column is null on f202102, which has no index).

## C2. Visitor B5 (Show on field with a full ledger): about 2.2x less main-thread script; wall time unchanged within noise

- Scope: `/leaflink?mark=17#guestbook` with a 500-mark list and 5 own marks, phone 390x844 (touch, DPR 2), production build (`vite preview`), fresh browser context per sample. Two more runs change one dimension each: 1440x900, and a list of 50.
- Observable contract: the field drew (`info().calls >= 1`), mark:17 is the first shared pin, placed, with focus on its hit target, and it is the only open line. Every counted sample met it on both SHAs; none were discarded. Re-picks: exactly 1 per sample on both SHAs, so both pay one index build.
- Measurement: CDP `ScriptDuration` from the click to the postcondition (main-thread JavaScript, which is what the change touches), and wall time.

| run | n per SHA | f202102 script median / p95 / max | candidate script median / p95 / max | script speedup | wall median f202102 / candidate |
|---|---|---|---|---|---|
| 390x844, list 500 | 20 | 97.7 / 119.0 / 129.8 ms | 44.9 / 55.0 / 99.4 ms | 2.2x | 1,517 / 1,485 ms |
| 1440x900, list 500 | 8 | 68.0 / 87.1 / 87.1 ms | 40.2 / 52.2 / 52.2 ms | 1.7x | 1,734 / 1,643 ms |
| 390x844, list 50 | 8 | 89.4 / 118.4 / 118.4 ms | 42.9 / 53.4 / 53.4 ms | 2.1x | 1,512 / 1,446 ms |

- Denominator: one click of Show on field, ending at its postcondition. Wall time on SwiftShader is dominated by CPU rendering, so it says nothing about real devices; real-device frame and wall times are OPEN.
- Not 100x: a profile of the candidate's remaining 45 ms shows it spread over React rendering of the sheet and pins and per-frame scene work, with no single hotspot left that a smaller change could remove. The brief asked for 100x where earned; at the visitor level it was not earned, and this card says so rather than quoting the helper number.
- The two secondary runs have n = 8, below the n >= 20 the protocol asks for; they are supporting evidence only.
- Deviation: the brief's postcondition asks for `info().calls === 1`; this flow draws 3 calls on both SHAs (the guestbook adds draw calls; T-GB allows up to 12), so the check is `calls >= 1` and calls is recorded per sample.
- Reproduce: `node qa/perf/b5.mjs <previewUrl> <label> <n> [WxH] [listSize]`.

## C3. Build turnaround: not changed in round 1 (see C5 for round 2)

`tsc --noEmit` is 64 percent of the 28 s build, almost all in library declaration checks. Turning on `skipLibCheck` would cut it to about 1.8 s but narrows the type gate, which the brief forbids without Justin's decision. Logged as a candidate for him, not done.

## C4. Deletions

| what | category | evidence it is dead | blast radius checked |
|---|---|---|---|
| `troika-three-text` dependency (package.json, lock, vite manualChunks, S00 row) | unused dependency | its last import went away with the server words (d59c8db); `grep -r troika src tests tools api` empty; dist on f202102 carried 0 bytes of it | build, tsc, cold clean-clone `npm ci && npm run build`; lint was red at 6d4820e for an unrelated reason (a banned word in a new comment, judge F1), fixed in 0a41592 |
| `tools` block in public/brand/manifest.json and the code that wrote it | dead output | nothing reads `manifest.tools` (`grep -rn "\.tools" src tools tests api`); every build rewrote a tracked public file with machine-specific paths, dirtying the tree | build twice, tree stays clean |

Spec edits that ride with this PR, all four marked proposed, needs Justin: DESIGN.md 1.11.1 (6.14 rate limits: the cap is best effort, c + k under overlap, stated with its created versus updated assumption; section 4 in-scene text line), S00 1.0.6 (troika row removed), S02 1.0.2 (troika removed from the compile and dispose lists) and UNKNOWNS 1.1.1 (U-S02-2 moot).

Scope note (QA 4A): the troika and manifest deletions and the section 4, S00, S02 and UNKNOWNS edits are outside the guestbook release's H6 scope (pins, nodes, auto-publish, spam). They are here because this pass's brief asks for earned deletions; Justin decides whether they ride with this PR or split into their own.

Shipped bytes: the deletions remove 0 shipped bytes (troika was already tree-shaken out; the manifest block is not served to visitors' JS). The tip index adds code: dist JS 1,216,163 to 1,218,245 bytes (+2,082), gzip -9 per file 355,857 to 356,743 (+886), f202102 against a cold clean clone of the final SHA 95a4493 (QA 4A measured the same +2,082; the first figure, +2,019, predated the slack fix). The deletion claim is about maintained code and build hygiene, not download size.

## C5 (round 2). Build turnaround: warm build 27 s to 12 s (2.3x), type check 17 s to 2 s (8x); cold build unchanged

- Scope: `npm run build` in the cloud container, the same tree, run three times in a row: cold (no build info), then warm twice.
- Observable contract: the type check passes exactly when `tsc --noEmit` passes, and when it fails it prints what `tsc --noEmit` prints (I-TSC-1); the rest of the build is unchanged.
- Change: `tsc --noEmit` became `node tools/typecheck.mjs`: a warm `tsc --noEmit --incremental` run with its build info in `node_modules/.cache/tsc`; if that warm run fails, the build info is removed and the check runs again from nothing, and only that run decides. The build info lives under node_modules, so a clean install (`npm ci`) starts cold and pays the old cost; nothing is skipped. `skipLibCheck` (C3) was not used: it narrows the gate, this does not.
- Why the fallback: the independent judge found that a raw warm run is not exact. Delete a global `.d.ts` that conflicted with lib.dom and the warm run keeps the error (exit 2, then exit 1 on every rerun) while a cold run passes; and a rerun on an unchanged erroring tree exits 1 where the cold run exits 2. Both are false failures, never a false pass, but the first one kept the build red until someone deleted the build info. With the fallback a warm failure costs one cold run; a warm pass is trusted (no case in 15 sequential edits, nor in the judge's 15 more, passed warm and failed cold; that is tested, not proved).
- Hard links: a copy made with `cp -al node_modules` shares the build info file with the original, and a build in the copy can rewrite it in place. Remove `node_modules/.cache/tsc` in such a copy before building (the differential check does).
- Measurement: build 27.0 s cold, 12.0 s and 11.6 s warm; type check alone 17.0 s cold, 1.9 to 2.1 s warm, 2.6 s after a one-file edit (one run each, shared CPU).
- Differential oracle: `node qa/optimization/tsc-incremental-check.mjs <scratch> <out.json>`, 15 sequential edit cases including the judge's counterexample: the build's check matches the cold run on 15 of 15; the raw warm run differs on 5 (the rerun with an error, and the four steps after the global `.d.ts` is deleted) (`results/tsc-incremental.json`, measured on the PR head).
- Not 100x: the remaining warm time is the brand assets (2.5 s), the theme build (2.3 s), vite (4.9 s plus 1.1 s SSR) and prerender (0.7 s).

## C6 (round 2). Deletions

| what | category | evidence it is dead | blast radius checked |
|---|---|---|---|
| `public/fonts/commit-mono-latin-400-normal.woff` (57,580 bytes, served) and its copy step | unused asset | troika needed it and left in round 1; `src/styles/fonts.css` names only the three `.woff2`, `index.html` preloads the 400 `.woff2`, nothing else names it (`grep -rn` over src, tests, tools, api, index.html, specs) | build, gen, lint; DESIGN 1.11.2 and S00 1.0.7 (proposed) |
| `pixelInRect` (brandGates.ts), `entropyEnabled` (entropy.ts), `lerpPose` (camera.ts), an unused `LeaflinkEdgeData` import | dead code | no reference anywhere in src, tests, tools, api, qa, specs or the harness HTML; `tsc --noUnusedLocals --noUnusedParameters` is clean after the removal | tsc, lint, full gates |

## Round 2 visitor profile (no change made)

FIXTURE, SwiftShader. First load of `/` at 390x844: ready at 776 ms, 317 ms of script, the largest item shader compile (56 ms, GPU-bound). At rest: about 1.0 ms of script per frame on `/` and `/leaflink` (`qa/perf/idle.mjs`). Show on field: the 45 ms that remain (C2) are spread over React and per-frame work, no item above 6 ms. Bundles: three 517 KB and react-dom 211 KB minified are library code that does not tree-shake further; Astryx 223 KB is used components. No visitor-side change in round 2 earned its place; real-device numbers stay OPEN.
