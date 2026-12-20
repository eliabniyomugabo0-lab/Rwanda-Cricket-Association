# Decisions

Architecture Decision Records for the RCA Management System. Each entry states
the context, the decision and what it costs us. Decisions made by the master
project specification are marked **[spec]** — they constrain the options below.

---

## D1. npm workspaces, not pnpm/yarn — **[spec-adjacent]**

**Context.** The monorepo needs a workspace manager; only npm is guaranteed on
target machines (Node ≥ 20.11 ships it).

**Decision.** `workspaces: ["apps/*", "packages/*"]` in the root
`package.json`; scripts are thin wrappers (`dev:web`, `build:web`,
`typecheck`, `test`).

**Consequences.** One lockfile, hoisted `node_modules`, no extra toolchain.
Dependency conflicts between apps are resolved by npm's nesting rules (e.g.
`zod` also lives under `apps/web`).

## D2. Hand-rolled shadcn-style UI primitives

**Context.** The spec mandates shadcn-style UI with Tailwind, but pulling in
Radix primitives adds a large dependency surface to a dashboard whose needs
are buttons, dialogs, tables, badges and form fields.

**Decision.** Re-implement the primitive set in `apps/web/components/ui/*`
(cva variants, native `<dialog>`-style overlay, focus rings) with the same
API shape as shadcn.

**Consequences.** Zero component-library dependencies and full control of the
brand tokens; we own keyboard/focus behaviour ourselves, so every primitive
must be exercised manually until Testing Library coverage exists (see
[testing.md](testing.md)).

## D3. `TEXT` + `CHECK` instead of PostgreSQL enums

**Context.** **[spec]** New enum values must ship as migrations; PG enum types
cannot be altered in place safely and complicate rollback.

**Decision.** Status/priority/type columns are `text` with `check (… in (…))`
constraints that mirror the TypeScript unions in `@rca/types` exactly.

**Consequences.** Adding a value is one `ALTER TABLE` + one TS union edit;
`tsc` catches drift in clients, the CHECK catches it in the database.

## D4. Database is the authority: triggers + RLS, duplicated client logic only for UX

**Context.** **[spec]** Business rules must not be duplicated across web and
mobile, and must be enforced server-side.

**Decision.** Rules live in the schema: `enforce_task_transition` (state
machine), `apply_inventory_transaction_for` + immutability guards (stock),
`has_permission()` inside every RLS policy. Shared TypeScript
(`packages/shared`) mirrors the same rules for instant client feedback.

**Consequences.** A compromised or buggy client still cannot violate a rule;
the cost is that some UI affordances must mirror rule logic — every such
mirror is a one-line call into `packages/shared`, never a re-implementation.

## D5. Server Actions for all mutations, one Route Handler for files

**Context.** Next.js App Router offers three write paths: Route Handlers,
Server Actions, and direct client writes.

**Decision.** Mutations are Server Actions (`app/(authed)/*/actions.ts`) with
one fixed contract (permission → Zod → RLS write → `revalidatePath` →
`ActionResult`). Reads are Server Components hitting PostgREST under RLS. The
only Route Handler is `GET /reports/export`, because a CSV download must not
be an HTML navigation.

**Consequences.** No `/api` surface to version or document per-endpoint; the
contract in [api.md](api.md) is the whole story. Progressive enhancement works
for plain `<form action>` cases (notifications).

## D6. Service-role key isolation

**Context.** **[spec]** The service-role key must never reach client code.

**Decision.** `lib/supabase/admin.ts` is the only module that reads
`SUPABASE_SERVICE_ROLE_KEY`, and only server-only actions (auth user creation,
profile privilege changes) import it. Everything else uses the cookie/JWT
client so RLS applies.

**Consequences.** Admin operations are explicitly visible in code review by
their import; a leaked key still cannot be triggered from the browser bundle.

## D7. Task visibility model

**Context.** The spec requires role-based visibility but does not define the
task read scope for `staff`.

**Decision.** Staff see tasks they created, are assigned to, or that belong to
their department; `department_head` additionally manages department tasks;
`operations_manager` and above see everything (`task.update_any`).

**Consequences.** Encoded once in `can_view_task` (SQL) and mirrored by
`ROLE_PERMISSIONS`. If the association wants a different scope, it is a policy
change in `00003_rls_policies.sql`, not an app change.

## D8. Mobile routes are flat files

**Context.** Expo Router derives screen names from the file tree; a nested
`tasks/[id]/index.tsx` + `tasks/[id]/detail.tsx` produces ambiguous names and
fragile `router.push` strings.

**Decision.** Keep screens flat: `app/(app)/tasks/index.tsx`,
`app/(app)/tasks/[id].tsx`. Task submission is an in-screen modal, not a
route.

**Consequences.** Predictable navigation strings and no layout nesting to
reason about; long files are grouped by folder instead of by route depth.

## D9. Task submission writes the row first, then transitions status

**Context.** On mobile, submitting work creates a `task_submissions` row and
moves the task to `submitted`. There is no DELETE policy on
`task_submissions`, and status transitions are not revertible.

**Decision.** Insert the submission, then update the task status — in that
order, in one action.

**Consequences.** A failure between the steps leaves a submission on a task
that is still `in_progress` (visible, retryable), never a `submitted` task
without evidence — the safer of the two inconsistent states.

## D10. Mobile session in AsyncStorage, not SecureStore

**Context.** SecureStore enforces a ~2 KB value limit; Supabase JWTs plus
refresh tokens can approach it, and SecureStore is unavailable on web builds.

**Decision.** Persist the session in `AsyncStorage` (as Supabase's own
Expo guide recommends).

**Consequences.** A rooted/jailbroken device can read the session — accepted
for an internal staff app, documented here rather than hidden. Refresh-token
rotation still limits the damage window.

## D11. Notification actions return `void`

**Context.** React types `<form action>` as `(formData) => void | Promise<void>`,
so a Server Action returning `ActionResult` is a type error. The three
notification actions are only ever used as form actions, where React discards
return values anyway.

**Decision.** Those three resolve to `void`, log failures server-side and
refresh via `revalidatePath`. All other actions keep `ActionResult` because
they are called from client components that render the error.

**Consequences.** Type-safe forms with no casts; in-page error display for the
inbox would require converting those forms to client components (not needed —
a failed no-op leaves the row unread and the user can retry).

## D12. Bounded reads instead of RPCs for cross-column comparisons

**Context.** PostgREST cannot filter `quantity <= minimum_stock` (two columns),
and the schema defines no RPC for it.

**Decision.** Dashboard/list code performs bounded scans (≤ 500 rows) to derive
low-stock sets, and documents the limit next to the code.

**Consequences.** Correct for the expected catalogue size (association
inventory), no extra database surface; if the catalogue grows past the bound,
the fix is a SQL function + migration, not a bigger scan.

## D13. No ESLint in v1

**Context.** `tsc --strict` already blocks the class of errors ESLint would
catch first (unused vars are deliberately *not* errors — `noUnusedLocals` is
off so exploratory refactors do not drown in noise).

**Decision.** Defer ESLint; `typecheck` + tests + build are the gates.

**Consequences.** Formatting/import-order drift is possible; recorded as an
explicit gap in [testing.md](testing.md) rather than silently omitted.

## D14. Design tokens as TS + Tailwind v4 CSS, Paper theme derived at runtime

**Context.** Two styling systems must stay on one brand: Tailwind (web) and
React Native Paper (mobile).

**Decision.** `packages/design-tokens` is the single source: `tokens.css`
feeds Tailwind v4's `@theme`, `index.ts` exports the same values for JS.
`apps/mobile/lib/theme.ts` builds the Paper theme from those exports.

**Consequences.** A brand change is one package edit; the mobile
`lib/theme.test.ts` fails if the derivation drifts.

## D15. Demo seed with a fixed password

**Context.** **[spec]** Reviewers need working accounts on a fresh database.

**Decision.** `supabase/seed.sql` creates demo users with password
`RcaDemo!2026` and is never applied to production ([deployment.md](deployment.md)).

**Consequences.** Instant onboarding for review; the password is public
knowledge by design and flagged loudly in the seed header.

## D16. `react-native` and `@expo/cli` pinned at the workspace root

**Context.** npm nests `react-native` under `apps/mobile/node_modules` (only
`@rca/mobile` declares it), but the Jest toolchain runs from the repository
root: `jest-expo` → `@react-native/jest-preset` → `require('react-native')`,
resolved by plain Node from `node_modules/@react-native/jest-preset/`. Node's
resolution walks *up* from that file and never descends into `apps/mobile`,
so the preset load fails with a misleading "should have jest-preset.js"
error. The same class of problem applies to `expo`'s `@expo/cli` dependency,
which npm can fail to materialise after an interrupted install.

**Decision.** Declare `react-native@0.89.0` (exact version matching
`@rca/mobile`) and `@expo/cli@^58.1.25` (matching `expo`'s requirement) as
root `devDependencies`, so both resolve at the root where the tooling needs
them. npm dedupes `react-native` against the mobile workspace's identical
version — one copy on disk.

**Consequences.** Tests and `npx expo` work regardless of workspace nesting;
the cost is two entries in the root `package.json` that must track the Expo
SDK (bump them together with `expo`/`react-native` in `@rca/mobile`).

## D17. Three-mode theming with a shared “Jarvis darkness” palette

**Context.** **[spec]** §16 requires one design system across platforms.
Users asked for a proper dark theme — a modern “Jarvis-style” darkness
(near-black navy, hairline blue borders, one electric-cyan accent) — plus a
visible way to switch themes on both apps.

**Decision.** Both apps offer Light / Darkness / System modes, persisted
on-device only (web `localStorage` key `rca-theme`; mobile AsyncStorage key
`rca-theme-mode`). The web dashboard switches `.dark` CSS-variable overrides
in `packages/design-tokens/src/tokens.css` via `ThemeProvider`
(`apps/web/components/theme-provider.tsx`), applied before first paint by an
inline script in the root layout; the toggle lives in the top bar and in
Settings → Profile → Appearance. Mobile mirrors the same hex values in
`rcaDarkColors` + an `MD3DarkTheme`-based Paper theme
(`apps/mobile/lib/theme.ts`), driven by `ThemeProvider`
(`apps/mobile/lib/theme-context.tsx`); screens read `useRcaTheme().colors`
and build styles through `createStyles(colors)` factories so they repaint
on switch. The navy sidebar deliberately stays navy in both themes, and
mobile `colors.white` stays pure white (text on brand colour) while
surfaces use `surface`.

**Consequences.** One palette edit per platform, guarded on mobile by
`lib/theme.test.ts` parity assertions; the cost was converting every mobile
screen from a static light stylesheet to a colour-factory stylesheet.
System mode follows the OS live on both platforms; the choice never leaves
the device. Documented for all users in `stepsForRun.html` §7.

## D18. Template-driven UI redesign (same structure and features)

**Context.** The owner supplied design templates (`rca_images/rca_templates`)
and photographs (`rca_images/image_sliders`) and asked for the same look and
feel **without** changing project structure, routes, or features — learn the
templates' structure, don't copy them wholesale.

**Decision.** Restyle surfaces only, keeping every route, query and
permission gate intact: landing page with photo slider hero + staff-login
CTA card (amended: the sign-in form itself is never rendered on the landing
page — it is reachable only through the "Staff login" button that leads to
`/login`); split-screen login (photo panel, role tabs, OAuth buttons
backed by a real `/auth/callback` route); dashboard rebuilt to the template
grid (photo hero, coloured stat tiles, SVG operations chart, recent
activities, upcoming events, department donut, top tasks, latest news,
quick actions, status strip) with every number derived from live queries —
no decorative fake metrics; branded sidebar (logo block, profile footer,
notification badge), top-bar global search (`/search`, RLS-scoped) with
date/flag marks; mobile login banner + role tabs and a home hero strip.
Selected photos are copied to `apps/web/public/images/` and
`apps/mobile/assets/images/` under semantic names; originals stay in
`rca_images/`. `middleware.ts` was migrated to Next 16 `proxy.ts` in the
same pass, with the auth-page bounce made profile-aware to kill a
redirect loop for profile-less sessions.

**Consequences.** All previous behaviour (auth, RLS, permissions, data) is
unchanged; the only new surface is `/search` and `/auth/callback`. Template
elements with no honest data source (fake deltas, social-proof numbers,
"remember me" session control) were adapted or omitted rather than faked.

**Addendum (template-fidelity polish, large + mobile).** The owner re-shared
the template set and asked for closer visual parity on desktop and phone.
Visual-only refinements: shared swoosh logo lockup (`RcaLogo`: blue/yellow/
green arcs + wordmark — no approved logo asset exists, and no figurative
mark is drawn) in the sidebar, landing header/CTA card and login panels;
sidebar nav labels aligned to the templates ("Staff & Profiles", "Stadium &
Facilities", …) with the role shown under the profile name; landing hero
flag-wave ribbon and white CTA card echoing the template card (the form
still lives only behind Staff login, per the amendment above); login OAuth
buttons gained provider glyphs (G wordmark, Microsoft squares, Apple icon)
and a navy footer bar matching the template strip; dashboard hero order
(greeting → tagline → location pill) and "Pending Tasks" tile label;
mobile login swoosh lockup, Forgot-password row above a green Sign In
(phone-template CTA colour), and mobile home greeting header with avatar/
role + "Next Task"/"Latest News" card titles. Deliberately still omitted as
dishonest or unsafe: fake % deltas, "Excellent"/backup-time claims, public
"Register" links (accounts are admin-issued), a non-functional "remember
me" checkbox, and mobile OAuth buttons (proper deep-link/PKCE flow is
deferred until web providers are enabled and it can be device-tested).
Verified by typecheck (web+mobile), production build, Lighthouse
(Accessibility/Best Practices/SEO all 100) and browser screenshots.

**Addendum 2 (total-parity pass).** At the owner's request the surfaces were
then pushed to closer 1:1 template parity (still visual-only, no route or
data changes): desktop sidebar collapse via the top-bar hamburger (template
hamburger), search anchored left, bell before the flag, stacked sidebar
lockup, and a live open-tasks badge beside the notifications badge
(layout-level count query); dashboard hero greeting order + wave, honest
delta chips computed from real rows (+N staff joined in 30d, +N tasks this
week), Inventory Items tile (total count with low-stock subtext), Stadium
Status derived label (Excellent/Good/Needs attention from the real
operational %), operations chart area-fill with header legend + period
pill, wider chart column and the Play. Develop. Excel. promo card stacked
under Upcoming Events; landing flag ribbon enlarged with sun; web login
restructured to the template's full-bleed photo with an overlapping
floating card and icon-only OAuth buttons (aria-labelled, 48px targets);
mobile login restructured to a full-bleed banner with Welcome Back over
the photo and an overlapping form card, including a real OAuth row
(settings probe + PKCE deep-link flow via expo-linking `createURL`,
AsyncStorage-backed verifier, `rca://auth/callback` exchange — providers
currently disabled, so buttons honestly report "not configured" until
enabled + allow-listed); mobile home tiles switched to poster-style big
numbers with a View Details button on the Next Task card. Still omitted
by design: fabricated percentages/backup claims, public registration
links, remember-me checkbox, fake social links. Verified by web+mobile
typecheck, production build, and browser DOM/screenshot checks (landing,
login, OAuth probe and wrong-password regressions).

## D19. Administrator-set credentials (no shared staff password)

**Context.** The original staff-create flow generated a temporary password
server-side, discarded it, and emailed a recovery link. The owner instead
requires the system administrator to assign each member's email **and**
password: real accounts must never share the seeded demo password
(`RcaDemo!2026`, which remains only on `seed:users` demo accounts).

**Decision.** `createStaffSchema` now requires `password`
(`passwordSchema`: ≥10 chars, letter + number). The create form collects
it, `createStaffAction` passes it to `auth.admin.createUser` with
`email_confirm: true`, and the recovery-email step is removed — the
administrator shares the initial password out-of-band and the member can
change it in Settings → Security. A new `resetStaffPasswordAction`
(gated by `user.roles.manage`, validated by `resetStaffPasswordSchema`)
lets administrators reset any member's password from the staff profile
page; the reset is audit-logged as `password_reset`. Responsive pass in
the same round: tables already scroll (`table-scroll`), and the top bar
gained a mobile search shortcut (`/search`) since the search field is
hidden below `md`.
