import { daysBetween, effectiveStreak, recordActivity, toDay } from '@src/services/lib/streak';

const day = (s: string) => new Date(s + 'T10:00:00Z');

describe('streak', () => {
  it('starts at 1 on the first activity', () => {
    expect(recordActivity(undefined, day('2026-12-01'))).toEqual({
      current: 1,
      longest: 1,
      lastActiveDay: '2026-12-01',
    });
  });

  it('does not change on a second activity the same day', () => {
    const s = recordActivity({ current: 3, longest: 5, lastActiveDay: '2026-12-01' }, day('2026-12-01'));
    expect(s).toEqual({ current: 3, longest: 5, lastActiveDay: '2026-12-01' });
  });

  it('adds one on the next day and tracks the longest streak', () => {
    const s = recordActivity({ current: 5, longest: 5, lastActiveDay: '2026-12-01' }, day('2026-12-02'));
    expect(s).toEqual({ current: 6, longest: 6, lastActiveDay: '2026-12-02' });
  });

  it('resets to 1 after a missed day but keeps the longest', () => {
    const s = recordActivity({ current: 4, longest: 9, lastActiveDay: '2026-12-01' }, day('2026-12-03'));
    expect(s).toEqual({ current: 1, longest: 9, lastActiveDay: '2026-12-03' });
  });

  it('crosses month and year boundaries', () => {
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    const s = recordActivity({ current: 2, longest: 2, lastActiveDay: '2026-12-31' }, day('2027-01-01'));
    expect(s.current).toBe(3);
  });

  it('shows 0 when the streak is broken, but keeps it until the end of the next day', () => {
    const state = { current: 7, longest: 7, lastActiveDay: '2026-12-01' };
    expect(effectiveStreak(state, day('2026-12-01'))).toBe(7);
    expect(effectiveStreak(state, day('2026-12-02'))).toBe(7);
    expect(effectiveStreak(state, day('2026-12-03'))).toBe(0);
    expect(effectiveStreak(undefined, day('2026-12-03'))).toBe(0);
  });

  it('formats days in UTC', () => {
    expect(toDay(new Date('2026-12-05T23:59:59Z'))).toBe('2026-12-05');
  });
});
