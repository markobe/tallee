// Spec: Front end → Phone keyboard, chip row 2 (variable chips).
import { describe, expect, it } from 'vitest';
import { recentVariables } from './variables';

describe('recentVariables', () => {
  it('is empty for a sheet without assignments', () => {
    expect(recentVariables('')).toEqual([]);
    expect(recentVariables('2 + 2\n5 km in m\n# rent = 3')).toEqual([]);
  });

  it('lists the three most recently defined names, newest first', () => {
    expect(recentVariables('a = 1\nb = 2\nc = a + b\nd = 4')).toEqual(['d', 'c', 'b']);
  });

  it('counts a name defined twice at its latest line', () => {
    expect(recentVariables('rent = $900\nfood = $300\nrent = $950')).toEqual(['rent', 'food']);
  });

  it('accepts spaces around = and names with digits and underscores', () => {
    expect(recentVariables('  tax_2 =0.2\nv=$20')).toEqual(['v', 'tax_2']);
  });

  it('ignores lines that do not start with a name and =', () => {
    expect(recentVariables('2 = 3\nx + 1 = 2\nlabel: y = 3\n"note" z = 1')).toEqual([]);
  });
});
