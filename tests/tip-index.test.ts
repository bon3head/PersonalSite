// Differential oracle for the lane tip index (src/world/tipIndex.ts,
// optimization pass). The reference is the nearestLane loop that shipped
// in f202102 (lanefield.ts), kept here verbatim over a tips array. The
// index must return the same lane for every query: same lowest index on
// ties, same -1 when everything is excluded, NaN tips never win.
// Seeds come from hash32 (src/motion/entropy.ts), so a failure prints a
// replayable (case, seed, query) and the smallest failing tip count.
import { test, expect } from '@playwright/test';
import { buildTipIndex, cachedTipIndex, nearestInIndex, type TipCache } from '../src/world/tipIndex';
import { hash32 } from '../src/motion/entropy';

function reference(tips: Float64Array, count: number, x: number, z: number, exclude: ReadonlySet<number>): number {
  let best = -1;
  let bestD = Infinity;
  for (let lane = 0; lane < count; lane++) {
    if (exclude.has(lane)) continue;
    const t0 = tips[lane * 3];
    const t2 = tips[lane * 3 + 2];
    const d = (t0 - x) * (t0 - x) + (t2 - z) * (t2 - z);
    if (d < bestD) {
      bestD = d;
      best = lane;
    }
  }
  return best;
}

const U = 4294967296;
const unit = (s: number, c: number, i: number): number => hash32(s, c, i) / U;

type Shape = 'uniform' | 'clustered' | 'lattice' | 'line' | 'same' | 'nan' | 'huge' | 'inf';

function makeTips(shape: Shape, n: number, seed: number): Float64Array {
  const t = new Float64Array(n * 3);
  for (let l = 0; l < n; l++) {
    let x = 0;
    let z = 0;
    const a = unit(seed, 1, l);
    const b = unit(seed, 2, l);
    if (shape === 'uniform') {
      x = a * 20 - 10;
      z = b * 12 - 6;
    } else if (shape === 'clustered') {
      // A few dense clusters, like the server converge points.
      const c = hash32(seed, 3, l) % 5;
      x = c * 3 + (a - 0.5) * 0.05;
      z = -c + (b - 0.5) * 0.05;
    } else if (shape === 'lattice') {
      // Exact ties everywhere: integer grid, repeated points.
      x = (l % 9) - 4;
      z = Math.floor(l / 9) % 7 - 3;
    } else if (shape === 'line') {
      x = a * 10;
      z = 0;
    } else if (shape === 'same') {
      x = 1.5;
      z = -2.25;
    } else if (shape === 'nan') {
      x = hash32(seed, 4, l) % 7 === 0 ? NaN : a * 4;
      z = b * 4;
    } else if (shape === 'inf') {
      x = hash32(seed, 4, l) % 5 === 0 ? (l % 2 ? Infinity : -Infinity) : a * 4;
      z = b * 4;
    } else {
      x = (a - 0.5) * 1e6;
      z = (b - 0.5) * 1e-6;
    }
    t[l * 3] = x;
    t[l * 3 + 1] = unit(seed, 5, l);
    t[l * 3 + 2] = z;
  }
  return t;
}

function queries(tips: Float64Array, n: number, seed: number): [number, number][] {
  const ix = buildTipIndex(tips, n);
  const out: [number, number][] = [];
  // Every tip itself, cell edges and corners (where rounding bites), and
  // points well outside the bounds.
  for (let l = 0; l < n; l++) out.push([tips[l * 3], tips[l * 3 + 2]]);
  for (let i = 0; i <= ix.nx; i++) {
    for (let j = 0; j <= ix.nz; j += Math.max(1, Math.floor(ix.nz / 4))) {
      out.push([ix.x0 + i * ix.cell, ix.z0 + j * ix.cell]);
    }
  }
  for (let k = 0; k < 64; k++) {
    const sx = ix.cell * ix.nx * 3;
    const sz = ix.cell * ix.nz * 3;
    out.push([ix.x0 + (unit(seed, 6, k) - 0.33) * sx, ix.z0 + (unit(seed, 7, k) - 0.33) * sz]);
  }
  return out;
}

function excludes(n: number, seed: number): Set<number>[] {
  const all = new Set<number>();
  for (let l = 0; l < n; l++) all.add(l);
  const half = new Set<number>();
  const few = new Set<number>();
  for (let l = 0; l < n; l++) {
    if (hash32(seed, 8, l) % 2 === 0) half.add(l);
    if (hash32(seed, 9, l) % 23 === 0) few.add(l);
  }
  const allButOne = new Set(all);
  allButOne.delete(n - 1);
  return [new Set(), few, half, allButOne, all];
}

const SHAPES: Shape[] = ['uniform', 'clustered', 'lattice', 'line', 'same', 'nan', 'huge', 'inf'];
const COUNTS = [1, 2, 3, 7, 50, 331];
const SEEDS = [1, 0x9e3779b9, 20261201];

test('T-OPT-1: tip index equals the shipped linear nearestLane on every case', () => {
  const failures: string[] = [];
  let checked = 0;
  for (const shape of SHAPES) {
    for (const n of COUNTS) {
      for (const seed of SEEDS) {
        const tips = makeTips(shape, n, seed);
        const ix = buildTipIndex(tips, n);
        const ex = excludes(n, seed);
        for (const [x, z] of queries(tips, n, seed)) {
          for (let e = 0; e < ex.length; e++) {
            const want = reference(tips, n, x, z, ex[e]);
            const got = nearestInIndex(ix, x, z, ex[e]);
            checked++;
            if (want !== got && failures.length < 5) {
              failures.push(`${shape} n=${n} seed=${seed} q=(${x},${z}) exclude#${e}: want ${want} got ${got}`);
            }
          }
        }
      }
    }
  }
  console.log(`T-OPT-1: ${checked} queries compared`);
  expect(failures, failures.join('\n')).toEqual([]);
});

// T-OPT-3: the snapshot rule. Over seeded sequences of layout states
// (two data arrays, as when the worker's layouts replace the initial one,
// and weight vectors including mid-travel blends and repeats), the index
// is rebuilt exactly when the data array or any weight differs from the
// state it was built for, and the index returned is the one built for the
// current state. A cache keyed on the data array alone answers from stale
// tips after a travel.
test('T-OPT-3: the tip snapshot is rebuilt exactly when the layout data or a weight changes', () => {
  const datas = [new Float32Array(4), new Float32Array(4)];
  const ws = [
    [1, 0, 0, 0],
    [0.5, 0.5, 0, 0],
    [0.2, 0.3, 0.4, 0.1],
    [0, 1, 0, 0],
    [0, 0, 0.75, 0.25],
  ];
  const failures: string[] = [];
  for (let s = 0; s < 200; s++) {
    let cache: TipCache | null = null;
    let builds = 0;
    let prevKey = '';
    for (let step = 0; step < 30; step++) {
      const d = hash32(s, 11, step) % 2;
      const w = [...ws[hash32(s, 12, step) % ws.length]];
      const key = `${d}|${w.join(',')}`;
      const before = builds;
      const tips = new Float64Array([d, 0, w[0] + w[1] * 2]);
      cache = cachedTipIndex(cache, datas[d], w, () => {
        builds++;
        return buildTipIndex(tips, 1);
      });
      const rebuilt = builds > before;
      if (rebuilt !== (key !== prevKey) && failures.length < 5) failures.push(`seq ${s} step ${step}: key ${key} prev ${prevKey} rebuilt ${rebuilt}`);
      if (cache.ix.tips[2] !== w[0] + w[1] * 2 || cache.ix.tips[0] !== d) failures.push(`seq ${s} step ${step}: stale tips`);
      prevKey = key;
    }
  }
  expect(failures, failures.join('\n')).toEqual([]);
});

// T-OPT-1b: ties across cell edges seen from far away. Tips sit on cell
// boundaries (and one ulp either side) and on the box edges; queries sit
// on boundaries, inside cells, and up to 1e12 outside the box on one axis.
// The independent judge found the first slack (scaled by the grid only)
// let the ring search stop before an exactly tied lower lane when the
// query was far outside (21 tips, query x = -7806.3, lane 8 versus 20);
// that case is replayed first. The slack now scales with the magnitudes.
test('T-OPT-1b: exact ties across cell edges from far outside the box resolve to the lowest lane', () => {
  const f64 = new Float64Array(1);
  const bits = new BigInt64Array(f64.buffer);
  const nextUp = (v: number): number => {
    if (v === 0) return Number.MIN_VALUE;
    f64[0] = v;
    bits[0] += v > 0 ? 1n : -1n;
    return f64[0];
  };
  const nextDown = (v: number): number => -nextUp(-v);
  const none = new Set<number>();
  const failures: string[] = [];
  let checked = 0;
  const check = (tips: Float64Array, n: number, x: number, z: number, label: string): void => {
    const ix = buildTipIndex(tips, n);
    const exs: ReadonlySet<number>[] = [none, new Set([reference(tips, n, x, z, none)])];
    for (const ex of exs) {
      checked++;
      const want = reference(tips, n, x, z, ex);
      const got = nearestInIndex(ix, x, z, ex);
      if (want !== got && failures.length < 5) failures.push(`${label} q=(${x},${z}) want ${want} got ${got}`);
    }
  };
  // The judge's minimized counterexample.
  const judge = [1000,0,1000,1009.618299293518,0,1008.1699731826782,1005.803247143663,0,1008.1699731826782,1003.8688314291089,0,1008.1699731826782,1003.8688314291088,0,1000,1005.8032471436633,0,1008.1699731826782,1001.9344157145542,0,1005.803247143663,1001.9344157145545,0,1000,1000,0,1001.9344157145543,1001.9344157145545,0,1008.1699731826782,1000,0,1007.7376628582177,1001.9344157145542,0,1008.1699731826782,1005.8032471436632,0,1000,1007.7376628582176,0,1000,1003.8688314291089,0,1000,1000,0,1001.9344157145543,1007.7376628582177,0,1000,1007.7376628582176,0,1007.7376628582177,1007.7376628582175,0,1000,1000,0,1007.7376628582175,1000,0,1005.803247143663]; // lit-ok: replayed counterexample
  check(new Float64Array(judge), 21, -7806.3464087832235, 1003.8688314291088, 'judge F2'); // lit-ok: replayed query
  for (let trial = 0; trial < 2000; trial++) {
    const r = (i: number): number => unit(trial, 30, i);
    let k = 0;
    const n = 8 + Math.floor(r(k++) * 60);
    const off = [0, 0.1, 3.7, 1e3, 12345.678][trial % 5];
    const sx = 0.3 + r(k++) * 20;
    const sz = 0.3 + r(k++) * 20;
    const t = new Float64Array(n * 3);
    t[0] = off; t[2] = off; t[3] = off + sx; t[5] = off + sz;
    for (let l = 2; l < n; l++) { t[l * 3] = off + r(k++) * sx; t[l * 3 + 2] = off + r(k++) * sz; }
    const ix0 = buildTipIndex(t, n);
    const nudge = (v: number, m: number): number => (m === 1 ? nextUp(v) : m === 2 ? nextDown(v) : v);
    for (let l = 2; l < n; l++) {
      const bx = nudge(ix0.x0 + (1 + Math.floor(r(k++) * (ix0.nx - 1))) * ix0.cell, Math.floor(r(k++) * 3));
      const bz = nudge(ix0.z0 + (1 + Math.floor(r(k++) * (ix0.nz - 1))) * ix0.cell, Math.floor(r(k++) * 3));
      const e = Math.floor(r(k++) * 5);
      t[l * 3] = e === 1 ? off : e === 2 ? off + sx : Math.min(off + sx, Math.max(off, bx));
      t[l * 3 + 2] = e === 3 ? off : e === 4 ? off + sz : Math.min(off + sz, Math.max(off, bz));
    }
    const ix = buildTipIndex(t, n);
    for (let q = 0; q < 40; q++) {
      const bx = nudge(ix.x0 + Math.floor(r(k++) * (ix.nx + 1)) * ix.cell, Math.floor(r(k++) * 3));
      const bz = nudge(ix.z0 + Math.floor(r(k++) * (ix.nz + 1)) * ix.cell, Math.floor(r(k++) * 3));
      const far = Math.pow(10, r(k++) * 12) * (r(k++) < 0.5 ? -1 : 1);
      const kind = q % 4;
      const x = kind === 0 || kind === 1 ? bx : kind === 2 ? off + (far > 0 ? sx + far : far) : bx + (r(k++) - 0.5) * ix.cell;
      const z = kind === 0 || kind === 2 ? bz : kind === 1 ? off + (far > 0 ? sz + far : far) : bz + (r(k++) - 0.5) * ix.cell;
      check(t, n, x, z, `trial ${trial} n=${n}`);
    }
  }
  expect(checked).toBeGreaterThan(100000);
  expect(failures, failures.join('\n')).toEqual([]);
});
