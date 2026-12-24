# Database

PostgreSQL via Supabase. Migrations run in order:

1. `00001_initial_schema.sql` — core schema, helpers, triggers and indexes
2. `00002_rbac_seed.sql` — roles, permissions, role_permissions, initial storage
3. `00003_rls_policies.sql` — core Row Level Security policies
4. `00004_staff_profile_completion.sql` — staff profile and employment history
5. `00005_fix_history_end_date.sql` — employment history date correction
6. `00006_document_management_core.sql` — central DMS and document workflows
7. `00007_document_signatures.sql` — signature profiles and visual signatures
8. `00008_communication_c1_inapp.sql` — in-app preferences and delivery ledger
9. `00009_role_permission_audit.sql` — permission and audit extensions
10. `00010_inventory_management_workflows.sql` — stock request and asset workflows
11. `00011_notification_center_extensions.sql` — notification event catalogue
12. `00012_website_communications.sql` — private website messages (local change;
    do not assume it has been applied to any hosted database)

`seed.sql` is **demo-only** data (password `RcaDemo!2026`) — never load it
into production.

## Supabase CLI

The root `supabase` development dependency provides the CLI. Local database
commands require Docker:

- `npm run db:local:start` / `npm run db:local:stop`
- `npm run db:status:local` / `npm run db:status:remote`
- `npm run db:push:local`
- `npm run db:push:remote:dry-run` to preview, then `npm run db:push:remote`
  only after confirming the target and reviewing every pending migration.

The configured remote project is production. Its migration history must be
checked before pushing; the CLI does not apply migrations automatically.

## Design choices

- **`TEXT` + `CHECK` constraints instead of PostgreSQL enums.** New values
  ship as a migration without an enum type lock; the constraint text mirrors
  the TypeScript unions in `@rca/types` exactly.
- **UUID primary keys** on every table — safe to generate client-side,
  unguessable, and mergeable across environments.
- **`updated_at` maintained by trigger** (`set_updated_at`) so no client can
  forget it.
- **References are assigned by trigger** (`RCA-T-0001`, `RCA-M-0001`), never
  by application code, so numbers stay gap-free and unique.

## Tables (20)

| Group | Tables |
| --- | --- |
| RBAC | `roles`, `permissions`, `role_permissions` |
| Identity | `profiles` |
| Structure | `departments`, `department_members` |
| Work | `tasks`, `task_assignments`, `task_comments`, `task_attachments`, `task_submissions` |
| Stock | `inventory_categories`, `inventory_items`, `inventory_transactions` |
| Assets | `facilities`, `maintenance_requests` |
| Communication & notifications | `events`, `notifications`, `announcements`, `notification_preferences`, `notification_templates`, `notification_deliveries`, `communication_messages`, `communication_recipients` |
| Documents & signatures | `document_categories`, `documents`, `document_versions`, `document_workflows`, `workflow_steps`, `document_steps`, `document_approvals`, `document_signatures`, `staff_signature_profiles`, `signing_authority_grants`, `document_access_permissions`, `document_templates`, `document_attachments` |
| Governance | `audit_logs` |

`profiles` holds application identity only — auth credentials stay in
`auth.users`. A trigger (`handle_new_user`) creates the profile row from
auth metadata on sign-up.

## Invariants enforced by triggers

| Trigger / function | Rule |
| --- | --- |
| `handle_new_user` | Creates a `profiles` row for every new auth user |
| `protect_profile_privileges` | Only privileged code may change `role` / `status` |
| `tasks_assign_reference` | Assigns `RCA-T-0001`-style references on insert |
| `enforce_task_transition` | Validates the task state machine, reviewer-only outcomes (`completed`, `rejected`, `under_review`), assignee-only progression (`accepted`, `in_progress`, `submitted`), stamps `completed_at` |
| `apply_inventory_transaction_for` | Applies a transaction's quantity delta — **the only way stock changes** |
| pending-approval path | `pending` transactions change nothing until approved |
| `guard_inventory_transaction_immutable` | Approved transactions can never be edited or deleted |
| `guard_inventory_quantity` | Rejects any direct `quantity` update outside a transaction |
| notification fan-out | Assignment, status change, announcement and low-stock events create notification rows |
| `notify_announcement_recipients` | Announcements fan out to their audience (all / department) |
| `audit_row_change` | Writes `audit_logs` rows for sensitive table changes |
| `record_auth_event` | Records authentication events for the audit trail |

Because these live in the database, the web app, the mobile app and any
future integration all get identical enforcement.

## Task state machine

Mirrors `TASK_STATUS_TRANSITIONS` in `packages/types/src/enums.ts`:

```
draft ──► assigned ──► accepted ──► in_progress ──► submitted ──► under_review ──► completed
  │           │            │             │              │              │
  └───────────┴────────────┴─────────────┴──► cancelled  └──► rejected ─┴──► rejected
                                     rejected ──► assigned | in_progress
                                     cancelled ──► draft
```

Illegal transitions raise `Illegal task status transition: x -> y` from the
`tasks_enforce_transition` trigger, regardless of which client attempted it.

## Row Level Security

RLS is enabled on every table (loop in `00003_rls_policies.sql`). Policy
layers, from cheap to specific:

1. **`has_permission(code)`** — resolves `auth.uid()` → profile role →
   `role_permissions`. Used for coarse gates (`inventory.view`,
   `facility.manage`, `report.view`, …).
2. **Ownership checks** — `notifications` are strictly `user_id = auth.uid()`;
   comments require `author_id = auth.uid()` on insert.
3. **Task visibility helpers** — `can_view_task`, `can_edit_task`,
   `is_task_assignee`, `is_department_head` combine ownership, assignment
   and department membership.
4. **Reviewer/approver gates** — `task.review`, `inventory.approve` guard
   the corresponding UPDATE policies.

Service-role connections bypass RLS by design; that key exists only in
server-side modules and never in client bundles.

## Storage

| Bucket | Contents | Access |
| --- | --- | --- |
| `avatars` | Profile photos | Authenticated read; owner-scoped write, ≤ 2 MB images |
| `task-attachments` | Task files | Read for task viewers; write for assignees/creators, ≤ 10 MB |
| `documents` | Private DMS files | RLS-backed document access; short-lived signed URLs, ≤ 10 MB PDF/JPG/PNG |
| `signatures` | Signature profile PNGs | Private; owner writes, authorized verifiers read, ≤ 2 MB |

Bucket policies live in `00002_rbac_seed.sql` (public flag, MIME allow-list,
size limits) with `storage.objects` policies in `00003_rls_policies.sql`.

## Indexing & performance

- Every foreign key is indexed, plus status/priority/date columns used by
  list filters (`idx_tasks_status`, `idx_inv_transactions_item`, …).
- Full-text search index on `tasks.title` (GIN, `to_tsvector('english')`).
- List pages always `.range()` page windows and cap option queries
  (`OPTION_SCAN_LIMIT`) — no unbounded reads in a request path.
- Dashboard counts use `count: 'exact', head: true`; comparisons PostgREST
  cannot express (e.g. `quantity <= minimum_stock`) use documented bounded
  reads (≤ 500 rows) instead of RPCs.

## Realtime

`notifications` is included in the `supabase_realtime` publication, so
subscribing clients receive new notifications as they are inserted.
