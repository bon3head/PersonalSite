// Guestbook storage (DESIGN 6.14 Storage, Shared marks and Receipts,
// 1.11.0). Decided by Justin, 2026-11-15: marks are shared and
// auto-publish. storeSignature keeps the mark in this browser first (the
// visitor's own pin is instant); publishSignature then sends it to the
// function, which files it as a GitHub issue whose number is the mark's
// address. readShared reads the published marks the build wrote to
// guestbook.shared.file once per page; readSnapshot reads them fresh for
// a receipt.
import { T } from '../tokens.generated';
import { safeStorage } from './safeStorage';

// Fired on window after a signature is stored, so the pins layer
// (DESIGN 6.14 Pins) redraws from the ledger.
export const SIGNATURES_EVENT = 'jp:signatures';
// Fired on window by the receipt's Show on field (DESIGN 6.14 Receipts):
// detail is the published mark the pins layer features and opens.
export const REVEAL_MARK = 'jp:reveal-mark';
// Fired on window when a receipt read a fresh published list (DESIGN 6.14
// Receipts: reading): detail is that list, and the pins layer and the
// count follow it, so a mark the list dropped leaves the field too.
export const SHARED_EVENT = 'jp:shared';

export interface Signature {
  // The GitHub issue number: present on a published mark, and on an own
  // mark once the function filed it (DESIGN 6.14 Receipts: identity).
  id?: number;
  name: string;
  line: string;
  seed: number;
  at: string;
}

export interface StoreResult {
  ok: boolean;
  where: 'browser';
}

// How the shared copy went (DESIGN 6.14 Receipts: waiting); each maps
// to one note.
export type PublishResult = 'public' | 'unconfirmed' | 'held' | 'empty' | 'limit' | 'burst' | 'offline';

export interface PublishAnswer {
  result: PublishResult;
  id?: number;
}

export function validId(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
}

// Printable text only, trimmed, clamped to the token lengths.
function clean(text: string, max: number): string {
  return Array.from(text.replace(/[\u0000-\u001f\u007f]/g, '').trim()).slice(0, max).join('');
}

function isSignature(x: unknown): x is Signature {
  const s = x as Signature;
  return (
    !!s &&
    typeof s.name === 'string' &&
    typeof s.line === 'string' &&
    typeof s.seed === 'number' &&
    typeof s.at === 'string' &&
    (s.id === undefined || validId(s.id))
  );
}

export function readSignatures(): Signature[] {
  const raw = safeStorage.get(T.guestbook.storageKey);
  if (!raw) return [];
  try {
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return [];
    return list.filter(isSignature);
  } catch {
    return [];
  }
}

export function makeSignature(name: string, line: string, seed: number): Signature {
  return {
    name: clean(name, T.guestbook.nameMaxChars),
    line: clean(line, T.guestbook.lineMaxChars),
    seed: seed >>> 0,
    at: new Date().toISOString(),
  };
}

function sameOwn(a: Signature, b: Signature): boolean {
  return a.at === b.at && a.seed === b.seed;
}

function writeLedger(list: Signature[]): boolean {
  const ok = safeStorage.set(T.guestbook.storageKey, JSON.stringify(list));
  window.dispatchEvent(new Event(SIGNATURES_EVENT));
  return ok;
}

// The ledger: newest first, at most guestbook.ledgerMax kept. ok is
// false when this browser refused to store it (C-GB-NOSTORE).
export async function storeSignature(sig: Signature): Promise<StoreResult> {
  const ok = writeLedger([sig, ...readSignatures()].slice(0, T.guestbook.ledgerMax));
  return { ok, where: 'browser' };
}

// A filed mark keeps its issue number, so the writer finds its address
// again tomorrow (DESIGN 6.14 Receipts: recovery). Matches by time and
// seed, so a late answer lands on its own attempt only.
export function setSignatureId(sig: Signature, id: number): void {
  const list = readSignatures();
  const i = list.findIndex((s) => sameOwn(s, sig));
  if (i < 0 || list[i].id === id) return;
  list[i] = { ...list[i], id };
  writeLedger(list);
}

// Edit mark after a refusal: the edited mark replaces the refused one.
export function removeSignature(sig: Signature): void {
  const list = readSignatures();
  const next = list.filter((s) => !sameOwn(s, sig));
  if (next.length !== list.length) writeLedger(next);
}

// The function's answer (api/sign.js) -> one note (DESIGN 6.14 Receipts).
// Only a 201 carrying a valid issue number earns an address.
export async function publishSignature(sig: Signature, extra: { hp: string; fillMs: number }): Promise<PublishAnswer> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), T.guestbook.shared.timeoutMs);
  try {
    const res = await fetch(T.guestbook.shared.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: sig.name, line: sig.line, seed: sig.seed, at: sig.at, hp: extra.hp, fillMs: Math.round(extra.fillMs) }),
      signal: ctl.signal,
      credentials: 'omit',
    });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; reason?: string; id?: unknown } | null;
    if (res.ok && body?.ok) {
      return res.status === 201 && validId(body.id) ? { result: 'public', id: body.id } : { result: 'unconfirmed' };
    }
    if (res.status === 422) return { result: body?.reason === 'empty' ? 'empty' : 'held' };
    if (res.status === 429) return { result: body?.reason === 'limit' ? 'limit' : 'burst' };
    return { result: 'offline' };
  } catch {
    return { result: 'offline' };
  } finally {
    clearTimeout(timer);
  }
}

// The address of a filed mark (DESIGN 6.14 Receipts): the scene path, the
// issue number and the guestbook hash. No visitor text travels in it.
export function markAddress(id: number, path: string = window.location.pathname): string {
  return `${path}?${T.guestbook.markParam}=${id}${T.guestbook.hash}`;
}

// The mark number a URL asks for, or null when it is not a valid one.
export function markFromSearch(search: string): number | null {
  const raw = new URLSearchParams(search).get(T.guestbook.markParam);
  if (!raw || !/^[1-9][0-9]*$/.test(raw)) return null;
  const n = Number(raw);
  return validId(n) ? n : null;
}

export interface SharedMarks {
  // github: a pull wrote this list; none: the committed empty file (a
  // preview, a build with no token, a failed pull).
  source: 'github' | 'none';
  count: number;
  marks: Signature[];
}

const NONE: SharedMarks = { source: 'none', count: 0, marks: [] };

function parseShared(d: unknown): SharedMarks | null {
  const data = d as { v?: unknown; source?: unknown; marks?: unknown } | null;
  if (!data || data.v !== 1 || !Array.isArray(data.marks)) return null;
  const marks = data.marks.filter(isSignature);
  return { source: data.source === 'github' ? 'github' : 'none', count: marks.length, marks };
}

// The published marks, read once per page load. Missing file, bad
// JSON or no network: none, and the sheet shows the local ledger.
let shared: Promise<SharedMarks> | null = null;
export function readShared(): Promise<SharedMarks> {
  if (!shared) {
    shared = fetch(T.guestbook.shared.file, { cache: 'no-cache', credentials: 'omit' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: unknown) => parseShared(d) ?? NONE)
      .catch(() => NONE);
  }
  return shared;
}

// A receipt's read (DESIGN 6.14 Receipts: reading): fresh from the
// server every time, never from this browser's storage. null: the read
// failed or the file is malformed.
export async function readSnapshot(signal?: AbortSignal): Promise<SharedMarks | null> {
  try {
    const r = await fetch(T.guestbook.shared.file, { cache: 'no-store', credentials: 'omit', signal });
    if (!r.ok) return null;
    const snap = parseShared(await r.json());
    // A list read from GitHub replaces the page's copy for this visit.
    if (snap && snap.source === 'github') {
      shared = Promise.resolve(snap);
      window.dispatchEvent(new CustomEvent<SharedMarks>(SHARED_EVENT, { detail: snap }));
    }
    return snap;
  } catch {
    return null;
  }
}

// Identity (DESIGN 6.14 Receipts): an own mark and a shared mark are one
// pin when their issue numbers match, or, for an own mark stored before
// 1.11.0 with no number, when seed, name and line all match. A seed
// alone never merges two marks.
export function sameMark(own: Signature, pub: Signature): boolean {
  if (own.id !== undefined) return own.id === pub.id;
  return own.seed === pub.seed && own.name === pub.name && own.line === pub.line;
}

// Pin keys: an own mark by time and seed, a shared mark by number.
export function ownKey(sig: Signature): string {
  return `own:${sig.at}:${sig.seed}`;
}

export function sharedKey(id: number): string {
  return `mark:${id}`;
}
