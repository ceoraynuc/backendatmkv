import { Request, Response, Router } from 'express';

import { requireAuth } from '@src/common/middleware/authMiddleware';
import { currentUser, getPage, notFound, paged, sendOk } from '@src/common/utils/http';
import { optBool, reqId } from '@src/common/utils/validate';
import NotificationModel from '@src/models/Notification.model';
import UserModel from '@src/models/User.model';
import AnnouncementService from '@src/services/AnnouncementService';

/******************************************************************************
  /api/notifications and GET /api/announcements (role-filtered)
******************************************************************************/

export const notificationRouter = Router();
export const announcementRouter = Router();
notificationRouter.use(requireAuth);
announcementRouter.use(requireAuth);

/** GET /api/notifications?unread=true&page=&limit= */
notificationRouter.get('/', async (req: Request, res: Response) => {
  const { id } = currentUser(req);
  const page = getPage(req, 20, 50);
  const unreadOnly = optBool(req.query as Record<string, unknown>, 'unread') === true;
  const filter: Record<string, unknown> = { userId: id };
  if (unreadOnly) filter.readAt = null;

  const [items, total, unread] = await Promise.all([
    NotificationModel.find(filter).sort({ createdAt: -1 }).skip(page.skip).limit(page.limit).lean(),
    NotificationModel.countDocuments(filter),
    NotificationModel.countDocuments({ userId: id, readAt: null }),
  ]);

  sendOk(res, {
    ...paged(
      items.map((n) => ({
        id: String(n._id),
        type: n.type,
        title: n.title,
        body: n.body,
        link: n.link ?? null,
        read: !!n.readAt,
        createdAt: n.createdAt,
      })),
      total,
      page,
    ),
    unread,
  });
});

/** POST /api/notifications/read-all */
notificationRouter.post('/read-all', async (req: Request, res: Response) => {
  const result = await NotificationModel.updateMany(
    { userId: currentUser(req).id, readAt: null },
    { $set: { readAt: new Date() } },
  );
  sendOk(res, { updated: result.modifiedCount });
});

/** POST /api/notifications/:id/read */
notificationRouter.post('/:id/read', async (req: Request, res: Response) => {
  const id = reqId(req.params, 'id', 'Notification id');
  const result = await NotificationModel.updateOne(
    { _id: id, userId: currentUser(req).id },
    { $set: { readAt: new Date() } },
  );
  if (result.matchedCount === 0) throw notFound('Notification');
  sendOk(res, { id });
});

/** GET /api/announcements — announcements for the user's role (and subjects) */
announcementRouter.get('/', async (req: Request, res: Response) => {
  const user = currentUser(req);
  const page = getPage(req, 10, 50);
  const me = await UserModel.findById(user.id).select('enrolledSubjects').lean();
  const { items, total } = await AnnouncementService.visibleTo(
    user.role,
    me?.enrolledSubjects ?? [],
    page.limit,
    page.skip,
  );
  sendOk(res, paged(items, total, page));
});
