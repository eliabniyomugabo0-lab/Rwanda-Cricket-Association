# Phase 1 Audit — Comprehensive Staff Profiles, Document Management, Approval & Digital Signatures

> **Status update (2026-12-23):** This report is an earlier baseline. The
> repository now includes migrations `00006_document_management_core.sql`
> and `00007_document_signatures.sql`, plus DMS routes for document
> creation, approvals, signing, profile verification, workflows and
> authority configuration. Visual PDF signatures and SHA-256 version hashes
> are implemented; they are not cryptographic PDF signatures. The current
> slice additionally binds new signature records to the generated signed
> PDF version and checks uploaded PDF/JPEG/PNG signatures, names and sizes
> server-side. Historical signature rows are not migrated or rewritten.
> Office conversion, drag-and-drop signature placement, general uploaded-
> file verification, certificate-based signing and mobile signing remain
> incomplete. Hosted migration status remains unverified from this workspace.

**Status: AUDIT ONLY.** No code, schema, or hosted-database changes were made
for this report. Sources: codebase inspection (migrations 00001–00005, web/
mobile apps, shared packages) cross-checked with read-only queries against
the hosted project `dobzgerjknypvdhotcgk` on 2026-12-18.

> Operational note: the local `.next` build directory was wiped during
> recovery from racing build processes, so no server is currently running.
> Rebuild + restart happens at implementation time (Phase 3) or on request.

## 1. Current architecture summary

- **Monorepo** (npm workspaces): `apps/web` (Next.js 16, App Router, proxy.ts
  auth gate), `apps/mobile` (Expo Router + React Native Paper), shared
  packages `@rca/types` (enums/domain), `@rca/shared` (constants,
  permissions, utils), `@rca/validation` (Zod), `@rca/design-tokens`
  (CSS variables + RN colours).
- **Backend**: hosted Supabase (Postgres + Auth + Storage + RLS). Migrations
  00001–00005 applied. Business rules enforced server-side (RLS + triggers);
  permission codes seeded in DB and mirrored in `@rca/shared` (`ROLE_PERMISSIONS`).
- **Auth**: email/password (admin-set per user, D19) + OAuth buttons wired
  (providers not yet enabled in Supabase). Session verified locally via
  JWKS claims in proxy/layout with `getUser()` fallback. Profile rows created
  by `handle_new_user` trigger; `profiles_protect_privileges` trigger guards
  role/email/id changes.
- **Audit**: `audit_logs` + generic `audit_row_change` triggers on sensitive
  tables; `record_auth_event` RPC for auth events (incl. `password_reset`).

## 2. Existing database tables (hosted, verified)

27 public tables: `announcements, audit_logs, department_members,
departments, events, facilities, inventory_categories, inventory_items,
inventory_transactions, maintenance_requests, notifications, permissions,
profiles, role_permissions, roles, staff_correction_requests,
staff_documents, staff_education, staff_emergency_contacts,
staff_employment_history, staff_experience, task_assignments,
task_attachments, task_comments, task_submissions, tasks, vacancies`.

Key relationships: `profiles ↔ departments` (circular FK, `head_id` +
`department_id`), `profiles → department_members` (history with `left_at`),
`profiles → staff_*` (cascade), `staff_education.certificate_document_id →
staff_documents`, `staff_documents.supersedes_id → staff_documents` (version
chain), `vacancies → departments`, `tasks → task_assignments/profiles`.

**Absent**: any central `documents`, `document_categories`,
`document_versions`, `document_workflows`, `workflow_steps`,
`document_approvals`, `document_signatures`, `staff_signature_profiles`,
or authority-configuration tables (verified in migrations and hosted DB).

## 3. Roles & permissions (existing)

Six roles (`super_admin, association_management, operations_manager,
department_head, staff, external_user`). Live `staff.*` codes in DB:
`staff.view, staff.create, staff.update, staff.deactivate,
staff.documents.manage, staff.documents.verify, staff.confidential.view,
staff.corrections.review`. There is **no HR role** and **no per-category
signing authority** — document rights today are global codes, not
category-scoped or person-scoped assignments.

**Named reference persons check**: Emmanuel Byiringiro, Damascene
Hagenimana and Landry Rurangwa have **no user/profile accounts** in the
hosted project (read-only query returned 0 rows). Signature enrolment for
them therefore depends on administrators first creating their accounts
(email + admin-set password — capability exists since D19). No signature
images exist and none must be invented.

## 4. Existing document & storage implementation

| Bucket | Visibility | Size | Policy model |
| --- | --- | --- | --- |
| `avatars` | public | 2 MB | owner-folder write (`<uid>/…`) |
| `task-attachments` | private | 10 MB | task visibility/edit rights via folder = task id |
| `staff-documents` | private | 10 MB | `staff.documents.manage` write; read = manager or document owner (row exists with matching path) |

`staff_documents` (personnel files) supports: 9 categories, title, file
type/size, issue/expiry dates, `uploaded_by`, verification
(pending/verified/rejected + notes + verifier + timestamp), versioning via
`supersedes_id`/`is_current`. Files open via 60-second signed URLs minted
after RLS-backed reads. **Category gaps vs the new spec**: `promotion_letter`
and `transfer_letter` are not in the CHECK list.

There is no central DMS: no internal/external document sources, no reference
numbers for documents, no submission/review/approval/signature workflow
states (only verification pending/verified/rejected), no general document
search/inbox, and no PDF generation or hashing anywhere in the codebase
(verified by search: no `signature`/`workflow` code in web app or migrations).

## 5. Requirement-by-requirement gap analysis

### Part 2 — Staff profiles: largely implemented (previous upgrade)
- ✔ Employee ID auto-generated (`RCA-####`, sequence + trigger, 00004)
- ✔ Personal info (names incl. middle/legal, DOB, gender, marital, phones,
  work + personal email, address) — confidential fields gated to self /
  `staff.confidential.view` at both render and RSC-payload level
- ✔ Employment info (position ≠ position_status ≠ employment_status ≠
  employment_type, department, supervisor, work location, hire date,
  contract dates, computed RCA tenure)
- ✔ Education (multiple, certificate link to documents)
- ✔ Experience (multiple, computed total years excluding RCA service)
- ✔ Personnel documents (private bucket, verify, versions, signed URLs)
- ✔ Emergency contacts (multiple, single-primary constraint, restricted)
- ✔ Employment history (trigger-appended hire/transfer/reassignment/
  role/status rows; old rows closed, never overwritten)
- ✔ Correction requests (self-service submit, reviewer approve-applies)
- ✔ Admin-set per-user passwords + admin reset (D19)
- ◐ Profile photo: upload exists (avatars bucket); shown on profile card
- ✘ Experience *level* as a stored field (derivable from pooled years;
  not a column today)

### Parts 3–9 — Document management & signatures: missing
- ✘ Central DMS for RCA-issued, department-produced and external documents
- ✘ Document category registry + sources (internal/external)
- ✘ Admin-configurable authority per category (create/upload/review/
  approve/sign/issue/verify/access) by user, role, or department
- ✘ Workflow definitions (steps, signatories, order, sequential/parallel,
  activation) with snapshot-on-document semantics
- ✘ Signature profiles (enrolment, verification, activation/revocation,
  secure signature assets) — avatars must never be reused as signatures
- ✘ Signing workflow (submit → review → approve/correct → sign → issue),
  reference numbers, 12-status lifecycle
- ✘ Signed-version immutability, SHA-256 hash-at-signing, tamper detection
- ✘ Visual signature stamping / final PDF generation; cryptographic PDF
  signatures (requires a provider + legal review — must not be claimed)
- ✘ Approval/Signing inboxes, authority/workflow configuration screens,
  document verification as a DMS-wide function

## 6. Proposed database changes (for Phase 2 design, not yet implemented)

Additive migration(s) only, following existing conventions:

- `document_categories` registry (code, display name, source kind,
  is_active) seeded from the spec's categories **including**
  `promotion_letter`/`transfer_letter`; `staff_documents.category` stays a
  personnel-file classification (optionally FK-linked to the registry later).
- `documents` (central DMS: reference_number `RCA-DOC-####` via sequence,
  category FK, source internal/external, author/department, status,
  current version FK, issued_at, metadata) + `document_versions`
  (storage_path, mime/size, SHA-256 hash, uploaded_by, timestamps) +
  `document_access_permissions` (per-document ACL grants).
- `document_workflows` (per category + optional department scope, active)
  and `workflow_steps` (step kind review/approve/sign/verify/issue,
  assignee type user/role/department, required flag, sequence, parallel
  group). **Snapshot**: at submission, copy the applicable workflow steps
  onto the document (`document_workflow_snapshots`/`document_steps`) so
  later admin changes never rewrite in-flight documents.
- `document_approvals` (step, actor, decision, notes, acted_at, version
  signed/approved) and `document_signatures` (signer, signature_profile,
  position-at-signing snapshot, method `visual`|`cryptographic`, document
  hash at signing, timestamp, status). Signed versions are immutable:
  RLS + trigger deny updates/deletes on rows referenced by signature rows;
  corrections create a new version and re-run the workflow.
- `staff_signature_profiles` (profile_id unique, display name, official
  position, department, signature asset path in a new **private**
  `signatures` bucket, registered_at, verification status, verified_by/at,
  active/revoked) — enrolment requires admin verification before activation;
  nobody can activate or use another person's profile (RLS + action checks;
  delegation, if ever approved, gets its own audited table — not in v1 scope).
- `signing_authority` configuration tables (category × action × grantee
  kind user/role/department) replacing any hardcoding; every change written
  to `audit_logs` via the existing auditor trigger pattern.
- Extend `audit_row_change` triggers to all new sensitive tables.

## 7. Proposed UI changes (Phase 2 detail)

Desktop-first modules under the existing shell: **Documents** dashboard
(status tiles, recent, my pending approvals/signatures), **Document details**
(preview via signed URL, version history, approval/signature timeline,
status tracker), **New/Upload document** (source + category drives the
workflow preview), **Approvals inbox**, **Signing inbox** (signs with own
verified profile only), **Signature profile** (own enrolment + admin
verification queue), **Workflow configuration**, **Signing authority**
(admin matrix), **Verification queue**, **Audit history** (extend existing
audit page). Staff profile keeps its personnel Documents section, optionally
linking to central documents. All screens responsive (existing tokens,
drawer nav, scrollable tables); mobile gets inboxes + approve/sign actions
in a later slice (no signature *capture* on mobile in v1 — signatories sign
from web; mobile shows status/notifications).

## 8. Security & RLS recommendations

- Default-deny RLS on every new table; storage policies mirror row policies
  (folder = document/profile id, permission checks server-side via
  `has_permission` where role-based, row-existence checks where owner-based).
- Authority resolution happens in **server actions** against the config
  tables (never client-side role checks alone); RLS backs it for reads/writes.
- Signature assets: private bucket, read only by the profile owner and
  `staff.documents.verify`-equivalent signatory admins; signing actions
  verify the caller's *own active* signature profile server-side.
- Hash-at-signing: store SHA-256 of the exact version bytes; verification
  recomputes and compares (tamper evidence without legal claims).
- Admins configure authority but **cannot sign as others** — no impersonation
  path in any action; delegation excluded from v1.
- Audit every authority/workflow change, approval, signature, issuance,
  revocation via `audit_logs` triggers + explicit RPC events.

## 9. Migration risks

- **CHECK-constraint widening** for document categories (promotion/transfer
  letters) must be additive (`DROP`/`ADD` in 00004-style shim or new
  migration) — never edit applied migrations.
- **RLS recursion**: policies on new tables referencing `has_permission()`
  are safe (SECURITY DEFINER, already used); storage policies must avoid
  querying tables whose policies call back into storage.
- **Workflow snapshots** must be copied transactionally at submission;
  concurrent admin edits mid-submission need row locks (`SELECT … FOR UPDATE`
  in the submit action) to avoid torn snapshots.
- **PDF generation** is the largest unknown: stamping a visual signature
  into PDF bytes needs a vetted library (proposal in Phase 2, with licence
  and bundle-size review) or a storage/edge-function approach; cryptographic
  signing needs a provider decision + legal review and is explicitly
  **out of scope for claiming validity** in v1.
- This machine's filesystem makes Turbopack dev compiles slow (minutes);
  production builds are the reliable verification path.

## 10. Phased implementation plan (proposed)

1. **Phase 2 (design)**: schema ERD, workflow state machine, permission
   matrix per category, screen wireframes/flows, PDF/hash decision,
   migration list. *(This report is the Phase 1 gate.)*
2. **Phase 3a**: migration(s) — categories, documents, versions, workflows,
   steps, approvals, signatures, signature profiles, authority config,
   bucket + RLS. Read-only verification queries; push only on approval.
3. **Phase 3b**: DMS UI — dashboard, create/upload, details/preview,
   version history, approval inbox.
4. **Phase 3c**: signature enrolment + admin verification, signing inbox,
   visual stamping + hash-at-signing, issuance; notifications wired into
   the existing notification system.
5. **Phase 3d**: authority/workflow configuration screens + audit views;
   vacancies link-out only where already present.
6. **Phase 4**: tests (validation units, RLS probes via service/user
   clients, signing-permission negatives), responsive checks, docs
   (`docs/staff-profile-management.md` extension + D20 ADR), manual-setup
   checklist (enable providers, enrol named signatories by admin-created
   accounts — **no accounts or signatures are pre-created**).

**Awaiting approval to proceed to Phase 2 (design proposal).**
