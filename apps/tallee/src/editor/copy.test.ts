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

  it('keeps lines that have no result yet', () => {
    expect(sheetWithResults('1+1\n2+2', [value('2')])).toBe('1+1 = 2\n2+2');
  });
});
