import type { Disk } from './disk';
import { firstLine, matches, newId } from './memory-stores';
import {
    HISTORY_LIMIT,
    type HistoryEntry,
    type HistoryStore,
    type NewHistoryEntry,
    type Sheet,
    type SheetMeta,
    type SheetStore,
} from './types';

// On-device stores (spec: "Storage on the device"). They pass the same
// contract tests as the in-memory reference stores, and keep everything in
// memory once loaded, writing each change through to the disk.

const SHEETS = 'sheets';
const INDEX = `${SHEETS}/index.json`;
const sheetFile = (id: string) => `${SHEETS}/${id}.numi`;
const HISTORY = 'history.json';

interface IndexEntry {
    name: string;
    lastResult: string;
    updatedAt: number;
}

interface LoadedSheet extends IndexEntry {
    text: string;
}

function parseJson(raw: string | null): unknown {
    if (raw == null) return undefined;
    try {
        return JSON.parse(raw);
    } catch {
        return undefined;
    }
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Runs writes one at a time, in order, so a slow write can't land after a newer one. */
class WriteQueue {
    private tail: Promise<unknown> = Promise.resolve();
    run<T>(job: () => Promise<T>): Promise<T> {
        const next = this.tail.then(job, job);
        this.tail = next.catch(() => undefined);
        return next;
    }
}

export class FileSheetStore implements SheetStore {
    private loaded?: Promise<Map<string, LoadedSheet>>;
    private queue = new WriteQueue();

    constructor(
        private disk: Disk,
        private now: () => number = Date.now,
    ) {}

    private sheets(): Promise<Map<string, LoadedSheet>> {
        return (this.loaded ??= this.load());
    }

    private async load(): Promise<Map<string, LoadedSheet>> {
        const index = parseJson(await this.disk.read(INDEX));
        const known = isRecord(index) ? index : {};
        const sheets = new Map<string, LoadedSheet>();
        for (const file of await this.disk.list(SHEETS)) {
            if (!file.name.endsWith('.numi')) continue;
            const id = file.name.slice(0, -'.numi'.length);
            const text = await this.disk.read(sheetFile(id));
            if (text == null) continue;
            const e = isRecord(known[id]) ? known[id] : {};
            sheets.set(id, {
                text,
                name: typeof e.name === 'string' ? e.name : '',
                lastResult: typeof e.lastResult === 'string' ? e.lastResult : '',
                updatedAt: typeof e.updatedAt === 'number' ? e.updatedAt : file.modified,
            });
        }
        return sheets;
    }

    private async get(id: string): Promise<LoadedSheet> {
        const s = (await this.sheets()).get(id);
        if (!s) throw new Error(`no sheet ${id}`);
        return s;
    }

    private meta(id: string, s: LoadedSheet): SheetMeta {
        return { id, title: s.name || firstLine(s.text), lastResult: s.lastResult, updatedAt: s.updatedAt };
    }

    /** Writes the sheet's text (if given) and then the index, in order. */
    private async persist(textOf?: { id: string; text: string }): Promise<void> {
        const sheets = await this.sheets();
        const index: Record<string, IndexEntry> = {};
        for (const [id, { name, lastResult, updatedAt }] of sheets) index[id] = { name, lastResult, updatedAt };
        const data = JSON.stringify(index);
        await this.queue.run(async () => {
            if (textOf) await this.disk.write(sheetFile(textOf.id), textOf.text);
            await this.disk.write(INDEX, data);
        });
    }

    async list(query = ''): Promise<SheetMeta[]> {
        return [...(await this.sheets())]
            .filter(([, s]) => matches(query, s.name, s.text, s.lastResult))
            .sort(([, a], [, b]) => b.updatedAt - a.updatedAt)
            .map(([id, s]) => this.meta(id, s));
    }
    async open(id: string): Promise<Sheet> {
        const s = await this.get(id);
        return { ...this.meta(id, s), text: s.text };
    }
    async save(id: string, text: string, lastResult: string): Promise<SheetMeta> {
        const s = await this.get(id);
        Object.assign(s, { text, lastResult, updatedAt: this.now() });
        await this.persist({ id, text });
        return this.meta(id, s);
    }
    async create(text = ''): Promise<SheetMeta> {
        const id = newId();
        const s: LoadedSheet = { text, name: '', lastResult: '', updatedAt: this.now() };
        (await this.sheets()).set(id, s);
        await this.persist({ id, text });
        return this.meta(id, s);
    }
    async rename(id: string, name: string): Promise<SheetMeta> {
        const s = await this.get(id);
        s.name = name.trim();
        await this.persist();
        return this.meta(id, s);
    }
    async duplicate(id: string): Promise<SheetMeta> {
        const s = await this.get(id);
        const copyId = newId();
        const copy: LoadedSheet = { ...s, name: s.name && `${s.name} copy`, updatedAt: this.now() };
        (await this.sheets()).set(copyId, copy);
        await this.persist({ id: copyId, text: copy.text });
        return this.meta(copyId, copy);
    }
    async delete(id: string): Promise<void> {
        (await this.sheets()).delete(id);
        await this.persist();
        await this.queue.run(() => this.disk.delete(sheetFile(id)));
    }
}

function isEntry(v: unknown): v is HistoryEntry {
    return (
        isRecord(v) &&
        ['id', 'sheetId', 'lineKey', 'expression', 'result'].every((k) => typeof v[k] === 'string') &&
        typeof v.at === 'number'
    );
}

export class FileHistoryStore implements HistoryStore {
    private loaded?: Promise<HistoryEntry[]>;
    private queue = new WriteQueue();

    constructor(
        private disk: Disk,
        private limit = HISTORY_LIMIT,
    ) {}

    /** Newest first, the same array every call. */
    private entries(): Promise<HistoryEntry[]> {
        return (this.loaded ??= this.disk.read(HISTORY).then((raw) => {
            const parsed = parseJson(raw);
            return Array.isArray(parsed) ? parsed.filter(isEntry).slice(0, this.limit) : [];
        }));
    }

    private async persist(): Promise<void> {
        const data = JSON.stringify(await this.entries());
        await this.queue.run(() => this.disk.write(HISTORY, data));
    }

    async list(): Promise<HistoryEntry[]> {
        return (await this.entries()).map((e) => ({ ...e }));
    }
    async search(query: string): Promise<HistoryEntry[]> {
        return (await this.list()).filter((e) => matches(query, e.expression, e.result));
    }
    async add(entry: NewHistoryEntry): Promise<HistoryEntry> {
        const entries = await this.entries();
        // The newest entry for this line is replaced (moved to the top), not duplicated.
        const i = entries.findIndex((e) => e.sheetId === entry.sheetId && e.lineKey === entry.lineKey);
        const id = i === -1 ? newId() : entries.splice(i, 1)[0].id;
        const stored: HistoryEntry = { ...entry, id };
        entries.unshift(stored);
        entries.length = Math.min(entries.length, this.limit);
        await this.persist();
        return { ...stored };
    }
    async update(id: string, patch: Partial<Pick<HistoryEntry, 'expression' | 'result'>>): Promise<HistoryEntry> {
        const e = (await this.entries()).find((x) => x.id === id);
        if (!e) throw new Error(`no history entry ${id}`);
        Object.assign(e, patch);
        await this.persist();
        return { ...e };
    }
    async delete(id: string): Promise<void> {
        const entries = await this.entries();
        const i = entries.findIndex((e) => e.id === id);
        if (i !== -1) entries.splice(i, 1);
        await this.persist();
    }
    async clear(): Promise<void> {
        (await this.entries()).length = 0;
        await this.persist();
    }
}
