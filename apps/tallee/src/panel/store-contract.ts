import { describe, expect, it } from 'vitest';
import type { HistoryStore, SheetStore } from './types';

/**
 * The reference behaviour of SheetStore and HistoryStore. Every implementation
 * (in memory, on the device) runs these same tests.
 */

/** A store that starts empty and takes its "now" from `clock`. */
export type MakeSheetStore = (clock: () => number) => SheetStore | Promise<SheetStore>;
/** A store that starts empty and keeps at most `limit` entries (default HISTORY_LIMIT). */
export type MakeHistoryStore = (limit?: number) => HistoryStore | Promise<HistoryStore>;

function clock() {
  let t = 1000;
  return () => ++t;
}

export function sheetStoreContract(name: string, make: MakeSheetStore) {
  describe(`${name} (SheetStore contract)`, () => {
    it('creates, opens and lists last edited first', async () => {
      const store = await make(clock());
      const a = await store.create('# Rent\n1200');
      const b = await store.create('Trip\n5 km');
      expect((await store.list()).map((s) => s.title)).toEqual(['Trip', '# Rent']);
      await store.save(a.id, '# Rent\n1300', '1,300');
      const list = await store.list();
      expect(list.map((s) => s.id)).toEqual([a.id, b.id]);
      expect(list[0].lastResult).toBe('1,300');
      expect((await store.open(a.id)).text).toBe('# Rent\n1300');
    });

    it('titles by the first non-empty line until renamed', async () => {
      const store = await make(clock());
      const s = await store.create('\n  Budget  \n1');
      expect(s.title).toBe('Budget');
      expect((await store.rename(s.id, ' Home ')).title).toBe('Home');
      expect((await store.rename(s.id, '')).title).toBe('Budget');
    });

    it('numbers sheets with no text yet: Untitled, Untitled-2, ...', async () => {
      const store = await make(clock());
      const a = await store.create();
      const b = await store.create('');
      const c = await store.create('  \n ');
      expect([a, b, c].map((m) => m.title)).toEqual(['Untitled', 'Untitled-2', 'Untitled-3']);
      // Typing a first line titles the sheet by it; the free number is reused next.
      expect((await store.save(a.id, 'Budget', '')).title).toBe('Budget');
      expect((await store.create()).title).toBe('Untitled');
      // Others keep their numbers, and deleting one frees it.
      expect((await store.open(c.id)).title).toBe('Untitled-3');
      await store.delete(b.id);
      expect((await store.create()).title).toBe('Untitled-2');
      expect((await store.duplicate(c.id)).title).toBe('Untitled-4');
    });

    it('duplicates and deletes', async () => {
      const store = await make(clock());
      const s = await store.create('x = 2');
      const copy = await store.duplicate(s.id);
      expect(copy.id).not.toBe(s.id);
      expect((await store.open(copy.id)).text).toBe('x = 2');
      await store.delete(s.id);
      expect((await store.list()).map((m) => m.id)).toEqual([copy.id]);
      await expect(store.open(s.id)).rejects.toThrow();
    });

    it('filters by title, text and result', async () => {
      const store = await make(clock());
      const s = await store.create('Groceries\n3 * 4');
      await store.save(s.id, 'Groceries\n3 * 4', '12');
      await store.create('Other');
      expect((await store.list('grocer')).length).toBe(1);
      expect((await store.list('3 *')).length).toBe(1);
      expect((await store.list('12')).length).toBe(1);
      expect((await store.list('')).length).toBe(2);
    });
  });
}

export function historyStoreContract(name: string, make: MakeHistoryStore) {
  describe(`${name} (HistoryStore contract)`, () => {
    const entry = (lineKey: string, expression: string, result: string, at = 1) => ({
      sheetId: 's1',
      lineKey,
      expression,
      result,
      at,
    });

    it('lists newest first', async () => {
      const h = await make();
      await h.add(entry('a', '1+1', '2'));
      await h.add(entry('b', '2*3', '6'));
      expect((await h.list()).map((e) => e.result)).toEqual(['6', '2']);
    });

    it('replaces the latest entry for the same line instead of duplicating', async () => {
      const h = await make();
      const first = await h.add(entry('a', '1+1', '2'));
      await h.add(entry('b', '5', '5'));
      const again = await h.add(entry('a', '1+2', '3', 2));
      expect(again.id).toBe(first.id);
      expect((await h.list()).map((e) => e.expression)).toEqual(['1+2', '5']);
      await h.add({ ...entry('a', '1+2', '3'), sheetId: 's2' });
      expect((await h.list()).length).toBe(3);
    });

    it('keeps only the newest entries up to the limit', async () => {
      const h = await make(3);
      for (const k of ['a', 'b', 'c', 'd']) await h.add(entry(k, k, k));
      expect((await h.list()).map((e) => e.lineKey)).toEqual(['d', 'c', 'b']);
    });

    it('updates, searches, deletes and clears', async () => {
      const h = await make();
      const e = await h.add(entry('a', '5 km in mi', '3.11 mi'));
      await h.add(entry('b', '20% of 50', '10'));
      expect((await h.update(e.id, { result: '3.1 mi' })).result).toBe('3.1 mi');
      expect((await h.search('KM')).map((x) => x.id)).toEqual([e.id]);
      expect((await h.search('3.1')).length).toBe(1);
      await h.delete(e.id);
      expect((await h.list()).length).toBe(1);
      await h.clear();
      expect(await h.list()).toEqual([]);
    });
  });
}
