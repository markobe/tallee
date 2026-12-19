import type { CursorDirection, EditorCommands } from './commands';

/**
 * EditorCommands over a plain string. The reference for how each command
 * behaves, and a fake for the keyboard's and panel's tests.
 * Positions are UTF-16 indices, like CodeMirror's.
 */
export class TextEditorCommands implements EditorCommands {
  /** Selection, anchor <= head not required. Collapsed when equal. */
  anchor: number;
  head: number;
  /** Column the cursor tries to keep on up/down moves. */
  private goalColumn: number | null = null;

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
    this.goalColumn = null;
  }

  insertText(text: string): void {
    this.replaceSelection(text);
  }

  insertChip(word: string): void {
    const from = Math.min(this.anchor, this.head);
    const before = this.text[from - 1];
    const needsSpace = before !== undefined && before !== '\n' && before !== ' ' && before !== '(';
    this.replaceSelection(`${needsSpace ? ' ' : ''}${word} `);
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

  private lineStartOf(pos: number): number {
    return this.text.lastIndexOf('\n', pos - 1) + 1;
  }

  private lineEndOf(pos: number): number {
    const end = this.text.indexOf('\n', pos);
    return end === -1 ? this.text.length : end;
  }

  moveCursor(direction: CursorDirection): void {
    let pos = this.head;
    const start = this.lineStartOf(pos);
    const goal = this.goalColumn ?? pos - start;
    let keepGoal = false;
    switch (direction) {
      case 'left':
        pos = this.anchor !== this.head ? Math.min(this.anchor, this.head) : Math.max(0, pos - 1);
        break;
      case 'right':
        pos =
          this.anchor !== this.head
            ? Math.max(this.anchor, this.head)
            : Math.min(this.text.length, pos + 1);
        break;
      case 'lineStart':
        pos = start;
        break;
      case 'lineEnd':
        pos = this.lineEndOf(pos);
        break;
      case 'up':
        if (start === 0) {
          pos = 0;
        } else {
          const prevStart = this.lineStartOf(start - 1);
          pos = Math.min(prevStart + goal, start - 1);
          keepGoal = true;
        }
        break;
      case 'down': {
        const end = this.lineEndOf(pos);
        if (end === this.text.length) {
          pos = end;
        } else {
          pos = Math.min(end + 1 + goal, this.lineEndOf(end + 1));
          keepGoal = true;
        }
        break;
      }
    }
    this.anchor = this.head = pos;
    this.goalColumn = keepGoal ? goal : null;
  }

  currentLine(): { text: string; number: number } {
    const start = this.lineStartOf(this.head);
    const number = this.text.slice(0, start).split('\n').length - 1;
    return { text: this.text.slice(start, this.lineEndOf(this.head)), number };
  }

  setText(text: string): void {
    this.text = text;
    this.anchor = this.head = text.length;
    this.goalColumn = null;
  }

  getText(): string {
    return this.text;
  }

  focus(): void {}
}
