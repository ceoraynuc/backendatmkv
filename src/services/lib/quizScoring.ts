/******************************************************************************
  Server-side quiz scoring (pure functions, unit tested).
******************************************************************************/

export type QuestionType = 'mcq' | 'true-false' | 'short-answer';

export interface ScorableQuestion {
  id: string;
  type: QuestionType;
  options: string[];
  correctIndex?: number | null;
  acceptedAnswers?: string[];
  points?: number;
}

export interface SubmittedAnswer {
  questionId: string;
  selectedIndex?: number | null;
  text?: string | null;
}

export interface ScoredAnswer {
  questionId: string;
  selectedIndex: number | null;
  text: string | null;
  isCorrect: boolean;
  pointsAwarded: number;
}

export interface ScoreResult {
  answers: ScoredAnswer[];
  score: number;
  maxScore: number;
  percent: number;
  correctCount: number;
}

/** Normalize free text for comparison: trim, lower-case, collapse spaces. */
export function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Score answers against the questions. Unknown question ids are ignored;
 * unanswered questions score 0. Only the server knows the correct answers.
 */
export function scoreQuiz(
  questions: ScorableQuestion[],
  submitted: SubmittedAnswer[],
): ScoreResult {
  const byId = new Map<string, SubmittedAnswer>();
  for (const answer of submitted) {
    if (answer && typeof answer.questionId === 'string' && !byId.has(answer.questionId)) {
      byId.set(answer.questionId, answer);
    }
  }

  let score = 0;
  let maxScore = 0;
  let correctCount = 0;

  const answers = questions.map((q): ScoredAnswer => {
    const points = q.points ?? 1;
    maxScore += points;
    const given = byId.get(q.id);
    const selectedIndex =
      typeof given?.selectedIndex === 'number' && Number.isInteger(given.selectedIndex)
        ? given.selectedIndex
        : null;
    const text = typeof given?.text === 'string' ? given.text.slice(0, 2000) : null;

    let isCorrect = false;
    if (q.type === 'short-answer') {
      if (text !== null && text.trim() !== '') {
        const normalized = normalizeText(text);
        isCorrect = (q.acceptedAnswers ?? []).some((a) => normalizeText(a) === normalized);
      }
    } else if (selectedIndex !== null && typeof q.correctIndex === 'number') {
      isCorrect = selectedIndex === q.correctIndex;
    }

    const pointsAwarded = isCorrect ? points : 0;
    score += pointsAwarded;
    if (isCorrect) correctCount += 1;

    return {
      questionId: q.id,
      selectedIndex: q.type === 'short-answer' ? null : selectedIndex,
      text: q.type === 'short-answer' ? text : null,
      isCorrect,
      pointsAwarded,
    };
  });

  const percent = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
  return { answers, score, maxScore, percent, correctCount };
}

/** Grace period for network latency when checking the timer. */
export const TIMER_GRACE_MS = 30_000;

/** True when an attempt started at `startedAt` is past its time limit. */
export function isPastTimeLimit(
  startedAt: Date,
  durationMinutes: number,
  now: Date,
  graceMs = TIMER_GRACE_MS,
): boolean {
  if (!durationMinutes || durationMinutes <= 0) return false;
  return now.getTime() > startedAt.getTime() + durationMinutes * 60_000 + graceMs;
}

/** True when another attempt is allowed (maxAttempts 0 = unlimited). */
export function canAttempt(previousAttempts: number, maxAttempts: number): boolean {
  return maxAttempts <= 0 || previousAttempts < maxAttempts;
}
