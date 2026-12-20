# Testing

## Commands

| Command | What it runs |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit` in every workspace (packages → apps) |
| `npm run test` | `npm run test --workspaces --if-present` — every suite below |
| `npm run test:packages` | Only the shared + validation suites (fast feedback) |
| `npm run build:web` | Production Next.js build (catches RSC/type issues Jest cannot) |

Run `typecheck` before `test` — a broken import is a type error first.

## Test matrix

| Workspace | Runner | Config | Tests | Scope |
| --- | --- | --- | --- | --- |
| `packages/shared` | Jest 30 + ts-jest | `jest.config.js` (node env) | `src/index.test.ts` | Task state machine, RBAC (`ROLE_PERMISSIONS`, `canActOnTask`, `canReviewTask`), formatters, error normalisation |
| `packages/validation` | Jest 30 + ts-jest | `jest.config.js` (node env) | `src/index.test.ts` | Zod schemas: accept/reject cases per module, boundary values |
| `apps/mobile` | Jest + jest-expo | `jest.config.js` (preset `jest-expo`) | `lib/theme.test.ts` | Paper theme derives from `@rca/design-tokens`; semantic tones and spacing scale stay intact; the Jarvis-darkness palette mirrors the light one (same keys, hex values, dark Paper derivation) |
| `apps/web` | Jest (no config) | — | none yet | Script is `jest --passWithNoTests` so the suite is honest: it passes because there is nothing to run, not because it is skipped |
| `apps/web` | Playwright | — | not yet | E2E needs a provisioned Supabase project — see gaps |

Design rules the tests defend:

1. **Shared logic is tested once, in `packages/shared`.** Web and mobile import
   the same functions, so duplicating those tests per app would test copies,
   not the real code.
2. **The database is the authority.** Trigger/RLS behaviour (illegal task
   transitions, negative stock, immutable approved transactions) is verified
   against a real Postgres, not mocked — see gaps.
3. **No fabricated results.** This document describes what exists and how to
   run it; the current pass/fail state is reported by running the commands
   above, never by assertion.

## What is deliberately not mocked

- Supabase clients in server actions are integration points; unit tests in
  `packages/*` never touch them (they are pure functions by construction).
- `zod` schemas are exercised with real payloads, including hostile input
  (oversized strings, wrong enums, negative quantities).

## Gaps (tracked, not hidden)

| Gap | Why it exists | Plan |
| --- | --- | --- |
| No web component/page tests | The web app's logic lives in server actions and shared packages; DOM tests need Testing Library + jsdom wiring | Add `@testing-library/react` once the first client-heavy flow needs it |
| No E2E (Playwright) | `@playwright/test` is installed, but there is no `playwright.config.ts` and no suite; E2E needs a provisioned Supabase project, seeded users and a running app | Add in the deployment phase: login → create task → submit → review as one journey |
| No RLS integration tests | Same reason: needs a disposable database (`supabase test db` style) | Add `supabase/tests` with pgTAP or a script that applies migrations to a scratch DB |
| No ESLint (v1) | Deferred to keep the initial surface small; `tsc --strict` + Prettier-free formatting checks cover the acute risks | Introduce `eslint` + `eslint-config-next` after the first CI run |

## Adding a test

- Pure logic → put it in `packages/shared` or `packages/validation` next to
  the source, named `*.test.ts`, using the existing `describe/it/expect` style.
- Expo components → `apps/mobile`, `jest-expo` handles the transform.
- Never assert on Supabase responses with hand-written fixtures that
  contradict `supabase/migrations/*.sql` — the schema is the contract.
