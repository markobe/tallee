// Track 3 (side panel: Sheets and History, on-device storage). Owns src/panel/.
// Spec: "Side panel: saved sheets and history".

export interface SheetMeta {
  id: string;
  /** A name set with rename, else the sheet's first non-empty line. */
  title: string;
  /** The last result shown in the sheet, for the list. */
  lastResult: string;
  /** Unix milliseconds. */
  updatedAt: number;
}

export interface Sheet extends SheetMeta {
  text: string;
}

export interface SheetStore {
  /** Last edited first. `query` filters by title, text and last result. */
  list(query?: string): Promise<SheetMeta[]>;
  /** Rejects if there is no such sheet. */
  open(id: string): Promise<Sheet>;
  /** Autosave as you type. Moves the sheet to the top of the list. */
  save(id: string, text: string, lastResult: string): Promise<SheetMeta>;
  create(text?: string): Promise<SheetMeta>;
  /** An empty name goes back to the first line. */
  rename(id: string, name: string): Promise<SheetMeta>;
  duplicate(id: string): Promise<SheetMeta>;
  delete(id: string): Promise<void>;
}

export interface HistoryEntry {
  id: string;
  sheetId: string;
  /** Identifies the line, so editing it updates its latest entry. */
  lineKey: string;
  expression: string;
  result: string;
  /** Unix milliseconds. */
  at: number;
}

export type NewHistoryEntry = Omit<HistoryEntry, 'id'>;

export interface HistoryStore {
  /** Newest first. Keeps at most `HISTORY_LIMIT` entries. */
  list(): Promise<HistoryEntry[]>;
  /** Newest first; matches expression or result text, ignoring case. */
  search(query: string): Promise<HistoryEntry[]>;
  /**
   * Record leaving a line. If the newest entry for the same sheet and line
   * exists, it's updated instead of adding a duplicate.
   */
  add(entry: NewHistoryEntry): Promise<HistoryEntry>;
  update(id: string, patch: Partial<Pick<HistoryEntry, 'expression' | 'result'>>): Promise<HistoryEntry>;
  delete(id: string): Promise<void>;
  clear(): Promise<void>;
}

export const HISTORY_LIMIT = 1000;
