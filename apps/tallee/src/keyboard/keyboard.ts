import type { EditorCommands } from '../editor';
import { applyAction } from './actions';
import type { KeyboardHandle, KeyboardOptions } from './index';
import { buildLayout, type Chip, type Key, type KeyAction, type KeyboardState } from './layout';
import './keyboard.css';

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
  let pointerHandled: HTMLElement | null = null;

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
    return b;
  }

  function chipButton(c: Chip): HTMLButtonElement {
    const b = button(c.label, c.label, `kb-chip kb-${c.tone}`, c.action);
    b.dataset.chip = c.label;
    return b;
  }

  function render(): void {
    const layout = buildLayout(state);
    actions = new Map();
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
    run(action);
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
  root.addEventListener('click', onClick);
  render();

  return {
    setOptions(next: KeyboardOptions): void {
      Object.assign(state, next);
      render();
    },
    destroy(): void {
      root.removeEventListener('pointerdown', onPointerDown);
      root.removeEventListener('click', onClick);
      root.remove();
    },
  };
}
