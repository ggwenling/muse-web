# 个人管理网站 Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the Phase 1 MVP of the personal management website: subscription management, todo, and schedule reminders, as a working full-stack app the user can open and use.

**Architecture:** Monorepo with a Vite + React + TypeScript + Tailwind frontend and an Express + TypeScript backend sharing a `shared` types package. Data persists in PostgreSQL in production; local dev uses the same schema against a local PostgreSQL (apt-installed). The frontend is a single-page app with a dashboard home view; the backend exposes REST endpoints per module.

**Tech Stack:** TypeScript, React 18, Vite, Tailwind CSS, Express, PostgreSQL, Vitest (frontend + backend tests), Docker Compose (production deploy definition only).

**Spec:** `~/workspace/portfolio-project/prd-personal-management-website.md` (PRD v1, Phase 1 scope: modules 1–3; key storage decision: keys stored directly usable, site-level encryption only — applies to Phase 3, not this plan).

## Global Constraints

- Single user only; no auth/accounts system in Phase 1 (one hard-coded user record).
- All money amounts store original currency + amount; monthly totals convert to CNY via frankfurter.app (free, no key); a failed rate fetch must not block the page.
- Renewal dates are stored as dates, never datetimes; reminders fire 3 days before renewal.
- No passwords or secrets are stored anywhere in Phase 1.
- Every module's list view must work with zero records (empty state, not a blank page).
- The app must build and serve from the repo with `npm run dev` (frontend) and `npm run dev` (backend) and pass `npm test` in both packages.

## Review Focus

- A subscription with a renewal date in the past must still show (as overdue), not disappear from the list.
- A todo with no due date must sort after dated todos, not crash the sort.
- Monthly spending totals must not double-count a subscription whose renewal date was edited mid-month.
- The dashboard must still render when the exchange-rate API is unreachable.
- Deleting a subscription must also remove its pending reminders, not leave orphan reminders.

---

### Task 1: Repo scaffold

**Files:**
- Create: `package.json` (workspaces: `apps/web`, `apps/api`, `packages/shared`)
- Create: `apps/web/package.json`, `apps/web/vite.config.ts`, `apps/web/tsconfig.json`, `apps/web/tailwind.config.js`, `apps/web/postcss.config.js`, `apps/web/index.html`, `apps/web/src/main.tsx`, `apps/web/src/App.tsx`, `apps/web/src/index.css`
- Create: `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/src/index.ts`
- Create: `packages/shared/package.json`, `packages/shared/src/types.ts`
- Create: `docker-compose.yml`, `.gitignore`, `README.md`
- Test: `apps/web/src/App.test.tsx`, `apps/api/src/health.test.ts`

**Interfaces:**
- Consumes: PRD v1 Phase 1 scope (modules 1–3).
- Produces: `packages/shared/src/types.ts` exporting `Subscription`, `Todo`, `ReminderEvent` types (exact field names below, used by Tasks 2–4); `GET /api/health` returning `{ "status": "ok" }`.

- [ ] **Step 1: Write the failing tests**
  - `apps/web/src/App.test.tsx`: renders the app shell and asserts the dashboard heading is present.
  - `apps/api/src/health.test.ts`: `GET /api/health` returns `{ "status": "ok" }`.
- [ ] **Step 2: Run tests to verify they fail**

  Run: `npm test` in `apps/web` and `apps/api`
  Expected: FAIL (files do not exist yet)
- [ ] **Step 3: Create the workspace, Vite + React + Tailwind frontend, Express backend, and shared types**

  Shared types (`packages/shared/src/types.ts`):
  ```ts
  export type SubscriptionCategory = 'AI' | '视频' | '音乐' | '云盘' | '工具' | '其他';
  export interface Subscription { id: string; name: string; price: number; currency: string; cycle: '月' | '年'; renewalDate: string; category: SubscriptionCategory; source: string; status: 'active' | 'cancelled'; }
  export interface Todo { id: string; title: string; priority: '高' | '中' | '低'; dueDate: string | null; done: boolean; }
  export interface ReminderEvent { id: string; title: string; date: string; daysBefore: number; source: 'subscription' | 'todo' | 'manual'; sourceId: string | null; }
  ```
  Frontend `App.tsx` renders a nav (订阅 / 待办 / 日程) and a dashboard home view. Backend `index.ts` serves `GET /api/health` and mounts routers (added in later tasks).
- [ ] **Step 4: Run tests to verify they pass**

  Run: `npm test` in `apps/web` and `apps/api`
  Expected: PASS
- [ ] **Step 5: Verify the dev servers start**

  Run: `npm run dev` in `apps/web` (Vite serves) and `apps/api` (Express listens); open the frontend and confirm the dashboard renders.
  Expected: both start without errors.
- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "chore: scaffold monorepo (web + api + shared)"
```

### Task 2: Subscription module (backend + frontend)

**Files:**
- Create: `apps/api/src/db.ts` (PostgreSQL pool; falls back to an in-memory store when `DATABASE_URL` is unset, so local dev works without a database)
- Create: `apps/api/src/routes/subscriptions.ts`
- Create: `apps/web/src/pages/Subscriptions.tsx`, `apps/web/src/components/SubscriptionForm.tsx`
- Modify: `apps/api/src/index.ts` (mount `/api/subscriptions`)
- Modify: `apps/web/src/App.tsx` (add 订阅 route)
- Test: `apps/api/src/routes/subscriptions.test.ts`, `apps/web/src/pages/Subscriptions.test.tsx`

**Interfaces:**
- Consumes: `Subscription` type from Task 1; `db.ts` pool.
- Produces: REST `GET/POST/PUT/DELETE /api/subscriptions`; `GET /api/subscriptions/monthly-total` returning `{ totalCNY: number; byCategory: Record<string, number>; rateDate: string }`.

- [ ] **Step 1: Write the failing tests**
  - `subscriptions.test.ts`: creating a subscription returns it with an id; listing returns created items; updating the renewal date persists; deleting removes it; a renewal date in the past still appears in the list (as overdue); editing a subscription's renewal date mid-month does not change the monthly total (no double-count).
  - `Subscriptions.test.tsx`: the page renders the list and the add form; submitting the form adds a row.
- [ ] **Step 2: Run tests to verify they fail**

  Run: `npm test` in `apps/api` and `apps/web`
  Expected: FAIL (routes/components do not exist yet)
- [ ] **Step 3: Implement `db.ts`, the subscriptions router, and the page + form**

  Router implements full CRUD on the `subscriptions` table (columns matching the `Subscription` type) plus `GET /api/subscriptions/monthly-total`, which sums monthly-equivalent prices (yearly price / 12) and converts each currency to CNY via frankfurter.app, caching the rate for the day and falling back to the last cached rate when the fetch fails. The form collects name, price, currency, cycle, renewal date, category, source. The list shows renewal date and a badge for overdue (renewal date < today) and due-soon (within 3 days).
- [ ] **Step 4: Run tests to verify they pass**

  Run: `npm test` in `apps/api` and `apps/web`
  Expected: PASS
- [ ] **Step 5: Verify in the browser**

  Run both dev servers; add a subscription, edit its renewal date to yesterday, confirm it still shows with an overdue badge; check the monthly total renders.
  Expected: all behave as above.
- [ ] **Step 6: Commit**

```bash
git add apps/api/src/db.ts apps/api/src/routes/subscriptions.ts apps/api/src/routes/subscriptions.test.ts apps/web/src/pages/Subscriptions.tsx apps/web/src/components/SubscriptionForm.tsx apps/web/src/pages/Subscriptions.test.tsx apps/api/src/index.ts apps/web/src/App.tsx
git commit -m "feat: subscription module (CRUD, monthly total, overdue badge)"
```

### Task 3: Todo module

**Files:**
- Create: `apps/api/src/routes/todos.ts`
- Create: `apps/web/src/pages/Todos.tsx`
- Modify: `apps/api/src/index.ts` (mount `/api/todos`)
- Modify: `apps/web/src/App.tsx` (add 待办 route)
- Test: `apps/api/src/routes/todos.test.ts`, `apps/web/src/pages/Todos.test.tsx`

**Interfaces:**
- Consumes: `Todo` type from Task 1; `db.ts` from Task 2.
- Produces: REST `GET/POST/PUT/DELETE /api/todos`; `PATCH /api/todos/:id/toggle` flipping `done`.

- [ ] **Step 1: Write the failing tests**
  - `todos.test.ts`: create/list/update/delete work; toggling flips `done`; a todo with no due date lists after dated todos.
  - `Todos.test.tsx`: the page renders the list and add input; checking an item marks it done.
- [ ] **Step 2: Run tests to verify they fail**

  Run: `npm test` in `apps/api` and `apps/web`
  Expected: FAIL
- [ ] **Step 3: Implement the todos router and page**

  Router implements CRUD on the `todos` table plus the toggle endpoint. List ordering: incomplete first, then by due date ascending with nulls last, then by priority （高 > 中 > 低）. The page has an add input, a checkbox per row, and a filter (全部 / 未完成 / 已完成）.
- [ ] **Step 4: Run tests to verify they pass**

  Run: `npm test` in `apps/api` and `apps/web`
  Expected: PASS
- [ ] **Step 5: Verify in the browser**

  Add a todo with no due date and one with tomorrow's date; confirm the undated one sorts after the dated one; toggle one done and confirm it moves to the done section.
  Expected: as above.
- [ ] **Step 6: Commit**

```bash
git add apps/api/src/routes/todos.ts apps/api/src/routes/todos.test.ts apps/web/src/pages/Todos.tsx apps/web/src/pages/Todos.test.tsx apps/api/src/index.ts apps/web/src/App.tsx
git commit -m "feat: todo module (CRUD, toggle, due-date sort)"
```

### Task 4: Schedule reminders + dashboard

**Files:**
- Create: `apps/api/src/routes/reminders.ts`
- Create: `apps/api/src/jobs/reminder-scan.ts` (derives reminders from subscriptions: one per active subscription, 3 days before renewal; deletes the reminder when its subscription is deleted)
- Create: `apps/web/src/pages/Schedule.tsx`, `apps/web/src/pages/Dashboard.tsx`
- Modify: `apps/api/src/index.ts` (mount `/api/reminders`; run the scan on startup and every hour)
- Modify: `apps/web/src/App.tsx` (add 日程 route; make Dashboard the home route)
- Test: `apps/api/src/routes/reminders.test.ts`, `apps/api/src/jobs/reminder-scan.test.ts`, `apps/web/src/pages/Dashboard.test.tsx`

**Interfaces:**
- Consumes: `ReminderEvent` type from Task 1; subscriptions data from Task 2; todos data from Task 3.
- Produces: REST `GET/POST/DELETE /api/reminders`; dashboard data `GET /api/dashboard` returning `{ todayTodos: Todo[]; upcoming: ReminderEvent[]; monthlyTotalCNY: number }`.

- [ ] **Step 1: Write the failing tests**
  - `reminders.test.ts`: manual reminder CRUD works.
  - `reminder-scan.test.ts`: a subscription renewing in 3 days yields a reminder; deleting the subscription removes its reminder; a cancelled subscription yields no reminder.
  - `Dashboard.test.tsx`: the dashboard renders today's todos, upcoming reminders, and the monthly total; it still renders when the rate fetch fails (mock the fetch to reject).
- [ ] **Step 2: Run tests to verify they fail**

  Run: `npm test` in `apps/api` and `apps/web`
  Expected: FAIL
- [ ] **Step 3: Implement the reminders router, the scan job, the schedule page, and the dashboard**

  The scan derives one reminder per active subscription at renewal minus 3 days and upserts it; on subscription delete, its reminders are deleted. `GET /api/dashboard` returns today's incomplete todos, reminders due within 7 days, and the monthly total (reusing Task 2's computation). The dashboard shows those three blocks plus a countdown strip (days until each upcoming renewal).
- [ ] **Step 4: Run tests to verify they pass**

  Run: `npm test` in `apps/api` and `apps/web`
  Expected: PASS
- [ ] **Step 5: Verify in the browser**

  Add a subscription renewing in 3 days; confirm a reminder appears on the dashboard and schedule page; delete the subscription and confirm its reminder disappears; block the rate API (offline) and confirm the dashboard still renders with the last cached total.
  Expected: as above.
- [ ] **Step 6: Commit**

```bash
git add apps/api/src/routes/reminders.ts apps/api/src/jobs/reminder-scan.ts apps/api/src/routes/reminders.test.ts apps/api/src/jobs/reminder-scan.test.ts apps/web/src/pages/Schedule.tsx apps/web/src/pages/Dashboard.tsx apps/web/src/pages/Dashboard.test.tsx apps/api/src/index.ts apps/web/src/App.tsx
git commit -m "feat: schedule reminders + dashboard"
```

### Task 5: Full verification + README

**Files:**
- Modify: `README.md` (how to run, how to deploy, what Phase 1 covers)
- Test: run the full suite in both packages.

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces: a verified Phase 1 build and a README a stranger can follow.

- [ ] **Step 1: Run the full test suites**

  Run: `npm test` in `apps/web` and `apps/api`
  Expected: all PASS
- [ ] **Step 2: Run a production build of both packages**

  Run: `npm run build` in `apps/web` and `apps/api`
  Expected: both build without errors.
- [ ] **Step 3: Smoke-test the running app end to end**

  Start both dev servers; add one subscription, one todo, one manual reminder; confirm all three appear on the dashboard; confirm the monthly total shows.
  Expected: all visible and consistent.
- [ ] **Step 4: Update the README with run/deploy instructions and the Phase 1 scope**
- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "docs: phase 1 verification + README"
```
