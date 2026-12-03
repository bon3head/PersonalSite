// GuestbookSheet (DESIGN 6.14). A sheet in the router's sense (hash
// #guestbook over the current scene), not a page and not a card: the
// lane field is the surface. Two prompt lines with no labels above
// them, a pill to lock in, and a seed readout. The 3D motion lives in
// the field (src/motion/guestbook.ts); this panel moves in depth on
// translateZ under perspective, never on opacity.
//
// Storage (DESIGN 6.14, 1.10.0): lock-in keeps the mark in this browser
// at once, then publishes it; the done note says how that went. The
// count control opens every shared mark in place of the ledger.
//
// Receipts (DESIGN 6.14, 1.11.0): a filed mark's address is the scene
// path with the issue number and the guestbook hash. Opened with one, the
// sheet is a receipt: it reads the published list fresh, replays the
// lock-in with the mark's own seed when the list holds that number, and
// Show on field hands the pin to the pins layer.
import type { FormEvent, JSX, KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';
import { useEffect, useRef, useState } from 'react';
import { C } from '../copy';
import { T } from '../tokens.generated';
import type { Lanefield } from '../world/types';
import { createGuestbookDirector, type GuestbookDirector, type GuestbookPanelSource } from '../motion/guestbook';
import {
  REVEAL_MARK,
  makeSignature,
  markAddress,
  markFromSearch,
  publishSignature,
  readShared,
  readSignatures,
  readSnapshot,
  removeSignature,
  setSignatureId,
  sharedKey,
  storeSignature,
  type PublishResult,
  type SharedMarks,
  type Signature,
} from '../lib/guestbookStore';

type NoteId =
  | 'C-GB-PUBLIC'
  | 'C-GB-UNCONFIRMED'
  | 'C-GB-HELD'
  | 'C-GB-EMPTY'
  | 'C-GB-LIMIT'
  | 'C-GB-BURST'
  | 'C-GB-OFFLINE';

// DESIGN 6.14 Receipts: waiting.
const NOTE: Record<PublishResult, NoteId> = {
  public: 'C-GB-PUBLIC',
  unconfirmed: 'C-GB-UNCONFIRMED',
  held: 'C-GB-HELD',
  empty: 'C-GB-EMPTY',
  limit: 'C-GB-LIMIT',
  burst: 'C-GB-BURST',
  offline: 'C-GB-OFFLINE',
};

// A refusal the writer can fix by editing (Edit mark keeps both fields).
const EDITABLE: ReadonlySet<PublishResult> = new Set(['held', 'empty']);

// DESIGN 6.14 Receipts: reading.
type Receipt = { state: 'reading' } | { state: 'absent' } | { state: 'readfail' } | { state: 'found'; mark: Signature };
const RECEIPT_NOTE = { reading: 'C-GB-READING', absent: 'C-GB-ABSENT', readfail: 'C-GB-READFAIL' } as const;

export interface GuestbookSheetProps {
  isOpen: boolean;
  onRequestClose: () => void;
  field: Lanefield | null;
  finalFocusRef: RefObject<HTMLElement | null>;
}

type Stage = 'write' | 'locking' | 'done';

export default function GuestbookSheet(props: GuestbookSheetProps): JSX.Element | null {
  const { isOpen, field } = props;
  // mounted: rendered at all (stays true through the exit move).
  // shown: the panel sits at depth 0 (false is pushed back in depth).
  const [mounted, setMounted] = useState(isOpen);
  const [shown, setShown] = useState(false);
  const [stage, setStage] = useState<Stage>('write');
  const [name, setName] = useState('');
  const [line, setLine] = useState('');
  const [seedHex, setSeedHex] = useState('');
  const [ledger, setLedger] = useState<Signature[]>([]);
  const [shared, setShared] = useState<SharedMarks>({ source: 'none', count: 0, marks: [] });
  const [listOpen, setListOpen] = useState(false);
  const [note, setNote] = useState<PublishResult | null>(null);
  const [filedId, setFiledId] = useState<number | null>(null);
  const [stored, setStored] = useState(true);
  // The signature the done stage shows, for Edit mark to replace.
  const lastSig = useRef<Signature | null>(null);
  // Each Lock in is an attempt; a late answer for an older one never
  // changes the note of a newer one (review G16).
  const attempt = useRef(0);
  // Receipt mode: the mark number this open asked for, or null.
  const [receiptId, setReceiptId] = useState<number | null>(null);
  const [receipt, setReceipt] = useState<Receipt>({ state: 'reading' });
  // The mark the well shows now: a re-read passes through reading, so
  // the receipt state alone cannot say what is on screen.
  const shownRef = useRef<Signature | null>(null);
  // A receipt's fresh list has landed in this mount (L59).
  const freshRef = useRef(false);
  const [readNo, setReadNo] = useState(0);
  const revealed = useRef(false);
  const openedAt = useRef(0);
  const trapRef = useRef<HTMLInputElement | null>(null);
  const glyphRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLFormElement | null>(null);
  const nameRef = useRef<HTMLInputElement | null>(null);
  const lineRef = useRef<HTMLInputElement | null>(null);
  const doneRef = useRef<HTMLParagraphElement | null>(null);
  const directorRef = useRef<GuestbookDirector | null>(null);
  const directorFieldRef = useRef<Lanefield | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const liftRef = useRef(0);
  const panelSrc = (): GuestbookPanelSource | null =>
    panelRef.current ? { panel: panelRef.current, lift: () => liftRef.current } : null;

  // Keyboard (DESIGN 6.14, 1.6.0): the visual viewport tells how much of
  // the layout viewport the keyboard covers; the panel lifts by exactly
  // that on translateY, and the director re-frames the well above it.
  useEffect(() => {
    if (!mounted) return;
    const vv = window.visualViewport;
    const update = (): void => {
      const root = rootRef.current;
      if (!root) return;
      const panel = panelRef.current;
      const covered = vv ? root.clientHeight - (vv.offsetTop + vv.height) : 0;
      // The panel's resting gap to the layout bottom (keymap plus gutter);
      // over the keyboard it keeps one gutter (the panel's own inset).
      const restGap = panel ? root.clientHeight - (panel.offsetTop + panel.offsetHeight) : 0;
      const gutter = panel ? parseFloat(getComputedStyle(panel).left) || 0 : 0;
      const lift = covered > 0 ? Math.max(0, Math.round(covered + gutter - restGap)) : 0;
      if (lift !== liftRef.current) {
        liftRef.current = lift;
        root.style.setProperty('--jp-gb-lift', `${lift}px`);
      }
      // Compact (DESIGN 6.14 Keyboard, 1.9.0): while the keyboard is up
      // the panel condenses so the pin stays in view while typing.
      const kb = lift > 0 ? 'true' : 'false';
      if (root.dataset.kb !== kb) root.dataset.kb = kb;
      directorRef.current?.reframe();
    };
    update();
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      // A remount starts from no lift, so its first update always writes.
      liftRef.current = 0;
    };
  }, [mounted]);

  // Open and close. The director is created per open so it binds the
  // field as it is now (the field may arrive after first paint).
  useEffect(() => {
    if (isOpen) {
      setMounted(true);
      return;
    }
    const director = directorRef.current;
    if (!director) {
      setMounted(false);
      return;
    }
    setShown(false);
    let alive = true;
    void director.close().then(() => {
      document.documentElement.removeAttribute('data-gb');
      if (!alive) return;
      director.dispose();
      if (directorRef.current === director) directorRef.current = null;
      setMounted(false);
      // After Show on field the pins layer moves focus to the pin.
      if (revealed.current) revealed.current = false;
      else props.finalFocusRef.current?.focus();
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!mounted || !isOpen) return;
    const prev = directorRef.current;
    if (prev && directorFieldRef.current === field) return;
    if (prev) {
      // The field arrived while the sheet was open (deep link before
      // the engine started): rebind the director to it, keep the text.
      prev.dispose();
      const director = createGuestbookDirector(field, glyphRef.current, panelSrc());
      directorRef.current = director;
      directorFieldRef.current = field;
      director.onReadout(setSeedHex);
      director.open();
      if (receiptId === null && stage === 'write') director.setText(name);
      if (receiptId !== null && receipt.state === 'found') replay(director, receipt.mark);
      if (!panelRef.current?.contains(document.activeElement)) (nameRef.current ?? doneRef.current)?.focus();
      return;
    }
    const director = createGuestbookDirector(field, glyphRef.current, panelSrc());
    directorRef.current = director;
    directorFieldRef.current = field;
    director.onReadout(setSeedHex);
    attempt.current++;
    revealed.current = false;
    setReceiptId(markFromSearch(window.location.search));
    setReceipt({ state: 'reading' });
    setStage('write');
    setName('');
    setLine('');
    setLedger(readSignatures());
    setNote(null);
    setFiledId(null);
    setStored(true);
    lastSig.current = null;
    setListOpen(false);
    openedAt.current = performance.now();
    // A receipt's fresh read wins over the page-load read, whichever
    // lands last (DESIGN 6.14 Receipts: reading): once a fresh list is in,
    // the page-load answer is older whatever its source (BUG-LEDGER L59;
    // the pins layer keeps the same rule).
    void readShared().then((s) => {
      if (!freshRef.current) setShared(s);
    });
    document.documentElement.setAttribute('data-gb', 'open');
    shownRef.current = null;
    director.open();

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, isOpen, field]);

  // Receipt (DESIGN 6.14 Receipts: reading): read the published list
  // fresh on open and on Check again; never this browser's storage.
  useEffect(() => {
    if (!mounted || !isOpen || receiptId === null) return;
    const ctl = new AbortController();
    setReceipt({ state: 'reading' });
    void readSnapshot(ctl.signal).then((snap) => {
      if (ctl.signal.aborted) return;
      const director = directorRef.current;
      if (!snap || snap.source !== 'github') {
        forget(director);
        setReceipt({ state: 'readfail' });
        return;
      }
      // The fresh list is now this visit's list (readSnapshot also tells
      // the pins layer), so the count says the same.
      freshRef.current = true;
      setShared(snap);
      const mark = snap.marks.find((m) => m.id === receiptId);
      if (!mark) {
        forget(director);
        setReceipt({ state: 'absent' });
        return;
      }
      // Already shown: a re-read that still holds it replays nothing.
      const prev = shownRef.current;
      if (!prev || prev.seed !== mark.seed || prev.name !== mark.name) {
        if (director && prev) director.again();
        if (director) replay(director, mark);
      }
      setReceipt({ state: 'found', mark });
    });
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, isOpen, receiptId, readNo]);

  // The panel's height changes with the stage, and it reaches its
  // resting box once shown: re-frame the well and the dim (reduced
  // motion has no loop, so this is its only render of the final box).
  useEffect(() => {
    directorRef.current?.reframe();
  }, [stage, ledger, shown, note, listOpen, shared, receipt]);

  // One frame after mount the panel moves from depth to 0.
  useEffect(() => {
    if (!mounted || !isOpen) return;
    const raf = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(raf);
  }, [mounted, isOpen]);

  // The panel is visibility hidden until shown; focus the prompt then.
  useEffect(() => {
    if (!shown || !isOpen) return;
    const root = panelRef.current;
    if (root && !root.contains(document.activeElement)) (nameRef.current ?? doneRef.current)?.focus();
  }, [shown, isOpen]);

  // Modal: focus that lands outside the sheet (the Contact sheet
  // returning its focus as it closes) comes back to the prompt.
  useEffect(() => {
    if (!mounted || !isOpen) return;
    const onFocusIn = (e: FocusEvent): void => {
      const root = panelRef.current?.closest('.jp-gb');
      if (root && e.target instanceof Node && !root.contains(e.target)) {
        (nameRef.current ?? doneRef.current)?.focus();
      }
    };
    // Escape closes from anywhere, focus inside the sheet or not.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      props.onRequestClose();
    };
    document.addEventListener('focusin', onFocusIn);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, isOpen]);

  useEffect(
    () => () => {
      document.documentElement.removeAttribute('data-gb');
      directorRef.current?.dispose();
      directorRef.current = null;
    },
    [],
  );

  if (!mounted) return null;

  function onName(value: string): void {
    setName(value);
    directorRef.current?.setText(value);
  }

  async function lockIn(e: FormEvent): Promise<void> {
    e.preventDefault();
    const director = directorRef.current;
    if (receiptId !== null || !director || stage !== 'write') return;
    if (!name.trim()) {
      nameRef.current?.focus();
      return;
    }
    // Read the bot friction now, while the form is still there (G16).
    const ticket = ++attempt.current;
    const extra = { hp: trapRef.current?.value ?? '', fillMs: performance.now() - openedAt.current };
    setStage('locking');
    const seed = await director.lock();
    if (ticket !== attempt.current) return;
    const sig = makeSignature(name, line, seed);
    const keep = await storeSignature(sig);
    lastSig.current = sig;
    setStored(keep.ok);
    setLedger(readSignatures());
    setNote(null);
    setFiledId(null);
    setStage('done');
    setTimeout(() => doneRef.current?.focus(), 0);
    // The shared copy never holds up the done stage (6.14 Storage). A
    // filed mark keeps its number in the ledger even when the answer
    // arrives after a newer attempt (Receipts: recovery).
    void publishSignature(sig, extra).then(({ result, id }) => {
      if (id !== undefined) setSignatureId(sig, id);
      if (ticket !== attempt.current) return;
      setLedger(readSignatures());
      setNote(result);
      setFiledId(id ?? null);
    });
  }

  function again(): void {
    attempt.current++;
    // Edit mark (Receipts: waiting): both fields stay, and the refused
    // signature leaves the ledger so the retry leaves no second pin.
    const edit = note !== null && EDITABLE.has(note);
    if (edit && lastSig.current) removeSignature(lastSig.current);
    lastSig.current = null;
    if (!edit) {
      setName('');
      setLine('');
    }
    setNote(null);
    setFiledId(null);
    setStored(true);
    setLedger(readSignatures());
    // Edit mark keeps the fill timer running from the first open, so a
    // quick fix is not read as a bot (6.14 Shared marks: minFillMs).
    if (!edit) openedAt.current = performance.now();
    setStage('write');
    directorRef.current?.again();
    if (edit) directorRef.current?.setText(name);
    setTimeout(() => nameRef.current?.focus(), 0);
  }

  // Receipt: the field replays the writer's lock-in with the mark's own
  // seed (DESIGN 6.14 Receipts: reveal).
  function replay(director: GuestbookDirector, mark: Signature): void {
    shownRef.current = mark;
    director.setText(mark.name);
    void director.lock({ seed: mark.seed, key: sharedKey(mark.id as number) });
  }

  // A receipt that no longer finds its mark clears the name from the
  // well: nothing the list stopped holding stays on screen.
  function forget(director: GuestbookDirector | null): void {
    if (!director || !shownRef.current) return;
    shownRef.current = null;
    director.again();
    director.setText('');
  }

  function showOnField(): void {
    if (receipt.state !== 'found') return;
    revealed.current = true;
    window.dispatchEvent(new CustomEvent(REVEAL_MARK, { detail: receipt.mark }));
    props.onRequestClose();
  }

  // Tab stays inside the sheet (aria-modal).
  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>): void {
    if (e.key !== 'Tab' || !panelRef.current) return;
    const items = Array.from(
      panelRef.current.querySelectorAll<HTMLElement>('a[href], input:not([readonly]), button:not([disabled]), [tabindex="-1"][data-gb-focus]'),
    ).filter((el) => el.tabIndex >= 0);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  const locked = stage !== 'write';
  // The count and the list describe the same published rows (G14).
  const all = shared.marks;
  const countLabel = `${shared.count} ${shared.count === 1 ? C['C-GB-COUNT-ONE'] : C['C-GB-COUNT']}`;
  const countControl =
    shared.count > 0 ? (
      <button
        type="button"
        className="jp-gb-count"
        aria-expanded={listOpen}
        aria-controls="jp-gb-all"
        onClick={() => setListOpen((v) => !v)}
      >
        {countLabel}
      </button>
    ) : null;
  const allList = listOpen && shared.count > 0 ? (
    <ul className="jp-gb-ledger jp-gb-ledger--all" id="jp-gb-all" aria-label={C['C-GB-ALL']}>
      {all.map((sig) => (
        <li key={`${sig.at}-${sig.seed}`}>
          <span className="jp-gb-ledger-name">{sig.name}</span>
          {sig.line && <span className="jp-gb-ledger-line">{sig.line}</span>}
        </li>
      ))}
    </ul>
  ) : null;

  function receiptView(): JSX.Element {
    const found = receipt.state === 'found' ? receipt.mark : null;
    const canShow = !!found && !!field?.guestbook;
    return (
      <>
        {/* One status region for every receipt state, mounted once, so the
            found result is announced like the others. A found mark's name
            is the visitor's words: C-GB-FOUND under it is the status
            (DESIGN 6.14 Receipts). */}
        <div className="jp-gb-receipt" role="status">
          <p className="jp-gb-done" tabIndex={-1} data-gb-focus ref={doneRef}>
            {found ? found.name : C[RECEIPT_NOTE[receipt.state as keyof typeof RECEIPT_NOTE]]}
          </p>
          {found?.line && <p className="jp-gb-receipt-line">{found.line}</p>}
          {found && <p className="jp-gb-note">{C['C-GB-FOUND']}</p>}
        </div>
        <div className="jp-gb-row">
          {found && (
            <button
              type="button"
              className="jp-gb-pill jp-gb-pill--primary"
              onClick={canShow ? showOnField : props.onRequestClose}
            >
              <span className="jp-gb-dot" aria-hidden="true" />
              <span>{C[canShow ? 'C-GB-SHOW' : 'C-GB-CLOSE']}</span>
            </button>
          )}
          <button
            type="button"
            className={found ? 'jp-gb-pill' : 'jp-gb-pill jp-gb-pill--primary'}
            aria-disabled={receipt.state === 'reading'}
            onClick={() => {
              if (receipt.state !== 'reading') setReadNo((n) => n + 1);
            }}
          >
            {!found && <span className="jp-gb-dot" aria-hidden="true" />}
            <span>{C['C-GB-CHECK']}</span>
          </button>
          {!found && (
            <button type="button" className="jp-gb-pill" onClick={props.onRequestClose}>
              <span>{C['C-GB-CLOSE']}</span>
            </button>
          )}
          {found && field?.guestbook && (
            <span className="jp-gb-seed">
              <span>{C['C-GB-SEED']}</span> <span className="jp-gb-seed-hex">{seedHex}</span>
            </span>
          )}
        </div>
      </>
    );
  }

  return (
    <div
      className="jp-gb"
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={C['C-GB-LABEL']}
      data-shown={shown ? 'true' : 'false'}
      onKeyDown={onKeyDown}
    >
      <div className="jp-gb-catch" aria-hidden="true" onClick={props.onRequestClose} />
      <div className="jp-gb-signing" aria-hidden="true" ref={glyphRef} />
      <form className="jp-gb-panel" ref={panelRef} onSubmit={(e) => void lockIn(e)} noValidate>
        {receiptId !== null && receiptView()}
        {receiptId === null && stage !== 'done' && (
          <>
            <div className="jp-gb-prompt jp-gb-prompt--name">
              <span className="jp-gb-caret" aria-hidden="true" />
              <input
                ref={nameRef}
                className="jp-gb-input jp-gb-input--name"
                aria-label={C['C-GB-NAME']}
                placeholder={C['C-GB-NAME']}
                value={name}
                maxLength={T.guestbook.nameMaxChars}
                autoComplete="off"
                autoCapitalize="words"
                spellCheck={false}
                enterKeyHint="next"
                readOnly={locked}
                onChange={(e) => onName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (name.trim()) lineRef.current?.focus();
                  }
                }}
              />
            </div>
            <div className="jp-gb-prompt jp-gb-prompt--line">
              <span className="jp-gb-caret" aria-hidden="true" />
              <input
                ref={lineRef}
                className="jp-gb-input jp-gb-input--line"
                aria-label={C['C-GB-LINE']}
                placeholder={C['C-GB-LINE']}
                value={line}
                maxLength={T.guestbook.lineMaxChars}
                autoComplete="off"
                enterKeyHint="done"
                readOnly={locked}
                onChange={(e) => setLine(e.target.value)}
              />
            </div>
            <input
              ref={trapRef}
              className="jp-gb-trap"
              name="website"
              defaultValue=""
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
            />
            {allList}
            <p className="jp-gb-note jp-gb-disclose">{C['C-GB-DISCLOSE']}</p>
            <div className="jp-gb-row">
              <button
                type="submit"
                className="jp-gb-pill jp-gb-pill--primary"
                aria-disabled={!name.trim() || locked}
              >
                <span className="jp-gb-dot" aria-hidden="true" />
                <span>{C['C-GB-LOCK']}</span>
              </button>
              <span className="jp-gb-seed">
                <span>{C['C-GB-SEED']}</span> <span className="jp-gb-seed-hex">{seedHex}</span>
              </span>
              {countControl}
            </div>
          </>
        )}
        {receiptId === null && stage === 'done' && (
          <>
            <p className="jp-gb-done" role="status" tabIndex={-1} data-gb-focus ref={doneRef}>
              {C['C-GB-DONE']}
            </p>
            <p className="jp-gb-note" aria-live="polite">
              {note ? C[NOTE[note]] : C['C-GB-SENDING']}
              {note === 'public' && filedId !== null && (
                <>
                  {' '}
                  <a className="jp-gb-link" href={markAddress(filedId)}>
                    {C['C-GB-LINK']}
                  </a>
                </>
              )}
              {!stored && <> {C['C-GB-NOSTORE']}</>}
            </p>
            {allList ?? (
              <ul className="jp-gb-ledger" aria-label={C['C-GB-LEDGER']}>
                {ledger.map((sig) => (
                  <li key={`${sig.at}-${sig.seed}`}>
                    <span className="jp-gb-ledger-name">{sig.name}</span>
                    {sig.line && <span className="jp-gb-ledger-line">{sig.line}</span>}
                  </li>
                ))}
              </ul>
            )}
            <div className="jp-gb-row">
              <button type="button" className="jp-gb-pill jp-gb-pill--primary" onClick={again}>
                <span className="jp-gb-dot" aria-hidden="true" />
                <span>{C[note !== null && EDITABLE.has(note) ? 'C-GB-EDIT' : 'C-GB-AGAIN']}</span>
              </button>
              <button type="button" className="jp-gb-pill" onClick={props.onRequestClose}>
                <span>{C['C-GB-CLOSE']}</span>
              </button>
              <span className="jp-gb-seed">
                <span>{C['C-GB-SEED']}</span> <span className="jp-gb-seed-hex">{seedHex}</span>
              </span>
              {countControl}
            </div>
          </>
        )}
      </form>
    </div>
  );
}
