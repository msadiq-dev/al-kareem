# AL-Sadie — Electronics, Bikes & Installment Store

Full-stack **Next.js 16 (App Router) + TypeScript** storefront, live installment (kist) calculator, 5-step customer application & verification portal, payment proof ledger, and shop owner Admin Console built for **AL-Sadie** (`Warsak Road, Near Peshawar Public School, Near Prime Hospital, New Ring Road, Peshawar`).

---

## Tech Stack

- **Framework**: Next.js 16 (App Router), React 19, TypeScript, plain responsive CSS (`src/app/globals.css`, mobile-first + RTL Urdu support)
- **Database**: MongoDB Atlas (native `mongodb` driver in `src/lib/db.ts`)
- **Authentication**: HTTP-only `alsadie_session` JWT cookies (`jose`) + salted `scrypt` password hashes + MongoDB login rate limits
- **Validation**: `zod` (environment validation in `src/lib/env.ts` and server request schemas)
- **Media Storage**: Cloudinary signed uploads (`src/lib/cloudinary.ts` via `/api/upload/sign`) with `authenticated` private access for CNICs & payment proofs
- **Advisory AI (Optional)**: Google Gemini (`@google/genai` in `src/lib/ai/ai.ts`, server-side only, disabled unless `AI_ENABLED=true`)
- **Scheduled Overdue Checks**: Vercel Daily Cron (`/api/cron/daily` via `vercel.json`)

---

## Where to Get Your Keys

### 1. MongoDB Atlas (Database)
1. Sign up for a free **M0** cluster at [cloud.mongodb.com](https://cloud.mongodb.com).
2. Under **Database Access**, create a database user with **Read and write to any database** and save its username/password.
3. Under **Network Access**, add `0.0.0.0/0` so Vercel's dynamic serverless IPs and your local machine can connect.
4. Click **Connect -> Drivers -> Node.js**, copy the `mongodb+srv://...` connection string, replace `<password>`, and paste it into `MONGODB_URI`. Set `MONGODB_DB_NAME` (for example `alsadie`).

### 2. Cloudinary (Product Photos, Banners, CNICs & Payment Screenshots)
1. Create a free account at [cloudinary.com](https://cloudinary.com).
2. Open **Dashboard -> Programmable Media**.
3. Copy **Cloud Name** into both `CLOUDINARY_CLOUD_NAME` and `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`.
4. Copy **API Key** into `CLOUDINARY_API_KEY`.
5. Copy **API Secret** into `CLOUDINARY_API_SECRET`.

### 3. Google AI Studio (Optional Advisory AI)
1. Visit [aistudio.google.com](https://aistudio.google.com) and create an API key.
2. Set `AI_ENABLED=true`, `AI_PROVIDER=gemini`, and paste the key into `GEMINI_API_KEY`.
3. Optionally set `AI_MODEL_FAST` and `AI_MODEL_VISION`.
4. Leave `AI_ENABLED=false` to run the entire catalog, calculator, applications, payments, and Admin Console with zero AI calls.

### 4. Generate Strong Secrets
Run this command twice in your terminal to generate distinct random hex keys for `JWT_SECRET` (32+ chars) and `CRON_SECRET` (16+ chars):

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

---

## Environment Variables

Copy `.env.example` to `.env.local` (never commit `.env.local`) and fill in your values.  
**Important:** Do **not** set `NODE_ENV` in `.env.example`, `.env.local`, or Vercel Environment Variables—Next.js (`next dev` / `next build` / `next start`) and Vercel set `NODE_ENV` automatically.

If `NEXT_PUBLIC_SITE_URL` is omitted on Vercel, `src/lib/env.ts` automatically derives the site URL from `VERCEL_PROJECT_PRODUCTION_URL` (Production) or `VERCEL_URL` (Preview).

| Variable | Required | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB Atlas `mongodb+srv://...` connection string (server-only) |
| `MONGODB_DB_NAME` | Yes | Target MongoDB database name (e.g. `alsadie`) |
| `JWT_SECRET` | Yes | Session signing key (>= 32 chars, server-only) |
| `CRON_SECRET` | Yes | Bearer secret (>= 16 chars) checked by `/api/cron/daily` |
| `ADMIN_PHONE` | Yes | Owner login mobile number (10+ digits) |
| `ADMIN_PASSWORD` | Yes | Strong owner password (>= 8 chars, non-default) |
| `CLOUDINARY_CLOUD_NAME` | Yes | Cloudinary Cloud Name |
| `CLOUDINARY_API_KEY` | Yes | Cloudinary API Key |
| `CLOUDINARY_API_SECRET` | Yes | Cloudinary API Secret (server-only) |
| `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` | Yes | Same Cloud Name exposed safely for direct signed browser uploads |
| `NEXT_PUBLIC_SITE_URL` | Recommended | Live HTTPS URL (auto-derived on Vercel from `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL` if unset) |
| `APP_URL` | Optional | Optional server-side origin fallback |
| `NEXT_PUBLIC_SHOP_NAME` | Optional | Initial shop name when DB is empty (`AL-Sadie`) |
| `NEXT_PUBLIC_SHOP_PHONE` | Optional | Initial showroom phone when DB is empty |
| `NEXT_PUBLIC_SHOP_WHATSAPP` | Optional | Initial WhatsApp digits when DB is empty |
| `NEXT_PUBLIC_SHOP_ADDRESS` | Optional | Initial showroom address when DB is empty |
| `NEXT_PUBLIC_MAPS_LINK` | Optional | Initial Google Maps link when DB is empty |
| `AI_ENABLED` | Optional | `true` or `false` |
| `AI_PROVIDER` | Optional | `gemini` |
| `GEMINI_API_KEY` | If `AI_ENABLED=true` | Google AI Studio key (server-only) |
| `AI_MODEL_FAST` | Optional | Text/chat model override |
| `AI_MODEL_VISION` | Optional | Vision/document model override |

---

## Local Commands

```bash
# Clean install (verified without --legacy-peer-deps)
npm install

# Run development server on http://localhost:3000
npm run dev

# Run full verification check (tests + tsc + build, prints PASS/FAIL)
npm run verify

# Individual checks
npm test
npm run lint
npm run build
npm start

# (Optional) Seed starter categories and sample products
npm run seed
```

---

## Deployment

See [`DEPLOY.md`](./DEPLOY.md) for Vercel Preview (`nextjs-migration` branch), Production Promotion, Instant Rollback, Hobby Cron limits, and Pre-Launch verification.
