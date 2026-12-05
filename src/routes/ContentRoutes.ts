import crypto from 'crypto';
import { Request, Response, Router } from 'express';
import { Types } from 'mongoose';

import Config from '@src/common/config';
import { requireAuth, requireRole } from '@src/common/middleware/authMiddleware';
import { uploadLimiter } from '@src/common/middleware/security';
import { badRequest, currentUser, forbidden, getPage, notFound, paged, sendCreated, sendOk } from '@src/common/utils/http';
import { parseMultipart } from '@src/common/utils/multipart';
import { escapeRegex, optId, optOneOf, optStr, reqId, reqOneOf, reqStr } from '@src/common/utils/validate';
import ChapterModel from '@src/models/Chapter.model';
import ContentModel, { CONTENT_TYPES, IContent } from '@src/models/Content.model';
import SubjectModel from '@src/models/Subject.model';
import UserModel from '@src/models/User.model';
import { audit } from '@src/services/AuditService';
import StorageService from '@src/services/StorageService';
import { EXT_BY_KIND, safeFileName, validateUpload } from '@src/services/lib/fileType';

/******************************************************************************
  POST /api/upload            volunteers/admins upload notes and papers
  GET  /api/downloads         approved resources (filter by subject/type)
  GET  /api/downloads/:id     short-lived signed download URL
  GET  /api/uploads/mine      the uploader's own files and their status
  POST /api/user/me/avatar    profile picture (any signed-in user)
******************************************************************************/

export const uploadRouter = Router();
export const downloadRouter = Router();

/** Id of a field that is either an ObjectId or a populated document. */
function refId(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Types.ObjectId) return value.toHexString();
  if (typeof value === 'object' && '_id' in value) {
    const id = (value as { _id: unknown })._id;
    return id instanceof Types.ObjectId ? id.toHexString() : typeof id === 'string' ? id : null;
  }
  return typeof value === 'string' ? value : null;
}

function contentDto(c: IContent & { subjectId?: unknown; chapterId?: unknown; uploadedBy?: unknown }) {
  const subject = c.subjectId as { _id?: Types.ObjectId; name?: string } | null;
  const chapter = c.chapterId as { _id?: Types.ObjectId; title?: string; order?: number } | null;
  const uploader = c.uploadedBy as { _id?: Types.ObjectId; name?: string } | null;
  return {
    id: String(c._id),
    title: c.title,
    description: c.description,
    type: c.type,
    mimeType: c.mimeType,
    sizeBytes: c.sizeBytes,
    originalName: c.originalName,
    subjectId: refId(c.subjectId),
    subjectName: subject?.name ?? null,
    chapterId: refId(c.chapterId),
    chapterTitle: chapter?.title ?? null,
    uploadedBy: refId(c.uploadedBy),
    uploaderName: uploader?.name ?? null,
    status: c.status,
    rejectionReason: c.rejectionReason ?? null,
    downloads: c.downloads,
    createdAt: c.createdAt,
  };
}

/** POST /api/upload — multipart: file, title, type, subjectId?, chapterId?, description? */
uploadRouter.post('/upload', uploadLimiter, requireRole('volunteer', 'admin'), async (req: Request, res: Response) => {
  const user = currentUser(req);
  const { fields, file } = await parseMultipart(req, 'file', Config.uploadMaxBytes);
  if (!file) throw badRequest('Choose a file to upload');

  const title = reqStr(fields, 'title', { max: 200, label: 'Title' });
  const description = optStr(fields, 'description', { max: 2000 }) ?? '';
  const type = reqOneOf(fields, 'type', CONTENT_TYPES);
  let subjectId = optId(fields, 'subjectId', 'Subject id');
  const chapterId = optId(fields, 'chapterId', 'Chapter id');

  if (chapterId) {
    const chapter = await ChapterModel.findById(chapterId).select('subjectId').lean();
    if (!chapter) throw badRequest('Chapter does not exist');
    subjectId = String(chapter.subjectId);
  } else if (subjectId && !(await SubjectModel.exists({ _id: subjectId }))) {
    throw badRequest('Subject does not exist');
  }

  const check = validateUpload(file.data, file.type, Config.uploadMaxBytes);
  if (!check.ok || !check.kind || !check.mimeType) throw badRequest(check.error ?? 'Invalid file');
  if (type === 'image-note' && check.kind === 'pdf') throw badRequest('Image notes must be PNG, JPEG or WebP');
  if (type === 'pdf-note' && check.kind !== 'pdf') throw badRequest('PDF notes must be PDF files');

  // NOTE: images are stored as uploaded. Add Sharp optimization here once the
  // dependency can be installed (see TASKS.md T8.2).
  const storagePath = `content/${type}/${new Date().getUTCFullYear()}/${crypto.randomUUID()}-${safeFileName(file.name)}.${EXT_BY_KIND[check.kind]}`;
  await StorageService.upload(storagePath, file.data, check.mimeType);

  const doc = await ContentModel.create({
    title,
    description,
    type,
    subjectId: subjectId ?? null,
    chapterId: chapterId ?? null,
    storagePath,
    mimeType: check.mimeType,
    sizeBytes: file.data.length,
    originalName: file.name.slice(0, 255),
    uploadedBy: user.id,
    // Admin uploads are trusted; volunteer uploads wait for approval.
    status: user.role === 'admin' ? 'approved' : 'pending',
    ...(user.role === 'admin' ? { reviewedBy: user.id, reviewedAt: new Date() } : {}),
  });

  await audit(req, 'content.upload', { type: 'content', id: String(doc._id) }, { title, type });
  sendCreated(res, contentDto(doc.toObject() as IContent));
});

/** GET /api/uploads/mine?status= */
uploadRouter.get('/uploads/mine', requireRole('volunteer', 'admin'), async (req: Request, res: Response) => {
  const page = getPage(req);
  const filter: Record<string, unknown> = { uploadedBy: currentUser(req).id };
  const status = optOneOf(req.query as Record<string, unknown>, 'status', ['pending', 'approved', 'rejected'] as const);
  if (status) filter.status = status;
  const [items, total] = await Promise.all([
    ContentModel.find(filter).sort({ createdAt: -1 }).skip(page.skip).limit(page.limit)
      .populate('subjectId', 'name').populate('chapterId', 'title order').lean<IContent[]>(),
    ContentModel.countDocuments(filter),
  ]);
  sendOk(res, paged(items.map(contentDto), total, page));
});

/** DELETE /api/uploads/:id — uploader may delete own pending/rejected files; admin any. */
uploadRouter.delete('/uploads/:id', requireRole('volunteer', 'admin'), async (req: Request, res: Response) => {
  const user = currentUser(req);
  const id = reqId(req.params, 'id', 'Content id');
  const doc = await ContentModel.findById(id).lean<IContent>();
  if (!doc) throw notFound('File');
  if (user.role !== 'admin') {
    if (String(doc.uploadedBy) !== user.id) throw forbidden('You can only delete your own uploads');
    if (doc.status === 'approved') throw forbidden('Approved files can only be removed by an admin');
  }
  await ContentModel.deleteOne({ _id: id });
  await StorageService.remove(doc.storagePath).catch(() => undefined);
  await audit(req, 'content.delete', { type: 'content', id }, { title: doc.title });
  sendOk(res, { id });
});

/** POST /api/user/me/avatar — multipart: avatar (PNG/JPEG/WebP, max 2 MB) */
uploadRouter.post('/user/me/avatar', uploadLimiter, requireAuth, async (req: Request, res: Response) => {
  const user = currentUser(req);
  const max = 2 * 1024 * 1024;
  const { file } = await parseMultipart(req, 'avatar', max);
  if (!file) throw badRequest('Choose an image');
  const check = validateUpload(file.data, file.type, max);
  if (!check.ok || !check.kind || check.kind === 'pdf' || !check.mimeType) {
    throw badRequest(check.ok ? 'Avatar must be PNG, JPEG or WebP' : (check.error ?? 'Invalid image'));
  }
  const path = `avatars/${user.id}/${crypto.randomUUID()}.${EXT_BY_KIND[check.kind]}`;
  await StorageService.upload(path, file.data, check.mimeType);
  const previous = await UserModel.findByIdAndUpdate(user.id, { $set: { avatarPath: path } }).select('avatarPath').lean();
  const oldPath = (previous as { avatarPath?: string } | null)?.avatarPath;
  if (oldPath) await StorageService.remove(oldPath).catch(() => undefined);
  const avatarUrl = await StorageService.signedUrl(path, 7 * 24 * 3600);
  sendOk(res, { avatarUrl });
});

/******************************************************************************
                                 Downloads
******************************************************************************/

downloadRouter.use(requireAuth);

/** GET /api/downloads?subjectId=&chapterId=&type=&q=&page=&limit= */
downloadRouter.get('/', async (req: Request, res: Response) => {
  const query = req.query as Record<string, unknown>;
  const page = getPage(req);
  const filter: Record<string, unknown> = { status: 'approved' };
  const subjectId = optId(query, 'subjectId', 'Subject id');
  const chapterId = optId(query, 'chapterId', 'Chapter id');
  const type = optOneOf(query, 'type', CONTENT_TYPES);
  const q = optStr(query, 'q', { max: 100 });
  if (subjectId) filter.subjectId = subjectId;
  if (chapterId) filter.chapterId = chapterId;
  if (type) filter.type = type;
  if (q) filter.title = { $regex: escapeRegex(q), $options: 'i' };

  const [items, total] = await Promise.all([
    ContentModel.find(filter).sort({ createdAt: -1 }).skip(page.skip).limit(page.limit)
      .populate('subjectId', 'name').populate('chapterId', 'title order').lean<IContent[]>(),
    ContentModel.countDocuments(filter),
  ]);
  sendOk(res, paged(items.map(contentDto), total, page));
});

/** GET /api/downloads/:id?inline=1 — signed URL valid for 10 minutes */
downloadRouter.get('/:id', async (req: Request, res: Response) => {
  const user = currentUser(req);
  const id = reqId(req.params, 'id', 'File id');
  const doc = await ContentModel.findById(id).lean<IContent>();
  const canSeeUnapproved = user.role === 'admin' || (doc && String(doc.uploadedBy) === user.id);
  if (!doc || (doc.status !== 'approved' && !canSeeUnapproved)) throw notFound('File');

  const inline = (req.query as Record<string, unknown>).inline === '1';
  const ext = doc.storagePath.split('.').pop() ?? '';
  const url = await StorageService.signedUrl(
    doc.storagePath,
    600,
    inline ? undefined : `${safeFileName(doc.title)}.${ext}`,
  );
  if (!inline) await ContentModel.updateOne({ _id: id }, { $inc: { downloads: 1 } });
  sendOk(res, { url, expiresIn: 600, mimeType: doc.mimeType, title: doc.title });
});
