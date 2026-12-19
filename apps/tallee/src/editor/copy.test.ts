import { describe, expect, it } from 'vitest';
import type { LineResult } from '../engine-bridge';
import { lineWithResult, sheetWithResults } from './copy';

const value = (display: string): LineResult => ({ kind: 'value', display, error: null, value: null, spans: [] });
const none = (kind: LineResult['kind']): LineResult => ({ kind, display: '', error: null, value: null, spans: [] });

describe('copy formats', () => {
  it('writes a line with its result as "line = result"', () => {
    expect(lineWithResult('Groceries: 85 * 52  ', value('4,420'))).toBe('Groceries: 85 * 52 = 4,420');
    expect(lineWithResult('# Rent', none('header'))).toBe('# Rent');
    expect(lineWithResult('2 +* x', none('error'))).toBe('2 +* x');
  });

  it('writes the whole sheet line by line', () => {
    expect(sheetWithResults('# Trip\n5 * 2\n\nx', [none('header'), value('10'), none('empty'), none('error')])).toBe(
      '# Trip\n5 * 2 = 10\n\nx',
    );
  });

  it("doesn't repeat a value that is only written out", () => {
    expect(lineWithResult('s = 52km', value('52 km'))).toBe('s = 52km');
    expect(lineWithResult('2km', value('2 km'))).toBe('2km');
    expect(lineWithResult('Rent: 1200', value('1,200'))).toBe('Rent: 1200');
    expect(lineWithResult('1,000,000,000', value('1,000,000,000'))).toBe('1,000,000,000');
    expect(lineWithResult('d = 25B', value('25 B'))).toBe('d = 25B');
    expect(lineWithResult('s ÷ t', value('2.08 km/s'))).toBe('s ÷ t = 2.08 km/s');
    expect(lineWithResult('cyc = 1 ÷ 1GHz', value('1 ns'))).toBe('cyc = 1 ÷ 1GHz = 1 ns');
    expect(lineWithResult('x = 10.50', value('10.5'))).toBe('x = 10.50 = 10.5');
    expect(sheetWithResults('s = 52km\ns ÷ t', [value('52 km'), value('2.08 km/s')])).toBe(
      's = 52km\ns ÷ t = 2.08 km/s',
    );
  });

  it('keeps lines that have no result yet', () => {
    expect(sheetWithResults('1+1\n2+2', [value('2')])).toBe('1+1 = 2\n2+2');
  });
});
