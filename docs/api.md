# API

The RCA system does **not** expose a bespoke REST API. Clients talk to three
interfaces, and every one of them is guarded by the same authorisation stack
(authentication → permission check → Zod validation → Row Level Security).

```
┌───────────────┐   1. direct reads    ┌────────────────────┐
│ Web (RSC)     │ ───────────────────► │ Supabase PostgREST │
│ Mobile (Query)│   RLS-scoped client  │ + Auth + Storage   │
└──────┬────────┘                      └─────────▲──────────┘
       │  2. mutations (Server Actions)          │
       │  validate → write → revalidate         │ 3. one Route Handler
       └─────────────────────────────────────────┴── GET /reports/export
```

## 1. Direct reads (PostgREST)

Both apps query Supabase tables directly with the caller's session:

- **Web**: server components build a cookie-authenticated client
  (`lib/supabase/server.ts`), so every `.select()` runs under RLS.
- **Mobile**: TanStack Query wraps `supabase.from(...).select(...)` calls with
  the JWT session from `lib/supabase.ts`.

There is no read endpoint to keep in sync, and no query can return rows the
caller's role is not allowed to see — RLS decides, not the UI.

## 2. Server Actions (mutations)

Every mutating feature lives in `app/(authed)/*/actions.ts` and follows one
contract:

```ts
'use server';

export async function createThingAction(input: unknown): Promise<ActionResult> {
  try {
    await requirePermission('thing.create');   // 1. authenticate + authorise
    const values = validate(createThingSchema, input); // 2. shared Zod schema
    const supabase = await createClient();     // 3. RLS client (never service role)
    const { data, error } = await supabase.from('things').insert(values).select('id').single();
    if (error) return fail(error.message);     // 4. no internals leaked
    revalidatePath('/things');                 // 5. refresh affected routes
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not create the thing.');
  }
}
```

Rules that hold for every action:

| Rule | Why |
| --- | --- |
| `input` is typed `unknown` and parsed with the shared schema | A server action is a public HTTP endpoint — client validation is convenience only |
| Permission is checked with `requirePermission`, then again by RLS | Defence in depth; the DB is the authority |
| Writes go through the cookie/JWT client, never the service role | Service role is reserved for true admin operations (`lib/supabase/admin.ts`) |
| Return type is a discriminated `ActionResult` | Forms render alert banners and field errors without parsing exceptions |
| Success calls `revalidatePath` | Server-rendered lists stay correct without manual refreshes |

`ActionResult` shape:

```ts
{ ok: true;  data?: { id?: string } }
{ ok: false; error: { message: string; details?: Record<string, string[]> } }
```

`details` maps field names to Zod messages, so forms highlight the offending
inputs.

### Exception: notifications

The three notification actions (`markReadAction`, `markAllReadAction`,
`deleteNotificationAction`) are bound directly to plain `<form action={…}>`
elements. React's `form action` type discards return values, so they resolve
to `void`, log failures server-side, and rely on `revalidatePath` to refresh
the inbox. See [decisions.md](decisions.md).

## 3. Route Handlers

There is exactly one: **`GET /reports/export`** (FR-08).

| Part | Value |
| --- | --- |
| Query | `module`, `format=csv`, `from?`, `to?` (validated by `exportRequestSchema`) |
| Authorisation | `requirePermission('report.export')` before any data is touched |
| Data access | Cookie-authenticated RLS client — an export contains only rows the caller may already read |
| Response | `text/csv; charset=utf-8` + `Content-Disposition: attachment` + `Cache-Control: private, no-store` |
| Errors | Standard `ApiError` JSON envelope with the matching status code |

Future JSON endpoints should use the `apiRoute()` wrapper from `lib/api.ts`
so they inherit the same envelope.

## Response envelope & error codes

Success (Route Handlers):

```json
{ "ok": true, "data": { "items": [], "page": 1, "pageSize": 20, "total": 0, "totalPages": 1 } }
```

Failure:

```json
{ "ok": false, "error": { "code": "validation_error", "message": "…", "details": { "email": ["Invalid email"] } } }
```

| `code` | HTTP | Produced by |
| --- | --- | --- |
| `bad_request` | 400 | Malformed parameters, missing related records (FK violation) |
| `unauthorized` | 401 | No session / expired session |
| `forbidden` | 403 | Missing permission, deactivated profile, RLS denial (42501) |
| `not_found` | 404 | Missing row |
| `conflict` | 409 | Unique violation (23505), illegal state transition |
| `validation_error` | 422 | Zod rejected the payload |
| `rate_limited` | 429 | Reserved |
| `internal_error` | 500 | Anything unexpected — never includes internals |

The mapping lives in `packages/shared/src/errors.ts` (`AppError`); Supabase
error codes are normalised by `toAppError`.

## Authentication

| | Web | Mobile |
| --- | --- | --- |
| Sign-in | `signInWithPassword` via Server Action | `signInWithPassword` from `lib/auth.tsx` |
| Session storage | Cookies (`@supabase/ssr`), refreshed by `middleware.ts` | `AsyncStorage` (SecureStore's 2 KB JWT limit ruled it out) |
| Gate | `middleware.ts` redirect + `(authed)/layout.tsx` + `requireUser()` | Route-group layouts redirect before a screen renders |
| Sign-out | Server action → `auth.signOut()` → cookie cleared | `auth.signOut()` → storage cleared → redirect |

Deactivating a profile sets `status != 'active'` **and** bans the auth user, so
the next request fails at the authentication layer; layouts additionally check
profile status.

## Realtime & notifications

`notifications` is in the `supabase_realtime` publication. The current UIs
invalidate via TanStack Query after mutations; subscribing to realtime inserts
is a documented follow-up ([deployment.md](deployment.md)).
