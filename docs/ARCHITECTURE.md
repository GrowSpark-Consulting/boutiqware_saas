# Architecture

## Layout

```
apps/
  api/      NestJS modular monolith, REST under /api/v1, Better Auth under /api/auth
  worker/   BullMQ consumers: outbox relay, WhatsApp, CRM metrics, schedules   (built)
  web/      Next.js App Router: /app/* portal, public /qr, /invoice and /order-card (built)
packages/
  domain/     pure TypeScript business rules (ids, money, pricing, status, workflow, CRM, payroll) + tests
  contracts/  Zod schemas shared by web, api and worker
  db/         Drizzle schema, migrations, RLS setup (scripts/migrate.ts), seed data, tenant helpers
```

## Request path

1. The browser calls the web app's `/api/*`, which proxies to the API, so the auth cookie is first-party.
2. The global `AuthGuard` checks the Better Auth session, loads the membership (cached 30 s) and builds `TenantContext` (`orgId`, `branchId` from `x-branch-id`, user, time zone). The org id never comes from the request body.
3. A service runs `dbs.tx(ctx, fn)`, which opens a transaction, sets `app.org_id`, and lets RLS limit every query to the shop.
4. In the same transaction, the service writes its rows, an audit log entry, and an outbox event when other systems must react.
5. After commit, socket.io pushes `order.updated` and similar events to the room `org:<id>`.

Public QR, invoice and order-card endpoints carry no session. They resolve the shop from the random token with `bw_org_for_token`, then run in that shop's tenant context.

## Database roles

| Role | Used by | RLS |
|---|---|---|
| owner (`postgres` locally) | migrations, seed | bypasses through `bw_service` membership |
| `bw_app` | API and worker | enforced (NOBYPASSRLS) |
| `bw_service` | policy target for platform work | `service_access` policy |

## Modules (apps/api/src/modules)

| Module | Owns | Status |
|---|---|---|
| identity | organizations, settings, branches, memberships, onboarding, `/me` | done |
| people | staff of all types, codes, stats | done |
| catalog | categories, items, fabrics, inventory and movements, size fields and templates, workflow stage defs and templates | done |
| customers | customers, blacklist, size profiles with history, CRM, Excel import/export | done |
| orders | orders, garments, jobs creation, drafts, payments, price lock, delivery, calendar | done |
| production | tasks, assignments, complete stage, QR scan, job card PDF, production desk, outsourcing, vendors, sourcing | done |
| billing | invoices, invoice payments, invoice and public order PDFs and pages | done |
| finance | banking transactions, overview summary, export, reports | done |
| hr | attendance, leave, payroll settings and runs, salary payments, slips | done |
| dashboard | home page cards, charts and lists | done |
| platform | notifications, activity log, file upload/download links, WhatsApp templates and message log, subscription and Razorpay webhook | done |
| admin (super admin) | all shops list, plan/status/trial changes, impersonation | done |

## Worker (apps/worker)

- The relay claims due `outbox_events` (`FOR UPDATE SKIP LOCKED`, owner connection) and hands them to BullMQ (`bw-events`, 5 attempts, exponential backoff), or handles them in-process when `REDIS_URL` is empty.
- Each event is handled inside that shop's RLS transaction on the `bw_app` connection. Consumers: `order.created` -> ORDER_CONFIRMED, `payment.received` -> PAYMENT_RECEIVED, `job.completed` (all jobs done) -> READY_FOR_DELIVERY, job events -> `person_stats`.
- WhatsApp: check and render in one transaction, send outside it (Twilio REST behind `MessagingProvider`), log to `whatsapp_messages` (sent, failed or skipped with the reason).
- Scheduled (`bw-scheduled`, one scheduler per shop time zone): 00:15 CRM metrics, 08:00 overdue alert, 09:00 on `PAYROLL_REMINDER_DAY` payroll reminder, hourly staff stats and outbox cleanup.

## Web (apps/web)

- Next.js 16 App Router, Tailwind 4, TanStack Query, React Hook Form + Zod, Zustand (only the chosen branch is stored).
- The browser only calls its own origin: `/api/auth/*` and `/api/v1/*` are rewritten to the API, so the session cookie is first-party and HTTP-only. `proxy.ts` redirects visitors without a session cookie to `/login`; the API still checks every request.
- The shop is never sent by the browser. The chosen branch travels as `x-branch-id`, and the API accepts it only if it belongs to the shop.
- `components/layout`: MainLayout, Sidebar (live order, groups, nested Production Staff, menu search), Header (quick actions, notifications, refresh, branch, date), PlanBanner.

## Money and time

All money is integer paise (`bigint`), computed only in `packages/domain`. Dates use the shop's time zone (default Asia/Kolkata) for codes, "today" and reports.
