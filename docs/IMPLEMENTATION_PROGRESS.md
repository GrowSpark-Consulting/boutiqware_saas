# Implementation progress and plan

Source of truth: the technical spec for features, data and security, and the live DreamFit admin (`/admin/*`) for look and workflow. Approved by the owner on 2026-12-14 ("continue as per spec").

## Status (2026-12-16)

| Area | State |
|---|---|
| Monorepo, Docker Postgres/Redis, shared packages (domain, contracts, db) | Done. 16 domain tests pass. |
| Database: 51 tenant tables, Row-Level Security, roles | Done. Isolation check passes. |
| Auth (Better Auth cookies), onboarding, settings, branches, account | API done and smoke-tested. |
| Staff (people) API | Done and smoke-tested. |
| Catalog API (categories, sub-categories, fabrics, inventory, measurement fields/templates, workflow stages/templates) | Done and smoke-tested. |
| Customers API (CRM segments and summary, blacklist, versioned size profiles, Excel import/export, payment stats) | Done and smoke-tested. |
| Orders API (create with garments, jobs and payments; drafts; garments; payments with banking entries; price lock/unlock; cancel; deliver; KPIs and tabs; delivery calendar; availability) | Done and smoke-tested with the flow guide example (14122026-0001, ₹1,100, ₹600 advance), concurrent payments and lock conflicts. |
| Production API (tasks, assignments, QR scan with PIN, job card PDF, production desk, workload, outsourcing, vendors, sourcing with PDF) | Done and smoke-tested, including two scans at once (one wins, one gets 409). |
| Billing API (invoice from order, collect, cancel, PDF, public invoice and order card) | Done and smoke-tested. |
| Finance API (banking ledger with live categories, overview summary, month filter, Excel export, six reports) | Done and smoke-tested; totals reconcile with the entries added. |
| HR API (attendance with unmarked rows, leave with balances and auto attendance, payroll settings, generate, live recalculation, salary payments to Banking, history, slip JSON and PDF, lock/unlock) | Done and smoke-tested; a December payroll matches the live formula to the rupee. |
| Dashboard API (summary cards, revenue trend, recent orders, delivery pipeline, worker summary, ready to deliver) | Done and smoke-tested; revenue matches the Banking totals. |
| Platform API (notifications, activity log, signed file uploads, WhatsApp templates and message log, subscription with Razorpay and webhook, trial and past-due write lock, super admin shop list, plan changes and impersonation) | Done and smoke-tested, including the expired-trial and past-due locks. |
| Worker (outbox relay on BullMQ or in-process, automatic WhatsApp messages via Twilio with per-shop templates and plan limit, staff stats, nightly CRM, 08:00 overdue alert, monthly payroll reminder, outbox cleanup) | Done and smoke-tested in both modes; messages render with real order data and are not sent twice. |
| WhatsApp click-to-chat links (`whatsappChatUrl`, order share message) | Helper done and tested; buttons come with the web screens. |
| Web app: Next.js 16 shell (sidebar, header, branch switch, notifications, trial banner), login, signup, forgot and reset password, API proxy, sign-in redirect | Done; layout approved by the owner. |
| Onboarding wizard (shop details, first branch, business type with catalogue, staff; resumes where left off) | Done and run end to end in a browser: signup to the new shop's dashboard; data checked in the database. |
| Dashboard screen (period filter, quick actions, revenue, orders, overdue and ready-to-deliver cards, revenue trend, order chart, recent orders, delivery pipeline with per-order stages and workers, worker summary, ready to deliver) | Done and checked in a browser at desktop and phone sizes with real data; no console errors. |
| Customers screens (list with search, paging, payment details, Excel export and import; add and edit form with live validation; details with overview, payments, orders, measurement profiles and history; blacklist and delete; WhatsApp chat button) | Done; create, duplicate phone, edit, blacklist, unblacklist, search and delete run in a browser against the API. |
| Orders screens (list with tabs, KPIs, filters and drafts; New Order with customer search, garment form with fabric, pricing, measurements, images and workflow, delivery calendar, payments and draft autosave; Order Details with production pipeline, workers, payments, price lock, cancel, deliver and WhatsApp share; Edit Order) | Done; an order with a garment and an advance was created, opened and edited in a browser with no console errors; totals, job, payment and draft cleanup checked in the database. |
| Settings screen (/app/settings, 8 tabs: shop profile with logo upload, invoice prefix/tax/footer, branches with daily order limit, customer segment and loyalty rules, QR scan PIN, WhatsApp templates with live preview and usage, admin account and password, subscription and plans) | Built on the existing identity, platform and billing APIs; spec-defined because the live Settings page is 'Coming Soon'. |
| Measurements screens (/app/measurements, opened from Customers: Templates tab with search, inactive filter, paging, add/edit/details/on-off/delete and a Fields manager; Customer Sizes tab listing every customer's profiles or one customer via ?customerId=, with create, edit, version history and delete) | Done and checked in a browser (38 checks, no leftovers); live templates pages followed, customer-wide profile list added from the spec. |
| Outsourcing and Vendors screens (/app/outsourcing: four stat cards, status/vendor/search filters, paged list, add/edit with vendor, order and garment pickers, charges and reference image, mark as received, WhatsApp reminder, delete; /app/vendors: search, status and specialization filters, add/edit, WhatsApp, call, delete) | Done and checked in a browser (34 checks, no leftovers, no sideways scroll at 390px); live layout followed. |
| Tasks, job card and QR scan (/app/tasks: Unassigned / Assigned / Completed tabs with counts, department tabs, search kept in the address, paging, Workload view; assign all stages in one dialog; /app/tasks/job/[code]: stage timeline, Print, PDF, Complete stage with confirmation, activity and scan log; /app/tasks/scan: open by Work ID or pasted QR link; public /qr/[token]: complete a stage with no sign-in, optional shop PIN) | Done and checked in a browser (66 checks incl. 390px, no leftovers); live layout and complete-stage rules followed. New orders now land on Tasks > Unassigned, as the live app does. |
| Production desk (/app/production: KPI cards that filter the queue, today's deadline and tomorrow's preparation, open jobs by stage, work queue with views, stage filter, search and paging, assign and complete-stage from the desk, staff availability and 30-day performance) | Done and checked in a browser (44 checks incl. 390px, no leftovers); live cutting-master dashboard layout followed, rebuilt on stages instead of the old accept/start steps. |
| Check availability (/app/availability: delivery date, proposed tasks by department with hours, overtime, priority and split; capacity from working days to the date, payroll weekly offs and holidays, approved leave and unavailable staff; current load from open job stages; overall Available/Tight/Overloaded, suggested assignment, suggestions, orders already due that day, per-person load) | Done and checked in a browser (18 checks incl. API validation and 390px); planner in @bw/domain with unit tests. |
| Sourcing (/app/sourcing: status counts that filter, due-soon panel with overdue/urgent/due-soon pills and the nearest items, search and status/type/priority filters, paged table and phone cards, add/edit modal with order link, inline status change, delete with confirm, PDF of the filtered list) | Done and checked in a browser (28 checks incl. API rules, 390px, no leftovers). Linked orders are checked to belong to the shop. |
| Update (PATCH) schemas | Fixed for every module: `patchOf()` in contracts replaces `.partial()`, which under Zod 4 re-applied defaults and could reset untouched fields (an outsourcing note edit reset the status, a status change reset priority). |
| Products (/app/products: Fabrics with photo and price per metre, Categories, Sub-categories with price range, Inventory with stock in/out, history, low/out-of-stock levels and stock value; tab counts, search, active/inactive filter, turn on/off; detail pages /app/products/{fabrics,categories,items}/:id; header Add product) | Done and checked in a browser (38 checks incl. API rules, 390px, no leftovers). Catalog API now checks category ownership, price ranges after edits, duplicate names, image keys, stock direction, and refuses to delete anything used on garments or a category with sub-categories. |
| Banking (/app/banking/overview, /income, /expense: period tabs, all-time hand cash and bank balances, income/expense/net cards, category split, recent order payments and expenses; Income and Expenses lists with account cards, search, period/month/custom range, category, method, source, sort, paging, phone cards, Excel; add/edit/delete hand-entered entries; Employee Salary pays against payroll) | Done and checked in a browser (40 checks incl. balances matching the ledger, edit keeping the time, 390px, no leftovers). Ledger filters are validated (bad ids or dates give 400); order-payment and salary categories can only be written by orders and payroll. |
| Employee Management (/app/staff all roles with role tabs, /app/staff/<role> lists, /app/staff/<id> person page with work, leave balance, month attendance and year salary; /app/attendance Day view with one-tap P/A/H/L/LV, details, mark unmarked present, Month calendar per person; /app/leave with status tabs, apply (optionally approve now), approve/reject/cancel with notes, balance warnings; /app/payroll generate/recalculate, pay, slip with PDF, lock/unlock with reason, settings incl. weekly offs and holidays; /app/payroll/<id> salary history) | Done and checked in a browser (53 checks on a test person only, incl. leave balance and attendance sync, pay to Banking, slip PDF, 390px, no leftovers). API now checks list filters (400 not 500), real dates and HH:MM times everywhere, no future attendance, check-out after check-in, branch ownership, and refuses removing staff with unfinished work. |
| Billing & Invoicing (/app/billing Billing Hub: total sales, today's collections, outstanding and overdue dues, total settled, payment channel share, invoices by status, ready-to-bill orders with search and an all-open-orders switch, latest invoices; /app/billing/invoices list with status tabs, payment-state filter (unpaid, part paid, paid, overdue), search, date range, collect, PDF, WhatsApp, cancel; /app/billing/create/[orderId] with live server preview, percent or amount discount, tax, internal costs and profit, due date, notes, generate or save as draft; /app/billing/invoices/[id] with issue, collect, edit due date and notes, cancel with reason, PDF, WhatsApp, customer link and profit; public /invoice/[token]) | Done and checked in a browser (48 checks on its own test customer and orders, incl. preview maths, overpay and double-cancel refusals, payments reaching Banking, public page without sign-in, 390px, no leftovers; the invoice counter is restored). API list filters are validated and the order page now links to the new screens. |
| Reports (/app/reports/[type]: Sales, Financial, Production, Staff Performance, Customer Analytics, Inventory; report tabs keep the period; one period row (today, week, month, year, all time, custom) kept in the address; stat tiles, trend charts with a table view, ranked bars, tables, staff sort; CSV export per report) | Done and checked in a browser (36 checks: totals equal direct SQL sums, one tagged ₹123.45 order moves today's figures by exactly that, CSV, custom range, 390px, no leftovers). Report periods are now validated and "All time" starts at the first record. Banking re-run: 40/40. |
| Activity Log (/app/activity-log: search, record type, action, person and date filters kept in the address; Today / All time tiles; entries grouped by shop day; expand an entry for time, IP, device, a link to the record, its full history, and a before/after table of the changed fields; 20 per page) | Done and checked in a browser (34 checks with one tagged customer created, edited and deleted: filters, record history, before/after values, delete details, paging, 390px, no secret fields across the whole log, no leftovers). Older tests now also remove their own log lines. |
| Notifications (/app/notifications, in the sidebar: Total / Unread / Read tiles; All / Unread / Read tabs, type and search filters kept in the address; grouped by shop day; opening one marks it read and goes to its order, job card, overdue orders or that month's payroll; mark read and delete per row; select mode for bulk mark read / delete; Mark all as read with a confirm step; 20 per page) | Done and checked in a browser (31 checks on tagged notifications only: another shop's notification cannot be read, deleted or listed; tabs, type filter, payroll link opens the right month, bell count drops, row and bulk actions, paging, 390px, no leftovers). |
| Public order card (/order-card/[token], no sign-in, linked from the order WhatsApp messages: shop, order code and date, status, customer, delivery date, rush badge, garments ready; per garment the work ID, current stage and stage timeline, measurements, fabric, work details and photos; special notes; print; cancelled and broken-link states; no prices, as live) | Done and checked in a browser while signed out (28 checks with one tagged order: every field, no prices on the page, hidden from search engines, cancelled card, deleted order's links stop working, made-up link, 390px, no leftovers). Billing re-run: 48/48. |
| Landing and pricing pages (/ for signed-out visitors, signed-in owners go to the dashboard; /pricing reads the plans from the database through a public endpoint, rendered on the server and refreshed every 5 minutes; copy describes only built features, no invented reviews or numbers) | Done and checked in a browser (21 checks: links, prices and limits equal the plan table, prices in the server HTML, no DreamFit branding, 390px). |
| Free trial = first 50 orders (owner's decision, replaces the 14-day trial): every order taken counts, cancelled and deleted ones too; the 51st order is refused even when several arrive at once; after the 50th the shop is view-only until it chooses a plan; banner and Settings > Subscription show N of 50 used | Done and checked with a throwaway shop (23 checks, including three simultaneous orders with two left: exactly two go through). Fixed the banner's plan links, which pointed to a missing page. Billing 48/48, order card 28/28 re-run. |
| Order pricing setting (Settings > Order Pricing): price range or fixed price. Fixed: products and garments take one price; the order form, payment screen and order page show one total and one balance; no lock step before invoicing. Orders already taken keep their prices | Done and checked with a throwaway shop (33 checks: settings save, product and garment forms, payment detection and overpayment block, stored totals, older range order unchanged, invoice preview, switching back). |
| Visual identity (design tokens in globals.css: midnight-navy primary, muted-indigo secondary, teal accent, emerald/amber/red status, slate 'ink' neutrals; navy sidebar; flat surfaces, quiet shadows; Inter) | Done across every page (65 files migrated from raw Tailwind hues, gradients flattened, hex values moved to tokens or lib/theme.ts); Production 44, Tasks 66, Outsourcing 34 checks re-run green. |
| Realtime socket.io client (`apps/web/src/lib/realtime.ts`: `useOrgRealtime` in `MainLayout` for authenticated org rooms and `useJobRealtime` in `/qr/[token]` for hashed public job rooms) | Done; debounces burst events (150 ms) into React Query cache invalidations, resyncs on reconnect, keeps polling as fallback. |
| Super Admin panel (`/super-admin`, `/super-admin/[orgId]`: shop directory with search/plan/status filters and KPI stats; Subscription tab for plan, active/past_due/suspended status, legacy trial end date, trial order usage and Razorpay status; Account Profile tab for shop details, owner login name/email, locale, pricing mode and tax defaults; Orders tab with search/status filter and modal to override order status with live Socket.IO push and audit logging) | Done; API routes under `/api/v1/admin/*` protected by `@SuperAdminOnly()`. Per-shop free-order override requires an approved DB migration. |
| Other web screens (sidebar order from Sourcing onwards), migration script | In progress; unbuilt screens show a placeholder. Measurements is opened from Customers (not the sidebar). |

## Screen map: live site to new app

Live paths are under `/admin`. New paths are under `/app`. Branding (logo, shop name) comes from each shop's settings, not DreamFit.

| Live sidebar item | Live paths | New paths |
|---|---|---|
| Dashboard | dashboard | /app/dashboard |
| Customers (CRM folded in) | customers, customers/:id, add-customer, crm, customer-size/:id | /app/customers, /app/customers/new, /app/customers/[id] (tabs: Overview, Payments, Orders, Measurements, Audit History), /app/customers/[id]/sizes |
| Orders | orders, orders/new, orders/new/:draftId, orders/:id, orders/edit/:id, garments/:id, payments/:id | /app/orders, /app/orders/new, /app/orders/new/[draftId], /app/orders/[id], /app/orders/[id]/edit, /app/garments/[id], /app/garments/[id]/edit |
| Outsourcing, Vendors | outsourcing, outsourcing-vendors | /app/outsourcing, /app/vendors |
| Tasks | tasks, tasks/scan, tasks/job/:id, works/:id | /app/tasks, /app/tasks/scan, /app/tasks/job/[code] |
| Production desk (was the cutting master portal) | /cuttingmaster/* | /app/production |
| Check availability | check-availability | /app/availability |
| Sourcing | sourcing | /app/sourcing |
| Measurements (from Customers, not the sidebar) | measurements, measurements/new, measurements/:id | /app/measurements/* |
| Products | products, categories/:id, items/:id, fabrics/:id | /app/products/* (Fabrics, Categories, Sub-categories, Inventory) |
| Banking | banking/overview, banking/income, banking/expense | /app/banking/* |
| Employees and Production Staff | staff, tailors, cutting-masters, aari-workers, embroidery-workers, helpers, store-keepers (each with add, :id, edit) | /app/staff/* (Staff Hub with type tabs; per-type detail pages) |
| Attendance, Leave | attendance, leave | /app/attendance, /app/leave |
| Payroll & Salary | salary, salary/:id, salary/analytics/:id, salary-slip/… | /app/payroll/* |
| Billing & Invoicing | billing, billing/invoices, billing/create/:orderId, billing/invoices/:id | /app/billing/* |
| Reports | reports/sales, financial, production, inventory, customer-analytics, staff-performance | /app/reports/* |
| Activity Log, Notifications, Settings | activity-log, notifications, settings | /app/activity-log, /app/notifications, /app/settings/* |
| Appointments | appointments | Removed |

Public pages:

| Live | New |
|---|---|
| /qr-workflow/:qrCode | /qr/[token], with /qr-workflow/[token] kept so printed QR cards still work |
| /invoice/view/:orderId | /invoice/[token] |
| /order-card/view/:orderId | /order-card/[token] |
| / (login) | /login, /signup, /forgot-password, /onboarding/*, landing, pricing, super-admin panel |

## Approved differences from live

1. Each shop's own name and logo replace DreamFit branding.
2. Order code `DDMMYYYY-NNNN` (spec).
3. Public links use random tokens, not order ids; old QR UUIDs keep working after migration.
4. One owner login per shop; no Store Keeper, Cutting Master or Manager logins.
5. New SaaS screens: signup, onboarding wizard, pricing, super admin.

## Build order (remaining)

1. Web screens in sidebar order: Outsourcing, Vendors, Tasks, Production, Availability, Sourcing, Products, Banking, Employee Management, Billing, Reports, Activity Log, Notifications; then public QR, invoice and order-card pages, landing, pricing and super admin.
2. DreamFit data-migration script (runs only on a supplied export, with approval).

## Next steps if resuming

- Continue with the super admin screens (they need a way to give a shop extra free orders, since the old trial end date no longer has any effect). Plan prices and limits are still the seed placeholders (spec open question). New pages use the token classes only (see decision 75).

- Start the stack: `pnpm db:up`, `pnpm db:migrate`, build packages (`pnpm --filter @bw/domain --filter @bw/contracts --filter @bw/db build`), then `node apps/api/dist/main.js` after `tsc -p apps/api`.
- Start the worker with `node apps/worker/dist/main.js` (uses Redis when `REDIS_URL` is set).
- Web: `pnpm --filter @bw/web build`, then `next start` in apps/web (port 3000; proxies /api to the API).
