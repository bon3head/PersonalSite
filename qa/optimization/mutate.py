#!/usr/bin/env python3
# Red/green sensitivity runs (optimization pass). For each mutant: a fresh
# git worktree at the given commit, one narrow edit that restores a defect
# (or breaks the new code the way a careless optimization would), then the
# check that claims to catch it. Records exit code and the first failing
# assertion. A mutant whose check exits 0 means the check does not protect
# that defect. Usage: mutate.py <commit> <outdir> [mutant ids...]
import json, os, re, subprocess, sys

COMMIT, OUT = sys.argv[1], sys.argv[2]
ONLY = set(sys.argv[3:])
REPO = '/home/user/ps'
CFG = """import { defineConfig } from '@playwright/test';
export default defineConfig({ testDir: './tests', workers: 1, reporter: 'line', use: { launchOptions: { executablePath: process.env.PW_CHROMIUM, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } } });
"""

MUTANTS = [
    # id, why, file, old, new, test file, grep
    ('M1-tie', 'tip index drops the lowest-index tie rule', 'src/world/tipIndex.ts',
     'if (d < bestD || (d === bestD && lane < best)) {', 'if (d < bestD) {', 'tests/tip-index.test.ts', None),
    ('M2-stale', 'tip snapshot ignores the layout weights (stale after travel)', 'src/world/tipIndex.ts',
     'if (prev && prev.data === data && prev.w.length === weights.length && prev.w.every((w, i) => w === weights[i])) return prev;',
     'if (prev && prev.data === data) return prev;', 'tests/tip-index.test.ts', 'T-OPT-3'),
    ('M3-bound', 'ring search stops one ring early (bound not conservative)', 'src/world/tipIndex.ts',
     'if (safe > 0 && bestD < safe * safe) break;', 'if (best >= 0) break;', 'tests/tip-index.test.ts', None),
    ('M3b-earlystop', 'stop the ring walk as soon as any lane is found (QA 4A; final-SHA form of M3)', 'src/world/tipIndex.ts',
     'if (safe > 0 && bestD < safe * safe * (1 - slackFactor)) break;', 'if (best >= 0) break;', 'tests/tip-index.test.ts', None),
    ('M4-outside', 'bound ignores the query lying outside the grid box', 'src/world/tipIndex.ts',
     'const outX = Math.max(0, x0 - x, x - (x0 + nx * cell));', 'const outX = Math.max(0, x0 - x, x - (x0 + nx * cell)) * 4;', 'tests/tip-index.test.ts', None),
    ('M5-nan', 'NaN tip miscounted into the grid (first T-OPT-1 failure, fixed in development)', 'src/world/tipIndex.ts',
     'return !(c >= 0) ? 0 : c >= n ? n - 1 : c;', 'return c < 0 ? 0 : c >= n ? n - 1 : c;', 'tests/tip-index.test.ts', None),
    ('M6-zeroed', 'laneTip reads the zeroed initial layout array (defect fixed in 1044b9b, 2026-11-13)', 'src/world/lanefield.ts',
     'const layoutNow = (layoutTex.image as { data: Float32Array }).data;', 'const layoutNow = layoutData;', 'tests/tip-index.oracle.spec.ts', 'server at rest'),
    ('M7-created', 'admission counts every listed issue, not only those created today', 'api/sign.js',
     ").filter((it) => typeof it.created_at === 'string' && it.created_at >= dayStart);", ');', 'tests/invariants.test.ts', 'I-ADMIT-2'),
    ('M8-dedupe', 'pull keeps a repeated issue number', 'tools/pull-guestbook.mjs',
     'if (!Number.isSafeInteger(it.number) || it.number <= 0 || seen.has(it.number)) continue;',
     'if (!Number.isSafeInteger(it.number) || it.number <= 0) continue;', 'tests/invariants.test.ts', 'I-PULL-1'),
    ('M9-order', 'pull breaks equal-time ties by ascending number', 'tools/pull-guestbook.mjs',
     'a.at > b.at ? -1 : b.id - a.id', 'a.at > b.at ? -1 : a.id - b.id', 'tests/invariants.test.ts', 'I-PULL-1'),
    ('M10-cap', 'pull lists one past listMax', 'tools/pull-guestbook.mjs',
     'const kept = marks.slice(0, G.listMax);', 'const kept = marks.slice(0, G.listMax + 1);', 'tests/invariants.test.ts', 'I-PULL-1'),
    ('M11-seedmerge', 'pull dedupes by seed instead of issue number (defect fixed in 45b7706, 1.11.0)', 'tools/pull-guestbook.mjs',
     'seen.add(it.number);', 'seen.add(it.number); if (marks.some((m) => m.seed === c.mark.seed)) continue;', 'tests/invariants.test.ts', 'I-PULL-1'),
    ('M12-gap2d', 'pin gap measured on the ground only (defect fixed in 76f6bb5)', 'src/motion/pins.ts',
     'Math.hypot(o.point[0] - p[0], o.point[1] - p[1], o.point[2] - p[2]) >= gap', 'Math.hypot(o.point[0] - p[0], o.point[2] - p[2]) >= gap',
     'tests/pins.property.test.ts', None),
    ('M13-nodelanes', 'pins may take lanes the server nodes hold (defect fixed in 6190790)', 'src/motion/pins.ts',
     'const taken = new Set<number>(blocked);', 'const taken = new Set<number>();', 'tests/pins.property.test.ts', None),
    ('M14-legacyid', 'own/published identity ignores the issue number (pre-1.11.0 seed identity, fixed in 45b7706)', 'src/lib/guestbookStore.ts',
     '  if (own.id !== undefined) return own.id === pub.id;\n', '', 'tests/pins.property.test.ts', 'P-PIN-2'),
    ('M15-featseed', 'the revealed mark is found by seed, so a same-seed twin can take its slot', 'src/chrome/PinsLayer.tsx',
     'const candidates = featured ? [featured, ...others.filter((s) => s.id !== featured.id)] : others;',
     'const twin = featured ? others.find((s) => s.seed === featured.seed) ?? featured : null; const candidates = twin ? [twin, ...others.filter((s) => s.id !== twin.id)] : others;',
     'tests/pins.property.test.ts', 'P-PIN-2'),
    ('M16-anyid', 'the 201 copies whatever number GitHub sent', 'api/sign.js',
     'const id = Number.isSafeInteger(created?.number) && created.number > 0 ? created.number : undefined;',
     'const id = created?.number ?? undefined;', 'tests/invariants.test.ts', 'P-SIGN-1'),
    ('M17-noid', 'the 201 never carries the issue number (parent of 45b7706)', 'api/sign.js',
     "return reply(201, id ? { ok: true, where: 'shared', id } : { ok: true, where: 'shared' });",
     "return reply(201, { ok: true, where: 'shared' });", 'tests/invariants.test.ts', 'P-SIGN-1'),
    ('M18-slack', 'ring stop slack scaled by the grid only (first version; judge F2)', 'src/world/tipIndex.ts',
     'const safe = bound - (mag + bound) * slackFactor;\n    if (safe > 0 && bestD < safe * safe * (1 - slackFactor)) break;',
     'const safe = bound - cell * (nx + nz) * Number.EPSILON * 4;\n    if (safe > 0 && bestD < safe * safe) break;', 'tests/tip-index.test.ts', 'T-OPT-1b'),
    ('M19-passthru', 'any open pin is redirected to the own copy of the revealed mark', 'src/chrome/PinsLayer.tsx',
     'openKey: ownOfFeatured && openAt === featuredKey ? ownOfFeatured.key : openAt,',
     'openKey: ownOfFeatured ? ownOfFeatured.key : openAt,', 'tests/pins.property.test.ts', 'P-PIN-2'),
    ('M20-nocap', 'daily global cap check removed (overlap replay must then see the late burst file)', 'api/sign.js',
     'if (today.length >= G.globalPerDay || mine >= G.perVisitorPerDay) {', 'if (mine >= G.perVisitorPerDay) {',
     'tests/invariants.test.ts', 'I-ADMIT-1 on the function'),
]

os.makedirs(OUT, exist_ok=True)
rows = []
for mid, why, path, old, new, test, grep in MUTANTS:
    if ONLY and mid not in ONLY:
        continue
    wt = f'/home/user/mut-{mid}'
    subprocess.run(['git', '-C', REPO, 'worktree', 'remove', '--force', wt], capture_output=True)
    subprocess.run(['git', '-C', REPO, 'worktree', 'add', '-q', '--detach', wt, COMMIT], check=True)
    os.symlink(f'{REPO}/node_modules', f'{wt}/node_modules')
    open(f'{wt}/mut.config.ts', 'w').write(CFG)
    src = open(f'{wt}/{path}').read()
    if src.count(old) != 1:
        rows.append({'id': mid, 'why': why, 'error': f'pattern found {src.count(old)} times'})
        continue
    open(f'{wt}/{path}', 'w').write(src.replace(old, new))
    cmd = ['npx', 'playwright', 'test', '-c', 'mut.config.ts', test] + (['-g', grep] if grep else [])
    env = dict(os.environ, PW_CHROMIUM='/opt/pw-browsers/chromium-1243/chrome-linux64/chrome')
    r = subprocess.run(cmd, cwd=wt, capture_output=True, text=True, env=env, timeout=1200)
    log = r.stdout + r.stderr
    open(f'{OUT}/{mid}.log', 'w').write(log)
    m = re.search(r'(Error: .*|want \d+ got -?\d+.*|Expected: .*)', log)
    timed_out = 'Test timeout' in log
    rows.append({'id': mid, 'why': why, 'mutation': f'{path}: {old!r} -> {new!r}', 'check': ' '.join(cmd[3:]),
                 'exit': r.returncode, 'red': r.returncode != 0 and not timed_out, 'timeout': timed_out,
                 'first_failure': (m.group(1)[:240] if m else None)})
    subprocess.run(['git', '-C', REPO, 'worktree', 'remove', '--force', wt], capture_output=True)
    print(json.dumps(rows[-1]), flush=True)
json.dump(rows, open(f'{OUT}/mutants.json', 'w'), indent=1)
