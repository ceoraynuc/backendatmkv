import { Types } from 'mongoose';

import HttpStatusCodes from '@src/common/constants/HttpStatusCodes';
import { badRequest, forbidden, notFound } from '@src/common/utils/http';
import { RouteError } from '@src/common/utils/route-errors';
import QuizModel, { IQuiz, IQuizQuestion, QUESTION_TYPES, QuestionType } from '@src/models/Quiz.model';
import ResponseModel, { IResponse } from '@src/models/Response.model';
import ProgressService from '@src/services/ProgressService';
import {
  SubmittedAnswer,
  canAttempt,
  isPastTimeLimit,
  scoreQuiz,
} from '@src/services/lib/quizScoring';

/******************************************************************************
                         Public (student-safe) shapes
******************************************************************************/

/** Quiz without correct answers or explanations. */
export function toPublicQuiz(quiz: IQuiz) {
  return {
    id: String(quiz._id),
    title: quiz.title,
    description: quiz.description,
    subjectId: quiz.subjectId,
    chapterId: quiz.chapterId ?? null,
    durationMinutes: quiz.durationMinutes,
    maxAttempts: quiz.maxAttempts,
    availableFrom: quiz.availableFrom ?? null,
    dueDate: quiz.dueDate ?? null,
    questionCount: quiz.questions.length,
    questions: quiz.questions.map((q) => ({
      id: String(q._id),
      type: q.type,
      prompt: q.prompt,
      options: q.type === 'true-false' ? ['True', 'False'] : q.options,
      points: q.points,
    })),
  };
}

function toSummary(quiz: IQuiz) {
  const { questions: _q, ...rest } = toPublicQuiz(quiz);
  return rest;
}

/** Result of an attempt; correct answers only if the quiz allows it. */
function toResult(quiz: IQuiz, attempt: IResponse, attemptsUsed: number) {
  const reveal = quiz.showAnswersAfterSubmit;
  const byId = new Map(attempt.answers.map((a) => [String(a.questionId), a]));
  return {
    attemptId: String(attempt._id),
    quizId: String(quiz._id),
    quizTitle: quiz.title,
    attemptNumber: attempt.attemptNumber,
    score: attempt.score,
    maxScore: attempt.maxScore,
    percent: attempt.percent,
    submittedAt: attempt.submittedAt,
    timedOut: attempt.timedOut,
    canRetry: canAttempt(attemptsUsed, quiz.maxAttempts),
    attemptsUsed,
    maxAttempts: quiz.maxAttempts,
    showAnswers: reveal,
    questions: quiz.questions.map((q) => {
      const a = byId.get(String(q._id));
      return {
        id: String(q._id),
        type: q.type,
        prompt: q.prompt,
        options: q.type === 'true-false' ? ['True', 'False'] : q.options,
        selectedIndex: a?.selectedIndex ?? null,
        text: a?.text ?? null,
        isCorrect: a?.isCorrect ?? false,
        ...(reveal
          ? {
              correctIndex: q.correctIndex ?? null,
              acceptedAnswers: q.type === 'short-answer' ? q.acceptedAnswers : undefined,
              explanation: q.explanation ?? null,
            }
          : {}),
      };
    }),
  };
}

/******************************************************************************
                                Student side
******************************************************************************/

function isAvailable(quiz: IQuiz, now: Date): boolean {
  return !quiz.availableFrom || quiz.availableFrom <= now;
}

/**
 * Quizzes for a student, grouped as available / upcoming / completed.
 * `subjectIds` limits to the student's subjects (empty = all).
 */
async function listForStudent(userId: string, subjectIds: Types.ObjectId[], filter: { subjectId?: string }) {
  const query: Record<string, unknown> = { isPublished: true };
  if (filter.subjectId) query.subjectId = filter.subjectId;
  else if (subjectIds.length) query.subjectId = { $in: subjectIds };

  const now = new Date();
  const [quizzes, attempts] = await Promise.all([
    QuizModel.find(query).sort({ dueDate: 1, createdAt: -1 }).limit(200).populate('subjectId', 'name').lean<IQuiz[]>(),
    ResponseModel.aggregate<{ _id: Types.ObjectId; count: number; best: number; last: Date }>([
      { $match: { userId: new Types.ObjectId(userId), submittedAt: { $ne: null } } },
      { $group: { _id: '$quizId', count: { $sum: 1 }, best: { $max: '$percent' }, last: { $max: '$submittedAt' } } },
    ]),
  ]);
  const byQuiz = new Map(attempts.map((a) => [String(a._id), a]));

  const available: unknown[] = [];
  const upcoming: unknown[] = [];
  const completed: unknown[] = [];

  for (const quiz of quizzes) {
    const subject = quiz.subjectId as unknown as { _id: Types.ObjectId; name?: string } | null;
    const stats = byQuiz.get(String(quiz._id));
    const item = {
      ...toSummary({ ...quiz, subjectId: subject?._id ?? quiz.subjectId } as IQuiz),
      subjectName: subject?.name ?? '',
      attemptsUsed: stats?.count ?? 0,
      bestPercent: stats?.best ?? null,
      lastAttemptAt: stats?.last ?? null,
      canAttempt: canAttempt(stats?.count ?? 0, quiz.maxAttempts),
    };
    if (!isAvailable(quiz, now)) upcoming.push(item);
    else if (stats && !item.canAttempt) completed.push(item);
    else if (stats) {
      completed.push(item);
      available.push(item);
    } else available.push(item);
  }

  return { available, upcoming, completed };
}

async function getPublished(quizId: string): Promise<IQuiz> {
  const quiz = await QuizModel.findOne({ _id: quizId, isPublished: true }).lean<IQuiz>();
  if (!quiz) throw notFound('Quiz');
  return quiz;
}

async function countSubmitted(userId: string, quizId: string): Promise<number> {
  return ResponseModel.countDocuments({ userId, quizId, submittedAt: { $ne: null } });
}

async function getForStudent(userId: string, quizId: string) {
  const quiz = await getPublished(quizId);
  const now = new Date();
  if (!isAvailable(quiz, now)) {
    throw forbidden('This quiz is not available yet');
  }
  const [used, open] = await Promise.all([
    countSubmitted(userId, quizId),
    ResponseModel.findOne({ userId, quizId, submittedAt: null }).sort({ startedAt: -1 }).lean(),
  ]);
  return {
    ...toPublicQuiz(quiz),
    attemptsUsed: used,
    canAttempt: canAttempt(used, quiz.maxAttempts),
    openAttempt: open ? { attemptId: String(open._id), startedAt: open.startedAt } : null,
  };
}

/**
 * Start (or resume) an attempt. The server records startedAt so the timer
 * cannot be reset by reloading the page.
 */
async function startAttempt(userId: string, quizId: string) {
  const quiz = await getPublished(quizId);
  const now = new Date();
  if (!isAvailable(quiz, now)) throw forbidden('This quiz is not available yet');

  const open = await ResponseModel.findOne({ userId, quizId, submittedAt: null }).sort({ startedAt: -1 });
  if (open && !isPastTimeLimit(open.startedAt, quiz.durationMinutes, now)) {
    return { attemptId: String(open._id), startedAt: open.startedAt, durationMinutes: quiz.durationMinutes };
  }
  if (open) {
    // Timer ran out without a submission: close it with what we have (nothing).
    await finalize(quiz, open as unknown as IResponse, [], now, true);
  }

  const used = await countSubmitted(userId, quizId);
  if (!canAttempt(used, quiz.maxAttempts)) {
    throw new RouteError(HttpStatusCodes.FORBIDDEN, 'No attempts left for this quiz');
  }

  const attempt = await ResponseModel.create({
    userId,
    quizId,
    subjectId: quiz.subjectId,
    attemptNumber: used + 1,
    startedAt: now,
  });
  return { attemptId: String(attempt._id), startedAt: attempt.startedAt, durationMinutes: quiz.durationMinutes };
}

async function finalize(
  quiz: IQuiz,
  attempt: IResponse,
  answers: SubmittedAnswer[],
  now: Date,
  timedOut: boolean,
): Promise<IResponse> {
  const result = scoreQuiz(
    quiz.questions.map((q: IQuizQuestion) => ({
      id: String(q._id),
      type: q.type,
      options: q.options,
      correctIndex: q.correctIndex,
      acceptedAnswers: q.acceptedAnswers,
      points: q.points,
    })),
    timedOut && answers.length === 0 ? [] : answers,
  );

  const updated = await ResponseModel.findOneAndUpdate(
    { _id: attempt._id, submittedAt: null },
    {
      $set: {
        answers: result.answers,
        score: result.score,
        maxScore: result.maxScore,
        percent: result.percent,
        submittedAt: now,
        timedOut,
      },
    },
    { new: true },
  ).lean<IResponse>();

  if (!updated) throw badRequest('This attempt was already submitted');
  return updated;
}

/**
 * Submit answers. Scoring happens only here, on the server. Late
 * submissions (past the timer plus a grace period) are still scored but
 * flagged as timed out; answers sent after the limit are not accepted.
 */
async function submit(userId: string, quizId: string, answers: SubmittedAnswer[], attemptId?: string) {
  const quiz = await getPublished(quizId);
  const now = new Date();

  let attempt = attemptId
    ? await ResponseModel.findOne({ _id: attemptId, userId, quizId }).lean<IResponse>()
    : await ResponseModel.findOne({ userId, quizId, submittedAt: null }).sort({ startedAt: -1 }).lean<IResponse>();

  if (attempt?.submittedAt) throw badRequest('This attempt was already submitted');

  if (!attempt) {
    if (quiz.durationMinutes > 0) {
      throw badRequest('Start the quiz before submitting (timed quiz)');
    }
    const started = await startAttempt(userId, quizId);
    attempt = await ResponseModel.findById(started.attemptId).lean<IResponse>();
    if (!attempt) throw notFound('Attempt');
  }

  const late = isPastTimeLimit(attempt.startedAt, quiz.durationMinutes, now);
  const saved = await finalize(quiz, attempt, late ? [] : answers, now, late);

  await ProgressService.touchStreak(userId, now);

  const used = await countSubmitted(userId, quizId);
  return toResult(quiz, saved, used);
}

async function getAttempt(userId: string, attemptId: string, allowAnyUser = false) {
  const attempt = await ResponseModel.findById(attemptId).lean<IResponse>();
  if (!attempt || (!allowAnyUser && String(attempt.userId) !== userId)) throw notFound('Attempt');
  if (!attempt.submittedAt) throw badRequest('This attempt has not been submitted yet');
  const quiz = await QuizModel.findById(attempt.quizId).lean<IQuiz>();
  if (!quiz) throw notFound('Quiz');
  const used = await countSubmitted(String(attempt.userId), String(quiz._id));
  return toResult(quiz, attempt, used);
}

async function history(userId: string, skip: number, limit: number) {
  const filter = { userId, submittedAt: { $ne: null } };
  const [items, total] = await Promise.all([
    ResponseModel.find(filter)
      .sort({ submittedAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('quizId', 'title')
      .populate('subjectId', 'name')
      .lean(),
    ResponseModel.countDocuments(filter),
  ]);
  return {
    items: items.map((r) => {
      const quiz = r.quizId as unknown as { _id: Types.ObjectId; title?: string } | null;
      const subject = r.subjectId as unknown as { _id: Types.ObjectId; name?: string } | null;
      return {
        attemptId: String(r._id),
        quizId: quiz ? String(quiz._id) : null,
        quizTitle: quiz?.title ?? 'Deleted quiz',
        subjectName: subject?.name ?? '',
        attemptNumber: r.attemptNumber,
        score: r.score,
        maxScore: r.maxScore,
        percent: r.percent,
        timedOut: r.timedOut,
        submittedAt: r.submittedAt,
      };
    }),
    total,
  };
}

/******************************************************************************
                       Volunteer / admin quiz builder
******************************************************************************/

export interface QuizInput {
  title: string;
  description?: string;
  subjectId: string;
  chapterId?: string | null;
  durationMinutes?: number;
  maxAttempts?: number;
  showAnswersAfterSubmit?: boolean;
  availableFrom?: Date | null;
  dueDate?: Date | null;
  isPublished?: boolean;
  questions: Partial<IQuizQuestion>[];
}

/** Validate and normalize questions from the quiz builder. */
export function parseQuestions(raw: unknown): Partial<IQuizQuestion>[] {
  if (!Array.isArray(raw)) throw badRequest('questions must be a list');
  if (raw.length === 0) throw badRequest('A quiz needs at least one question');
  if (raw.length > 200) throw badRequest('A quiz can have at most 200 questions');

  return raw.map((item, i) => {
    const q = (item ?? {}) as Record<string, unknown>;
    const n = i + 1;
    const type = q.type as QuestionType;
    if (!QUESTION_TYPES.includes(type)) throw badRequest(`Question ${n}: type must be mcq, true-false or short-answer`);
    const prompt = typeof q.prompt === 'string' ? q.prompt.trim() : '';
    if (!prompt) throw badRequest(`Question ${n}: prompt is required`);
    if (prompt.length > 2000) throw badRequest(`Question ${n}: prompt is too long`);
    const explanation = typeof q.explanation === 'string' ? q.explanation.trim().slice(0, 2000) : undefined;
    const points = typeof q.points === 'number' && q.points >= 0 && q.points <= 100 ? q.points : 1;

    if (type === 'short-answer') {
      const accepted = Array.isArray(q.acceptedAnswers)
        ? q.acceptedAnswers.filter((a): a is string => typeof a === 'string' && a.trim() !== '').map((a) => a.trim().slice(0, 500))
        : [];
      if (accepted.length === 0) throw badRequest(`Question ${n}: add at least one accepted answer`);
      return { type, prompt, options: [], acceptedAnswers: accepted, explanation, points };
    }

    const options =
      type === 'true-false'
        ? ['True', 'False']
        : Array.isArray(q.options)
          ? q.options.filter((o): o is string => typeof o === 'string').map((o) => o.trim().slice(0, 500))
          : [];
    if (type === 'mcq' && (options.length < 2 || options.length > 8 || options.some((o) => !o))) {
      throw badRequest(`Question ${n}: MCQ needs 2 to 8 non-empty options`);
    }
    const correctIndex = q.correctIndex;
    if (typeof correctIndex !== 'number' || !Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length) {
      throw badRequest(`Question ${n}: choose the correct option`);
    }
    return { type, prompt, options, correctIndex, acceptedAnswers: [], explanation, points };
  });
}

/** Full quiz (with answers) for its author or an admin. */
async function getForEditor(quizId: string, user: { id: string; role: string }) {
  const quiz = await QuizModel.findById(quizId).lean<IQuiz>();
  if (!quiz) throw notFound('Quiz');
  if (user.role !== 'admin' && String(quiz.createdBy) !== user.id) {
    throw forbidden('You can only edit your own quizzes');
  }
  return quiz;
}

export default {
  toPublicQuiz,
  listForStudent,
  getForStudent,
  startAttempt,
  submit,
  getAttempt,
  history,
  parseQuestions,
  getForEditor,
} as const;
