#!/usr/bin/env node
// Build step (DESIGN 6.14 Shared marks): open guestbook issues filed by
// the owner's account -> public/guestbook.json. Every mark goes through
// the same filter as the function (api/_filter.js) before it ships.
//
// Runs only when GUESTBOOK_TOKEN is set (Vercel production). Anywhere
// else, and on any GitHub failure, it leaves public/guestbook.json as it
// is (the committed file is empty, source "none"), so a build never fails
// on GitHub and a receipt reads that list as unread, not as empty.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { G } from '../api/_guestbook.generated.js';
import { checkMark } from '../api/_filter.js';
import { decodeMeta, listMarkIssues, repoConfig } from '../api/_github.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', G.file.replace(/^\//, ''));

/** Pure: issues -> the published file. Exported for tests. */
// Identity is the issue number (DESIGN 6.14 Receipts, 1.11.0): two marks
// that share a visual seed both list; only a repeated number is dropped.
// source "github" marks a file a successful pull wrote; the committed
// file says "none", so a receipt can tell an unread list from an empty one.
export function marksFromIssues(issues) {
  const marks = [];
  const seen = new Set();
  for (const it of issues) {
    if (!Number.isSafeInteger(it.number) || it.number <= 0 || seen.has(it.number)) continue;
    const meta = decodeMeta(it.body);
    if (!meta) continue;
    const c = checkMark({ ...meta, at: it.created_at });
    if (!c.ok) continue;
    seen.add(it.number);
    marks.push({ id: it.number, ...c.mark });
  }
  marks.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.id - a.id));
  const kept = marks.slice(0, G.listMax);
  return { v: 1, source: 'github', count: kept.length, marks: kept };
}

async function main() {
  const cfg = repoConfig();
  if (!cfg.token) {
    console.log('pull-guestbook: no GUESTBOOK_TOKEN, keeping public/guestbook.json');
    return;
  }
  try {
    const issues = await listMarkIssues(cfg, { state: 'open', max: G.listMax });
    const file = marksFromIssues(issues);
    writeFileSync(out, `${JSON.stringify(file)}\n`);
    console.log(`pull-guestbook: wrote ${file.count} marks`);
  } catch (err) {
    console.warn(`pull-guestbook: WARNING ${err instanceof Error ? err.message : 'failed'}, keeping public/guestbook.json`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
