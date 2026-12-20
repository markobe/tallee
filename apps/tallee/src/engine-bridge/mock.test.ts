import { describe, expect, it } from 'vitest';
import { MockEngineBridge } from './mock';
import { ENGINE_API_VERSION, type EngineOptions } from './types';

const point: EngineOptions = { decimalSeparator: 'point', precision: 2, groupThousands: true };
const comma: EngineOptions = { ...point, decimalSeparator: 'comma' };
const engine = new MockEngineBridge();

async function one(line: string, options = point) {
  const [result] = await engine.evaluateSheet(line, options);
  return result;
}

describe('MockEngineBridge', () => {
  it('returns one result per line, in order', async () => {
    const results = await engine.evaluateSheet('1+1\n\n# Head\n7 // 2 # half\n2*3', point);
    expect(results.map((r) => r.kind)).toEqual(['value', 'empty', 'header', 'value', 'value']);
    expect(results.map((r) => r.display)).toEqual(['2', '', '', '3', '6']);
  });

  it('respects precedence and parentheses', async () => {
    expect((await one('2 + 3 * 4')).display).toBe('14');
    expect((await one('(2 + 3) * 4')).display).toBe('20');
    expect((await one('-3 + 1')).display).toBe('-2');
  });

  it('rounds to the precision and drops trailing zeros', async () => {
    expect((await one('1/3')).display).toBe('0.33');
    expect((await one('10/4')).display).toBe('2.5');
    expect((await one('1/3', { ...point, precision: 4 })).display).toBe('0.3333');
  });

  it('groups thousands only when asked', async () => {
    expect((await one('1234567.5')).display).toBe('1,234,567.5');
    expect((await one('1234567.5', { ...point, groupThousands: false })).display).toBe('1234567.5');
  });

  it('reads and writes a decimal comma', async () => {
    expect((await one('1,5 + 1', comma)).display).toBe('2,5');
    expect((await one('1234,5 * 2', comma)).display).toBe('2.469');
  });

  it('gives the raw value with a point and no grouping', async () => {
    const r = await one('1234.5 * 2');
    expect(r.value).toEqual({ kind: 'number', number: '2469', unit: null, unix: null });
    expect(r.error).toBeNull();
  });

  it('marks unreadable lines and division by zero as errors with no display', async () => {
    expect(await one('2 +* x')).toMatchObject({ kind: 'error', error: 'syntax', display: '', value: null });
    expect(await one('1/0')).toMatchObject({ kind: 'error', error: 'math', display: '' });
  });

  it('returns spans in UTF-16 offsets', async () => {
    expect((await one('12 + 3')).spans).toEqual([
      { start: 0, end: 2, kind: 'number' },
      { start: 3, end: 4, kind: 'operator' },
      { start: 5, end: 6, kind: 'number' },
    ]);
    expect((await one('# Rent')).spans).toEqual([{ start: 0, end: 6, kind: 'header' }]);
    expect((await one('  # x')).spans).toEqual([{ start: 2, end: 5, kind: 'header' }]);
    expect((await one('1 # x')).spans).toEqual([
      { start: 0, end: 1, kind: 'number' },
      { start: 2, end: 5, kind: 'comment' },
    ]);
  });

  it('reports the API version it implements', async () => {
    expect((await engine.engineInfo()).apiVersion).toBe(ENGINE_API_VERSION);
    expect((await engine.ratesStatus()).source).toBe('builtin');
  });
});

describe('MockEngineBridge labels', () => {
  it('evaluates the text after a label', async () => {
    const r = await one('Rent: 1200 * 12');
    expect(r.display).toBe('14,400');
    expect(r.spans[0]).toEqual({ start: 0, end: 5, kind: 'label' });
  });
});

describe('MockEngineBridge % as modulo', () => {
  it('reads % between values as Python-style modulo only when asked', async () => {
    const modulo = { ...point, percentMeaning: 'modulo' as const };
    expect((await one('10 % 3', modulo)).display).toBe('1');
    expect((await one('-7 % 3', modulo)).display).toBe('2');
    expect((await one('7 % -3', modulo)).display).toBe('-2');
    expect((await one('10 % 3')).kind).toBe('error');
  });

  it('implements API version 4: # comments, // floor division', async () => {
    expect(ENGINE_API_VERSION).toBe(4);
    expect((await one('7 // 2')).display).toBe('3');
    expect((await one('-7 // 2')).display).toBe('-4');
    expect((await one('7 // 0')).error).toBe('math');
    const noted = await one('10 / 4 # quarter');
    expect(noted.display).toBe('2.5');
    expect(noted.spans.at(-1)).toEqual({ start: 7, end: 16, kind: 'comment' });
    expect((await one('# Title')).kind).toBe('header');
  });
});
