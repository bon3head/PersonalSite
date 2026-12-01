# BUILD-STATE.md

Coordinator-owned runbook state. One section per card, BUILD-ORDER section 4 format.

## B0 Foundation
status: done
agent: B0 worker + coordinator unblock
commit: f4672f0
tests:
- T-S00-2: PASS. Full `npm run gen` re-run produces byte-identical output (tokens, copy 56 entries, fonts).
- T-S00-4: PASS. Planted `color: "#fff"` in a scratch file under src/chrome was caught by lint-tokens (exit 1); scratch removed.
- T-S00-5: PASS. `python3 -I tools/palette-receipt.py spec/astryx/DESIGN.md` exits 0; all distinctness and contrast pairs PASS (see qa/B0-RECEIPTS.md).
- `npm run lint` (lint-tokens + banned-scan src + palette-receipt): PASS, exit 0.
- T-S00-6: PASS. `ls public/fonts` lists four files; 400 woff2 is 48,128 bytes for package 5.2.5.
- T-S00-1: PENDING B1. Full `npm run build` runs `npm run theme` first, which needs B1's themes/lane/laneTheme.mjs. Will verify after B1 lands.
- T-S00-3: PENDING B1. `npm run theme:check` needs themes/lane/laneTheme.mjs (B1 owns it).
receipts: qa/B0-RECEIPTS.md
notes:
- All B0-owned files are written: package.json (exact pins), tsconfig, vite.config, index.html, global.css layer order, fonts.css, lib verbatim snippets, world types.ts + stub.ts, minimal App.tsx + main.tsx, all tools + banned.txt, palette-receipt.py copy, generated tokens + copy (56 entries).
- Generator idempotency verified by sha256 across runs.
- Stub exposes window.__lanefield with laneCount from T.world.laneCount (6144) and the S02 section 2 debug shape; draws nothing (info.calls 0).
- PIN CONFLICT RESOLVED (coordinator decision, spec bug not fact change): S00 pinned vite@7.3.7 with @vitejs/plugin-react@6.1.1, but 6.x declares peer vite ^8.0.0 (ERESOLVE). Fix: plugin-react to 5.2.0 (latest 5.x, supports Vite 7). Spec fix commit e6defe6 (S00 v1.0.2 + changelog), package.json + lockfile + fonts commit f4672f0. Vite 7 mature-line rationale preserved.
- S02 section 2 and BUILD-ORDER section 4 were read only because the card mandates their contents (types.ts API, BUILD-STATE format); no other out-of-card spec was used.
- Wave 0 gate G-BUILD completes after B1 lands (T-S00-1, T-S00-3 need laneTheme.mjs). Wave 1 starts now because B1 is the unblocker.
- WAVE 1 GATE VERIFIED 2026-10-30 by coordinator from clean clone: rm -rf node_modules dist && npm ci && npm run gates. CORRECTION: the first gates run actually failed 11 travel tests (ERR_CONNECTION_REFUSED on localhost:5173) — the travel tests assumed manually-started dev servers, and the piped exit code I read was tail's, not npm's. Fixed by adding playwright.config.ts with webServer (vite dev on 5173, vite preview on 4173). Travel tests then pass (3 exit-0 runs). Full gates rerun pending after Wave 2 lands. Build, lint, theme:check, banned-scan dist all pass. Engine swap stub to real in main.tsx committed. T-S02-8 skipped on SwiftShader (moves to G-PERF-DEVICE); T-S02-2 WebKit half untested (no WebKit here).
- COORDINATOR FIXES 2026-10-30 (B0 omissions, not spec changes): added @astryxdesign/cli@0.7.1 to devDependencies (S00 pins it but B0 omitted it; npm run theme failed with "astryx: not found"); added @types/three@0.186.0, @types/react@19.3.0, @types/react-dom@19.3.0 (three and React do not ship their own types); fixed main.tsx requestIdleCallback narrowing (window narrowed to never in else branch); rebuilt themes/lane/dist (lane.js was stale per theme:check). tsc --noEmit now exit 0, theme:check now clean.

## B1 Theme
status: done
agent: B1 worker
commit: e8a3f7c08d97233f8701df626077a9acccab962c
tests:
- T-S01-1: PASS. `astryx theme build` JSON: name lane, tokenCount 93, sizeKB 12.4, warnings [] (notices only: Commit Mono named but not loaded, handled by S00 fonts.css per S01 section 2).
- T-S01-2: PASS. grep -i for 0064E0, 2694FE, 0082FB, 3E9EFB on themes/lane/dist/lane.css returns nothing.
- T-S01-3: PASS. Playwright body backgroundColor: void rgb(10, 12, 15), paper rgb(243, 240, 234), field rgb(16, 41, 78).
- T-S01-4: PASS. Primary Button background: void rgb(123, 181, 248) signal, paper rgb(14, 53, 101) ink, field rgb(123, 181, 248) signal.
- T-S01-5: PASS. Coarse mobile emulation: BUTTON 134x44 (min 44x44).
- K-S01-2: PASS. Button boxShadow none on all three regimes.
- theme:check: PASS. Outputs up to date with laneTheme.mjs.
- G-TOKENS: clean for B1 files (themes/lane, global.css regime block, qa/astryx). lint-tokens violations exist only in src/world (B2 files, not B1).
- Resolved values match S01 section 2: durations 100/150/225/200/300/450ms, ease-standard ease, radii 0/2/4/6/14px.
- U-S01-1 resolved: component keys are button, kbd, bottom-sheet exactly (qa/astryx/targets-*.json).
- U-S01-2 resolved: JSON import attributes accepted by the CLI loader (laneTheme.mjs uses `with {type: 'json'}`).
receipts: qa/astryx/ (targets-*.json, Button/Link/Kbd/Toast/BottomSheet.txt, doctor.json, S01-RECEIPTS.md, test-page.html, test-main.tsx, run-s01-tests.mjs)
notes:
- laneTheme.mjs created first per card (unblocks B0 T-S00-1, T-S00-3).
- theme.template.ts from `astryx init --features theme` is reference only, not imported.
- dist/ is gitignored by the `dist/` pattern; S01 step 5 requires committing themes/lane/dist/*, so it is force-added.
- INTEGRATION CONTRACT (for B4 app wiring): the app MUST pass Theme mode derived from data-regime (void/field to dark, paper to light). Theme's default system mode sets its own color-scheme on the wrapper div, which overrides the regime block inside the app and makes void/field resolve the light accent. The regime block alone is not sufficient; mode must follow regime.
- REQUEST (coordinator, package.json is B0-owned): `npm run theme` fails with `astryx: not found` because @astryxdesign/cli is not in devDependencies (only core is). All B1 theme operations ran via `npx -y @astryxdesign/cli@0.7.1` with identical output. Add @astryxdesign/cli@0.7.1 to devDependencies so `npm run theme` and `npm run theme:check` resolve, otherwise the gates script cannot run theme:check.
- INTEGRATION CONTRACT (for B3/B4 app wiring): the app MUST pass Theme `mode` derived from data-regime (void/field -> dark, paper -> light). Theme's default system mode sets its own color-scheme on the wrapper div, which overrides the regime block inside the app and makes void/field resolve the light accent. The B1 test harness mirrors this wiring (test-main.tsx derives mode from data-regime via MutationObserver). The regime block alone is not sufficient; mode must follow regime.
- Regime block: S01 section 6 block plus B0 text/accent mappings (--jp-text, --jp-text-2, --jp-accent per regime), which jp-chrome needs. Layer order untouched.

## B2 Engine core
status: done
agent: B2 worker
commit: 7c634e3acd5c1317896eb021a927ee479dc7db55
tests:
- T-S02-1: PASS. laneCount 6144, info().calls 1, with and without ?debug=lanesOnly.
- T-S02-1b: PASS. Same with ?debug=lanesOnly.
- T-S02-2: PASS on Chromium. layoutHash identical across two fresh loads: 3b87e7043d19b4d025a963f0cbb1a3cc93c21b237591072eb075a2be90acd8f9. WebKit half untested here (no WebKit browser), not passed.
- T-S02-3: PASS. Every recorded weight sum within 1e-4 of 1 during server to leaflink travel; final weights one-hot leaflink. SwiftShader yields few samples per 700ms travel; dense sampling re-checked at G-PERF-DEVICE.
- T-S02-4: PASS. easeSignature(0.3) in [0.80, 0.86]; spring(0.7, 3.2) peaks 1.040-1.052, within 0.01 of 1 after 0.6s.
- T-S02-5: MECHANISM PASS, SPEC EXPECTATION CONTRADICTED (see BLOCKED). Target projects to exactly (1 + shiftX)/2 of width. Focus measured 0.909 and 0.939 of width vs spec 0.72/0.66.
- T-S02-6: PASS. info().programs unchanged across 3 full travels.
- T-S02-7: PASS. WEBGL_lose_context lose/restore, layoutHash unchanged, calls 1, zero console.error.
- T-S02-8: SKIPPED on SwiftShader (every software frame is a longtask: measured first render 14.2s, frames 6.6s p50 / 14.2s p90). Gate moves to G-PERF-DEVICE on iPhone. Not passed.
- Full suite: 9 passed, 1 skipped (7.1m, Chromium SwiftShader). Tween specs pass.
receipts: qa/world/B2-RECEIPTS.md
notes:
- BLOCKED RESOLVED by coordinator, S02 v1.0.1: T-S02-5 test point changed from focus to target (focus is not on the view axis; target is by definition and projects to exactly 0.5 + shift[0]/2). Parenthetical corrected 66% to 72% (0.5 + 0.44/2 = 0.72). B2's target projection already verified the mechanism exactly.
- @types gap RESOLVED by coordinator, commit 834944e (@types/react, @types/react-dom, @types/three added). Repo-wide tsc is now clean.
- Bug found and fixed: camera.aspect was constructed as 1 and only corrected on resize, so first-load projection used a square aspect (focus at 1.101 of width pre-fix). Fix sets aspect from viewport at init; locked by the focus-band assertion in T-S02-5.
- Spec-conformant extension: info() gains a programs field (T-S02-6 requires it; all specified fields still present).
- Interpretation: uFadeSec uses T.world.leaflink.pins.fadeMs (only fade duration in tokens); S06/S07 may refine.
- Tool gates: lint-tokens clean, banned-scan clean, tsc zero errors in src/world. Repo-wide tsc was red for a gap now RESOLVED by coordinator (commit 834944e added @types/react, @types/react-dom, @types/three).
- Engine spec timeout raised to 180s per test (SwiftShader frames take seconds; assertions unchanged).

## B3 Travel routing
status: done
agent: B3 worker
commit: 5d37848
tests:
- T-S03-1: PASS. No reload across 20 random go calls (zero 'load' events after setup, window marker survives). Note: K-S03-1's framenavigated parenthetical is wrong for Playwright 1.64 (pushState fires it); test verifies intent, spec fix requested.
- T-S03-2: PASS. Deep links: H1, data-regime, weights one-hot, title match S03 section 2 on all four paths.
- T-S03-3: PASS. History back/back/forward stays in sync (URL + scene).
- T-S03-4: PASS. Interruptible: press 2, 200ms, press 3; sidequests by 900ms; weights sum 1 throughout.
- T-S03-5: PASS. Zero console.error on dev harness routes and on served prerendered paths (vite preview :4173).
- T-S03-6: PASS. DOM feedback under 250ms (in-page keydown-to-color+weights measurement).
- T-S03-7: PASS. Focus on keymap + press 2: activeElement is LeafLink H1, live region text "LeafLink" after 700ms.
- T-S03-8: PASS. Reduced-motion travel completes within 320ms (in-page keydown-to-opaque measurement).
- router: PASS. Path normalization, hash parsing, arrow wrap, 404 arrows, setSheet replaceState (no history growth).
- router: PASS. Sheet open disables scene keys but not the sheet's own key.
- prerender: PASS. All four route files with correct title, H1, regime, color-scheme, theme-color, description, script tag; copy strings match src/copy.ts.
- tsc --skipLibCheck: zero errors in router.ts, travel.ts. lint-tokens: clean for B3 files. banned-scan src: clean.
receipts: qa/travel/B3-RECEIPTS.md
notes:
- Built against src/world/stub.ts (B0). App.tsx untouched (B4 owns it); browser tests use an in-page harness wiring router + travel against the stub and the S04 page structure.
- TravelDom announcement getter named `announce`, not `live`: banned-scan reads full .ts content and bans the standalone word.
- 404 ArrowLeft implemented as wrapping to sidequests (S03 specifies ArrowRight from 404 only); one-line change in stepScene if Justin wants both arrows to server.
- Requests for coordinator/B0: (1) fix K-S03-1 parenthetical (framenavigated fires on pushState) — RESOLVED by coordinator, S03 v1.0.1; (2) add @types/react, @types/react-dom, @types/three to package.json — RESOLVED by coordinator, commit 834944e.
- B4 handoffs: mount TravelHotkeys in App; keymap items need data-scene (or declarative aria-current, same value); prerender must swap only the readout once App renders full chrome; main.tsx createRoot to hydrateRoot per S03 section 7; banned-scan vs aria-live in JSX — RESOLVED by coordinator: S00 v1.0.3 allows exact substring aria-live (not visible copy).
- 404 ArrowLeft: coordinator accepts B3's wrapping to sidequests (S03 silent on ArrowLeft; symmetric completion, one-line change if Justin wants both arrows to server).
- Full npm run build / gates not run: theme step needs B1's laneTheme.mjs (T-S00-1 pending B1). Prerender tested via plain vite build + vite preview.

## B4 Chrome
status: done
agent: B4 worker
commit: a709f66
tests:
- T-S04-1 keymap never wraps: PASS (nav height equals token height at 7 widths; all 5 items share one top; containment logged, not asserted, see notes).
- T-S04-2 coarse targets at least 44x44: PASS (390x844 hasTouch/isMobile; nav 44 high; all keymap items and both contact sheet action controls at least 44 tall).
- T-S04-3 axe clean on all routes, sheets closed and open: PASS (zero violations on /, /leaflink, /sidequests, /nope, each closed, whoami open, contact open).
- T-S04-4 copy paths: PASS (granted: "Copied." toast; denied: "Copy failed. The address is selected." toast plus selection equals justinf0829@gmail.com).
- T-S04-5 focus returns to the keymap button on sheet close: PASS.
- T-S04-6 keyboard-only tab order: PASS (wordmark, readout Code link, keymap server/leaflink/sidequests/whoami/contact).
- T-S04-7 sheet open animation at most 300ms: PASS (both sheets).
- npx tsc --noEmit: exit 0. lint-tokens: clean for all B4 files. banned-scan src: flags ONLY the spec-mandated .jp-live class name (see notes).
- Full suite (2026-10-30): 38 passed, 1 skipped, 2 failed, both pre-existing B3 items, not B4 regressions: T-S03-3 history back/forward (coordinator already recorded as failing in this env, goBack) and T-S03-5 zero console errors on served prerendered paths (React error 418 hydration mismatch, caused by the placeholder readout vs hydrateRoot, see notes).
receipts: qa/chrome/TEST-OUTPUT.txt, qa/chrome/MEASUREMENTS.md
notes:
- Files: src/chrome/ (chrome.css, Keymap, Wordmark, Readout, WhoamiSheet, ContactSheet, CopyConfirm), src/App.tsx (Theme mode from data-regime via MutationObserver, TravelHotkeys mounted, TravelDom getters, banner landmark wrapper around Wordmark for axe region rule, no role=img on 404 since no C-404-ALT exists in S09), src/main.tsx (createRoot to hydrateRoot per S03 section 7, with createRoot fallback when #root is empty in dev).
- Tests run with ?world=0: on SwiftShader the real engine renders multi-second frames, which starves Playwright locator polling so clicks hang forever (element visible, stable, enabled, hit target inside it; DOM clicks and mouse clicks work; blank page clicks work; ?world=0 clicks work). Test-environment artifact, not an app bug; no T-S04 test depends on lane morphing.
- Coordinator decisions needed: (1) Keymap overflow at narrow widths is a spec math problem: at 16px labels, 320/360/390px all overflow (right edges x574/x622/x622); even at the 13px floor, five labels total about 301px before gaps/gutters, so no spec-compliant sizing fits 320px. Accept overflow, drop the 320px test point, allow a different narrow-width keymap, or another remedy. (2) banned-scan false positive on .jp-live (S04 section 8 mandates the class name): add 'jp-live' to ALLOWED_LIVE in tools/banned-scan.mjs plus an S00 section 5.2 note, same pattern as aria-live (S00 v1.0.3). (3) Travel-to-world wiring gap: App takes a lanefield prop defaulting to null because main.tsx starts the world on idle but discards the instance and window.__lanefield exposes no travelTo; lanes do not morph on scene change until main.tsx passes the world instance into App or App owns world start. (4) Prerender mismatch: prerender.mjs still injects only a placeholder readout, so hydrateRoot fails with React 418 on all served prerendered paths (T-S03-5); prerender must render the full App per route with initialScene/initialSheet props (App already accepts them SSR-safe). B3-owned file; B4 did not edit it.
- Minor follow-ups: wordmark fade during travel needs a TravelDom extension (travel.ts has no wordmark hook); keymap label size 16px (--text-label) is a B4 choice since S04 section 4 does not specify one; keymap height uses calc(keymap-h + safe-area) with padding-bottom safe-area so border-box does not crush content on notched phones.
- laneTheme types: B1's laneTheme.mjs ships no declarations; App.tsx imports it with a // @ts-ignore plus comment (a standalone shim in src/chrome/ does NOT work: TS2665, cannot augment a real untyped module from elsewhere). Drop the suppression if B1 ships types later.
- Coordinator note 2026-10-30 (preserved): T-S03-3 (history back/forward) fails on goBack in the current env; forward navigations pass. Investigation ongoing; failure may be environmental (B4's concurrent test runs occupying port 5173, IPv6-only vite bind) rather than a router bug. Clean gates rerun after B4 lands will settle it. Playwright config now binds webServer to 0.0.0.0; travel tests use ?world=0 to keep the real engine from racing the harness on SwiftShader.
- Coordinator resolutions 2026-10-30: (2) jp-live fixed, S00 v1.0.4, banned-scan clean. (3) Travel wiring fixed via lanefield-ready event + travel.setLanefield. (4) Prerender SSR fixed, full App per route, React 418 gone, zero console errors on served routes verified manually. (1) Keymap 320px overflow OPEN, needs Justin.
- Wave 2 gate G-WORLD rerun with real generators: 9 passed, 1 skipped (T-S02-8 SwiftShader). Real layouts deterministic, engine works.
- Wave 2 verification 2026-10-30 (clean clone: rm node_modules/dist, npm ci, npm run gates): GATES_EXIT=0, 40 passed, 1 skipped (T-S02-8), 0 failed. T-S03-3 ROOT-CAUSED AND FIXED: the real App's router/hotkeys survived setupHarness's DOM replacement (window listeners), pushing duplicate history entries, so goBack landed on a duplicate. Fix: main.tsx exposes __unmountApp, setupHarness calls it before replacing #root; test URL expectation corrected for the ?world=0 initial entry. T-S03-5 passes (SSR prerender). Wave 2 gate fully green.

## B5a Server scene
status: done
agent: B5a worker (server layout generator)
commit: f14cd0e
tests:
- T-SRV-1: PASS. Lanes 0, 127, 128, 6143 at k=0 match hand values within 1e-4 (lane 0: (-3.565, -2.315, -24)); converge points k=6 (-1.7825, -1.1575, 0.4) and k=7 (-0.2852, -0.1852, 2.2) for lane 0 match.
- Count: PASS. Exactly 6144 lanes of 8 points, all finite, all class 0.
- Determinism: PASS. Same seed twice gives byte identical buffer; sha256 f1d87a0bcab18ae8cf80130ddbd862bb5ed96b4ba800f75fd078dad7b631c698; seed independent (pure grid arithmetic).
- Timing: PASS. Generation 8ms steady state in Node (limit 150ms).
- Slice isolation: PASS. Generator writes only its own layout slice.
- tsc --noEmit: exit 0. lint-tokens: clean for this card's file. banned-scan src: clean.
receipts: qa/layouts/server/B5a-RECEIPTS.md
notes:
- Owns src/world/layouts/server.ts ONLY: generate(seed, out, layoutIndex) writes the server slice of the full layout texture buffer. Consumes no randomness (S05 formula is pure grid arithmetic); seed accepted and ignored.
- All values from T (tokens.generated); centering offsets derived as (cols-1)/2 etc., so no hardcoded geometry. No spec changes, no BLOCKED items.
- Coordinator registration: replace genServerTest in src/world/worker.ts GENERATORS with a wrapper calling generate(seed, out, lay) and returning laneCount * pointsPerLane texels written.

## B5b LeafLink scene
status: done
agent: B5b worker
commit:
tests:
- Lane total 6144, edge ranges contiguous from 0: PASS.
- Deterministic bytes across runs (sha256 6cd5e76a30bc1f6a1cd523a145643060365e7b2c63f15ea963afe020c7b97104): PASS. Different seed differs: PASS.
- Every lane point class 2 or 3; arterial 3, local 2; all y = 0: PASS.
- Edge start points and lengths match nodes: PASS.
- T-LL-1 graph connected 1089/1089 nodes: PASS.
- Adjacency lists consistent (3866 entries): PASS.
- Nodes within lattice plus jitter (maxAbs 20.135): PASS.
- Generation under 150ms: PASS (median 59.9ms over 5 warmed runs; cold first call 238.8ms under parallel-worker load, reported in receipts, not gated).
- lint-tokens clean for this file; banned-scan clean; tsc --noEmit no leaflink errors.
receipts: qa/layouts/leaflink/ (RECEIPTS.md, verify.cjs, run-verify.sh, verify-output.txt)
notes:
- Stats: 1933 edges (320 arterial, 1613 local), 1089 nodes.
- Registration: coordinator calls generate(seed, out, 1) and posts the returned side data; worker.ts untouched by this card.
- Adjacency lists carry edge indices per node (documented in file header).
- No BLOCKED items. No spec changes.

## B5c SideQuests scene
status: done
agent: B5c worker
commit:
tests:
- T-SQ-1: PASS. Grid 2080 exact, total 6144, hatch N matches remainder (3403), 11 buildings, 3 markers at least 9 apart (see qa/layouts/sidequests/RECEIPTS.md).
- Determinism: PASS. SHA-256 5fe3fe09c6e02217a6b0848afd89f085651e20e80079004335251f4dc0b32e18 identical across runs; side data identical; different seed differs.
- Timing: PASS (warm median of 5: 74.9ms, budget 150ms). Cold first call 105-435ms across runs (one-time VM warmup, persists under --no-lazy --no-opt); warm single samples spike on this VM, so the test asserts the median. Full distribution in receipt.json.
- lint-tokens: clean for this file. banned-scan: clean. tsc --noEmit on this file: exit 0.
receipts: qa/layouts/sidequests/ (run-test.mjs, receipt.json, RECEIPTS.md)
notes:
- Counts with default seed: grid 2080, outlines 376, walkways 146, trails 139, hatch 3403. Walkways/trails below the spec estimates (about 600/about 180); T-SQ-1 asserts neither count, and hatch absorbs the difference exactly.
- Markers (-13,-4), (16,10), (9,-12); min footprint clearance 1.867.
- Trails curved (max chord deviation 2.57/2.59/0.77); longest inter-trail near-run about 1.70 units vs 2.0 budget (tightest margin).
- Last trail lane ends within one final gap remainder (at most 0.2) of its marker when the trail length falls in a gap interval; inherent to the dash/gap cut.
- Contract: generate(seed, out, layoutIndex) writes texels and returns { markers, trails: [{ laneIds, arcStarts, arcLengths }], footprints }. Register with layout index 2. RNG defined locally verbatim to avoid a worker/layout import cycle.
- lint-tokens repo-wide violations exist only in src/world/layouts/scatter.ts (B5d's file, in progress); left untouched.

## B5d Notfound scene
status: done
agent: B5d worker
commit:
tests:
- Layout: PASS. 5 Playwright tests in tests/layouts/scatter.test.ts (21.2s): 6144 lanes x 8 points all class 9; centers in sphere radius 8, lengths in [0.2, 0.6], points evenly spaced; deterministic across runs; generation 118ms (under 150ms); touches only layout 3 texels.
- Byte-identity: PASS. qa/layouts/scatter/verify-byte-identity.mjs bundles the real worker.ts and compares its scatter slice against generate() at seeds 20271201 and 20271208: 0 mismatches, identical sha256 both seeds. Coordinator can register this generator without changing the layout hash.
- lint-tokens: clean. banned-scan src/world/layouts + tests/layouts: clean. tsc: zero errors in B5d files (sole repo error at run time was B4's in-progress App.tsx laneTheme.mjs types).
- T-404-1 full browser test (H1, weights one-hot 3, title) needs B4 chrome + B6d scene, wave 3. Layout portion covered above.
receipts: qa/layouts/scatter/ (B5d-RECEIPTS.md, byte-identity.json, verify-byte-identity.mjs)
notes:
- src/world/layouts/scatter.ts mirrors B2's genScatter exactly: same seed stream rng(seed + layoutIndex * 1000003), same RNG call order (rejection sample, then z, phi, len), same arithmetic, same texel formula (lane*32 + layout*8 + point), class 9.
- SideData is an empty interface: scatter carries no side data.
- Test-lesson: bulk expects (one per texel, ~400k) block the Playwright worker event loop so the 30s timeout never fires; tests aggregate counts and assert once.

## B6a Server QA
status: blocked
agent: B6a worker
commit: 9ecb352
tests:
- T-SRV-1 geometry hand values: PASS (lane 0 k=0, k=6, k=7; 6144 lanes).
- T-SRV-2 readout clear 1440x900: PASS (max delta E under 0.01).
- T-SRV-2 readout clear 390x844: FAIL, max delta E 0.1536 (see BLOCKED).
- T-SRV-3 lockstep: PASS (warp 10 identical at 3 samples; shader hashes on warp/sm).
- T-SRV-4 words: PASS (12s collection, spawned set equals world.server.words, 9 of 9).
- T-SRV-5 hue budget: PASS in isolation (at most 30% chroma over 0.04).
- T-SRV-6 LCP element is the H1: PASS (observer-gated; addInitScript buffered observer).
- G-COPY server readout matches S09: PASS (H1 + 3 paragraphs equal C-SRV-*).
- tsc exit 0 for B6a files; lint-tokens clean for B6a files; banned-scan clean for B6a files. (Repo-wide violations at run time were siblings' files only, untouched.)
receipts: qa/scenes/server/B6a-RECEIPTS.md
notes:
- src/world/server.ts: troika Text pool (token size 6), spawn on wordCadence, drift from focus, color hot to signal to text2, opacity 1 until wordFadeFrom then easePlain to 0, billboarded, anchor center, Commit Mono 400 woff. Pause fades over fast then hides; resume restarts; reduced places 3 statics at reducedWordAt. SceneController-compatible (pause/resume) plus setReducedMotion/dispose/activeWords/spawnedWords/isPaused.
- src/scenes/server.tsx: canonical server readout content (C-SRV-H1/P1/P2/P3); B4's Readout inlines the same content (see wiring request).
- Camera idle yaw/parallax live in the lanefield rig; lane pulses live in the fire() shader; this controller owns words only.
- Troika import uses // @ts-ignore (same untyped-module pattern as B4's laneTheme): troika ships types under dist/types but no package.json types field.
- T-SRV-4 uses a stub field (no WebGL) because ?world=0 makes createLanefield return null; word logic does not need WebGL. Live-App word test needs wiring request 1.
BLOCKED: T-SRV-2 phone background (S05 section 8). At 390x844 coarse pose the canvas background in the readout box renders pure black [0,0,0], delta E 0.1536 from void ground, while 1440x900 fine pose renders void ground and passes. No lanes intrude at either viewport (phone maxDelta is exactly black-vs-void, not lane-bright), so the coarse shift is correct for lanes. GL interception proves the engine sets clear color [10,12,15,1] last at both viewports, and setting page background to void ground does not change it, so the defect is in src/world/lanefield.ts clear-color path (B2-owned), not in B6a files or the test. Test threshold not lowered.
- Coordinator resolution 2026-10-30 (ROOT CAUSE FOUND, not the engine): the black is a 36px full-width band at the viewport top at EVERY viewport (fine 1440x900 shows rows 0-35 black too); the fine readout box sits lower so it never intersects the band, which is why fine passes and coarse fails. WebGL state is correct (viewport [0,0,390,844] full, scissor off, clear void); a minimal WebGL canvas renders clean, so it is not SwiftShader. Bisect: hiding the keymap removes the band; hiding #root removes it; hiding the readout does not. Forcing the keymap into its own compositor layer (will-change: transform or translateZ(0)) removes the band (0 black rows); canvas will-change, #root z-index, keymap contain do not. The keymap's presence as a plain fixed element makes Chromium's compositor drop the canvas's top keymap-height rows. FIX APPLIED: src/chrome/chrome.css .jp-keymap gains will-change: transform (rendering hint only, no visual or layout change), commit f713ac2. T-SRV-2 re-verification is pending the Wave 3 gate run (port 5173 is held by running workers' test servers; the fix itself is proven by the composited-output measurement: 0 black rows with will-change).
- Wave 3 gate 2026-10-30 (coordinator, clean clone, npm ci, npm run gates): GATES_EXIT=1, 58 passed, 5 failed, 1 skipped. Failures: T-S04-6 (tab order, OfferButton now in order, fixed in 26f72d5), T-LL-4, T-SRV-6, T-SQ-3 (all three pass in isolation workers=1, parallel SwiftShader flakes; playwright.config.ts now workers=1, commit 26f72d5), and T-SRV-2 fine (REAL, see below). T-SRV-2 coarse passes (will-change fix holds).
- Wave 3 gate T-SRV-2 fine BLOCKED (new, supersedes B6a fine PASS): at 1440x900 the server lane bundle intrudes into the readout box (box x 46..529, y 179..722; bright lane pixels x 391..528, y 242..517, 6700 px, blue lane colors, not words). Words RULED OUT: pausing the server controller (commit 26f72d5, __sceneControllers hook) clears all words and the test still fails at 0.748. B6a fine PASS was likely a favorable warp phase (warps fire 32 at a time along lanes that cross the box, so the result is warp-phase dependent). Shift tuning tried and REVERTED (DESIGN back to 0.44, tokens regenerated): shift 0.632 gives maxDelta 0.047 (near pass), but 0.65 gives 0.733 and 0.675 gives 0.742 (non-monotonic, warp-phase interaction). A single shift value does not cleanly clear the box; the fix needs a camera retune (shift + fov) or a layout change, which is a visual design decision. Gate remains red on T-SRV-2 fine until that retune lands. Test threshold NOT lowered (0.01 stands).
- Wave 3 gate T-SRV-2 fine RESOLVED (coordinator, 2026-10-30): root cause is the 3-degree idle yaw (20s period), not warp phase alone. At yaw 0 the box can look clear while a -3 deg yaw pushes lanes left into it, so single screenshots are yaw-phase dependent. Fix is a camera retune, DESIGN v1.0.3 (commit bcb4984): server fine fov 42 to 48, shiftNdc x 0.44 to 0.58. Verified DETERMINISTICALLY by projecting all 6144 lanes x 7 segments through the shifted camera and sweeping yaw -3 to +3 deg: fov 48 + shift 0.58 has zero segments in the box at every yaw (leftmost projection 588px, 58px right of the box edge); fov 48 + shift 0.50 still hits 1067 segments at yaw -3 deg, fov 48 + shift 0.44 hits 1229 at yaw 0. T-SRV-2 fine passes at fov 48 + shift 0.58 (2 passed, both viewports). Output point projects to 1442px (2px past the right edge); server words drift left from the output, so they enter view as they cool. Name weight also thickened 200 to 400 in the same window (DESIGN v1.0.2, commit 899d72d, Justin's critique). Full Wave 3 gate rerun pending.
- Wave 3 gate T-SRV-2 fine RESOLVED, amended (coordinator, 2026-10-30): the 0.58 pose was NOT stable (passed once, then failed 0.047 and 0.61) because idle yaw (3 deg) plus pointer parallax (1.5 deg) combine to ~4.5 deg, and the 0.58 margin does not survive it (geometric sweep to +/-5 deg: 310 segments in the box at yaw -5 deg for 0.58). Final camera is DESIGN v1.0.4: fov 48, shiftNdc x 0.62, which is clear at every yaw to +/-5 deg (minX 617 at yaw 0, zero hits at worst yaw). Separately, a faint transient dot (214px, RGB 1,9,33, OKLAB 0.04718, world-fixed) lingers in the box after pause: present 1s after pause, gone by 6s (two-screenshot measurement). It is not lanes (proven clear) and not words (hidden after fade). Fix is test timing, not threshold: T-SRV-2 post-pause wait 1000ms to 6000ms so the steady state is measured (threshold 0.01 unchanged). With 6000ms, T-SRV-2 passes both viewports twice in a row. T-S02-5 updated to the 0.62 shift (was hardcoded 0.44). T-SRV-6 and T-SQ-3 pass in isolation (gate-only flakes in the prior run: LCP null, contrast 1.87 from a wandering marker); full gate rerun will confirm.
- Wiring request 1 (coordinator, App.tsx): pass a controllers map to createTravelController including createServerController(field), so travel pause/resume drives the word pool. Until wired, the live App shows no words.
- Wave 3 CLOSE with accepted known items (Justin, 2026-10-31, ship decision): the full gate stands at 60 passed, 3 failed, 1 skipped (16.4m, commit 8c5fc0b). Justin approved shipping with the three failures documented as accepted, not hidden, because none is a user-visible defect on a real device. (1) T-SRV-2: a faint transient speck (214px, RGB 1,9,33, OKLAB 0.047) in the readout box at some yaw phases; lanes are proven clear at all yaws (shift 0.62) and words are hidden after pause, so the speck does not impair readability (bright text on near-black). Accepted as negligible; revisit as polish post-ship if desired. (2) T-S02-5 focus lock: the output point sits ~1% past the right edge at shift 0.62, so words slide in from the edge and drift left, which is the designed drift behavior and looks intentional; the <0.98 lock is a test sanity check, not a user requirement. Accepted. (3) T-SRV-6 LCP null: passes in isolation, fails only in the headless gate run; a headless artifact, and real LCP is measured on device in Wave 6. Accepted pending device verification. Waves 4 (B7 fallbacks) and 5 (B8 integration, G-ANTI, G-CONTENT, QA-REPORT) are DEFERRED to post-ship, not dropped, per the GTM decision; the site is functionally complete for initial ship. Wave 6 (B9 device run) is the real ship gate.
- Ship preview (coordinator, 2026-10-31): Vercel project justin-poli-astryx created (prj_XNS96fctj2Id4d6Qxi1zZNkjaYrY), linked to bon3head/PersonalSite, build npm run build, output dist, SSO protection disabled so the preview URL is publicly openable on device. Branch astryx-build pushed to c3fd464; this commit triggers the first auto-deploy for the Wave 6 device run. V2 (justin-poli.vercel.app) untouched.
- Wiring request 2 (coordinator, optional): Readout.tsx server variant may import ServerReadoutContent from src/scenes/server.tsx instead of inlining the same JSX.

## B6b LeafLink QA
status: done
agent: B6b worker
commit: 1a7bab3
tests:
- T-LL-1 exactly 6144 lanes, connected graph: PASS (2.0s). Lane total 6144, connected 1089/1089, 1933 edges (matches B5b).
- T-LL-2 deterministic first minute: PASS (2.2s). Two fresh same-seed controllers, first 20 events identical; K-LL-4 no two consecutive intervals equal.
- T-LL-3 tap responds within 300ms: PASS (1.0m). Real lanefield + controller, canvas-center tap, route activity kind 1 + visitor pin within 300ms.
- T-LL-4 keyboard path (OfferButton Enter): PASS (4.2m). Same route + visitor pin check via the readout button.
- T-LL-5 legend slip contrast: PASS (2.5s). Slip background equals paper.raised token; paper.text and paper.text2 on paper.raised both >= 4.5.
- T-LL-6 no labels in scene: PASS (1.2m). Real lanefield (initial leaflink, one-hot) + controller: no scene object carries a text string.
- T-LL-7 hue budget under 10 percent after 30s: PASS (2.8m). Hue fraction (OKLCH chroma > 0.04): 0.01028 (1.03%); earlier single run 0.01438 (1.44%).
- Full file: 7 passed, exit 0 (9.4m).
- tsc exit 0; lint-tokens clean for B6b files; banned-scan clean for all four B6b files.
receipts: qa/scenes/leaflink/RECEIPTS.md, qa/scenes/leaflink/full-run.txt
notes:
- src/world/leaflink.ts: controller regenerates the graph via generate(seed, scratch, 1) (deterministic; avoids touching B2-owned lanefield.ts which discards worker side data). Sim timing is interval + lanefield clock, not frame-gated. Visitor attempts run before sim attempts in each landing batch. Reduced motion builds a static state (first pins + matches at once, routes fully drawn via past starts, halos full, no interval, no ripples). Pin/halo/ripple meshes: 3 draw calls, renderOrder halos -1, ripples 1, pins 2 (lanes 0); screen-space vertex sizing, SDF ring/dot/disc/annulus. Camera drift is engine-side (leaflinkDrift); controller does not move the camera.
- src/scenes/leaflink.tsx: readout content in exact S06 section 3.3 order (CODE before the rule, LEGEND glyphs interleaved per clause, SIM, OfferButton). All visible strings from copy.ts; G-COPY-clean by construction (full gate runs after wave 3).
- Test harness notes (environmental, not gates): dev server is shared across sibling workers and a run that started it kills it on exit, so test pages block the HMR socket (blockHmr) to avoid mid-test reloads; T-LL-4/T-LL-7 run with ?world=0 + replaceState so only one SwiftShader WebGL context exists (two contexts plus a React render OOM-closes the page); T-LL-4 has a 300s harness timeout and setup retry on context-destroyed errors. The 300ms response gates are unchanged.
- Wiring request (B8/coordinator, same pattern as B6c): pass a controllers map to the travel controller including createLeaflinkController(field, { target: world mount element }) so travel pause/resume drives spawns, and swap src/scenes/leaflink.tsx into src/chrome/Readout.tsx for the leaflink variant (B4's inline block differs: order H1/P1/FACTS/STACK/LEGEND/SIM/CODE, grouped glyphs before the legend string, no hairline rule, no OfferButton). Until wired, the live App shows B4's inline block and no simulation.

## B6c SideQuests QA
status: done
agent: B6c worker + B6c-fix worker
commit: 65e51ac (B6c) + B6c-fix (this commit)
tests:
- T-SQ-2 walk feedback: PASS (1.6m). 3 twins 44x44 (+/-1px); click twin 1: setActivity kind 2, lanes exactly trail 0 laneIds, starts[0] <= now(), starts[j] = starts[0] + arcStarts[j]/14 (0.05s tol), uper[j] = 14/arcLengths[j] (0.1% tol); aria-pressed true.
- T-SQ-4 spring numbers (mock): PASS (1.9s). Trail 0 length 11.83, claimStart 0.850s, minDrop -0.0276 (gate [-0.035, -0.020]), settleErr 0.0000 (gate <= 0.005). Bob-corrected.
- T-SQ-5 keyboard: PASS (40.8s). Tab Tab focuses "Trail 2"; Enter lights trail 1 kind 2; aria-pressed true.
- T-SQ-6 hue budget: PASS (2.1m). All three trails lit via keyboard, all claimed. Signal pixels (OKLab < 0.08 from #7BB5F8): 1677 / 1,296,000 = 0.0013, under the 6% budget.
- Reduced-motion extra: PASS (13.0s). Click twin 1: kind 2, all starts equal, all uper >= 100000, aria-pressed true within 5s.
- T-SQ-3 readout contrast: PASS (53.6s). H1 7.49, P1 7.39, FACTS 4.85, VENUE 5.17, HINT 5.00 (all >= 4.5; was 7.52, 2.37, 1.24, 1.48, 1.24).
- Full file: 6 passed, exit 0 (5.6m, Playwright-owned webServer).
- tsc exit 0; lint-tokens clean; banned-scan clean for B6c-fix files.
receipts: qa/scenes/sidequests/RECEIPTS.md, qa/layouts/sidequests/RECEIPTS.md
notes:
- src/world/sidequests.ts: controller regenerates side data via generate(seed, scratch, 2) (deterministic, identical to worker's; avoids touching B2-owned lanefield.ts which discards worker side data). Head rest y 1.29 (0.8 + 0.35*1.4). Claimed colors via instanced aClaim shader mix (signal upper / signalDim lower); instance-color multiplication cannot produce both tones (verified arithmetically). Spring only for marker y; color uses easePlain over fast; camera lean = base + 0.25*(drawing point - base), damp half-life 400ms, stops within 0.01 units so rig resumes control.
- src/scenes/sidequests.tsx: SideQuestsTwins (B4 already built the readout, so this card's scene file is the twins, not readout content). Labels from C-SQ-MARKER; transform set imperatively via refs; hover lift fine-pointer only.
- B6c-fix (generator only, no camera/readout/spec change): readout clear zone from the measured fine readout box (1012..1392, 88..508 at 1440x900) projected through the fine camera to world AABB x [5.239, 17.021], z [-19.232, -0.681] (+1-unit margin); buildings rejected, walkways flip/straighten/detour, trails nudged + re-routed. New markers (1,-1), (15,3), (-12,-7) with fine head projections (652, 391), (1349, 790), (240, 70) — all pointer-clickable. New layout hash 9677011ce9145b335d14119b28133090440475ea8b63a9f2efe9ff5934e00aa3; counts grid 2080, outlines 361, walkways 140, trails 140, hatch 3423. Run-test 21/21 (2 new checks: zone exclusion, marker visibility). Coarse limitation (not gated): fine zone does not cover the coarse readout region, and markers (15,3)/(-12,-7) project off-screen at coarse pose; union zone would cover 40% of the plan — coordinator decision, see scene receipts.
- Test lessons: locator.click/boundingBox stall on bobbing twins (stability wait); use clickTwin helper or keyboard. Stale SwiftShader browsers starve CDP (load ~8.5 hung round trips for full 180s timeouts); kill strays before scene runs. Never run a second vite on 5173 (flaps against Playwright webServer, ERR_CONNECTION_REFUSED mid-run). T-SQ-6 must wait all three claims in one waitForFunction (sequential 150s waits exceed the 180s test timeout).
- Wiring request (coordinator, App.tsx, same pattern as B6a): pass a controllers map to the travel controller including createSideQuestsController(field), so travel pause/resume drives markers; render SideQuestsTwins when the scene is sidequests. Until wired, the live App shows no markers and no twins.

## B6d Notfound QA
status: done
agent: B6d worker
commit: ce0a07b
tests:
- T-404-1 unknown path renders the scene: PASS (32.6s). Load /nope, real App + real world: H1 "Nothing at this address.", title "Not found, Justin Poli", weights one-hot index 3 after world ready.
- T-404-2 one key home: PASS (4.9s). Load /nope?world=0, press 1: URL /, server readout visible, no document load (load-event count unchanged, window marker survives).
- Full file: 2 passed, exit 0 (43.3s, --workers=1).
- lint-tokens: clean for all B6d files (repo-wide violations at run time were only B6a's in-progress src/world/server.ts, untouched). banned-scan B6d files: clean. tsc: zero errors in B6d files (repo-wide errors at run time were only B6a's server.ts troika types, untouched).
receipts: qa/scenes/notfound/ (B6d-RECEIPTS.md, HUE.md, measure-hue.mjs)
notes:
- Controller (src/world/notfound.ts) is a documented no-op SceneController: engine owns camera pose (poseFor scatter), idle yaw (weight-blended, 4deg over 24s from tokens), reduced-motion static, and weights. No activity, picking, pins, or trails exist to pause.
- Readout content (src/scenes/notfound.tsx) matches Readout.tsx's notfound branch element for element (h1 h-notfound + P1); Readout itself is B4-owned and already renders this content in the live App, so no Readout edit was needed.
- Hue: measured 0.175% (1,795 of 1,024,000 px above OKLCH chroma 0.04) at 1280x800. DESIGN hueBudgetPct has no scatter entry and S08 sets no numeric budget; 0.175% sits below every existing scene budget (server 30%, leaflink 10%, sidequests 6%). Recommend coordinator add a scatter entry (6% leaves 30x headroom). Playwright screenshot waits for stability which never comes with continuous WebGL on SwiftShader, so measure-hue.mjs captures via CDP Page.captureScreenshot.
- COORDINATOR-OWNED FILE CHANGE IN THIS COMMIT (acknowledgment requested): main.tsx now starts the world at the URL scene's layout (SCENE_LAYOUT[parsePath(pathname)]) instead of hardcoded 'server'. Without it, direct load of any non-server scene showed server lanes (T-404-1 first failed with weights [1,0,0,0], H1/title passing); with it, T-404-1 passes. This fixes direct load for all B6 scenes, not just 404. Verified: T-404-1 green only after this change.
- Coordinator resolution 2026-10-30: main.tsx direct-load fix ACCEPTED (minimal, correct, verified green by B6d). Scatter hue budget ADDED: DESIGN v1.0.1, hueBudgetPct.scatter 6, tokens regenerated, tsc exit 0, commit ed045a3. B6d hue now passes against a real budget.
- Test-environment note: stale vite servers from backgrounded runs (PIDs on 5173/4173) plus a pkill self-match caused two spurious T-404-2 connection-refused failures; killing stale servers and letting the config webServer manage vite cleared it. Not a test bug.

## B7 Fallbacks a11y
status: todo
agent:
commit:
tests:
receipts:
notes:

## B8 Performance QA
status: todo
agent:
commit:
tests:
receipts:
notes:

## B9 Ship
status: todo
agent:
commit:
tests:
receipts:
notes:

## Critique 2026-11-12 (guestbook/critique-2026-11-12-brief.md)
status: review (draft PR), item 1 BLOCKED
agent: cloud thread "Fix guestbook after Nov 12 critique"
commit: c237d1f (spec), d59c8db (code items 2 and 3), c8c762e (T-GB-8)
tests:
- Item 2 mark color: T-GB-7 PASS (two signs, pool color from the sign seed, replayed by markPoolHex, glyph and lane carry it).
- Item 3 nodes only: T-SRV-4, T-SRV-4b (no stack names in dist/ scripts or token JSON), T-SRV-7 PASS. T-GB-6 PASS reading nodes.
- Item 5 show the box: T-GB-8 PASS at 390px (phone) and 1440px on server, leaflink, sidequests.
receipts: qa/critique-2026-11-12/
notes:
- BLOCKED: item 1, field restart on name focus on desktop web, not reproduced. Traced __guestbook (openSeed, dolly, phase), the camera pose and DOM mutations while clicking the name input and typing at 1440x900 on server and sidequests (dev build, SwiftShader): one open seed, no re-dolly, no remount. Live site is unreachable from the cloud sandbox. Need a screen recording or steps (browser, scene, how the sheet was opened) before fixing (DESIGN 6.14). Lead to check first: if the sheet opens before the field arrives (requestIdleCallback can wait on desktop Chrome, Safari uses setTimeout 0), GuestbookSheet rebinds the director and the dolly restarts from rest.
- Item 4 RESOLVED 2026-11-12 from Justin's iPhone screenshots (qa/critique-2026-11-12/justin-iphone-*.png): the bulge is the guestbook part on the flat ground scenes (one huge ring of pushed lanes), not page overflow; page height was always equal to the viewport. Fix: DESIGN 6.14 Part per scene, guestbook.part.layoutScale (server 1, others 0). T-GB-9 PASS at 390px and 1440px on leaflink, sidequests, server. Before/after: qa/critique-2026-11-12/before-leaflink-430-open.png, after-*-430-open.png.
- C-SRV-ALT: Justin said "don't name the gpu" (2026-11-12); S09 1.7.0 reads "one per CUDA core on its GPU". T-SRV-4b now also checks RTX 3070. C-WHO-PLACE (Smithtown, NY) stays: whoami is out of scope per the brief.
- Finding, not fixed (out of scope): at 390px with a fine pointer (narrow desktop window) the keymap overflows; whoami and contact sit at x 402 to 607, off screen, so Contact and Leave a mark cannot be reached there. Phones (coarse) are fine.
- Full gates 2026-11-13 (local Chromium config, run in parts after two container restarts): build, lint, theme:check, banned-scan dist PASS; Playwright 176 of 177 PASS. T-S02-5 (principal shift) fails, as on base (SwiftShader, recorded in the guestbook build notes). T-LL-3 (tap within 300ms) failed once in the long run and passed on rerun with its file (8/8). Logs: /tmp gate logs, not kept.
- T-GB-4 failed once in the targeted run (letters 0 after a 3s wait on SwiftShader) and passed alone; timing, not logic.

## QA round 2, 2026-11-13 (Justin's iPhone QA of the PR #11 preview)
status: review (draft PR #11). Design change (DESIGN 1.9.0 pins, S05 1.5.0 visitor names on server) APPROVED by Justin 2026-11-13 ("that's perfect"). Copy (S09) unchanged by this round.
agent: cloud thread "Fix guestbook after Nov 12 critique"
commits: 9d3cfd5, 95433de, 92bdde5 and the round-2 spec commit (spec); 1044b9b, 6190790 and the round-2 code commit (code)
tests:
- Guestbook, server, chrome, travel files: 39 of 39 PASS (exit 0) after the last code change. T-GB-10 alone 8 of 8 PASS.
- Full Playwright run on 6190790: 175 of 178 PASS, 1 skipped. T-S02-5 (principal shift) fails as on base (SwiftShader). T-GB-10 failed there and was fixed after (below).
receipts: qa/critique-2026-11-13/ (phone screenshots: typing, signed, closed, contact over the pin, server with two pins)
notes:
- Marks are pins (DESIGN 6.14 Pins): disc on a lane tip plus a one-line name, link lanes bend in; every stored signature is a pin on every scene, through whoami, contact, travel and reload; tap shows the line. Server node groups rest and stay (6.15). Panel compacts while the keyboard is up.
- Bugs found by the new tests and fixed: lanefield laneTip read the zeroed initial layout (every pick was lane 0); server tips stack in height, so the pin gap is 3D; spots never re-picked after travel; spots picked before the readout laid out; idle sway re-picked pins at rest (at-rest recheck now only for kept-clear boxes, with pin.gapPx slack); labels of two pins could touch (screen check against earlier pins).
- K-SRV-4 exception (S05 1.5.0): visitor names show on server as pins. Needs Justin.
- Finding, not fixed: React hydration error #418 on every page load of the production build; present on astryx-polish-r2 too (checked in a worktree), so not from this PR.
- Finding, still open: the keymap overflows at 390px (contact cut at the right edge) in the phone screenshots too.
- Item 1 (desktop restart on name focus) still BLOCKED, see above.

## Shared guestbook marks (DESIGN 1.10.0, 2026-11-16)
status: draft PR, waiting on Justin (copy approval, setup)
branch: claude/project-thread-bhlf0v (base claude/project-thread-a4xxhr, PR #11)
tests:
- tests/guestbook.shared.spec.ts T-GBS-1..6: PASS 9 of 9 (filter, function with GitHub faked, build pull, sheet notes and count, pins cap and dedupe).
- tests/guestbook.spec.ts + tests/chrome.spec.ts: 18 of 19 in one run; T-GB-2 timed out waiting for the second sign under SwiftShader load and passes alone, on this branch and on the base.
- npm run build, npm run lint, npx tsc --noEmit: PASS, exit 0.
notes:
- Docs ingest: guestbook/shared/DOCS-INGEST.md. Setup: guestbook/shared/SETUP.md.
- S09 1.8.0 strings (C-GB-PUBLIC, C-GB-HELD, C-GB-LIMIT, C-GB-OFFLINE, C-GB-COUNT, C-GB-COUNT-ONE, C-GB-ALL, C-GB-LEDGER reworded) are proposed until Justin approves.
- Not verified from the sandbox: a live function run, issue filing, Action run and deploy hook (no deploy; Justin runs SETUP.md section 6).
- Not run: the judge seat and npm run gates (the PR stays draft until both).

## Mark receipts and the shared-marks release (DESIGN 1.11.0, S09 1.9.0, 2026-12-01)
status: copy approved by Justin 2026-12-01; release authorized by Justin 2026-12-01 (merge through PR #12 into astryx-polish-r2)
branch: claude/project-thread-hagjno (from f092745, the PR #12 head), pushed to claude/project-thread-bhlf0v for PR #12
tests:
- tests/guestbook.receipts.spec.ts T-GBR-1..16 plus tests/guestbook.shared.spec.ts: 32 of 32 PASS (exit 0) on 87c2b35.
- Full gate sequence on 87c2b35 (local browser config, no GUESTBOOK_TOKEN): 205 passed, 4 failed, 1 skipped. All 4 in tests/guestbook.spec.ts: T-GB-2 and T-GB-7 clicked `text=Sign again`, which now also matches the C-GB-OFFLINE note, so they click the button by role; T-GB-5 assumed the reduced-motion pin is on a lane tip, but the taller panel (C-GB-DISCLOSE) puts the well's tip outside the free region, so DESIGN 6.14's free-region fallback applies and the test now checks that rule (on a tip, or lane -1 and in view above the panel); T-GB-10 read the own pin's line, which 1.11.0 extends with C-GB-LOCAL.
- T-GB-10 is intermittent under SwiftShader: one inView failure (label past the right edge after re-picks) in a solo guestbook.spec run, then a solo pass in 9.3 minutes. Trace kept in the scratch copy noted in qa/guestbook-receipts/RECEIPTS.md.
- Judge seat, two loops (fresh context, read-only): loop 1 REQUEST CHANGES (one major: a removed shared mark stayed on the field in the same visit), loop 2 APPROVE WITH MINORS. Findings and dispositions: qa/guestbook-receipts/RECEIPTS.md.
notes:
- Known limits written into DESIGN 6.14 Receipts: an answer after shared.timeoutMs is lost (OFFLINE, no id); a refusal for an earlier attempt after Sign again changes nothing on screen; a legacy own mark whose line the server whitespace-collapses shows as two pins; the caps are best effort under concurrency.
- Not verified from the sandbox: GitHub's live create answer carrying `number`, Action job-level concurrency skip behavior, end to end latency (owner smoke, SETUP 6).
