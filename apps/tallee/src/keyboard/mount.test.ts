// @vitest-environment jsdom
// Spec: Front end → Phone keyboard. The mounted keyboard drives EditorCommands.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

  it('draws the number layer with round keys, the letter layer without', () => {
    expect(host.querySelector('.kb')!.classList.contains('kb-round')).toBe(true);
    press('Divide', 'Letters');
    expect(ed.getText()).toBe(' / ');
    expect(host.querySelector('.kb')!.classList.contains('kb-round')).toBe(false);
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

  describe('variable chips', () => {
    const variableChips = () =>
      [...host.querySelectorAll<HTMLButtonElement>('.kb-variable')].map((b) => b.textContent);

    it('follow the sheet as keys are pressed', () => {
      expect(variableChips()).toEqual([]);
      ed.setText('rent = 900\nx = 2\n');
      press('1');
      expect(variableChips()).toEqual(['x', 'rent']);
    });

    it('follow the sheet on refresh (another sheet opened)', () => {
      ed.setText('tax = 0.2');
      kb.refresh();
      expect(variableChips()).toEqual(['tax']);
    });

    it('insert the name as a word chip', () => {
      ed.setText('rent = 900\n');
      kb.refresh();
      host.querySelector<HTMLButtonElement>('.kb-variable')!.click();
      expect(ed.getText()).toBe('rent = 900\nrent ');
    });
  });

  describe('chips act on a tap, not when a swipe scrolls the row', () => {
    const chip = () => host.querySelector<HTMLButtonElement>('button[data-chip="km"]')!;
    const ev = (type: string, clientX: number, clientY = 10) =>
      chip().dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX, clientY, pointerId: 3 }));
    beforeEach(() => ed.setText('5'));

    it('inserts on release after a tap, once', () => {
      ev('pointerdown', 100);
      expect(ed.getText()).toBe('5');
      ev('pointerup', 103);
      expect(ed.getText()).toBe('5 km ');
      chip().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      expect(ed.getText()).toBe('5 km ');
    });

    it('inserts nothing when the finger moves 10 px or more', () => {
      ev('pointerdown', 100);
      ev('pointermove', 80);
      ev('pointerup', 80);
      ev('pointerdown', 100, 10);
      ev('pointerup', 100, 22);
      expect(ed.getText()).toBe('5');
    });

    it('inserts nothing when the browser takes the touch to scroll', () => {
      ev('pointerdown', 100);
      ev('pointercancel', 100);
      ev('pointerup', 100);
      expect(ed.getText()).toBe('5');
    });
  });

  it('switches to letters and back, with one-shot shift', () => {
    press('Letters');
    expect(host.querySelector('button[data-chip]')).toBeNull();
    press('Shift', 'Q', 'q', 'Space', 'Numbers', '1');
    expect(ed.getText()).toBe('Qq 1');
  });

  describe('0 on the letter layer: tap for 0, hold for the decimal', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      press('Letters');
    });
    afterEach(() => vi.useRealTimers());
    const zero = () => key('0, hold for decimal point');
    const ptr = (type: string) =>
      zero().dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 3 }));

    it('types 0 on a tap, when the finger lifts', () => {
      ptr('pointerdown');
      expect(ed.getText()).toBe('');
      vi.advanceTimersByTime(100);
      ptr('pointerup');
      expect(ed.getText()).toBe('0');
    });

    it('types the decimal after a 400 ms hold, and nothing on lift', () => {
      press('1, hold for plus');
      ptr('pointerdown');
      vi.advanceTimersByTime(400);
      expect(ed.getText()).toBe('1.');
      ptr('pointerup');
      press('5, hold for power');
      expect(ed.getText()).toBe('1.5');
    });

    it('types nothing when the touch is cancelled', () => {
      ptr('pointerdown');
      ptr('pointercancel');
      vi.advanceTimersByTime(1000);
      expect(ed.getText()).toBe('');
    });

    it('shows the decimal in the corner', () => {
      expect(zero().querySelector('.kb-hint')!.textContent).toBe('.');
    });
  });

  it('shows layout F even when the old H option is passed (H was dropped)', () => {
    kb.setOptions({ hand: 'right', decimalSeparator: 'point', abcLayout: 'column' });
    press('Letters');
    expect(host.querySelector('button[aria-label="Percent"]')).toBeNull();
    expect(host.querySelector('button[aria-label="1, hold for plus"]')).not.toBeNull();
  });

  it('types sqrt( from a held 6 on the letter layer', () => {
    vi.useFakeTimers();
    try {
      press('Letters');
      const six = key('6, hold for square root');
      const ptr = (type: string) =>
        six.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 5 }));
      ptr('pointerdown');
      vi.advanceTimersByTime(400);
      ptr('pointerup');
      expect(ed.getText()).toBe('sqrt(');
    } finally {
      vi.useRealTimers();
    }
  });

  it('types operators from held digits on the letter layer', () => {
    vi.useFakeTimers();
    try {
      press('Letters', 'r');
      const one = key('1, hold for plus');
      const ptr = (type: string) =>
        one.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 4 }));
      ptr('pointerdown');
      vi.advanceTimersByTime(400);
      ptr('pointerup');
      ptr('pointerdown');
      ptr('pointerup');
      expect(ed.getText()).toBe('r + 1');
    } finally {
      vi.useRealTimers();
    }
  });

  it('types = from the letter layer', () => {
    press('Letters', 'x', 'Assign', 'Numbers', '2');
    expect(ed.getText()).toBe('x = 2');
  });

  describe('space bar cursor pad', () => {
    const pointer = (type: string, clientX: number) =>
      key('Space').dispatchEvent(
        new PointerEvent(type, { bubbles: true, cancelable: true, clientX, pointerId: 1 }),
      );

    beforeEach(() => {
      ed.setText('abcdef');
      press('Letters');
    });
    afterEach(() => vi.useRealTimers());

    it('types a space when tapped', () => {
      pointer('pointerdown', 100);
      expect(ed.getText()).toBe('abcdef');
      pointer('pointerup', 101);
      expect(ed.getText()).toBe('abcdef ');
    });

    it('moves the cursor when the finger slides, and types nothing', () => {
      pointer('pointerdown', 200);
      pointer('pointermove', 200 - 12 * 3);
      expect(ed.cursor).toBe(3);
      pointer('pointermove', 200 - 12 * 2);
      expect(ed.cursor).toBe(4);
      pointer('pointerup', 200 - 12 * 2);
      expect(ed.getText()).toBe('abcdef');
      expect(ed.cursor).toBe(4);
    });

    it('starts cursor mode on a 400 ms hold and highlights space', () => {
      vi.useFakeTimers();
      pointer('pointerdown', 50);
      vi.advanceTimersByTime(400);
      expect(key('Space').classList.contains('kb-pad-active')).toBe(true);
      pointer('pointerup', 50);
      expect(ed.getText()).toBe('abcdef');
      expect(key('Space').classList.contains('kb-pad-active')).toBe(false);
    });

    it('types nothing if the touch is cancelled', () => {
      pointer('pointerdown', 100);
      pointer('pointercancel', 100);
      expect(ed.getText()).toBe('abcdef');
    });

    it('still types a space from keyboard activation', () => {
      press('Space');
      expect(ed.getText()).toBe('abcdef ');
    });
  });

  describe('holding backspace', () => {
    const hold = (type: string, layer?: string) => {
      if (layer) press(layer);
      key('Backspace').dispatchEvent(
        new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 2 }),
      );
    };
    beforeEach(() => {
      vi.useFakeTimers();
      ed.setText('x'.repeat(100));
    });
    afterEach(() => vi.useRealTimers());

    it('deletes once on press, then repeats, faster after 10 repeats', () => {
      hold('pointerdown');
      expect(ed.getText()).toHaveLength(99);
      vi.advanceTimersByTime(399);
      expect(ed.getText()).toHaveLength(99);
      vi.advanceTimersByTime(1);
      expect(ed.getText()).toHaveLength(98);
      vi.advanceTimersByTime(900); // 9 more at 100 ms
      expect(ed.getText()).toHaveLength(89);
      vi.advanceTimersByTime(400); // after 10 repeats, every 40 ms
      expect(ed.getText()).toHaveLength(79);
    });

    it('stops when the finger lifts or the touch is cancelled', () => {
      hold('pointerdown');
      vi.advanceTimersByTime(500);
      hold('pointerup');
      const len = ed.getText().length;
      vi.advanceTimersByTime(2000);
      expect(ed.getText()).toHaveLength(len);
      hold('pointerdown');
      hold('pointercancel');
      vi.advanceTimersByTime(2000);
      expect(ed.getText()).toHaveLength(len - 1);
      hold('pointerdown');
      hold('lostpointercapture');
      vi.advanceTimersByTime(2000);
      expect(ed.getText()).toHaveLength(len - 2);
    });

    it('repeats on the letter layer too, and stops on destroy', () => {
      hold('pointerdown', 'Letters');
      vi.advanceTimersByTime(400);
      expect(ed.getText()).toHaveLength(98);
      kb.destroy();
      vi.advanceTimersByTime(2000);
      expect(ed.getText()).toHaveLength(98);
      kb = mountKeyboard(host, ed, { hand: 'right', decimalSeparator: 'point' });
    });
  });

  it('follows new options: hand and decimal separator', () => {
    kb.setOptions({ hand: 'left', decimalSeparator: 'comma' });
    press('1', 'Decimal comma', '5');
    expect(ed.getText()).toBe('1,5');
    const firstRow = host.querySelector('[data-row]')!;
    expect(firstRow.querySelector('button')!.getAttribute('aria-label')).toBe('Divide');
    expect(host.querySelector('.kb')!.classList.contains('kb-left')).toBe(true);
  });

  describe('one height for both layers', () => {
    const height = () => host.querySelector<HTMLElement>('.kb')!.style.getPropertyValue('--kb-height');

    it('is 268 px on both layers at 100%', () => {
      expect(height()).toBe('268px');
      press('Letters');
      expect(height()).toBe('268px');
    });

    it('scales with each layer\'s height option', () => {
      kb.setOptions({ hand: 'right', decimalSeparator: 'point', numbersHeight: 1.25, lettersHeight: 0.75 });
      expect(height()).toBe('335px');
      press('Letters');
      expect(height()).toBe('201px');
    });
  });

  describe('height scale per keyboard', () => {
    const scale = () => host.querySelector<HTMLElement>('.kb')!.style.getPropertyValue('--kb-scale');

    it('defaults to 1 on both layers', () => {
      expect(scale()).toBe('1');
      press('Letters');
      expect(scale()).toBe('1');
    });

    it('uses numbersHeight on the number layer and lettersHeight on ABC', () => {
      kb.setOptions({ hand: 'right', decimalSeparator: 'point', numbersHeight: 1.2, lettersHeight: 0.9 });
      expect(scale()).toBe('1.2');
      press('Letters');
      expect(scale()).toBe('0.9');
      press('Numbers');
      expect(scale()).toBe('1.2');
    });

    it('clamps to 0.7 to 1.5', () => {
      kb.setOptions({ hand: 'right', decimalSeparator: 'point', numbersHeight: 3, lettersHeight: 0.1 });
      expect(scale()).toBe('1.5');
      press('Letters');
      expect(scale()).toBe('0.7');
    });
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
