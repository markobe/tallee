// @vitest-environment jsdom
import { resultColumnChars, setResultChars } from './results';
import { EditorSelection } from '@codemirror/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type EngineBridge, type EngineOptions, MockEngineBridge } from '../engine-bridge';
import { describeEditorCommands } from './commands.contract';
import { SheetEditor, type SheetEditorOptions } from './sheet';

const point: EngineOptions = { decimalSeparator: 'point', precision: 2, groupThousands: true };
const editors: SheetEditor[] = [];

function sheet(text: string, extra: Partial<SheetEditorOptions> = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const editor = new SheetEditor(host, {
    engine: new MockEngineBridge(),
    options: point,
    text,
    schedule: (run) => queueMicrotask(run),
    ...extra,
  });
  editors.push(editor);
  return { editor, host };
}

const shownResults = (host: HTMLElement) =>
  [...host.querySelectorAll('.cm-tl-result')].map((el) => el.textContent);

afterEach(() => {
  editors.splice(0).forEach((e) => e.destroy());
  document.body.innerHTML = '';
});

describeEditorCommands('SheetEditor', (text, cursor) => {
  const { editor } = sheet(text);
  editor.view.dispatch({ selection: EditorSelection.cursor(cursor) });
  return {
    commands: editor,
    text: () => editor.getText(),
    cursor: () => editor.view.state.selection.main.head,
    select: (a, h) => editor.view.dispatch({ selection: EditorSelection.range(a, h) }),
  };
});

describe('SheetEditor results', () => {
  it('shows a result on each line that has one', async () => {
    const { editor, host } = sheet('# Rent\n1200 * 12\n\n7 // 2 # half\n10 / 4');
    await editor.idle();
    expect(shownResults(host)).toEqual(['14,400', '3', '2.5']);
    expect(editor.results.map((r) => r.kind)).toEqual(['header', 'value', 'empty', 'value', 'value']);
    expect(host.querySelector('.cm-tl-header-line')?.textContent).toContain('# Rent');
    expect(host.querySelector('.cm-tl-comment')?.textContent).toBe('# half');
  });

  it('re-evaluates after every edit', async () => {
    const { editor, host } = sheet('2 * 3');
    await editor.idle();
    editor.insertText(' + 1');
    await editor.idle();
    expect(shownResults(host)).toEqual(['7']);
    editor.enter();
    editor.insertText('1/0');
    await editor.idle();
    expect(shownResults(host)).toEqual(['7']);
    expect(host.querySelector('.cm-tl-error-line')).not.toBeNull();
  });

  it('evaluates once for a burst of edits', async () => {
    const engine = new MockEngineBridge();
    const spy = vi.spyOn(engine, 'evaluateSheet');
    let queued: (() => void) | undefined;
    const { editor } = sheet('', { engine, schedule: (run) => (queued = run) });
    queued!();
    await editor.idle();
    spy.mockClear();
    for (const c of '12+3') editor.insertText(c);
    queued!();
    await editor.idle();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith('12+3', point);
  });

  it('drops results that arrive after a newer edit', async () => {
    let release!: () => void;
    const slow: EngineBridge = {
      ...new MockEngineBridge(),
      evaluateSheet: async (text, options) => {
        if (text === '1+1') await new Promise<void>((r) => (release = r));
        return new MockEngineBridge().evaluateSheet(text, options);
      },
      engineInfo: async () => ({ apiVersion: 1, engineVersion: 'test' }),
      ratesStatus: async () => ({ asOf: null, source: 'builtin' }),
      refreshRates: async () => ({ asOf: null, source: 'builtin' }),
    };
    const { editor, host } = sheet('1+1', { engine: slow });
    await Promise.resolve();
    editor.insertText('0'); // "1+10"
    await new Promise((r) => setTimeout(r, 0));
    release();
    await editor.idle();
    expect(shownResults(host)).toEqual(['11']);
  });

  it('marks syntax spans', async () => {
    const { editor, host } = sheet('12 + 3');
    await editor.idle();
    expect([...host.querySelectorAll('.cm-tl-number')].map((e) => e.textContent)).toEqual(['12', '3']);
    expect(host.querySelector('.cm-tl-operator')?.textContent).toBe('+');
  });

  it('copies a result when clicked', async () => {
    const copy = vi.fn();
    const { editor, host } = sheet('1234 * 2', { copy });
    await editor.idle();
    host.querySelector<HTMLElement>('.cm-tl-result')!.click();
    expect(copy).toHaveBeenCalledWith('2,468');
  });

  it('re-evaluates when the settings change', async () => {
    const { editor, host } = sheet('1.5 * 3');
    await editor.idle();
    expect(shownResults(host)).toEqual(['4.5']);
    editor.setText('1,5 * 3');
    editor.setOptions({ ...point, decimalSeparator: 'comma' });
    await editor.idle();
    expect(shownResults(host)).toEqual(['4,5']);
  });

  it('reports results and changes', async () => {
    const onResults = vi.fn();
    const onChange = vi.fn();
    const { editor } = sheet('2+2', { onResults, onChange });
    await editor.idle();
    expect(onResults).toHaveBeenLastCalledWith([expect.objectContaining({ display: '4' })], '2+2');
    editor.insertText('0');
    expect(onChange).toHaveBeenLastCalledWith('2+20');
  });

  it('keeps the system keyboard closed when asked', () => {
    const { host } = sheet('', { systemKeyboard: false });
    expect(host.querySelector('.cm-content')?.getAttribute('inputmode')).toBe('none');
    expect(host.querySelector('.cm-content')?.getAttribute('virtualkeyboardpolicy')).toBe('manual');
    const other = sheet('');
    expect(other.host.querySelector('.cm-content')?.hasAttribute('inputmode')).toBe(false);
    expect(other.host.querySelector('.cm-content')?.hasAttribute('virtualkeyboardpolicy')).toBe(false);
  });

  it('hides a system keyboard that shows up when the app comes back to the front', () => {
    const hide = vi.fn();
    Object.defineProperty(navigator, 'virtualKeyboard', { value: { hide }, configurable: true });
    try {
      sheet('', { systemKeyboard: false });
      sheet(''); // System keyboard chosen: left alone
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
      expect(hide).toHaveBeenCalledTimes(2);
    } finally {
      delete (navigator as unknown as { virtualKeyboard?: unknown }).virtualKeyboard;
    }
  });

  it("doesn't use EditContext on the phone, which ignores inputmode", () => {
    const { editor } = sheet('', { systemKeyboard: false });
    expect((editor.view.constructor as unknown as { EDIT_CONTEXT?: boolean }).EDIT_CONTEXT).toBe(false);
    const other = sheet('');
    expect((other.editor.view.constructor as unknown as { EDIT_CONTEXT?: boolean }).EDIT_CONTEXT).not.toBe(false);
  });
});

describe('SheetEditor results too wide for the column (spec: "Results column")', () => {
  it('counts how many result characters fit in the column', () => {
    expect(resultColumnChars(120, 9.6)).toBe(8); // (120 - 36 padding) / 9.6
    expect(resultColumnChars(260, 9.6)).toBe(23);
    expect(resultColumnChars(0, 0)).toBe(Infinity); // not laid out yet: keep results in the column
  });

  it('drops a result that does not fit under its line, still copyable', async () => {
    const copy = vi.fn();
    const { editor, host } = sheet('1+1\n12345 * 10', { copy });
    await editor.idle();
    editor.view.dispatch({ effects: setResultChars.of(4) });
    const below = host.querySelectorAll('.cm-tl-result-below');
    expect(below.length).toBe(1);
    expect(below[0].textContent).toBe('123,450');
    expect(shownResults(host)).toEqual(['2', '123,450']);
    below[0].querySelector('.cm-tl-result')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(copy).toHaveBeenCalledWith('123,450');
    editor.view.dispatch({ effects: setResultChars.of(20) });
    expect(host.querySelectorAll('.cm-tl-result-below').length).toBe(0);
  });
});

describe('SheetEditor line leave (history hook)', () => {
  function setup(text: string) {
    const onLineLeave = vi.fn();
    const { editor } = sheet(text, { onLineLeave });
    return { editor, onLineLeave };
  }

  it('reports a line with a value when Enter leaves it, once its result is in', async () => {
    const { editor, onLineLeave } = setup('');
    editor.insertText('2+2');
    editor.enter();
    expect(onLineLeave).not.toHaveBeenCalled();
    await editor.idle();
    expect(onLineLeave).toHaveBeenCalledTimes(1);
    expect(onLineLeave.mock.calls[0][0]).toMatchObject({
      lineNumber: 0,
      text: '2+2',
      result: expect.objectContaining({ display: '4' }),
    });
  });

  it('reports when the cursor moves to another line, not while typing on it', async () => {
    const { editor, onLineLeave } = setup('1+1\n5*5');
    await editor.idle();
    editor.insertText('0');
    await editor.idle();
    expect(onLineLeave).not.toHaveBeenCalled();
    editor.moveCursor('up');
    expect(onLineLeave).toHaveBeenCalledTimes(1);
    expect(onLineLeave.mock.calls[0][0]).toMatchObject({ lineNumber: 1, text: '5*50' });
  });

  it('skips lines without a value', async () => {
    const { editor, onLineLeave } = setup('# Head\n\n1/0\nabc');
    await editor.idle();
    for (let i = 0; i < 3; i++) editor.moveCursor('up');
    await editor.idle();
    expect(onLineLeave).not.toHaveBeenCalled();
  });

  it('keeps a line key when lines are inserted above it', async () => {
    const { editor, onLineLeave } = setup('3*3');
    await editor.idle();
    editor.moveCursor('lineStart');
    editor.enter(); // pushes "3*3" to line 2; the cursor stays on it
    editor.moveCursor('up');
    await editor.idle();
    editor.moveCursor('down');
    editor.moveCursor('lineEnd');
    editor.enter();
    await editor.idle();
    const keys = onLineLeave.mock.calls.map((c) => c[0].lineKey);
    expect(onLineLeave.mock.calls.map((c) => c[0].text)).toEqual(['3*3', '3*3']);
    expect(keys[0]).toBe(keys[1]);
  });

  it('reports the current line before setText swaps the sheet', async () => {
    const { editor, onLineLeave } = setup('7*6');
    await editor.idle();
    editor.setText('other');
    expect(onLineLeave).toHaveBeenCalledWith(expect.objectContaining({ text: '7*6' }));
  });
});

describe('SheetEditor copying', () => {
  it('copies the whole line with its result on a long press', async () => {
    const copy = vi.fn();
    const { editor, host } = sheet('Rent: 1200 * 12\n2 + 2', { copy });
    await editor.idle();
    vi.useFakeTimers();
    try {
      const result = host.querySelector<HTMLElement>('.cm-tl-result')!;
      result.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      vi.advanceTimersByTime(600);
      result.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      result.click();
    } finally {
      vi.useRealTimers();
    }
    expect(copy).toHaveBeenCalledTimes(1);
    expect(copy).toHaveBeenCalledWith('Rent: 1200 * 12 = 14,400');
  });

  it('a quick tap still copies just the result', async () => {
    const copy = vi.fn();
    const { editor, host } = sheet('2 + 2', { copy });
    await editor.idle();
    const result = host.querySelector<HTMLElement>('.cm-tl-result')!;
    result.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    result.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    result.click();
    expect(copy).toHaveBeenCalledWith('4');
  });

  it('copies the sheet with results', async () => {
    const { editor } = sheet('# A\n1+1');
    await editor.idle();
    expect(editor.copyAllText()).toBe('# A\n1+1 = 2');
  });
});

describe("SheetEditor without Android's text selection UI", () => {
  it('blocks the long-press menu on the phone sheet only', () => {
    const press = (host: HTMLElement) => {
      const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      host.querySelector('.cm-content')!.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(press(sheet('1', { systemKeyboard: false }).host)).toBe(true);
    expect(press(sheet('1').host)).toBe(false);
  });
});

describe('SheetEditor paste', () => {
  it('puts text at the cursor, replacing a selection, ending picking, in one undo step', async () => {
    const { editor } = sheet('1 + 1\n2 * 3');
    await editor.idle();
    editor.view.dispatch({ selection: EditorSelection.cursor(5) });
    editor.paste(' + 40');
    expect(editor.view.state.doc.toString()).toBe('1 + 1 + 40\n2 * 3');
    editor.view.dispatch({ selection: EditorSelection.range(0, 10) });
    expect(editor.pickedLines()).toEqual([1]);
    editor.paste('7\n8');
    expect(editor.view.state.doc.toString()).toBe('7\n8\n2 * 3');
    expect(editor.pickedLines()).toEqual([]);
    editor.undo();
    expect(editor.view.state.doc.toString()).toBe('1 + 1 + 40\n2 * 3');
  });
});

describe('SheetEditor copy lines', () => {
  const text = '# Trip\nFuel: 40\nFood: 25 * 2\n40 + 50';
  // Picked lines are marked by their whole-line highlight; there are no tick boxes.
  const ticks = (host: HTMLElement) => {
    expect(host.querySelector('.cm-tl-pick')).toBeNull();
    if (!host.querySelector('.cm-tl-picking')) return [];
    return [...host.querySelectorAll('.cm-line')].map((el) => el.classList.contains('cm-tl-picked-line'));
  };

  it('picks every line a selection touches and copies them whole', async () => {
    const onPicks = vi.fn();
    const { editor, host } = sheet(text, { onPicks });
    await editor.idle();
    expect(editor.pickedLines()).toEqual([]);
    // From the middle of "food" (line 3) to the middle of line 4.
    const from = text.indexOf('od: 25');
    editor.view.dispatch({ selection: EditorSelection.range(from, text.indexOf('+ 50')) });
    expect(editor.pickedLines()).toEqual([3, 4]);
    expect(onPicks).toHaveBeenLastCalledWith(2);
    expect(ticks(host)).toEqual([false, false, true, true]);
    expect(editor.copyPickedText()).toBe('Food: 25 * 2 = 50\n40 + 50 = 90');
  });

  it('highlights picked lines whole while picking', async () => {
    const { editor, host } = sheet(text);
    await editor.idle();
    const highlighted = () =>
      [...host.querySelectorAll('.cm-line')].map((el) => el.classList.contains('cm-tl-picked-line'));
    editor.view.dispatch({ selection: EditorSelection.range(text.indexOf('od: 25'), text.indexOf('+ 50')) });
    expect(highlighted()).toEqual([false, false, true, true]);
    expect(host.querySelector('.cm-editor')!.classList.contains('cm-tl-picking')).toBe(true);
    editor.clearPicks();
    expect(highlighted()).toEqual([false, false, false, false]);
    expect(host.querySelector('.cm-editor')!.classList.contains('cm-tl-picking')).toBe(false);
  });

  const tap = (el: Element) => {
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  };
  const line = (host: HTMLElement, n: number) => host.querySelectorAll<HTMLElement>('.cm-line')[n - 1]!;

  it('tapping a line below or above extends the block; the end lines drop', async () => {
    const onPicks = vi.fn();
    const copy = vi.fn();
    const { editor, host } = sheet(text, { onPicks, copy });
    await editor.idle();
    editor.view.dispatch({ selection: EditorSelection.range(text.indexOf('Fuel'), text.indexOf(': 40')) });
    expect(editor.pickedLines()).toEqual([2]);
    tap(line(host, 4)); // below: extend down
    expect(editor.pickedLines()).toEqual([2, 3, 4]);
    tap(line(host, 1)); // above: extend up
    expect(editor.pickedLines()).toEqual([1, 2, 3, 4]);
    tap(host.querySelectorAll('.cm-tl-result')[0]!); // the result on line 2: a middle line, no change
    expect(editor.pickedLines()).toEqual([1, 2, 3, 4]);
    expect(copy).not.toHaveBeenCalled(); // a tap on a result picks, it doesn't copy
    tap(line(host, 4)); // the last line: drop it
    tap(line(host, 1)); // the first line: drop it
    expect(editor.pickedLines()).toEqual([2, 3]);
    expect(onPicks).toHaveBeenLastCalledWith(2);
    // The selection covers exactly the picked lines, for the system Copy.
    const { from, to } = editor.view.state.selection.main;
    expect(editor.view.state.sliceDoc(from, to)).toBe('Fuel: 40\nFood: 25 * 2');
    expect(editor.copyPickedText()).toBe('Fuel: 40\nFood: 25 * 2 = 50');
    tap(line(host, 3));
    tap(line(host, 2)); // dropping the last picked line ends picking
    expect(editor.pickedLines()).toEqual([]);
  });

  it('snaps a selection to whole lines on the phone', async () => {
    const { editor } = sheet(text, { systemKeyboard: false });
    await editor.idle();
    const sel = () => {
      const { anchor, head } = editor.view.state.selection.main;
      return [anchor, head];
    };
    const l = (n: number) => editor.view.state.doc.line(n);
    // Dragging down from the middle of line 2 into line 3.
    editor.view.dispatch({ selection: EditorSelection.range(l(2).from + 3, l(3).from + 4), userEvent: 'select' });
    expect(sel()).toEqual([l(2).from, l(3).to]);
    // Dragging up: the head goes to the start of line 1.
    editor.view.dispatch({ selection: EditorSelection.range(l(3).to - 2, l(1).from + 2), userEvent: 'select' });
    expect(sel()).toEqual([l(3).to, l(1).from]);
    // A plain cursor isn't touched.
    editor.view.dispatch({ selection: EditorSelection.cursor(l(2).from + 3), userEvent: 'select' });
    expect(sel()).toEqual([l(2).from + 3, l(2).from + 3]);
    // Not on the desktop: there a selection stays as made.
    const desk = sheet(text);
    desk.editor.view.dispatch({ selection: EditorSelection.range(l(2).from + 3, l(3).from + 4), userEvent: 'select' });
    expect(desk.editor.view.state.selection.main.from).toBe(l(2).from + 3);
  });

  it('a 400 ms hold on a line picks it on the phone', async () => {
    vi.useFakeTimers();
    try {
      const { editor, host } = sheet(text, { systemKeyboard: false });
      await vi.runAllTimersAsync();
      const down = (el: Element, x = 10, y = 10) =>
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: x, clientY: y }));
      down(line(host, 3));
      await vi.advanceTimersByTimeAsync(399);
      expect(editor.pickedLines()).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(editor.pickedLines()).toEqual([3]);
      // Lifting the finger isn't a tap that would drop the line again.
      line(host, 3).dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
      line(host, 3).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      line(host, 3).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      expect(editor.pickedLines()).toEqual([3]);
      editor.clearPicks();
      // Moving the finger (scrolling) or lifting it early cancels the hold.
      down(line(host, 2));
      line(host, 2).dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'touch', clientX: 10, clientY: 40 }));
      await vi.advanceTimersByTimeAsync(500);
      down(line(host, 2));
      line(host, 2).dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
      await vi.advanceTimersByTimeAsync(500);
      expect(editor.pickedLines()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a stray caret move from a tap keeps the pick', async () => {
    const { editor } = sheet(text, { systemKeyboard: false });
    await editor.idle();
    editor.view.dispatch({ selection: EditorSelection.range(0, 5) });
    expect(editor.pickedLines()).toEqual([1]);
    editor.view.dispatch({ selection: EditorSelection.cursor(text.indexOf('Food')), userEvent: 'select.pointer' });
    expect(editor.pickedLines()).toEqual([1]);
    expect(editor.view.state.selection.main.empty).toBe(false);
  });

  it('Escape ends picking', async () => {
    const { editor } = sheet(text);
    await editor.idle();
    editor.view.dispatch({ selection: EditorSelection.range(0, 5) });
    editor.view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(editor.pickedLines()).toEqual([]);
  });

  it('ends picking on typing, an empty selection, or clearPicks', async () => {
    const onPicks = vi.fn();
    const { editor, host } = sheet(text, { onPicks });
    await editor.idle();
    const select = () => editor.view.dispatch({ selection: EditorSelection.range(0, text.length) });
    select();
    expect(editor.pickedLines()).toEqual([1, 2, 3, 4]);
    editor.view.dispatch({ selection: EditorSelection.cursor(3) });
    expect(editor.pickedLines()).toEqual([]);
    expect(onPicks).toHaveBeenLastCalledWith(0);
    expect(ticks(host)).toEqual([]);
    select();
    editor.insertText('x');
    expect(editor.pickedLines()).toEqual([]);
    editor.view.dispatch({ selection: EditorSelection.range(0, 1) });
    editor.clearPicks();
    expect(editor.pickedLines()).toEqual([]);
    expect(editor.view.state.selection.main.empty).toBe(true);
  });
});

describe('SheetEditor undo and clear all (spec: "Undo and Clear all")', () => {
  it('clears the sheet in one step that undo brings back', async () => {
    const onUndoState = vi.fn();
    const { editor } = sheet('1 + 1\n2 + 2', { onUndoState });
    await editor.idle();
    expect(editor.canUndo()).toBe(false);
    editor.clearAll();
    expect(editor.getText()).toBe('');
    expect(editor.canUndo()).toBe(true);
    expect(onUndoState).toHaveBeenLastCalledWith({ canUndo: true, empty: true });
    expect(editor.undo()).toBe(true);
    expect(editor.getText()).toBe('1 + 1\n2 + 2');
    expect(onUndoState).toHaveBeenLastCalledWith({ canUndo: false, empty: false });
    expect(editor.undo()).toBe(false);
  });

  it('undoes typing', async () => {
    const { editor } = sheet('1');
    editor.insertText('+2');
    expect(editor.getText()).toBe('1+2');
    editor.undo();
    expect(editor.getText()).toBe('1');
  });

  it('starts a fresh undo history when another sheet opens', async () => {
    const { editor } = sheet('sheet A');
    editor.insertText(' edited');
    editor.setText('sheet B');
    expect(editor.canUndo()).toBe(false);
    expect(editor.undo()).toBe(false);
    expect(editor.getText()).toBe('sheet B');
  });
});
