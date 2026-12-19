import type { CursorDirection } from './commands';

/** Pure editing rules shared by every EditorCommands implementation. */

/** The text a chip inserts after `before` (the character before the cursor). */
export function chipText(before: string | undefined, word: string): string {
  const needsSpace = before !== undefined && before !== '' && before !== '\n' && before !== ' ' && before !== '(';
  return `${needsSpace ? ' ' : ''}${word} `;
}

const lineStartOf = (text: string, pos: number) => text.lastIndexOf('\n', pos - 1) + 1;
const lineEndOf = (text: string, pos: number) => {
  const end = text.indexOf('\n', pos);
  return end === -1 ? text.length : end;
};

/**
 * Where the cursor goes. Up and down move by text line (not wrapped rows)
 * and keep `goal`, the column the cursor is aiming for; other moves reset it.
 */
export function moveTarget(
  text: string,
  anchor: number,
  head: number,
  goal: number | null,
  direction: CursorDirection,
): { pos: number; goal: number | null } {
  const start = lineStartOf(text, head);
  const column = goal ?? head - start;
  switch (direction) {
    case 'left':
      return { pos: anchor !== head ? Math.min(anchor, head) : Math.max(0, head - 1), goal: null };
    case 'right':
      return { pos: anchor !== head ? Math.max(anchor, head) : Math.min(text.length, head + 1), goal: null };
    case 'lineStart':
      return { pos: start, goal: null };
    case 'lineEnd':
      return { pos: lineEndOf(text, head), goal: null };
    case 'up': {
      if (start === 0) return { pos: 0, goal: null };
      const prevStart = lineStartOf(text, start - 1);
      return { pos: Math.min(prevStart + column, start - 1), goal: column };
    }
    case 'down': {
      const end = lineEndOf(text, head);
      if (end === text.length) return { pos: end, goal: null };
      return { pos: Math.min(end + 1 + column, lineEndOf(text, end + 1)), goal: column };
    }
  }
}

/** The line holding `pos`: its text and 0-based number. */
export function lineAt(text: string, pos: number): { text: string; number: number } {
  const start = lineStartOf(text, pos);
  const number = text.slice(0, start).split('\n').length - 1;
  return { text: text.slice(start, lineEndOf(text, pos)), number };
}
