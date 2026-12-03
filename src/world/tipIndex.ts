// Lane tip index (optimization pass). nearestLane used to blend every
// lane's tip from the layout texture on every call: one call cost a blend
// of every lane (laneCount), and one pin re-pick makes hundreds of calls.
// The tips now come from one snapshot per layout state, bucketed in a
// ground grid of square cells, and a query walks rings of cells outward
// from the query point until no unvisited cell can hold a nearer tip.
//
// Contract (tests/tip-index.test.ts and the browser check beside it): for
// any tips, query point and exclude set, nearestInIndex returns exactly
// what the linear scan returned: the lowest lane index among the lanes at
// the least squared ground distance (x, z), skipping excluded lanes, or -1
// when every lane is excluded. Lanes whose tip is not finite never win.

export interface TipIndex {
  // xyz per lane, float64 so distances match the old scan bit for bit.
  tips: Float64Array;
  count: number;
  nx: number;
  nz: number;
  x0: number;
  z0: number;
  cell: number;
  // Lanes per cell (cell = iz * nx + ix): start offsets into lanes.
  start: Int32Array;
  lanes: Int32Array;
}

function cellOf(v: number, v0: number, cell: number, n: number): number {
  const c = Math.floor((v - v0) / cell);
  // NaN (a NaN tip or query) lands in cell 0, where its distance never wins.
  return !(c >= 0) ? 0 : c >= n ? n - 1 : c;
}

// About one lane per cell; square cells so a ring is a distance band.
export function buildTipIndex(tips: Float64Array, count: number): TipIndex {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (let l = 0; l < count; l++) {
    const x = tips[l * 3];
    const z = tips[l * 3 + 2];
    // Non-finite tips never win a compare, so they do not size the grid.
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  if (!(x1 >= x0)) x0 = x1 = 0;
  if (!(z1 >= z0)) z0 = z1 = 0;
  const sx = x1 - x0;
  const sz = z1 - z0;
  const n = Math.max(1, count);
  let cell = sx > 0 && sz > 0 ? Math.sqrt((sx * sz) / n) : Math.max(sx, sz) / n;
  if (!(cell > 0) || !Number.isFinite(cell)) cell = 1;
  const nx = Math.max(1, Math.min(n, Math.ceil(sx / cell)));
  const nz = Math.max(1, Math.min(n, Math.ceil(sz / cell)));
  const cells = nx * nz;
  const cellOfLane = new Int32Array(count);
  const start = new Int32Array(cells + 1);
  for (let l = 0; l < count; l++) {
    const c = cellOf(tips[l * 3 + 2], z0, cell, nz) * nx + cellOf(tips[l * 3], x0, cell, nx);
    cellOfLane[l] = c;
    start[c + 1]++;
  }
  for (let c = 0; c < cells; c++) start[c + 1] += start[c];
  const fill = start.slice(0, cells);
  const lanes = new Int32Array(count);
  for (let l = 0; l < count; l++) lanes[fill[cellOfLane[l]]++] = l;
  return { tips, count, nx, nz, x0, z0, cell, start, lanes };
}

export function nearestInIndex(ix: TipIndex, x: number, z: number, exclude: ReadonlySet<number>): number {
  const { tips, nx, nz, x0, z0, cell, start, lanes } = ix;
  let best = -1;
  let bestD = Infinity;
  const visit = (cx: number, cz: number): void => {
    const c = cz * nx + cx;
    for (let k = start[c]; k < start[c + 1]; k++) {
      const lane = lanes[k];
      if (exclude.has(lane)) continue;
      const dx = tips[lane * 3] - x;
      const dz = tips[lane * 3 + 2] - z;
      const d = dx * dx + dz * dz;
      if (d < bestD || (d === bestD && lane < best)) {
        bestD = d;
        best = lane;
      }
    }
  };
  const qx = cellOf(x, x0, cell, nx);
  const qz = cellOf(z, z0, cell, nz);
  // How far the query sits outside the grid's box along each axis: every
  // finite tip is inside the box, so this adds to any gap on the other axis.
  const outX = Math.max(0, x0 - x, x - (x0 + nx * cell));
  const outZ = Math.max(0, z0 - z, z - (z0 + nz * cell));
  // Slack for rounding. A tip on a cell edge can land one cell over
  // (cellOf's division), and a computed distance can sit below the true
  // one by a few ulps of the coordinates involved (the subtractions) and of
  // the distance itself (the squares). So the margin scales with the
  // largest magnitude in play, not with the grid alone: a query far outside
  // the box once stopped early past an exactly tied lower lane (judge F2).
  const mag = Math.abs(x) + Math.abs(z) + Math.abs(x0) + Math.abs(z0) + cell * (nx + nz);
  const slackFactor = Number.EPSILON * 16; // lit-ok: rounding slack factor
  const rings = Math.max(nx, nz);
  for (let r = 0; r < rings; r++) {
    // Ring r: the cells at Chebyshev distance r from (qx, qz).
    const lo = Math.max(0, qx - r);
    const hi = Math.min(nx - 1, qx + r);
    if (qz - r >= 0) for (let cx = lo; cx <= hi; cx++) visit(cx, qz - r);
    if (r > 0 && qz + r < nz) for (let cx = lo; cx <= hi; cx++) visit(cx, qz + r);
    const zlo = Math.max(0, qz - r + 1);
    const zhi = Math.min(nz - 1, qz + r - 1);
    if (r > 0 && qx - r >= 0) for (let cz = zlo; cz <= zhi; cz++) visit(qx - r, cz);
    if (r > 0 && qx + r < nx) for (let cz = zlo; cz <= zhi; cz++) visit(qx + r, cz);
    // Every unvisited lane sits in a cell past one side of the square of
    // rings 0..r, inside the grid's box: at least the gap to that side
    // along one axis, and at least the query's distance outside the box
    // along the other.
    let bound = Infinity;
    if (qx - r - 1 >= 0) bound = Math.min(bound, Math.hypot(Math.max(0, x - (x0 + (qx - r) * cell)), outZ));
    if (qx + r + 1 < nx) bound = Math.min(bound, Math.hypot(Math.max(0, x0 + (qx + r + 1) * cell - x), outZ));
    if (qz - r - 1 >= 0) bound = Math.min(bound, Math.hypot(Math.max(0, z - (z0 + (qz - r) * cell)), outX));
    if (qz + r + 1 < nz) bound = Math.min(bound, Math.hypot(Math.max(0, z0 + (qz + r + 1) * cell - z), outX));
    if (bound === Infinity) break;
    const safe = bound - (mag + bound) * slackFactor;
    if (safe > 0 && bestD < safe * safe * (1 - slackFactor)) break;
  }
  return best;
}

// The snapshot rule: a tip index stays valid while the layout data array
// (replaced, never written in place, when the worker's layouts arrive)
// and every layout weight are unchanged; otherwise it is rebuilt.
export interface TipCache {
  data: unknown;
  w: number[];
  ix: TipIndex;
}

export function cachedTipIndex(prev: TipCache | null, data: unknown, weights: readonly number[], build: () => TipIndex): TipCache {
  if (prev && prev.data === data && prev.w.length === weights.length && prev.w.every((w, i) => w === weights[i])) return prev;
  return { data, w: [...weights], ix: build() };
}
