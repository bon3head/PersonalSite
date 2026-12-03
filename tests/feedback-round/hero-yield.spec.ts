// T-HERO-YIELD (DESIGN 6.12, 1.11.3; BUG-LEDGER L16; Justin 2026-12-02).
// The phone and trail pair that exposed L16: 390x844, Trails 1 and 2
// walked, then Trail 3, whose pan carries the Trail 1 marker across the
// mark. Page time is a paused clock stepped 16 ms at a time, so every
// frame from the tap to the settle (claim, release, the camera home and
// the mark back) is sampled, and a tap lands on the frame it was aimed at:
//   visible  while the mark has any opacity, no marker box touches it
//            (the original overlap was at opacity 0.02 to 0.41, so a
//            check that only starts at opacity 0 would miss it);
//   through  while the mark is yielding or gone, a marker whose center
//            is inside the mark's bounds takes the hit test there
//            (elementFromPoint), and a real touch there walks it;
//   last tap that touch is a second trail tap mid-transition: the
//            camera ends on the second trail, its marker in view, and
//            the first trail still completes. Both orders: the second
//            tap landing first, and the first tap landing first (an
//            early landing must not drop the later tap's focus);
//   back     every run ends with the mark home: opacity 1, taking taps,
//            and it stays gone until the release plus travel and medium.
import { test, expect, type Browser, type Page } from '@playwright/test';
import { T } from '../../src/tokens.generated';

const DEV = process.env.JP_DEV ?? 'http://localhost:5173';
const STEP = 16;
type Rect = [number, number, number, number];
interface Frame {
  t: number;
  hero: Rect | null;
  op: number;
  pe: string;
  twins: Rect[];
  // Twins whose center is inside the mark's box, and whether the hit test reached them.
  hits: Array<{ twin: number; ok: boolean; at: [number, number] }>;
  walking: boolean[];
  pressed: boolean[];
  // The camera focus: the ground point it holds or pans to (null at rest).
  focus: [number, number] | null;
}

const touches = (a: Rect, b: Rect): boolean => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

async function phone(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.clock.install({ time: new Date('2026-12-02T12:00:00Z') });
  await page.goto(`${DEV}/sidequests`);
  await page.clock.pauseAt(new Date('2026-12-02T12:01:00Z'));
  for (let i = 0; i < 600; i++) {
    await page.clock.runFor(50);
    const ok = await page.evaluate(() => {
      const w = window as unknown as { __lanefield?: { ready: boolean }; __brandPrefetched?: unknown };
      return Boolean(w.__lanefield?.ready && w.__brandPrefetched && document.querySelector('[data-twin="2"]'));
    });
    if (ok) break;
  }
  for (let i = 0; i < 100; i++) await page.clock.runFor(STEP);
  return page;
}

function frame(page: Page): Promise<Frame> {
  return page.evaluate(() => {
    const rect = (el: Element | null): [number, number, number, number] | null => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return [r.left, r.top, r.right, r.bottom];
    };
    const hero = document.querySelector('[data-brand-mark]');
    const hr = rect(hero);
    const cs = hero ? getComputedStyle(hero) : null;
    const btns = [...document.querySelectorAll('[data-twin]')];
    const twins = btns.map((b) => rect(b) as [number, number, number, number]);
    const hits: Array<{ twin: number; ok: boolean; at: [number, number] }> = [];
    if (hr) {
      twins.forEach((t, i) => {
        const cx = (t[0] + t[2]) / 2;
        const cy = (t[1] + t[3]) / 2;
        if (cx > hr[0] && cx < hr[2] && cy > hr[1] && cy < hr[3] && cx >= 0 && cy >= 0 && cx < innerWidth && cy < innerHeight) {
          const at = document.elementFromPoint(cx, cy);
          hits.push({ twin: i, ok: !!at && btns[i].contains(at), at: [cx, cy] });
        }
      });
    }
    const st = (window as unknown as { __morph: { stage: () => { focus: { ground: [number, number] } | null } } }).__morph.stage();
    const sq = (window as unknown as { __sceneControllers: Map<string, { walking: (i: number) => boolean }> }).__sceneControllers.get('sidequests');
    return {
      t: performance.now(),
      hero: hr,
      op: cs ? Number(cs.opacity) : 0,
      pe: cs ? cs.pointerEvents : '',
      twins,
      hits,
      walking: btns.map((_, i) => sq?.walking(i) ?? false),
      pressed: btns.map((b) => b.getAttribute('aria-pressed') === 'true'),
      focus: st.focus ? st.focus.ground : null,
    };
  });
}

async function press(page: Page, name: string): Promise<void> {
  for (let i = 0; i < 30; i++) {
    const f = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
    if (f === name) {
      await page.keyboard.press('Enter');
      return;
    }
    await page.keyboard.press('Tab');
  }
  throw new Error(`never focused ${name}`);
}

// Step frame by frame until `done` holds for a frame, then `settleMs` more.
async function run(page: Page, frames: Frame[], done: (f: Frame) => boolean, settleMs: number, onFrame?: (f: Frame) => Promise<boolean>): Promise<void> {
  let doneAt = -1;
  for (let ms = 0; ms < 60000; ms += STEP) {
    await page.clock.runFor(STEP);
    const f = await frame(page);
    frames.push(f);
    if (onFrame && (await onFrame(f))) continue;
    if (doneAt < 0 && done(f)) doneAt = ms;
    if (doneAt >= 0 && ms - doneAt >= settleMs) return;
  }
  throw new Error('never settled');
}

// Claim, release (travel), the camera home and the mark back (travel plus medium, then its ramp).
const SETTLE = T.motion.ms.travel * 2 + T.motion.ms.medium * 3 + T.motion.ms.fast * 2;

// The run ends with the mark home and taking taps (a mark that never comes
// back would pass every overlap check vacuously).
function expectHome(frames: Frame[]): void {
  const last = frames[frames.length - 1];
  expect(last.op).toBeGreaterThan(0.99);
  expect(last.pe).not.toBe('none');
}

function claim1Index(frames: Frame[], from: number): number {
  const i = frames.findIndex((f, k) => k > from && f.pressed[0] && !f.walking[0]);
  return i < 0 ? frames.length : i;
}

function visibleOverlaps(frames: Frame[]): Array<{ i: number; op: number; twin: number }> {
  const out: Array<{ i: number; op: number; twin: number }> = [];
  frames.forEach((f, i) => {
    if (!f.hero || f.op <= 0) return;
    f.twins.forEach((t, ti) => {
      if (t && touches(f.hero as Rect, t)) out.push({ i, op: f.op, twin: ti });
    });
  });
  return out;
}

async function walk(page: Page, frames: Frame[], n: number): Promise<void> {
  await press(page, `Trail ${n}`);
  await run(page, frames, (f) => f.pressed[n - 1] && !f.walking[n - 1], SETTLE);
}

test('T-HERO-YIELD visible: no marker touches the mark while it has any opacity, every frame from tap to settle', async ({ browser }) => {
  test.setTimeout(600000);
  const page = await phone(browser);
  const frames: Frame[] = [];
  for (const n of [1, 2, 3]) await walk(page, frames, n);
  const bad = visibleOverlaps(frames);
  console.log(`T-HERO-YIELD visible: frames=${frames.length} overlaps=${bad.length} first=${JSON.stringify(bad.slice(0, 5))}`);
  expect(frames.length).toBeGreaterThan(300);
  expect(bad).toEqual([]);
  expectHome(frames);
  await page.context().close();
});

test('T-HERO-YIELD through: while the mark yields, a marker inside its bounds takes the hit test, and a real touch there walks it', async ({ browser }) => {
  test.setTimeout(600000);
  const page = await phone(browser);
  const frames: Frame[] = [];
  for (const n of [1, 2]) await walk(page, frames, n);
  const from = frames.length;
  await press(page, 'Trail 3');
  let tapped: { at: [number, number]; frame: number; twin: number; op: number; pe: string } | null = null;
  await run(
    page,
    frames,
    (f) => f.pressed[2] && !f.walking.some(Boolean),
    SETTLE,
    async (f) => {
      if (tapped) return false;
      const h = f.hits[0];
      if (!h) return false;
      tapped = { at: h.at, frame: frames.length - 1, twin: h.twin, op: f.op, pe: f.pe };
      await page.touchscreen.tap(h.at[0], h.at[1]);
      return true;
    },
  );
  const span = frames.slice(from);
  const under = span.filter((f) => f.hits.length > 0);
  const missed = under.flatMap((f) => f.hits.filter((h) => !h.ok).map((h) => ({ op: f.op, pe: f.pe, twin: h.twin })));
  const t = tapped as { at: [number, number]; frame: number; twin: number; op: number; pe: string } | null;
  const after = t ? frames.slice(t.frame + 1, t.frame + 4).map((f) => f.walking[t.twin]) : [];
  console.log(`T-HERO-YIELD through: frames=${span.length} framesWithMarkerUnderMark=${under.length} missed=${missed.length} first=${JSON.stringify(missed.slice(0, 3))} tapped=${JSON.stringify(t)} walkingAfter=${JSON.stringify(after)}`);
  // The trail pair is chosen because a marker does pass under the mark.
  expect(under.length).toBeGreaterThan(0);
  expect(missed).toEqual([]);
  expect(t).not.toBeNull();
  expect(after.some(Boolean)).toBe(true);
  expect(visibleOverlaps(span)).toEqual([]);
  expectHome(frames);
  await page.context().close();
});

test('T-HERO-YIELD last tap: a second trail tap mid-transition takes the camera, and the first trail still completes', async ({ browser }) => {
  test.setTimeout(600000);
  const page = await phone(browser);
  const frames: Frame[] = [];
  for (const n of [1, 2]) await walk(page, frames, n);
  const from = frames.length;
  await press(page, 'Trail 3');
  // Mid-transition: the mark has yielded and the pan toward Trail 3 is under way.
  for (let k = 0; k < 20; k++) {
    await page.clock.runFor(STEP);
    frames.push(await frame(page));
  }
  const mid = frames[frames.length - 1];
  const f3 = mid.focus;
  // Tap whichever other marker is on screen (Trail 1 first).
  const pick = [0, 1].find((i) => {
    const r = mid.twins[i];
    const cx = (r[0] + r[2]) / 2;
    const cy = (r[1] + r[3]) / 2;
    return cx > 0 && cx < 390 && cy > 0 && cy < 844;
  });
  expect(pick).toBeDefined();
  const r = mid.twins[pick as number];
  await page.touchscreen.tap((r[0] + r[2]) / 2, (r[1] + r[3]) / 2);
  const tapAt = frames.length - 1;
  await run(page, frames, (f) => f.pressed[2] && f.pressed[pick as number] && !f.walking.some(Boolean), SETTLE);
  const span = frames.slice(tapAt + 1);
  const claim = span.findIndex((f) => !f.walking[pick as number] && f.pressed[pick as number]);
  const held = span.slice(10, claim).map((f) => f.focus);
  const fNew = held[0] ?? null;
  const atClaim = claim >= 0 ? span[claim].twins[pick as number] : null;
  console.log(`T-HERO-YIELD last tap: tapped Trail ${(pick as number) + 1} at frame ${tapAt - from}; focus before=${JSON.stringify(f3)} after=${JSON.stringify(fNew)} heldToClaim=${held.every((g) => JSON.stringify(g) === JSON.stringify(fNew))} atClaim=${JSON.stringify(atClaim)} trail3Done=${frames[frames.length - 1].pressed[2]}`);
  expect(f3).not.toBeNull();
  expect(fNew).not.toBeNull();
  expect(fNew).not.toEqual(f3);
  expect(held.every((g) => JSON.stringify(g) === JSON.stringify(fNew))).toBe(true);
  expect(atClaim).not.toBeNull();
  const c = atClaim as Rect;
  const cx = (c[0] + c[2]) / 2;
  const cy = (c[1] + c[3]) / 2;
  expect(cx > 0 && cx < 390 && cy > 0 && cy < 844).toBe(true);
  expect(frames[frames.length - 1].pressed[2]).toBe(true);
  expect(visibleOverlaps(frames.slice(from))).toEqual([]);
  expectHome(frames);
  await page.context().close();
});

test('T-HERO-YIELD last tap, first tap lands first: the earlier trail landing keeps the later tap\'s focus, and the mark waits for the camera', async ({ browser }) => {
  test.setTimeout(600000);
  const page = await phone(browser);
  const frames: Frame[] = [];
  // The judge's order (2026-12-02): Trail 1, then Trail 3 a beat later, on a fresh page.
  await press(page, 'Trail 1');
  for (let ms = 0; ms < T.motion.ms.travel / 2; ms += STEP) {
    await page.clock.runFor(STEP);
    frames.push(await frame(page));
  }
  const f1 = frames[frames.length - 1].focus;
  await press(page, 'Trail 3');
  const tapAt = frames.length;
  await run(page, frames, (f) => f.pressed[0] && f.pressed[2] && !f.walking.some(Boolean), SETTLE);
  const span = frames.slice(tapAt);
  const land1 = span.findIndex((f) => f.pressed[0] && !f.walking[0]);
  const land3 = span.findIndex((f) => f.pressed[2] && !f.walking[2]);
  // While Trail 3 walks after Trail 1 has landed, the camera stays on Trail 3.
  const between = land1 >= 0 && land3 > land1 ? span.slice(land1, land3) : [];
  const f3 = span[Math.max(0, land1 - 1)]?.focus ?? null;
  const dropped = between.filter((f) => JSON.stringify(f.focus) !== JSON.stringify(f3)).length;
  // The mark stays gone from the tap until Trail 3's release (travel after its landing).
  const goneUntil = land3 + Math.floor(T.motion.ms.travel / STEP);
  const early = span.slice(0, Math.min(goneUntil, span.length)).filter((f) => f.op > 0).length;
  const bad = visibleOverlaps(frames);
  console.log(`T-HERO-YIELD first lands first: land1=${land1} land3=${land3} focus3=${JSON.stringify(f3)} framesBetween=${between.length} focusDropped=${dropped} markEarly=${early} overlaps=${bad.length} first=${JSON.stringify(bad.slice(0, 3))} lastOp=${frames[frames.length - 1].op}`);
  expect(land1).toBeGreaterThanOrEqual(0);
  expect(land3).toBeGreaterThan(land1);
  expect(between.length).toBeGreaterThan(0);
  expect(f3).not.toBeNull();
  // The focus held is Trail 3's, not Trail 1's.
  expect(f1).not.toBeNull();
  expect(f3).not.toEqual(f1);
  expect(dropped).toBe(0);
  expect(early).toBe(0);
  expect(bad).toEqual([]);
  expectHome(frames);
  await page.context().close();
});
