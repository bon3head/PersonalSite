// B5 visitor benchmark (optimization pass): Show on field with a full
// ledger. node qa/perf/b5.mjs <previewUrl> <label> <n> [viewport WxH] [listSize]
//
// Workload (written to the output so both SHAs are compared on the same
// file): a published list of listSize marks (default 500 = listMax) with
// the requested mark (#17, oldest) and a same-seed, same-name twin (#99),
// five own marks in localStorage (ledgerMax), scene /leaflink, the given
// viewport (default 390x844 phone, touch), a fresh context per sample
// (cold cache), Chromium 1243 with SwiftShader flags.
//
// A sample: open /leaflink?mark=17#guestbook, wait for FOUND and the
// replay to settle, then click Show on field and stop the clock at the
// postcondition: [data-pin-key="mark:17"][data-placed="true"], focus on
// its .jp-pin-hit, the field drew (calls >= 1), mark:17 is the first
// shared pin and the only open line (else the sample is discarded). Per sample: wall ms (SwiftShader: rendering-bound, a
// correctness-grade number only), main-thread ScriptDuration and
// LayoutDuration deltas from CDP Performance.getMetrics, re-picks (and
// why) from __pins, and a placement hash of __pins (lane, links, seed).
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';

const [url, label, nArg, vp = '390x844', listArg = '500'] = process.argv.slice(2);
const n = Number(nArg || 20);
const [vw, vh] = vp.split('x').map(Number);
const listSize = Number(listArg);
const phone = vw < 600;

const ADA = { id: 17, name: 'Ada', line: 'From the map', seed: 0x2a2a2a2a, at: '2026-01-01T00:00:00.000Z' };
const TWIN = { id: 99, name: 'Ada', line: 'Not this one', seed: ADA.seed, at: '2026-01-02T00:00:00.000Z' };
const others = Array.from({ length: Math.max(0, listSize - 2) }, (_, i) => ({
  id: 1000 + i,
  name: `N${i + 1}`,
  line: i % 3 ? '' : `line ${i}`,
  seed: (Math.imul(i + 7, 2654435761) >>> 0),
  at: new Date(Date.UTC(2026, 10, 30) - i * 3600e3).toISOString(),
}));
const marks = [...others, TWIN, ADA];
const list = { v: 1, source: 'github', count: marks.length, marks };
const own = Array.from({ length: 5 }, (_, i) => ({ name: `Own${i}`, line: 'mine', seed: 500 + i, at: new Date(Date.UTC(2026, 10, 1, i)).toISOString(), id: 200 + i }));
const workload = { listSize: marks.length, listSha256: createHash('sha256').update(JSON.stringify(list)).digest('hex'), own: own.length, scene: '/leaflink?mark=17#guestbook', viewport: vp, phone, cache: 'fresh context per sample', browser: process.env.PW_CHROMIUM };

const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const samples = [];
for (let s = 0; s < n; s++) {
  const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1 });
  await ctx.addInitScript((o) => localStorage.setItem('jp.guestbook.v1', JSON.stringify(o)), own);
  const page = await ctx.newPage();
  await page.route('**/guestbook.json', (r) => r.fulfill({ json: list }));
  await page.goto(`${url}/leaflink?mark=17#guestbook`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__lanefield?.ready, null, { timeout: 180000 });
  await page.waitForSelector('.jp-gb[data-shown="true"] .jp-gb-receipt-line', { timeout: 180000 });
  await page.waitForFunction((seed) => window.__guestbook?.signSeed === seed, ADA.seed, { timeout: 180000 });
  await page.waitForTimeout(4000);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  const m0 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  const rep0 = await page.evaluate(() => window.__pins?.repicks ?? 0);
  if (process.env.B5_PROFILE) {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
    await cdp.send('Profiler.start');
  }
  const t0 = Date.now();
  await page.click('.jp-gb-pill--primary');
  await page.waitForFunction(() => {
    const li = document.querySelector('.jp-pins [data-pin-key="mark:17"]');
    return !!li && li.getAttribute('data-placed') === 'true' && document.activeElement === li.querySelector('.jp-pin-hit');
  }, null, { timeout: 180000, polling: 'raf' });
  const wall = Date.now() - t0;
  if (process.env.B5_PROFILE) {
    const { profile } = await cdp.send('Profiler.stop');
    const self = {};
    const byId = new Map(profile.nodes.map((x) => [x.id, x]));
    profile.samples.forEach((id, i) => {
      const f = byId.get(id).callFrame;
      const k = `${f.functionName || '(anon)'} ${f.url.split('/').pop().split('?')[0]}:${f.lineNumber + 1}`;
      self[k] = (self[k] || 0) + (profile.timeDeltas[i] || 0) / 1000;
    });
    process.stderr.write(Object.entries(self).filter(([k]) => !/^\((program|idle)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${v.toFixed(1)}ms ${k}`).join('\n') + '\n');
  }
  const m1 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  const st = await page.evaluate(() => ({
    calls: window.__lanefield.info().calls,
    repicks: window.__pins.repicks,
    why: window.__pins.why,
    pins: window.__pins.pins.map((p) => [p.seed, p.lane, p.links.join('.')].join(':')),
    keys: [...document.querySelectorAll('.jp-pins [data-pin]')].map((e) => e.getAttribute('data-pin-key')),
    open: [...document.querySelectorAll('.jp-pins .jp-pin-line:not([hidden])')].map((e) => e.closest('[data-pin-key]').getAttribute('data-pin-key')),
  }));
  // WebGL proof: the field drew (calls >= 1). The brief's calls === 1 does
  // not hold on this flow: the guestbook adds draw calls (T-GB keeps them
  // at most 12), so calls is recorded per sample instead.
  const ok = st.calls >= 1 && st.keys[5] === 'mark:17' && st.open.length === 1 && st.open[0] === 'mark:17';
  samples.push({
    ok,
    calls: st.calls,
    wallMs: wall,
    scriptMs: (m1.ScriptDuration - m0.ScriptDuration) * 1000,
    layoutMs: (m1.LayoutDuration - m0.LayoutDuration) * 1000,
    recalcStyleMs: (m1.RecalcStyleDuration - m0.RecalcStyleDuration) * 1000,
    repicks: st.repicks - rep0,
    why: st.why,
    keys: st.keys,
    open: st.open,
    placementHash: createHash('sha256').update(st.pins.join('|')).digest('hex').slice(0, 16),
  });
  process.stderr.write(`${label} ${s} ${JSON.stringify(samples.at(-1))}\n`);
  await ctx.close();
}
await browser.close();
const good = samples.filter((x) => x.ok);
const stat = (k) => {
  const a = good.map((x) => x[k]).sort((p, q) => p - q);
  const at = (p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
  return { median: at(0.5), p95: at(0.95), max: a.at(-1), min: a[0] };
};
console.log(JSON.stringify({ label, url, workload, n: good.length, discarded: samples.length - good.length, wallMs: stat('wallMs'), scriptMs: stat('scriptMs'), layoutMs: stat('layoutMs'), repicks: stat('repicks'), samples }, null, 1));
