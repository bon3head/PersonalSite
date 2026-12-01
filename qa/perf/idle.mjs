// Steady-state main-thread cost per frame at rest (optimization pass round 2).
// node qa/perf/idle.mjs <url> <path> [WxH] [seconds]
import { chromium } from '@playwright/test';
const [url, path = '/', vp = '390x844', secs = '5'] = process.argv.slice(2);
const [vw, vh] = vp.split('x').map(Number); const phone = vw < 600;
const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1 });
const page = await ctx.newPage();
await page.goto(url + path, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__lanefield?.ready, null, { timeout: 180000 });
await page.waitForTimeout(6000);
const cdp = await ctx.newCDPSession(page);
await cdp.send('Performance.enable');
const get = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
await page.evaluate(() => { window.__fc = 0; const f = () => { window.__fc++; requestAnimationFrame(f); }; requestAnimationFrame(f); });
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 100 }); await cdp.send('Profiler.start');
const m0 = await get(); const f0 = await page.evaluate(() => window.__fc);
await page.waitForTimeout(Number(secs) * 1000);
const m1 = await get(); const f1 = await page.evaluate(() => window.__fc);
const { profile } = await cdp.send('Profiler.stop');
const self = {}; const byId = new Map(profile.nodes.map((x) => [x.id, x]));
profile.samples.forEach((id, i) => { const f = byId.get(id).callFrame; const k = `${f.functionName || '(anon)'} ${f.url.split('/').pop().split('?')[0]}:${f.lineNumber + 1}`; self[k] = (self[k] || 0) + (profile.timeDeltas[i] || 0) / 1000; });
const frames = f1 - f0;
console.log(JSON.stringify({ path, vp, frames, scriptMsPerFrame: +((m1.ScriptDuration - m0.ScriptDuration) * 1000 / frames).toFixed(3), taskMsPerFrame: +((m1.TaskDuration - m0.TaskDuration) * 1000 / frames).toFixed(3) }));
console.log(Object.entries(self).filter(([k]) => !/^\((program|idle)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${(v / frames).toFixed(3)}ms/f ${k}`).join('\n'));
await browser.close();
