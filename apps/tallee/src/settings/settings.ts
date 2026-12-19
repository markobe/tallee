import type { DecimalSeparator, EngineOptions } from '../engine-bridge';

/** User settings (spec: "Settings"). Stored on the device. */
export interface Settings {
  decimalSeparator: DecimalSeparator;
  /** Decimal places shown in results, 0 to 20. */
  precision: number;
  /** What `%` means between two numbers: a percentage, or modulo (spec: "Planned additions"). */
  percentMeaning: 'percent' | 'modulo';
  /** Which side the phone keyboard's operator column sits on. */
  keyboardHand: 'right' | 'left';
}

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  decimalSeparator: 'point',
  precision: 2,
  percentMeaning: 'percent',
  keyboardHand: 'right',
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
    keyboardHand: oneOf(raw.keyboardHand, ['right', 'left'], d.keyboardHand),
  };
}

export function saveSettings(settings: Settings, store: KeyValueStore = localStorage): void {
  store.setItem(KEY, JSON.stringify(settings));
}

/** The options the engine gets. The app always groups thousands. */
export function engineOptions(s: Settings): EngineOptions {
  return { decimalSeparator: s.decimalSeparator, precision: s.precision, groupThousands: true };
}
