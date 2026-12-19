// @vitest-environment jsdom
// Spec: Front end → Phone keyboard. The mounted keyboard drives EditorCommands.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TextEditorCommands } from '../editor/text-commands';
import { mountKeyboard, type KeyboardHandle } from '.';

let host: HTMLElement;
let ed: TextEditorCommands;
let kb: KeyboardHandle;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  ed = new TextEditorCommands('');
  kb = mountKeyboard(host, ed, { hand: 'right', decimalSeparator: 'point' });
});
afterEach(() => {
  kb.destroy();
  host.remove();
});

const key = (name: string) => {
  const el = host.querySelector<HTMLButtonElement>(`button[aria-label="${CSS.escape(name)}"]`);
  if (!el) throw new Error(`no key "${name}"`);
  return el;
};
const press = (...names: string[]) => names.forEach((n) => key(n).click());
const tap = (name: string) => {
  // A finger: pointerdown types at once; the click that follows must not type again.
  key(name).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
  key(name).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
};

describe('mountKeyboard', () => {
  it('types a calculation with the number layer', () => {
    press('1', '2', 'Multiply', '3', 'Decimal point', '5', 'New line', '4');
    expect(ed.getText()).toBe('12 × 3.5\n4');
  });

  it('acts on pointerdown, once, and keeps focus off the keys', () => {
    const down = new PointerEvent('pointerdown', { bubbles: true, cancelable: true });
    key('7').dispatchEvent(down);
    expect(ed.getText()).toBe('7');
    expect(down.defaultPrevented).toBe(true);
    key('7').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(ed.getText()).toBe('7');
    tap('8');
    expect(ed.getText()).toBe('78');
  });

  it('inserts chips from the chip rows', () => {
    press('5');
    host.querySelector<HTMLButtonElement>('button[data-chip="km"]')!.click();
    host.querySelector<HTMLButtonElement>('button[data-chip="in"]')!.click();
    host.querySelector<HTMLButtonElement>('button[data-chip="m"]')!.click();
    expect(ed.getText()).toBe('5 km in m ');
  });

  it('switches to letters and back, with one-shot shift', () => {
    press('Letters');
    expect(host.querySelector('button[data-chip]')).not.toBeNull();
    press('Shift', 'Q', 'q', 'Space', 'Numbers', '1');
    expect(ed.getText()).toBe('Qq 1');
  });

  it('follows new options: hand and decimal separator', () => {
    kb.setOptions({ hand: 'left', decimalSeparator: 'comma' });
    press('1', 'Decimal comma', '5');
    expect(ed.getText()).toBe('1,5');
    const firstRow = host.querySelector('[data-row]')!;
    expect(firstRow.querySelector('button')!.getAttribute('aria-label')).toBe('Divide');
    expect(host.querySelector('.kb')!.classList.contains('kb-left')).toBe(true);
  });

  it('keeps the layer when options change', () => {
    press('Letters');
    kb.setOptions({ hand: 'left', decimalSeparator: 'point' });
    expect(() => key('q')).not.toThrow();
  });

  it('deletes and moves through the navigation row', () => {
    press('1', '2', '3', 'Backspace', 'Cursor left', '9');
    expect(ed.getText()).toBe('192');
  });

  it('removes itself on destroy', () => {
    kb.destroy();
    expect(host.children.length).toBe(0);
    kb = mountKeyboard(host, ed, { hand: 'right', decimalSeparator: 'point' });
  });
});
