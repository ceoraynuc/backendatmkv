import bcrypt from 'bcryptjs';
import { Request, Response, Router } from 'express';
import { Types } from 'mongoose';

import { requireRole } from '@src/common/middleware/authMiddleware';
import { badRequest, currentUser, forbidden, getPage, notFound, paged, sendCreated, sendOk } from '@src/common/utils/http';
import {
  escapeRegex,
  optBool,
  optDate,
  optId,
  optNum,
  optOneOf,
  optStr,
  reqEmail,
  reqId,
  reqOneOf,
  reqStr,
} from '@src/common/utils/validate';
import AnnouncementModel, { AUDIENCES } from '@src/models/Announcement.model';
import AuditLogModel from '@src/models/AuditLog.model';
import ChapterModel from '@src/models/Chapter.model';
import ContentModel, { CONTENT_STATUSES, CONTENT_TYPES, IContent } from '@src/models/Content.model';
import ProgressModel from '@src/models/Progress.model';
import QuizModel from '@src/models/Quiz.model';
import ResponseModel from '@src/models/Response.model';
import SettingModel from '@src/models/Setting.model';
import SubjectModel from '@src/models/Subject.model';
import UserModel, { PRIVATE_USER_FIELDS, USER_ROLES } from '@src/models/User.model';
import { audit } from '@src/services/AuditService';
import AuthService, { BCRYPT_ROUNDS, validatePasswordStrength } from '@src/services/AuthService';
import NotificationService from '@src/services/NotificationService';
import { clearSettingsCache } from '@src/services/SettingsService';
import UserService from '@src/services/UserService';

/******************************************************************************
  /api/admin — admin only. Every write is recorded in the audit log.
******************************************************************************/

const router = Router();
router.use(requireRole('admin'));

/******************************************************************************
                         Users and roles (T12.1)
******************************************************************************/

/** GET /api/admin/users?q=&role=&status=&page=&limit= */
router.get('/users', async (req: Request, res: Response) => {
  const query = req.query as Record<string, unknown>;
  const page = getPage(req);
  const filter: Record<string, unknown> = {};
  const q = optStr(query, 'q', { max: 100 });
  const role = optOneOf(query, 'role', USER_ROLES);
  const status = optOneOf(query, 'status', ['active', 'blocked'] as const);
  const volunteerId = optId(query, 'volunteerId');
  if (q) {
    const re = { $regex: escapeRegex(q), $options: 'i' };
    filter.$or = [{ name: re }, { email: re }];
  }
  if (role) filter.role = role;
  if (status) filter.status = status;
  if (volunteerId) filter.assignedVolunteer = volunteerId;

  const [users, total] = await Promise.all([
    UserModel.find(filter).select(PRIVATE_USER_FIELDS).sort({ created: -1 }).skip(page.skip).limit(page.limit)
      .populate('assignedVolunteer', 'name').lean(),
    UserModel.countDocuments(filter),
  ]);
  sendOk(
    res,
    paged(
      users.map((u) => {
        const vol = u.assignedVolunteer as unknown as { _id: Types.ObjectId; name?: string } | null;
        return {
          ...UserService.toProfile({ ...u, assignedVolunteer: vol?._id ?? null }),
          assignedVolunteerName: vol?.name ?? null,
        };
      }),
      total,
      page,
    ),
  );
});

/** POST /api/admin/users { name, email, password, role, grade? } — create volunteers/admins */
router.post('/users', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const name = reqStr(body, 'name', { max: 100, label: 'Name' });
  const email = reqEmail(body);
  const password = reqStr(body, 'password', { max: 200, label: 'Password' });
  const role = reqOneOf(body, 'role', USER_ROLES);
  const grade = optStr(body, 'grade', { max: 20 });
  const problem = validatePasswordStrength(password);
  if (problem) throw badRequest(problem);
  if (await UserModel.exists({ email })) throw badRequest('Email already registered');

  const user = await UserModel.create({
    name,
    email,
    role,
    grade,
    passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS),
  });
  await audit(req, 'user.create', { type: 'user', id: String(user._id) }, { email, role });
  sendCreated(res, UserService.toProfile(user.toObject()));
});

/** PATCH /api/admin/users/:id { role?, status?, name?, grade? } */
router.patch('/users/:id', async (req: Request, res: Response) => {
  const me = currentUser(req);
  const id = reqId(req.params, 'id', 'User id');
  const body = (req.body ?? {}) as Record<string, unknown>;
  const set: Record<string, unknown> = {};
  const role = optOneOf(body, 'role', USER_ROLES);
  const status = optOneOf(body, 'status', ['active', 'blocked'] as const);
  const name = optStr(body, 'name', { min: 1, max: 100 });
  const grade = optStr(body, 'grade', { max: 20 });
  if (id === me.id && ((role && role !== 'admin') || status === 'blocked')) {
    throw forbidden('You cannot remove your own admin access');
  }
  if (role) set.role = role;
  if (status) set.status = status;
  if (name) set.name = name;
  if (grade !== undefined) set.grade = grade;
  if (Object.keys(set).length === 0) throw badRequest('Nothing to update');

  const before = await UserModel.findById(id).select('role status').lean();
  if (!before) throw notFound('User');
  if (role && role !== 'student') set.assignedVolunteer = null;
  if (before.role === 'volunteer' && role && role !== 'volunteer') {
    await UserModel.updateMany({ assignedVolunteer: id }, { $set: { assignedVolunteer: null } });
  }

  const user = await UserModel.findByIdAndUpdate(id, { $set: set }, { new: true, runValidators: true })
    .select(PRIVATE_USER_FIELDS).lean();
  // A role change or block must end existing sessions.
  if ((role && role !== before.role) || status === 'blocked') await AuthService.revokeTokens(id);
  await audit(req, 'user.update', { type: 'user', id }, { from: { role: before.role, status: before.status }, to: set });
  sendOk(res, UserService.toProfile(user ?? {}));
});

/** POST /api/admin/volunteers/:id/students { studentIds: [] } — assign students */
router.post('/volunteers/:id/students', async (req: Request, res: Response) => {
  const volunteerId = reqId(req.params, 'id', 'Volunteer id');
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (!Array.isArray(body.studentIds) || body.studentIds.length === 0 || body.studentIds.length > 500) {
    throw badRequest('studentIds must be a list of 1 to 500 ids');
  }
  const studentIds = body.studentIds.map((_, i) => reqId(body.studentIds as unknown as Record<string, unknown>, String(i), 'Student id'));
  const volunteer = await UserModel.findOne({ _id: volunteerId, role: 'volunteer' }).select('_id').lean();
  if (!volunteer) throw notFound('Volunteer');
  const result = await UserModel.updateMany(
    { _id: { $in: studentIds }, role: 'student' },
    { $set: { assignedVolunteer: volunteerId } },
  );
  await audit(req, 'students.assign', { type: 'user', id: volunteerId }, { studentIds });
  sendOk(res, { assigned: result.modifiedCount });
});

/** DELETE /api/admin/students/:id/volunteer — unassign */
router.delete('/students/:id/volunteer', async (req: Request, res: Response) => {
  const id = reqId(req.params, 'id', 'Student id');
  await UserModel.updateOne({ _id: id, role: 'student' }, { $set: { assignedVolunteer: null } });
  await audit(req, 'students.unassign', { type: 'user', id });
  sendOk(res, { id });
});

/******************************************************************************
                    Subjects and chapters (T12.2)
******************************************************************************/

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'subject';
}

/** GET /api/admin/subjects — includes unpublished */
router.get('/subjects', async (_req: Request, res: Response) => {
  const subjects = await SubjectModel.find().sort({ grade: 1, order: 1, name: 1 }).limit(500).lean();
  const counts = await ChapterModel.aggregate<{ _id: Types.ObjectId; n: number }>([
    { $group: { _id: '$subjectId', n: { $sum: 1 } } },
  ]);
  const by = new Map(counts.map((c) => [String(c._id), c.n]));
  sendOk(res, subjects.map((s) => ({ ...s, id: String(s._id), chapterCount: by.get(String(s._id)) ?? 0 })));
});

/** POST /api/admin/subjects { name, grade, description?, order?, isPublished? } */
router.post('/subjects', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const name = reqStr(body, 'name', { max: 120, label: 'Name' });
  const grade = reqStr(body, 'grade', { max: 20, label: 'Grade' });
  const subject = await SubjectModel.create({
    name,
    grade,
    slug: `${slugify(name)}-${slugify(grade)}`,
    description: optStr(body, 'description', { max: 2000 }) ?? '',
    order: optNum(body, 'order', { integer: true, min: 0, max: 10000 }) ?? 0,
    isPublished: optBool(body, 'isPublished') ?? true,
    thumbnailUrl: optStr(body, 'thumbnailUrl', { max: 1000, pattern: /^https:\/\// }),
    createdBy: currentUser(req).id,
  });
  await audit(req, 'subject.create', { type: 'subject', id: String(subject._id) }, { name, grade });
  sendCreated(res, { ...subject.toObject(), id: String(subject._id) });
});

/** PUT /api/admin/subjects/:id */
router.put('/subjects/:id', async (req: Request, res: Response) => {
  const id = reqId(req.params, 'id', 'Subject id');
  const body = (req.body ?? {}) as Record<string, unknown>;
  const set: Record<string, unknown> = {};
  const name = optStr(body, 'name', { min: 1, max: 120 });
  const grade = optStr(body, 'grade', { min: 1, max: 20 });
  const description = optStr(body, 'description', { max: 2000 });
  const order = optNum(body, 'order', { integer: true, min: 0, max: 10000 });
  const isPublished = optBool(body, 'isPublished');
  const thumbnailUrl = optStr(body, 'thumbnailUrl', { max: 1000, pattern: /^https:\/\// });
  if (name) set.name = name;
  if (grade) set.grade = grade;
  if (description !== undefined) set.description = description;
  if (order !== undefined) set.order = order;
  if (isPublished !== undefined) set.isPublished = isPublished;
  if (thumbnailUrl !== undefined) set.thumbnailUrl = thumbnailUrl;
  const subject = await SubjectModel.findByIdAndUpdate(id, { $set: set }, { new: true, runValidators: true }).lean();
  if (!subject) throw notFound('Subject');
  await audit(req, 'subject.update', { type: 'subject', id }, set);
  sendOk(res, { ...subject, id });
});

/** DELETE /api/admin/subjects/:id — only when it has no chapters */
router.delete('/subjects/:id', async (req: Request, res: Response) => {
  const id = reqId(req.params, 'id', 'Subject id');
  if (await ChapterModel.exists({ subjectId: id })) {
    throw badRequest('Delete or move the chapters of this subject first');
  }
  const deleted = await SubjectModel.findByIdAndDelete(id).lean();
  if (!deleted) throw notFound('Subject');
  await audit(req, 'subject.delete', { type: 'subject', id }, { name: deleted.name });
  sendOk(res, { id });
});

/** GET /api/admin/subjects/:id/chapters */
router.get('/subjects/:id/chapters', async (req: Request, res: Response) => {
  const id = reqId(req.params, 'id', 'Subject id');
  const chapters = await ChapterModel.find({ subjectId: id }).sort({ order: 1 }).lean();
  sendOk(res, chapters.map((c) => ({ ...c, id: String(c._id) })));
});

/** POST /api/admin/subjects/:id/chapters { title, order?, description?, isPublished? } */
router.post('/subjects/:id/chapters', async (req: Request, res: Response) => {
  const subjectId = reqId(req.params, 'id', 'Subject id');
  if (!(await SubjectModel.exists({ _id: subjectId }))) throw notFound('Subject');
  const body = (req.body ?? {}) as Record<string, unknown>;
  let order = optNum(body, 'order', { integer: true, min: 1, max: 10000 });
  if (order === undefined) {
    const last = await ChapterModel.findOne({ subjectId }).sort({ order: -1 }).select('order').lean();
    order = (last?.order ?? 0) + 1;
  }
  if (await ChapterModel.exists({ subjectId, order })) throw badRequest(`Chapter ${order} already exists`);
  const chapter = await ChapterModel.create({
    subjectId,
    order,
    title: reqStr(body, 'title', { max: 200, label: 'Title' }),
    description: optStr(body, 'description', { max: 2000 }) ?? '',
    isPublished: optBool(body, 'isPublished') ?? true,
  });
  await audit(req, 'chapter.create', { type: 'chapter', id: String(chapter._id) }, { subjectId, order });
  sendCreated(res, { ...chapter.toObject(), id: String(chapter._id) });
});

/** PUT /api/admin/chapters/:id */
router.put('/chapters/:id', async (req: Request, res: Response) => {
  const id = reqId(req.params, 'id', 'Chapter id');
  const body = (req.body ?? {}) as Record<string, unknown>;
  const set: Record<string, unknown> = {};
  const title = optStr(body, 'title', { min: 1, max: 200 });
  const description = optStr(body, 'description', { max: 2000 });
  const order = optNum(body, 'order', { integer: true, min: 1, max: 10000 });
  const isPublished = optBool(body, 'isPublished');
  if (title) set.title = title;
  if (description !== undefined) set.description = description;
  if (order !== undefined) set.order = order;
  if (isPublished !== undefined) set.isPublished = isPublished;
  const chapter = await ChapterModel.findByIdAndUpdate(id, { $set: set }, { new: true, runValidators: true }).lean();
  if (!chapter) throw notFound('Chapter');
  await audit(req, 'chapter.update', { type: 'chapter', id }, set);
  sendOk(res, { ...chapter, id });
});

/** DELETE /api/admin/chapters/:id */
router.delete('/chapters/:id', async (req: Request, res: Response) => {
  const id = reqId(req.params, 'id', 'Chapter id');
  const deleted = await ChapterModel.findByIdAndDelete(id).lean();
  if (!deleted) throw notFound('Chapter');
  await Promise.all([
    ContentModel.updateMany({ chapterId: id }, { $set: { chapterId: null } }),
    QuizModel.updateMany({ chapterId: id }, { $set: { chapterId: null } }),
  ]);
  await audit(req, 'chapter.delete', { type: 'chapter', id }, { title: deleted.title });
  sendOk(res, { id });
});

/******************************************************************************
                       Content approval queue (T12.3)
******************************************************************************/

/** GET /api/admin/content?status=pending&type=&page=&limit= */
router.get('/content', async (req: Request, res: Response) => {
  const query = req.query as Record<string, unknown>;
  const page = getPage(req);
  const filter: Record<string, unknown> = { status: optOneOf(query, 'status', CONTENT_STATUSES) ?? 'pending' };
  const type = optOneOf(query, 'type', CONTENT_TYPES);
  if (type) filter.type = type;
  const [items, total] = await Promise.all([
    ContentModel.find(filter).sort({ createdAt: 1 }).skip(page.skip).limit(page.limit)
      .populate('uploadedBy', 'name email').populate('subjectId', 'name').populate('chapterId', 'title order').lean<IContent[]>(),
    ContentModel.countDocuments(filter),
  ]);
  sendOk(
    res,
    paged(
      items.map((c) => {
        const u = c.uploadedBy as unknown as { _id: Types.ObjectId; name?: string; email?: string } | null;
        const s = c.subjectId as unknown as { _id: Types.ObjectId; name?: string } | null;
        const ch = c.chapterId as unknown as { _id: Types.ObjectId; title?: string; order?: number } | null;
        return {
          id: String(c._id),
          title: c.title,
          description: c.description,
          type: c.type,
          mimeType: c.mimeType,
          sizeBytes: c.sizeBytes,
          originalName: c.originalName,
          status: c.status,
          rejectionReason: c.rejectionReason ?? null,
          uploader: u ? { id: String(u._id), name: u.name, email: u.email } : null,
          subject: s ? { id: String(s._id), name: s.name } : null,
          chapter: ch ? { id: String(ch._id), title: ch.title, order: ch.order } : null,
          createdAt: c.createdAt,
        };
      }),
      total,
      page,
    ),
  );
});

async function review(req: Request, approve: boolean) {
  const id = reqId(req.params, 'id', 'Content id');
  const reason = approve ? undefined : reqStr((req.body ?? {}) as Record<string, unknown>, 'reason', { max: 1000, label: 'Reason' });
  const doc = await ContentModel.findByIdAndUpdate(
    id,
    {
      $set: {
        status: approve ? 'approved' : 'rejected',
        rejectionReason: reason,
        reviewedBy: currentUser(req).id,
        reviewedAt: new Date(),
      },
    },
    { new: true },
  ).lean<IContent>();
  if (!doc) throw notFound('Content');

  await audit(req, approve ? 'content.approve' : 'content.reject', { type: 'content', id }, { title: doc.title, reason });
  await NotificationService.notifyUsers([doc.uploadedBy], {
    type: 'content-reviewed',
    title: approve ? 'Your upload was approved' : 'Your upload was rejected',
    body: approve ? doc.title : `${doc.title}: ${reason ?? ''}`,
    link: '/dashboard/volunteer/uploads',
  });
  if (approve && doc.subjectId) {
    await NotificationService.notifySubjectStudents(doc.subjectId, {
      type: 'new-content',
      title: `New resource: ${doc.title}`,
      body: doc.description,
      link: '/dashboard/student/downloads',
    });
  }
  return { id, status: doc.status };
}

/** POST /api/admin/content/:id/approve */
router.post('/content/:id/approve', async (req: Request, res: Response) => {
  sendOk(res, await review(req, true));
});

/** POST /api/admin/content/:id/reject { reason } */
router.post('/content/:id/reject', async (req: Request, res: Response) => {
  sendOk(res, await review(req, false));
});

/******************************************************************************
                             Analytics (T12.4)
******************************************************************************/

/** GET /api/admin/analytics */
router.get('/analytics', async (_req: Request, res: Response) => {
  const since7 = new Date(Date.now() - 7 * 86_400_000);
  const since30 = new Date(Date.now() - 30 * 86_400_000);

  const [roleCounts, active7, active30, pendingContent, quizStats, popularSubjects, signups, scoreBySubject] = await Promise.all([
    UserModel.aggregate<{ _id: string; n: number }>([{ $group: { _id: '$role', n: { $sum: 1 } } }]),
    UserModel.countDocuments({ lastActiveAt: { $gte: since7 } }),
    UserModel.countDocuments({ lastActiveAt: { $gte: since30 } }),
    ContentModel.countDocuments({ status: 'pending' }),
    ResponseModel.aggregate<{ _id: null; started: number; submitted: number; avg: number | null }>([
      {
        $group: {
          _id: null,
          started: { $sum: 1 },
          submitted: { $sum: { $cond: [{ $ne: ['$submittedAt', null] }, 1, 0] } },
          avg: { $avg: { $cond: [{ $ne: ['$submittedAt', null] }, '$percent', null] } },
        },
      },
    ]),
    ProgressModel.aggregate<{ _id: Types.ObjectId; completions: number; name: string }>([
      { $unwind: '$completedChapters' },
      { $group: { _id: '$completedChapters.subjectId', completions: { $sum: 1 } } },
      { $sort: { completions: -1 } },
      { $limit: 5 },
      { $lookup: { from: 'subjects', localField: '_id', foreignField: '_id', as: 'subject' } },
      { $project: { completions: 1, name: { $ifNull: [{ $arrayElemAt: ['$subject.name', 0] }, 'Deleted subject'] } } },
    ]),
    UserModel.aggregate<{ _id: string; n: number }>([
      { $match: { created: { $gte: since30 } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$created' } }, n: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    ResponseModel.aggregate<{ _id: Types.ObjectId; avg: number; n: number; name: string }>([
      { $match: { submittedAt: { $ne: null } } },
      { $group: { _id: '$subjectId', avg: { $avg: '$percent' }, n: { $sum: 1 } } },
      { $sort: { n: -1 } },
      { $limit: 8 },
      { $lookup: { from: 'subjects', localField: '_id', foreignField: '_id', as: 'subject' } },
      { $project: { avg: 1, n: 1, name: { $ifNull: [{ $arrayElemAt: ['$subject.name', 0] }, 'Deleted subject'] } } },
    ]),
  ]);

  const roles = Object.fromEntries(roleCounts.map((r) => [r._id, r.n])) as Record<string, number>;
  const q = quizStats[0];
  sendOk(res, {
    totals: {
      students: roles.student ?? 0,
      volunteers: roles.volunteer ?? 0,
      admins: roles.admin ?? 0,
      subjects: await SubjectModel.countDocuments(),
      quizzes: await QuizModel.countDocuments(),
      pendingContent,
    },
    activeUsers: { last7Days: active7, last30Days: active30 },
    quizzes: {
      attemptsStarted: q?.started ?? 0,
      attemptsSubmitted: q?.submitted ?? 0,
      completionRate: q?.started ? Math.round((q.submitted / q.started) * 100) : 0,
      averageScore: q?.avg != null ? Math.round(q.avg) : null,
    },
    popularSubjects: popularSubjects.map((s) => ({ subjectId: String(s._id), name: s.name, completions: s.completions })),
    averageScoreBySubject: scoreBySubject.map((s) => ({ subjectId: String(s._id), name: s.name, averageScore: Math.round(s.avg), attempts: s.n })),
    signupsLast30Days: signups.map((s) => ({ day: s._id, count: s.n })),
  });
});

/******************************************************************************
                       Announcements management (T9.1)
******************************************************************************/

function readAnnouncement(body: Record<string, unknown>, partial: boolean) {
  const out: Record<string, unknown> = {};
  const title = partial ? optStr(body, 'title', { min: 1, max: 200 }) : reqStr(body, 'title', { max: 200, label: 'Title' });
  const text = partial ? optStr(body, 'body', { min: 1, max: 5000 }) : reqStr(body, 'body', { max: 5000, label: 'Message' });
  const audience = optOneOf(body, 'audience', AUDIENCES);
  const subjectId = optId(body, 'subjectId', 'Subject id');
  const publishAt = optDate(body, 'publishAt');
  const expiresAt = optDate(body, 'expiresAt');
  if (title) out.title = title;
  if (text) out.body = text;
  if (audience) out.audience = audience;
  if (subjectId) out.subjectId = subjectId;
  if (body.subjectId === null) out.subjectId = null;
  if (publishAt) out.publishAt = publishAt;
  if (expiresAt) out.expiresAt = expiresAt;
  if (body.expiresAt === null) out.expiresAt = null;
  return out;
}

/** GET /api/admin/announcements — all, including scheduled and expired */
router.get('/announcements', async (req: Request, res: Response) => {
  const page = getPage(req);
  const [items, total] = await Promise.all([
    AnnouncementModel.find().sort({ publishAt: -1 }).skip(page.skip).limit(page.limit).populate('subjectId', 'name').lean(),
    AnnouncementModel.countDocuments(),
  ]);
  sendOk(res, paged(items.map((a) => ({ ...a, id: String(a._id) })), total, page));
});

/** POST /api/admin/announcements { title, body, audience?, subjectId?, publishAt?, expiresAt? } */
router.post('/announcements', async (req: Request, res: Response) => {
  const input = readAnnouncement((req.body ?? {}) as Record<string, unknown>, false);
  const doc = await AnnouncementModel.create({ ...input, createdBy: currentUser(req).id });
  await audit(req, 'announcement.create', { type: 'announcement', id: String(doc._id) }, { title: doc.title });

  if (doc.publishAt <= new Date()) {
    const filter: Record<string, unknown> = { status: 'active' };
    if (doc.audience !== 'all') filter.role = doc.audience;
    if (doc.subjectId) filter.$or = [{ role: { $ne: 'student' } }, { enrolledSubjects: doc.subjectId }];
    const users = await UserModel.find(filter).select('_id').limit(10000).lean();
    await NotificationService.notifyUsers(users.map((u) => u._id), {
      type: 'announcement',
      title: doc.title,
      body: doc.body.slice(0, 300),
    });
  }
  sendCreated(res, { ...doc.toObject(), id: String(doc._id) });
});

/** PUT /api/admin/announcements/:id */
router.put('/announcements/:id', async (req: Request, res: Response) => {
  const id = reqId(req.params, 'id', 'Announcement id');
  const input = readAnnouncement((req.body ?? {}) as Record<string, unknown>, true);
  const doc = await AnnouncementModel.findByIdAndUpdate(id, { $set: input }, { new: true, runValidators: true }).lean();
  if (!doc) throw notFound('Announcement');
  await audit(req, 'announcement.update', { type: 'announcement', id });
  sendOk(res, { ...doc, id });
});

/** DELETE /api/admin/announcements/:id */
router.delete('/announcements/:id', async (req: Request, res: Response) => {
  const id = reqId(req.params, 'id', 'Announcement id');
  const doc = await AnnouncementModel.findByIdAndDelete(id).lean();
  if (!doc) throw notFound('Announcement');
  await audit(req, 'announcement.delete', { type: 'announcement', id }, { title: doc.title });
  sendOk(res, { id });
});

/******************************************************************************
                       Platform settings (T12.7)
******************************************************************************/

/** Allowed settings and their defaults. Unknown keys are rejected. */
export const SETTING_DEFAULTS: Record<string, string | number | boolean> = {
  siteName: 'MK Volunteers',
  registrationOpen: true,
  maintenanceMode: false,
  defaultQuizAttempts: 1,
  maxUploadMb: 20,
  supportEmail: '',
};

/** GET /api/admin/settings */
router.get('/settings', async (_req: Request, res: Response) => {
  const rows = await SettingModel.find({ key: { $in: Object.keys(SETTING_DEFAULTS) } }).lean();
  const values: Record<string, unknown> = { ...SETTING_DEFAULTS };
  for (const row of rows) values[row.key] = row.value;
  sendOk(res, values);
});

/** PUT /api/admin/settings { key: value, ... } */
router.put('/settings', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const changes: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (!(key in SETTING_DEFAULTS)) throw badRequest(`Unknown setting: ${key}`);
    const expected = typeof SETTING_DEFAULTS[key];
    if (typeof value !== expected) throw badRequest(`${key} must be a ${expected}`);
    if (typeof value === 'string' && value.length > 500) throw badRequest(`${key} is too long`);
    changes[key] = value;
  }
  const userId = currentUser(req).id;
  await Promise.all(
    Object.entries(changes).map(([key, value]) =>
      SettingModel.updateOne({ key }, { $set: { value, updatedBy: userId } }, { upsert: true }),
    ),
  );
  clearSettingsCache();
  await audit(req, 'settings.update', { type: 'settings' }, changes);
  sendOk(res, changes);
});

/******************************************************************************
                              Audit log (T12.8)
******************************************************************************/

/** GET /api/admin/audit-logs?action=&actorId=&page=&limit= */
router.get('/audit-logs', async (req: Request, res: Response) => {
  const query = req.query as Record<string, unknown>;
  const page = getPage(req, 50, 200);
  const filter: Record<string, unknown> = {};
  const action = optStr(query, 'action', { max: 100 });
  const actorId = optId(query, 'actorId');
  if (action) filter.action = { $regex: '^' + escapeRegex(action) };
  if (actorId) filter.actorId = actorId;
  const [items, total] = await Promise.all([
    AuditLogModel.find(filter).sort({ createdAt: -1 }).skip(page.skip).limit(page.limit).populate('actorId', 'name email').lean(),
    AuditLogModel.countDocuments(filter),
  ]);
  sendOk(
    res,
    paged(
      items.map((l) => {
        const actor = l.actorId as unknown as { _id: Types.ObjectId; name?: string; email?: string } | null;
        return {
          id: String(l._id),
          action: l.action,
          actor: actor ? { id: String(actor._id), name: actor.name, email: actor.email } : null,
          actorRole: l.actorRole ?? null,
          targetType: l.targetType ?? null,
          targetId: l.targetId ?? null,
          details: l.details ?? null,
          ip: l.ip ?? null,
          createdAt: l.createdAt,
        };
      }),
      total,
      page,
    ),
  );
});

export default router;
