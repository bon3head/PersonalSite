// Invariant register checks (optimization pass, qa/optimization/INVARIANTS.md).
// Node only: the function and the build pull run here against a fake
// GitHub that honors the list query (since, sort, per_page, page), so the
// assumptions the production code makes about GitHub are explicit.
// Seeded inputs use hash32 (src/motion/entropy.ts); a failure prints the
// seed and the case so it replays.
import { expect, test } from '@playwright/test';
import { G } from '../api/_guestbook.generated.js';
import { handle } from '../api/sign.js';
import { decodeMeta, encodeMeta } from '../api/_github.js';
import { marksFromIssues } from '../tools/pull-guestbook.mjs';
import { hash32 } from '../src/motion/entropy';

// ---------- I-ADMIT-1: daily admission under concurrency (model) ----------
// The function's admission is read (count today's issues) then create
// (file one if the count it read was below the cap). Model: k requests,
// each two atomic steps R then C, any interleaving. Enumerate every
// interleaving and return the largest final count.
function maxAdmitted(start: number, cap: number, k: number): { max: number; schedule: string } {
  let best = { max: start, schedule: '' };
  const read: (number | null)[] = Array(k).fill(null);
  const done: boolean[] = Array(k).fill(false);
  const walk = (count: number, trace: string[]): void => {
    let moved = false;
    for (let i = 0; i < k; i++) {
      if (read[i] === null) {
        moved = true;
        read[i] = count;
        walk(count, [...trace, `R${i}(${count})`]);
        read[i] = null;
      } else if (!done[i]) {
        moved = true;
        done[i] = true;
        const filed = (read[i] as number) < cap;
        walk(filed ? count + 1 : count, [...trace, filed ? `C${i}` : `x${i}`]);
        done[i] = false;
      }
    }
    if (!moved && count > best.max) best = { max: count, schedule: trace.join(' ') };
  };
  walk(start, []);
  return best;
}

test('I-ADMIT-1: k overlapping requests can take the day from start to start + k (exhaustive, k <= 5)', () => {
  const rows: string[] = [];
  for (let cap = 1; cap <= 4; cap++) {
    for (let start = 0; start <= cap; start++) {
      for (let k = 1; k <= 5; k++) {
        const { max, schedule } = maxAdmitted(start, cap, k);
        // Closed form: below the cap every request can read before any
        // files, so all k file; at the cap nobody files.
        const want = start < cap ? start + k : start;
        if (max !== want) rows.push(`cap=${cap} start=${start} k=${k}: max ${max} want ${want} via ${schedule}`);
        if (cap === 2 && start === 1 && k === 2) console.log(`I-ADMIT-1 replay cap=2 start=1 k=2: ${schedule} -> ${max}`);
      }
    }
  }
  expect(rows, rows.join('\n')).toEqual([]);
});

// ---------- Fake GitHub that honors the list query ----------
interface Issue {
  number: number;
  created_at: string;
  updated_at: string;
  user: { login: string };
  body: string;
  title: string;
  pull_request?: unknown;
}

function fakeGitHub(issues: Issue[], now: () => Date, listDelayMs = 0): { restore: () => void; lists: string[] } {
  const real = globalThis.fetch;
  const lists: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if ((init?.method ?? 'GET') === 'GET') {
      lists.push(url.search);
      const q = url.searchParams;
      const since = q.get('since');
      const per = Number(q.get('per_page') ?? 30);
      const page = Number(q.get('page') ?? 1);
      // GitHub: since filters on updated_at; sort=created&direction=desc.
      const hits = issues
        .filter((i) => (since ? i.updated_at >= since : true))
        .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.number - a.number));
      const answer = hits.slice((page - 1) * per, page * per);
      // A slow list read lets overlapping requests all read before any files.
      if (listDelayMs > 0) await new Promise((r) => setTimeout(r, listDelayMs));
      return Response.json(answer);
    }
    const body = JSON.parse(String(init?.body));
    const n = issues.reduce((m, i) => Math.max(m, i.number), 0) + 1;
    const t = now().toISOString();
    issues.push({ number: n, created_at: t, updated_at: t, user: { login: 'bon3head' }, body: body.body, title: body.title });
    return Response.json({ number: n }, { status: 201 });
  }) as typeof fetch;
  return { restore: () => (globalThis.fetch = real), lists };
}

function req(ip: string): Request {
  return new Request('https://site.test/api/sign', {
    method: 'POST',
    headers: { host: 'site.test', origin: 'https://site.test', 'content-type': 'application/json', 'x-vercel-forwarded-for': ip },
    body: JSON.stringify({ name: 'Ada', line: 'was here', seed: 42, at: '2026-12-01T00:00:00.000Z', hp: '', fillMs: 5000 }),
  });
}

async function withEnv<T>(fn: () => Promise<T>): Promise<T> {
  process.env.GUESTBOOK_TOKEN = 'tok';
  process.env.GUESTBOOK_SALT = 'salt';
  process.env.GUESTBOOK_REPO = 'bon3head/PersonalSite';
  const realLog = console.log;
  console.log = () => {};
  try {
    return await fn();
  } finally {
    console.log = realLog;
    delete process.env.GUESTBOOK_TOKEN;
    delete process.env.GUESTBOOK_SALT;
    delete process.env.GUESTBOOK_REPO;
  }
}

// ---------- I-ADMIT-2: today's issues cannot be crowded out ----------
// The list asks since=<day start>, which GitHub applies to updated_at,
// while admission counts created_at. Older issues closed or edited today
// therefore come back too. Assumption: GitHub honors sort=created desc,
// so every issue created today sorts before every older one, and the
// list cap (globalPerDay * 4) can only cut older issues or issues beyond
// the cap. Under that assumption the count of today's issues the function
// sees is exact up to the cap, however many old issues changed today.
test('I-ADMIT-2: old issues updated today never hide today\'s marks from the daily cap', async () => {
  await withEnv(async () => {
    const today = new Date().toISOString().slice(0, 10);
    const issues: Issue[] = [];
    const old = (n: number): Issue => ({
      number: n,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: `${today}T00:00:01Z`,
      user: { login: 'bon3head' },
      body: encodeMeta({ name: 'Old', line: '', seed: n, at: '2026-01-01T00:00:00Z', v: 'x' }),
      title: 'mark: Old',
    });
    // More old-but-updated issues than the list ever reads (globalPerDay * 4).
    for (let n = 1; n <= G.globalPerDay * 4 + 50; n++) issues.push(old(n));
    const gh = fakeGitHub(issues, () => new Date());
    try {
      for (let i = 0; i < G.globalPerDay; i++) {
        const ip = `198.51.100.${Math.floor(i / G.perVisitorPerDay) + 1}`;
        const r = await handle(req(ip));
        expect(r.status, `mark ${i + 1}`).toBe(201);
      }
      const over = await handle(req('192.0.2.250'));
      expect(over.status).toBe(429);
      // And the per-visitor cap counts the same way.
      for (const l of gh.lists) expect(l).toContain('sort=created');
    } finally {
      gh.restore();
    }
  });
});

// ---------- I-ADMIT-1 on the function: the model's c + k, observed ----------
// The model above predicts that k requests whose list reads all finish
// before any of them files take the day from c to c + k. This runs
// api/sign.js itself against the fake GitHub, with a slow list read so all
// k reads precede every create: c = globalPerDay - 2, k = 10 gives
// globalPerDay + 8 (the G08 replay: 10 at 28 gave 38). And once the day is
// at the cap, the same burst files nothing.
test('I-ADMIT-1 on the function: k overlapping requests from c below the cap file all k; at the cap, none', async () => {
  await withEnv(async () => {
    const k = 10;
    const c = G.globalPerDay - 2;
    const issues: Issue[] = [];
    const seed = fakeGitHub(issues, () => new Date());
    try {
      for (let i = 0; i < c; i++) {
        const r = await handle(req(`198.51.100.${Math.floor(i / G.perVisitorPerDay) + 1}`));
        expect(r.status, `mark ${i + 1}`).toBe(201);
      }
    } finally {
      seed.restore();
    }
    const gh = fakeGitHub(issues, () => new Date(), 50);
    try {
      const burst = await Promise.all(Array.from({ length: k }, (_, i) => handle(req(`192.0.2.${i + 50}`))));
      expect(burst.map((r) => r.status)).toEqual(Array(k).fill(201));
      expect(issues.length).toBe(c + k);
      const late = await Promise.all(Array.from({ length: k }, (_, i) => handle(req(`192.0.2.${i + 100}`))));
      expect(late.map((r) => r.status)).toEqual(Array(k).fill(429));
      expect(issues.length).toBe(c + k);
    } finally {
      gh.restore();
    }
  });
});

// ---------- I-PULL-1: the pull pipeline (property test) ----------
// marksFromIssues: output ids are unique, every output mark comes from an
// input issue with that number whose meta decodes and passes the filter,
// the order is created_at desc then id desc, count === marks.length <=
// listMax, and the output is exactly the first listMax of all valid,
// first-seen-by-number input marks in that order.
function issuesFor(seed: number, n: number): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  for (let i = 0; i < n; i++) {
    const h = (c: number): number => hash32(seed, c, i);
    // Small lists reuse numbers often; big ones span more numbers than
    // listMax so the cap bites after dedupe and filtering.
    const span = n < 100 ? Math.max(1, Math.floor(n * 0.8)) : n * 3;
    const num = h(1) % 7 === 0 ? 0 : 1 + (h(2) % span); // duplicates and zero
    const kind = h(3) % 10;
    const name = kind === 0 ? '' : kind === 1 ? 'visit site.com' : `N${h(4) % 50}`;
    const meta = { name, line: h(5) % 4 ? '' : 'hello', seed: h(6) % 5, at: 'ignored' }; // seeds collide on purpose
    const body = kind === 2 ? 'no meta here' : kind === 3 ? '<!-- guestbook:v1 {broken -->' : encodeMeta(meta);
    const day = h(7) % 40;
    out.push({ number: num, created_at: new Date(Date.UTC(2026, 9, 1) + day * 86400e3 + (h(8) % 3) * 1000).toISOString(), body });
  }
  return out;
}

test('I-PULL-1: the pull dedupes by number, sorts newest first, caps at listMax and counts what it lists (seeded)', () => {
  const failures: string[] = [];
  const seeds = Array.from({ length: 60 }, (_, i) => hash32(20261201, 99, i));
  for (const seed of seeds) {
    for (const n of [0, 1, 5, 40, G.listMax + 37, G.listMax * 3]) {
      const input = issuesFor(seed, n);
      const file = marksFromIssues(input);
      const ids = file.marks.map((m: { id: number }) => m.id);
      const fail = (why: string): void => {
        if (failures.length < 5) failures.push(`seed=${seed} n=${n}: ${why}`);
      };
      if (file.count !== file.marks.length) fail('count !== marks.length');
      if (file.marks.length > G.listMax) fail('over listMax');
      if (new Set(ids).size !== ids.length) fail('duplicate id');
      // Reference: first valid issue per number, then sort, then cap.
      const seen = new Set<number>();
      const ref: Array<{ id: number; at: string }> = [];
      for (const it of input) {
        const num = it.number as number;
        if (!Number.isSafeInteger(num) || num <= 0 || seen.has(num)) continue;
        const meta = decodeMeta(it.body as string);
        if (!meta || !meta.name || /site\.com/.test(meta.name)) continue;
        seen.add(num);
        ref.push({ id: num, at: it.created_at as string });
      }
      ref.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.id - a.id));
      // The big case must reach the cap, or the cap is untested.
      if (n === G.listMax * 3 && ref.length <= G.listMax) fail(`fixture too small: ${ref.length} valid`);
      const want = ref.slice(0, G.listMax).map((r) => r.id);
      if (JSON.stringify(want) !== JSON.stringify(ids)) fail(`ids differ: want ${want.slice(0, 6)} got ${ids.slice(0, 6)}`);
      for (let i = 1; i < file.marks.length; i++) {
        const a = file.marks[i - 1];
        const b = file.marks[i];
        if (a.at < b.at || (a.at === b.at && a.id < b.id)) fail(`order at ${i}`);
      }
    }
  }
  expect(failures, failures.join('\n')).toEqual([]);
});

// ---------- P-SIGN-1: a 201 carries an id only for a real issue number (L49, G02) ----------
// Domain: every create answer GitHub could send back for a filed issue:
// number as a positive safe integer, the safe-integer edge, past it, zero,
// negative, fractional, numeric string, null, missing, a non-JSON body,
// an empty body. Observer: the function's status and JSON. Property: the
// status is 201 (the issue was filed), and id is present iff number is a
// positive safe integer, and then equals it. Red run on the parent of
// 45b7706 (201 never carried an id) and on the mutant that copies any
// number through (qa/optimization/mutate.py M16).
test('P-SIGN-1: a 201 carries the issue number exactly when GitHub gave a positive safe integer', async () => {
  const answers: Array<{ label: string; body: string; id?: number }> = [
    { label: '1', body: '{"number":1}', id: 1 },
    { label: '17', body: '{"number":17}', id: 17 },
    { label: 'max safe', body: `{"number":${Number.MAX_SAFE_INTEGER}}`, id: Number.MAX_SAFE_INTEGER },
    { label: 'max safe + 1', body: `{"number":${Number.MAX_SAFE_INTEGER + 1}}` },
    { label: '0', body: '{"number":0}' },
    { label: '-3', body: '{"number":-3}' },
    { label: '2.5', body: '{"number":2.5}' },
    { label: '"12"', body: '{"number":"12"}' },
    { label: 'null', body: '{"number":null}' },
    { label: 'missing', body: '{"id":99}' },
    { label: 'array', body: '[17]' },
    { label: 'not json', body: 'filed' },
    { label: 'empty', body: '' },
  ];
  // Seeded extra integers on both sides of the boundary.
  for (let s = 0; s < 40; s++) {
    const n = (hash32(s, 21) % 2000) - 1000;
    answers.push({ label: `seeded ${n}`, body: `{"number":${n}}`, id: n > 0 ? n : undefined });
  }
  await withEnv(async () => {
    const real = globalThis.fetch;
    const failures: string[] = [];
    try {
      for (const [i, a] of answers.entries()) {
        globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) =>
          (init?.method ?? 'GET') === 'GET' ? Response.json([]) : new Response(a.body, { status: 201 })) as typeof fetch;
        const res = await handle(req(`198.51.100.${i + 1}`));
        const got = (await res.json()) as { id?: unknown };
        const want = a.id === undefined ? { ok: true, where: 'shared' } : { ok: true, where: 'shared', id: a.id };
        if (res.status !== 201 || JSON.stringify(got) !== JSON.stringify(want)) failures.push(`${a.label}: ${res.status} ${JSON.stringify(got)}`);
      }
    } finally {
      globalThis.fetch = real;
    }
    expect(failures, failures.join('\n')).toEqual([]);
  });
});
