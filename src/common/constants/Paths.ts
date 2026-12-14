/** Mount points of the API routers (see src/routes/apiRouter.ts). */
const Paths = {
  _: '/api',
  Health: '/health',
  Auth: '/auth',
  User: '/user',
  Subjects: '/subjects',
  Chapters: '/chapters',
  Quizzes: '/quizzes',
  Student: '/student',
  Downloads: '/downloads',
  Notifications: '/notifications',
  Announcements: '/announcements',
  Questions: '/questions',
  Volunteer: '/volunteer',
  Admin: '/admin',
  Docs: '/docs',
} as const;

export default Paths;
