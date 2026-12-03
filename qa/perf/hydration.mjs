// Hydration check (round 2, L46/L46b): load each prerendered path of the
// production build and print console errors and page errors.
// node qa/perf/hydration.mjs <url> [storage: none|marks] [paths...]
import { chromium } from '@playwright/test';
const [url, storage = 'none', ...paths] = process.argv.slice(2);
const P = paths.length ? paths : ['/', '/leaflink', '/sidequests', '/nope'];
const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
for (const vp of [[390, 844], [1440, 900]]) for (const p of P) {
  const ctx = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, isMobile: vp[0] < 600, hasTouch: vp[0] < 600 });
  if (storage === 'marks') await ctx.addInitScript(() => localStorage.setItem('jp.guestbook.v1', JSON.stringify([{ name: 'Ada', line: 'hi', seed: 7, at: '2026-11-01T00:00:00.000Z', id: 3 }])));
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String(e.message).slice(0, 300)));
  await page.goto(url + p, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__lanefield?.ready, null, { timeout: 120000 }).catch(() => errs.push('no lanefield ready'));
  await page.waitForTimeout(1500);
  if (errs.length) bad++;
  console.log(JSON.stringify({ path: p, vp: vp.join('x'), storage, errors: errs }));
  await ctx.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
