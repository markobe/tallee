import type { EditorCommands } from '../editor';
import { applyAction } from './actions';
import type { KeyboardHandle, KeyboardOptions } from './index';
import { buildLayout, type Chip, type Key, type KeyAction, type KeyboardState } from './layout';
import { HOLD_MS, SpacePad } from './space';
import './keyboard.css';

interface PadTouch {
  button: HTMLElement;
  pointerId: number;
  track: SpacePad;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Keyboard B. Buttons never take focus, so the sheet keeps its cursor.
 * A finger acts on pointerdown; a click with no pointer before it
 * (keyboard or screen-reader activation) acts on click.
 */
export function mountKeyboard(
  host: HTMLElement,
  commands: EditorCommands,
  options: KeyboardOptions,
): KeyboardHandle {
  const state: KeyboardState = { layer: 'numbers', shift: false, ...options };
  const root = document.createElement('div');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Keyboard');
  host.append(root);

  let actions = new Map<HTMLElement, KeyAction>();
  let cursorPads = new Set<HTMLElement>();
  let pointerHandled: HTMLElement | null = null;
  /** The touch on the space bar now in progress, if any. */
  let pad: PadTouch | null = null;

  function run(action: KeyAction): void {
    applyAction(action, commands);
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
    if (k.cursorPad) {
      cursorPads.add(b);
      b.classList.add('kb-pad');
    }
    return b;
  }

  function chipButton(c: Chip): HTMLButtonElement {
    const b = button(c.label, c.label, `kb-chip kb-${c.tone}`, c.action);
    b.dataset.chip = c.label;
    return b;
  }

  function render(): void {
    const layout = buildLayout(state);
    endPad(false);
    actions = new Map();
    cursorPads = new Set();
    root.className = `kb kb-${state.layer}${state.hand === 'left' ? ' kb-left' : ''}`;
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

  const target = (e: Event) => (e.target as Element | null)?.closest<HTMLElement>('button') ?? null;

  function onPointerDown(e: PointerEvent): void {
    const b = target(e);
    const action = b && actions.get(b);
    if (!b || !action) return;
    e.preventDefault(); // keep focus (and the cursor) in the sheet
    pointerHandled = b;
    if (cursorPads.has(b)) return startPad(b, e);
    run(action);
  }

  function startPad(b: HTMLElement, e: PointerEvent): void {
    endPad(false);
    b.setPointerCapture?.(e.pointerId);
    const timer = setTimeout(() => {
      if (!pad) return;
      pad.track.hold();
      pad.button.classList.add('kb-pad-active');
    }, HOLD_MS);
    pad = { button: b, pointerId: e.pointerId, track: new SpacePad(e.clientX), timer };
  }

  function onPointerMove(e: PointerEvent): void {
    if (!pad || e.pointerId !== pad.pointerId) return;
    const steps = pad.track.move(e.clientX);
    if (pad.track.cursorMode) pad.button.classList.add('kb-pad-active');
    for (let i = 0; i < Math.abs(steps); i++) commands.moveCursor(steps < 0 ? 'left' : 'right');
  }

  function onPointerEnd(e: PointerEvent): void {
    if (!pad || e.pointerId !== pad.pointerId) return;
    endPad(e.type === 'pointerup');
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
  root.addEventListener('click', onClick);
  render();

  return {
    setOptions(next: KeyboardOptions): void {
      Object.assign(state, next);
      render();
    },
    destroy(): void {
      endPad(false);
      root.removeEventListener('pointerdown', onPointerDown);
      root.removeEventListener('pointermove', onPointerMove);
      root.removeEventListener('pointerup', onPointerEnd);
      root.removeEventListener('pointercancel', onPointerEnd);
      root.removeEventListener('click', onClick);
      root.remove();
    },
  };
}
