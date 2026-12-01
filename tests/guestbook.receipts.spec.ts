// Mark receipts (DESIGN 6.14 Receipts, 1.11.0; S09 1.9.0 C-GB-*).
// T-GBR-1..4 run the function, the build pull and the redeploy workflow
// in Node with GitHub and the Deploy Hook faked. T-GBR-5..14 run the
// sheet, the receipt and the pins with the network routed to fixtures:
// no production credential, no live call. Screenshots land in
// qa/guestbook-receipts/ (390px).
import { expect, test, type Browser, type BrowserContext, type Page, type Route } from '@playwright/test';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { G } from '../api/_guestbook.generated.js';
import { handle } from '../api/sign.js';
import { marksFromIssues } from '../tools/pull-guestbook.mjs';
import { C } from '../src/copy';
import { T } from '../src/tokens.generated';

const DEV = 'http://localhost:5173';
const PREVIEW = 'http://localhost:4173';
const HOST = 'site.test';
const SHOTS = join(process.cwd(), 'qa', 'guestbook-receipts');
const KEY = T.guestbook.storageKey;
mkdirSync(SHOTS, { recursive: true });

test.describe.configure({ mode: 'serial' });

// ---------- Node: function, pull, workflow ----------

interface Fake {
  issues: Array<Record<string, unknown>>;
  next: number;
  createAnswer?: (n: number) => Response;
  listDelay?: number;
}

function fakeGitHub(f: Fake): () => void {
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (new Headers(init?.headers).get('authorization') !== 'Bearer tok') return new Response('{}', { status: 401 });
    if ((init?.method ?? 'GET') === 'GET') {
      const snapshot = [...f.issues];
      if (f.listDelay) await new Promise((r) => setTimeout(r, f.listDelay));
      return Response.json(snapshot);
    }
    const body = JSON.parse(String(init?.body));
    const n = f.next++;
    f.issues.unshift({ number: n, created_at: new Date().toISOString(), user: { login: 'bon3head' }, body: body.body, title: body.title });
    return f.createAnswer ? f.createAnswer(n) : Response.json({ number: n }, { status: 201 });
  }) as typeof fetch;
  return () => {
    globalThis.fetch = real;
  };
}

function req(body: unknown, ip = '203.0.113.7'): Request {
  return new Request(`https://${HOST}/api/sign`, {
    method: 'POST',
    headers: { host: HOST, origin: `https://${HOST}`, 'content-type': 'application/json', 'x-vercel-forwarded-for': ip },
    body: JSON.stringify(body),
  });
}

const good = { name: 'Ada', line: 'was here', seed: 42, at: '2026-12-01T00:00:00.000Z', hp: '', fillMs: 5000 };

function withEnv<T>(fn: () => Promise<T>): Promise<T> {
  process.env.GUESTBOOK_TOKEN = 'tok';
  process.env.GUESTBOOK_SALT = 'salt';
  process.env.GUESTBOOK_REPO = 'bon3head/PersonalSite';
  const realLog = console.log;
  console.log = () => {};
  return fn().finally(() => {
    console.log = realLog;
    delete process.env.GUESTBOOK_TOKEN;
    delete process.env.GUESTBOOK_SALT;
    delete process.env.GUESTBOOK_REPO;
  });
}

test('T-GBR-1 a 201 carries the issue number only when GitHub gave one; the trap never does', async () => {
  await withEnv(async () => {
    const f: Fake = { issues: [], next: 17 };
    const restore = fakeGitHub(f);
    try {
      const ok = await handle(req(good));
      expect(ok.status).toBe(201);
      expect(await ok.json()).toEqual({ ok: true, where: 'shared', id: 17 });
      // Filed, but the create answer is unreadable: 201 with no id.
      f.createAnswer = () => new Response('not json', { status: 201 });
      const blind = await handle(req(good, '198.51.100.9'));
      expect(blind.status).toBe(201);
      expect(await blind.json()).toEqual({ ok: true, where: 'shared' });
      f.createAnswer = () => Response.json({ number: -3 }, { status: 201 });
      expect(await (await handle(req(good, '198.51.100.10'))).json()).toEqual({ ok: true, where: 'shared' });
      // Honeypot: answers as filed, with no number, files nothing.
      const before = f.issues.length;
      const trap = await handle(req({ ...good, hp: 'x' }, '198.51.100.11'));
      expect(trap.status).toBe(202);
      expect(await trap.json()).toEqual({ ok: true, where: 'shared' });
      expect(f.issues.length).toBe(before);
    } finally {
      restore();
    }
  });
});

test('T-GBR-2 the 31st sequential mark of the day is refused; overlapping ones can both pass (best effort, G08)', async () => {
  await withEnv(async () => {
    const f: Fake = { issues: [], next: 1 };
    const restore = fakeGitHub(f);
    try {
      // 30 marks from 10 visitors, 3 each: all filed.
      for (let i = 0; i < G.globalPerDay; i++) {
        const r = await handle(req(good, `198.51.100.${Math.floor(i / G.perVisitorPerDay) + 1}`));
        expect(r.status, `mark ${i + 1}`).toBe(201);
      }
      const r31 = await handle(req(good, '192.0.2.200'));
      expect(r31.status).toBe(429);
      expect(await r31.json()).toEqual({ ok: false, reason: 'limit' });
      // Overlap: with 29 filed, two requests that both read the list
      // before either files both pass. The cap is best effort (G08).
      f.issues = f.issues.slice(1);
      f.listDelay = 50;
      const [a, b] = await Promise.all([handle(req(good, '192.0.2.201')), handle(req(good, '192.0.2.202'))]);
      expect([a.status, b.status]).toEqual([201, 201]);
      expect(f.issues.length).toBe(G.globalPerDay + 1);
    } finally {
      restore();
    }
  });
});

const issue = (n: number, name: string, seed: number, day: number, line = '') => ({
  number: n,
  created_at: new Date(Date.UTC(2026, 0, 1) + day * 60000).toISOString(),
  body: `<!-- guestbook:v1 ${JSON.stringify({ name, line, seed, at: '1999-01-01T00:00:00Z' })} -->`,
});

test('T-GBR-3 the pull keys marks by issue number: duplicate seeds both list, 500 fit, the 501st oldest falls out', () => {
  const dup = marksFromIssues([issue(5, 'Bea', 99, 5), issue(4, 'Cy', 99, 4), issue(4, 'Cy again', 7, 3), { number: 0, ...issue(0, 'Zero', 1, 1) }]);
  expect(dup.source).toBe('github');
  expect(dup.marks.map((m: { id: number; name: string }) => [m.id, m.name])).toEqual([
    [5, 'Bea'],
    [4, 'Cy'],
  ]);
  const many = (n: number) => Array.from({ length: n }, (_, i) => issue(n - i, `M${n - i}`, n - i, n - i));
  const at500 = marksFromIssues(many(G.listMax));
  expect(at500.count).toBe(G.listMax);
  expect(at500.marks.at(-1).id).toBe(1);
  const at501 = marksFromIssues(many(G.listMax + 1));
  expect(at501.count).toBe(G.listMax);
  expect(at501.marks.some((m: { id: number }) => m.id === 1)).toBe(false);
  expect(at501.marks[0].id).toBe(G.listMax + 1);
  // The committed file says it was not written by a pull.
  const committed = JSON.parse(readFileSync(join(process.cwd(), 'public', 'guestbook.json'), 'utf8'));
  expect(committed).toEqual({ v: 1, source: 'none', count: 0, marks: [] });
});

// The workflow's run steps, cut out of the YAML by indentation (no YAML
// dependency), run in bash with the hook pointed at a local fixture.
function workflowSteps(): { text: string; steps: Record<string, string> } {
  const text = readFileSync(join(process.cwd(), '.github', 'workflows', 'guestbook-deploy.yml'), 'utf8');
  const steps: Record<string, string> = {};
  const re = /- name: (.+)\n(?:\s+env:\n(?:\s+\w+: .+\n)+)?\s+run: (\|\n((?:\s{10}.*\n|\n)+)|(.+)\n)/g;
  for (const m of text.matchAll(re)) {
    steps[m[1].trim()] = m[3] ? m[3].replace(/^ {10}/gm, '') : m[4];
  }
  return { text, steps };
}

test('T-GBR-4 the redeploy workflow fails without the hook, scopes its debounce to the deploy job, and records the hook answer', async () => {
  const { text, steps } = workflowSteps();
  // Concurrency lives under the job (after its if), not at the top.
  const top = text.split('\njobs:')[0];
  expect(top).not.toMatch(/^concurrency:/m);
  expect(text).toMatch(/\n  deploy:\n    if: [^\n]+\n(?:    #[^\n]*\n)*    concurrency:\n      group: guestbook-deploy\n      cancel-in-progress: true\n/);
  const check = steps['Check the Deploy Hook secret is set'];
  expect(check).toBeTruthy();
  let code = 0;
  let out = '';
  try {
    execFileSync('bash', ['-c', check], { env: { ...process.env, HOOK: '' }, stdio: 'pipe' });
  } catch (err) {
    code = (err as { status: number }).status;
    out = String((err as { stdout: Buffer }).stdout);
  }
  expect(code).toBe(1);
  expect(out).toContain('::error::VERCEL_GUESTBOOK_HOOK is not set');
  // With the hook set, the check passes and the call records the state.
  const hits: string[] = [];
  const server = createServer((r, res) => {
    hits.push(`${r.method} ${r.url}`);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ job: { id: 'fixture', state: 'PENDING', createdAt: 1 } }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const hook = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/integrations/deploy/fixture`;
  try {
    execFileSync('bash', ['-c', check], { env: { ...process.env, HOOK: hook } });
    const call = steps['Call the Vercel Deploy Hook'];
    const dir = test.info().outputPath('hook');
    mkdirSync(dir, { recursive: true });
    // Async: the fixture server answers from this same process.
    const { stdout: log } = await promisify(execFile)('bash', ['-c', call], {
      env: { ...process.env, HOOK: hook, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' },
      cwd: dir,
      timeout: 20000,
    });
    expect(log).toContain('deploy hook 200');
    expect(log).toContain('"state":"PENDING"');
    expect(hits).toEqual(['POST /v1/integrations/deploy/fixture']);
  } finally {
    server.close();
  }
});

// ---------- Browser: sheet, receipt, pins ----------

type Snap = { v: 1; source: 'github' | 'none'; count: number; marks: Array<{ id: number; name: string; line: string; seed: number; at: string }> };
const snap = (marks: Snap['marks'], source: Snap['source'] = 'github'): Snap => ({ v: 1, source, count: marks.length, marks });
const ADA = { id: 17, name: 'Ada', line: 'From the map', seed: 0x2a2a2a2a, at: '2026-11-20T00:00:00.000Z' };
const newer = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: 100 + i,
    name: `N${i + 1}`,
    line: '',
    seed: 1000 + i,
    at: `2026-11-${String(30 - i).padStart(2, '0')}T00:00:00.000Z`,
  }));

async function routeList(page: Page | BrowserContext, get: () => Snap | 'fail'): Promise<void> {
  await page.route('**/guestbook.json', (r) => {
    const s = get();
    return s === 'fail' ? r.fulfill({ status: 500, body: 'no' }) : r.fulfill({ json: s });
  });
}

async function openForm(page: Page): Promise<void> {
  await page.waitForSelector('.jp-keymap', { timeout: 60000 });
  await page.click('.jp-keymap button[aria-haspopup="dialog"] >> text=contact');
  await page.click('text=Leave a mark');
  await page.waitForSelector('.jp-gb[data-shown="true"]', { timeout: 60000 });
  await page.waitForFunction(() => document.activeElement?.classList.contains('jp-gb-input--name'), null, { timeout: 60000 });
}

async function sign(page: Page, name: string, line = ''): Promise<void> {
  await page.fill('.jp-gb-input--name', name);
  if (line) await page.fill('.jp-gb-input--line', line);
  // Past the function's minimum fill time is the function's business;
  // the routed answer stands in for it here.
  await page.click('.jp-gb-pill--primary');
  await page.waitForSelector('.jp-gb-done', { timeout: 60000 });
}

const ledger = (page: Page): Promise<Array<{ name: string; line: string; id?: number }>> =>
  page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '[]'), KEY);

async function phone(browser: Browser, opts: { reduced?: boolean } = {}): Promise<BrowserContext> {
  return browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    reducedMotion: opts.reduced ? 'reduce' : 'no-preference',
  });
}

test('T-GBR-5 waiting: sending, then filed with a link; the link reads absent until a fresh list holds the number, and a failed read says so', async ({ browser }) => {
  test.setTimeout(300000);
  const ctx = await phone(browser);
  const page = await ctx.newPage();
  let list: Snap | 'fail' = snap(newer(2));
  await routeList(page, () => list);
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/api/sign', async (r) => {
    await held;
    await r.fulfill({ status: 201, json: { ok: true, where: 'shared', id: 17 } });
  });
  await page.goto(DEV + '/leaflink?world=0', { waitUntil: 'domcontentloaded' });
  await openForm(page);
  // Disclosure sits above Lock in before anything is sent (G07).
  await expect(page.locator('.jp-gb-disclose')).toHaveText(C['C-GB-DISCLOSE']);
  await sign(page, 'Ada', 'From the map');
  await expect(page.locator('.jp-gb-note')).toHaveText(C['C-GB-SENDING']);
  await page.screenshot({ path: join(SHOTS, '01-waiting-sending-390.png') });
  release();
  await expect(page.locator('.jp-gb-note')).toContainText(C['C-GB-PUBLIC']);
  const link = page.locator('.jp-gb-note a.jp-gb-link');
  await expect(link).toHaveText(C['C-GB-LINK']);
  await expect(link).toHaveAttribute('href', '/leaflink?mark=17#guestbook');
  expect((await ledger(page))[0]).toMatchObject({ name: 'Ada', id: 17 });
  await page.screenshot({ path: join(SHOTS, '02-waiting-filed-390.png') });
  // The writer opens their own address before the build: absent, and
  // never their local text.
  // (world=0 keeps this page on the no-WebGL path.)
  await page.goto(DEV + '/leaflink?mark=17&world=0#guestbook', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.jp-gb[data-shown="true"]', { timeout: 60000 });
  const done = page.locator('.jp-gb-done');
  await expect(done).toHaveText(C['C-GB-ABSENT']);
  await expect(page.locator('.jp-gb')).not.toContainText('From the map');
  await page.screenshot({ path: join(SHOTS, '03-waiting-receipt-absent-390.png') });
  // Late build: the next list holds 17.
  list = snap([...newer(2), ADA]);
  await page.click(`text=${C['C-GB-CHECK']}`);
  await expect(done).toHaveText('Ada');
  await expect(page.locator('.jp-gb-receipt-line')).toHaveText('From the map');
  await expect(page.locator('.jp-gb-note')).toHaveText(C['C-GB-FOUND']);
  // The name is the visitor's words, never the status (judge finding 2).
  await expect(done).not.toHaveAttribute('role', 'status');
  await expect(page.locator('.jp-gb-receipt')).toHaveAttribute('role', 'status');
  // No field (world=0): no seed readout (judge finding 8).
  await expect(page.locator('.jp-gb-seed')).toHaveCount(0);
  // No field (world=0): same information, the control reads Close.
  await expect(page.locator('.jp-gb-pill--primary')).toHaveText(C['C-GB-CLOSE']);
  await page.screenshot({ path: join(SHOTS, '04-receipt-found-nowebgl-390.png') });
  // Failed read, then a list no pull wrote: both read as unread.
  list = 'fail';
  await page.click(`text=${C['C-GB-CHECK']}`);
  await expect(done).toHaveText(C['C-GB-READFAIL']);
  list = snap([ADA], 'none');
  await page.click(`text=${C['C-GB-CHECK']}`);
  await expect(done).toHaveText(C['C-GB-READFAIL']);
  await page.screenshot({ path: join(SHOTS, '05-receipt-readfail-390.png') });
  await ctx.close();
});

test('T-GBR-6 a late answer for an earlier attempt adds its number to that mark only, never to the newer note', async ({ browser }) => {
  test.setTimeout(300000);
  const ctx = await phone(browser);
  const page = await ctx.newPage();
  await routeList(page, () => snap([]));
  let first: () => void = () => {};
  const firstHeld = new Promise<void>((r) => (first = r));
  let calls = 0;
  await page.route('**/api/sign', async (r) => {
    calls++;
    if (calls === 1) {
      await firstHeld;
      await r.fulfill({ status: 201, json: { ok: true, where: 'shared', id: 5 } });
    } else {
      await r.fulfill({ status: 422, json: { ok: false, reason: 'held' } });
    }
  });
  await page.goto(DEV + '/leaflink?world=0', { waitUntil: 'domcontentloaded' });
  await openForm(page);
  await sign(page, 'First');
  await expect(page.locator('.jp-gb-note')).toHaveText(C['C-GB-SENDING']);
  await page.click(`text=${C['C-GB-AGAIN']}`);
  await page.waitForSelector('.jp-gb-input--name');
  await sign(page, 'Second');
  await expect(page.locator('.jp-gb-note')).toHaveText(C['C-GB-HELD']);
  first();
  await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k) ?? '[]').some((s: { id?: number }) => s.id === 5), KEY);
  await expect(page.locator('.jp-gb-note')).toHaveText(C['C-GB-HELD']);
  const l = await ledger(page);
  expect(l.map((s) => [s.name, s.id])).toEqual([
    ['Second', undefined],
    ['First', 5],
  ]);
  // The honeypot value and fill time were read at Lock in.
  await ctx.close();
});

const REJECTS: Array<[string, (r: Route) => Promise<void>, keyof typeof C, keyof typeof C]> = [
  ['held 422', (r) => r.fulfill({ status: 422, json: { ok: false, reason: 'held' } }), 'C-GB-HELD', 'C-GB-EDIT'],
  ['empty 422', (r) => r.fulfill({ status: 422, json: { ok: false, reason: 'empty' } }), 'C-GB-EMPTY', 'C-GB-EDIT'],
  ['daily cap 429', (r) => r.fulfill({ status: 429, json: { ok: false, reason: 'limit' } }), 'C-GB-LIMIT', 'C-GB-AGAIN'],
  ['firewall 429, not JSON', (r) => r.fulfill({ status: 429, contentType: 'text/plain', body: 'Too Many Requests' }), 'C-GB-BURST', 'C-GB-AGAIN'],
  ['503', (r) => r.fulfill({ status: 503, json: { ok: false, reason: 'offline' } }), 'C-GB-OFFLINE', 'C-GB-AGAIN'],
  ['network failure', (r) => r.abort('failed'), 'C-GB-OFFLINE', 'C-GB-AGAIN'],
  ['201 with no number', (r) => r.fulfill({ status: 201, json: { ok: true, where: 'shared' } }), 'C-GB-UNCONFIRMED', 'C-GB-AGAIN'],
  ['202 trap answer', (r) => r.fulfill({ status: 202, json: { ok: true, where: 'shared' } }), 'C-GB-UNCONFIRMED', 'C-GB-AGAIN'],
];

for (const [label, answer, note, control] of REJECTS) {
  test(`T-GBR-7 rejected through the form: ${label} reads ${note} with ${control}`, async ({ browser }) => {
    test.setTimeout(180000);
    const ctx = await phone(browser);
    const page = await ctx.newPage();
    await routeList(page, () => snap([]));
    const fills: number[] = [];
    page.on('request', (q) => {
      if (q.url().endsWith('/api/sign') && q.method() === 'POST') fills.push(Number(q.postDataJSON()?.fillMs));
    });
    await page.route('**/api/sign', answer);
    await page.goto(DEV + '/leaflink?world=0', { waitUntil: 'domcontentloaded' });
    await openForm(page);
    await sign(page, 'Ada', 'see example dot com');
    await expect(page.locator('.jp-gb-note')).toHaveText(C[note] as string);
    await expect(page.locator('.jp-gb-note a')).toHaveCount(0);
    await expect(page.locator('.jp-gb-pill--primary')).toHaveText(C[control] as string);
    if (label === 'held 422') await page.screenshot({ path: join(SHOTS, '06-rejected-held-390.png') });
    if (control === 'C-GB-EDIT') {
      // The writer reads the refusal for a while, then fixes it fast.
      await page.waitForTimeout(T.guestbook.shared.minFillMs);
      await page.click('.jp-gb-pill--primary');
      await expect(page.locator('.jp-gb-input--name')).toHaveValue('Ada');
      await expect(page.locator('.jp-gb-input--line')).toHaveValue('see example dot com');
      // The refused mark left the ledger: the retry leaves one pin.
      expect(await ledger(page)).toEqual([]);
      await page.unroute('**/api/sign');
      await page.route('**/api/sign', (r) => r.fulfill({ status: 201, json: { ok: true, where: 'shared', id: 9 } }));
      await page.fill('.jp-gb-input--line', 'was here');
      await page.click('.jp-gb-pill--primary');
      await expect(page.locator('.jp-gb-note')).toContainText(C['C-GB-PUBLIC']);
      expect((await ledger(page)).map((s) => [s.name, s.line, s.id])).toEqual([['Ada', 'was here', 9]]);
      // A quick fix is not a bot: the fill time runs from the first open (judge finding 4).
      expect(fills.length).toBe(2);
      expect(fills[1]).toBeGreaterThanOrEqual(fills[0] + T.guestbook.shared.minFillMs);
    } else {
      // Sign again clears both fields; the mark stays in this browser.
      expect((await ledger(page)).length).toBe(1);
      await page.click('.jp-gb-pill--primary');
      await expect(page.locator('.jp-gb-input--name')).toHaveValue('');
    }
    await ctx.close();
  });
}

test('T-GBR-8 storage denied: the done note says this browser kept no copy, and the address still arrives', async ({ browser }) => {
  test.setTimeout(180000);
  const ctx = await phone(browser);
  await ctx.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('denied', 'QuotaExceededError');
    };
  });
  const page = await ctx.newPage();
  await routeList(page, () => snap([]));
  await page.route('**/api/sign', (r) => r.fulfill({ status: 201, json: { ok: true, where: 'shared', id: 21 } }));
  await page.goto(DEV + '/leaflink?world=0', { waitUntil: 'domcontentloaded' });
  await openForm(page);
  await sign(page, 'Ada');
  await expect(page.locator('.jp-gb-note')).toContainText(C['C-GB-NOSTORE']);
  await expect(page.locator('.jp-gb-note a')).toHaveAttribute('href', '/leaflink?mark=21#guestbook');
  await ctx.close();
});

// Pins need the field: these run on the preview build with WebGL.
async function waitPins(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__lanefield?.ready, null, { timeout: 120000 });
}

test('T-GBR-9 reveal: Show on field puts the oldest of seven marks on the field, not its same-seed twin, opens its line and focuses it', async ({ browser }) => {
  test.setTimeout(300000);
  const ctx = await phone(browser);
  const page = await ctx.newPage();
  // Five newer neighbors and a newer twin with Ada's seed and name but
  // its own number and line: only the number may pick the mark.
  const twin = { id: 99, name: 'Ada', line: 'Not this one', seed: ADA.seed, at: '2026-11-21T00:00:00.000Z' };
  await routeList(page, () => snap([...newer(5), twin, ADA]));
  await page.goto(PREVIEW + '/leaflink?mark=17#guestbook', { waitUntil: 'domcontentloaded' });
  await waitPins(page);
  await page.waitForSelector('.jp-gb[data-shown="true"]', { timeout: 60000 });
  await expect(page.locator('.jp-gb-done')).toHaveText('Ada');
  await expect(page.locator('.jp-gb-receipt-line')).toHaveText('From the map');
  const show = page.locator('.jp-gb-pill--primary');
  await expect(show).toHaveText(C['C-GB-SHOW']);
  // The replay locks with the mark's own seed.
  await page.waitForFunction((seed) => (window as unknown as { __guestbook?: { signSeed: number | null } }).__guestbook?.signSeed === seed, ADA.seed);
  await expect(page.locator('.jp-gb-seed-hex')).toHaveText(ADA.seed.toString(16).toUpperCase().padStart(8, '0'));
  await page.waitForTimeout(T.guestbook.ms.lockIn + T.guestbook.ms.hold + T.motion.ms.wordCadence);
  await page.screenshot({ path: join(SHOTS, '07-receipt-replay-390.png') });
  // Keyboard: Tab stays inside the receipt.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('.jp-gb'))).toBe(true);
  await show.click();
  await page.waitForSelector('.jp-gb', { state: 'detached', timeout: 60000 });
  const pin = page.locator('.jp-pins [data-pin-key="mark:17"]');
  await expect(pin).toHaveAttribute('data-placed', 'true', { timeout: 60000 });
  await expect(pin.locator('.jp-pin-line')).toBeVisible();
  await expect(pin.locator('.jp-pin-line')).toHaveText('From the map');
  await expect(pin.locator('.jp-pin-hit')).toHaveAttribute('aria-expanded', 'true');
  // Exactly one open line on the field, and it is mark 17's.
  const open = await page.locator('.jp-pins .jp-pin-line:not([hidden])').evaluateAll((els) =>
    els.map((e) => [e.closest('[data-pin-key]')?.getAttribute('data-pin-key'), e.textContent]),
  );
  expect(open).toEqual([['mark:17', 'From the map']]);
  await page.waitForFunction(() => document.activeElement?.closest('[data-pin-key]')?.getAttribute('data-pin-key') === 'mark:17', null, { timeout: 10000 });
  const keys = await page.locator('.jp-pins [data-pin]').evaluateAll((els) => els.map((e) => e.getAttribute('data-pin-key')));
  expect(keys).toEqual(['mark:17', 'mark:100', 'mark:101', 'mark:102', 'mark:103'].slice(0, T.guestbook.shared.pinsShown));
  expect(new URL(page.url()).search).toBe('');
  await page.waitForTimeout(T.motion.ms.travel + T.guestbook.ms.letter);
  await page.screenshot({ path: join(SHOTS, '08-reveal-on-field-390.png') });
  await ctx.close();
});

test('T-GBR-10 reveal under reduced motion: same pin, same line, same focus, no replay noise', async ({ browser }) => {
  test.setTimeout(300000);
  const ctx = await phone(browser, { reduced: true });
  const page = await ctx.newPage();
  await routeList(page, () => snap([...newer(5), ADA]));
  await page.goto(PREVIEW + '/leaflink?mark=17#guestbook', { waitUntil: 'domcontentloaded' });
  await waitPins(page);
  await expect(page.locator('.jp-gb-done')).toHaveText('Ada', { timeout: 60000 });
  await page.waitForFunction((seed) => (window as unknown as { __guestbook?: { signSeed: number | null } }).__guestbook?.signSeed === seed, ADA.seed);
  await page.keyboard.press('Enter'); // focus is on the status line: Enter does nothing
  await page.click('.jp-gb-pill--primary');
  const pin = page.locator('.jp-pins [data-pin-key="mark:17"]');
  await expect(pin).toHaveAttribute('data-placed', 'true', { timeout: 60000 });
  await expect(pin.locator('.jp-pin-line')).toBeVisible();
  await page.waitForFunction(() => document.activeElement?.closest('[data-pin-key]')?.getAttribute('data-pin-key') === 'mark:17', null, { timeout: 10000 });
  await page.screenshot({ path: join(SHOTS, '09-reveal-reduced-motion-390.png') });
  await ctx.close();
});

test('T-GBR-11 removed: writer and clean browser both read absent, neither shows the local text; the own pin says where it comes from', async ({ browser }) => {
  test.setTimeout(300000);
  let list: Snap = snap([ADA]);
  const writer = await phone(browser);
  await writer.addInitScript(
    ([k, sig]) => {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem(k, JSON.stringify([sig]));
        sessionStorage.setItem('seeded', '1');
      }
    },
    [KEY, ADA] as const,
  );
  const wp = await writer.newPage();
  await routeList(wp, () => list);
  await wp.goto(PREVIEW + '/leaflink?mark=17#guestbook', { waitUntil: 'domcontentloaded' });
  await waitPins(wp);
  await expect(wp.locator('.jp-gb-done')).toHaveText('Ada', { timeout: 60000 });
  // Justin closes the issue; the next list drops the row.
  list = snap(newer(1));
  await wp.click(`text=${C['C-GB-CHECK']}`);
  await expect(wp.locator('.jp-gb-done')).toHaveText(C['C-GB-ABSENT']);
  await expect(wp.locator('.jp-gb')).not.toContainText('From the map');
  // Nothing the list stopped holding stays on screen: the well is empty.
  await expect(wp.locator('.jp-pin--signing .jp-pin-label')).toHaveText('', { timeout: 10000 });
  await wp.screenshot({ path: join(SHOTS, '10-removed-writer-absent-390.png') });
  await wp.click(`text=${C['C-GB-CLOSE']}`);
  await wp.waitForSelector('.jp-gb', { state: 'detached', timeout: 60000 });
  // The writer's own pin remains, labelled as this browser's copy.
  const own = wp.locator('.jp-pins [data-own="true"]');
  await expect(own).toHaveCount(1);
  await expect(own).toHaveAttribute('data-placed', 'true', { timeout: 60000 });
  // The pin follows the idle sway every frame, so it is never "stable": force the tap.
  await own.locator('.jp-pin-hit').click({ force: true });
  await expect(own.locator('.jp-pin-from')).toHaveText(C['C-GB-LOCAL']);
  await expect(own.locator('.jp-pin-link')).toHaveAttribute('href', '/leaflink?mark=17#guestbook');
  await wp.screenshot({ path: join(SHOTS, '11-removed-own-pin-provenance-390.png') });
  // A clean browser.
  const clean = await phone(browser);
  const cp = await clean.newPage();
  await routeList(cp, () => list);
  await cp.goto(PREVIEW + '/leaflink?mark=17#guestbook', { waitUntil: 'domcontentloaded' });
  await expect(cp.locator('.jp-gb-done')).toHaveText(C['C-GB-ABSENT'], { timeout: 60000 });
  await expect(cp.locator('.jp-gb')).not.toContainText('Ada');
  expect(await cp.locator('.jp-pins [data-own="true"]').count()).toBe(0);
  await writer.close();
  await clean.close();
});

test('T-GBR-15 removed in the same visit: after Check again reads absent, the dropped mark leaves the field and the count', async ({ browser }) => {
  test.setTimeout(300000);
  let list: Snap = snap([ADA, ...newer(1)]);
  const ctx = await phone(browser);
  const page = await ctx.newPage();
  await routeList(page, () => list);
  await page.goto(PREVIEW + '/leaflink?mark=17#guestbook', { waitUntil: 'domcontentloaded' });
  await waitPins(page);
  await expect(page.locator('.jp-gb-done')).toHaveText('Ada', { timeout: 60000 });
  list = snap(newer(1));
  await page.click(`text=${C['C-GB-CHECK']}`);
  await expect(page.locator('.jp-gb-done')).toHaveText(C['C-GB-ABSENT']);
  await page.click(`text=${C['C-GB-CLOSE']}`);
  await page.waitForSelector('.jp-gb', { state: 'detached', timeout: 60000 });
  await expect(page.locator('.jp-pins [data-pin-key="mark:100"]')).toHaveCount(1, { timeout: 60000 });
  await expect(page.locator('.jp-pins [data-pin-key="mark:17"]')).toHaveCount(0);
  await expect(page.locator('.jp-pins')).not.toContainText('Ada');
  // The count follows the fresh list: one published mark, not two.
  await page.evaluate(() => {
    history.pushState(null, '', '/leaflink#guestbook');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('.jp-gb')).toContainText(`1 ${C['C-GB-COUNT-ONE']}`, { timeout: 60000 });
  await ctx.close();
});

test('T-GBR-16 removed after a reveal: a revealed mark the next read drops leaves the first slot and the field', async ({ browser }) => {
  test.setTimeout(300000);
  let list: Snap = snap([...newer(5), ADA]);
  const ctx = await phone(browser);
  const page = await ctx.newPage();
  await routeList(page, () => list);
  await page.goto(PREVIEW + '/leaflink?mark=17#guestbook', { waitUntil: 'domcontentloaded' });
  await waitPins(page);
  await expect(page.locator('.jp-gb-done')).toHaveText('Ada', { timeout: 60000 });
  await page.click('.jp-gb-pill--primary');
  await page.waitForSelector('.jp-gb', { state: 'detached', timeout: 60000 });
  await expect(page.locator('.jp-pins [data-pin-key="mark:17"]')).toHaveCount(1, { timeout: 60000 });
  // The issue closes; the same visit opens the address again.
  list = snap(newer(5));
  await page.evaluate(() => {
    history.pushState(null, '', '/leaflink?mark=17#guestbook');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('.jp-gb-done')).toHaveText(C['C-GB-ABSENT'], { timeout: 60000 });
  await page.click(`text=${C['C-GB-CLOSE']}`);
  await page.waitForSelector('.jp-gb', { state: 'detached', timeout: 60000 });
  await expect(page.locator('.jp-pins [data-pin-key="mark:17"]')).toHaveCount(0, { timeout: 60000 });
  const keys = await page.locator('.jp-pins [data-pin]').evaluateAll((els) => els.map((e) => e.getAttribute('data-pin-key')));
  expect(keys).toEqual(['mark:100', 'mark:101', 'mark:102', 'mark:103', 'mark:104'].slice(0, T.guestbook.shared.pinsShown));
  await ctx.close();
});

test('T-GBR-12 identity: duplicate visual seeds are two pins; an own mark with the same number is one', async ({ browser }) => {
  test.setTimeout(300000);
  const ctx = await phone(browser);
  await ctx.addInitScript(
    ([k]) => {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem(
          k,
          JSON.stringify([
            { id: 31, name: 'Mine', line: '', seed: 500, at: '2026-11-29T00:00:00.000Z' },
            { name: 'Legacy', line: '', seed: 600, at: '2026-11-01T00:00:00.000Z' },
            { name: 'Old', line: 'mine', seed: 800, at: '2026-10-01T00:00:00.000Z' },
          ]),
        );
        sessionStorage.setItem('seeded', '1');
      }
    },
    [KEY] as const,
  );
  const page = await ctx.newPage();
  await routeList(page, () =>
    snap([
      { id: 31, name: 'Mine', line: '', seed: 500, at: '2026-11-29T00:00:01.000Z' },
      { id: 32, name: 'Twin A', line: '', seed: 700, at: '2026-11-28T00:00:00.000Z' },
      { id: 33, name: 'Twin B', line: '', seed: 700, at: '2026-11-27T00:00:00.000Z' },
      { id: 34, name: 'Other', line: '', seed: 600, at: '2026-11-26T00:00:00.000Z' },
      { id: 35, name: 'Legacy', line: '', seed: 600, at: '2026-11-01T00:00:01.000Z' },
      // Same seed and name as the legacy own 'Old', another line: not mine (judge finding 7).
      { id: 36, name: 'Old', line: 'not mine', seed: 800, at: '2026-11-25T00:00:00.000Z' },
    ]),
  );
  await page.goto(PREVIEW + '/', { waitUntil: 'domcontentloaded' });
  await waitPins(page);
  await page.waitForFunction(() => document.querySelectorAll('.jp-pins [data-pin][data-placed="true"]').length >= 5, null, { timeout: 60000 });
  const keys = await page.locator('.jp-pins [data-pin]').evaluateAll((els) => els.map((e) => [e.getAttribute('data-pin-key')?.replace(/^own:.*/, 'own'), e.querySelector('.jp-pin-label')?.textContent]));
  expect(keys).toEqual(
    [
      ['own', 'Mine'],
      ['own', 'Legacy'],
      ['own', 'Old'],
      ['mark:32', 'Twin A'],
      ['mark:33', 'Twin B'],
      ['mark:34', 'Other'],
      ['mark:36', 'Old'],
    ].slice(0, 3 + T.guestbook.shared.pinsShown),
  );
  await ctx.close();
});

test('T-GBR-13 first mark at 390px: disclosure, both prompts, the signing pin and Lock in stay above a raised keyboard', async ({ browser }) => {
  test.setTimeout(300000);
  const KB = 336;
  const ctx = await phone(browser);
  await ctx.addInitScript(() => {
    const real = window.visualViewport;
    const et = new EventTarget();
    const w = window as unknown as { __kb: number; __setKb: (px: number) => void };
    w.__kb = 0;
    const fake = {
      get offsetLeft() { return 0; },
      get offsetTop() { return 0; },
      get width() { return real ? real.width : innerWidth; },
      get height() { return (real ? real.height : innerHeight) - w.__kb; },
      get scale() { return 1; },
      addEventListener: et.addEventListener.bind(et),
      removeEventListener: et.removeEventListener.bind(et),
      dispatchEvent: et.dispatchEvent.bind(et),
    };
    Object.defineProperty(window, 'visualViewport', { get: () => fake, configurable: true });
    w.__setKb = (px: number) => {
      w.__kb = px;
      fake.dispatchEvent(new Event('resize'));
    };
  });
  const page = await ctx.newPage();
  await routeList(page, () => snap([]));
  await page.goto(PREVIEW + '/leaflink', { waitUntil: 'domcontentloaded' });
  await waitPins(page);
  await openForm(page);
  // First visitor: no count control.
  await expect(page.locator('.jp-gb-count')).toHaveCount(0);
  await page.keyboard.type('Ada');
  await page.evaluate((px) => (window as unknown as { __setKb: (n: number) => void }).__setKb(px), KB);
  await page.waitForTimeout(T.guestbook.ms.panel + 200);
  const vh = 844 - KB;
  const boxes = await page.evaluate(() => {
    const r = (sel: string) => {
      const b = document.querySelector(sel)?.getBoundingClientRect();
      return b ? { top: b.top, bottom: b.bottom, left: b.left, right: b.right } : null;
    };
    return {
      disclose: r('.jp-gb-disclose'),
      name: r('.jp-gb-prompt--name'),
      line: r('.jp-gb-prompt--line'),
      lock: r('.jp-gb-pill--primary'),
      pin: r('.jp-gb-signing .jp-pin-dot'),
      label: r('.jp-gb-signing .jp-pin-label'),
      panelTop: r('.jp-gb-panel')?.top ?? 0,
    };
  });
  for (const k of ['disclose', 'name', 'line', 'lock'] as const) {
    expect(boxes[k], k).not.toBeNull();
    expect(boxes[k]!.bottom, k).toBeLessThanOrEqual(vh);
    expect(boxes[k]!.top, k).toBeGreaterThanOrEqual(0);
  }
  expect(boxes.pin).not.toBeNull();
  expect(boxes.pin!.top).toBeGreaterThanOrEqual(0);
  expect(boxes.pin!.bottom).toBeLessThanOrEqual(boxes.panelTop);
  await page.screenshot({ path: join(SHOTS, '12-first-mark-keyboard-390.png') });
  writeFileSync(join(SHOTS, '12-first-mark-keyboard-390.json'), JSON.stringify({ keyboardPx: KB, visibleHeight: vh, boxes }, null, 2));
  await ctx.close();
});

test('T-GBR-14 the count opens published rows only; an own mark that is not published stays out of it', async ({ page }) => {
  await routeList(page, () => snap(newer(2)));
  await page.route('**/api/sign', (r) => r.fulfill({ status: 201, json: { ok: true, where: 'shared', id: 40 } }));
  await page.goto(DEV + '/leaflink?world=0', { waitUntil: 'domcontentloaded' });
  await openForm(page);
  await sign(page, 'Ada');
  const count = page.locator('.jp-gb-count');
  await expect(count).toHaveText(`2 ${C['C-GB-COUNT']}`);
  await count.click();
  await expect(page.locator(`ul[aria-label="${C['C-GB-ALL']}"] li .jp-gb-ledger-name`)).toHaveText(['N1', 'N2']);
});
