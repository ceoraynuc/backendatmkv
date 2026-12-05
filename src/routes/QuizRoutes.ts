import { Request, Response, Router } from 'express';

import { requireRole } from '@src/common/middleware/authMiddleware';
import { badRequest, currentUser, getPage, paged, sendOk } from '@src/common/utils/http';
import { optId, reqId } from '@src/common/utils/validate';
import UserModel from '@src/models/User.model';
import QuizService from '@src/services/QuizService';
import { SubmittedAnswer } from '@src/services/lib/quizScoring';

/******************************************************************************
  /api/quizzes — students take quizzes. Correct answers are never sent
  before submission; scoring happens on the server.
******************************************************************************/

const router = Router();
router.use(requireRole('student'));

/** GET /api/quizzes?subjectId= — { available, upcoming, completed } */
router.get('/', async (req: Request, res: Response) => {
  const user = currentUser(req);
  const subjectId = optId(req.query as Record<string, unknown>, 'subjectId', 'Subject id');
  const me = await UserModel.findById(user.id).select('enrolledSubjects').lean();
  sendOk(res, await QuizService.listForStudent(user.id, me?.enrolledSubjects ?? [], { subjectId }));
});

/** GET /api/quizzes/history — the student's submitted attempts */
router.get('/history', async (req: Request, res: Response) => {
  const page = getPage(req);
  const { items, total } = await QuizService.history(currentUser(req).id, page.skip, page.limit);
  sendOk(res, paged(items, total, page));
});

/** GET /api/quizzes/attempts/:attemptId — result of one attempt */
router.get('/attempts/:attemptId', async (req: Request, res: Response) => {
  const attemptId = reqId(req.params, 'attemptId', 'Attempt id');
  sendOk(res, await QuizService.getAttempt(currentUser(req).id, attemptId));
});

/** GET /api/quizzes/:id — questions without answers */
router.get('/:id', async (req: Request, res: Response) => {
  const id = reqId(req.params, 'id', 'Quiz id');
  sendOk(res, await QuizService.getForStudent(currentUser(req).id, id));
});

/** POST /api/quizzes/:id/start — starts the server-side timer */
router.post('/:id/start', async (req: Request, res: Response) => {
  const id = reqId(req.params, 'id', 'Quiz id');
  sendOk(res, await QuizService.startAttempt(currentUser(req).id, id), 201);
});

/**
 * POST /api/quizzes/:id/submit
 * { attemptId?, answers: [{ questionId, selectedIndex? , text? }] }
 */
router.post('/:id/submit', async (req: Request, res: Response) => {
  const id = reqId(req.params, 'id', 'Quiz id');
  const body = (req.body ?? {}) as Record<string, unknown>;
  const attemptId = optId(body, 'attemptId', 'Attempt id');
  if (!Array.isArray(body.answers) || body.answers.length > 500) {
    throw badRequest('answers must be a list');
  }
  const answers: SubmittedAnswer[] = body.answers.map((a) => {
    const item = (a ?? {}) as Record<string, unknown>;
    return {
      questionId: typeof item.questionId === 'string' ? item.questionId : '',
      selectedIndex: typeof item.selectedIndex === 'number' ? item.selectedIndex : null,
      text: typeof item.text === 'string' ? item.text : null,
    };
  });
  sendOk(res, await QuizService.submit(currentUser(req).id, id, answers, attemptId));
});

export default router;
