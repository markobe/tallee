// The disk the on-device stores write to (spec: "Storage on the device").
// In the app it's the Rust storage commands; in the browser dev build it's
// localStorage; in tests it's memory. All behave the same (disk.test.ts).

export interface FileInfo {
    name: string;
    /** Unix milliseconds. */
    modified: number;
}

export interface Disk {
    /** null if the file doesn't exist. */
    read(name: string): Promise<string | null>;
    /** Replaces the whole file at once. */
    write(name: string, data: string): Promise<void>;
    /** Deleting a missing file is fine. */
    delete(name: string): Promise<void>;
    /** Files directly in `dir`; [] if it doesn't exist. */
    list(dir: string): Promise<FileInfo[]>;
}

const PART = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

/** Same rule as the Rust side: one or two parts, no '..', no hidden files. */
export function checkName(name: string): string[] {
    const parts = name.split('/');
    if (parts.length > 2 || !parts.every((p) => PART.test(p))) throw new Error(`bad file name ${JSON.stringify(name)}`);
    return parts;
}

function checkDir(dir: string): string {
    if (!PART.test(dir)) throw new Error(`bad folder name ${JSON.stringify(dir)}`);
    return dir;
}

/** The minimal key-value API, met by a Map or by `localStorageKeyValue()`. */
export interface KeyValue {
    get(key: string): string | null | undefined;
    set(key: string, value: string): unknown;
    delete(key: string): unknown;
    keys(): Iterable<string>;
}

/** Files kept as keys `<prefix>/<name>` holding `{ data, modified }`. */
export class KeyValueDisk implements Disk {
    constructor(
        private kv: KeyValue,
        private prefix = 'tallee',
        private now: () => number = Date.now,
    ) {}

    private key(name: string) {
        checkName(name);
        return `${this.prefix}/${name}`;
    }
    private entry(key: string): { data: string; modified: number } | null {
        const raw = this.kv.get(key);
        if (raw == null) return null;
        try {
            return JSON.parse(raw);
        } catch {
            return null;
        }
    }

    async read(name: string): Promise<string | null> {
        return this.entry(this.key(name))?.data ?? null;
    }
    async write(name: string, data: string): Promise<void> {
        this.kv.set(this.key(name), JSON.stringify({ data, modified: this.now() }));
    }
    async delete(name: string): Promise<void> {
        this.kv.delete(this.key(name));
    }
    async list(dir: string): Promise<FileInfo[]> {
        const start = `${this.prefix}/${checkDir(dir)}/`;
        const files: FileInfo[] = [];
        for (const key of [...this.kv.keys()]) {
            if (!key.startsWith(start) || key.slice(start.length).includes('/')) continue;
            const e = this.entry(key);
            if (e) files.push({ name: key.slice(start.length), modified: e.modified });
        }
        return files;
    }
}

/** A disk in memory, for tests. */
export class MemoryDisk extends KeyValueDisk {
    constructor(now: () => number = Date.now) {
        super(new Map<string, string>(), 'mem', now);
    }
}

/** localStorage as a KeyValue, for the browser dev build. */
export function localStorageKeyValue(storage: Storage = localStorage): KeyValue {
    return {
        get: (k) => storage.getItem(k),
        set: (k, v) => storage.setItem(k, v),
        delete: (k) => storage.removeItem(k),
        keys: () => Array.from({ length: storage.length }, (_, i) => storage.key(i)!),
    };
}

export type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

/** The app's data folder, through the Rust storage commands (src-tauri/src/storage.rs). */
export class TauriDisk implements Disk {
    constructor(private invoke: Invoke) {}

    read(name: string): Promise<string | null> {
        return this.invoke<string | null>('storage_read', { name });
    }
    async write(name: string, data: string): Promise<void> {
        await this.invoke('storage_write', { name, data });
    }
    async delete(name: string): Promise<void> {
        await this.invoke('storage_delete', { name });
    }
    list(dir: string): Promise<FileInfo[]> {
        return this.invoke<FileInfo[]>('storage_list', { dir });
    }
}
