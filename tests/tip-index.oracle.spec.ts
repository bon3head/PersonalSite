// Differential oracle on the real field (optimization pass, T-OPT-2/3).
// nearestLane now searches a tip index (src/world/tipIndex.ts). The
// reference here is the f202102 nearestLane loop, verbatim, over the
// field's own laneTip. Both run on the real layout arrays of every
// layout at rest, over an
// exhaustive grid of ground points plus every lane tip, with exclude
// sets taken from real pin placements (pinSpots' lanes and links) and
// from the server node lanes. Any lane that differs fails the test.
// Runs against vite dev on its own port, like tests/world.engine.spec.ts.
import { test, expect, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'child_process';

test.setTimeout(600000);

const PORT = 5224;
const BASE = `http://localhost:${PORT}`;
let vite: ChildProcess | null = null;

test.beforeAll(async () => {
  // A server already on the port would be some other checkout's code: the
  // oracle would test the wrong build and pass (it did, once, in the
  // mutation runs). Refuse to start instead.
  const busy = await fetch(`${BASE}/`).then(() => true, () => false);
  if (busy) throw new Error(`port ${PORT} is already serving; stop that server first`);
  // Own process group, so afterAll stops vite itself, not only npx.
  vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: process.cwd(), stdio: 'pipe', detached: true });
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${BASE}/tests/world-harness.html`)).ok) return;
    } catch {
      // Not up yet.
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`vite dev did not come up on port ${PORT}`);
});

test.afterAll(async () => {
  if (vite?.pid) process.kill(-vite.pid, 'SIGTERM');
});

interface OracleResult {
  weights: number[];
  queries: number;
  mismatches: string[];
  distinct: number;
  selfMiss: number;
}

// Runs in the page: the oracle over the current weights.
async function oracle(page: Page, grid: number): Promise<OracleResult> {
  return page.evaluate(async (grid) => {
    const { pinSpots } = await import('/src/motion/pins.ts');
    const field = (window as any).__test.field;
    const gb = field.guestbook;
    const n = (window as any).__test.T.world.laneCount;
    const tip: [number, number, number] = [0, 0, 0];
    // f202102 nearestLane, verbatim.
    const reference = (x: number, z: number, exclude: ReadonlySet<number>): number => {
      let best = -1;
      let bestD = Infinity;
      for (let lane = 0; lane < n; lane++) {
        if (exclude.has(lane)) continue;
        gb.laneTip(lane, tip);
        const d = (tip[0] - x) * (tip[0] - x) + (tip[2] - z) * (tip[2] - z);
        if (d < bestD) {
          bestD = d;
          best = lane;
        }
      }
      return best;
    };
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    const tips: [number, number][] = [];
    for (let l = 0; l < n; l++) {
      gb.laneTip(l, tip);
      tips.push([tip[0], tip[2]]);
      x0 = Math.min(x0, tip[0]); x1 = Math.max(x1, tip[0]);
      z0 = Math.min(z0, tip[2]); z1 = Math.max(z1, tip[2]);
    }
    const px = (x1 - x0) * 0.25 || 1;
    const pz = (z1 - z0) * 0.25 || 1;
    const qs: [number, number][] = [];
    for (let i = 0; i <= grid; i++) for (let j = 0; j <= grid; j++) {
      qs.push([x0 - px + ((x1 - x0 + 2 * px) * i) / grid, z0 - pz + ((z1 - z0 + 2 * pz) * j) / grid]);
    }
    for (let l = 0; l < n; l += 3) qs.push(tips[l]);
    // Exclude sets from real runs: what pinSpots took for ten seeds, and
    // the lanes the server nodes hold.
    const seeds = Array.from({ length: 10 }, (_, i) => Math.imul(i + 1, 2654435761) >>> 0);
    const taken = new Set<number>();
    for (const s of pinSpots(gb, seeds, () => true, new Set())) for (const l of s.links) taken.add(l);
    const held = new Set<number>();
    for (let l = 0; l < n; l++) if (field.words?.nodeHeld(l)) held.add(l);
    const sets = [new Set<number>(), taken, held];
    const mismatches: string[] = [];
    let count = 0;
    for (const [x, z] of qs) for (let e = 0; e < sets.length; e++) {
      const want = reference(x, z, sets[e]);
      const got = gb.nearestLane(x, z, sets[e]);
      count++;
      if (want !== got && mismatches.length < 5) mismatches.push(`q=(${x},${z}) set#${e}: want ${want} got ${got}`);
    }
    // Independent of laneTip's own correctness: every layout's 6,144
    // tips are distinct points (checked here), so a query at lane l's tip
    // must answer l. A laneTip that read the zeroed initial layout array
    // (fixed 2026-11-13: every pick was lane 0) fails this, not the oracle.
    const distinct = new Set(tips.map((t) => `${t[0]},${t[1]}`)).size;
    let selfMiss = 0;
    for (let l = 0; l < n; l += 3) if (gb.nearestLane(tips[l][0], tips[l][1], new Set()) !== l) selfMiss++;
    return { weights: [...(window as any).__lanefield.weights()], queries: count, mismatches, distinct, selfMiss };
  }, grid);
}

async function load(page: Page, initial: string): Promise<void> {
  await page.goto(`${BASE}/tests/world-harness.html?initial=${initial}`);
  expect(await page.evaluate(() => (window as any).__testReady)).toBe(true);
}

for (const layout of ['server', 'leaflink', 'sidequests', 'scatter']) {
  test(`T-OPT-2: nearestLane equals the f202102 scan on ${layout} at rest`, async ({ page }) => {
    await load(page, layout);
    const r = await oracle(page, 40);
    console.log(`T-OPT-2 ${layout}: ${r.queries} queries, weights ${r.weights.join(',')}`);
    expect(r.weights.filter((w) => w === 1).length).toBe(1);
    expect(r.mismatches, r.mismatches.join('\n')).toEqual([]);
    expect(r.distinct).toBe(6144);
    expect(r.selfMiss).toBe(0);
  });
}

// T-OPT-3 (blended weights) moved to tests/tip-index.test.ts as a unit
// check of cachedTipIndex: the browser version set weights on a copy
// (__lanefield.weights() returns a copy), so it never blended anything.
