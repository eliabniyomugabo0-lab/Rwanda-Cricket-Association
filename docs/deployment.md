# Deployment

## Environments

| Environment | Web | Mobile | Database |
| --- | --- | --- | --- |
| Local | `npm run dev:web` → `localhost:3000` | `npm run dev:mobile` → Expo dev server | Supabase local stack or a shared dev project |
| Staging | Preview build of `main` | Internal distribution (EAS internal) | Dedicated Supabase project |
| Production | Node server or Vercel | App Store / Play Production | Dedicated Supabase project, **no demo seed** |

## 1. Provision Supabase

The RCA project is already provisioned:

| Setting | Value |
| --- | --- |
| Project ref | `dobzgerjknypvdhotcgk` |
| Project URL | `https://dobzgerjknypvdhotcgk.supabase.co` |
| Publishable key | `sb_publishable_lK_L_lfAD4KxLNJor8Bvrg_KJnEpUGF` (public by design — RLS enforces access) |
| Direct Postgres connection | `postgresql://postgres:[YOUR-DATABASE-PASSWORD]@db.dobzgerjknypvdhotcgk.supabase.co:5432/postgres` |

Both apps' committed `.env.example` files (and local `.env.local` / `.env`)
are pre-filled with the URL and publishable key. The database password in
the connection string is a placeholder — substitute the password chosen at
project creation; **never commit the real password** (or any service-role
key) to the repository.

1. Link the CLI to the project:

   ```bash
   supabase login
   supabase init   # only if supabase/config.toml is missing — it is committed here
   supabase link --project-ref dobzgerjknypvdhotcgk
   ```

2. Apply migrations **in order**:

   ```bash
   supabase db push          # applies supabase/migrations/00001…00003
   ```

   Or paste them into the SQL editor in filename order. They are idempotent
   by design (drop-if-exists guards on helpers/policies).
3. Storage buckets (`avatars`, `task-attachments`) are created by
   `00002_rbac_seed.sql`, including MIME and size limits.
4. `supabase/seed.sql` is **demo data only** (password `RcaDemo!2026`).
   Load it in dev; never in production. On a **hosted** project, §1 of the
   seed (direct `auth.users` inserts) does not run automatically — create the
   demo accounts with `npm run seed:users` first (Auth Admin API; needs
   `SUPABASE_SERVICE_ROLE_KEY` in `apps/web/.env.local`), then load the rest
   of `seed.sql`. Skipping this is the usual cause of
   “Incorrect email or password” for seed accounts.
5. **Social sign-in (Google / Microsoft / Apple)** — the buttons and the
   `/auth/callback` exchange are implemented; enabling each provider is a
   one-time dashboard task (*Authentication → Providers*: paste the OAuth
   client ID/secret from Google Cloud Console, Azure Portal or Apple
   Developer, all pointing at
   `https://dobzgerjknypvdhotcgk.supabase.co/auth/v1/callback`; then
   *Authentication → URL Configuration*: Site URL + allow-list
   `http://localhost:3000/**` and the production `/**` under Redirect URLs).
   OAuth secrets live only in the Supabase dashboard — never in this
   repository. Full walkthrough: `stepsForRun.html` §8. Until configured,
   the buttons return to `/login` with an explicit “not configured” notice.

## 2. Environment variables

Copy `.env.example` and fill in real values.

| Variable | Where | Exposure |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Web server + client | Public |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Web server + client | Public (anon equivalent) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Web server only** (`.env.local`, host secret store) | Secret — never imported by client components; `lib/supabase/admin.ts` is the only consumer |
| `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Mobile build | Public — embedded in the binary by design |
| `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_APP_NAME` | Web | Public |

The web app depends on `@supabase/supabase-js` and `@supabase/ssr`
(fresh checkout: `npm install @supabase/supabase-js @supabase/ssr --workspace @rca/web`).
The standard `utils/supabase/{client,server,middleware}` helpers live at
`apps/web/lib/supabase/{client,server,admin}.ts` in this repo; `proxy.ts`
runs the session-refresh pattern (cookie `getAll`/`setAll` + `auth.getUser()`)
on every matched route. Optional: `npx skills add supabase/agent-skills`
installs Supabase agent skills for AI coding tools.

Checks before shipping:

- `grep -r "SERVICE_ROLE" apps/web/components apps/web/app` returns nothing.
- The service-role key exists only in server env files, never in
  `NEXT_PUBLIC_*` variables.

## 3. Web build

```bash
npm ci
npm run typecheck
npm run test
npm run build:web      # next build
npm start              # next start (or deploy .next to Vercel/Node host)
```

- Host requirements: Node ≥ 20.11 (see `engines`), a persistent filesystem
  is not required (sessions are Supabase cookies).
- On Vercel: set the three web env vars in Project Settings; no custom
  build command beyond the defaults.
- Middleware runs on every request: an unreachable Supabase URL fails closed
  (redirect to `/login`), so a misconfigured host degrades to "signed out",
  never to "publicly readable".

## 4. Mobile build

```bash
npm ci
npm run typecheck
npm run test
npx expo prebuild --platform ios,android   # only if you need native projects
eas build --platform all --profile production   # EAS
```

- `app.json` pins `rw.rca.management` (Android) / `rw.rca.management` (iOS),
  the `rca` URL scheme (deep links from notification `link` rows) and the
  `expo-router` + `expo-secure-store` config plugins.
- `EXPO_PUBLIC_*` values are baked in at build time — rotate the publishable
  key only together with an app release.
- Push notifications are **not** wired yet (`EXPO_ACCESS_TOKEN` is reserved
  in `.env.example`); users see notifications in-app.

## 5. Post-deploy verification

Run in order; each step must actually pass before the next:

1. `npm run typecheck && npm run test && npm run build:web` on the commit
   being deployed.
2. Sign in with a seeded dev account (dev only) → dashboard loads.
3. Role check: sign in as a `staff` user → `/staff` shows the access-denied
   empty state, not data.
4. Trigger a DB rule: try an illegal task transition from the UI → the error
   banner shows the trigger's message.
5. Export a report as CSV → downloads, contains only rows the caller can see.
6. Check the Supabase Auth logs for `user_signed_in` events and the
   `audit_logs` table for rows from your actions.

## 6. Operational notes

- **Migrations are forward-only.** Write a new numbered file; never edit an
  applied one.
- **Rollback** = restore the previous migration state by hand (no down
  migrations in v1) — take a backup before `db push` on production.
- **Key rotation:** rotate the service-role key in Supabase, update the host
  secret, redeploy. No code change required.
- **Realtime:** `notifications` is already in the `supabase_realtime`
  publication; clients currently poll via TanStack Query. Enabling
  subscriptions is an app-side follow-up, no infrastructure change.
- **Backups:** enable Supabase PITR on production; verify a restore into a
  scratch project once before relying on it.
