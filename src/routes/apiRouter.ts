import { Request, Response, Router } from 'express';

import Paths from '@src/common/constants/Paths';
import { dbState, isDbConnected } from '@src/common/db';
import { sendOk } from '@src/common/utils/http';

import AdminRoutes from './AdminRoutes';
import AuthRoutes from './AuthRoutes';
import { downloadRouter, uploadRouter } from './ContentRoutes';
import DocsRoutes from './DocsRoutes';
import { announcementRouter, notificationRouter } from './NotificationRoutes';
import QuestionRoutes from './QuestionRoutes';
import QuizRoutes from './QuizRoutes';
import StudentRoutes from './StudentRoutes';
import { chapterRouter, subjectRouter } from './SubjectRoutes';
import UserRoutes from './UserRoutes';
import VolunteerRoutes from './VolunteerRoutes';

/******************************************************************************
                                Setup
******************************************************************************/

const apiRouter = Router();

/** GET /api/health — 200 when the database is connected, 503 otherwise. */
apiRouter.get(Paths.Health, (_req: Request, res: Response) => {
  const connected = isDbConnected();
  const data = {
    status: connected ? 'ok' : 'degraded',
    db: dbState(),
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  };
  if (connected) {
    sendOk(res, data);
  } else {
    res.status(503).json({ success: false, error: 'Database is not connected', data });
  }
});

apiRouter.use(Paths.Auth, AuthRoutes);
// Upload routes include /api/user/me/avatar, so mount before /user.
apiRouter.use('/', uploadRouter);
apiRouter.use(Paths.User, UserRoutes);
apiRouter.use(Paths.Subjects, subjectRouter);
apiRouter.use(Paths.Chapters, chapterRouter);
apiRouter.use(Paths.Quizzes, QuizRoutes);
apiRouter.use(Paths.Student, StudentRoutes);
apiRouter.use(Paths.Downloads, downloadRouter);
apiRouter.use(Paths.Notifications, notificationRouter);
apiRouter.use(Paths.Announcements, announcementRouter);
apiRouter.use(Paths.Questions, QuestionRoutes);
apiRouter.use(Paths.Volunteer, VolunteerRoutes);
apiRouter.use(Paths.Admin, AdminRoutes);
apiRouter.use(Paths.Docs, DocsRoutes);

export default apiRouter;
