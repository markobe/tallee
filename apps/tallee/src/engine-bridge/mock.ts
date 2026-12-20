import {
  ENGINE_API_VERSION,
  type EngineBridge,
  type EngineInfo,
  type EngineOptions,
  type LineResult,
  type RatesStatus,
  type Span,
} from './types';

/**
 * A stand-in engine for tests and for running the UI in a plain browser.
 * It reads headers, comments and `+ - * / ( )` arithmetic only, with floats.
 * It follows the contract's shape exactly; it is not the real engine.
 */
export class MockEngineBridge implements EngineBridge {
  async evaluateSheet(text: string, options: EngineOptions): Promise<LineResult[]> {
    return text.split('\n').map((line) => evaluateLine(line, options));
  }
  async engineInfo(): Promise<EngineInfo> {
    return { apiVersion: ENGINE_API_VERSION, engineVersion: 'mock' };
  }
  async ratesStatus(): Promise<RatesStatus> {
    return { asOf: null, source: 'builtin' };
  }
  async refreshRates(): Promise<RatesStatus> {
    return this.ratesStatus();
  }
}

class MathError extends Error {}

type Token =
  | { kind: 'number'; value: number; start: number; end: number }
  | { kind: 'op'; op: string; start: number; end: number };

function lineResult(kind: LineResult['kind'], spans: Span[]): LineResult {
  return { kind, display: '', error: null, value: null, spans };
}

export function evaluateLine(line: string, options: EngineOptions): LineResult {
  const start = line.length - line.trimStart().length;
  const trimmed = line.trim();
  const whole: Span[] = trimmed ? [{ start, end: start + trimmed.length, kind: 'header' }] : [];
  if (!trimmed) return lineResult('empty', []);
  if (trimmed.startsWith('#')) return lineResult('header', whole);
  // API v4: `#` after an expression comments out the rest of the line.
  const hash = line.indexOf('#');
  const note: Span[] = hash >= 0 ? [{ start: hash, end: start + trimmed.length, kind: 'comment' }] : [];
  if (hash >= 0) line = line.slice(0, hash);

  // `Label: expr` evaluates the text after the colon.
  const label = /^\s*[A-Za-z][\w ]*:/.exec(line);
  const tokens = tokenize(label ? ' '.repeat(label[0].length) + line.slice(label[0].length) : line, options);
  const spans: Span[] = label ? [{ start, end: label[0].length, kind: 'label' }] : [];
  for (const t of tokens ?? []) {
    spans.push({ start: t.start, end: t.end, kind: t.kind === 'number' ? 'number' : 'operator' });
  }
  spans.push(...note);
  try {
    if (!tokens) throw new SyntaxError();
    const n = parse(tokens);
    if (!Number.isFinite(n)) throw new MathError();
    const rounded = roundTo(n, options.precision);
    return {
      kind: 'value',
      display: format(rounded, options),
      error: null,
      value: { kind: 'number', number: plain(rounded), unit: null, unix: null },
      spans,
    };
  } catch (e) {
    return { ...lineResult('error', spans), error: e instanceof MathError ? 'math' : 'syntax' };
  }
}

function tokenize(line: string, options: EngineOptions): Token[] | null {
  const mark = options.decimalSeparator === 'comma' ? ',' : '.';
  const tokens: Token[] = [];
  let i = 0;
  while (i < line.length) {
    const c = line[i];
    if (c === ' ' || c === '\t') {
      i++;
    } else if (c === '/' && line[i + 1] === '/') {
      tokens.push({ kind: 'op', op: '//', start: i, end: i + 2 });
      i += 2;
    } else if ('+-*/()'.includes(c) || (c === '%' && options.percentMeaning === 'modulo')) {
      tokens.push({ kind: 'op', op: c, start: i, end: i + 1 });
      i++;
    } else if (/[0-9]/.test(c) || (c === mark && /[0-9]/.test(line[i + 1] ?? ''))) {
      let j = i;
      while (j < line.length && (/[0-9]/.test(line[j]) || line[j] === mark)) j++;
      const value = Number(line.slice(i, j).replace(mark, '.'));
      if (Number.isNaN(value)) return null;
      tokens.push({ kind: 'number', value, start: i, end: j });
      i = j;
    } else {
      return null;
    }
  }
  return tokens;
}

/** expr := term (('+'|'-') term)*; term := unary (('*'|'/'|'//'|'%') unary)*; unary := '-' unary | atom */
function parse(tokens: Token[]): number {
  let pos = 0;
  const peek = () => {
    const t = tokens[pos];
    return t?.kind === 'op' ? t.op : undefined;
  };
  const expr = (): number => {
    let v = term();
    for (let op = peek(); op === '+' || op === '-'; op = peek()) {
      pos++;
      v = op === '+' ? v + term() : v - term();
    }
    return v;
  };
  const term = (): number => {
    let v = unary();
    for (let op = peek(); op === '*' || op === '/' || op === '//' || op === '%'; op = peek()) {
      pos++;
      const r = unary();
      if (op !== '*' && r === 0) throw new MathError();
      // `//` floors like Python; `%` is Python-style modulo (sign of the right side).
      if (op === '//') v = Math.floor(v / r);
      else v = op === '*' ? v * r : op === '/' ? v / r : v - r * Math.floor(v / r);
    }
    return v;
  };
  const unary = (): number => {
    if (peek() === '-') {
      pos++;
      return -unary();
    }
    const t = tokens[pos++];
    if (!t) throw new SyntaxError();
    if (t.kind === 'number') return t.value;
    if (t.op !== '(') throw new SyntaxError();
    const v = expr();
    if (peek() !== ')') throw new SyntaxError();
    pos++;
    return v;
  };
  const v = expr();
  if (pos !== tokens.length) throw new SyntaxError();
  return v;
}

function roundTo(n: number, places: number): number {
  const r = Number(n.toFixed(Math.min(places, 20)));
  return Object.is(r, -0) ? 0 : r;
}

/** "." as the mark, no grouping, no exponent for ordinary sizes. */
function plain(n: number): string {
  return String(n);
}

function format(n: number, options: EngineOptions): string {
  const [int, frac] = plain(Math.abs(n)).split('.');
  const sign = n < 0 ? '-' : '';
  const [mark, group] = options.decimalSeparator === 'comma' ? [',', '.'] : ['.', ','];
  const grouped = options.groupThousands ? int.replace(/\B(?=(\d{3})+(?!\d))/g, group) : int;
  return sign + grouped + (frac ? mark + frac : '');
}
