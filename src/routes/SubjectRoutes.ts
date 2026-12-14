import { Request, Response, Router } from 'express';

import { requireAuth } from '@src/common/middleware/authMiddleware';
import { currentUser, getPage, notFound, paged, sendOk } from '@src/common/utils/http';
import { escapeRegex, optStr, reqId } from '@src/common/utils/validate';
import ChapterModel, { IChapter } from '@src/models/Chapter.model';
import ContentModel from '@src/models/Content.model';
import ProgressModel from '@src/models/Progress.model';
import QuizModel from '@src/models/Quiz.model';
import SubjectModel, { ISubject } from '@src/models/Subject.model';

/******************************************************************************
  /api/subjects and /api/chapters — published learning content
******************************************************************************/

export const subjectRouter = Router();
export const chapterRouter = Router();
subjectRouter.use(requireAuth);
chapterRouter.use(requireAuth);

async function completedSet(userId: string): Promise<Set<string>> {
  const progress = await ProgressModel.findOne({ userId }).select('completedChapters.chapterId').lean();
  return new Set((progress?.completedChapters ?? []).map((c) => String(c.chapterId)));
}

function subjectDto(s: ISubject) {
  return {
    id: String(s._id),
    name: s.name,
    slug: s.slug,
    description: s.description,
    grade: s.grade,
    thumbnailUrl: s.thumbnailUrl ?? null,
    order: s.order,
  };
}

/** GET /api/subjects?grade=&q=&page=&limit= */
subjectRouter.get('/', async (req: Request, res: Response) => {
  const query = req.query as Record<string, unknown>;
  const page = getPage(req, 50);
  const filter: Record<string, unknown> = { isPublished: true };
  const grade = optStr(query, 'grade', { max: 20 });
  const q = optStr(query, 'q', { max: 100 });
  if (grade) filter.grade = grade;
  if (q) filter.name = { $regex: escapeRegex(q), $options: 'i' };

  const [subjects, total] = await Promise.all([
    SubjectModel.find(filter).sort({ order: 1, name: 1 }).skip(page.skip).limit(page.limit).lean<ISubject[]>(),
    SubjectModel.countDocuments(filter),
  ]);

  const ids = subjects.map((s) => s._id);
  const [counts, done] = await Promise.all([
    ChapterModel.aggregate<{ _id: unknown; total: number; videos: number; ids: unknown[] }>([
      { $match: { subjectId: { $in: ids }, isPublished: true } },
      { $group: { _id: '$subjectId', total: { $sum: 1 }, videos: { $sum: { $size: '$videos' } }, ids: { $push: '$_id' } } },
    ]),
    completedSet(currentUser(req).id),
  ]);
  const bySubject = new Map(counts.map((c) => [String(c._id), c]));

  const items = subjects.map((s) => {
    const c = bySubject.get(String(s._id));
    const completed = (c?.ids ?? []).filter((id) => done.has(String(id))).length;
    const totalChapters = c?.total ?? 0;
    return {
      ...subjectDto(s),
      chapterCount: totalChapters,
      videoCount: c?.videos ?? 0,
      completedChapters: completed,
      percent: totalChapters ? Math.round((completed / totalChapters) * 100) : 0,
    };
  });

  sendOk(res, paged(items, total, page));
});

/** GET /api/subjects/:id — subject with its chapters and completion state */
subjectRouter.get('/:id', async (req: Request, res: Response) => {
  const id = reqId(req.params, 'id', 'Subject id');
  const subject = await SubjectModel.findOne({ _id: id, isPublished: true }).lean<ISubject>();
  if (!subject) throw notFound('Subject');

  const [chapters, done, quizCounts] = await Promise.all([
    ChapterModel.find({ subjectId: id, isPublished: true }).sort({ order: 1 }).limit(500).lean<IChapter[]>(),
    completedSet(currentUser(req).id),
    QuizModel.aggregate<{ _id: unknown; n: number }>([
      { $match: { subjectId: subject._id, isPublished: true, chapterId: { $ne: null } } },
      { $group: { _id: '$chapterId', n: { $sum: 1 } } },
    ]),
  ]);
  const quizzesByChapter = new Map(quizCounts.map((q) => [String(q._id), q.n]));

  const chapterItems = chapters.map((c) => ({
    id: String(c._id),
    title: c.title,
    description: c.description,
    order: c.order,
    videoCount: c.videos.length,
    durationSeconds: c.videos.reduce((n, v) => n + (v.durationSeconds ?? 0), 0),
    quizCount: quizzesByChapter.get(String(c._id)) ?? 0,
    completed: done.has(String(c._id)),
  }));
  const completed = chapterItems.filter((c) => c.completed).length;

  sendOk(res, {
    ...subjectDto(subject),
    chapters: chapterItems,
    completedChapters: completed,
    percent: chapterItems.length ? Math.round((completed / chapterItems.length) * 100) : 0,
  });
});

/**
 * GET /api/chapters/:id — notes, videos, quiz, assignment (approved content
 * only), in the order Subject → Chapter → Notes → Videos → Quiz → Assignment.
 */
chapterRouter.get('/:id', async (req: Request, res: Response) => {
  const id = reqId(req.params, 'id', 'Chapter id');
  const chapter = await ChapterModel.findOne({ _id: id, isPublished: true }).lean<IChapter>();
  if (!chapter) throw notFound('Chapter');

  const [subject, content, quizzes, siblings, done] = await Promise.all([
    SubjectModel.findById(chapter.subjectId).lean<ISubject>(),
    ContentModel.find({ chapterId: id, status: 'approved' })
      .sort({ createdAt: 1 })
      .limit(200)
      .select('title description type mimeType sizeBytes createdAt')
      .lean(),
    QuizModel.find({ chapterId: id, isPublished: true })
      .select('title description durationMinutes maxAttempts dueDate questions')
      .limit(20)
      .lean(),
    ChapterModel.find({ subjectId: chapter.subjectId, isPublished: true })
      .select('_id order title')
      .sort({ order: 1 })
      .lean<IChapter[]>(),
    completedSet(currentUser(req).id),
  ]);
  if (!subject || !subject.isPublished) throw notFound('Chapter');

  const index = siblings.findIndex((c) => String(c._id) === id);
  const neighbour = (c?: IChapter) => (c ? { id: String(c._id), order: c.order, title: c.title } : null);
  const contentDtos = content.map((c) => ({
    id: String(c._id),
    title: c.title,
    description: c.description,
    type: c.type,
    mimeType: c.mimeType,
    sizeBytes: c.sizeBytes,
    createdAt: c.createdAt,
  }));

  sendOk(res, {
    subject: subjectDto(subject),
    chapter: {
      id: String(chapter._id),
      title: chapter.title,
      description: chapter.description,
      order: chapter.order,
      completed: done.has(id),
    },
    notes: contentDtos.filter((c) => c.type === 'pdf-note' || c.type === 'image-note'),
    summaries: contentDtos.filter((c) => c.type === 'summary'),
    papers: contentDtos.filter((c) => c.type === 'past-paper' || c.type === 'guess-paper'),
    videos: chapter.videos.map((v) => ({
      id: String(v._id),
      title: v.title,
      youtubeId: v.youtubeId,
      durationSeconds: v.durationSeconds ?? null,
    })),
    quizzes: quizzes.map((q) => ({
      id: String(q._id),
      title: q.title,
      description: q.description,
      durationMinutes: q.durationMinutes,
      maxAttempts: q.maxAttempts,
      dueDate: q.dueDate ?? null,
      questionCount: q.questions.length,
    })),
    // Assignments are not modelled yet (SRS lists them after quizzes).
    assignments: [],
    previousChapter: neighbour(siblings[index - 1]),
    nextChapter: neighbour(siblings[index + 1]),
  });
});
