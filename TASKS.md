# MK Volunteers Portal — Task Breakdown

Taken from `docs_for_production.docx` (SRS v2.0), and checked against the current code in `frontendatmkv` and `backendatmkv` (5 Dec 2026).

**Status updated on branch `claude/tasks-2026-12-05` (5 Dec 2026).** ✅ means the code is written and CI (install, type-check, lint, tests, build, npm audit) passes; features have not yet been tried against a real database or in a browser.

**Status key:** ✅ exists · 🟡 partly done (or mock data only) · ⬜ not started
**Area:** FE = frontend (Next.js) · BE = backend (Express) · DB = MongoDB/Mongoose · OPS = DevOps

**Theme rule for every UI task:** the palette is **green and white**. Use white surfaces, `primary-*` green for actions, links, highlights and progress, and gray only for body text and borders. Don't use the blue `secondary-*` or cream `accent-*` tokens in new UI.

---

## 0. Foundation & Setup

| ID | Task | Area | Status | Done when |
|----|------|------|--------|-----------|
| T0.1 | Fix env var name mismatch: `config/db.ts` reads `MONGO_URI`, but `.env.example` and the SRS use `MONGODB_URI` | BE | ✅ | One name everywhere; the server connects using `.env.example` keys |
| T0.2 | Remove committed secrets: `config/.env.development` and `.env.production` are tracked in git. Untrack them, add them to `.gitignore`, and rotate any leaked credentials | OPS | 🟡 | Only `.env.example` is tracked; credentials rotated — *Untracked, git-ignored and .env.example complete. Credentials still need rotating by hand.* |
| T0.3 | Replace the template MockOrm/JSON repos with Mongoose-only repos | BE/DB | ✅ | `MockOrm.ts` and `database.json` are no longer used at runtime |
| T0.4 | Frontend API client `src/lib/api.ts` (fetch wrapper with `NEXT_PUBLIC_API_URL`, auth header/cookie, typed `{success, data, error}`) | FE | ✅ | Only `lib/api/user.ts` exists; every feature calls through one client |
| T0.5 | Frontend `.env.example` with `NEXT_PUBLIC_API_URL` | FE | ✅ | File exists and is documented in the README |
| T0.6 | Monorepo layout (`/frontend`, `/backend`, `/.github/workflows`, root `README.md`, `CLAUDE.md`) — the SRS asks for this; today there are 2 separate repos | OPS | 🟡 | Decision recorded; structure applied, or the SRS updated — *Decision note in the PR: keep two repos for now* |
| T0.7 | Health endpoint `GET /api/health` (checks the DB connection) | BE | ✅ | Returns 200 with DB status |

## 1. Design System — Green & White Theme

| ID | Task | Area | Status | Done when |
|----|------|------|--------|-----------|
| T1.1 | Redefine the palette in `globals.css @theme`: white base, green `primary-*` scale, neutral grays; remove or retire blue `secondary-*` and cream `accent-*` | FE | ✅ | Tokens exist and the `/design-system` page shows the green/white palette |
| T1.2 | Light mode: white page and card backgrounds, green buttons, links, active nav, progress bars and badges | FE | ✅ | No blue or cream left in the UI |
| T1.3 | Dark mode variant that keeps the green accent (`primary-350`) | FE | 🟡 | Every page passes the light/dark check — *Dark variants on all new pages; not checked in a browser yet* |
| T1.4 | Reusable typed components: Button, Card, Modal, Badge, Input, Spinner (plus Select, Textarea, Tabs, EmptyState, ErrorState, Toast) | FE | ✅ | Components live in `src/components/ui`, are used on every page and are shown on `/design-system` |
| T1.5 | Update `project_Conventions.md` colors section to the green and white rules | FE | ✅ | Doc matches the tokens |

## 2. Authentication & Profiles (SRS 6.1)

| ID | Task | Area | Status | Done when |
|----|------|------|--------|-----------|
| T2.1 | `POST /api/auth/register` (email/password, bcrypt 10 rounds, input validation) | BE | ✅ | Verify rounds = 10 and the validation messages |
| T2.2 | `POST /api/auth/login` returning a JWT access token | BE | ✅ | — |
| T2.3 | `POST /api/auth/refresh` token refresh | BE | ✅ | — |
| T2.4 | `POST /api/auth/logout` + token invalidation (clear the cookie, revoke the refresh token) | BE | ✅ | Endpoint exists; after logout the refresh token is rejected |
| T2.5 | Password reset: `forgot-password` (email link) + `reset-password` | BE | ✅ | Verify token expiry and single use |
| T2.6 | Role-based middleware `requireRole('student' \| 'volunteer' \| ✅ | BE | 🟡 | Only `requireAdmin` exists today |
| T2.7 | Profile API: `GET/PUT /api/user/me` (name, grade, avatar, bio); change-password endpoint | BE | ✅ | Students and volunteers can edit their own profile only |
| T2.8 | Login, Register, Forgot-password and Reset-password pages wired to the real API with error states | FE | ✅ | Pages exist; check that they use the real API |
| T2.9 | Auth context/session on the frontend (store the token securely, redirect by role, protect dashboard routes) | FE | ✅ | Unauthenticated users are redirected; each role lands on its own dashboard |
| T2.10 | Student profile view and edit pages wired to the API (+ avatar upload) | FE | ✅ | Uses mock data today |
| T2.11 | Optional: Google OAuth | BE/FE | ⬜ | Only if it's in scope for this release — *Skipped (optional)* |

## 3. Data Models (SRS 8)

| ID | Task | Area | Status | Done when |
|----|------|------|--------|-----------|
| T3.1 | `users` schema (role, profile, grade, assigned volunteer, streak fields) | DB | ✅ | Indexes on email and role |
| T3.2 | `subjects` schema | DB | ✅ | — |
| T3.3 | `chapters` schema (subjectId, order, videos[] YouTube metadata) | DB | ✅ | Index on (subjectId, order) |
| T3.4 | `content` / files metadata schema (type: pdf-note, image-note, summary, past-paper, guess-paper; storage path; uploader; approval status) | DB | ✅ | Indexes on chapterId, status and type |
| T3.5 | `quizzes` schema (MCQ, True/False, short-answer; timer; retry policy; explanations) | DB | ✅ | — |
| T3.6 | `responses` schema (quiz attempt, answers, score, timestamps) | DB | ✅ | Index on (userId, quizId) |
| T3.7 | `progress` schema (completed chapters, time spent, streak, last activity) | DB | ✅ | — |
| T3.8 | `announcements` schema (audience role/subject, publish dates) | DB | ✅ | — |
| T3.9 | `questions` schema (student question → volunteer answer thread) | DB | ✅ | — |
| T3.10 | `notifications` schema (in-app: new lecture, quiz, assignment, live session) | DB | ✅ | — |
| T3.11 | `auditLogs` schema for admin and sensitive actions | DB | ✅ | — |
| T3.12 | Seed script (sample subjects, chapters, quizzes, and one user per role) | DB | ✅ | `npm run seed` works on an empty DB |

## 4. Subjects & Content (SRS 6.3)

| ID | Task | Area | Status | Done when |
|----|------|------|--------|-----------|
| T4.1 | `GET /api/subjects`, `GET /api/subjects/:id` (with chapters) | BE | ✅ | Paginated/bounded |
| T4.2 | `GET /api/chapters/:id` (notes, videos, quiz, assignment — approved content only) | BE | ✅ | Follows the order Subject → Chapter → Notes → Videos → Quiz → Assignment |
| T4.3 | Subjects list page | FE | ✅ | Uses mock data today |
| T4.4 | Subject detail page (chapter list with completion state) | FE | ✅ | Uses mock data today |
| T4.5 | Chapter page: PDF/image notes, book summaries, embedded YouTube lectures, chapter quiz link, "mark complete" | FE | ✅ | Uses mock data today |
| T4.6 | YouTube embed component (lazy-loaded, privacy-enhanced `youtube-nocookie`) | FE | ✅ | — |

## 5. Quiz Module (SRS 6.4)

| ID | Task | Area | Status | Done when |
|----|------|------|--------|-----------|
| T5.1 | `GET /api/quizzes` (available and upcoming for the student) and `GET /api/quizzes/:id` (without correct answers) | BE | ✅ | Answers never sent before submission |
| T5.2 | `POST /api/quizzes/:id/submit` with server-side scoring, timer check and retry-policy enforcement | BE | ✅ | Score computed on the server only |
| T5.3 | Result response with correct answers and explanations (when the quiz is set up to show them) | BE | ✅ | — |
| T5.4 | Quiz list page (available, upcoming, completed) | FE | ✅ | Uses mock data today |
| T5.5 | Quiz-taking page: MCQ, True/False, (short answer), countdown timer, auto-submit at 0 | FE | ✅ | Uses mock data today |
| T5.6 | Results screen: score, correct answers, explanations, retry button | FE | ✅ | — |
| T5.7 | Quiz history page | FE | ✅ | — |

## 6. Progress Tracking (SRS 6.5)

| ID | Task | Area | Status | Done when |
|----|------|------|--------|-----------|
| T6.1 | `GET /api/user/progress` (completed chapters, quiz scores, streak, time spent, history, summary) | BE | ✅ | — |
| T6.2 | `POST /api/user/progress/chapter/:id/complete` and `POST /api/user/progress/time` (sync time spent) | BE | ✅ | — |
| T6.3 | Streak calculation (daily activity) | BE | ✅ | Unit tested |
| T6.4 | Progress dashboard: progress bars, streak, performance chart, history (green palette) | FE | ✅ | Uses mock data today |
| T6.5 | Track time spent on the client (visibility-aware heartbeat) | FE | ✅ | — |

## 7. Student Dashboard (SRS 6.2)

| ID | Task | Area | Status | Done when |
|----|------|------|--------|-----------|
| T7.1 | `GET /api/student/dashboard` (one combined call: enrolled subjects, recent activity, overall progress, streak, upcoming quizzes, recent scores, announcements) | BE | ✅ | — |
| T7.2 | Student dashboard home wired to the API | FE | ✅ | Uses mock data today |
| T7.3 | Responsive dashboard layout: navbar, sidebar, mobile drawer | FE | ✅ | Restyle to green and white |

## 8. Downloads & Uploads (SRS 6.6)

| ID | Task | Area | Status | Done when |
|----|------|------|--------|-----------|
| T8.1 | Supabase Storage client (server-side service key, bucket from env) | BE | ✅ | — |
| T8.2 | `POST /api/upload` (multipart via multer, validates type, size and magic bytes; Sharp optimization for images; writes metadata to Mongo with status `pending`) | BE | 🟡 | Rejects bad files with a 400 — *Multipart + type/size/magic-byte checks done; Sharp image optimization not added (package install was blocked)* |
| T8.3 | `GET /api/downloads` (approved resources, filter by subject/type) and `GET /api/downloads/:id` (signed URL) | BE | ✅ | — |
| T8.4 | Download Center page: list, filters, preview, download | FE | ✅ | Uses mock data today |
| T8.5 | Offline reading: download prompt and "saved for offline" hint | FE | ✅ | — |

## 9. Notifications & Announcements (SRS 6.7)

| ID | Task | Area | Status | Done when |
|----|------|------|--------|-----------|
| T9.1 | Announcements CRUD (admin) + `GET /api/announcements` filtered by role | BE | ✅ | — |
| T9.2 | In-app notifications: create on new lecture/quiz/assignment/live session; `GET` list, mark as read | BE | ✅ | — |
| T9.3 | Optional email notifications through the existing EmailService | BE | ✅ | Behind a config flag |
| T9.4 | Notification bell + dropdown, announcements card on every dashboard | FE | ✅ | — |
| T9.5 | Notification settings page wired to the API | FE | ✅ | Uses mock data today |

## 10. Student ↔ Volunteer Questions

| ID | Task | Area | Status | Done when |
|----|------|------|--------|-----------|
| T10.1 | `POST /api/questions` (student), `GET /api/questions` (own for students; assigned for volunteers), `POST /api/questions/:id/answer` (volunteer) | BE | ✅ | Role checks on the server |
| T10.2 | Student "Ask a question" form and thread view | FE | ✅ | — |
| T10.3 | Volunteer inbox and answer view | FE | ✅ | — |

## 11. Volunteer Portal (SRS 6.8)

| ID | Task | Area | Status | Done when |
|----|------|------|--------|-----------|
| T11.1 | Volunteer dashboard layout and home (pending uploads, unanswered questions, assigned students) | FE | ✅ | Git history mentions a "Volunteer Dashboard" commit; check it |
| T11.2 | Upload notes/papers page (uses T8.2) with upload progress and status | FE | ✅ | — |
| T11.3 | Embed video page (YouTube URL → validated and saved to a chapter) | FE/BE | ✅ | — |
| T11.4 | Quiz builder: create/edit/delete quizzes, question types, timer, retry policy, explanations | FE/BE | ✅ | Volunteers can edit only their own quizzes |
| T11.5 | Assigned students' progress view (`GET /api/volunteer/students`) | FE/BE | ✅ | Only assigned students are visible |
| T11.6 | Restrict volunteers: no deleting admin content, no admin analytics | BE | ✅ | Tested |

## 12. Admin Portal (SRS 6.9)

| ID | Task | Area | Status | Done when |
|----|------|------|--------|-----------|
| T12.1 | Admin user/role management API (list, search, paginate, change role, deactivate, assign students to a volunteer) | BE | ✅ | Basic user CRUD exists |
| T12.2 | Subjects and chapters management API + UI | BE/FE | ✅ | — |
| T12.3 | Content approval queue: `GET /api/admin/content?status=pending`, approve/reject with a reason | BE/FE | ✅ | — |
| T12.4 | Analytics API: total students/volunteers, active users, quiz completion rate, popular subjects, average scores | BE | ✅ | Uses Mongo aggregation |
| T12.5 | Admin dashboard UI with stat tiles and charts (green palette) | FE | ✅ | Old HTML admin views exist in the backend (`src/views/admin*.html`); move them to Next.js |
| T12.6 | Announcements management UI | FE | ✅ | — |
| T12.7 | Platform configuration (settings collection + UI) | BE/FE | 🟡 | — *Settings API + UI; `registrationOpen` enforced, `maintenanceMode`/`maxUploadMb` stored only* |
| T12.8 | Audit log of every admin action + a viewer | BE/FE | ✅ | — |

## 13. Security (SRS 9)

| ID | Task | Area | Status | Done when |
|----|------|------|--------|-----------|
| T13.1 | CORS restricted to `FRONTEND_URL` origin(s) | BE | ✅ | — |
| T13.2 | Request validation on every route (body, query, params) + sanitization (NoSQL injection, XSS) | BE | 🟡 | — *Validators on all new routes + `$`-key stripping; no HTML sanitizer library* |
| T13.3 | Consistent JSON error format; no stack traces in production | BE | ✅ | — |
| T13.4 | Rate limiting on auth and upload endpoints | BE | ✅ | — |
| T13.5 | Secure token handling (httpOnly, secure, sameSite cookies) | BE/FE | 🟡 | — *Refresh token in httpOnly/secure/sameSite cookie, access token in memory* |
| T13.6 | Helmet always on; HTTPS-only in production | BE | ✅ | — |
| T13.7 | `npm audit` clean, Dependabot enabled | OPS | ✅ | — *Audit clean in CI after lock-file refresh (Next 16.5.0, patched mongoose/nodemailer)* |

## 14. Performance & Accessibility (SRS 10)

| ID | Task | Area | Status | Done when |
|----|------|------|--------|-----------|
| T14.1 | Server components / static rendering where possible; trim client JS | FE | 🟡 | — *Pages are client components that call the API; no server-rendering pass yet* |
| T14.2 | Pagination on all list endpoints | BE | 🟡 | — *All list endpoints paginated except small admin subject/chapter lists* |
| T14.3 | Loading, empty and error states on every page (slow-network friendly) | FE | 🟡 | — *Loading/empty/error states on new pages* |
| T14.4 | Accessibility pass: labels, keyboard navigation, focus rings (green), contrast check of green on white | FE | 🟡 | Lighthouse a11y score ≥ 90 — *Labels, focus rings, keyboard tabs/modals; Lighthouse not run* |
| T14.5 | Responsive check at mobile, tablet and desktop sizes | FE | 🟡 | — *Responsive layouts written; not checked on devices* |

## 15. Testing & QA (SRS 13)

| ID | Task | Area | Status | Done when |
|----|------|------|--------|-----------|
| T15.1 | Backend route + middleware tests (vitest + supertest) for auth, roles, quizzes, progress, uploads | BE | 🟡 | Only `users.test.ts` exists — *Route/guard tests without a DB; no DB-backed integration tests yet* |
| T15.2 | Quiz scoring + streak unit tests | BE | ✅ | — |
| T15.3 | Upload validation tests | BE | ✅ | — |
| T15.4 | Frontend component tests (Vitest + Testing Library) | FE | ⬜ | — *Not started: needs new devDependencies (Vitest + Testing Library)* |
| T15.5 | E2E test: register → login → quiz → progress → download (Playwright) | FE | ⬜ | — *Not started: needs @playwright/test* |
| T15.6 | Postman collection / OpenAPI spec (`/api/docs`) | BE | ✅ | — |

## 16. DevOps & Release (SRS 11, 12, 14)

| ID | Task | Area | Status | Done when |
|----|------|------|--------|-----------|
| T16.1 | GitHub Actions: lint, type-check, test, build for both apps on every PR | OPS | ✅ | — |
| T16.2 | Vercel project + environment variables + preview deploys | OPS | 🟡 | — *README steps only; Vercel project not created* |
| T16.3 | Hostinger Node deploy with PM2 (ecosystem file), domain, SSL | OPS | ✅ | — |
| T16.4 | MongoDB Atlas backups + alerts; Supabase bucket access policies | OPS | 🟡 | — *README checklist only* |
| T16.5 | Monitoring and logging (uptime, errors) | OPS | 🟡 | — *README guidance only* |
| T16.6 | Production smoke-test script + release checklist (SRS §14) | OPS | ✅ | — |
| T16.7 | README: setup, environment variables, deploy steps | OPS | ✅ | — |

## 17. Future Features (SRS 15 — backlog, not for this release)

- F1 AI Tutor
- F2 Voice search across notes
- F3 Discussion forum
- F4 Parent dashboard
- F5 Auto-generated certificates
- F6 University guidance, scholarships, careers
- F7 PWA / offline caching
- F8 Badges & leaderboard (the SRS also lists "earn badges" for students in §3)

---

### Suggested order
1. T0 → T1 → T3 (foundation, theme, models)
2. T2 (auth and roles)
3. T4 → T5 → T6 → T7 (student flow end to end)
4. T8 → T9 → T10 (content, notifications, questions)
5. T11 → T12 (volunteer and admin)
6. T13 → T14 → T15 → T16 (hardening, tests, deploy)
