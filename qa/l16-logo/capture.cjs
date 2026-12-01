// L16 before/after capture at 390x844 (DPR 2): walk Trail 1, 2, then shoot Trail 3 at 150, 400, 700 ms and after its claim.
// node qa/l16-logo/capture.cjs <dev server url> <tag> <out dir>
const { chromium } = require('playwright');
const [url, tag, out] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const p = await c.newPage();
  await p.goto(url + '/sidequests', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.__lanefield && window.__lanefield.ready === true, null, { timeout: 120000 });
  await p.waitForTimeout(1500);
  const walk = async (name) => {
    for (let i = 0; i < 30; i++) { const f = await p.evaluate(() => document.activeElement && document.activeElement.getAttribute('aria-label')); if (f === name) break; await p.keyboard.press('Tab'); }
    await p.keyboard.press('Enter');
  };
  const claimed = (name) => p.waitForFunction((n) => { const el = [...document.querySelectorAll('button[aria-pressed]')].find((x) => x.getAttribute('aria-label') === n); return el && el.getAttribute('aria-pressed') === 'true'; }, name, { timeout: 180000 });
  const probe = () => p.evaluate(() => { const r = (el) => { if (!el) return null; const q = el.getBoundingClientRect(); return [q.left, q.top, q.right, q.bottom].map(Math.round); }; const h = document.querySelector('[data-brand-mark]'); return { hero: r(h), op: h ? getComputedStyle(h).opacity : null, twins: [...document.querySelectorAll('button[aria-pressed]')].map((x) => [x.getAttribute('aria-label'), r(x)]) }; });
  await walk('Trail 1'); await claimed('Trail 1');
  await walk('Trail 2'); await claimed('Trail 2');
  await walk('Trail 3');
  const t0 = Date.now(); const log = [];
  for (const ms of [150, 400, 700]) { await p.waitForTimeout(Math.max(0, ms - (Date.now() - t0))); log.push({ ms, ...(await probe()) }); await p.screenshot({ path: `${out}/${tag}-trail3-${ms}ms.png` }); }
  await claimed('Trail 3'); await p.waitForTimeout(400); log.push({ ms: 'claimed+400', ...(await probe()) }); await p.screenshot({ path: `${out}/${tag}-trail3-claimed.png` });
  console.log(JSON.stringify(log));
  await b.close();
})();
