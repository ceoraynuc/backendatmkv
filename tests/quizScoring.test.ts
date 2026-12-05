import { canAttempt, isPastTimeLimit, normalizeText, scoreQuiz, ScorableQuestion } from '@src/services/lib/quizScoring';

const questions: ScorableQuestion[] = [
  { id: 'q1', type: 'mcq', options: ['a', 'b', 'c'], correctIndex: 2 },
  { id: 'q2', type: 'true-false', options: ['True', 'False'], correctIndex: 0, points: 2 },
  { id: 'q3', type: 'short-answer', options: [], acceptedAnswers: ['Photosynthesis', 'photo synthesis'] },
];

describe('scoreQuiz', () => {
  it('scores all correct answers', () => {
    const r = scoreQuiz(questions, [
      { questionId: 'q1', selectedIndex: 2 },
      { questionId: 'q2', selectedIndex: 0 },
      { questionId: 'q3', text: '  PHOTOSYNTHESIS ' },
    ]);
    expect(r.score).toBe(4);
    expect(r.maxScore).toBe(4);
    expect(r.percent).toBe(100);
    expect(r.correctCount).toBe(3);
  });

  it('gives 0 for wrong or missing answers', () => {
    const r = scoreQuiz(questions, [{ questionId: 'q1', selectedIndex: 0 }]);
    expect(r.score).toBe(0);
    expect(r.percent).toBe(0);
    expect(r.answers.map((a) => a.isCorrect)).toEqual([false, false, false]);
  });

  it('uses points and rounds the percentage', () => {
    const r = scoreQuiz(questions, [{ questionId: 'q2', selectedIndex: 0 }]);
    expect(r.score).toBe(2);
    expect(r.percent).toBe(50);
  });

  it('ignores unknown questions, duplicates and bad types', () => {
    const r = scoreQuiz(questions, [
      { questionId: 'q1', selectedIndex: 2 },
      { questionId: 'q1', selectedIndex: 0 },
      { questionId: 'nope', selectedIndex: 1 },
      { questionId: 'q2', selectedIndex: 0.5 as number },
    ]);
    expect(r.score).toBe(1);
    expect(r.answers).toHaveLength(3);
  });

  it('handles an empty quiz', () => {
    expect(scoreQuiz([], []).percent).toBe(0);
  });

  it('normalizes text', () => {
    expect(normalizeText('  Photo   Synthesis ')).toBe('photo synthesis');
  });
});

describe('timer and retry policy', () => {
  const start = new Date('2026-12-05T10:00:00Z');

  it('allows submissions within the time limit plus grace', () => {
    expect(isPastTimeLimit(start, 10, new Date('2026-12-05T10:10:20Z'))).toBe(false);
    expect(isPastTimeLimit(start, 10, new Date('2026-12-05T10:10:31Z'))).toBe(true);
  });

  it('never times out untimed quizzes', () => {
    expect(isPastTimeLimit(start, 0, new Date('2030-01-01T00:00:00Z'))).toBe(false);
  });

  it('enforces max attempts (0 = unlimited)', () => {
    expect(canAttempt(0, 1)).toBe(true);
    expect(canAttempt(1, 1)).toBe(false);
    expect(canAttempt(99, 0)).toBe(true);
  });
});
