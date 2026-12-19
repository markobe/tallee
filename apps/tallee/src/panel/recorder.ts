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
  /** The entry each line last recorded or adopted, by sheet and line key. */
  private last = new Map<string, { id: string }>();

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
    const entries = await this.history.list();
    const seen = this.last.get(key);
    const seenEntry = seen && entries.find((h) => h.id === seen.id);
    if (seenEntry && seenEntry.expression === expression && seenEntry.result === result) return null;
    if (!seenEntry) {
      // Line keys don't survive a restart: the same text and result in this
      // sheet is the same calculation, so adopt that entry instead of adding one.
      const same = entries.find((h) => h.sheetId === e.sheetId && h.expression === expression && h.result === result);
      if (same) {
        this.last.set(key, { id: same.id });
        return null;
      }
    } else if (seenEntry.lineKey !== e.lineKey) {
      // An adopted entry was stored under the old key: replace it.
      await this.history.delete(seenEntry.id);
    }
    const entry = await this.history.add({
      sheetId: e.sheetId,
      lineKey: e.lineKey,
      expression,
      result,
      at: this.now(),
    });
    this.last.set(key, { id: entry.id });
    return entry;
  }
}
