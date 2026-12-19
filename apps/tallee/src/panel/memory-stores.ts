import {
  HISTORY_LIMIT,
  type HistoryEntry,
  type HistoryStore,
  type NewHistoryEntry,
  type Sheet,
  type SheetMeta,
  type SheetStore,
} from './types';

/** In-memory stores: the reference behaviour, for tests and the browser dev build.
 * Track 3 adds the on-device ones, which must pass the same tests. */

type Clock = () => number;
let counter = 0;
/** Safe as a file name: letters, digits and '-'. */
export const newId = () =>
  `${Date.now().toString(36)}-${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

interface StoredSheet {
  id: string;
  name: string;
  text: string;
  lastResult: string;
  updatedAt: number;
  untitled: number;
}

export const firstLine = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l !== '') ?? '';

/** What a sheet needs for its title (spec: "Titles"). */
export interface Titled {
  name: string;
  text: string;
  /** The sheet's number while it has no text: 1 is "Untitled", 2 is "Untitled-2". */
  untitled: number;
}

export const titleOf = (s: Titled) =>
  s.name || firstLine(s.text) || (s.untitled > 1 ? `Untitled-${s.untitled}` : 'Untitled');

/** The lowest number no other untitled sheet is using. */
export function freeUntitled(sheets: Iterable<Titled>): number {
  const used = new Set<number>();
  for (const s of sheets) if (!s.name && !firstLine(s.text)) used.add(s.untitled);
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

function meta(s: StoredSheet): SheetMeta {
  return { id: s.id, title: titleOf(s), lastResult: s.lastResult, updatedAt: s.updatedAt };
}

export const matches = (query: string, ...fields: string[]) =>
  fields.some((f) => f.toLowerCase().includes(query.trim().toLowerCase()));

export class MemorySheetStore implements SheetStore {
  private sheets = new Map<string, StoredSheet>();
  constructor(private now: Clock = Date.now) {}

  private get(id: string): StoredSheet {
    const s = this.sheets.get(id);
    if (!s) throw new Error(`no sheet ${id}`);
    return s;
  }

  async list(query = ''): Promise<SheetMeta[]> {
    return [...this.sheets.values()]
      .filter((s) => matches(query, s.name, s.text, s.lastResult))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(meta);
  }
  async open(id: string): Promise<Sheet> {
    const s = this.get(id);
    return { ...meta(s), text: s.text };
  }
  async save(id: string, text: string, lastResult: string): Promise<SheetMeta> {
    const s = this.get(id);
    Object.assign(s, { text, lastResult, updatedAt: this.now() });
    return meta(s);
  }
  async create(text = ''): Promise<SheetMeta> {
    const untitled = freeUntitled(this.sheets.values());
    const s: StoredSheet = { id: newId(), name: '', text, lastResult: '', updatedAt: this.now(), untitled };
    this.sheets.set(s.id, s);
    return meta(s);
  }
  async rename(id: string, name: string): Promise<SheetMeta> {
    const s = this.get(id);
    s.name = name.trim();
    return meta(s);
  }
  async duplicate(id: string): Promise<SheetMeta> {
    const s = this.get(id);
    const copy: StoredSheet = {
      ...s,
      id: newId(),
      name: s.name && `${s.name} copy`,
      updatedAt: this.now(),
      untitled: freeUntitled(this.sheets.values()),
    };
    this.sheets.set(copy.id, copy);
    return meta(copy);
  }
  async delete(id: string): Promise<void> {
    this.sheets.delete(id);
  }
}

export class MemoryHistoryStore implements HistoryStore {
  /** Newest first. */
  private entries: HistoryEntry[] = [];
  constructor(private limit = HISTORY_LIMIT) {}

  async list(): Promise<HistoryEntry[]> {
    return this.entries.map((e) => ({ ...e }));
  }
  async search(query: string): Promise<HistoryEntry[]> {
    return (await this.list()).filter((e) => matches(query, e.expression, e.result));
  }
  async add(entry: NewHistoryEntry): Promise<HistoryEntry> {
    // The newest entry for this line is replaced (moved to the top), not duplicated.
    const i = this.entries.findIndex((e) => e.sheetId === entry.sheetId && e.lineKey === entry.lineKey);
    const id = i === -1 ? newId() : this.entries.splice(i, 1)[0].id;
    const stored: HistoryEntry = { ...entry, id };
    this.entries.unshift(stored);
    this.entries.length = Math.min(this.entries.length, this.limit);
    return { ...stored };
  }
  async update(id: string, patch: Partial<Pick<HistoryEntry, 'expression' | 'result'>>): Promise<HistoryEntry> {
    const e = this.entries.find((x) => x.id === id);
    if (!e) throw new Error(`no history entry ${id}`);
    Object.assign(e, patch);
    return { ...e };
  }
  async delete(id: string): Promise<void> {
    this.entries = this.entries.filter((e) => e.id !== id);
  }
  async clear(): Promise<void> {
    this.entries = [];
  }
}
