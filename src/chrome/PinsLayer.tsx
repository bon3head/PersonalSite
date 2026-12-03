// PinsLayer (DESIGN 6.14 Pins, 1.9.0; shared marks 1.10.0; receipts
// 1.11.0). Every signature stored in this browser, plus the
// guestbook.shared.pinsShown newest shared marks it does not already
// hold, is a pin on every scene: a disc on a lane tip with the name
// beside it. Each pin is a button whose text is the name; activating it
// shows the signature's line under it (aria-expanded, aria-controls).
// An own pin also says where it comes from (C-GB-LOCAL) and, once filed,
// links to its address. A mark revealed from a receipt takes the first
// shared slot for the rest of the visit, opens, and takes focus.
// The layer sits above the field and below every sheet, and hides only
// while the guestbook sheet is open. Positions, colors and link lanes
// come from the controller in src/motion/pins.ts.
import type { JSX } from 'react';
import { useEffect, useRef, useState } from 'react';
import { C } from '../copy';
import type { Lanefield } from '../world/types';
import { createPinsLayer, type PinsLayer as PinsController } from '../motion/pins';
import {
  REVEAL_MARK,
  SHARED_EVENT,
  markAddress,
  ownKey,
  readShared,
  readSignatures,
  sameMark,
  sharedKey,
  SIGNATURES_EVENT,
  validId,
  type Signature,
} from '../lib/guestbookStore';
import { T } from '../tokens.generated';

export interface PinsLayerProps {
  field: Lanefield | null;
}

export interface Pin {
  sig: Signature;
  key: string;
  own: boolean;
}

// Which marks are pins, in placement order, and which pin is open and
// takes focus (DESIGN 6.14 Pins, Shared marks, Receipts). Pure, so the
// identity rules are testable (tests/pins.property.test.ts P-PIN-2).
// Own marks first (placed first, so the newest takes the signing pin's
// spot), then the shared slots: the revealed mark first, then the newest
// shared marks, none that is already an own pin. A revealed mark that is
// also this browser's own opens as the own pin.
export function pinList(
  own: readonly Signature[],
  others: readonly Signature[],
  featured: Signature | null,
  openAt: string | null,
  focusKey: string | null,
): { pins: Pin[]; openKey: string | null; focus: string | null } {
  const ownPins: Pin[] = own.map((sig) => ({ sig, key: ownKey(sig), own: true }));
  const candidates = featured ? [featured, ...others.filter((s) => s.id !== featured.id)] : others;
  const sharedPins: Pin[] = candidates
    .filter((s) => validId(s.id) && !own.some((o) => sameMark(o, s)))
    .slice(0, T.guestbook.shared.pinsShown)
    .map((sig) => ({ sig, key: sharedKey(sig.id as number), own: false }));
  const ownOfFeatured = featured ? ownPins.find((p) => sameMark(p.sig, featured)) : undefined;
  const featuredKey = sharedKey(featured?.id ?? 0);
  return {
    pins: [...ownPins, ...sharedPins],
    openKey: ownOfFeatured && openAt === featuredKey ? ownOfFeatured.key : openAt,
    focus: ownOfFeatured && focusKey === featuredKey ? ownOfFeatured.key : focusKey,
  };
}

export default function PinsLayer({ field }: PinsLayerProps): JSX.Element | null {
  // Read after mount: the prerendered HTML has no ledger, so the first
  // client render must match it (hydration), then the pins arrive.
  const [own, setOwn] = useState<Signature[]>([]);
  const [others, setOthers] = useState<Signature[]>([]);
  const [featured, setFeatured] = useState<Signature | null>(null);
  const [openAt, setOpenAt] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const ctlRef = useRef<PinsController | null>(null);

  // The ledger changes on sign (this tab) and in other tabs (storage).
  useEffect(() => {
    const reload = (): void => setOwn(readSignatures());
    reload();
    let alive = true;
    // A receipt's fresh read (onShared) wins over this page-load read,
    // whichever lands last (DESIGN 6.14 Receipts: reading).
    let fresh = false;
    void readShared().then((s) => {
      if (alive && !fresh) setOthers(s.marks);
    });
    const onStorage = (e: StorageEvent): void => {
      if (e.key === null || e.key === T.guestbook.storageKey) reload();
    };
    // Show on field (DESIGN 6.14 Receipts: reveal).
    const onReveal = (e: Event): void => {
      const mark = (e as CustomEvent<Signature>).detail;
      if (!mark || !validId(mark.id)) return;
      setFeatured(mark);
      setOpenAt(sharedKey(mark.id));
      setFocusKey(sharedKey(mark.id));
    };
    // A receipt read a fresh list: a mark it no longer holds leaves the
    // field in this visit too (DESIGN 6.14 Receipts: reading).
    const onShared = (e: Event): void => {
      const marks = (e as CustomEvent<{ marks: Signature[] }>).detail?.marks;
      if (!Array.isArray(marks)) return;
      fresh = true;
      setOthers(marks);
      setFeatured((f) => (f && marks.some((m) => m.id === f.id) ? f : null));
    };
    window.addEventListener(SIGNATURES_EVENT, reload);
    window.addEventListener('storage', onStorage);
    window.addEventListener(REVEAL_MARK, onReveal);
    window.addEventListener(SHARED_EVENT, onShared);
    return () => {
      alive = false;
      window.removeEventListener(SIGNATURES_EVENT, reload);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(REVEAL_MARK, onReveal);
      window.removeEventListener(SHARED_EVENT, onShared);
    };
  }, []);

  useEffect(() => {
    const list = listRef.current;
    if (!field?.guestbook || !list) return;
    const ctl = createPinsLayer(field, list);
    ctlRef.current = ctl;
    return () => {
      ctl.dispose();
      ctlRef.current = null;
    };
  }, [field]);

  const { pins, openKey, focus: wantFocus } = pinList(own, others, featured, openAt, focusKey);
  const keyList = pins.map((p) => p.key).join(',');

  useEffect(() => {
    ctlRef.current?.setSeeds(
      pins.map((p) => p.sig.seed),
      pins.map((p) => p.key),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyList, field]);

  // Focus follows the reveal once the sheet is gone and the pin is placed
  // (DESIGN 6.14 Receipts). Gives up after the travel and cadence beats.
  useEffect(() => {
    if (!wantFocus) return;
    let raf = 0;
    const start = performance.now();
    const limit = T.motion.ms.travel + T.motion.ms.wordCadence;
    const tick = (): void => {
      const li = listRef.current?.querySelector<HTMLElement>(`[data-pin-key="${wantFocus}"]`);
      const open = document.documentElement.dataset.gb === 'open';
      if (li && !open && li.dataset.placed === 'true') {
        li.querySelector<HTMLButtonElement>('.jp-pin-hit')?.focus();
        setFocusKey(null);
        return;
      }
      if (performance.now() - start > limit) {
        setFocusKey(null);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [wantFocus]);

  if (!field?.guestbook || pins.length === 0) return <ul className="jp-pins" ref={listRef} hidden />;

  return (
    <ul className="jp-pins" ref={listRef} aria-label={C['C-GB-LEDGER']}>
      {pins.map(({ sig, key, own: mine }) => {
        const lineId = `jp-pin-line-${key.replace(/[^a-z0-9]/gi, '-')}`;
        const expanded = openKey === key;
        const expands = !!sig.line || mine;
        return (
          <li key={key} className="jp-pin" data-pin data-pin-key={key} data-own={mine ? 'true' : 'false'}>
            <span className="jp-pin-dot" aria-hidden="true" />
            <button
              type="button"
              className="jp-pin-hit"
              aria-expanded={expands ? expanded : undefined}
              aria-controls={expands ? lineId : undefined}
              onClick={() => setOpenAt(expanded ? null : key)}
            >
              <span className="jp-pin-label">{sig.name}</span>
            </button>
            {expands && (
              <p className="jp-pin-line" id={lineId} hidden={!expanded}>
                {sig.line && <span className="jp-pin-text">{sig.line}</span>}
                {mine && <span className="jp-pin-from">{C['C-GB-LOCAL']}</span>}
                {mine && validId(sig.id) && (
                  <a className="jp-pin-link" href={markAddress(sig.id)}>
                    {C['C-GB-LINK']}
                  </a>
                )}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
