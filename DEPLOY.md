# Deploying AL-Sadie Store on Vercel

This app uses **Next.js 16 (App Router) + React 19 + TypeScript**, the native **MongoDB** driver (`mongodb`), **Cloudinary** signed uploads, and optional server-side **Google Gemini** (`@google/genai`).

---

## 1. MongoDB Atlas Setup

1. Create or open your cluster in [MongoDB Atlas](https://cloud.mongodb.com).
2. Go to **Database Access** and ensure a user with **Read and write to any database** exists.
3. Go to **Network Access -> Add IP Address** and allow **`0.0.0.0/0`** (required because Vercel serverless functions use dynamic outbound IPs).
4. Go to **Database -> Connect -> Drivers (Node.js)**, copy your `mongodb+srv://...` URI, insert the password, and use it as `MONGODB_URI`.
5. Set `MONGODB_DB_NAME` (for example `alsadie` for production, or a separate database name such as `alsadie_preview` for Preview testing).

---

## 2. Cloudinary Setup

1. Sign in to [Cloudinary](https://cloudinary.com) and open **Dashboard -> Programmable Media**.
2. Copy **Cloud Name** into both `CLOUDINARY_CLOUD_NAME` and `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`.
3. Copy **API Key** into `CLOUDINARY_API_KEY`.
4. Copy **API Secret** into `CLOUDINARY_API_SECRET`.
   - Public catalog & banner photos upload directly from the browser using signed requests (`type: upload`).
   - Customer CNIC documents & payment screenshots upload privately with `type: authenticated` and are served only via short-lived server-signed URLs (`/api/me/media` and `/api/admin/media`).

---

## 3. Google AI Studio Setup (Optional)

1. Visit [aistudio.google.com](https://aistudio.google.com) -> **Get API key**.
2. Set `AI_ENABLED=true`, `AI_PROVIDER=gemini`, and paste the key into `GEMINI_API_KEY` (never expose it with `NEXT_PUBLIC_`).
3. Leave `AI_ENABLED=false` (or use the owner **Turn Off AI** toggle in Admin Settings) if you want zero AI API calls.

---

## 4. Environment Variables on Vercel

Add variables under **Vercel -> Project -> Settings -> Environment Variables** (select **Preview** and **Production** as needed).  
**Do NOT add `NODE_ENV`** — Next.js and Vercel manage `NODE_ENV` automatically (`development` locally, `production` on builds/deployments). Overriding `NODE_ENV` manually can break builds or static generation.

If `NEXT_PUBLIC_SITE_URL` is not set, `src/lib/env.ts` automatically resolves the live origin from **`VERCEL_PROJECT_PRODUCTION_URL`** (Production) or **`VERCEL_URL`** (Preview).

| Variable | Scope | Notes |
| --- | --- | --- |
| `MONGODB_URI` | Preview, Production | Atlas connection string |
| `MONGODB_DB_NAME` | Preview, Production | Use a separate DB name for Preview vs Production |
| `JWT_SECRET` | Preview, Production | Random 64+ hex chars (`openssl rand -hex 32`) |
| `CRON_SECRET` | Preview, Production | Random 32+ hex chars; authenticates `/api/cron/daily` |
| `ADMIN_PHONE` | Preview, Production | Owner mobile login (e.g. `03xxxxxxxxx`) |
| `ADMIN_PASSWORD` | Preview, Production | Strong unique password (never reuse defaults) |
| `CLOUDINARY_CLOUD_NAME` | Preview, Production | Cloudinary Cloud Name |
| `CLOUDINARY_API_KEY` | Preview, Production | Cloudinary API Key |
| `CLOUDINARY_API_SECRET` | Preview, Production | Cloudinary API Secret |
| `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` | Preview, Production | Same Cloud Name |
| `NEXT_PUBLIC_SITE_URL` | Production (Optional) | Auto-derived from Vercel system URLs if omitted |
| `NEXT_PUBLIC_SHOP_NAME` | Preview, Production | `AL-Sadie` |
| `NEXT_PUBLIC_SHOP_PHONE` | Preview, Production | Showroom phone number |
| `NEXT_PUBLIC_SHOP_WHATSAPP` | Preview, Production | Showroom WhatsApp number (digits only) |
| `NEXT_PUBLIC_SHOP_ADDRESS` | Preview, Production | Showroom address |
| `NEXT_PUBLIC_MAPS_LINK` | Preview, Production | Google Maps URL |
| `AI_ENABLED` | Preview, Production | `true` or `false` |
| `AI_PROVIDER` | Preview, Production | `gemini` |
| `GEMINI_API_KEY` | Preview, Production | Required only when `AI_ENABLED=true` |
| `AI_MODEL_FAST` | Optional | Fast text model override |
| `AI_MODEL_VISION` | Optional | Vision/PDF model override |

---

## 5. Deploy a Preview from `nextjs-migration` Branch

1. Push your `nextjs-migration` branch to GitHub:
   ```bash
   git push origin nextjs-migration
   ```
2. In **Vercel -> Add New -> Project**, select your repository:
   - **Framework Preset:** `Next.js` (auto-detected)
   - **Build Command:** `npm run build` (default)
   - **Install Command:** `npm install` (no `--legacy-peer-deps` needed)
   - **Output Directory:** leave default (`.next`, auto-handled by Next.js preset)
3. Enter all Preview environment variables (Section 4) and deploy, or push a commit to `nextjs-migration` — Vercel automatically creates a **Preview Deployment** (`https://<project>-git-nextjs-migration-...vercel.app`).
4. Verify the Preview deployment before touching Production:
   - `GET /api/health` -> HTTP `200` and `{ "success": true, "db": "connected" }`.
   - Owner login at `/account` -> access `/admin`.
   - Test a banner/product upload via Admin (`res.cloudinary.com` loads properly under CSP) and test `GET /api/cron/daily` with `Authorization: Bearer <CRON_SECRET>`.

---

## 6. Promote Preview to Production & Instant Rollback

### Promote to Production
1. Merge `nextjs-migration` into your production branch (e.g., `main`), **or**
2. In **Vercel -> Project -> Deployments**, open the verified `nextjs-migration` Preview deployment menu (`...`) and click **Promote to Production** (ensure Production environment variables & production `MONGODB_DB_NAME` are configured first!).

### Roll Back Immediately
1. Open **Vercel -> Project -> Deployments**.
2. Locate the last healthy **Production** deployment.
3. Click **`...` -> Instant Rollback** (or **Promote to Production**). Vercel switches production traffic back immediately without rebuilding.

---

## 7. Vercel Hobby Cron Configuration & Limits

`vercel.json` schedules one daily cron job:
- **Path:** `/api/cron/daily`
- **Schedule:** `0 4 * * *` (04:00 UTC daily = 09:00 AM PKT)
- **Authentication:** `src/app/api/cron/daily/route.ts` verifies `Authorization: Bearer <CRON_SECRET>` using `crypto.timingSafeEqual` and rejects any unauthorized caller with HTTP `401`.

**Official Vercel Hobby Plan Cron Limits:**
- **Once per day max:** Every cron job on the Hobby plan may run at most **once per day**. Sub-daily cron schedules (e.g. hourly `0 * * * *` or every 30 minutes) fail Vercel deployment validation.
- **Timing precision:** Hobby cron triggers are not exact-minute guaranteed — they execute anywhere within the scheduled hour window (e.g. `04:00`–`04:59` UTC).
- **Project limit:** Up to 100 cron jobs per project, each restricted to once-daily execution. Upgrade to Vercel Pro if sub-daily scheduling or exact-minute timing is required.

---

## 8. Pre-Launch Checklist

- [ ] **Rotate all keys:** Generate brand-new Production `JWT_SECRET`, `CRON_SECRET`, `CLOUDINARY_API_SECRET` (if exposed during dev), and `GEMINI_API_KEY`.
- [ ] **Strong `ADMIN_PASSWORD`:** Set a unique, high-entropy password in Vercel Production env vars (never reuse dev credentials).
- [ ] **Clean sample data:** Remove test products and test/demo customers from your Production MongoDB database before launch.
- [ ] **AI limits & switch:** Confirm `dailyLimitPerUser`, `dailyGlobalCap`, and `monthlyCostAlertUsd` in **Admin -> Shop Settings** (or disable AI completely with `AI_ENABLED=false` / the owner kill-switch).
- [ ] **Backup & CSV export:** Verify MongoDB Atlas backup snapshot schedule and test Admin **CSV exports** (Accounts, Payments, Applications).
- [ ] **Vercel Hobby compliance:** Confirm `vercel.json` only has daily (`0 4 * * *`) cron frequency, and `CRON_SECRET` is configured in Production.
