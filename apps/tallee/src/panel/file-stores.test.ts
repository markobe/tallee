import { describe, expect, it } from 'vitest';
import { MemoryDisk } from './disk';
import { FileHistoryStore, FileSheetStore } from './file-stores';
import { historyStoreContract, sheetStoreContract } from './store-contract';

sheetStoreContract('FileSheetStore', (clock) => new FileSheetStore(new MemoryDisk(clock), clock));
historyStoreContract('FileHistoryStore', (limit) => new FileHistoryStore(new MemoryDisk(), limit));

function clock(start = 1000) {
  let t = start;
  return () => ++t;
}

describe('FileSheetStore on the device', () => {
  it('keeps each sheet as a plain .numi file and survives a restart', async () => {
    const disk = new MemoryDisk(clock());
    const store = new FileSheetStore(disk, clock());
    const s = await store.create('# Rent\n1200');
    await store.save(s.id, '# Rent\n1300', '1,300');
    await store.rename(s.id, 'Flat');
    expect(await disk.read(`sheets/${s.id}.numi`)).toBe('# Rent\n1300');

    const again = new FileSheetStore(disk, clock(5000));
    expect(await again.list()).toEqual([{ id: s.id, title: 'Flat', lastResult: '1,300', updatedAt: 1002 }]);
    expect((await again.open(s.id)).text).toBe('# Rent\n1300');
  });

  it('keeps an untitled sheet’s number across a restart', async () => {
    const disk = new MemoryDisk(clock());
    const store = new FileSheetStore(disk, clock());
    await store.create();
    const b = await store.create();
    const again = new FileSheetStore(disk, clock());
    expect((await again.open(b.id)).title).toBe('Untitled-2');
    expect((await again.create()).title).toBe('Untitled-3');
  });

  it('removes the file on delete', async () => {
    const disk = new MemoryDisk(clock());
    const store = new FileSheetStore(disk, clock());
    const s = await store.create('x');
    await store.delete(s.id);
    expect(await disk.read(`sheets/${s.id}.numi`)).toBeNull();
    expect(await new FileSheetStore(disk, clock()).list()).toEqual([]);
  });

  it('rebuilds a missing or broken index from the .numi files, newest file first', async () => {
    const disk = new MemoryDisk(clock());
    await disk.write('sheets/old.numi', '\nGroceries\n3 * 4');
    await disk.write('sheets/new.numi', 'Trip');
    await disk.write('sheets/notes.txt', 'not a sheet');
    for (const index of [null, '{broken']) {
      if (index === null) await disk.delete('sheets/index.json');
      else await disk.write('sheets/index.json', index);
      const list = await new FileSheetStore(disk, clock()).list();
      expect(list.map((m) => [m.id, m.title, m.lastResult])).toEqual([
        ['new', 'Trip', ''],
        ['old', 'Groceries', ''],
      ]);
    }
  });

  it('drops index entries whose file is gone', async () => {
    const disk = new MemoryDisk(clock());
    const store = new FileSheetStore(disk, clock());
    const a = await store.create('a');
    const b = await store.create('b');
    await disk.delete(`sheets/${a.id}.numi`);
    expect((await new FileSheetStore(disk, clock()).list()).map((m) => m.id)).toEqual([b.id]);
  });
});

describe('FileHistoryStore on the device', () => {
  const entry = (lineKey: string, result: string) => ({ sheetId: 's1', lineKey, expression: lineKey, result, at: 1 });

  it('survives a restart, including replace-by-line', async () => {
    const disk = new MemoryDisk();
    const h = new FileHistoryStore(disk);
    await h.add(entry('a', '1'));
    await h.add(entry('b', '2'));
    const again = new FileHistoryStore(disk);
    await again.add(entry('a', '3'));
    expect((await again.list()).map((e) => e.result)).toEqual(['3', '2']);
    expect(JSON.parse((await disk.read('history.json'))!)).toHaveLength(2);
  });

  it('starts empty from a broken file and trims an over-long one to the limit', async () => {
    const disk = new MemoryDisk();
    await disk.write('history.json', 'not json');
    expect(await new FileHistoryStore(disk).list()).toEqual([]);
    const many = Array.from({ length: 5 }, (_, i) => ({ ...entry(`k${i}`, `${i}`), id: `id${i}` }));
    await disk.write('history.json', JSON.stringify(many));
    expect((await new FileHistoryStore(disk, 3).list()).map((e) => e.id)).toEqual(['id0', 'id1', 'id2']);
  });

  it('clear empties the file', async () => {
    const disk = new MemoryDisk();
    const h = new FileHistoryStore(disk);
    await h.add(entry('a', '1'));
    await h.clear();
    expect(await disk.read('history.json')).toBe('[]');
  });
});
