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
});

const KEY = 'tallee.settings';
const MAX_PRECISION = 20;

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
  };
}

export function saveSettings(settings: Settings, store: KeyValueStore = localStorage): void {
  store.setItem(KEY, JSON.stringify(settings));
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
export function keyboardSetup(s: Settings, touch: boolean): { ours: boolean; abcLayout: 'hold' | 'column' } {
  return { ours: touch && s.keyboard !== 'system', abcLayout: s.keyboard === 'H' ? 'column' : 'hold' };
}

/** Switching between System and our keyboards needs a fresh editor, so the screen reloads. */
export function needsReload(before: Settings, after: Settings, touch: boolean): boolean {
  return keyboardSetup(before, touch).ours !== keyboardSetup(after, touch).ours;
}
