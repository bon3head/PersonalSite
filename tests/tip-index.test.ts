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
