/**
 * What other parts of the app may do to the sheet editor. The phone keyboard
 * (src/keyboard) and the side panel (src/panel) use only this, never
 * CodeMirror directly, so the editor can change without breaking them.
 *
 * `TextEditorCommands` (text-commands.ts) is the reference behaviour over a
 * plain string; the CodeMirror editor must pass the same tests.
 */
export type CursorDirection = 'left' | 'right' | 'up' | 'down' | 'lineStart' | 'lineEnd';

export interface EditorCommands {
  /** Insert text at the cursor, replacing the selection. */
  insertText(text: string): void;
  /**
   * Insert a chip's word (`in`, `sum`, `km`): like insertText, but adds a
   * space before it unless the cursor is at a line start, after a space or
   * after `(`, and always one space after it.
   */
  insertChip(word: string): void;
  /** Delete the selection, or the character before the cursor (⌫). */
  deleteBackward(): void;
  /** Split the line at the cursor (⏎). */
  enter(): void;
  moveCursor(direction: CursorDirection): void;
  /** Text of the line the cursor is on, and its 0-based number. */
  currentLine(): { text: string; number: number };
  /** Replace the whole sheet (opening another sheet); cursor goes to the end. */
  setText(text: string): void;
  getText(): string;
  focus(): void;
}
