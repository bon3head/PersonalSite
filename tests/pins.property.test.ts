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

// ---------- P-PIN-2: identity is the issue number (DESIGN 6.14 Receipts) ----------
// pinList over a collision-heavy domain: two seeds, two names, three
// lines, seven issue numbers, own marks with and without numbers (legacy
// records from before 1.11.0), any featured published mark. Checked:
// a pin keyed mark:N always carries issue N; the revealed mark takes the
// first shared slot unless this browser owns it (then the own pin opens
// and takes focus, and owns the same number when it has one); an own
// mark with a number hides only that number, never a same-seed,
// same-name, same-line twin; keys are unique; at most pinsShown shared.
import { pinList } from '../src/chrome/PinsLayer';
import { sameMark, sharedKey, type Signature } from '../src/lib/guestbookStore';

test('P-PIN-2: a revealed or listed mark is chosen by issue number, never by seed, name or line (seeded, collision-heavy)', () => {
  const IDS = [17, 99, 100, 101, 102, 103, 104];
  const pick = <V>(a: readonly V[], s: number, c: number, i: number): V => a[hash32(s, c, i) % a.length];
  const failures: string[] = [];
  let cases = 0;
  for (let c = 0; c < 3000; c++) {
    const s = hash32(20261201, 91, c);
    const mark = (i: number, id: number | undefined): Signature => ({
      ...(id === undefined ? {} : { id }),
      name: pick(['Ada', 'Bo'], s, 1, i),
      line: pick(['', 'x', 'y'], s, 2, i),
      seed: pick([1, 2], s, 3, i),
      at: `2026-11-${String(10 + (hash32(s, 4, i) % 9)).padStart(2, '0')}T00:00:00.000Z`,
    });
    const others = IDS.filter((_, i) => hash32(s, 5, i) % 3 !== 0).map((id, i) => mark(10 + i, id));
    // Domain: own records have distinct (at, seed), the pair ownKey and
    // setSignatureId use; every sign writes a fresh millisecond time.
    const own: Signature[] = Array.from({ length: hash32(s, 6, 0) % 4 }, (_, i) => ({
      ...mark(30 + i, hash32(s, 7, i) % 2 ? pick(IDS, s, 8, i) : undefined),
      at: `2026-11-20T00:00:00.00${i}Z`,
    }));
    const featured = others.length && hash32(s, 9, 0) % 4 ? others[hash32(s, 10, 0) % others.length] : null;
    // openAt and focusKey: usually the revealed mark's key (the reveal
    // path), sometimes another mark's key or none (a pin opened by tap),
    // drawn independently so the pass-through branch is exercised.
    const featuredKey = featured ? sharedKey(featured.id as number) : null;
    const anyKey = (k: number): string | null => {
      const r = hash32(s, k, 0) % 4;
      if (r === 0) return null;
      if (r === 3 || !featuredKey) return sharedKey(pick(IDS, s, k, 1));
      return featuredKey;
    };
    const openAt = anyKey(11);
    const focusKey = hash32(s, 13, 0) % 3 ? openAt : anyKey(12);
    const { pins, openKey, focus } = pinList(own, others, featured, openAt, focusKey);
    cases++;
    const fail = (why: string): void => {
      if (failures.length < 6) failures.push(`case ${c} (seed ${s}): ${why} | own ${JSON.stringify(own)} featured ${featured?.id}`);
    };
    const keys = pins.map((p) => p.key);
    if (new Set(keys).size !== keys.length) fail('duplicate key');
    const shared = pins.filter((p) => !p.own);
    if (shared.length > T.guestbook.shared.pinsShown) fail('too many shared pins');
    for (const p of shared) if (p.key !== sharedKey(p.sig.id as number)) fail(`pin ${p.key} carries issue ${p.sig.id}`);
    // An own mark with a number hides that number only.
    for (const o of own) {
      if (o.id === undefined) continue;
      for (const m of others) {
        const hidden = !shared.some((p) => p.sig.id === m.id);
        // Written out from DESIGN 6.14 Identity, not by calling sameMark:
        // a numbered own record owns that number; a legacy one owns a mark
        // with the same seed, name and line.
        const ownsIt = own.some((x) => (x.id !== undefined ? x.id === m.id : x.seed === m.seed && x.name === m.name && x.line === m.line));
        if (m.id !== o.id && !ownsIt && hidden && shared.length < T.guestbook.shared.pinsShown) fail(`own #${o.id} hid twin #${m.id}`);
      }
    }
    // Pass-through: anything but the revealed mark's key reaches the
    // layer unchanged.
    const ownCopy = featured ? pins.find((p) => p.own && sameMark(p.sig, featured)) : undefined;
    if (!(ownCopy && openAt === featuredKey) && openKey !== openAt) fail(`openAt ${openAt} became ${openKey}`);
    if (!(ownCopy && focusKey === featuredKey) && focus !== focusKey) fail(`focusKey ${focusKey} became ${focus}`);
    if (featured && openAt === featuredKey && focusKey === featuredKey) {
      const mine = pins.find((p) => p.own && sameMark(p.sig, featured));
      if (!mine) {
        const first = shared[0];
        if (!first || first.sig !== featured || first.key !== sharedKey(featured.id as number)) fail(`revealed #${featured.id} not first shared (got ${first?.key})`);
        if (openKey !== sharedKey(featured.id as number) || focus !== openKey) fail('revealed mark not open and focused');
      } else {
        if (openKey !== mine.key || focus !== mine.key) fail('own copy of the revealed mark not open and focused');
        if (mine.sig.id !== undefined && mine.sig.id !== featured.id) fail(`own pin #${mine.sig.id} opened for #${featured.id}`);
        if (shared.some((p) => p.sig.id === featured.id)) fail('revealed mark listed twice');
      }
    }
  }
  console.log(`P-PIN-2: ${cases} cases`);
  expect(failures, failures.join('\n')).toEqual([]);
});
