# Prompt2Plan

Prompt2Plan is an adaptive, constraint-aware AI learning and planning platform built around the loop:
**Plan → Learn → Practise → Recall → Evaluate → Adapt.**

- **Live Frontend:** https://prompt2plan.vercel.app
- **Live Backend API:** https://prompt2plan-api.vercel.app

---

## Features

- **AI Goal Analysis & Curriculum Generation:** Analyzes learning goals and constraints using Google Gemini (`@google/genai`) to generate structured modules, chapters, and tasks.
- **Deterministic Constraint-Aware Scheduler:** Schedules tasks across available days while respecting daily workload limits, unavailable days, prerequisite ordering, and deadline feasibility.
- **Task → Chapter → Module Assessments:** Automatically triggers conceptual assessments on task, chapter, and module completion (skipping setup tasks), supports pause/resume position persistence, scoring, and retakes.
- **Spaced Repetition & Memory Engine:** Tracks learned topics, calculates adaptive revision intervals based on recall performance, caps daily backlog when rescheduling missed revisions, supports interleaved topic selection, and evaluates Feynman-style explanations.
- **Adaptive Replanning:** Re-optimizes remaining tasks when schedules slip or constraints change.
- **Multi-Plan Management & Progress Analytics:** Overview, Plans, Progress (with Recharts visualizations), Memory, and Settings pages, plus PDF plan export.
- **Authentication & Persistence:** Supabase Auth (JWT Bearer verification) and PostgreSQL persistence with Row-Level Security (with a local `JsonPlanStore` fallback when Supabase is not configured).

---

## Tech Stack

- **Frontend:** React 19, Vite 7, React Router 7, Recharts, `@supabase/supabase-js`, custom CSS
- **Backend:** Node.js (ES Modules), Express 5, Zod, `@google/genai`, `@supabase/supabase-js`
- **Database & Auth:** Supabase (PostgreSQL + RLS + Auth)
- **Deployment:** Vercel (separate frontend SPA and backend serverless API deployments)

---

## Project Structure

```text
prompt2plan/
├── backend/
│   ├── api/                # Vercel serverless entry point
│   ├── src/
│   │   ├── middleware/     # Supabase JWT auth middleware
│   │   ├── schemas/        # Zod request/response schemas
│   │   ├── services/       # AI provider, scheduler, assessment, memory & replan engines, stores
│   │   └── app.js          # Express app & API routes
│   ├── tests/              # Node test runner unit & API integration tests
│   ├── server.js           # Local Express server entry point
│   └── vercel.json         # Vercel serverless routing config
├── frontend/
│   ├── src/
│   │   ├── components/     # AuthGate, GoalBuilder, AssessmentModal, Layout
│   │   ├── pages/          # OverviewPage, PlansPage, ProgressPage, MemoryPage, SettingsPage
│   │   ├── services/       # API client, Supabase client, memory & storage helpers
│   │   └── utils/          # PDF export utility
│   ├── vite.config.js      # Vite config with /api proxy to localhost:5000
│   └── vercel.json         # Vercel SPA rewrite config
└── supabase/
    └── schema.sql          # Supabase tables and RLS policies
```

---

## Local Setup & Run

### 1. Supabase Setup
1. Create a Supabase project.
2. Open the **SQL Editor** in the Supabase Dashboard and run `supabase/schema.sql`.

### 2. Backend
```bash
cd prompt2plan/backend
npm install
```
Create `prompt2plan/backend/.env`:
```env
PORT=5000
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
```
Start the backend:
```bash
npm run dev
```
The API will run at `http://localhost:5000` (health check: `GET /api/health`).

### 3. Frontend
```bash
cd prompt2plan/frontend
npm install
```
Create `prompt2plan/frontend/.env`:
```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
# Optional locally (Vite proxies /api to localhost:5000); required in production:
# VITE_API_URL=https://your-backend-url.vercel.app
```
Start the frontend:
```bash
npm run dev
```
Open `http://localhost:5173`.

---

## Testing & Build

Run backend unit and integration tests:
```bash
cd prompt2plan/backend
npm test
```

Build the frontend for production:
```bash
cd prompt2plan/frontend
npm run build
```

---

## Deployment (Vercel)

Both `frontend/` and `backend/` include `vercel.json` for Vercel deployment:
- **Backend (`prompt2plan-api`):** Configure `GEMINI_API_KEY`, `GEMINI_MODEL`, `SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY` in Vercel Environment Variables, then run `vercel --prod` from `prompt2plan/backend`.
- **Frontend (`prompt2plan`):** Configure `VITE_API_URL`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY` in Vercel Environment Variables, then run `vercel --prod` from `prompt2plan/frontend`.
- **Supabase Auth Redirects:** Add your deployed frontend URL to **Authentication → URL Configuration** in the Supabase Dashboard.

---

## API Endpoints

All endpoints except `GET /api/health` require a valid Supabase Bearer JWT when Supabase Auth is enabled:

- **System & Migration:** `GET /api/health`, `POST /api/migrate-local`
- **Planning & Scheduling:** `POST /api/analyze-goal`, `POST /api/generate-plan`, `POST /api/validate-plan`, `POST /api/replan`
- **Plans & Progress:** `GET /api/plans`, `GET /api/plans/:id`, `PATCH /api/plans/:id/constraints`, `PATCH /api/tasks/:taskId/status`, `GET /api/plans/:id/progress`
- **Memory & Spaced Repetition:** `GET /api/plans/:id/memory`, `POST /api/memory/topics`, `GET /api/memory/due`, `POST /api/memory/recall`, `POST /api/memory/answer`, `POST /api/memory/review`, `POST /api/memory/explain`, `POST /api/memory/reschedule-missed`
- **Assessments:** `GET /api/plans/:id/assessments`, `POST /api/assessments/trigger`, `POST /api/assessments/:assessmentId/generate`, `POST /api/assessments/:assessmentId/answer`, `POST /api/assessments/:assessmentId/complete`, `POST /api/assessments/:assessmentId/retake`, `PATCH /api/assessments/:assessmentId/position`

---

## Known Limitations

- **Supabase Free Email Limit:** Built-in Supabase SMTP is rate-limited to 2 emails/hour unless a custom SMTP provider is configured (turning off "Confirm email" in Supabase Auth avoids sign-up bottlenecks).
- **Frontend Testing:** Automated tests cover backend services, auth, scheduler, memory, and API integration; the frontend is verified via `vite build` and manual/live checks rather than an automated UI test suite.
- **Local Single-User Mode:** When Supabase env vars are omitted locally, the backend falls back to `JsonPlanStore` (`backend/data/store.json`); in Vercel production (`VERCEL=1`), Supabase configuration is strictly required.
