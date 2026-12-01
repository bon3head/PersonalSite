// L59 (BUG-LEDGER, optimization pass round 2): the page-load list never
// replaces a receipt's fresh list. The page-load read (readShared, started
// when the pins layer mounts) and a receipt's fresh read (readSnapshot) are
// two fetches of the same file that can land in either order. Property:
// for every pair of delays, once both have landed the pins describe the
// fresh list. The first fix (87c2b35) kept the
// fresh list only when the page-load list came from the committed empty
// file (source none); a page-load list that a pull wrote (source github,
// as every production build has) still overwrote it when it landed last.
// Observer: the shared pin keys after Show on field. The sheet's own copy
// of the list is not observable from a receipt (its count shows only in
// the write and done stages, which a receipt never reaches without a
// remount, and a remount re-reads the fresh list); see BUG-LEDGER L59. Runs on the preview build.
import { expect, test, type Browser, type BrowserContext } from '@playwright/test';
import { C } from '../src/copy';

const PREVIEW = 'http://localhost:4173';
type Mark = { id: number; name: string; line: string; seed: number; at: string };
const snap = (marks: Mark[]) => ({ v: 1, source: 'github', count: marks.length, marks });
const ADA: Mark = { id: 17, name: 'Ada', line: 'From the map', seed: 0x2a2a2a2a, at: '2026-11-20T00:00:00.000Z' };
const newer = (n: number, from = 100): Mark[] =>
  Array.from({ length: n }, (_, i) => ({ id: from + i, name: `N${i + 1}`, line: '', seed: 1000 + from + i, at: `2026-11-${String(30 - i).padStart(2, '0')}T00:00:00.000Z` }));

// Page-load list: two marks (an older deploy). Fresh list: Ada plus four.
const PAGE_LOAD = snap(newer(2, 500));
const FRESH = snap([ADA, ...newer(4)]);
const ORDERS: Array<[number, number]> = [
  [0, 0],
  [0, 1500],
  [1500, 0],
  [4000, 300],
];

function phone(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
}

for (const [loadMs, freshMs] of ORDERS) {
  test(`P-RACE-1 page-load list after ${loadMs} ms, fresh list after ${freshMs} ms: the fresh list stands on the field`, async ({ browser }) => {
    test.setTimeout(180000);
    const ctx = await phone(browser);
    const page = await ctx.newPage();
    let n = 0;
    await page.route('**/guestbook.json', async (r) => {
      // The pins layer reads first, at mount; every later read is a receipt's.
      const first = n++ === 0;
      await new Promise((res) => setTimeout(res, first ? loadMs : freshMs));
      return r.fulfill({ json: first ? PAGE_LOAD : FRESH });
    });
    await page.goto(PREVIEW + '/leaflink?mark=17#guestbook', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => (window as unknown as { __lanefield?: { ready?: unknown } }).__lanefield?.ready, null, { timeout: 120000 });
    await expect(page.locator('.jp-gb-done')).toHaveText('Ada', { timeout: 60000 });
    // Both reads have landed after the longer delay.
    await page.waitForTimeout(Math.max(loadMs, freshMs) + 1000);
    expect(n).toBeGreaterThanOrEqual(2);
    // The field shows the fresh list: the revealed mark is pinned first
    // among the shared pins, and no mark only the stale list holds is pinned.
    await page.click(`text=${C['C-GB-SHOW']}`);
    await expect(page.locator('.jp-pins [data-pin-key="mark:17"][data-placed="true"]')).toHaveCount(1, { timeout: 60000 });
    const keys = await page.$$eval('.jp-pins [data-pin-key^="mark:"]', (els) => els.map((e) => e.getAttribute('data-pin-key')));
    expect(keys).toEqual(['mark:17', 'mark:100', 'mark:101', 'mark:102', 'mark:103']);
    await ctx.close();
  });
}
