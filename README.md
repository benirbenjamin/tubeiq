# TubeIQ

AI-powered YouTube growth & optimization SaaS. Deploy the whole app to **Vercel** and configure it entirely through **environment variables** — no Docker, no local database, no separate worker required.

- **Frontend + API on Vercel** — React/Vite static frontend + Express API as a serverless function (`api/[...route].js`)
- **Database** — hosted PostgreSQL (Vercel Marketplace → Neon/Prisma, Supabase, etc.)
- **AI** — DeepSeek for all analysis (via the OpenAI-compatible SDK) + OpenAI for image generation; ids from env (`DEEPSEEK_MODEL`, `OPENAI_IMAGE_MODEL`)
- **YouTube** — Google OAuth 2.0, Data API v3, Analytics API
- **Redis is optional** — without it, work runs inline and caching is disabled
- **Email is optional** — without Resend, accounts activate immediately

> The analysis model is provided by **DeepSeek** and the image model by **OpenAI**. Both are configured only through env vars (`DEEPSEEK_API_KEY`, `DEEPSEEK_MODEL`, `OPENAI_API_KEY`, `OPENAI_IMAGE_MODEL`). Run `npm run ai:verify` to validate them.

---

## 1. What you need (all configured as env vars)

| Service | Required | Where to get it |
|---|---|---|
| PostgreSQL | ✅ | Vercel → Storage/Marketplace → Neon (or Supabase). Copy its connection string. |
| DeepSeek API key (analysis) | ✅ | <https://platform.deepseek.com> |
| OpenAI API key (image generation) | ✅ | <https://platform.openai.com> |
| Google OAuth client | ✅ | Google Cloud Console (enable YouTube Data API v3 + YouTube Analytics API) |
| Resend | optional | Enables email verification / password reset. Without it, signups auto-activate. |
| Redis (Upstash) | optional | Adds a real background worker for large channels. |

The only **required** environment variables are:

```
DATABASE_URL
DEEPSEEK_API_KEY
DEEPSEEK_MODEL
OPENAI_API_KEY
OPENAI_IMAGE_MODEL
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
SESSION_SECRET
JWT_SECRET
ENCRYPTION_KEY
```

Everything else is optional (URLs auto-derive from Vercel, Redis/email/competitor key are extra).

---

## 2. Deploy to Vercel

### 2.1 Push the repo

Push this repository to GitHub/GitLab.

### 2.2 Import into Vercel

- **New Project** → import the repo.
- Framework preset: **Other** (a `vercel.json` is included).
- Build command / output are already set by `vercel.json`:
  - Build: `npm run vercel-build` (builds API + applies DB migrations + seeds plans + builds frontend)
  - Output: `frontend/dist`
- Vercel installs with `npm install` (workspaces are supported).

### 2.3 Add a database

In Vercel, open **Storage → Create Database → Neon** (or add Supabase/Neon from the Marketplace). Vercel injects `DATABASE_URL` automatically, or paste it manually.

For serverless Postgres, use the pooled connection string where available, e.g.:

```
postgresql://user:pass@host/db?sslmode=require&pgbouncer=true&connection_limit=1
```

If your provider gives you a separate unpooled URL, also set `DIRECT_URL` — it is used only for migrations. Otherwise migrations use `DATABASE_URL`.

> Migrations run automatically during the Vercel build (`prisma migrate deploy`) and default plans are seeded. You do not run anything by hand.

### 2.4 Add environment variables

Vercel → Project → **Settings → Environment Variables** (apply to Production + Preview). See `.env.example` for the annotated list.

Generate the three secrets:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # SESSION_SECRET
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # JWT_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # ENCRYPTION_KEY
```

Set the OpenAI model ids after verifying them (next step).

### 2.5 Verify your AI configuration

Locally (one time), with `DEEPSEEK_API_KEY` and `OPENAI_API_KEY` in `backend/.env` or the shell:

```bash
npm --workspace backend run ai:verify
```

This lists available models, tests a DeepSeek JSON call (`deepseek-chat` by default), and checks your OpenAI image model (`gpt-image-1` by default). Put the ids in `DEEPSEEK_MODEL` and `OPENAI_IMAGE_MODEL` in Vercel.

### 2.6 Google OAuth redirect

In **Google Cloud Console → Credentials → your OAuth client**, add the authorized redirect URI:

```
https://YOUR-VERCEL-DOMAIN/api/youtube/oauth/callback
```

Leave `GOOGLE_REDIRECT_URI` blank in Vercel — it is derived automatically from the deployment URL. (If you use a custom domain, set `APP_URL`, `FRONTEND_URL`, and `BACKEND_URL` to that domain and set `GOOGLE_REDIRECT_URI` explicitly.)

While the OAuth consent screen is in "Testing", add your Google account as a test user.

### 2.7 Redeploy

Save env vars and redeploy. On build, TubeIQ:
1. builds the API (`prisma generate` + TypeScript),
2. applies migrations and seeds the FREE/PRO/BUSINESS plans,
3. builds the frontend.

Open your Vercel URL → **Sign up** → connect YouTube.

### 2.8 Make yourself admin

Set `ADMIN_EMAIL` to the email you will register with. That account becomes `ADMIN` on signup.

---

## 3. How it runs on Vercel (what's automatic)

| Concern | Behavior |
|---|---|
| API | `api/[...route].js` exports the Express app; all `/api/*` requests hit it. |
| URLs | `APP_URL`, `BACKEND_URL`, `GOOGLE_REDIRECT_URI` derive from `VERCEL_URL`/`VERCEL_PROJECT_PRODUCTION_URL`. |
| Database | Migrations + plan seed run in the build. |
| Redis | If `REDIS_URL` is unset, queueing is skipped. Channel sync and thumbnail generation run inline within the request. |
| Email | If `RESEND_API_KEY` is unset, accounts auto-activate (no verification step). Set Resend to enable codes. |
| Cookies | HTTP-only, SameSite=Lax, Secure; same-origin API so no CORS setup needed. |
| Thumbnails | Stored in the DB and streamed via `/api/thumbnails/:id/image` (avoids large JSON payloads). |

### Serverless limits to know

- **Function duration:** `vercel.json` sets `maxDuration: 60`. AI/image/analysis requests that exceed your plan's limit will be cut off. On Hobby, long image generations may need the Pro plan (or Fluid Compute).
- **Channel sync:** for very large channels, a 60s window may not be enough. Add `REDIS_URL` and run the worker service (below) for heavy libraries.
- **Connections:** use a pooled Postgres URL and `connection_limit=1` for serverless.

### Optional: background worker (only if you add Redis)

If you set `REDIS_URL`, deploy the worker as a separate long-running Node service (Render/Railway/Fly):

```
Build: npm install && npm --workspace backend run build
Start: npm --workspace backend run worker:prod
Env:   same as the Vercel project (especially DATABASE_URL, OPENAI_*, REDIS_URL)
```

Without this, everything still works inline.

---

## 3.1 Payments & credits (BenixPay)

TubeIQ ships with three plans — **Free $0**, **Pro $5/month**, **Business $14/month** — and
purchasable AI credits. All paid items are sold through **BenixPay**.

Default credit economics (adjustable by the admin):

- **20 credits per $1** (1 credit ≈ $0.05), capped at 25 credits/$1 so API costs stay below revenue.
- Minimum credit purchase **$0.50**; thumbnail generation costs **4 credits** ($0.20).
- Plan allowances: Free 15, Pro 80, Business 240 credits/month; purchased credits never expire.

Configure it in **Admin → Payments** (no redeploy needed):

| Field | Value |
|---|---|
| BenixPay base URL | `https://benix.space` |
| API secret key | your `bp_live_sec_...` key from BenixPay |
| Webhook signing secret | the webhook secret from BenixPay |
| Webhook URL (add in BenixPay) | `https://your-domain/api/billing/webhook/benixpay` |
| Currency / USD→RWF rate | `RWF` / e.g. `1400` |
| Credits per $1 | `20` (max `25`) |
| Min / max purchase | `$0.50` / `$500` |

Security: credentials are stored encrypted in the database and never sent to the browser;
checkout amounts and credits are computed server-side; webhooks are verified with a timing-safe
HMAC-SHA256 check over the raw body using `X-BenixPay-Signature`, and order fulfillment is
idempotent. Env fallbacks (`BENIXPAY_SECRET_KEY`, `BENIXPAY_WEBHOOK_SECRET`, etc.) are supported
but the admin panel takes precedence.

---

## 4. Local development (optional)

You don't need local Postgres — set `DATABASE_URL` to your hosted database.

```bash
npm install
cp .env.example backend/.env         # add DATABASE_URL + OpenAI + Google + secrets
npm run dev                          # API :4000 + web :5173 (Vite proxies /api)
```

The Vite dev server proxies `/api` to `http://localhost:4000`, and the frontend calls same-origin `/api`, exactly like production.

Apply schema locally if needed (the Vercel build does this automatically):

```bash
npm run db:deploy
npm run db:seed
```

---

## 5. Environment variables reference

See `.env.example` for the annotated, copy-paste list. Summary:

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | ✅ | Hosted Postgres connection string |
| `DIRECT_URL` | optional | Unpooled URL for migrations only |
| `OPENAI_API_KEY` | ✅ | Image generation only |
| `OPENAI_IMAGE_MODEL` | ✅ | Image model id (e.g. `gpt-image-1`) |
| `DEEPSEEK_API_KEY` | ✅ | Text/analysis provider |
| `DEEPSEEK_MODEL` | ✅ | e.g. `deepseek-chat` |
| `DEEPSEEK_BASE_URL` | auto | Defaults to `https://api.deepseek.com` |
| `AI_TEXT_PROVIDER` | auto | `deepseek` (default) or `openai` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | ✅ | OAuth client |
| `GOOGLE_REDIRECT_URI` | auto | Derived from deployment URL |
| `SESSION_SECRET` / `JWT_SECRET` / `ENCRYPTION_KEY` | ✅ | Secrets (see generation commands) |
| `RESEND_API_KEY` / `EMAIL_FROM` | optional | Enables email verification |
| `YOUTUBE_API_KEY` | optional | Public competitor lookups |
| `REDIS_URL` | optional | Enables background worker |
| `APP_URL` / `FRONTEND_URL` / `BACKEND_URL` | auto | Derived from Vercel |
| `SITE_URL` | optional | Public origin used for `robots.txt` / `sitemap.xml` (defaults to the Vercel production URL) |
| `ADMIN_EMAIL` | optional | Auto-promote admin |
| `NODE_ENV` | auto | Vercel sets production |

---

## 6. API overview

| Module | Endpoints |
|---|---|
| Auth | `POST /api/auth/register`, `/verify-email`, `/login`, `/logout`, `/forgot-password`, `/reset-password`, `GET /me`, sessions |
| YouTube OAuth | `GET /api/youtube/oauth/start`, `/oauth/callback`, `/connections` |
| Channels | `GET /api/channels`, `/:id`, `POST /:id/sync`, `GET /:id/health`, `GET /:id/audit`, `PATCH /:id/settings`, `POST /:id/analyze` |
| Videos | `GET /api/videos`, `/:id`, `POST /:id/analyze`, `POST /:id/apply`, `PATCH /:id/status` (visibility/schedule), `DELETE /:id`, `GET /:id/comments`, `POST /:id/comments/:commentId/reply-suggestions`, `POST /:id/comments/:commentId/reply` |
| AI | `/api/ai/titles`, `/description`, `/description-score`, `/keywords`, `/thumbnail-concept`, `/thumbnail-analysis`, `/content-ideas`, `/content-calendar`, `/channel-report`, `/performance-changes`, `/content-audit` |
| Thumbnails | `POST /api/thumbnails/generate`, `GET /:id`, `GET /:id/image`, `POST /:id/apply` |
| Optimization | `GET /api/optimization`, `POST /:id/apply`, `POST /:id/dismiss`, `GET /history`, `POST /history/:id/rollback` |
| Analytics | `GET /api/analytics/channel/:id?range=7|28|90|365` |
| Competitors | `GET/POST /api/competitors`, `POST /:id/analyze`, `DELETE /:id` |
| Content | `GET /api/content/ideas`, `PATCH /ideas/:id`, `GET /calendars` |
| Billing | `GET /api/billing/plans`, `/subscription`, `POST /change-plan` |
| Admin | `/api/admin/stats`, `/users`, `/plans`, `/ai-usage`, `/jobs`, `/audit`, `/tickets` |

All AI calls are server-side, schema-validated, rate-limited, credit-checked, and usage/cost-tracked.

---

## 7. Security

- OAuth tokens encrypted with AES-256-GCM (`ENCRYPTION_KEY`).
- Sessions: only SHA-256 hashes stored; HTTP-only, Secure, SameSite=Lax cookies.
- CSRF hardening via `SameSite` + required `x-requested-with` header on writes.
- Passwords hashed with bcrypt (cost 12).
- Strict per-user data scoping and audit logs.
- Every YouTube write requires explicit approval and is recorded for rollback.
- Strict security headers: Content-Security-Policy, HSTS, X-Frame-Options, `nosniff`,
  Referrer-Policy, Permissions-Policy and COOP (both in `vercel.json` and Helmet).
- API and private routes are excluded from search indexes (`X-Robots-Tag`, `robots.txt` and
  per-page `noindex` metadata).

---

## 7.1 SEO & Google discoverability

- Public pages are indexable at `/`, `/about`, `/privacy`, `/terms` and `/disclaimer`;
  signed-in users are redirected from `/` to `/dashboard`.
- `frontend/scripts/generate-seo.mjs` writes `robots.txt` and `sitemap.xml` into the build
  output using `SITE_URL` (falls back to the Vercel production URL). Set `SITE_URL` when using
  a custom domain.
- Rich metadata lives in `frontend/index.html` and `frontend/src/lib/seo.ts`: titles,
  descriptions, keywords (including vidIQ / TubeBuddy alternatives), canonical URLs, Open
  Graph/Twitter cards and JSON-LD structured data (WebSite, Organization, SoftwareApplication,
  FAQPage).
- Brand assets (`og-image.png`, app icons, `site.webmanifest`) are generated by
  `npm --workspace frontend run brand:generate`.
- After deploying, add the domain to **Google Search Console** and submit
  `https://YOUR-DOMAIN/sitemap.xml`. Add the Search Console verification meta tag to
  `frontend/index.html` if you use the HTML-tag verification method.

---

---

## 8. Troubleshooting

| Symptom | Fix |
|---|---|
| `tsc: command not found` during build | Vercel omitted devDependencies. `vercel.json` forces `npm install --include=dev`; redeploy. |
| Vercel shows a "Docker" build | Set the project's **Framework Preset = Other** and **Root Directory = repo root**. This repo has no Dockerfile. |
| Build fails with `DATABASE_URL is not set` | Add `DATABASE_URL` to Vercel env (all environments). |
| Build fails applying migrations | Check the DB is reachable; if pooled, set `DIRECT_URL` to the unpooled URL. |
| `OPENAI_MODEL` is not configured | Only when `AI_TEXT_PROVIDER=openai`; set it or use DeepSeek. |
| AI requests time out | Increase plan/`maxDuration`; long image generation needs Pro/Fluid Compute. |
| `redirect_uri_mismatch` | Add `https://YOUR-DOMAIN/api/youtube/oauth/callback` to Google Console. |
| Redirect loops / cookies not set | Use your production/custom domain consistently; set `APP_URL`/`FRONTEND_URL` if using a custom domain. |
| Sync stops early on a huge channel | Add `REDIS_URL` + the worker service. |

---

## 9. Scripts

```bash
npm run dev            # local API + web
npm run build          # backend + frontend build
npm run vercel-build   # what Vercel runs (build + migrate + seed + frontend)
npm run db:deploy      # apply migrations
npm run db:seed        # seed plans
npm run ai:verify      # list + validate OpenAI model ids
npm --workspace backend test
```

---

## 10. License

Proprietary — © TubeIQ. All rights reserved.
