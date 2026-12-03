// L46 (BUG-LEDGER, optimization pass round 2): hydration with stored marks.
// The ledger once seeded PinsLayer's first render from localStorage, so a
// browser holding marks rendered pins the prerendered HTML did not have
// (React 418, 76f6bb5). Property: for every prerendered path and every
// stored ledger (none, one mark, ledgerMax marks, unreadable JSON), loading
// the served file reports no console error and no page error. Paths end in
// a slash (or name the file) so the static server serves the route's own
// prerendered HTML: vite preview answers a bare /leaflink with index.html
// (the server scene), which is a mismatch by construction and not what
// this checks (BUG-LEDGER L46b).
// Runs against the build in dist (npm run build before the suite).
import { expect, test } from '@playwright/test';

const PREVIEW = 'http://localhost:4173';
const KEY = 'jp.guestbook.v1';
const mark = (i: number): Record<string, unknown> => ({
  name: `Own${i}`,
  line: i % 2 ? 'from this browser' : '',
  seed: 900 + i,
  at: new Date(Date.UTC(2026, 10, 1, i)).toISOString(),
  ...(i % 2 ? { id: 300 + i } : {}),
});
const LEDGERS: Array<[string, string | null]> = [
  ['none', null],
  ['one mark', JSON.stringify([mark(1)])],
  ['five marks', JSON.stringify([0, 1, 2, 3, 4].map(mark))],
  ['unreadable', '{not json'],
];
const PATHS = ['/', '/leaflink/', '/sidequests/', '/404.html'];

for (const [label, stored] of LEDGERS) {
  test(`T-HYD-1 prerendered paths hydrate without errors, ledger: ${label}`, async ({ browser }) => {
    test.setTimeout(240000);
    const failures: string[] = [];
    for (const path of PATHS) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      if (stored !== null) await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [KEY, stored]);
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto(PREVIEW + path, { waitUntil: 'load' });
      await page.waitForFunction(() => (window as unknown as { __lanefield?: { ready?: unknown } }).__lanefield?.ready, null, { timeout: 120000 });
      await page.waitForTimeout(1000);
      for (const e of errors) failures.push(`${path}: ${e.slice(0, 200)}`);
      await ctx.close();
    }
    expect(failures, failures.join('\n')).toEqual([]);
  });
}
