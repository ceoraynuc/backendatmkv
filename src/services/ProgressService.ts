import { Types } from 'mongoose';

import { notFound } from '@src/common/utils/http';
import ChapterModel from '@src/models/Chapter.model';
import ProgressModel, { IProgress } from '@src/models/Progress.model';
import ResponseModel from '@src/models/Response.model';
import SubjectModel from '@src/models/Subject.model';
import UserModel from '@src/models/User.model';
import { effectiveStreak, recordActivity, toDay } from '@src/services/lib/streak';

/** Seconds accepted from one heartbeat (client sends about every 60s). */
export const MAX_HEARTBEAT_SECONDS = 300;
const DAILY_HISTORY_DAYS = 90;

async function getOrCreate(userId: string): Promise<IProgress> {
  const progress = await ProgressModel.findOneAndUpdate(
    { userId },
    { $setOnInsert: { userId } },
    { upsert: true, new: true },
  ).lean<IProgress>();
  return progress as IProgress;
}

/** Update the user's daily streak and last-active time. */
async function touchStreak(userId: string, now = new Date()): Promise<void> {
  const user = await UserModel.findById(userId).select('streak');
  if (!user) return;
  const next = recordActivity(user.streak, now);
  await UserModel.updateOne({ _id: userId }, { $set: { streak: next, lastActiveAt: now } });
}

async function completeChapter(userId: string, chapterId: string) {
  const chapter = await ChapterModel.findById(chapterId).select('subjectId').lean();
  if (!chapter) throw notFound('Chapter');

  await getOrCreate(userId);
  await ProgressModel.updateOne(
    { userId, 'completedChapters.chapterId': { $ne: chapter._id } },
    {
      $push: {
        completedChapters: {
          chapterId: chapter._id,
          subjectId: chapter.subjectId,
          completedAt: new Date(),
        },
      },
    },
  );
  await ProgressModel.updateOne(
    { userId },
    { $set: { lastActivityAt: new Date(), lastChapterId: chapter._id } },
  );
  await touchStreak(userId);

  return getProgress(userId);
}

async function addTime(userId: string, seconds: number, chapterId?: string) {
  const secs = Math.max(0, Math.min(Math.round(seconds), MAX_HEARTBEAT_SECONDS));
  const now = new Date();
  const day = toDay(now);

  await getOrCreate(userId);
  // Increment today's entry if it exists, otherwise push a new one.
  const inc = await ProgressModel.updateOne(
    { userId, 'daily.day': day },
    {
      $inc: { totalSeconds: secs, 'daily.$.seconds': secs },
      $set: { lastActivityAt: now, ...(chapterId ? { lastChapterId: chapterId } : {}) },
    },
  );
  if (inc.matchedCount === 0) {
    await ProgressModel.updateOne(
      { userId },
      {
        $inc: { totalSeconds: secs },
        $set: { lastActivityAt: now, ...(chapterId ? { lastChapterId: chapterId } : {}) },
        $push: { daily: { $each: [{ day, seconds: secs }], $slice: -DAILY_HISTORY_DAYS } },
      },
    );
  }
  if (secs > 0) await touchStreak(userId, now);

  return { recordedSeconds: secs };
}

/**
 * Full progress for one student: per-subject completion, quiz scores,
 * streak, time spent, daily history and a summary.
 */
async function getProgress(userId: string) {
  const [progress, user, responses] = await Promise.all([
    getOrCreate(userId),
    UserModel.findById(userId).select('streak enrolledSubjects').lean(),
    ResponseModel.find({ userId, submittedAt: { $ne: null } })
      .sort({ submittedAt: -1 })
      .limit(50)
      .populate('quizId', 'title')
      .lean(),
  ]);

  const completedIds = new Set(progress.completedChapters.map((c) => String(c.chapterId)));

  // Subjects the student is enrolled in, or every published subject.
  const subjectFilter: Record<string, unknown> = { isPublished: true };
  if (user?.enrolledSubjects?.length) subjectFilter._id = { $in: user.enrolledSubjects };
  const subjects = await SubjectModel.find(subjectFilter).sort({ order: 1, name: 1 }).limit(100).lean();

  const chapterCounts = await ChapterModel.aggregate<{ _id: Types.ObjectId; ids: Types.ObjectId[] }>([
    { $match: { subjectId: { $in: subjects.map((s) => s._id) }, isPublished: true } },
    { $group: { _id: '$subjectId', ids: { $push: '$_id' } } },
  ]);
  const chaptersBySubject = new Map(chapterCounts.map((c) => [String(c._id), c.ids.map(String)]));

  const subjectProgress = subjects.map((s) => {
    const ids = chaptersBySubject.get(String(s._id)) ?? [];
    const done = ids.filter((id) => completedIds.has(id)).length;
    return {
      subjectId: String(s._id),
      name: s.name,
      done,
      total: ids.length,
      percent: ids.length ? Math.round((done / ids.length) * 100) : 0,
    };
  });

  const quizScores = responses.map((r) => {
    const quiz = r.quizId as unknown as { _id: Types.ObjectId; title?: string } | null;
    return {
      attemptId: String(r._id),
      quizId: quiz ? String(quiz._id) : String(r.quizId),
      quizTitle: quiz?.title ?? 'Quiz',
      score: r.score,
      maxScore: r.maxScore,
      percent: r.percent,
      submittedAt: r.submittedAt,
    };
  });

  const totalChapters = subjectProgress.reduce((n, s) => n + s.total, 0);
  const doneChapters = subjectProgress.reduce((n, s) => n + s.done, 0);
  const averageScore = quizScores.length
    ? Math.round(quizScores.reduce((n, q) => n + q.percent, 0) / quizScores.length)
    : null;

  const now = new Date();
  const last7 = new Set(
    Array.from({ length: 7 }, (_, i) => toDay(new Date(now.getTime() - i * 86_400_000))),
  );

  return {
    subjects: subjectProgress,
    completedChapters: progress.completedChapters,
    quizScores,
    streak: {
      current: effectiveStreak(user?.streak, now),
      longest: user?.streak?.longest ?? 0,
      lastActiveDay: user?.streak?.lastActiveDay ?? null,
    },
    timeSpent: {
      totalSeconds: progress.totalSeconds,
      last7DaysSeconds: progress.daily
        .filter((d) => last7.has(d.day))
        .reduce((n, d) => n + d.seconds, 0),
    },
    history: progress.daily.slice(-30),
    lastActivityAt: progress.lastActivityAt ?? null,
    lastChapterId: progress.lastChapterId ?? null,
    summary: {
      overallPercent: totalChapters ? Math.round((doneChapters / totalChapters) * 100) : 0,
      chaptersCompleted: doneChapters,
      chaptersTotal: totalChapters,
      quizzesTaken: quizScores.length,
      averageScore,
    },
  };
}

export default { getOrCreate, completeChapter, addTime, getProgress, touchStreak } as const;
