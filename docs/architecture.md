# Architecture

## Overview

```
┌────────────────────┐      ┌────────────────────┐
│  Web dashboard     │      │  Mobile app        │
│  Next.js 16 (RSC)  │      │  Expo 58 / RN     │
│  Server Actions    │      │  TanStack Query    │
└─────────┬──────────┘      └─────────┬──────────┘
          │  shared packages          │
          │  @rca/types|validation|   │
          │  shared|config|tokens     │
          └────────────┬──────────────┘
                       │  supabase-js (RLS-scoped)
          ┌────────────▼──────────────┐
          │  Supabase                 │
          │  PostgreSQL + RLS         │
          │  Auth · Storage · Realtime│
          └───────────────────────────┘
```

One backend, two clients, shared rules. The **database is the authority**:
every business rule is enforced twice — by shared TypeScript code in the
clients (for fast feedback) and by triggers + Row Level Security on the
server (for correctness). A client that lies still loses.

## Monorepo

npm workspaces (Node ≥ 20.11):

| Workspace | Purpose |
| --- | --- |
| `apps/web` | Next.js App Router dashboard |
| `apps/mobile` | Expo Router mobile application |
| `packages/types` | Enums, DTOs, API contracts — the vocabulary |
| `packages/validation` | Zod schemas — the single source of input truth |
| `packages/shared` | Business logic: task state machine, RBAC, formatters |
| `packages/config` | Routes, navigation, business constants |
| `packages/design-tokens` | Brand colours/spacing as TS + Tailwind `@theme` CSS |

**Dependency rule:** `types` ← `validation`/`shared` ← `config` ← apps.
Apps may never import from each other, and no business rule lives in an app.

## Web (`apps/web`)

- **Server Components for reads.** List/detail pages query Supabase directly
  with the caller's session, so RLS applies automatically.
- **Server Actions for mutations.** Every action in `app/(authed)/*/actions.ts`
  follows the same contract:
  1. `requireUser()` / `requirePermission(code)` — authenticate + authorise
  2. Zod validation via `@rca/validation` (server copy is the one that counts)
  3. write through the RLS-protected client
  4. `revalidatePath()` and return a discriminated `ActionResult`
- **Route Handlers** exist only where a response must be non-HTML (CSV export).
- **Proxy** (`proxy.ts`, the Next.js 16 successor of `middleware.ts`) refreshes
  the Supabase session cookie and redirects unauthenticated requests to
  `/login`; the `(authed)` layout is a second, independent gate.
- **Server-only key isolation:** `lib/supabase/admin.ts` (service role) is
  imported only by server actions that truly need it (e.g. creating auth
  users); it is never referenced from client components.

## Mobile (`apps/mobile`)

- **Expo Router** with three route groups:
  - `(auth)` — login, forgot-password (redirects away when signed in)
  - `(app)` — tab shell: home, tasks, inventory, notifications, profile,
    plus announcements/settings reachable but hidden from the tab bar
  - `index` — session-based redirect to the correct world
- **`lib/auth.tsx`** owns the Supabase session + profile and exposes
  `useAuth()`; route group layouts redirect before any screen renders.
- **TanStack Query** for all reads: bounded queries, invalidation after
  mutations, loading/error/empty states on every screen.
- **Mutations** write directly through the Supabase client — RLS and triggers
  validate them exactly as they do for the web app. There is no separate
  mobile API layer to keep in sync.
- **Design parity:** `lib/theme.ts` builds the React Native Paper theme from
  `@rca/design-tokens`, so both platforms share one brand.

## Authentication & session flow

1. Sign-in happens against Supabase Auth (`signInWithPassword`).
2. Web: `@supabase/ssr` stores the session in cookies; the proxy refreshes
   it on every request. Mobile: session persisted via AsyncStorage.
3. Every request carries the JWT; RLS policies read `auth.uid()` and
   `has_permission()` (which resolves the caller's role → permissions).
4. Deactivating a profile sets `status != 'active'` **and** bans the auth
   user, so the next request fails authentication — the layout gate also
   checks profile status directly.

## Permission model

- 6 system roles × 28 permission codes, seeded by
  `00002_rbac_seed.sql` and mirrored exactly by `ROLE_PERMISSIONS` in
  `packages/shared/src/permissions.ts`.
- Clients use `hasPermission(profile, code)` only to hide affordances.
  The real check is `has_permission(code)` inside RLS policies — a hidden
  button is a convenience, not a control.
- Task visibility: staff see tasks they created, own, or that belong to
  their department; `task.update_any` widens this (documented assumption —
  see [decisions.md](decisions.md)).

## Data flow example: recording stock

1. Web form validates with `createTransactionSchema` (shared Zod) — instant
   feedback, e.g. "issuance needs a recipient".
2. `createTransactionAction` re-validates, re-checks `inventory.transaction`,
   pre-flights `wouldGoNegative()` for a friendly error.
3. The insert lands in `inventory_transactions` with status `pending` or
   `approved`; RLS verifies `inventory.transaction` again.
4. Database triggers apply the quantity change (only for approved rows),
   guard against negative stock, notify on low stock, and write an audit row.
5. Approved transactions are immutable — corrections are new transactions.

The same table, triggers and policies serve the mobile app unchanged.

## Realtime

The `notifications` table is added to the `supabase_realtime` publication so
clients can subscribe to new notifications. The current UIs poll/invalidate
via TanStack Query; enabling realtime subscriptions is a documented
follow-up (see [deployment.md](deployment.md)).
