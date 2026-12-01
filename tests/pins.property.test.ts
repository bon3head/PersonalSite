// Pin rest-spot rules as properties (DESIGN 6.14 Pins: rest spot), over a
// mock field: seeded random lane tips in 3D (y varies, so the 3D gap rule
// of 76f6bb5 is visible), a brute-force nearestLane, seeded accept tests
// and blocked (server node) lanes. Historical fixes covered:
//   6190790: lanes the server nodes hold are never taken (blocked set).
//   76f6bb5: the gap between pins is measured in 3D, not on the ground.
// Rule checked per pin, against the spec's own statement of it: of the
// pin.tries candidates in order, the first that passes accept and keeps
// the 3D gap from every earlier pin wins; else the first that passes
// accept; else the last candidate. Plus: lanes and link lanes are never
// shared between pins and never blocked. Seeds replay via hash32.
import { expect, test } from '@playwright/test';
import { pinSpots, PIN_PARAM, type Vec3 } from '../src/motion/pins';
import { hash32 } from '../src/motion/entropy';
import { T } from '../src/tokens.generated';
import type { GuestbookHooks } from '../src/world/types';

const PN = T.guestbook.pin;
const U = 4294967296;

function mockField(seed: number, lanes: number): GuestbookHooks {
  const tips: Vec3[] = Array.from({ length: lanes }, (_, l) => [
    (hash32(seed, 1, l) / U - 0.5) * 8,
    (hash32(seed, 2, l) / U) * (hash32(seed, 4, 0) % 2 ? 3 : 0.01),
    (hash32(seed, 3, l) / U - 0.5) * 8,
  ]);
  return {
    laneTip: (lane, out) => {
      out[0] = tips[lane][0];
      out[1] = tips[lane][1];
      out[2] = tips[lane][2];
      return out;
    },
    nearestLane: (x, z, exclude) => {
      let best = -1;
      let bestD = Infinity;
      for (let l = 0; l < lanes; l++) {
        if (exclude.has(l)) continue;
        const d = (tips[l][0] - x) ** 2 + (tips[l][2] - z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = l;
        }
      }
      return best;
    },
    restFrame: () => ({ pos: [0, 6, 10], target: [0.3, 0, -0.2], distance: 8, forward: [0, -1], right: [1, 0] }),
  } as unknown as GuestbookHooks;
}

test('P-PIN-1: rest spots follow the rule, never share or take blocked lanes, keep the 3D gap when a candidate can (seeded)', () => {
  const failures: string[] = [];
  let pins = 0;
  for (let c = 0; c < 400; c++) {
    const seed = hash32(20261201, 77, c);
    const lanes = [8, 40, 300][c % 3];
    const gb = mockField(seed, lanes);
    const nSeeds = 1 + (hash32(seed, 5, 0) % 6);
    const seeds = Array.from({ length: nSeeds }, (_, i) => hash32(seed, 6, i));
    const blocked = new Set<number>();
    for (let l = 0; l < lanes; l++) if (hash32(seed, 7, l) % 9 === 0) blocked.add(l);
    // Accept: a seeded verdict per point (stands in for the screen test).
    const acceptRate = [1, 0.5, 0.1, 0][c % 4];
    const accept = (p: Vec3): boolean => hash32(Math.round(p[0] * 1e4) ^ Math.round(p[2] * 1e4), 8, c) / U < acceptRate;
    const out = pinSpots(gb, seeds, accept, blocked);
    const fail = (why: string): void => {
      if (failures.length < 6) failures.push(`case ${c} seed=${seed} lanes=${lanes} accept=${acceptRate}: ${why}`);
    };
    // Lanes: own lane plus links, all distinct across pins, none blocked.
    const used = new Set<number>();
    for (const s of out) {
      if (s.links[0] !== s.lane) fail('links do not start with the pin lane');
      for (const l of s.links) {
        if (blocked.has(l)) fail(`blocked lane ${l} taken`);
        if (used.has(l)) fail(`lane ${l} shared`);
        used.add(l);
      }
    }
    // The rule, replayed per pin from the candidates the spec defines.
    const f = gb.restFrame();
    const gap = f.distance * PN.minGapFrac;
    const taken = new Set<number>(blocked);
    const earlier: Vec3[] = [];
    for (let i = 0; i < out.length; i++) {
      pins++;
      const cands: { lane: number; p: Vec3 }[] = [];
      for (let k = 0; k < PN.tries; k++) {
        const a = (hash32(seeds[i], PIN_PARAM.angle, k) / U) * Math.PI * 2;
        const r = f.distance * (PN.restRadiusFrac[0] + (PN.restRadiusFrac[1] - PN.restRadiusFrac[0]) * (hash32(seeds[i], PIN_PARAM.radius, k) / U));
        const l = gb.nearestLane(f.target[0] + Math.cos(a) * r, f.target[2] + Math.sin(a) * r, taken);
        if (l < 0) break;
        const p: Vec3 = [0, 0, 0];
        gb.laneTip(l, p);
        cands.push({ lane: l, p });
      }
      const keeps = (p: Vec3): boolean => earlier.every((e) => Math.hypot(e[0] - p[0], e[1] - p[1], e[2] - p[2]) >= gap);
      // Matches pinSpots' loop: it stops at the first candidate that passes and keeps the gap.
      const firstBoth = cands.find((cd) => accept(cd.p) && keeps(cd.p));
      const firstAccept = cands.find((cd) => accept(cd.p));
      const want = firstBoth ?? firstAccept ?? cands[cands.length - 1];
      if (!want) {
        fail(`pin ${i} placed with no candidate`);
        break;
      }
      if (out[i].lane !== want.lane) fail(`pin ${i}: lane ${out[i].lane}, rule says ${want.lane}`);
      if (firstBoth && !keeps(out[i].point)) fail(`pin ${i} breaks the 3D gap although a candidate kept it`);
      for (const l of out[i].links) taken.add(l);
      earlier.push(out[i].point);
    }
  }
  console.log(`P-PIN-1: ${pins} pins checked`);
  expect(failures, failures.join('\n')).toEqual([]);
});
