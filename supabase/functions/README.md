# Edge Functions (reserved)

No Edge Functions ship in v1.

Everything that could be an Edge Function runs where it is cheaper to reason
about:

- **Mutations** are Next.js Server Actions with the standard contract
  (see [docs/api.md](../../docs/api.md)).
- **Scheduled/privileged work** that needs the service role belongs in a
  server-only module (`apps/web/lib/supabase/admin.ts`), not in a client.

When a use case genuinely requires an Edge Function (e.g. outbound email or a
webhook receiver), add it here as `supabase/functions/<name>/index.ts`, deploy
with `supabase functions deploy <name>`, and document the secret handling in
[docs/deployment.md](../../docs/deployment.md).
