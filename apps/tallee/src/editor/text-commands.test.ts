import { describe, expect, it } from 'vitest';
import { TextEditorCommands } from './text-commands';

/** `|` marks the cursor. */
function ed(marked: string) {
  const i = marked.indexOf('|');
  return new TextEditorCommands(marked.replace('|', ''), i);
}
const show = (e: TextEditorCommands) => e.text.slice(0, e.cursor) + '|' + e.text.slice(e.cursor);

describe('TextEditorCommands', () => {
  it('inserts text at the cursor and replaces a selection', () => {
    const e = ed('12|3');
    e.insertText('+');
    expect(show(e)).toBe('12+|3');
    e.select(0, 2);
    e.insertText('9');
    expect(show(e)).toBe('9|+3');
  });

  it('spaces chips like words', () => {
    const a = ed('5 km|');
    a.insertChip('in');
    expect(show(a)).toBe('5 km in |');
    const b = ed('|');
    b.insertChip('sum');
    expect(show(b)).toBe('sum |');
    const c = ed('sqrt(|');
    c.insertChip('pi');
    expect(show(c)).toBe('sqrt(pi |');
    const d = ed('1\n|');
    d.insertChip('prev');
    expect(show(d)).toBe('1\nprev |');
  });

  it('deletes backward, a selection, and nothing at the start', () => {
    const e = ed('12|3');
    e.deleteBackward();
    expect(show(e)).toBe('1|3');
    e.select(0, 2);
    e.deleteBackward();
    expect(show(e)).toBe('|');
    e.deleteBackward();
    expect(show(e)).toBe('|');
    const f = ed('a😀|');
    f.deleteBackward();
    expect(show(f)).toBe('a|');
  });

  it('enter splits the line', () => {
    const e = ed('12|34');
    e.enter();
    expect(show(e)).toBe('12\n|34');
    expect(e.currentLine()).toEqual({ text: '34', number: 1 });
  });

  it('moves left and right, clamped at the ends', () => {
    const e = ed('|ab');
    e.moveCursor('left');
    expect(show(e)).toBe('|ab');
    e.moveCursor('right');
    e.moveCursor('right');
    e.moveCursor('right');
    expect(show(e)).toBe('ab|');
  });

  it('moves up and down keeping the column', () => {
    const e = ed('12345\n1\n123|45');
    e.moveCursor('up');
    expect(show(e)).toBe('12345\n1|\n12345');
    e.moveCursor('up');
    expect(show(e)).toBe('123|45\n1\n12345');
    e.moveCursor('up');
    expect(show(e)).toBe('|12345\n1\n12345');
    const f = ed('ab|c\nx');
    f.moveCursor('down');
    expect(show(f)).toBe('abc\nx|');
    f.moveCursor('down');
    expect(show(f)).toBe('abc\nx|');
  });

  it('jumps to line start and end', () => {
    const e = ed('a\nbc|d\ne');
    e.moveCursor('lineStart');
    expect(show(e)).toBe('a\n|bcd\ne');
    e.moveCursor('lineEnd');
    expect(show(e)).toBe('a\nbcd|\ne');
  });

  it('setText replaces the sheet and puts the cursor at the end', () => {
    const e = ed('old|');
    e.setText('1\n2');
    expect(show(e)).toBe('1\n2|');
    expect(e.getText()).toBe('1\n2');
  });
});
