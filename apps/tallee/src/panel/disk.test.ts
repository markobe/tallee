import { describe, expect, it } from 'vitest';
import { type Disk, KeyValueDisk, MemoryDisk, TauriDisk } from './disk';

/** The same behaviour for every Disk: what the Rust storage commands do. */
function diskContract(name: string, make: (clock: () => number) => Disk) {
    describe(`${name} (Disk contract)`, () => {
        let t = 5000;
        const clock = () => (t += 10);

        it('reads null for a missing file and back what was written', async () => {
            const disk = make(clock);
            expect(await disk.read('history.json')).toBeNull();
            await disk.write('history.json', '[]');
            await disk.write('history.json', '[1]');
            expect(await disk.read('history.json')).toBe('[1]');
        });

        it('deletes, and deleting a missing file is fine', async () => {
            const disk = make(clock);
            await disk.write('sheets/a.numi', 'x');
            await disk.delete('sheets/a.numi');
            await disk.delete('sheets/a.numi');
            expect(await disk.read('sheets/a.numi')).toBeNull();
        });

        it('lists the files directly in a folder with their modified time', async () => {
            const disk = make(clock);
            await disk.write('sheets/a.numi', '1');
            await disk.write('sheets/b.numi', '2');
            await disk.write('history.json', '[]');
            const list = await disk.list('sheets');
            expect(list.map((f) => f.name).sort()).toEqual(['a.numi', 'b.numi']);
            const [a, b] = [...list].sort((x, y) => x.name.localeCompare(y.name));
            expect(b.modified).toBeGreaterThan(a.modified);
            expect(await disk.list('nothing')).toEqual([]);
        });

        it('rejects names that could leave the data folder', async () => {
            const disk = make(clock);
            for (const bad of ['../x', 'a/../b', '/etc/passwd', '.hidden', 'a/b/c', '', 'a\\b', 'sheets/']) {
                await expect(disk.write(bad, 'x')).rejects.toThrow();
                await expect(disk.read(bad)).rejects.toThrow();
            }
        });
    });
}

diskContract('MemoryDisk', (clock) => new MemoryDisk(clock));
diskContract('KeyValueDisk', (clock) => new KeyValueDisk(new Map<string, string>(), 'test', clock));

describe('TauriDisk', () => {
    it('maps each call to the storage commands from the spec', async () => {
        const calls: [string, unknown][] = [];
        const replies: Record<string, unknown> = {
            storage_read: 'hello',
            storage_write: null,
            storage_delete: null,
            storage_list: [{ name: 'a.numi', modified: 7 }],
        };
        const invoke = async <T>(cmd: string, args?: Record<string, unknown>) => {
            calls.push([cmd, args]);
            return replies[cmd] as T;
        };
        const disk = new TauriDisk(invoke);
        expect(await disk.read('sheets/a.numi')).toBe('hello');
        await disk.write('history.json', '[]');
        await disk.delete('sheets/a.numi');
        expect(await disk.list('sheets')).toEqual([{ name: 'a.numi', modified: 7 }]);
        expect(calls).toEqual([
            ['storage_read', { name: 'sheets/a.numi' }],
            ['storage_write', { name: 'history.json', data: '[]' }],
            ['storage_delete', { name: 'sheets/a.numi' }],
            ['storage_list', { dir: 'sheets' }],
        ]);
    });
});
