import { Request, Response, Router } from 'express';
import { Types } from 'mongoose';

import { requireRole } from '@src/common/middleware/authMiddleware';
import { AuthUser, badRequest, currentUser, forbidden, getPage, notFound, paged, sendCreated, sendOk } from '@src/common/utils/http';
import { escapeRegex, optBool, optDate, optId, optNum, optStr, reqId, reqStr } from '@src/common/utils/validate';
import ChapterModel from '@src/models/Chapter.model';
import ContentModel from '@src/models/Content.model';
import ProgressModel from '@src/models/Progress.model';
import QuestionModel from '@src/models/Question.model';
import QuizModel, { IQuiz } from '@src/models/Quiz.model';
import ResponseModel from '@src/models/Response.model';
import SubjectModel from '@src/models/Subject.model';
import UserModel from '@src/models/User.model';
import { audit } from '@src/services/AuditService';
import NotificationService from '@src/services/NotificationService';
import ProgressService from '@src/services/ProgressService';
import QuizService from '@src/services/QuizService';
import { effectiveStreak } from '@src/services/lib/streak';
import { parseYouTubeId } from '@src/services/lib/youtube';

/******************************************************************************
  /api/volunteer — volunteer portal (admins may use it too).
  Volunteers only see their assigned students and edit their own quizzes and
  videos. They cannot reach /api/admin.
******************************************************************************/

const router = Router();
router.use(requireRole('volunteer', 'admin'));

function studentScope(user: AuthUser): Record<string, unknown> {
  return user.role === 'admin' ? { role: 'student' } : { role: 'student', assignedVolunteer: user.id };
}

/** GET /api/volunteer/dashboard */
router.get('/dashboard', async (req: Request, res: Response) => {
  const user = currentUser(req);
  const [pendingUploads, rejectedUploads, approvedUploads, unanswered, students, quizzes] = await Promise.all([
    ContentModel.countDocuments({ uploadedBy: user.id, status: 'pending' }),
    ContentModel.countDocuments({ uploadedBy: user.id, status: 'rejected' }),
    ContentModel.countDocuments({ uploadedBy: user.id, status: 'approved' }),
    QuestionModel.countDocuments({
      status: 'open',
      ...(user.role === 'admin' ? {} : { $or: [{ volunteerId: user.id }, { volunteerId: null }] }),
    }),
    UserModel.countDocuments(studentScope(user)),
    QuizModel.countDocuments(user.role === 'admin' ? {} : { createdBy: user.id }),
  ]);
  const recentQuestions = await QuestionModel.find({
    status: 'open',
    ...(user.role === 'admin' ? {} : { $or: [{ volunteerId: user.id }, { volunteerId: null }] }),
  })
    .sort({ updatedAt: -1 })
    .limit(5)
    .populate('studentId', 'name')
    .lean();

  sendOk(res, {
    uploads: { pending: pendingUploads, rejected: rejectedUploads, approved: approvedUploads },
    unansweredQuestions: unanswered,
    assignedStudents: students,
    quizzes,
    recentQuestions: recentQuestions.map((q) => ({
      id: String(q._id),
      title: q.title,
      studentName: (q.studentId as unknown as { name?: string } | null)?.name ?? null,
      updatedAt: q.updatedAt,
    })),
  });
});

/******************************************************************************
                        Assigned students' progress
******************************************************************************/

/** GET /api/volunteer/students?q=&page=&limit= */
router.get('/students', async (req: Request, res: Response) => {
  const user = currentUser(req);
  const page = getPage(req);
  const filter = studentScope(user);
  const q = optStr(req.query as Record<string, unknown>, 'q', { max: 100 });
  if (q) filter.name = { $regex: escapeRegex(q), $options: 'i' };

  const [students, total] = await Promise.all([
    UserModel.find(filter).select('name email grade streak lastActiveAt avatarUrl').sort({ name: 1 }).skip(page.skip).limit(page.limit).lean(),
    UserModel.countDocuments(filter),
  ]);
  const ids = students.map((s) => s._id);
  const [progress, scores] = await Promise.all([
    ProgressModel.find({ userId: { $in: ids } }).select('userId completedChapters totalSeconds lastActivityAt').lean(),
    ResponseModel.aggregate<{ _id: Types.ObjectId; avg: number; n: number }>([
      { $match: { userId: { $in: ids }, submittedAt: { $ne: null } } },
      { $group: { _id: '$userId', avg: { $avg: '$percent' }, n: { $sum: 1 } } },
    ]),
  ]);
  const progressBy = new Map(progress.map((p) => [String(p.userId), p]));
  const scoresBy = new Map(scores.map((s) => [String(s._id), s]));
  const now = new Date();

  sendOk(
    res,
    paged(
      students.map((s) => {
        const p = progressBy.get(String(s._id));
        const sc = scoresBy.get(String(s._id));
        return {
          id: String(s._id),
          name: s.name,
          email: s.email,
          grade: s.grade ?? null,
          streak: effectiveStreak(s.streak, now),
          chaptersCompleted: p?.completedChapters.length ?? 0,
          totalSeconds: p?.totalSeconds ?? 0,
          quizzesTaken: sc?.n ?? 0,
          averageScore: sc ? Math.round(sc.avg) : null,
          lastActiveAt: p?.lastActivityAt ?? s.lastActiveAt ?? null,
        };
      }),
      total,
      page,
    ),
  );
});

/** GET /api/volunteer/students/:id/progress — only an assigned student */
router.get('/students/:id/progress', async (req: Request, res: Response) => {
  const user = currentUser(req);
  const id = reqId(req.params, 'id', 'Student id');
  const student = await UserModel.findOne({ _id: id, ...studentScope(user) }).select('name email grade').lean();
  if (!student) throw notFound('Student');
  sendOk(res, {
    student: { id: String(student._id), name: student.name, email: student.email, grade: student.grade ?? null },
    progress: await ProgressService.getProgress(id),
  });
});

/******************************************************************************
                            Embed videos (T11.3)
******************************************************************************/

/** POST /api/volunteer/chapters/:id/videos { url, title, durationSeconds? } */
router.post('/chapters/:id/videos', async (req: Request, res: Response) => {
  const user = currentUser(req);
  const chapterId = reqId(req.params, 'id', 'Chapter id');
  const body = (req.body ?? {}) as Record<string, unknown>;
  const url = reqStr(body, 'url', { max: 500, label: 'YouTube URL' });
  const title = reqStr(body, 'title', { max: 200, label: 'Title' });
  const durationSeconds = optNum(body, 'durationSeconds', { min: 0, max: 24 * 3600, integer: true });
  const youtubeId = parseYouTubeId(url);
  if (!youtubeId) throw badRequest('That is not a valid YouTube link');

  const chapter = await ChapterModel.findById(chapterId);
  if (!chapter) throw notFound('Chapter');
  if (chapter.videos.some((v) => v.youtubeId === youtubeId)) throw badRequest('This video is already in the chapter');

  chapter.videos.push({ title, youtubeId, durationSeconds, addedBy: new Types.ObjectId(user.id), addedAt: new Date() } as never);
  await chapter.save();
  const video = chapter.videos[chapter.videos.length - 1];

  await audit(req, 'video.add', { type: 'chapter', id: chapterId }, { youtubeId, title });
  if (chapter.isPublished) {
    await NotificationService.notifySubjectStudents(chapter.subjectId, {
      type: 'new-lecture',
      title: `New lecture: ${title}`,
      body: chapter.title,
      link: `/dashboard/student/subjects/${String(chapter.subjectId)}/${chapter.order}`,
    });
  }

  sendCreated(res, { id: String(video._id), title, youtubeId, durationSeconds: durationSeconds ?? null });
});

/** DELETE /api/volunteer/chapters/:id/videos/:videoId — own videos (admin: any) */
router.delete('/chapters/:id/videos/:videoId', async (req: Request, res: Response) => {
  const user = currentUser(req);
  const chapterId = reqId(req.params, 'id', 'Chapter id');
  const videoId = reqId(req.params, 'videoId', 'Video id');
  const chapter = await ChapterModel.findById(chapterId);
  if (!chapter) throw notFound('Chapter');
  const video = chapter.videos.find((v) => String(v._id) === videoId);
  if (!video) throw notFound('Video');
  if (user.role !== 'admin' && String(video.addedBy) !== user.id) {
    throw forbidden('You can only remove videos you added');
  }
  chapter.videos = chapter.videos.filter((v) => String(v._id) !== videoId) as never;
  await chapter.save();
  await audit(req, 'video.remove', { type: 'chapter', id: chapterId }, { videoId });
  sendOk(res, { id: videoId });
});

/******************************************************************************
                             Quiz builder (T11.4)
******************************************************************************/

async function readQuizInput(body: Record<string, unknown>, partial: boolean) {
  const out: Record<string, unknown> = {};
  const title = partial ? optStr(body, 'title', { min: 1, max: 200, label: 'Title' }) : reqStr(body, 'title', { max: 200, label: 'Title' });
  if (title !== undefined) out.title = title;
  const description = optStr(body, 'description', { max: 2000 });
  if (description !== undefined) out.description = description;

  const subjectId = partial ? optId(body, 'subjectId', 'Subject id') : reqId(body, 'subjectId', 'Subject id');
  if (subjectId) {
    if (!(await SubjectModel.exists({ _id: subjectId }))) throw badRequest('Subject does not exist');
    out.subjectId = subjectId;
  }
  if (body.chapterId === null) out.chapterId = null;
  const chapterId = optId(body, 'chapterId', 'Chapter id');
  if (chapterId) {
    const chapter = await ChapterModel.findById(chapterId).select('subjectId').lean();
    if (!chapter) throw badRequest('Chapter does not exist');
    if (subjectId && String(chapter.subjectId) !== subjectId) throw badRequest('Chapter is not in this subject');
    out.chapterId = chapterId;
    out.subjectId = String(chapter.subjectId);
  }

  const durationMinutes = optNum(body, 'durationMinutes', { min: 0, max: 600, integer: true });
  if (durationMinutes !== undefined) out.durationMinutes = durationMinutes;
  const maxAttempts = optNum(body, 'maxAttempts', { min: 0, max: 100, integer: true });
  if (maxAttempts !== undefined) out.maxAttempts = maxAttempts;
  const show = optBool(body, 'showAnswersAfterSubmit');
  if (show !== undefined) out.showAnswersAfterSubmit = show;
  const published = optBool(body, 'isPublished');
  if (published !== undefined) out.isPublished = published;
  if (body.availableFrom === null) out.availableFrom = null;
  const availableFrom = optDate(body, 'availableFrom');
  if (availableFrom) out.availableFrom = availableFrom;
  if (body.dueDate === null) out.dueDate = null;
  const dueDate = optDate(body, 'dueDate');
  if (dueDate) out.dueDate = dueDate;

  if (!partial || body.questions !== undefined) out.questions = QuizService.parseQuestions(body.questions);
  return out;
}

/** GET /api/volunteer/quizzes — own quizzes (admins: all) */
router.get('/quizzes', async (req: Request, res: Response) => {
  const user = currentUser(req);
  const page = getPage(req);
  const filter: Record<string, unknown> = user.role === 'admin' ? {} : { createdBy: user.id };
  const subjectId = optId(req.query as Record<string, unknown>, 'subjectId', 'Subject id');
  if (subjectId) filter.subjectId = subjectId;
  const [items, total] = await Promise.all([
    QuizModel.find(filter).sort({ updatedAt: -1 }).skip(page.skip).limit(page.limit).populate('subjectId', 'name').lean<IQuiz[]>(),
    QuizModel.countDocuments(filter),
  ]);
  const ids = items.map((q) => q._id);
  const attempts = await ResponseModel.aggregate<{ _id: Types.ObjectId; n: number; avg: number }>([
    { $match: { quizId: { $in: ids }, submittedAt: { $ne: null } } },
    { $group: { _id: '$quizId', n: { $sum: 1 }, avg: { $avg: '$percent' } } },
  ]);
  const stats = new Map(attempts.map((a) => [String(a._id), a]));
  sendOk(
    res,
    paged(
      items.map((q) => {
        const subject = q.subjectId as unknown as { _id: Types.ObjectId; name?: string } | null;
        const s = stats.get(String(q._id));
        return {
          id: String(q._id),
          title: q.title,
          subjectId: subject?._id ? String(subject._id) : null,
          subjectName: subject?.name ?? null,
          chapterId: q.chapterId ? String(q.chapterId) : null,
          questionCount: q.questions.length,
          durationMinutes: q.durationMinutes,
          maxAttempts: q.maxAttempts,
          isPublished: q.isPublished,
          dueDate: q.dueDate ?? null,
          attempts: s?.n ?? 0,
          averageScore: s ? Math.round(s.avg) : null,
          updatedAt: q.updatedAt,
        };
      }),
      total,
      page,
    ),
  );
});

/** GET /api/volunteer/quizzes/:id — full quiz with answers (author/admin) */
router.get('/quizzes/:id', async (req: Request, res: Response) => {
  const quiz = await QuizService.getForEditor(reqId(req.params, 'id', 'Quiz id'), currentUser(req));
  sendOk(res, { ...quiz, id: String(quiz._id) });
});

/** POST /api/volunteer/quizzes */
router.post('/quizzes', async (req: Request, res: Response) => {
  const user = currentUser(req);
  const input = await readQuizInput((req.body ?? {}) as Record<string, unknown>, false);
  const quiz = await QuizModel.create({ ...input, createdBy: user.id });
  await audit(req, 'quiz.create', { type: 'quiz', id: String(quiz._id) }, { title: quiz.title });
  if (quiz.isPublished) {
    await NotificationService.notifySubjectStudents(quiz.subjectId, {
      type: 'new-quiz',
      title: `New quiz: ${quiz.title}`,
      body: quiz.description || 'A new quiz is available.',
      link: `/dashboard/student/quizzes/${String(quiz._id)}`,
    });
  }
  sendCreated(res, { id: String(quiz._id) });
});

/** PUT /api/volunteer/quizzes/:id — author or admin only */
router.put('/quizzes/:id', async (req: Request, res: Response) => {
  const user = currentUser(req);
  const id = reqId(req.params, 'id', 'Quiz id');
  await QuizService.getForEditor(id, user);
  const input = await readQuizInput((req.body ?? {}) as Record<string, unknown>, true);
  await QuizModel.updateOne({ _id: id }, { $set: input }, { runValidators: true });
  await audit(req, 'quiz.update', { type: 'quiz', id });
  sendOk(res, { id });
});

/** DELETE /api/volunteer/quizzes/:id — author or admin only */
router.delete('/quizzes/:id', async (req: Request, res: Response) => {
  const user = currentUser(req);
  const id = reqId(req.params, 'id', 'Quiz id');
  const quiz = await QuizService.getForEditor(id, user);
  await QuizModel.deleteOne({ _id: id });
  await audit(req, 'quiz.delete', { type: 'quiz', id }, { title: quiz.title });
  sendOk(res, { id });
});

export default router;
