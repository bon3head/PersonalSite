// SideQuests campus entry (DESIGN 6.7a, 1.12.0): one roof and one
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
// on screen (v0), blended toward the new envelope (roof and strand over
// motion.ms.fast on the signature curve, the camera dip over
// motion.ms.medium on the plain curve), so nothing jumps; the new
// envelope itself starts at zero lift.
import { T } from '../tokens.generated';
import { easePlain, easeSignature } from '../world/tween';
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

// Envelope at ageMs after the tap, with no retarget blend. Written into
// `out` when given (the frame path passes one, so nothing allocates).
export function entryEnvelope(kind: EntryKind, ageMs: number, dips: boolean, out: EntryValues = { roof: 0, strand: 0, dip: 0 }): EntryValues {
  if (kind === 'none' || !(ageMs >= 0)) {
    out.roof = 0;
    out.strand = 0;
    out.dip = 0;
    return out;
  }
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
  out.roof = roof;
  out.strand = strand;
  out.dip = dips && p < 1 ? Math.sin(Math.PI * clamp01(p)) : 0;
  return out;
}

// The value on screen: the old values blend into the new envelope over
// motion.ms.fast after a (re)start, so a retarget never jumps.
// `out` may be passed to avoid an allocation; it must not be v0.
export function entryValues(kind: EntryKind, ageMs: number, dips: boolean, v0: EntryValues, out: EntryValues = { roof: 0, strand: 0, dip: 0 }): EntryValues {
  const env = entryEnvelope(kind, ageMs, dips, out);
  const age = Math.max(0, ageMs);
  const b = easeSignature(win(age, 0, T.motion.ms.fast));
  env.roof = v0.roof + (env.roof - v0.roof) * b;
  env.strand = v0.strand + (env.strand - v0.strand) * b;
  // The dip tilts the camera itself, so it hands over on the plain
  // curve over motion.ms.medium: the signature curve's steep start
  // turned a retarget into a visible camera step.
  const bd = easePlain(win(age, 0, T.motion.ms.medium));
  env.dip = v0.dip + (env.dip - v0.dip) * bd;
  return env;
}

// True once every value is back to zero for good (the envelope has ended).
export function entryDone(kind: EntryKind, ageMs: number): boolean {
  // With no envelope only the handover remains, and the dip's handover
  // is the longer one (medium): ending at fast snapped the last of it.
  if (kind === 'none') return ageMs >= Math.max(T.motion.ms.fast, T.motion.ms.medium);
  return ageMs >= T.motion.ms.travel + T.motion.ms.medium;
}
