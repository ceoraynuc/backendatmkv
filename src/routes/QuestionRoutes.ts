import { Request, Response, Router } from 'express';
import { Types } from 'mongoose';

import { requireAuth, requireRole } from '@src/common/middleware/authMiddleware';
import { AuthUser, badRequest, currentUser, forbidden, getPage, notFound, paged, sendCreated, sendOk } from '@src/common/utils/http';
import { optId, optOneOf, reqId, reqStr } from '@src/common/utils/validate';
import ChapterModel from '@src/models/Chapter.model';
import QuestionModel, { IQuestion } from '@src/models/Question.model';
import UserModel from '@src/models/User.model';
import NotificationService from '@src/services/NotificationService';

/******************************************************************************
  /api/questions — student questions answered by volunteers.
  Students see their own questions; volunteers see questions from their
  assigned students plus unassigned ones; admins see everything.
******************************************************************************/

const router = Router();
router.use(requireAuth);

type Populated = { _id: Types.ObjectId; name?: string } | null;

function questionDto(q: IQuestion) {
  const student = q.studentId as unknown as Populated;
  const volunteer = q.volunteerId as unknown as Populated;
  const subject = q.subjectId as unknown as Populated;
  return {
    id: String(q._id),
    title: q.title,
    body: q.body,
    status: q.status,
    studentId: student?._id ? String(student._id) : String(q.studentId),
    studentName: student?.name ?? null,
    volunteerId: volunteer?._id ? String(volunteer._id) : null,
    volunteerName: volunteer?.name ?? null,
    subjectId: subject?._id ? String(subject._id) : null,
    subjectName: subject?.name ?? null,
    chapterId: q.chapterId ? String(q.chapterId) : null,
    replies: q.replies.map((r) => ({
      id: String(r._id),
      authorId: String(r.authorId),
      authorRole: r.authorRole,
      body: r.body,
      createdAt: r.createdAt,
    })),
    replyCount: q.replies.length,
    createdAt: q.createdAt,
    updatedAt: q.updatedAt,
  };
}

function visibilityFilter(user: AuthUser): Record<string, unknown> {
  if (user.role === 'admin') return {};
  if (user.role === 'volunteer') return { $or: [{ volunteerId: user.id }, { volunteerId: null }] };
  return { studentId: user.id };
}

async function loadVisible(user: AuthUser, id: string) {
  const q = await QuestionModel.findOne({ _id: id, ...visibilityFilter(user) });
  if (!q) throw notFound('Question');
  return q;
}

async function populated(id: unknown) {
  const q = await QuestionModel.findById(id)
    .populate('studentId', 'name')
    .populate('volunteerId', 'name')
    .populate('subjectId', 'name')
    .lean<IQuestion>();
  if (!q) throw notFound('Question');
  return questionDto(q);
}

/** POST /api/questions (student) { title, body, subjectId?, chapterId? } */
router.post('/', requireRole('student'), async (req: Request, res: Response) => {
  const user = currentUser(req);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const title = reqStr(body, 'title', { max: 200, label: 'Title' });
  const text = reqStr(body, 'body', { max: 5000, label: 'Question' });
  let subjectId = optId(body, 'subjectId', 'Subject id');
  const chapterId = optId(body, 'chapterId', 'Chapter id');
  if (chapterId) {
    const chapter = await ChapterModel.findById(chapterId).select('subjectId').lean();
    if (!chapter) throw badRequest('Chapter does not exist');
    subjectId = String(chapter.subjectId);
  }

  const me = await UserModel.findById(user.id).select('assignedVolunteer').lean();
  const doc = await QuestionModel.create({
    studentId: user.id,
    volunteerId: me?.assignedVolunteer ?? null,
    subjectId: subjectId ?? null,
    chapterId: chapterId ?? null,
    title,
    body: text,
  });

  if (me?.assignedVolunteer) {
    await NotificationService.notifyUsers([me.assignedVolunteer], {
      type: 'assignment',
      title: 'New question from a student',
      body: title,
      link: `/dashboard/volunteer/questions/${String(doc._id)}`,
    });
  }

  sendCreated(res, await populated(doc._id));
});

/** GET /api/questions?status=&page=&limit= */
router.get('/', async (req: Request, res: Response) => {
  const user = currentUser(req);
  const page = getPage(req);
  const status = optOneOf(req.query as Record<string, unknown>, 'status', ['open', 'answered', 'closed'] as const);
  const filter: Record<string, unknown> = { ...visibilityFilter(user) };
  if (status) filter.status = status;

  const [items, total] = await Promise.all([
    QuestionModel.find(filter)
      .sort({ status: 1, updatedAt: -1 })
      .skip(page.skip)
      .limit(page.limit)
      .populate('studentId', 'name')
      .populate('volunteerId', 'name')
      .populate('subjectId', 'name')
      .lean<IQuestion[]>(),
    QuestionModel.countDocuments(filter),
  ]);
  sendOk(res, paged(items.map(questionDto), total, page));
});

/** GET /api/questions/:id */
router.get('/:id', async (req: Request, res: Response) => {
  const q = await loadVisible(currentUser(req), reqId(req.params, 'id', 'Question id'));
  sendOk(res, await populated(q._id));
});

/** POST /api/questions/:id/answer (volunteer/admin) { body } */
router.post('/:id/answer', requireRole('volunteer', 'admin'), async (req: Request, res: Response) => {
  const user = currentUser(req);
  const q = await loadVisible(user, reqId(req.params, 'id', 'Question id'));
  if (q.status === 'closed') throw badRequest('This question is closed');
  const text = reqStr((req.body ?? {}) as Record<string, unknown>, 'body', { max: 5000, label: 'Answer' });

  q.replies.push({ authorId: user.id, authorRole: user.role, body: text, createdAt: new Date() } as never);
  q.status = 'answered';
  if (!q.volunteerId && user.role === 'volunteer') q.volunteerId = new Types.ObjectId(user.id);
  await q.save();

  await NotificationService.notifyUsers([q.studentId], {
    type: 'question-answered',
    title: 'Your question was answered',
    body: q.title,
    link: `/dashboard/student/questions/${String(q._id)}`,
  });

  sendOk(res, await populated(q._id));
});

/** POST /api/questions/:id/reply (student follow-up) { body } */
router.post('/:id/reply', requireRole('student'), async (req: Request, res: Response) => {
  const user = currentUser(req);
  const q = await loadVisible(user, reqId(req.params, 'id', 'Question id'));
  if (q.status === 'closed') throw badRequest('This question is closed');
  const text = reqStr((req.body ?? {}) as Record<string, unknown>, 'body', { max: 5000, label: 'Reply' });
  q.replies.push({ authorId: user.id, authorRole: 'student', body: text, createdAt: new Date() } as never);
  q.status = 'open';
  await q.save();
  if (q.volunteerId) {
    await NotificationService.notifyUsers([q.volunteerId], {
      type: 'assignment',
      title: 'A student replied to a question',
      body: q.title,
      link: `/dashboard/volunteer/questions/${String(q._id)}`,
    });
  }
  sendOk(res, await populated(q._id));
});

/** POST /api/questions/:id/close — the student who asked, or staff */
router.post('/:id/close', async (req: Request, res: Response) => {
  const user = currentUser(req);
  const q = await loadVisible(user, reqId(req.params, 'id', 'Question id'));
  if (user.role === 'student' && String(q.studentId) !== user.id) throw forbidden();
  q.status = 'closed';
  await q.save();
  sendOk(res, await populated(q._id));
});

export default router;
