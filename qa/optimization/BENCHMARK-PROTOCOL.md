# Benchmark protocol (optimization pass)

Machine: the Claude Code cloud container (Linux 6.18, shared CPU, no GPU). Browser: Chromium build 1243 at /opt/pw-browsers/chromium-1243 (the repo pins Playwright 1.64.1, which wants 1248; not installed here), flags `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`. SwiftShader renders on the CPU, so wall-clock times that include frames are correctness-grade only (AGENTS.md section 7; S11 section 2). Real-device frame times were not measured: OPEN.

Both SHAs run on the same machine, back to back or interleaved, with the same scripts (copied untracked into the baseline worktree), same seeds, same fixtures, same viewport, fresh browser context per sample (cold HTTP cache, empty storage except the stated ledger).

## H1 helper: pinSpots (the pin re-pick)

- Page: `qa/perf/bench.html` served by `vite` (dev) from each SHA's checkout. Field created with `seed: T.world.seed`, reduced motion (no travel, so weights stay one-hot), `initial` = scene.
- Workload: 10 seeds `imul(i + 1, 2654435761) >>> 0` (5 own + 5 shared pins, the full ledger), accept always true, blocked empty.
- Sample: `reps` calls of `pinSpots` timed together and divided (timer resolution is 0.1 ms without cross-origin isolation). 20 samples, 10 reps, after one warm call.
- Output: median, p90, max per scene; placement hash (FNV-1a over lane, point and links of every spot) must be equal on both SHAs.
- Command: `node qa/perf/bench.mjs <port> <label> "pins=10&runs=20&reps=10&scene=<scene>"`.

## B5 visitor: Show on field with a full ledger

- Script: `qa/perf/b5.mjs <previewUrl> <label> <n> [WxH] [listSize]` against `vite preview` of each SHA's `npm run build` output.
- Workload: published list of 500 marks (listMax) including the requested #17 (oldest) and a same-seed, same-name twin #99, served by a Playwright route; 5 own marks with numbers in localStorage (ledgerMax); `/leaflink?mark=17#guestbook`; 390x844 phone (touch, DPR 2) or 1440x900; one dimension changed: list of 50.
- Sample: wait for FOUND and the replay lock (signSeed === 0x2a2a2a2a), then 4 s; click Show on field; stop at the postcondition: `[data-pin-key="mark:17"][data-placed="true"]` with focus on its `.jp-pin-hit`. A sample counts only if the field drew (`__lanefield.info().calls >= 1`), mark:17 is the first shared pin and the only open line.
- Deviation from brief v2: it asks for `info().calls === 1`. On this flow the guestbook adds draw calls (3 observed on LeafLink on both SHAs; T-GB allows up to 12), so `calls >= 1` is the WebGL proof and calls is recorded per sample.
- Per sample: wall ms (SwiftShader, rendering-bound), main-thread `ScriptDuration`, `LayoutDuration`, `RecalcStyleDuration` deltas from CDP `Performance.getMetrics`, re-picks and reason from `__pins`, and a hash of the placed pins (seed, lane, links). The app-level placement hash varies between samples on the same SHA (the accept test reads live screen boxes while pins settle), so it is recorded, not compared; placement equality is established by the helper hash and the oracles.

## Build turnaround

`npm run build` steps timed one by one on f202102: brand 2.1 s, gen 0.2 s, pull 0.04 s, theme 1.4 s, `tsc --noEmit` 17.9 s, vite build 5.2 s, SSR build 1.0 s, prerender 1.1 s, check:hud 0.15 s (total about 28 s). `tsc` is 64 percent of it, almost all in checking library declaration files (`--extendedDiagnostics`: check 14.8 s; with `--skipLibCheck` 1.8 s). Not changed: skipping library checks narrows what the type gate checks, which the brief forbids without a decision. Full gates took 34.9 min on f202102 here; the build is under 2 percent of that.
