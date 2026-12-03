// L16 phone-width recording (390x844, DPR 2) on a paused page clock.
// node qa/l16-logo/record.cjs <dev server url> <tag> <out dir> <walk|retap>
//   walk   Trails 1 and 2 walked unrecorded, then Trail 3 recorded from tap to settle.
//   retap  the same, and 20 frames (320 ms) after the Trail 3 tap a touch on the Trail 1 marker.
// Each frame advances the page clock 16 ms and is shot once, so the frames
// play back at page speed (about 60 fps, 1x) whatever the cloud GPU costs.
// The overlay (pointer-events: none, drawn after the frame is sampled)
// outlines the mark's box: red when a marker touches it while the mark has
// any opacity, grey otherwise. It is drawn only on the shot, never sampled.
const { chromium } = require('playwright');
const fs = require('fs');
const [url, tag, out, mode] = process.argv.slice(2);
const STEP = 16; // lit-ok: test frame
(async () => {
  const b = await chromium.launch({ executablePath: process.env.PW_CHROMIUM, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const p = await c.newPage();
  await p.clock.install({ time: new Date('2026-12-02T12:00:00Z') });
  await p.goto(url + '/sidequests');
  await p.clock.pauseAt(new Date('2026-12-02T12:01:00Z'));
  for (let i = 0; i < 600; i++) {
    await p.clock.runFor(50);
    if (await p.evaluate(() => Boolean(window.__lanefield && window.__lanefield.ready && window.__brandPrefetched && document.querySelector('[data-twin="2"]')))) break;
  }
  for (let i = 0; i < 100; i++) await p.clock.runFor(STEP);
  const sample = () => p.evaluate(() => {
    const r = (el) => { const q = el.getBoundingClientRect(); return [q.left, q.top, q.right, q.bottom]; };
    const h = document.querySelector('[data-brand-mark]');
    const btns = [...document.querySelectorAll('[data-twin]')];
    const sq = window.__sceneControllers.get('sidequests');
    return { hero: h ? r(h) : null, op: h ? Number(getComputedStyle(h).opacity) : 0, twins: btns.map(r), pressed: btns.map((x) => x.getAttribute('aria-pressed') === 'true'), walking: btns.map((_, i) => sq.walking(i)) };
  });
  const touches = (a, q) => a[0] < q[2] && q[0] < a[2] && a[1] < q[3] && q[1] < a[3];
  const press = async (name) => {
    for (let i = 0; i < 30; i++) { if ((await p.evaluate(() => document.activeElement && document.activeElement.getAttribute('aria-label'))) === name) break; await p.keyboard.press('Tab'); }
    await p.keyboard.press('Enter');
  };
  const settle = async (n, onFrame) => {
    let doneAt = -1;
    for (let ms = 0; ms < 60000; ms += STEP) {
      await p.clock.runFor(STEP);
      const f = await sample();
      if (onFrame) await onFrame(f, ms);
      if (doneAt < 0 && f.pressed[n - 1] && !f.walking.some(Boolean)) doneAt = ms;
      if (doneAt >= 0 && ms - doneAt >= 2300) return; // lit-ok: test settle (claim, camera home, mark back)
    }
  };
  await press('Trail 1'); await settle(1);
  await press('Trail 2'); await settle(2);
  fs.mkdirSync(`${out}/${tag}-${mode}`, { recursive: true });
  let k = 0; const log = [];
  const shoot = async (f, ms, note) => {
    const bad = !!f.hero && f.op > 0 && f.twins.some((t) => touches(f.hero, t));
    await p.evaluate(({ f, bad, ms, note, tag }) => {
      let o = document.getElementById('__rec');
      if (!o) { o = document.createElement('div'); o.id = '__rec'; o.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;font:12px monospace;color:#fff'; document.body.appendChild(o); }
      const h = f.hero;
      o.innerHTML = (h ? `<div style="position:fixed;left:${h[0]}px;top:${h[1]}px;width:${h[2] - h[0]}px;height:${h[3] - h[1]}px;outline:2px ${bad ? 'solid #ff3b30' : 'dashed rgba(255,255,255,.35)'}"></div>` : '')
        + `<div style="position:fixed;left:8px;bottom:64px;background:rgba(0,0,0,.6);padding:2px 6px">${tag} +${ms} ms  mark opacity ${f.op.toFixed(2)}${bad ? '  OVERLAP' : ''}${note ? '  ' + note : ''}</div>`;
    }, { f, bad, ms, note, tag });
    await p.screenshot({ path: `${out}/${tag}-${mode}/f${String(k++).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 85 });
    log.push({ ms, op: f.op, bad });
  };
  await press('Trail 3');
  let note = 'tap Trail 3';
  let noteLeft = 30;
  await settle(3, async (f, ms) => {
    if (mode === 'retap' && ms === 20 * STEP) {
      const t = f.twins[0];
      await p.touchscreen.tap((t[0] + t[2]) / 2, (t[1] + t[3]) / 2);
      note = 'tap Trail 1'; noteLeft = 30;
    }
    await shoot(f, ms, noteLeft-- > 0 ? note : '');
  });
  await p.evaluate(() => document.getElementById('__rec')?.remove());
  fs.writeFileSync(`${out}/${tag}-${mode}.json`, JSON.stringify({ frames: log.length, overlapFrames: log.filter((x) => x.bad).length, firstOverlap: log.find((x) => x.bad) || null }));
  console.log(tag, mode, log.length, 'frames', log.filter((x) => x.bad).length, 'overlap');
  await b.close();
})();
