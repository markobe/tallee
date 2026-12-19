import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemorySheetStore } from '../panel/memory-stores';
import { Autosave } from './autosave';

/** A stand-in for SheetEditor: setText reports a change, as CodeMirror does. */
class FakeEditor {
  text = '';
  onChange: (text: string) => void = () => {};
  setText(text: string) {
    this.text = text;
    this.onChange(text);
  }
  type(text: string) {
    this.text = text;
    this.onChange(text);
  }
}

describe('Autosave (spec: "Autosave")', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  async function setup() {
    const sheets = new MemorySheetStore();
    const a = await sheets.create('# A\n1 + 1');
    const b = await sheets.create('# B\n2 + 2');
    const editor = new FakeEditor();
    const saved = vi.fn();
    const autosave = new Autosave(sheets, editor, { delayMs: 400, lastResult: () => '', onSaved: saved }, a.id);
    editor.onChange = (text) => autosave.edited(text);
    editor.text = '# A\n1 + 1';
    return { sheets, a, b, editor, autosave, saved };
  }

  it('saves the open sheet after a pause in typing', async () => {
    const { sheets, a, editor, saved } = await setup();
    editor.type('# A\n1 + 1\n3');
    await vi.advanceTimersByTimeAsync(399);
    expect((await sheets.open(a.id)).text).toBe('# A\n1 + 1');
    await vi.advanceTimersByTimeAsync(1);
    expect((await sheets.open(a.id)).text).toBe('# A\n1 + 1\n3');
    expect(saved).toHaveBeenCalledWith(expect.objectContaining({ id: a.id, title: '# A' }));
  });

  it("opening a sheet doesn't overwrite the one left", async () => {
    const { sheets, a, b, editor, autosave } = await setup();
    await autosave.open(b.id);
    expect(editor.text).toBe('# B\n2 + 2');
    expect(autosave.currentId).toBe(b.id);
    await vi.advanceTimersByTimeAsync(1000);
    expect((await sheets.open(a.id)).text).toBe('# A\n1 + 1');
    expect((await sheets.open(b.id)).text).toBe('# B\n2 + 2');
  });

  it('saves pending typing before opening another sheet', async () => {
    const { sheets, a, b, editor, autosave } = await setup();
    editor.type('# A\n1 + 1\n5');
    await autosave.open(b.id);
    await vi.advanceTimersByTimeAsync(1000);
    expect((await sheets.open(a.id)).text).toBe('# A\n1 + 1\n5');
    expect((await sheets.open(b.id)).text).toBe('# B\n2 + 2');
  });

  it("opening a sheet doesn't count as editing it", async () => {
    const { sheets, b, autosave } = await setup();
    const before = (await sheets.list()).map((s) => s.id);
    await autosave.open(b.id);
    await vi.advanceTimersByTimeAsync(1000);
    // b was created last, so it was already first; the order must not change.
    expect((await sheets.list()).map((s) => s.id)).toEqual(before);
  });
});
