import type { EditorCommands } from '../editor';
import { applyAction } from './actions';
import type { KeyboardHandle, KeyboardOptions } from './index';
import { buildLayout, type Chip, type Key, type KeyAction, type KeyboardState } from './layout';
import { repeatDelay } from './repeat';
import { HOLD_MS, SpacePad } from './space';
import { recentVariables } from './variables';
import './keyboard.css';

/** Best effort: the browser throws if the pointer is already gone. */
function capture(el: HTMLElement, pointerId: number): void {
  try {
    el.setPointerCapture?.(pointerId);
  } catch {
    // no capture; pointerup on the key itself still ends the touch
  }
}

/** A finger that moves this far is scrolling, not tapping. */
const TAP_SLOP_PX = 10;

interface PadTouch {
  button: HTMLElement;
  pointerId: number;
  track: SpacePad;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Keyboard D. Buttons never take focus, so the sheet keeps its cursor.
 * A finger acts on pointerdown, except chips (on a tap, so scrolling their
 * row presses nothing) and the ABC layer's space (a cursor pad). A click with
 * no pointer before it (keyboard or screen-reader activation) acts on click.
 */
/** Both layers' height at 100% (spec: Phone keyboard → Look → Size). */
const KEYBOARD_HEIGHT_PX = 268;

export function mountKeyboard(
  host: HTMLElement,
  commands: EditorCommands,
  options: KeyboardOptions,
): KeyboardHandle {
  const state: KeyboardState = {
    layer: 'numbers',
    shift: false,
    ...options,
    variables: recentVariables(commands.getText()),
  };
  const root = document.createElement('div');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Keyboard');
  host.append(root);

  let actions = new Map<HTMLElement, KeyAction>();
  let cursorPads = new Set<HTMLElement>();
  let pointerHandled: HTMLElement | null = null;
  /** The touch on the space bar now in progress, if any. */
  let pad: PadTouch | null = null;
  let repeatingKeys = new Set<HTMLElement>();
  /** Chips: act only on a tap, so a swipe that scrolls their row presses nothing. */
  let tapOnly = new Set<HTMLElement>();
  let tap: { button: HTMLElement; pointerId: number; x: number; y: number } | null = null;
  /** Keys with a hold alternative (ABC layer's 0): what holding them types. */
  let holdKeys = new Map<HTMLElement, KeyAction>();
  /** The touch on such a key now in progress, if any. */
  let press: { button: HTMLElement; pointerId: number; timer: ReturnType<typeof setTimeout>; fired: boolean } | null =
    null;
  /** The held repeating key (⌫), if any. */
  let held: { pointerId: number; timer: ReturnType<typeof setTimeout> } | null = null;

  function run(action: KeyAction): void {
    applyAction(action, commands);
    refreshVariables();
    if (action.kind === 'layer') {
      state.layer = action.layer;
      state.shift = false;
    } else if (action.kind === 'shift') {
      state.shift = !state.shift;
    } else if (state.shift && action.kind === 'text' && /^\p{Lu}$/u.test(action.text)) {
      state.shift = false;
    } else {
      return;
    }
    render();
  }

  function button(label: string, aria: string, className: string, action: KeyAction): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.tabIndex = -1;
    b.className = className;
    b.textContent = label;
    b.setAttribute('aria-label', aria);
    actions.set(b, action);
    return b;
  }

  function keyButton(k: Key): HTMLButtonElement {
    const b = button(k.label, k.aria, `kb-key kb-${k.style}`, k.action);
    b.style.flex = String(k.flex);
    if (k.repeat) repeatingKeys.add(b);
    if (k.hold) {
      holdKeys.set(b, k.hold.action);
      const hint = document.createElement('span');
      hint.className = 'kb-hint';
      hint.setAttribute('aria-hidden', 'true');
      hint.textContent = k.hold.label;
      b.append(hint);
    }
    if (k.cursorPad) {
      cursorPads.add(b);
      b.classList.add('kb-pad');
    }
    return b;
  }

  function chipButton(c: Chip): HTMLButtonElement {
    const b = button(c.label, c.label, `kb-chip kb-${c.tone}`, c.action);
    b.dataset.chip = c.label;
    tapOnly.add(b);
    return b;
  }

  /** The current layer's key height scale, from the options, clamped to 0.7–1.5. */
  function heightScale(): number {
    const v = state.layer === 'numbers' ? options.numbersHeight : options.lettersHeight;
    return typeof v === 'number' && Number.isFinite(v) ? Math.min(1.5, Math.max(0.7, v)) : 1;
  }

  function render(): void {
    const layout = buildLayout(state);
    endPad(false);
    stopRepeat();
    actions = new Map();
    cursorPads = new Set();
    repeatingKeys = new Set();
    tapOnly = new Set();
    endPress(false);
    holdKeys = new Map();
    tap = null;
    root.style.setProperty('--kb-scale', String(heightScale()));
    root.style.setProperty('--kb-height', `${Math.round(KEYBOARD_HEIGHT_PX * heightScale())}px`);
    root.className = `kb kb-${state.layer}${layout.round ? ' kb-round' : ''}${state.hand === 'left' ? ' kb-left' : ''}`;
    root.replaceChildren(
      ...layout.chipRows.map((row) => {
        const div = document.createElement('div');
        div.className = 'kb-chips';
        div.append(...row.map(chipButton));
        return div;
      }),
      ...layout.keyRows.map((row, i) => {
        const div = document.createElement('div');
        div.className = 'kb-row';
        div.dataset.row = String(i);
        div.append(...row.map(keyButton));
        return div;
      }),
    );
  }

  /** Rebuilds only the chip rows when the sheet's variables change, so a held key keeps working. */
  function refreshVariables(): void {
    const next = recentVariables(commands.getText());
    const now = state.variables ?? [];
    if (next.length === now.length && next.every((v, i) => v === now[i])) return;
    state.variables = next;
    const rows = root.querySelectorAll<HTMLElement>('.kb-chips');
    buildLayout(state).chipRows.forEach((row, i) => {
      if (rows[i]) rows[i].replaceChildren(...row.map(chipButton));
    });
  }

  const target = (e: Event) => (e.target as Element | null)?.closest<HTMLElement>('button') ?? null;

  function onPointerDown(e: PointerEvent): void {
    const b = target(e);
    const action = b && actions.get(b);
    if (!b || !action) return;
    e.preventDefault(); // keep focus (and the cursor) in the sheet
    pointerHandled = b;
    if (cursorPads.has(b)) return startPad(b, e);
    if (tapOnly.has(b)) {
      tap = { button: b, pointerId: e.pointerId, x: e.clientX, y: e.clientY };
      return;
    }
    const alt = holdKeys.get(b);
    if (alt) return startPress(b, e.pointerId, alt);
    run(action);
    if (repeatingKeys.has(b)) {
      // Capture, so the lift still reaches us if the finger slides off the keyboard.
      capture(b, e.pointerId);
      startRepeat(action, e.pointerId);
    }
  }

  function startRepeat(action: KeyAction, pointerId: number): void {
    stopRepeat();
    const step = (done: number) => {
      held = {
        pointerId,
        timer: setTimeout(() => {
          run(action);
          step(done + 1);
        }, repeatDelay(done)),
      };
    };
    step(0);
  }

  function stopRepeat(): void {
    if (held) clearTimeout(held.timer);
    held = null;
  }

  function startPad(b: HTMLElement, e: PointerEvent): void {
    endPad(false);
    capture(b, e.pointerId);
    const timer = setTimeout(() => {
      if (!pad) return;
      pad.track.hold();
      pad.button.classList.add('kb-pad-active');
    }, HOLD_MS);
    pad = { button: b, pointerId: e.pointerId, track: new SpacePad(e.clientX), timer };
  }

  const movedTooFar = (e: PointerEvent, t: { x: number; y: number }) =>
    Math.hypot(e.clientX - t.x, e.clientY - t.y) >= TAP_SLOP_PX;

  function onPointerMove(e: PointerEvent): void {
    if (tap && e.pointerId === tap.pointerId && movedTooFar(e, tap)) tap = null;
    if (!pad || e.pointerId !== pad.pointerId) return;
    const steps = pad.track.move(e.clientX);
    if (pad.track.cursorMode) pad.button.classList.add('kb-pad-active');
    for (let i = 0; i < Math.abs(steps); i++) commands.moveCursor(steps < 0 ? 'left' : 'right');
  }

  function onPointerEnd(e: PointerEvent): void {
    if (tap && e.pointerId === tap.pointerId) {
      const t = tap;
      tap = null;
      const action = actions.get(t.button);
      if (e.type === 'pointerup' && !movedTooFar(e, t) && action) run(action);
    }
    if (held && e.pointerId === held.pointerId) stopRepeat();
    if (press && e.pointerId === press.pointerId) endPress(e.type === 'pointerup');
    if (!pad || e.pointerId !== pad.pointerId) return;
    endPad(e.type === 'pointerup');
  }

  function startPress(b: HTMLElement, pointerId: number, alt: KeyAction): void {
    endPress(false);
    capture(b, pointerId);
    const p = { button: b, pointerId, fired: false, timer: setTimeout(() => {}, 0) };
    p.timer = setTimeout(() => {
      p.fired = true;
      run(alt);
    }, HOLD_MS);
    press = p;
  }

  /** Finish a touch on a key with a hold alternative: a lift before the hold types the key. */
  function endPress(lifted: boolean): void {
    if (!press) return;
    const { button: b, timer, fired } = press;
    press = null;
    clearTimeout(timer);
    const action = actions.get(b);
    if (lifted && !fired && action) run(action);
  }

  /** Finish the space-bar touch; `typed` is true when the finger lifted normally. */
  function endPad(typed: boolean): void {
    if (!pad) return;
    const { button: b, track, timer } = pad;
    pad = null;
    clearTimeout(timer);
    b.classList.remove('kb-pad-active');
    if (typed && track.release() === 'space') {
      const action = actions.get(b);
      if (action) run(action);
    }
  }

  function onClick(e: MouseEvent): void {
    const b = target(e);
    if (!b) return;
    // The click after a pointerdown we already handled (the button may have been re-rendered).
    if (pointerHandled && e.detail > 0) {
      pointerHandled = null;
      return;
    }
    pointerHandled = null;
    const action = actions.get(b);
    if (action) run(action);
  }

  root.addEventListener('pointerdown', onPointerDown);
  root.addEventListener('pointermove', onPointerMove);
  root.addEventListener('pointerup', onPointerEnd);
  root.addEventListener('pointercancel', onPointerEnd);
  root.addEventListener('lostpointercapture', onPointerEnd);
  root.addEventListener('click', onClick);
  render();

  return {
    refresh(): void {
      refreshVariables();
    },
    setOptions(next: KeyboardOptions): void {
      Object.assign(state, next);
      options = next;
      render();
    },
    destroy(): void {
      endPress(false);
      endPad(false);
      stopRepeat();
      root.removeEventListener('pointerdown', onPointerDown);
      root.removeEventListener('pointermove', onPointerMove);
      root.removeEventListener('pointerup', onPointerEnd);
      root.removeEventListener('pointercancel', onPointerEnd);
      root.removeEventListener('lostpointercapture', onPointerEnd);
      root.removeEventListener('click', onClick);
      root.remove();
    },
  };
}
