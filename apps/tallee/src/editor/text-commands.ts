import type { CursorDirection, EditorCommands } from './commands';
import { chipText, lineAt, moveTarget } from './motion';

/**
 * EditorCommands over a plain string. The reference for how each command
 * behaves, and a fake for the keyboard's and panel's tests.
 * Positions are UTF-16 indices, like CodeMirror's.
 */
export class TextEditorCommands implements EditorCommands {
  anchor: number;
  head: number;
  /** Column the cursor keeps on up/down moves. */
  private goal: number | null = null;

  constructor(
    public text = '',
    cursor = text.length,
  ) {
    this.anchor = this.head = cursor;
  }

  get cursor(): number {
    return this.head;
  }

  select(anchor: number, head: number): void {
    this.anchor = anchor;
    this.head = head;
  }

  private replaceSelection(insert: string): void {
    const from = Math.min(this.anchor, this.head);
    const to = Math.max(this.anchor, this.head);
    this.text = this.text.slice(0, from) + insert + this.text.slice(to);
    this.anchor = this.head = from + insert.length;
    this.goal = null;
  }

  insertText(text: string): void {
    this.replaceSelection(text);
  }

  insertChip(word: string): void {
    this.replaceSelection(chipText(this.text[Math.min(this.anchor, this.head) - 1], word));
  }

  deleteBackward(): void {
    if (this.anchor !== this.head) return this.replaceSelection('');
    if (this.head === 0) return;
    // Don't split a surrogate pair.
    const code = this.text.charCodeAt(this.head - 1);
    const width = code >= 0xdc00 && code <= 0xdfff && this.head >= 2 ? 2 : 1;
    this.anchor = this.head - width;
    this.replaceSelection('');
  }

  enter(): void {
    this.replaceSelection('\n');
  }

  moveCursor(direction: CursorDirection): void {
    const { pos, goal } = moveTarget(this.text, this.anchor, this.head, this.goal, direction);
    this.anchor = this.head = pos;
    this.goal = goal;
  }

  currentLine(): { text: string; number: number } {
    return lineAt(this.text, this.head);
  }

  setText(text: string): void {
    this.text = text;
    this.anchor = this.head = text.length;
    this.goal = null;
  }

  getText(): string {
    return this.text;
  }

  focus(): void {}
}
