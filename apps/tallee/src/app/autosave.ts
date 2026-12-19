import type { Sheet, SheetMeta, SheetStore } from '../panel';

export interface AutosaveOptions {
  /** Pause after the last keystroke before saving. */
  delayMs: number;
  /** The result shown in the sheet list, read when the save happens. */
  lastResult: () => string;
  /** After every save, with the sheet's new list entry (title, result). */
  onSaved?: (meta: SheetMeta) => void;
}

/**
 * Saves the open sheet as you type and switches sheets (spec: "Autosave").
 * Every pending save remembers which sheet it belongs to, and text that
 * `open` puts into the editor is not an edit, so opening a sheet never
 * writes into the sheet left or the one opened.
 */
export class Autosave {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pending: { id: string; text: string } | undefined;
  private loading = false;

  constructor(
    private readonly sheets: Pick<SheetStore, 'open' | 'save'>,
    private readonly editor: { setText(text: string): void },
    private readonly options: AutosaveOptions,
    public currentId: string,
  ) {}

  /** The editor's text changed. */
  edited(text: string): void {
    if (this.loading) return;
    this.pending = { id: this.currentId, text };
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.options.delayMs);
  }

  /** Save now if there is unsaved typing. */
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    const pending = this.pending;
    this.pending = undefined;
    if (!pending) return;
    const meta = await this.sheets.save(pending.id, pending.text, this.options.lastResult());
    this.options.onSaved?.(meta);
  }

  /** Save the sheet being left, then show `id`. */
  async open(id: string): Promise<Sheet> {
    await this.flush();
    const sheet = await this.sheets.open(id);
    this.loading = true;
    try {
      // Still the old sheet while setText reports the line being left (history).
      this.editor.setText(sheet.text);
    } finally {
      this.loading = false;
    }
    this.currentId = id;
    return sheet;
  }
}
