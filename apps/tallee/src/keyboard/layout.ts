// Keyboard D as plain data (spec: Front end → Phone keyboard). No DOM here.
import type { CursorDirection } from '../editor';
import type { DecimalSeparator } from '../engine-bridge';

export type Layer = 'numbers' | 'letters';
export type AbcLayout = 'hold' | 'column';

export interface KeyboardState {
  layer: Layer;
  hand: 'right' | 'left';
  decimalSeparator: DecimalSeparator;
  /** Next letter is a capital (one-shot). */
  shift: boolean;
  /** ABC layer layout: F (`hold`, digits carry operators, the default) or H (`column`). */
  abcLayout?: AbcLayout;
  /** The sheet's recently defined variables, newest first: the start of chip row 2. */
  variables?: string[];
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
export type KeyStyle = 'digit' | 'operator' | 'advanced' | 'utility' | 'accent' | 'active' | 'tint';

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
  /** Tap types `action` on lift; holding it types this instead (ABC layer's 0 → decimal). */
  hold?: { label: string; action: KeyAction };
}

export type ChipTone = 'keyword' | 'unit' | 'money' | 'variable';

export interface Chip {
  label: string;
  tone: ChipTone;
  action: KeyAction;
}

export interface Layout {
  chipRows: Chip[][];
  keyRows: Key[][];
  /** Round keys of equal size (the number layer), or keyboard-style keys (letters). */
  round: boolean;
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

const KEYWORD_CHIPS = FUNCTIONS_AND_WORDS.map((c) => chip(c, 'keyword'));
const UNIT_AND_MONEY_CHIPS = [...UNITS.map((c) => chip(c, 'unit')), ...MONEY.map((c) => chip(c, 'money'))];

function key(label: string, action: KeyAction, style: KeyStyle, flex = 1, aria = label): Key {
  return { label, aria, action, style, flex };
}
const text = (t: string): KeyAction => ({ kind: 'text', text: t });
const digit = (d: string) => key(d, text(d), 'digit');
const binary = (op: string, aria: string) => key(op, text(` ${op} `), 'operator', 1, aria);
const enterKey = (flex: number) => key('⏎', { kind: 'enter' }, 'accent', flex, 'New line');
const backKey = (flex: number): Key => ({
  ...key('⌫', { kind: 'delete' }, 'utility', flex, 'Backspace'),
  repeat: true,
});
const move = (label: string, direction: CursorDirection, aria: string) =>
  key(label, { kind: 'move', direction }, 'utility', 1, aria);

/** Keyboard D: the Pixel calculator's 4 x 5 grid plus an extra column on the left. */
function numberRows(s: KeyboardState): Key[][] {
  const dec = s.decimalSeparator === 'comma' ? ',' : '.';
  const decimal = key(dec, text(dec), 'digit', 1, dec === ',' ? 'Decimal comma' : 'Decimal point');
  const extra = [
    key('ABC', { kind: 'layer', layer: 'letters' }, 'tint', 1, 'Letters'),
    key('^', text('^'), 'advanced', 1, 'Power'),
    key('=', { kind: 'chip', word: '=' }, 'advanced', 1, 'Assign'),
    move('◀', 'left', 'Cursor left'),
    move('▶', 'right', 'Cursor right'),
  ];
  const grid = [
    [
      key('(', text('('), 'advanced', 1, 'Open bracket'),
      key(')', text(')'), 'advanced', 1, 'Close bracket'),
      key('%', text('%'), 'advanced', 1, 'Percent'),
    ],
    ['7', '8', '9'].map(digit),
    ['4', '5', '6'].map(digit),
    ['1', '2', '3'].map(digit),
    [digit('0'), decimal, backKey(1)],
  ];
  const ops = [
    binary('/', 'Divide'),
    binary('×', 'Multiply'),
    binary('−', 'Minus'),
    binary('+', 'Plus'),
    enterKey(1),
  ];
  const flip = s.hand === 'left';
  return grid.map((g, i) => (flip ? [ops[i], ...g, extra[i]] : [extra[i], ...g, ops[i]]));
}

/** A digit that types a second character when held (ABC layer). */
function holdDigit(d: string, label: string, action: KeyAction, name: string): Key {
  return { ...key(d, text(d), 'digit', 1, `${d}, hold for ${name}`), hold: { label, action } };
}

function zeroWithDecimal(s: KeyboardState): Key {
  const dec = s.decimalSeparator === 'comma' ? ',' : '.';
  return holdDigit('0', dec, text(dec), dec === ',' ? 'decimal comma' : 'decimal point');
}

/** F: each digit carries an operator on hold. */
function holdDigits(s: KeyboardState): Key[] {
  const ops: [string, string, KeyAction, string][] = [
    ['1', '+', text(' + '), 'plus'],
    ['2', '−', text(' − '), 'minus'],
    ['3', '×', text(' × '), 'multiply'],
    ['4', '/', text(' / '), 'divide'],
    ['5', '^', text('^'), 'power'],
    ['6', '%', text('%'), 'percent'],
    ['7', '(', text('('), 'open bracket'],
    ['8', ')', text(')'), 'close bracket'],
    ['9', '=', { kind: 'chip', word: '=' }, 'assign'],
  ];
  return [...ops.map(([d, label, action, name]) => holdDigit(d, label, action, name)), zeroWithDecimal(s)];
}

/** ABC layer: digits and operators too, so a whole line can be typed without leaving it. */
function letterRows(s: KeyboardState): Key[][] {
  const letter = (c: string) => {
    const ch = s.shift ? c.toUpperCase() : c;
    return key(ch, text(ch), 'digit');
  };
  const column = s.abcLayout === 'column';
  const bottom = [
    key('123', { kind: 'layer', layer: 'numbers' }, 'utility', 1.5, 'Numbers'),
    key('(', text('('), 'advanced', 1, 'Open bracket'),
    { ...key('space', text(' '), 'digit', column ? 5 : 4, 'Space'), cursorPad: true },
    key(')', text(')'), 'advanced', 1, 'Close bracket'),
    key('=', { kind: 'chip', word: '=' }, 'advanced', 1, 'Assign'),
    enterKey(1.5),
  ];
  const shiftRow = [
    key('⇧', { kind: 'shift' }, s.shift ? 'active' : 'utility', 1.5, 'Shift'),
    ...[...'zxcvbnm'].map(letter),
    backKey(1.5),
  ];
  const left = s.hand === 'left';
  if (!column) {
    return [
      holdDigits(s),
      [...'qwertyuiop'].map(letter),
      [...'asdfghjkl'].map(letter),
      shiftRow,
      left ? bottom.reverse() : bottom,
    ];
  }
  // H: [keys, operator column keys]; the operators go to the hand's side, mirrored on the left.
  const rows: [Key[], Key[]][] = [
    [[...[...'123456789'].map(digit), zeroWithDecimal(s)], [key('%', text('%'), 'advanced', 1, 'Percent')]],
    [[...'qwertyuiop'].map(letter), [binary('/', 'Divide')]],
    [[...'asdfghjkl'].map(letter), [binary('+', 'Plus'), binary('×', 'Multiply')]],
    [shiftRow, [binary('−', 'Minus')]],
  ];
  return [
    ...rows.map(([keys, ops]) => (left ? [...ops.reverse(), ...keys] : [...keys, ...ops])),
    left ? bottom.reverse() : bottom,
  ];
}

export function buildLayout(s: KeyboardState): Layout {
  return {
    chipRows:
      s.layer === 'letters'
        ? []
        : [KEYWORD_CHIPS, [...(s.variables ?? []).map((v) => chip([v, 'w'], 'variable')), ...UNIT_AND_MONEY_CHIPS]],
    keyRows: s.layer === 'numbers' ? numberRows(s) : letterRows(s),
    round: s.layer === 'numbers',
  };
}
