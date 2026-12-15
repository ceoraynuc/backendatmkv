# Hosting the MKV backend (git import)

Express + TypeScript API (MongoDB Atlas, Supabase Storage). The code needs its **environment variables** (secrets) on every host: copy the names from `config/.env.example` into the host's Variables/Environment screen. Without `MONGODB_URI` it stops at start with "MONGODB_URI is missing".

| Host | How | Settings |
|---|---|---|
| **Vercel** | Add New → Project → import `ceoraynuc/backendatmkv` | none (`vercel.json` + `api/index.js` serverless adapter). Add the env vars. |
| **Railway** (recommended for an always-on API) | New Project → Deploy from GitHub repo | none: runs `npm run build`, then `npm start` (`NODE_ENV=production`, listens on Railway's `$PORT`). Add the env vars, then Settings → Networking → Generate Domain |
| **Render** | New → Web Service | build `npm ci && npm run build`, start `npm start` |
| **Wasmer** | not tested for this Node server; use Vercel or Railway |

After deploying, open `https://<your-backend>/api/health` (200 = database connected).
Set `FRONTEND_URL` to the frontend's URL (comma-separate several) so CORS and cookies work.
