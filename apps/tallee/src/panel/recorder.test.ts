import { describe, expect, it } from 'vitest';
import type { LineResult } from '../engine-bridge';
import { MemoryHistoryStore } from './memory-stores';
import { HistoryRecorder } from './recorder';

const value = (display: string): LineResult => ({ kind: 'value', display, error: null, value: null, spans: [] });
const other = (kind: LineResult['kind']): LineResult => ({ kind, display: '', error: null, value: null, spans: [] });

function setup() {
  const history = new MemoryHistoryStore();
  let t = 100;
  const rec = new HistoryRecorder(history, () => ++t);
  return { history, rec };
}

describe('HistoryRecorder (spec: "When history records")', () => {
  it('records a line with a result when it is left', async () => {
    const { history, rec } = setup();
    await rec.lineLeft({ sheetId: 's1', lineKey: 'a', text: '  12 * 3  ', result: value('36') });
    expect(await history.list()).toEqual([
      { id: expect.any(String), sheetId: 's1', lineKey: 'a', expression: '12 * 3', result: '36', at: 101 },
    ]);
  });

  it('ignores lines without a result', async () => {
    const { history, rec } = setup();
    for (const kind of ['empty', 'header', 'comment', 'error'] as const) {
      await rec.lineLeft({ sheetId: 's1', lineKey: kind, text: 'x', result: other(kind) });
    }
    await rec.lineLeft({ sheetId: 's1', lineKey: 'blank', text: '   ', result: value('0') });
    await rec.lineLeft({ sheetId: 's1', lineKey: 'nodisplay', text: '2', result: value('') });
    expect(await history.list()).toEqual([]);
  });

  it('replaces the line’s entry after an edit, and leaving it unchanged records nothing new', async () => {
    const { history, rec } = setup();
    const first = await rec.lineLeft({ sheetId: 's1', lineKey: 'a', text: '1+1', result: value('2') });
    await rec.lineLeft({ sheetId: 's1', lineKey: 'b', text: '5', result: value('5') });
    expect(await rec.lineLeft({ sheetId: 's1', lineKey: 'a', text: '1+1', result: value('2') })).toBeNull();
    expect((await history.list()).map((e) => e.lineKey)).toEqual(['b', 'a']);

    const edited = await rec.lineLeft({ sheetId: 's1', lineKey: 'a', text: '1+2', result: value('3') });
    expect(edited!.id).toBe(first!.id);
    expect((await history.list()).map((e) => e.expression)).toEqual(['1+2', '5']);
  });

  it('records the same text again once its entry was deleted or history cleared', async () => {
    const { history, rec } = setup();
    const e = await rec.lineLeft({ sheetId: 's1', lineKey: 'a', text: '1+1', result: value('2') });
    await history.delete(e!.id);
    expect(await rec.lineLeft({ sheetId: 's1', lineKey: 'a', text: '1+1', result: value('2') })).not.toBeNull();
    await history.clear();
    expect(await rec.lineLeft({ sheetId: 's1', lineKey: 'a', text: '1+1', result: value('2') })).not.toBeNull();
  });
});
