// When history records (spec: "When history records" and "No duplicates").
// The editor calls lineLeft when the cursor leaves a line; this decides
// whether that becomes a history entry.
import type { LineResult } from '../engine-bridge';
import type { HistoryEntry, HistoryStore } from './types';

export interface LineLeft {
  sheetId: string;
  /** The editor's id for the line, stable while lines above it change. */
  lineKey: string;
  text: string;
  result: LineResult;
}

export class HistoryRecorder {
  /** What each line last recorded, by sheet and line key. */
  private last = new Map<string, { id: string; expression: string; result: string }>();

  constructor(
    private history: HistoryStore,
    private now: () => number = Date.now,
  ) {}

  /** Records the line if it has a result and changed since it last recorded; null otherwise. */
  async lineLeft(e: LineLeft): Promise<HistoryEntry | null> {
    const expression = e.text.trim();
    const result = e.result.display;
    if (e.result.kind !== 'value' || !expression || !result) return null;
    const key = JSON.stringify([e.sheetId, e.lineKey]);
    const seen = this.last.get(key);
    if (seen && seen.expression === expression && seen.result === result && (await this.stillThere(seen.id))) {
      return null;
    }
    const entry = await this.history.add({
      sheetId: e.sheetId,
      lineKey: e.lineKey,
      expression,
      result,
      at: this.now(),
    });
    this.last.set(key, { id: entry.id, expression, result });
    return entry;
  }

  /** The entry may have been deleted or cleared from the panel since. */
  private async stillThere(id: string): Promise<boolean> {
    return (await this.history.list()).some((h) => h.id === id);
  }
}
