import { describe, expect, it } from 'vitest';
import type { EditorCommands } from './commands';

/** A test handle on an EditorCommands implementation. */
export interface EditorUnderTest {
  commands: EditorCommands;
  text(): string;
  cursor(): number;
  select(anchor: number, head: number): void;
}

/**
 * The behaviour every EditorCommands must have. Run against the reference
 * (TextEditorCommands) and the CodeMirror sheet, and usable by any track's fake.
 * `make(text, cursor)` builds an editor holding `text` with the cursor at `cursor`.
 */
export function describeEditorCommands(name: string, make: (text: string, cursor: number) => EditorUnderTest) {
  /** `|` marks the cursor. */
  const ed = (marked: string) => make(marked.replace('|', ''), marked.indexOf('|'));
  const show = (e: EditorUnderTest) => e.text().slice(0, e.cursor()) + '|' + e.text().slice(e.cursor());

  describe(`${name}: EditorCommands`, () => {
    it('inserts text at the cursor and replaces a selection', () => {
      const e = ed('12|3');
      e.commands.insertText('+');
      expect(show(e)).toBe('12+|3');
      e.select(0, 2);
      e.commands.insertText('9');
      expect(show(e)).toBe('9|+3');
    });

    it('spaces chips like words', () => {
      const cases: [string, string, string][] = [
        ['5 km|', 'in', '5 km in |'],
        ['|', 'sum', 'sum |'],
        ['sqrt(|', 'pi', 'sqrt(pi |'],
        ['1\n|', 'prev', '1\nprev |'],
      ];
      for (const [before, word, after] of cases) {
        const e = ed(before);
        e.commands.insertChip(word);
        expect(show(e)).toBe(after);
      }
    });

    it('deletes backward, a selection, and nothing at the start', () => {
      const e = ed('12|3');
      e.commands.deleteBackward();
      expect(show(e)).toBe('1|3');
      e.select(0, 2);
      e.commands.deleteBackward();
      expect(show(e)).toBe('|');
      e.commands.deleteBackward();
      expect(show(e)).toBe('|');
      const f = ed('a😀|');
      f.commands.deleteBackward();
      expect(show(f)).toBe('a|');
    });

    it('enter splits the line', () => {
      const e = ed('12|34');
      e.commands.enter();
      expect(show(e)).toBe('12\n|34');
      expect(e.commands.currentLine()).toEqual({ text: '34', number: 1 });
    });

    it('moves left and right, clamped at the ends', () => {
      const e = ed('|ab');
      e.commands.moveCursor('left');
      expect(show(e)).toBe('|ab');
      e.commands.moveCursor('right');
      e.commands.moveCursor('right');
      e.commands.moveCursor('right');
      expect(show(e)).toBe('ab|');
    });

    it('collapses a selection on left and right', () => {
      const e = ed('|abcd');
      e.select(1, 3);
      e.commands.moveCursor('left');
      expect(show(e)).toBe('a|bcd');
      e.select(1, 3);
      e.commands.moveCursor('right');
      expect(show(e)).toBe('abc|d');
    });

    it('moves up and down keeping the column', () => {
      const e = ed('12345\n1\n123|45');
      e.commands.moveCursor('up');
      expect(show(e)).toBe('12345\n1|\n12345');
      e.commands.moveCursor('up');
      expect(show(e)).toBe('123|45\n1\n12345');
      e.commands.moveCursor('up');
      expect(show(e)).toBe('|12345\n1\n12345');
      const f = ed('ab|c\nx');
      f.commands.moveCursor('down');
      expect(show(f)).toBe('abc\nx|');
      f.commands.moveCursor('down');
      expect(show(f)).toBe('abc\nx|');
    });

    it('jumps to line start and end', () => {
      const e = ed('a\nbc|d\ne');
      e.commands.moveCursor('lineStart');
      expect(show(e)).toBe('a\n|bcd\ne');
      e.commands.moveCursor('lineEnd');
      expect(show(e)).toBe('a\nbcd|\ne');
    });

    it('setText replaces the sheet and puts the cursor at the end', () => {
      const e = ed('old|');
      e.commands.setText('1\n2');
      expect(show(e)).toBe('1\n2|');
      expect(e.commands.getText()).toBe('1\n2');
    });
  });
}
