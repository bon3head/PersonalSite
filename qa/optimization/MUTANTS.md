# Mutant red/green runs (optimization pass)

Each row applies one narrow source change in a throwaway copy of the tree (`qa/optimization/mutate.py <sha> <outdir> [ids]`), runs only the named check, and records its exit code from a file. RED means the check fails on the mutant, which is what it must do. Six mutants restore a defect that was really shipped and fixed (red on the fix's parent behavior): M6 (1044b9b), M11 and M17 (45b7706), M12 (76f6bb5), M13 (6190790), M14 (pre-1.11.0 identity by seed). The others break a rule the new code relies on.

M1 to M13 ran on 9184e3d; M16 and M17 on ae363b8 (the commit that added P-SIGN-1); M14, M15, M18 and M19 on 0a41592, after the judge's round (P-PIN-2 now draws openAt and focusKey independently and checks identity from the spec text; the ring stop slack changed). The checks for M1 to M13 did not change after 9184e3d except T-OPT-1b, which is new. Raw results: `results/mutants.json`.

History worth keeping: M18 restores the first ring stop slack (scaled by the grid only). The independent judge found 6,667 tie mismatches in 8,000,000 adversarial queries against it, all exact ties with the query far outside the grid; T-OPT-1b replays the minimized case and is RED on M18.  M2 first stayed GREEN against T-OPT-3 in the browser, because that test set weights on the copy `__lanefield.weights()` returns, so it never blended anything (a vacuous test). The snapshot rule moved into the pure `cachedTipIndex` and T-OPT-3 became a unit property over 200 seeded sequences; M2 is RED against it. M2 and M6 had also passed once because a vite left on port 5224 by an earlier run served unmutated code; the oracle spec now refuses a busy port and kills vite's whole process group.

| id | what the mutant does | check | exit | result | first failure |
|---|---|---|---|---|---|
| M1-tie | tip index drops the lowest-index tie rule | `-c mut.config.ts tests/tip-index.test.ts` | 1 | RED | Error: lattice n=2 seed=1 q=(-3.5,-3) exclude#0: want 0 got 1 |
| M2-stale | tip snapshot ignores the layout weights (stale after travel) | `-c mut.config.ts tests/tip-index.test.ts -g T-OPT-3` | 1 | RED | Error: seq 0 step 1: key 1/0,0,0.75,0.25 prev 1/0.2,0.3,0.4,0.1 rebuilt false |
| M3-bound | ring search stops one ring early (bound not conservative) | `-c mut.config.ts tests/tip-index.test.ts` | 1 | RED | Error: uniform n=2 seed=2654435769 q=(2.568446506164917,2.0637081790491427) exclude#0: want 0 got 1 |
| M4-outside | bound ignores the query lying outside the grid box | `-c mut.config.ts tests/tip-index.test.ts` | 1 | RED | Error: uniform n=3 seed=1 q=(5.293699764571317,-1.3821755875535255) exclude#0: want 1 got 2 |
| M5-nan | NaN tip miscounted into the grid (first T-OPT-1 failure, fixed in development) | `-c mut.config.ts tests/tip-index.test.ts` | 1 | RED | Error: nan n=2 seed=1 q=(1.7034049099311233,2.918378947302699) exclude#0: want 1 got -1 |
| M6-zeroed | laneTip reads the zeroed initial layout array (defect fixed in 1044b9b, 2026-11-13) | `-c mut.config.ts tests/tip-index.oracle.spec.ts -g server at rest` | 1 | RED | Error: expect(received).toBe(expected) // Object.is equality |
| M7-created | admission counts every listed issue, not only those created today | `-c mut.config.ts tests/invariants.test.ts -g I-ADMIT-2` | 1 | RED | Error: mark 1 |
| M8-dedupe | pull keeps a repeated issue number | `-c mut.config.ts tests/invariants.test.ts -g I-PULL-1` | 1 | RED | Error: seed=2440370610 n=40: duplicate id |
| M9-order | pull breaks equal-time ties by ascending number | `-c mut.config.ts tests/invariants.test.ts -g I-PULL-1` | 1 | RED | Error: seed=2440370610 n=40: ids differ: want 25,6,8,28,22,1 got 25,6,8,28,22,1 |
| M10-cap | pull lists one past listMax | `-c mut.config.ts tests/invariants.test.ts -g I-PULL-1` | 1 | RED | Error: seed=2440370610 n=1500: over listMax |
| M11-seedmerge | pull dedupes by seed instead of issue number (defect fixed in 45b7706, 1.11.0) | `-c mut.config.ts tests/invariants.test.ts -g I-PULL-1` | 1 | RED | Error: seed=2440370610 n=40: ids differ: want 25,6,8,28,22,1 got 6,8,22,21,32 |
| M12-gap2d | pin gap measured on the ground only (defect fixed in 76f6bb5) | `-c mut.config.ts tests/pins.property.test.ts` | 1 | RED | Error: case 20 seed=2775459268 lanes=300 accept=1: pin 3: lane 80, rule says 106 |
| M13-nodelanes | pins may take lanes the server nodes hold (defect fixed in 6190790) | `-c mut.config.ts tests/pins.property.test.ts` | 1 | RED | Error: case 1 seed=3365303305 lanes=40 accept=0.5: blocked lane 23 taken |
| M14-legacyid | own/published identity ignores the issue number (pre-1.11.0 seed identity, fixed in 45b7706) | `-c mut.config.ts tests/pins.property.test.ts -g P-PIN-2` | 1 | RED | Error: case 0 (seed 516098467): own #17 hid twin #104 / own [{"id":17,"name":"Ada","line":"","seed":2,"at":"20 |
| M15-featseed | the revealed mark is found by seed, so a same-seed twin can take its slot | `-c mut.config.ts tests/pins.property.test.ts -g P-PIN-2` | 1 | RED | Error: case 11 (seed 18498021): revealed #102 not first shared (got mark:17) / own [{"name":"Ada","line":"x"," |
| M16-anyid | the 201 copies whatever number GitHub sent | `-c mut.config.ts tests/invariants.test.ts -g P-SIGN-1` | 1 | RED | Error: max safe + 1: 201 {"ok":true,"where":"shared","id":9007199254740992} |
| M17-noid | the 201 never carries the issue number (parent of 45b7706) | `-c mut.config.ts tests/invariants.test.ts -g P-SIGN-1` | 1 | RED | Error: 1: 201 {"ok":true,"where":"shared"} |
| M18-slack | ring stop slack scaled by the grid only (first version; judge F2) | `-c mut.config.ts tests/tip-index.test.ts -g T-OPT-1b` | 1 | RED | Error: judge F2 q=(-7806.3464087832235,1003.8688314291088) want 8 got 20 |
| M19-passthru | any open pin is redirected to the own copy of the revealed mark | `-c mut.config.ts tests/pins.property.test.ts -g P-PIN-2` | 1 | RED | Error: case 35 (seed 204489126): openAt null became own:2026-11-20T00:00:00.001Z:2 / own [{"id":102,"name":"Ad |

19 of 19 RED.
