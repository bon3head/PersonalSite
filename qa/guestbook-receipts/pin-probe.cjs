const { chromium } = require('/home/user/PersonalSite/node_modules/playwright');
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
  for (let run = 0; run < 2; run++) {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p = await c.newPage();
  await p.goto('' + (process.argv[3]||'http://localhost:4173') + '/leaflink', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.__lanefield?.ready, null, { timeout: 120000 });
  await p.evaluate(() => { location.hash = '#guestbook'; });
  await p.waitForSelector('.jp-gb[data-shown="true"]');
  await p.waitForFunction(() => document.activeElement?.classList.contains('jp-gb-input--name'));
  await p.keyboard.type('Ada'); await p.keyboard.press('Enter'); await p.keyboard.type('hi from the map');
  await p.click('.jp-gb-pill--primary');
  await p.waitForSelector('.jp-gb-done', { timeout: 120000 });
  await p.keyboard.press('Escape');
  await p.waitForSelector('.jp-gb', { state: 'detached', timeout: 60000 });
  for (let i = 0; i < 12; i++) {
    await p.waitForTimeout(2500);
    console.log(run, i, JSON.stringify(await p.evaluate(() => {
      const el = document.querySelector('.jp-pins [data-pin]'); if (!el) return null;
      const d = el.querySelector('.jp-pin-dot').getBoundingClientRect(); const l = el.querySelector('.jp-pin-label').getBoundingClientRect();
      const k = document.querySelector('.jp-keymap').getBoundingClientRect().top; const P = window.__pins;
      return { dot: [d.left, d.top, d.bottom].map(Math.round), labR: Math.round(l.right), labL: Math.round(l.left), w: innerWidth, k: Math.round(k), rep: P.repicks, why: P.why, flip: el.getAttribute('data-flip') ?? el.className };
    })));
  }
  await p.screenshot({ path: `${process.argv[2]}/p10-${run}.png` });
  await c.close();
  }
  await b.close();
})();
