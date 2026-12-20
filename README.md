# RCA Management System

Integrated web and mobile management platform for the **Rwanda Cricket Association** — staff,
departments, tasks, inventory, facilities, maintenance, events, announcements, notifications and
reporting in one system, backed by Supabase (PostgreSQL, Auth, Storage, Realtime) with
Row Level Security enforcing every business rule on the server.

> **Tagline:** Manage. Organise. Grow.

## Features

| Area | Capability |
| --- | --- |
| Authentication (FR-01) | Email/password sign-in, password recovery, account activation, deactivation, session protection |
| Staff (FR-02) | Directory, profiles, roles, employment status, invitations |
| Departments (FR-03) | Departments, heads, membership history, department tasks |
| Tasks (FR-04) | Full state machine (`draft → assigned → … → completed`), assignments, comments, submissions, review |
| Inventory (FR-05) | Stock levels, categories, minimum stock, transactions with approval workflow |
| Facilities & Maintenance (FR-06) | Facility register, condition, maintenance reporting and resolution |
| Events & Announcements (FR-07) | Event calendar, targeted announcements with notification fan-out |
| Notifications (FR-07) | In-app notification inbox, unread counts, mark-read |
| Reports (FR-08) | Staff, department, task, inventory, stock movement, maintenance and activity reports with CSV export |

Every write is validated twice: by shared Zod schemas in the application layer, and again by
database triggers + RLS policies. The database is the authority — the clients only mirror rules
for better UX.

## Tech stack

- **Web:** Next.js 16 (App Router), React 19, Tailwind CSS 4, hand-rolled shadcn-style UI
  primitives, TanStack Query, React Hook Form + Zod
- **Mobile:** Expo SDK 58, Expo Router, React Native Paper, TanStack Query
- **Shared:** TypeScript monorepo packages — `@rca/types`, `@rca/validation`, `@rca/shared`,
  `@rca/config`, `@rca/design-tokens`
- **Backend:** Supabase — PostgreSQL with RLS and triggers, Auth, Storage, Realtime
- **Quality:** TypeScript strict, Jest (unit — shared packages + mobile theme; Playwright E2E is a
  documented gap, see [docs/testing.md](docs/testing.md))

## Repository layout

```
rca/
├── apps/
│   ├── web/                 Next.js dashboard
│   └── mobile/              Expo mobile application
├── packages/
│   ├── types/               Domain enums, DTOs, API contracts
│   ├── validation/          Zod schemas shared by web, mobile and API
│   ├── shared/              Business logic: state machine, RBAC, formatters
│   ├── config/              Routes, navigation, business constants
│   └── design-tokens/       Brand colours, spacing, radius (TS + CSS)
├── supabase/
│   ├── migrations/          Schema, RBAC seed, RLS policies
│   ├── functions/           Edge functions (reserved)
│   └── seed.sql             DEMO-ONLY sample data
├── docs/                    Architecture, database, API, testing, deployment
├── stepsForRun.html         Full setup, usage & troubleshooting guide (open in browser)
└── package.json             npm workspaces root
```

## Prerequisites

- Node.js ≥ 20.11 (developed on Node 24)
- npm ≥ 10
- A Supabase project (cloud or local via the Supabase CLI)

## Getting started

### 1. Install dependencies

```bash
npm install
```

### 2. Configure Supabase

Create a Supabase project, then apply the migrations in order:

1. `supabase/migrations/00001_initial_schema.sql` — tables, functions, triggers
2. `supabase/migrations/00002_rbac_seed.sql` — roles, permissions, storage buckets
3. `supabase/migrations/00003_rls_policies.sql` — Row Level Security policies

Optionally load `supabase/seed.sql` for demo data (**demo only** — never in production).

### 3. Environment variables

Web (`apps/web/.env.local` — copy from `apps/web/.env.example`, RCA project values pre-filled):

```bash
NEXT_PUBLIC_SUPABASE_URL=https://dobzgerjknypvdhotcgk.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_lK_L_lfAD4KxLNJor8Bvrg_KJnEpUGF
# Server-only — never expose to the browser
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
```

Mobile (`apps/mobile/.env` — copy from `apps/mobile/.env.example`, RCA project values pre-filled):

```bash
EXPO_PUBLIC_SUPABASE_URL=https://dobzgerjknypvdhotcgk.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_lK_L_lfAD4KxLNJor8Bvrg_KJnEpUGF
```

Link the Supabase CLI to the RCA project (`dobzgerjknypvdhotcgk`) with
`supabase login`, `supabase init` (config already committed), and
`supabase link --project-ref dobzgerjknypvdhotcgk`, then `supabase db push`.
See [docs/deployment.md](docs/deployment.md) for the full list.

### 4. Run

```bash
npm run dev:web       # web dashboard on http://localhost:3000
npm run dev:mobile    # Expo dev server (scan the QR code)
```

### Demo credentials

The seed data creates demo accounts. **Demo only — change or remove before any real deployment.**

```
Password: RcaDemo!2026
```

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev:web` | Start the web dashboard |
| `npm run dev:mobile` | Start the Expo mobile app |
| `npm run build:web` | Production build of the web app |
| `npm run typecheck` | Type-check every workspace |
| `npm run test` | Run all Jest suites |
| `npm run test:packages` | Run only the shared/validation suites |

## Documentation

- [Steps to Run (HTML)](stepsForRun.html) — **start here**: end-to-end setup, running, usage by role, troubleshooting
- [Architecture](docs/architecture.md) — system design, auth, permission model
- [Database](docs/database.md) — schema, triggers, RLS
- [API](docs/api.md) — server actions and route handler conventions
- [Testing](docs/testing.md) — test strategy and how to run suites
- [Deployment](docs/deployment.md) — environment, Supabase, hosting
- [Decisions](docs/decisions.md) — engineering decisions and trade-offs

## Engineering rules

1. **Never trust the client.** All business rules are enforced by RLS and database triggers.
2. **Never duplicate business logic** across web and mobile — it lives in `@rca/shared` and in
   the database.
3. **Never expose service-role keys** in client code; the service-role client exists only in
   server-only modules.
4. **Always validate input** with `@rca/validation` schemas on both client and server.
5. **Never fabricate results** — test and build claims must come from real runs.
6. **Document decisions** — see [docs/decisions.md](docs/decisions.md).
