import { describe, expect, it } from 'vitest';
import { clockTime, dayLabel, groupByDay } from './days';

// Built from local dates so the tests pass in any time zone.
const at = (d: number, h = 12, m = 0) => new Date(2026, 11, d, h, m).getTime();

describe('history days', () => {
  it('labels Today, Yesterday, then the date', () => {
    const now = at(19, 9);
    expect(dayLabel(at(19, 0, 1), now)).toBe('Today');
    expect(dayLabel(at(18, 23, 59), now)).toBe('Yesterday');
    expect(dayLabel(at(14), now)).toBe('14 Dec 2026');
    expect(dayLabel(new Date(2025, 0, 3).getTime(), now)).toBe('3 Jan 2025');
  });

  it('shows the time as HH:MM', () => {
    expect(clockTime(at(19, 7, 5))).toBe('07:05');
    expect(clockTime(at(19, 23, 59))).toBe('23:59');
  });

  it('groups newest-first entries by day, keeping their order', () => {
    const now = at(19, 18);
    const items = [at(19, 17), at(19, 9), at(18, 22), at(14, 8), at(14, 7)].map((t, i) => ({ id: `${i}`, at: t }));
    expect(groupByDay(items, now).map((g) => [g.day, g.items.map((x) => x.id)])).toEqual([
      ['Today', ['0', '1']],
      ['Yesterday', ['2']],
      ['14 Dec 2026', ['3', '4']],
    ]);
  });
});
