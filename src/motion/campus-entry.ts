// SideQuests campus entry (DESIGN 6.7a, 1.12.0 proposed): one roof and one
// strand. Pure envelope math, no DOM, no three.
//
// The strand is one run of lanes (token world.sidequests.entry.strandLanes)
// that reads as a single line in every scene: a lit bundle in the GPU
// server, an arterial street in LeafLink, a path across the campus in
// SideQuests. The roof is one footprint's outline and hatch
// (entry.roofLanes), lifted off the plan while the camera moves, so it
// passes in front of that path, then set back down.
//
// Entering SideQuests from server or LeafLink: the strand lights on the
// tap (over motion.ms.fast) and stays lit through travel, so the eye
// follows it; the roof rises over entry.roofRise of travel and settles
// from there to travel plus motion.ms.medium. The strand fades over
// medium after travel. Leaving SideQuests for either: the strand lights
// on the tap, the roof lifts over entry.exitRise[0..1] and is down by
// exitRise[2], and the strand stays lit until medium after arrival, on
// the server line or the LeafLink street. Any other travel, and rest,
// carry zero.
//
// Retarget: a second tap mid-flight restarts the envelope from the values
// on screen (v0), blended toward the new envelope over motion.ms.fast, so
// nothing jumps; the new envelope itself starts at zero lift.
import { T } from '../tokens.generated';
import { easeSignature } from '../world/tween';
import type { LayoutId } from '../world/types';

export type EntryKind = 'in' | 'out' | 'none';

export interface EntryValues {
  roof: number; // 0..1, times entry.roofHeight
  strand: number; // 0..1
  dip: number; // 0..1, times entry.dipDeg
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const win = (x: number, a: number, b: number): number => (b > a ? clamp01((x - a) / (b - a)) : x >= b ? 1 : 0);

export function entryKind(from: LayoutId, to: LayoutId): EntryKind {
  const home = (l: LayoutId): boolean => l === 'server' || l === 'leaflink';
  if (to === 'sidequests' && home(from)) return 'in';
  if (from === 'sidequests' && home(to)) return 'out';
  return 'none';
}

// The camera dips toward the horizon only where both ends look straight
// down (LeafLink and SideQuests); from the server the pose already sweeps
// from near-horizontal to the plan, which is the depth.
export function entryDips(from: LayoutId, to: LayoutId): boolean {
  return entryKind(from, to) !== 'none' && (from === 'leaflink' || to === 'leaflink');
}

// Envelope at ageMs after the tap, with no retarget blend.
export function entryEnvelope(kind: EntryKind, ageMs: number, dips: boolean): EntryValues {
  if (kind === 'none' || ageMs < 0) return { roof: 0, strand: 0, dip: 0 };
  const travel = T.motion.ms.travel;
  const fast = T.motion.ms.fast;
  const medium = T.motion.ms.medium;
  const e = T.world.sidequests.entry;
  const p = ageMs / travel;
  const strandOn = easeSignature(win(ageMs, 0, fast));
  const strandOff = 1 - easeSignature(win(ageMs, travel, travel + medium));
  const strand = strandOn * strandOff;
  let roof: number;
  if (kind === 'in') {
    const up = easeSignature(win(p, e.roofRise[0], e.roofRise[1]));
    const down = 1 - easeSignature(win(ageMs, e.roofRise[1] * travel, travel + medium));
    roof = up * down;
  } else {
    const up = easeSignature(win(p, e.exitRise[0], e.exitRise[1]));
    const down = 1 - easeSignature(win(p, e.exitRise[1], e.exitRise[2]));
    roof = up * down;
  }
  const dip = dips && p < 1 ? Math.sin(Math.PI * clamp01(p)) : 0;
  return { roof, strand, dip };
}

// The value on screen: the old values blend into the new envelope over
// motion.ms.fast after a (re)start, so a retarget never jumps.
export function entryValues(kind: EntryKind, ageMs: number, dips: boolean, v0: EntryValues): EntryValues {
  const env = entryEnvelope(kind, ageMs, dips);
  const b = easeSignature(win(Math.max(0, ageMs), 0, T.motion.ms.fast));
  return {
    roof: v0.roof + (env.roof - v0.roof) * b,
    strand: v0.strand + (env.strand - v0.strand) * b,
    dip: v0.dip + (env.dip - v0.dip) * b,
  };
}

// True once every value is back to zero for good (the envelope has ended).
export function entryDone(kind: EntryKind, ageMs: number): boolean {
  if (kind === 'none') return ageMs >= T.motion.ms.fast;
  return ageMs >= T.motion.ms.travel + T.motion.ms.medium;
}
