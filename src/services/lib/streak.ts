/******************************************************************************
  Daily-activity streak calculation (pure functions, unit tested).

  A streak counts consecutive UTC days with learning activity. Activity on the
  same day leaves the streak unchanged; activity on the next day adds one;
  a gap of more than one day starts again at 1.
******************************************************************************/

export interface StreakState {
  current: number;
  longest: number;
  lastActiveDay?: string;
}

/** YYYY-MM-DD for a date in UTC. */
export function toDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Whole days between two YYYY-MM-DD strings (b - a). */
export function daysBetween(a: string, b: string): number {
  const ms = Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z');
  return Math.round(ms / 86_400_000);
}

/** Apply one activity event at `now` and return the new streak state. */
export function recordActivity(state: StreakState | undefined, now: Date): StreakState {
  const today = toDay(now);
  const current = state?.current ?? 0;
  const longest = state?.longest ?? 0;
  const last = state?.lastActiveDay;

  if (!last) {
    return { current: 1, longest: Math.max(longest, 1), lastActiveDay: today };
  }

  const gap = daysBetween(last, today);

  if (gap <= 0) {
    // Same day (or a clock that went backwards): no change.
    return { current: Math.max(current, 1), longest: Math.max(longest, current, 1), lastActiveDay: last };
  }

  const next = gap === 1 ? current + 1 : 1;
  return { current: next, longest: Math.max(longest, next), lastActiveDay: today };
}

/**
 * The streak as it should be shown at `now`: if the last active day was
 * before yesterday the streak has been broken and shows 0.
 */
export function effectiveStreak(state: StreakState | undefined, now: Date): number {
  if (!state?.lastActiveDay) return 0;
  const gap = daysBetween(state.lastActiveDay, toDay(now));
  return gap <= 1 ? state.current : 0;
}
