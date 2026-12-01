// node bench.mjs <port> <label> [query...]
import { chromium } from '@playwright/test';
const [port, label, ...qs] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const res = [];
for (const q of qs) {
  await page.goto(`http://localhost:${port}/qa/perf/bench.html?${q}`);
  const r = await page.evaluate(() => window.__bench);
  const s = [...r.times].sort((a, b) => a - b);
  const n = [...r.nearest].sort((a, b) => a - b);
  const pct = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
  res.push({ label, q, n: s.length, median: pct(s, 0.5), p90: pct(s, 0.9), max: s.at(-1), min: s[0], nearestMedian: pct(n, 0.5), nearestP90: pct(n, 0.9), hash: r.hash, reps: r.reps, buildMedian: r.build ? [...r.build].sort((a, b) => a - b)[Math.floor(r.build.length / 2)] : null, buildMax: r.build ? Math.max(...r.build) : null });
}
console.log(JSON.stringify(res, null, 1));
await browser.close();
