// Keyboard B as plain data (spec: Front end → Phone keyboard). No DOM here.
import type { CursorDirection } from '../editor';
import type { DecimalSeparator } from '../engine-bridge';

export type Layer = 'numbers' | 'letters';

export interface KeyboardState {
  layer: Layer;
  hand: 'right' | 'left';
  decimalSeparator: DecimalSeparator;
  /** Next letter is a capital (one-shot). */
  shift: boolean;
}

export type KeyAction =
  | { kind: 'text'; text: string }
  | { kind: 'chip'; word: string }
  | { kind: 'function'; name: string }
  | { kind: 'delete' }
  | { kind: 'enter' }
  | { kind: 'move'; direction: CursorDirection }
  | { kind: 'layer'; layer: Layer }
  | { kind: 'shift' };

/** Key colour role: digits brightest, operators violet, navigation dimmest. */
export type KeyStyle = 'digit' | 'operator' | 'advanced' | 'utility' | 'accent' | 'active';

export interface Key {
  label: string;
  aria: string;
  action: KeyAction;
  style: KeyStyle;
  /** Relative width in its row. */
  flex: number;
  /** Space on the ABC layer: slide or hold to move the cursor; types on release. */
  cursorPad?: boolean;
  /** Held down, the key repeats (⌫). */
  repeat?: boolean;
}

export type ChipTone = 'keyword' | 'unit' | 'money';

export interface Chip {
  label: string;
  tone: ChipTone;
  action: KeyAction;
}

export interface Layout {
  chipRows: Chip[][];
  keyRows: Key[][];
}

// Chip kinds: w = word chip, s = symbol (typed bare), f = function name + "(".
type ChipDef = [label: string, kind: 'w' | 's' | 'f'];

const FUNCTIONS_AND_WORDS: ChipDef[] = [
  ['sqrt', 'f'], ['round', 'f'], ['^', 's'], ['pi', 'w'], ['k', 's'], ['M', 's'],
  ['div', 'w'], ['mod', 'w'], ['in', 'w'], ['%', 's'], ['of', 'w'], ['off', 'w'],
  ['on', 'w'], ['sum', 'w'], ['prev', 'w'],
];
const MONEY: ChipDef[] = [
  ['$', 's'], ['€', 's'], ['£', 's'], ['EUR', 'w'], ['USD', 'w'], ['GBP', 'w'], ['CHF', 'w'],
];
const UNITS: ChipDef[] = [
  ['km', 'w'], ['m', 'w'], ['cm', 'w'], ['mi', 'w'], ['kg', 'w'], ['g', 'w'], ['lb', 'w'],
  ['h', 'w'], ['min', 'w'], ['GB', 'w'], ['MB', 'w'],
];

function chip([label, kind]: ChipDef, tone: ChipTone): Chip {
  const action: KeyAction =
    kind === 's'
      ? { kind: 'text', text: label }
      : kind === 'f'
        ? { kind: 'function', name: label }
        : { kind: 'chip', word: label };
  return { label, tone, action };
}

const CHIP_ROWS: Chip[][] = [
  FUNCTIONS_AND_WORDS.map((c) => chip(c, 'keyword')),
  [...MONEY.map((c) => chip(c, 'money')), ...UNITS.map((c) => chip(c, 'unit'))],
];

const BIG = 1.3;

function key(label: string, action: KeyAction, style: KeyStyle, flex = 1, aria = label): Key {
  return { label, aria, action, style, flex };
}
const text = (t: string): KeyAction => ({ kind: 'text', text: t });
const digit = (d: string) => key(d, text(d), 'digit', BIG);
const binary = (op: string, aria: string) => key(op, text(` ${op} `), 'operator', 1, aria);
const enterKey = (flex: number) => key('⏎', { kind: 'enter' }, 'accent', flex, 'New line');
const backKey = (flex: number): Key => ({
  ...key('⌫', { kind: 'delete' }, 'utility', flex, 'Backspace'),
  repeat: true,
});
const move = (label: string, direction: CursorDirection, aria: string) =>
  key(label, { kind: 'move', direction }, 'utility', 1, aria);

function numberRows(s: KeyboardState): Key[][] {
  const dec = s.decimalSeparator === 'comma' ? ',' : '.';
  const decimal = key(dec, text(dec), 'digit', BIG, dec === ',' ? 'Decimal comma' : 'Decimal point');
  const left = [
    key('(', text('('), 'advanced', 0.8, 'Open bracket'),
    key(')', text(')'), 'advanced', 0.8, 'Close bracket'),
    key('%', text('%'), 'advanced', 0.8, 'Percent'),
    key('=', { kind: 'chip', word: '=' }, 'advanced', 0.8, 'Assign'),
  ];
  const right = [
    binary('÷', 'Divide'),
    binary('×', 'Multiply'),
    binary('−', 'Minus'),
    binary('+', 'Plus'),
  ];
  const middle = [
    ['7', '8', '9'].map(digit),
    ['4', '5', '6'].map(digit),
    ['1', '2', '3'].map(digit),
    [decimal, digit('0'), enterKey(BIG)],
  ];
  const flip = s.hand === 'left';
  const rows = middle.map((m, i) => (flip ? [right[i], ...m, left[i]] : [left[i], ...m, right[i]]));

  const abc = [key('ABC', { kind: 'layer', layer: 'letters' }, 'utility', 1.2, 'Letters')];
  const arrows = [
    move('◀', 'left', 'Cursor left'),
    move('▲', 'up', 'Line up'),
    move('▼', 'down', 'Line down'),
    move('▶', 'right', 'Cursor right'),
  ];
  const back = [backKey(1.6)];
  rows.push(flip ? [...back, ...arrows, ...abc] : [...abc, ...arrows, ...back]);
  return rows;
}

function letterRows(s: KeyboardState): Key[][] {
  const letter = (c: string) => {
    const ch = s.shift ? c.toUpperCase() : c;
    return key(ch, text(ch), 'digit');
  };
  const bottom = [
    key('123', { kind: 'layer', layer: 'numbers' }, 'utility', 1.5, 'Numbers'),
    key(':', text(': '), 'operator', 1, 'Label colon'),
    { ...key('space', text(' '), 'digit', 3.5, 'Space'), cursorPad: true },
    key('=', { kind: 'chip', word: '=' }, 'advanced', 1, 'Assign'),
    key('"', text('"'), 'operator', 1, 'Quote, for inline comments'),
    enterKey(1.5),
  ];
  return [
    [...'qwertyuiop'].map(letter),
    [...'asdfghjkl'].map(letter),
    [
      key('⇧', { kind: 'shift' }, s.shift ? 'active' : 'utility', 1.5, 'Shift'),
      ...[...'zxcvbnm'].map(letter),
      backKey(1.5),
    ],
    s.hand === 'left' ? bottom.reverse() : bottom,
  ];
}

export function buildLayout(s: KeyboardState): Layout {
  return {
    chipRows: CHIP_ROWS,
    keyRows: s.layer === 'numbers' ? numberRows(s) : letterRows(s),
  };
}
