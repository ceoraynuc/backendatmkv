import { Request, Response, Router } from 'express';

/******************************************************************************
  GET /api/docs — OpenAPI 3.1 description of the API (JSON). Import it into
  Postman ("Import > Link") or https://editor.swagger.io to browse it.
******************************************************************************/

type Op = [method: string, path: string, summary: string, roles: string];

const OPERATIONS: Op[] = [
  ['get', '/health', 'Health check (200 when the database is connected, 503 otherwise)', 'public'],
  ['post', '/auth/register', 'Register a student { name, email, password, grade? }', 'public'],
  ['post', '/auth/login', 'Log in { email, password } -> { user, accessToken } + refresh cookie', 'public'],
  ['post', '/auth/refresh', 'New access token from the refresh cookie (rotates the cookie)', 'public'],
  ['post', '/auth/logout', 'Revoke refresh tokens and clear cookies', 'public'],
  ['post', '/auth/forgot-password', 'Email a single-use reset link { email }', 'public'],
  ['post', '/auth/reset-password', 'Reset password { token, newPassword }', 'public'],
  ['get', '/user/me', 'Own profile', 'any'],
  ['put', '/user/me', 'Update own profile { name, grade, phone, city, bio, enrolledSubjects, notificationPrefs }', 'any'],
  ['put', '/user/me/password', 'Change password { currentPassword, newPassword }', 'any'],
  ['post', '/user/me/avatar', 'Upload avatar (multipart field "avatar")', 'any'],
  ['get', '/user/progress', 'Progress: subjects, quiz scores, streak, time spent, history, summary', 'student'],
  ['post', '/user/progress/chapter/{id}/complete', 'Mark a chapter complete', 'student'],
  ['post', '/user/progress/time', 'Time heartbeat { seconds, chapterId? }', 'student'],
  ['get', '/subjects', 'Subjects with completion (?grade, ?q, ?page, ?limit)', 'any'],
  ['get', '/subjects/{id}', 'Subject with chapters and completion state', 'any'],
  ['get', '/chapters/{id}', 'Chapter: notes, summaries, papers, videos, quizzes', 'any'],
  ['get', '/quizzes', 'Quizzes grouped as available / upcoming / completed', 'student'],
  ['get', '/quizzes/history', 'Submitted attempts (paginated)', 'student'],
  ['get', '/quizzes/attempts/{attemptId}', 'Result of one attempt', 'student'],
  ['get', '/quizzes/{id}', 'Quiz questions (no answers)', 'student'],
  ['post', '/quizzes/{id}/start', 'Start or resume an attempt (server-side timer)', 'student'],
  ['post', '/quizzes/{id}/submit', 'Submit { attemptId?, answers[] } -> scored result', 'student'],
  ['get', '/student/dashboard', 'Combined student dashboard data', 'student'],
  ['post', '/upload', 'Upload notes/papers (multipart: file, title, type, subjectId?, chapterId?)', 'volunteer, admin'],
  ['get', '/uploads/mine', 'Own uploads and their review status', 'volunteer, admin'],
  ['delete', '/uploads/{id}', 'Delete own pending/rejected upload (admin: any)', 'volunteer, admin'],
  ['get', '/downloads', 'Approved resources (?subjectId, ?chapterId, ?type, ?q, ?page)', 'any'],
  ['get', '/downloads/{id}', 'Signed download URL (?inline=1 for preview)', 'any'],
  ['get', '/notifications', 'Notifications (?unread=true)', 'any'],
  ['post', '/notifications/{id}/read', 'Mark one as read', 'any'],
  ['post', '/notifications/read-all', 'Mark all as read', 'any'],
  ['get', '/announcements', 'Announcements for the user role', 'any'],
  ['post', '/questions', 'Ask a question { title, body, subjectId?, chapterId? }', 'student'],
  ['get', '/questions', 'Own questions (students) / assigned + unassigned (volunteers)', 'any'],
  ['get', '/questions/{id}', 'Question thread', 'any'],
  ['post', '/questions/{id}/answer', 'Answer { body }', 'volunteer, admin'],
  ['post', '/questions/{id}/reply', 'Follow-up { body }', 'student'],
  ['post', '/questions/{id}/close', 'Close the thread', 'any'],
  ['get', '/volunteer/dashboard', 'Volunteer home counters', 'volunteer, admin'],
  ['get', '/volunteer/students', 'Assigned students with progress summary', 'volunteer, admin'],
  ['get', '/volunteer/students/{id}/progress', 'One assigned student progress', 'volunteer, admin'],
  ['post', '/volunteer/chapters/{id}/videos', 'Embed a YouTube video { url, title, durationSeconds? }', 'volunteer, admin'],
  ['delete', '/volunteer/chapters/{id}/videos/{videoId}', 'Remove own video', 'volunteer, admin'],
  ['get', '/volunteer/quizzes', 'Own quizzes', 'volunteer, admin'],
  ['post', '/volunteer/quizzes', 'Create quiz', 'volunteer, admin'],
  ['get', '/volunteer/quizzes/{id}', 'Quiz with answers (author/admin)', 'volunteer, admin'],
  ['put', '/volunteer/quizzes/{id}', 'Update own quiz', 'volunteer, admin'],
  ['delete', '/volunteer/quizzes/{id}', 'Delete own quiz', 'volunteer, admin'],
  ['get', '/admin/users', 'Users (?q, ?role, ?status, ?volunteerId, ?page)', 'admin'],
  ['post', '/admin/users', 'Create a user of any role', 'admin'],
  ['patch', '/admin/users/{id}', 'Change role/status/name/grade', 'admin'],
  ['post', '/admin/volunteers/{id}/students', 'Assign students { studentIds[] }', 'admin'],
  ['delete', '/admin/students/{id}/volunteer', 'Unassign a student', 'admin'],
  ['get', '/admin/subjects', 'All subjects', 'admin'],
  ['post', '/admin/subjects', 'Create subject', 'admin'],
  ['put', '/admin/subjects/{id}', 'Update subject', 'admin'],
  ['delete', '/admin/subjects/{id}', 'Delete empty subject', 'admin'],
  ['get', '/admin/subjects/{id}/chapters', 'Chapters of a subject', 'admin'],
  ['post', '/admin/subjects/{id}/chapters', 'Create chapter', 'admin'],
  ['put', '/admin/chapters/{id}', 'Update chapter', 'admin'],
  ['delete', '/admin/chapters/{id}', 'Delete chapter', 'admin'],
  ['get', '/admin/content', 'Content queue (?status=pending)', 'admin'],
  ['post', '/admin/content/{id}/approve', 'Approve upload', 'admin'],
  ['post', '/admin/content/{id}/reject', 'Reject upload { reason }', 'admin'],
  ['get', '/admin/analytics', 'Platform analytics', 'admin'],
  ['get', '/admin/announcements', 'All announcements', 'admin'],
  ['post', '/admin/announcements', 'Create announcement', 'admin'],
  ['put', '/admin/announcements/{id}', 'Update announcement', 'admin'],
  ['delete', '/admin/announcements/{id}', 'Delete announcement', 'admin'],
  ['get', '/admin/settings', 'Platform settings', 'admin'],
  ['put', '/admin/settings', 'Update settings', 'admin'],
  ['get', '/admin/audit-logs', 'Audit log (?action, ?actorId, ?page)', 'admin'],
];

function buildSpec() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const [method, path, summary, roles] of OPERATIONS) {
    const params = [...path.matchAll(/\{(\w+)\}/g)].map((m) => ({
      name: m[1],
      in: 'path',
      required: true,
      schema: { type: 'string' },
    }));
    paths[path] ??= {};
    paths[path][method] = {
      summary,
      tags: [path.split('/')[1]],
      description: `Roles: ${roles}`,
      ...(params.length ? { parameters: params } : {}),
      ...(roles === 'public' ? { security: [] } : {}),
      responses: {
        '200': { description: '{ success: true, data }' },
        '400': { description: '{ success: false, error } — validation error' },
        '401': { description: 'Not signed in' },
        '403': { description: 'Wrong role' },
      },
    };
  }
  return {
    openapi: '3.1.0',
    info: { title: 'MK Volunteers API', version: '1.0.0' },
    servers: [{ url: '/api' }],
    components: {
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    },
    security: [{ bearer: [] }],
    paths,
  };
}

const router = Router();
const spec = buildSpec();

router.get('/', (_req: Request, res: Response) => {
  res.json(spec);
});

export default router;
