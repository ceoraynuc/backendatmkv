import { Request, Response, Router } from 'express';

import { requireAuth, requireRole } from '@src/common/middleware/authMiddleware';
import { badRequest, currentUser, sendOk } from '@src/common/utils/http';
import { optBool, optStr, reqId, reqNum, reqStr, optId } from '@src/common/utils/validate';
import AuthService, { validatePasswordStrength } from '@src/services/AuthService';
import ProgressService from '@src/services/ProgressService';
import UserService, { ProfileUpdate } from '@src/services/UserService';
import SubjectModel from '@src/models/Subject.model';

import { setRefreshCookie } from './AuthRoutes';

/******************************************************************************
  /api/user — the signed-in user's own profile and progress
******************************************************************************/

const router = Router();
router.use(requireAuth);

/** GET /api/user/me */
router.get('/me', async (req: Request, res: Response) => {
  sendOk(res, await UserService.getProfile(currentUser(req).id));
});

/** PUT /api/user/me — name, grade, phone, city, bio, avatarUrl, subjects, prefs */
router.put('/me', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const update: ProfileUpdate = {
    name: optStr(body, 'name', { min: 1, max: 100, label: 'Name' }),
    grade: optStr(body, 'grade', { max: 20, label: 'Grade' }),
    phone: optStr(body, 'phone', { max: 30, pattern: /^[0-9+\-() ]*$/, label: 'Phone' }),
    city: optStr(body, 'city', { max: 80, label: 'City' }),
    bio: optStr(body, 'bio', { max: 1000, label: 'Bio' }),
    avatarUrl: optStr(body, 'avatarUrl', { max: 1000, pattern: /^https:\/\//, label: 'Avatar URL' }),
  };

  if (body.enrolledSubjects !== undefined) {
    if (!Array.isArray(body.enrolledSubjects) || body.enrolledSubjects.length > 50) {
      throw badRequest('enrolledSubjects must be a list of subject ids');
    }
    const ids = body.enrolledSubjects.map((_, i) => reqId(body.enrolledSubjects as unknown as Record<string, unknown>, String(i), 'Subject'));
    const found = await SubjectModel.countDocuments({ _id: { $in: ids } });
    if (found !== new Set(ids).size) throw badRequest('One or more subjects do not exist');
    update.enrolledSubjects = [...new Set(ids)];
  }

  if (body.notificationPrefs && typeof body.notificationPrefs === 'object') {
    const prefs = body.notificationPrefs as Record<string, unknown>;
    update.notificationPrefs = {
      email: optBool(prefs, 'email'),
      newLecture: optBool(prefs, 'newLecture'),
      newQuiz: optBool(prefs, 'newQuiz'),
      announcements: optBool(prefs, 'announcements'),
      questionAnswered: optBool(prefs, 'questionAnswered'),
    };
  }

  sendOk(res, await UserService.updateProfile(currentUser(req).id, update));
});

/** PUT /api/user/me/password — change password (signs out other devices) */
router.put('/me/password', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const currentPassword = reqStr(body, 'currentPassword', { max: 200, label: 'Current password' });
  const newPassword = reqStr(body, 'newPassword', { max: 200, label: 'New password' });
  const problem = validatePasswordStrength(newPassword);
  if (problem) throw badRequest(problem);
  if (currentPassword === newPassword) throw badRequest('New password must be different');

  const result = await AuthService.changePassword(currentUser(req).id, currentPassword, newPassword);
  setRefreshCookie(res, result.refreshToken);
  sendOk(res, { message: 'Password changed', accessToken: result.accessToken });
});

/******************************************************************************
                          Progress (students)
******************************************************************************/

const student = requireRole('student');

/** GET /api/user/progress */
router.get('/progress', student, async (req: Request, res: Response) => {
  sendOk(res, await ProgressService.getProgress(currentUser(req).id));
});

/** POST /api/user/progress/chapter/:id/complete */
router.post('/progress/chapter/:id/complete', student, async (req: Request, res: Response) => {
  const chapterId = reqId(req.params, 'id', 'Chapter id');
  sendOk(res, await ProgressService.completeChapter(currentUser(req).id, chapterId));
});

/** POST /api/user/progress/time { seconds, chapterId? } — heartbeat */
router.post('/progress/time', student, async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const seconds = reqNum(body, 'seconds', { min: 0, max: 3600, label: 'seconds' });
  const chapterId = optId(body, 'chapterId', 'Chapter id');
  sendOk(res, await ProgressService.addTime(currentUser(req).id, seconds, chapterId));
});

export default router;
