# MK Volunteers Portal — Backend API

Express 5 + TypeScript + MongoDB (Mongoose) API for the MK Volunteers portal.
Frontend: [`frontendatmkv`](https://github.com/ceoraynuc/frontendatmkv).

## Setup

```bash
npm ci
cp config/.env.example config/.env.development   # then fill in real values
npm run seed        # sample subjects, chapters, quizzes + admin/volunteer/student accounts
npm run dev         # http://localhost:4000 (API under /api)
```

Seeded logins are printed by the seed script (`admin@mkv.local`, `volunteer@mkv.local`,
`student@mkv.local`, password from `SEED_PASSWORD`, default `ChangeMe123`). Change them.

**Never commit `config/.env.development` or `config/.env.production`** — they are git-ignored.

## Environment variables (`config/.env.example`)

| Name | Required | Notes |
|------|----------|-------|
| `NODE_ENV` | yes | `development`, `test` or `production` |
| `PORT`, `HOST` | yes | Port 4000 by default |
| `FRONTEND_URL` | yes | Allowed browser origin(s), comma-separated. Used for CORS and email links |
| `MONGODB_URI` | yes | MongoDB Atlas connection string |
| `JWT_SECRET` | yes | Long random string (`openssl rand -hex 48`) |
| `EMAIL_USER`, `EMAIL_PASS` | for email | Gmail address + app password (password reset, notifications) |
| `EMAIL_NOTIFICATIONS_ENABLED` | no | `true` to email copies of in-app notifications |
| `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `SUPABASE_BUCKET` | for files | Service key stays on the server only. Bucket should be **private** |
| `UPLOAD_MAX_MB` | no | Default 20 |
| `JET_LOGGER_*` | no | Logger settings |

## Scripts

| Command | What it does |
|---------|--------------|
| `npm run dev` | Dev server with reload |
| `npm run type-check` | TypeScript check |
| `npm run lint` | ESLint |
| `npm test` | Vitest unit + route tests (no database needed) |
| `npm run build` | Production build into `dist/` |
| `npm start` | Run the build with `config/.env.production` |
| `npm run seed` | Seed an empty database (`-- --force` wipes first, dev only) |

## API

- All responses: `{ success: true, data }` or `{ success: false, error }`.
- Auth: `POST /api/auth/login` returns `{ user, accessToken }` and sets an httpOnly `mkv_refresh` cookie
  (path `/api/auth`). Send `Authorization: Bearer <accessToken>`; call `POST /api/auth/refresh` when it expires.
  Logout and password changes revoke all refresh tokens.
- Roles: `requireRole('student' | 'volunteer' | 'admin')` on every protected route.
- Full list: `GET /api/docs` (OpenAPI 3.1 JSON — import into Postman or editor.swagger.io).
- Health: `GET /api/health` → 200 when MongoDB is connected, 503 otherwise.
- The old server-rendered admin pages (`/admin`) still work while the Next.js admin portal is rolled out.

## Deploy (Hostinger Node + PM2)

1. On the server: Node 22, `npm i -g pm2`.
2. `git clone`, then `npm ci && npm run build`.
3. Create `config/.env.production` from `config/.env.example` with production values
   (`NODE_ENV=production`, `FRONTEND_URL=https://app.your-domain.org`).
4. `pm2 start ecosystem.config.js --env production && pm2 save && pm2 startup`.
5. Point `api.your-domain.org` at the app (Hostinger proxy / Nginx) and enable SSL (Let's Encrypt).
   The app trusts one proxy hop, redirects HTTP to HTTPS and sends HSTS in production.
6. Updates: `git pull && npm ci && npm run build && pm2 reload mkv-api`.

### MongoDB Atlas and Supabase

- Atlas: enable cloud backups (daily snapshots, 7+ days retention), restrict Network Access to the
  server IP, and add alerts for connections, disk and replication lag.
- Supabase: keep the bucket private; only the server's service key can read/write. Downloads use
  10-minute signed URLs.

### Monitoring

- Uptime: point a monitor (UptimeRobot, Better Stack…) at `https://api.your-domain.org/api/health`.
- Logs: `pm2 logs mkv-api`; consider `pm2 install pm2-logrotate`.
- Errors: 5xx errors are logged with stack traces on the server only.

## Release checklist (SRS §14)

- [ ] CI green on `main` (type-check, lint, tests, build, `npm audit`)
- [ ] `config/.env.production` complete; secrets rotated and different from development
- [ ] `npm run build` on the server, `pm2 reload mkv-api`
- [ ] Atlas backups on; IP allow-list set
- [ ] Supabase bucket private
- [ ] Vercel `NEXT_PUBLIC_API_URL` set; frontend origin listed in `FRONTEND_URL`
- [ ] `./scripts/smoke-test.sh` passes against production
- [ ] Log in as each role and run: register → login → quiz → progress → download
- [ ] Default seed passwords changed or seed accounts removed


## Deploy on Vercel (backend)

This repo can run on Vercel as one serverless function: `api/index.js` loads the compiled Express app from `dist/` (built by `npm run build`) and reuses one MongoDB connection; `vercel.json` sends every path to it.

1. vercel.com → Add New → Project → import `ceoraynuc/backendatmkv`. Framework preset: **Other** (the settings come from `vercel.json`).
2. Environment variables (Settings → Environment Variables), same names as `config/.env.example`:
   `MONGODB_URI` (MongoDB Atlas; allow access from anywhere `0.0.0.0/0`, since Vercel IPs change), `JWT_SECRET`, `FRONTEND_URL` (the frontend's Vercel URL, for CORS), `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `SUPABASE_BUCKET`, `UPLOAD_MAX_MB`, `EMAIL_USER`, `EMAIL_PASS`, `EMAIL_NOTIFICATIONS_ENABLED`. `NODE_ENV`/`PORT` are set automatically.
3. Deploy. Check `https://<project>.vercel.app/api/health` → `{"status":"ok","db":"connected"}`.
4. In the frontend project (ceoraynuc/frontendatmkv) set `NEXT_PUBLIC_API_URL=https://<project>.vercel.app/api` and redeploy it.

Hostinger + PM2 (`npm start`) still works as before.

## Hosting
Git import on Vercel, Railway or Render: see [HOSTING.md](HOSTING.md).
