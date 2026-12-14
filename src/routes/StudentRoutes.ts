import { Request, Response, Router } from 'express';
import { Types } from 'mongoose';

import { requireRole } from '@src/common/middleware/authMiddleware';
import { currentUser, sendOk } from '@src/common/utils/http';
import ChapterModel from '@src/models/Chapter.model';
import NotificationModel from '@src/models/Notification.model';
import UserModel from '@src/models/User.model';
import AnnouncementService from '@src/services/AnnouncementService';
import ProgressService from '@src/services/ProgressService';
import QuizService from '@src/services/QuizService';
import UserService from '@src/services/UserService';

/******************************************************************************
  /api/student — one combined call for the student dashboard home
******************************************************************************/

const router = Router();
router.use(requireRole('student'));

/** GET /api/student/dashboard */
router.get('/dashboard', async (req: Request, res: Response) => {
  const { id } = currentUser(req);
  const me = await UserModel.findById(id).select('-passwordHash -resetTokenHash -resetTokenExpiresAt -tokenVersion').lean();
  const subjectIds: Types.ObjectId[] = me?.enrolledSubjects ?? [];

  const [progress, quizzes, announcements, unread] = await Promise.all([
    ProgressService.getProgress(id),
    QuizService.listForStudent(id, subjectIds, {}),
    AnnouncementService.visibleTo('student', subjectIds, 5),
    NotificationModel.countDocuments({ userId: id, readAt: null }),
  ]);

  // "Continue learning": the last chapter the student opened or finished.
  let continueChapter = null;
  if (progress.lastChapterId) {
    const chapter = await ChapterModel.findById(progress.lastChapterId)
      .select('title order subjectId')
      .populate('subjectId', 'name')
      .lean();
    if (chapter) {
      const subject = chapter.subjectId as unknown as { _id: Types.ObjectId; name?: string } | null;
      continueChapter = {
        chapterId: String(chapter._id),
        title: chapter.title,
        order: chapter.order,
        subjectId: subject ? String(subject._id) : null,
        subjectName: subject?.name ?? '',
      };
    }
  }

  sendOk(res, {
    user: me ? UserService.toProfile(me) : null,
    subjects: progress.subjects,
    overallProgress: progress.summary,
    streak: progress.streak,
    timeSpent: progress.timeSpent,
    continueChapter,
    recentActivity: progress.history.slice(-7),
    upcomingQuizzes: [...quizzes.available, ...quizzes.upcoming].slice(0, 5),
    recentScores: progress.quizScores.slice(0, 5),
    announcements: announcements.items,
    unreadNotifications: unread,
  });
});

export default router;
