// Spec: Front end → Phone keyboard. The layout as data, before any DOM.
import { describe, expect, it } from 'vitest';
import { buildLayout, type KeyboardState } from './layout';

const base: KeyboardState = { layer: 'numbers', hand: 'right', decimalSeparator: 'point', shift: false };
const labels = (s: Partial<KeyboardState> = {}) =>
  buildLayout({ ...base, ...s }).keyRows.map((row) => row.map((k) => k.label));
const chipLabels = (s: Partial<KeyboardState> = {}) =>
  buildLayout({ ...base, ...s }).chipRows.map((row) => row.map((c) => c.label));

describe('number layer (keyboard D), right hand', () => {
  it('is the Pixel calculator grid plus an extra column on the left', () => {
    expect(labels()).toEqual([
      ['ABC', '(', ')', '%', '/'],
      ['^', '7', '8', '9', '×'],
      ['=', '4', '5', '6', '−'],
      ['◀', '1', '2', '3', '+'],
      ['▶', '0', '.', '⌫', '⏎'],
    ]);
  });

  it('makes all 25 keys the same size and marks them round', () => {
    const keys = buildLayout(base).keyRows.flat();
    expect(keys).toHaveLength(25);
    expect(new Set(keys.map((k) => k.flex))).toEqual(new Set([1]));
    expect(buildLayout(base).round).toBe(true);
    expect(buildLayout({ ...base, layer: 'letters', abcLayout: 'column' }).round).toBe(false);
  });

  it('has no up or down keys', () => {
    const moves = buildLayout(base)
      .keyRows.flat()
      .filter((k) => k.action.kind === 'move');
    expect(moves.map((k) => k.action)).toEqual([
      { kind: 'move', direction: 'left' },
      { kind: 'move', direction: 'right' },
    ]);
  });

  it('has two chip rows: functions and words, then units and money', () => {
    expect(chipLabels()).toEqual([
      ['sqrt', 'round', '^', 'pi', 'k', 'M', 'div', 'mod', 'in', '%', 'of', 'off', 'on', 'sum', 'prev'],
      ['km', 'm', 'cm', 'mi', 'kg', 'g', 'lb', 'h', 'min', 'GB', 'MB', '$', '€', '£', 'EUR', 'USD', 'GBP', 'CHF'],
    ]);
  });

  it('gives every key an accessible name', () => {
    const keys = buildLayout(base).keyRows.flat();
    const aria = Object.fromEntries(keys.map((k) => [k.label, k.aria]));
    expect(aria['.']).toBe('Decimal point');
    expect(aria['⏎']).toBe('New line');
    expect(aria['⌫']).toBe('Backspace');
    expect(aria['◀']).toBe('Cursor left');
    expect(aria['▶']).toBe('Cursor right');
    expect(aria['/']).toBe('Divide');
    expect(aria['^']).toBe('Power');
    expect(aria['ABC']).toBe('Letters');
    for (const k of keys) expect(k.aria).not.toBe('');
  });
});

describe('decimal key follows the setting', () => {
  it('shows and types a comma in comma mode', () => {
    const dec = buildLayout({ ...base, decimalSeparator: 'comma' }).keyRows[4][2];
    expect(dec.label).toBe(',');
    expect(dec.aria).toBe('Decimal comma');
    expect(dec.action).toEqual({ kind: 'text', text: ',' });
  });

  it('types a point in point mode', () => {
    expect(buildLayout(base).keyRows[4][2].action).toEqual({ kind: 'text', text: '.' });
  });
});

describe('left hand', () => {
  it('swaps the first and last columns', () => {
    expect(labels({ hand: 'left' })).toEqual([
      ['/', '(', ')', '%', 'ABC'],
      ['×', '7', '8', '9', '^'],
      ['−', '4', '5', '6', '='],
      ['+', '1', '2', '3', '◀'],
      ['⏎', '0', '.', '⌫', '▶'],
    ]);
  });

  it('mirrors every row of the letter layer', () => {
    expect(labels({ layer: 'letters', abcLayout: 'column', hand: 'left' })).toEqual([
      ['%', ...'1234567890'.split('')],
      ['/', ...'qwertyuiop'.split('')],
      ['×', '+', ...'asdfghjkl'.split('')],
      ['−', '⇧', ...'zxcvbnm'.split(''), '⌫'],
      ['⏎', '=', ')', 'space', '(', '123'],
    ]);
  });
});

describe('what keys insert', () => {
  const action = (label: string, s: Partial<KeyboardState> = {}) =>
    buildLayout({ ...base, ...s }).keyRows.flat().find((k) => k.label === label)!.action;
  const chip = (label: string) =>
    buildLayout(base).chipRows.flat().find((c) => c.label === label)!.action;

  it('spaces the basic operators', () => {
    expect(action('×')).toEqual({ kind: 'text', text: ' × ' });
    expect(action('/')).toEqual({ kind: 'text', text: ' / ' });
    expect(action('^')).toEqual({ kind: 'text', text: '^' });
    expect(action('−')).toEqual({ kind: 'text', text: ' − ' });
  });

  it('types ( ) % bare and = as a word chip', () => {
    expect(action('(')).toEqual({ kind: 'text', text: '(' });
    expect(action('%')).toEqual({ kind: 'text', text: '%' });
    expect(action('=')).toEqual({ kind: 'chip', word: '=' });
  });

  it('maps navigation keys to editor commands and layers', () => {
    expect(action('⏎')).toEqual({ kind: 'enter' });
    expect(action('⌫')).toEqual({ kind: 'delete' });
    expect(action('◀')).toEqual({ kind: 'move', direction: 'left' });
    expect(action('▶')).toEqual({ kind: 'move', direction: 'right' });
    expect(action('ABC')).toEqual({ kind: 'layer', layer: 'letters' });
    expect(action('123', { layer: 'letters' })).toEqual({ kind: 'layer', layer: 'numbers' });
  });

  it('inserts words, symbols and functions by chip kind', () => {
    expect(chip('in')).toEqual({ kind: 'chip', word: 'in' });
    expect(chip('km')).toEqual({ kind: 'chip', word: 'km' });
    expect(chip('EUR')).toEqual({ kind: 'chip', word: 'EUR' });
    expect(chip('$')).toEqual({ kind: 'text', text: '$' });
    expect(chip('€')).toEqual({ kind: 'text', text: '€' });
    expect(chip('k')).toEqual({ kind: 'text', text: 'k' });
    expect(chip('sqrt')).toEqual({ kind: 'function', name: 'sqrt' });
  });

  it('starts the second chip row with the sheet\'s recent variables, in orange', () => {
    const row = buildLayout({ ...base, variables: ['rent', 'food'] }).chipRows[1];
    expect(row.slice(0, 3).map((c) => c.label)).toEqual(['rent', 'food', 'km']);
    expect(row[0].tone).toBe('variable');
    expect(row[0].action).toEqual({ kind: 'chip', word: 'rent' });
  });

  it('colours chips by syntax class', () => {
    const chips = buildLayout(base).chipRows.flat();
    const tone = (l: string) => chips.find((c) => c.label === l)!.tone;
    expect(tone('in')).toBe('keyword');
    expect(tone('km')).toBe('unit');
    expect(tone('EUR')).toBe('money');
  });
});

describe('letter layer H (operator column)', () => {
  it('has a digit row, qwerty rows and an operator column, with no chip rows', () => {
    expect(labels({ layer: 'letters', abcLayout: 'column' })).toEqual([
      [...'1234567890'.split(''), '%'],
      [...'qwertyuiop'.split(''), '/'],
      [...'asdfghjkl'.split(''), '+', '×'],
      ['⇧', ...'zxcvbnm'.split(''), '⌫', '−'],
      ['123', '(', 'space', ')', '=', '⏎'],
    ]);
    expect(buildLayout({ ...base, layer: 'letters', abcLayout: 'column', variables: ['x'] }).chipRows).toEqual([]);
  });

  it('types digits and operators like the number layer', () => {
    const keys = buildLayout({ ...base, layer: 'letters', abcLayout: 'column' }).keyRows.flat();
    const act = (l: string) => keys.find((k) => k.label === l)!.action;
    expect(act('7')).toEqual({ kind: 'text', text: '7' });
    expect(act('+')).toEqual({ kind: 'text', text: ' + ' });
    expect(act('×')).toEqual({ kind: 'text', text: ' × ' });
    expect(act('/')).toEqual({ kind: 'text', text: ' / ' });
    expect(act('−')).toEqual({ kind: 'text', text: ' − ' });
    expect(act('(')).toEqual({ kind: 'text', text: '(' });
    expect(act(')')).toEqual({ kind: 'text', text: ')' });
    expect(act('%')).toEqual({ kind: 'text', text: '%' });
  });

  it('puts the decimal on a hold of 0, following the setting', () => {
    const zero = (d: 'point' | 'comma') =>
      buildLayout({ ...base, layer: 'letters', abcLayout: 'column', decimalSeparator: d }).keyRows[0].find((k) => k.label === '0')!;
    expect(zero('point').action).toEqual({ kind: 'text', text: '0' });
    expect(zero('point').hold).toEqual({ label: '.', action: { kind: 'text', text: '.' } });
    expect(zero('point').aria).toBe('0, hold for decimal point');
    expect(zero('comma').hold).toEqual({ label: ',', action: { kind: 'text', text: ',' } });
    expect(zero('comma').aria).toBe('0, hold for decimal comma');
  });

  it('gives each row the same total width', () => {
    const widths = buildLayout({ ...base, layer: 'letters', abcLayout: 'column' }).keyRows.map((r) =>
      r.reduce((sum, k) => sum + k.flex, 0),
    );
    expect(new Set(widths).size).toBe(1);
  });

  it('shows capitals while shift is on', () => {
    expect(labels({ layer: 'letters', abcLayout: 'column', shift: true })[1][0]).toBe('Q');
    const q = buildLayout({ ...base, layer: 'letters', abcLayout: 'column', shift: true }).keyRows[1][0];
    expect(q.action).toEqual({ kind: 'text', text: 'Q' });
  });

  it('has = as an assign chip, and marks space as a cursor pad', () => {
    const keys = buildLayout({ ...base, layer: 'letters', abcLayout: 'column' }).keyRows[4];
    const eq = keys.find((k) => k.label === '=')!;
    expect(eq.action).toEqual({ kind: 'chip', word: '=' });
    expect(eq.aria).toBe('Assign');
    expect(keys.find((k) => k.label === 'space')!.cursorPad).toBe(true);
    expect(keys.filter((k) => k.cursorPad)).toHaveLength(1);
  });

  it('marks only ⌫ as repeating, on both layers', () => {
    for (const layer of ['numbers', 'letters'] as const) {
      const keys = buildLayout({ ...base, layer }).keyRows.flat();
      expect(keys.filter((k) => k.repeat).map((k) => k.label)).toEqual(['⌫']);
    }
  });

  it('types a plain space and has no : or " keys', () => {
    const keys = buildLayout({ ...base, layer: 'letters', abcLayout: 'column' }).keyRows.flat();
    expect(keys.filter((k) => k.label === ':' || k.label === '"')).toEqual([]);
    expect(keys.find((k) => k.label === 'space')!.action).toEqual({ kind: 'text', text: ' ' });
  });
});

describe('letter layer F (digits with operators on hold, the default)', () => {
  const f = (s: Partial<KeyboardState> = {}) => buildLayout({ ...base, layer: 'letters', ...s });

  it('is a digit row over qwerty, with ( ) = around space and no chip rows', () => {
    expect(labels({ layer: 'letters' })).toEqual([
      '1234567890'.split(''),
      'qwertyuiop'.split(''),
      'asdfghjkl'.split(''),
      ['⇧', ...'zxcvbnm'.split(''), '⌫'],
      ['123', '(', 'space', ')', '=', '⏎'],
    ]);
    expect(f().chipRows).toEqual([]);
    expect(labels({ layer: 'letters', abcLayout: 'hold' })).toEqual(labels({ layer: 'letters' }));
  });

  it('puts an operator on a hold of each digit', () => {
    const digits = f().keyRows[0];
    expect(digits.map((k) => k.hold!.label)).toEqual(['+', '−', '×', '/', '^', '%', '(', ')', '=', '.']);
    const hold = (d: string) => digits.find((k) => k.label === d)!.hold!.action;
    expect(hold('1')).toEqual({ kind: 'text', text: ' + ' });
    expect(hold('3')).toEqual({ kind: 'text', text: ' × ' });
    expect(hold('5')).toEqual({ kind: 'text', text: '^' });
    expect(hold('9')).toEqual({ kind: 'chip', word: '=' });
    expect(hold('0')).toEqual({ kind: 'text', text: '.' });
    expect(f({ decimalSeparator: 'comma' }).keyRows[0][9].hold!.action).toEqual({ kind: 'text', text: ',' });
    expect(digits[0].action).toEqual({ kind: 'text', text: '1' });
    expect(digits[0].aria).toBe('1, hold for plus');
    expect(digits[9].aria).toBe('0, hold for decimal point');
  });

  it('mirrors only the bottom row on the left hand', () => {
    expect(labels({ layer: 'letters', hand: 'left' })[0]).toEqual('1234567890'.split(''));
    expect(labels({ layer: 'letters', hand: 'left' })[4]).toEqual(['⏎', '=', ')', 'space', '(', '123']);
  });
});
