import type { DecimalSeparator, EngineOptions, NumberFormat } from '../engine-bridge';

/** User settings (spec: "Settings"). Stored on the device. */
export interface Settings {
  decimalSeparator: DecimalSeparator;
  /** Decimal places shown in results, 0 to 20. */
  precision: number;
  /** What `%` means between two numbers: a percentage, or modulo (spec: "Planned additions"). */
  percentMeaning: 'percent' | 'modulo';
  /** How results show numbers: as typed, or as powers of ten (spec: "Number formatting"). */
  numberFormat: NumberFormat;
  /** Which side the phone keyboard's operator column sits on. */
  keyboardHand: 'right' | 'left';
  /** The phone keyboard: Tallee's F (default) or H, or Android's own. */
  keyboard: PhoneKeyboard;
  /** Size of the sheet's text. */
  fontSize: FontSize;
  /** Height scale of the keyboard's number layer, 0.7 to 1.5 (spec: "Settings"). */
  numbersHeight: number;
  /** Height scale of the keyboard's ABC layer, 0.7 to 1.5. */
  lettersHeight: number;
}

export type FontSize = 'small' | 'medium' | 'large';
export type PhoneKeyboard = 'F' | 'H' | 'system';

/** Sheet text size and line height for each font size. */
const FONT_SIZES: Record<FontSize, { size: number; line: number }> = {
  small: { size: 14, line: 24 },
  medium: { size: 16, line: 28 },
  large: { size: 19, line: 32 },
};

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  decimalSeparator: 'point',
  precision: 2,
  percentMeaning: 'percent',
  numberFormat: 'auto',
  keyboardHand: 'right',
  keyboard: 'F',
  fontSize: 'medium',
  numbersHeight: 1,
  lettersHeight: 1,
});

const KEY = 'tallee.settings';
const MAX_PRECISION = 20;
/**
 * Bumped when the keyboards' 100% changed (2: both 1.2 x the old ABC height,
 * Marko 2026-12-20). Heights saved under an older scale start again at 100%.
 */
const KEYBOARD_HEIGHTS_VERSION = 2;
export const KEYBOARD_HEIGHT = { min: 0.7, max: 1.5, step: 0.05 } as const;

/** A keyboard height scale clamped to its range and rounded to a slider step. */
function keyboardHeight(v: unknown, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  const { min, max, step } = KEYBOARD_HEIGHT;
  const stepped = Math.round(v / step) * step;
  return Number(Math.min(max, Math.max(min, stepped)).toFixed(2));
}

/** The part of `Storage` we use, so tests can pass an in-memory one. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(v as T) ? (v as T) : fallback;
}

/** Read settings, repairing anything missing or invalid with the defaults. */
export function loadSettings(store: KeyValueStore = localStorage): Settings {
  let raw: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(store.getItem(KEY) ?? '{}');
    if (parsed && typeof parsed === 'object') raw = parsed as Record<string, unknown>;
  } catch {
    // broken JSON: use the defaults
  }
  const d = DEFAULT_SETTINGS;
  const heightsCurrent = raw.keyboardHeights === KEYBOARD_HEIGHTS_VERSION;
  const precision =
    typeof raw.precision === 'number' && Number.isFinite(raw.precision)
      ? Math.min(MAX_PRECISION, Math.max(0, Math.round(raw.precision)))
      : d.precision;
  return {
    decimalSeparator: oneOf(raw.decimalSeparator, ['point', 'comma'], d.decimalSeparator),
    precision,
    percentMeaning: oneOf(raw.percentMeaning, ['percent', 'modulo'], d.percentMeaning),
    numberFormat: oneOf(raw.numberFormat, ['auto', 'scientific', 'engineering'], d.numberFormat),
    keyboardHand: oneOf(raw.keyboardHand, ['right', 'left'], d.keyboardHand),
    keyboard: oneOf(raw.keyboard, ['F', 'H', 'system'], d.keyboard),
    fontSize: oneOf(raw.fontSize, ['small', 'medium', 'large'], d.fontSize),
    numbersHeight: heightsCurrent ? keyboardHeight(raw.numbersHeight, d.numbersHeight) : d.numbersHeight,
    lettersHeight: heightsCurrent ? keyboardHeight(raw.lettersHeight, d.lettersHeight) : d.lettersHeight,
  };
}

export function saveSettings(settings: Settings, store: KeyValueStore = localStorage): void {
  store.setItem(KEY, JSON.stringify({ ...settings, keyboardHeights: KEYBOARD_HEIGHTS_VERSION }));
}

/** The options the engine gets. The app always groups thousands. */
export function engineOptions(s: Settings): EngineOptions {
  return {
    decimalSeparator: s.decimalSeparator,
    precision: s.precision,
    groupThousands: true,
    percentMeaning: s.percentMeaning,
    numberFormat: s.numberFormat,
  };
}

/** Apply the settings that are pure styling (font size) as CSS variables. */
export function applySettings(
  s: Settings,
  style: Pick<CSSStyleDeclaration, 'setProperty'> = document.documentElement.style,
): void {
  const { size, line } = FONT_SIZES[s.fontSize];
  style.setProperty('--sheet-size', `${size}px`);
  style.setProperty('--sheet-line', `${line}px`);
}

/**
 * How the phone keyboard is set up (spec: "Settings"): Tallee's own keyboard
 * (F or H, which differ in the ABC layer) on a touch screen, unless System is
 * chosen; then the sheet takes Android's keyboard.
 */
export function keyboardSetup(
  s: Settings,
  touch: boolean,
): { ours: boolean; abcLayout: 'hold' | 'column'; numbersHeight: number; lettersHeight: number } {
  return {
    ours: touch && s.keyboard !== 'system',
    abcLayout: s.keyboard === 'H' ? 'column' : 'hold',
    numbersHeight: s.numbersHeight,
    lettersHeight: s.lettersHeight,
  };
}

/** Switching between System and our keyboards needs a fresh editor, so the screen reloads. */
export function needsReload(before: Settings, after: Settings, touch: boolean): boolean {
  return keyboardSetup(before, touch).ours !== keyboardSetup(after, touch).ours;
}
