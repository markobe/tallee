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
    expect(buildLayout({ ...base, layer: 'letters' }).round).toBe(false);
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

  it('has two chip rows: functions and words, then money and units', () => {
    expect(chipLabels()).toEqual([
      ['sqrt', 'round', '^', 'pi', 'k', 'M', 'div', 'mod', 'in', '%', 'of', 'off', 'on', 'sum', 'prev'],
      ['$', '€', '£', 'EUR', 'USD', 'GBP', 'CHF', 'km', 'm', 'cm', 'mi', 'kg', 'g', 'lb', 'h', 'min', 'GB', 'MB'],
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

  it('mirrors the bottom row of the letter layer', () => {
    expect(labels({ layer: 'letters', hand: 'left' })[3]).toEqual(['⏎', '"', '=', 'space', ':', '123']);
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

  it('colours chips by syntax class', () => {
    const chips = buildLayout(base).chipRows.flat();
    const tone = (l: string) => chips.find((c) => c.label === l)!.tone;
    expect(tone('in')).toBe('keyword');
    expect(tone('km')).toBe('unit');
    expect(tone('EUR')).toBe('money');
  });
});

describe('letter layer', () => {
  it('has qwerty rows with shift, backspace and a bottom row', () => {
    expect(labels({ layer: 'letters' })).toEqual([
      'qwertyuiop'.split(''),
      'asdfghjkl'.split(''),
      ['⇧', ...'zxcvbnm'.split(''), '⌫'],
      ['123', ':', 'space', '=', '"', '⏎'],
    ]);
  });

  it('shows capitals while shift is on', () => {
    expect(labels({ layer: 'letters', shift: true })[0][0]).toBe('Q');
    const q = buildLayout({ ...base, layer: 'letters', shift: true }).keyRows[0][0];
    expect(q.action).toEqual({ kind: 'text', text: 'Q' });
  });

  it('keeps = next to space as an assign chip, and marks space as a cursor pad', () => {
    const keys = buildLayout({ ...base, layer: 'letters' }).keyRows[3];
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

  it('types ": " for labels and a plain space', () => {
    const keys = buildLayout({ ...base, layer: 'letters' }).keyRows.flat();
    expect(keys.find((k) => k.label === ':')!.action).toEqual({ kind: 'text', text: ': ' });
    expect(keys.find((k) => k.label === 'space')!.action).toEqual({ kind: 'text', text: ' ' });
  });
});

describe('landscape (compact)', () => {
  it('joins the two chip rows into one, in the same order', () => {
    const rows = buildLayout({ ...base, compact: true }).chipRows;
    expect(rows).toHaveLength(1);
    expect(rows[0].map((c) => c.label)).toEqual(buildLayout(base).chipRows.flat().map((c) => c.label));
  });

  it('keeps the same keys on both layers', () => {
    for (const layer of ['numbers', 'letters'] as const) {
      expect(labels({ layer, compact: true })).toEqual(labels({ layer }));
    }
  });
});
