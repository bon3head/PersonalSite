// Differential check for the incremental type check (optimization pass round 2, C5).
// node qa/optimization/tsc-incremental-check.mjs <scratch dir> <out json>
//
// Claim: `tsc --noEmit --incremental --tsBuildInfoFile <f>` with a warm build
// info file reports exactly what a cold `tsc --noEmit` reports (same exit code,
// same diagnostics text) after any edit. Oracle: the cold run, on the same tree.
// Each case applies one edit to a scratch copy of the repo (hard-linked
// node_modules; edits replace files, never write through a link), then runs the
// warm incremental check and a cold full check and compares them. The cases
// cover: no edit, an error in a leaf file, a changed export that breaks its
// importers, the fix of that error, a compiler option change, and a change to a
// library declaration file in node_modules (a dependency upgrade). Cases run in
// order on the same warm build info, so each starts from the previous state.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [dir, out] = process.argv.slice(2);
const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const info = path.join(dir, 'node_modules/.cache/tsc/tsbuildinfo');
fs.rmSync(dir, { recursive: true, force: true });
execFileSync('git', ['-C', repo, 'worktree', 'add', '-q', '--detach', '--force', dir, 'HEAD']);
execFileSync('cp', ['-al', path.join(repo, 'node_modules'), path.join(dir, 'node_modules')]);
fs.rmSync(path.join(dir, 'node_modules/.cache/tsc'), { recursive: true, force: true });
const tsc = path.join(dir, 'node_modules/typescript/bin/tsc');
const run = (args) => {
  const t = Date.now();
  const r = spawnSync(process.execPath, [tsc, '--noEmit', ...args], { cwd: dir, encoding: 'utf8' });
  return { code: r.status, text: (r.stdout + r.stderr).trim(), ms: Date.now() - t };
};
const warm = () => run(['--incremental', '--tsBuildInfoFile', info]);
const cold = () => run([]);
const edit = (rel, fn) => {
  const p = path.join(dir, rel);
  const s = fs.readFileSync(p, 'utf8');
  fs.rmSync(p); // break any hard link before writing
  fs.writeFileSync(p, fn(s));
};
const find = (rel, re) => { const s = fs.readFileSync(path.join(dir, rel), 'utf8'); if (!re.test(s)) throw new Error(`${rel}: ${re} not found`); };

// Pick edit targets from the tree as it is, so the script fails loudly if they move.
const leaf = 'src/travel.ts';
const exporter = 'src/world/tipIndex.ts';
find(exporter, /export function nearestInIndex\(ix: TipIndex, x: number, z: number, exclude: ReadonlySet<number>\): number/);
const three = 'node_modules/@types/three/src/math/Vector3.d.ts';
find(three, /length\(\): number;/);

const cases = [
  ['no edit (first warm run builds the info file)', () => {}],
  ['no edit (warm)', () => {}],
  ['error in a leaf file', () => edit(leaf, (s) => s + '\nexport const __tscCheck: number = "not a number";\n')],
  ['changed export breaks importers', () => edit(exporter, (s) => s.replace('exclude: ReadonlySet<number>): number', 'exclude: ReadonlySet<number>): string'))],
  ['both errors fixed', () => { edit(leaf, (s) => s.replace('\nexport const __tscCheck: number = "not a number";\n', '')); edit(exporter, (s) => s.replace('exclude: ReadonlySet<number>): string', 'exclude: ReadonlySet<number>): number')); }],
  ['compiler option changed (noUnusedLocals)', () => edit('tsconfig.json', (s) => s.replace('"strict":true', '"strict":true,"noUnusedLocals":true'))],
  ['compiler option restored', () => edit('tsconfig.json', (s) => s.replace(',"noUnusedLocals":true', ''))],
  ['library declaration changed (dependency upgrade)', () => edit(three, (s) => s.replace('length(): number;', 'length(): string;'))],
  ['library declaration restored', () => edit(three, (s) => s.replace('length(): string;', 'length(): number;'))],
];
const rows = [];
let fail = 0;
for (const [name, apply] of cases) {
  apply();
  const w = warm();
  const c = cold();
  const same = w.code === c.code && w.text === c.text;
  if (!same) fail++;
  rows.push({ case: name, warm: { code: w.code, ms: w.ms, lines: w.text ? w.text.split('\n').length : 0 }, cold: { code: c.code, ms: c.ms, lines: c.text ? c.text.split('\n').length : 0 }, same, ...(same ? {} : { warmText: w.text, coldText: c.text }) });
  process.stdout.write(`${same ? 'SAME' : 'DIFF'} ${name}: warm ${w.code} in ${w.ms} ms, cold ${c.code} in ${c.ms} ms, ${c.text ? c.text.split('\n').length : 0} diagnostic lines\n`);
}
fs.writeFileSync(out, JSON.stringify({ head: execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), rows, fail }, null, 1));
execFileSync('git', ['-C', repo, 'worktree', 'remove', '--force', dir]);
process.exit(fail ? 1 : 0);
