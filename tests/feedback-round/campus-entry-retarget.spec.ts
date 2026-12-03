// T-ENTRY-RETARGET (DESIGN 6.7a, 1.12.1): a second nav tap mid-flight
// never jumps the camera. Review of 1.12.0 found the dip applied twice on
// a retarget (pitch jumped 11 to 13 degrees in one frame, LeafLink to
// SideQuests, then a tap at 352 ms). Page time is a paused clock stepped
// 16 ms, so every frame is sampled. A frame step is compared with the
// worst step of the same trip with no retarget, plus one degree, for the
// retargets that stay between LeafLink and SideQuests (the dip's pair).
import { test, expect, type Browser, type Page } from '@playwright/test';
import { T } from '../../src/tokens.generated';

const DEV = process.env.JP_DEV ?? 'http://localhost:5173';
const STEP = 16;
const AT = 352; // lit-ok: test tap time, the review's case

async function open(browser: Browser, path: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.clock.install({ time: new Date('2026-12-03T12:00:00Z') });
  await page.goto(`${DEV}/${path}`);
  await page.clock.pauseAt(new Date('2026-12-03T12:01:00Z'));
  for (let i = 0; i < 600; i++) {
    await page.clock.runFor(50);
    if (await page.evaluate(() => Boolean(window.__lanefield?.ready))) break;
  }
  for (let i = 0; i < 100; i++) await page.clock.runFor(STEP);
  return page;
}

const pitch = (page: Page): Promise<number> => page.evaluate(() => window.__lanefield.camera.pitchDeg);

async function tap(page: Page, scene: string): Promise<void> {
  const r = await page.evaluate((s) => {
    const q = document.querySelector(`[data-scene="${s}"]`)!.getBoundingClientRect();
    return [q.left + q.width / 2, q.top + q.height / 2];
  }, scene);
  await page.touchscreen.tap(r[0], r[1]);
}

// Steps in degrees per frame from the first tap until well after settle.
async function trip(page: Page, to: string, retarget: string | null): Promise<{ steps: number[]; last: number }> {
  const steps: number[] = [];
  let prev = await pitch(page);
  await tap(page, to);
  const total = T.motion.ms.travel * 3 + T.motion.ms.medium * 2;
  for (let ms = 0; ms < total; ms += STEP) {
    if (retarget && ms === AT) await tap(page, retarget);
    await page.clock.runFor(STEP);
    const p = await pitch(page);
    steps.push(Math.abs(p - prev));
    prev = p;
  }
  return { steps, last: prev };
}

test('T-ENTRY-RETARGET: a second nav tap mid-flight does not jump the camera', async ({ browser }) => {
  test.setTimeout(600000);
  const base = await open(browser, 'leaflink');
  const rest = await pitch(base);
  const clean = await trip(base, 'sidequests', null);
  const worst = Math.max(...clean.steps);
  await base.context().close();
  for (const second of ['leaflink', 'server', 'sidequests']) {
    const page = await open(browser, 'leaflink');
    const r = await trip(page, 'sidequests', second);
    const big = Math.max(...r.steps);
    console.log(`T-ENTRY-RETARGET leaflink>sidequests@${AT}>${second}: worstStep=${big.toFixed(2)} cleanWorst=${worst.toFixed(2)} last=${r.last.toFixed(2)} leaflinkRest=${rest.toFixed(2)}`);
    // A retarget to the server swings the camera from about -50 to about
    // -18 degrees on the travel curve itself: the base without the entry
    // steps 3.04 degrees there (2026-12-03), so that leg is logged, not
    // held to the LeafLink and SideQuests bound.
    if (second !== 'server') expect(big).toBeLessThan(worst + 1);
    if (second === 'leaflink') expect(Math.abs(r.last - rest)).toBeLessThan(0.5);
    await page.context().close();
  }
});
