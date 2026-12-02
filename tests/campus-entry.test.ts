// Campus entry envelope (DESIGN 6.7a, 1.12.0 proposed; src/motion/campus-entry.ts).
// Properties: zero at rest and at both ends; the strand is lit from the
// first fast beat of the tap; the roof rises and is down by travel plus
// medium; a retarget from any value never jumps (continuity over 1 ms steps);
// only server or LeafLink to and from SideQuests carries an envelope.
import { expect, test } from '@playwright/test';
import { entryEnvelope, entryKind, entryDips, entryValues, entryDone, type EntryValues } from '../src/motion/campus-entry';
import { T } from '../src/tokens.generated';
import type { LayoutId } from '../src/world/types';

const TRAVEL = T.motion.ms.travel;
const FAST = T.motion.ms.fast;
const MEDIUM = T.motion.ms.medium;
const ZERO: EntryValues = { roof: 0, strand: 0, dip: 0 };
const LAYOUTS: LayoutId[] = ['server', 'leaflink', 'sidequests', 'scatter'];

test('T-ENTRY-1 kinds: only server or LeafLink to and from SideQuests', () => {
  for (const a of LAYOUTS) for (const b of LAYOUTS) {
    const k = entryKind(a, b);
    const want = b === 'sidequests' && (a === 'server' || a === 'leaflink') ? 'in' : a === 'sidequests' && (b === 'server' || b === 'leaflink') ? 'out' : 'none';
    expect(k, `${a} to ${b}`).toBe(want);
    expect(entryDips(a, b), `${a} to ${b}`).toBe(k !== 'none' && (a === 'leaflink' || b === 'leaflink'));
  }
});

test('T-ENTRY-2 envelope: zero at the tap and after the end, strand lit by fast, roof back down', () => {
  for (const kind of ['in', 'out'] as const) for (const dips of [false, true]) {
    expect(entryEnvelope(kind, 0, dips)).toEqual(ZERO);
    const end = TRAVEL + MEDIUM;
    const after = entryEnvelope(kind, end, dips);
    expect(after.roof).toBeCloseTo(0, 9);
    expect(after.strand).toBeCloseTo(0, 9);
    expect(after.dip).toBe(0);
    expect(entryDone(kind, end)).toBe(true);
    for (let ms = FAST; ms <= TRAVEL; ms += 1) expect(entryEnvelope(kind, ms, dips).strand).toBeCloseTo(1, 9);
    let peak = 0;
    for (let ms = 0; ms <= end; ms += 1) {
      const v = entryEnvelope(kind, ms, dips);
      for (const x of [v.roof, v.strand, v.dip]) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(1); }
      peak = Math.max(peak, v.roof);
      if (!dips) expect(v.dip).toBe(0);
    }
    expect(peak).toBeGreaterThan(0.9);
  }
  expect(entryEnvelope('none', 100, true)).toEqual(ZERO);
});

test('T-ENTRY-3 retarget: from any on-screen values, no step larger than the envelope slope allows', () => {
  // Start values drawn from the envelope itself at every 10 ms of every kind.
  const starts: EntryValues[] = [ZERO];
  for (const kind of ['in', 'out'] as const) for (let ms = 0; ms <= TRAVEL + MEDIUM; ms += 10) starts.push(entryEnvelope(kind, ms, true));
  let worst = 0;
  for (const v0 of starts) for (const kind of ['in', 'out', 'none'] as const) {
    let prev = entryValues(kind, 0, true, v0);
    expect(prev.roof).toBeCloseTo(v0.roof, 9);
    expect(prev.strand).toBeCloseTo(v0.strand, 9);
    expect(prev.dip).toBeCloseTo(v0.dip, 9);
    for (let ms = 1; ms <= TRAVEL + MEDIUM; ms += 1) {
      const v = entryValues(kind, ms, true, v0);
      worst = Math.max(worst, Math.abs(v.roof - prev.roof), Math.abs(v.strand - prev.strand), Math.abs(v.dip - prev.dip));
      prev = v;
    }
  }
  // 1 ms steps: the steepest eased ramp here is a full 0..1 over the
  // shortest window (fast), so a step above a few percent is a jump.
  expect(worst).toBeLessThan(0.05);
});
