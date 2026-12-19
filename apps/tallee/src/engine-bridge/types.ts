/**
 * The engine-to-app contract, mirrored from spec/spec.md, "Engine API" ->
 * "Tauri commands (app shell)". A change here is a spec change.
 */

/** The `tallee_engine::API_VERSION` this front end is written against. */
export const ENGINE_API_VERSION = 3;

export type DecimalSeparator = 'point' | 'comma';

/** What the front end sends with each evaluation. `now`, `utcOffsetMinutes`
 * and `rates` are filled in by the Rust side. */
export interface EngineOptions {
  decimalSeparator: DecimalSeparator;
  precision: number;
  groupThousands: boolean;
  /** What `%` means before a value; 'percent' when left out (API v2). */
  percentMeaning?: PercentMeaning;
  /** How numbers are shown; 'auto' when left out (API v3). */
  numberFormat?: NumberFormat;
}

export type PercentMeaning = 'percent' | 'modulo';

export type NumberFormat = 'auto' | 'scientific' | 'engineering';

export type LineKind = 'empty' | 'header' | 'comment' | 'value' | 'error';
export type EvalError = 'syntax' | 'math';
export type ValueKind = 'number' | 'percent' | 'date' | 'datetime' | 'time';

export interface Value {
  kind: ValueKind;
  /** Exact decimal, "." as the mark, no grouping ("1234.5"). */
  number: string | null;
  /** Display symbol ("km/h", "€"); null for plain numbers. */
  unit: string | null;
  /** Date, DateTime and Time: Unix seconds. */
  unix: number | null;
}

export type SpanKind =
  | 'number'
  | 'unit'
  | 'currency'
  | 'operator'
  | 'keyword'
  | 'function'
  | 'constant'
  | 'variable'
  | 'label'
  | 'comment'
  | 'header'
  | 'quoted'
  | 'unknown';

/** A highlighted range of one line, in UTF-16 code units (JS string indices). */
export interface Span {
  start: number;
  end: number;
  kind: SpanKind;
}

export interface LineResult {
  kind: LineKind;
  /** What the results column shows; "" unless kind is 'value'. */
  display: string;
  error: EvalError | null;
  value: Value | null;
  spans: Span[];
}

export interface EngineInfo {
  apiVersion: number;
  engineVersion: string;
}

export type RatesSource = 'live' | 'cache' | 'builtin';

export interface RatesStatus {
  asOf: number | null;
  source: RatesSource;
}

/**
 * The one way the app talks to the engine. `TauriEngineBridge` calls the Rust
 * side; `MockEngineBridge` runs in tests and in a plain browser (`npm run dev`).
 */
export interface EngineBridge {
  /** One result per line of `text`, in order. Called on every edit. */
  evaluateSheet(text: string, options: EngineOptions): Promise<LineResult[]>;
  engineInfo(): Promise<EngineInfo>;
  ratesStatus(): Promise<RatesStatus>;
  refreshRates(): Promise<RatesStatus>;
}
