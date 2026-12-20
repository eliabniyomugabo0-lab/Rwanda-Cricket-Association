# Phase 2 Design — Document Management, Approval & Digital Signatures

Proposal for approval before any implementation. Companion to
`docs/comprehensive-staff-document-audit.md` (Phase 1). No schema changes
are made by this document.

## 1. Architecture fit

- The existing **personnel** store (`staff_documents`, private
  `staff-documents` bucket) remains the system of record for HR files
  attached to a staff profile. The new **DMS** (`documents`) is the system
  of record for organisational documents (issued/internal/external). The
  two link optionally: `documents.profile_id` may point at the staff member
  a document concerns (e.g. an appointment letter also filed centrally),
  and `staff_documents` gains no new FK in v1 — personnel filing stays
  personnel filing; central issuance stays central. This avoids duplicating
  files or forking verification logic.
- All workflow enforcement is **server-side** (server actions + RLS +
  triggers), mirroring existing patterns (`requirePermission`, service-role
  admin client only inside already-authorised actions, audit triggers).
- Signature stamping (Phase 3c) needs a server-side PDF library.
  **Proposed dependency: `pdf-lib`** (MIT, pure JS, no native build) used
  only in server actions to embed the signer's PNG + printed name/position/
  timestamp/hash block into a *new* version byte-stream. Justification:
  there is no existing PDF capability in the repo; alternatives are a
  native binary (operationally worse on Windows) or a paid provider
  (deferred to the cryptographic track). Cryptographic (PAdES) signing is
  **not** claimed in v1 — `method` distinguishes `visual` from future
  `cryptographic`, and hashes give tamper-evidence only.

## 2. Data model (proposed migrations 00006 + 00007)

### 00006 — DMS core

- `document_categories` — registry: `id, code unique, display_name,
  description, source_kind ('internal'|'external'|'both'), is_active`.
  Seeded: official_letter, management_instruction, appointment_letter,
  employment_contract, internal_circular, official_notice,
  operations_report, development_report, department_report,
  maintenance_request, procurement_request, project_proposal,
  internal_memo, activity_report, promotion_letter, transfer_letter,
  incoming_external, other.
  Also widens `staff_documents.category` CHECK with `promotion_letter`,
  `transfer_letter` (drop/add constraint; additive).
- `documents` — `id, reference_number (RCA-DOC-#### via sequence+trigger),
  title, category_id FK, source ('internal'|'external'), department_id FK
  (owning dept), profile_id FK nullable (subject), status (12-state CHECK,
  §3), current_version_id FK (added after versions), workflow_id FK
  (definition used at submission), submitted_at, issued_at, issued_by,
  created_by, created_at, updated_at`.
- `document_versions` — `id, document_id FK cascade, version int,
  storage_path unique, file_name, mime_type (pdf/jpeg/png), file_size_bytes
  ≤10 MB, sha256 text (hex, computed server-side from stored bytes),
  uploaded_by, created_at`; unique `(document_id, version)`.
  **Immutability trigger**: UPDATE/DELETE on a version referenced by
  `document_signatures` (00007) raises; implemented in 00007 once
  signatures exist (documented ordering dependency).
- `document_workflows` — `id, category_id FK, department_id FK nullable
  (null = all departments), name, is_active, created_by, timestamps`;
  unique partial index on `(category_id, coalesce(department_id,…))` via
  two partial uniques (one for null-dept, one per dept).
- `workflow_steps` — `id, workflow_id FK cascade, step_order int,
  kind ('review'|'approve'|'sign'|'verify'|'issue'), title,
  assignee_kind ('user'|'role'|'department'), assignee_ref text/uuid,
  required bool default true, parallel_group int null, created_at`;
  unique `(workflow_id, step_order)`.
- `document_steps` (per-document snapshot, copied transactionally at
  submission under `SELECT … FOR UPDATE` on the workflow row):
  `id, document_id FK, workflow_step_id FK set null, kind, title,
  assignee_kind, assignee_ref, required, seq, parallel_group,
  status ('pending'|'approved'|'rejected'|'changes_requested'|'signed'|
  'skipped'), acted_by, acted_at, notes, version_id (exact version acted on)`.
- `document_approvals` — audit of review/approve/reject/correction-request
  events: `id, document_id, version_id, step_id, actor_id, decision,
  notes, acted_at`.
- `document_access_permissions` — per-document ACL exceptions:
  `document_id, grantee_kind, grantee_ref, access ('read'|'write'),
  granted_by, created_at`, unique triple.
- `signing_authority_grants` — category-scoped authority config:
  `id, category_id FK, action ('create','upload','review','approve',
  'sign','issue','verify','confidential_read'), grantee_kind
  ('user'|'role'|'department'), grantee_ref (uuid for user/department,
  role name text for role), granted_by, created_at`, unique quadruple.
  Every change flows through the existing `audit_row_change` trigger.
- Reference sequence `document_reference_seq` + `BEFORE INSERT` trigger
  (same pattern as employee numbers, 00004).

### 00005.5/00007 — Signatures

- `staff_signature_profiles` — `id, profile_id unique FK cascade,
  display_name, official_position, department_id FK set null,
  signature_path (signatures bucket), mime_type ('image/png'),
  file_size_bytes ≤2 MB, registered_at, verification_status
  ('pending'|'verified'|'rejected'), verified_by, verified_at,
  verification_notes, is_active bool, revoked_at, revoked_by,
  revocation_reason`. Activation requires `verified` + `is_active`;
  revocation is append-only history (row kept, `is_active=false`).
- `document_signatures` — `id, document_id, version_id, step_id,
  signer_id, signature_profile_id, signer_name, signer_position,
  signer_department_id, method ('visual'|'cryptographic'),
  document_hash (SHA-256 at signing), signed_at, status
  ('valid'|'revoked'), revoked_at/by/reason`.
- Buckets: `documents` (private, 10 MB, pdf/jpeg/png),
  `signatures` (private, 2 MB, png only).
- Immutability trigger (from §00006 note) + RLS deny direct writes to
  `document_signatures` (insert only via gated server action using the
  service-role client after authority + profile checks; reads: signer,
  document readers).

### ERD (text)

```
departments ──< vacancies (existing)
profiles ──< staff_documents ── storage: staff-documents (existing)
profiles ──1:1── staff_signature_profiles ── storage: signatures (new)
document_categories ──< documents ──< document_versions ── storage: documents
documents ──< document_steps ── document_approvals
documents ──< document_signatures >── staff_signature_profiles
documents ──< document_access_permissions
document_categories ──< document_workflows ──< workflow_steps
document_categories ──< signing_authority_grants
documents.department_id ── departments; documents.profile_id ── profiles (subject)
```

## 3. Workflow state machine

Document statuses (spec Part 9): `draft → submitted → under_review →
(awaiting_signature ↔ partially_signed)* → fully_signed → issued`, with
`changes_requested` (from review/approve/sign review), `rejected`
(terminal-ish; resubmission creates new version → back to submitted),
`cancelled` (author/admin, pre-issuance), `revoked` (post-issuance, admin
with reason), `superseded` (a newer issued version exists).

Transition guards live in one pure helper (`@rca/shared`
`document-workflow.ts`: `canTransitionDocument(from,to)`,
`nextStatusAfterStep(...)`) unit-tested in the shared package, enforced
again in server actions. Sequential steps: step N+1 unlocks only when all
required prior steps are complete. Parallel groups (`parallel_group`
equal): members are concurrently actionable; the group completes when all
its required members complete. Non-required steps may be skipped by the
workflow owner (recorded as `skipped`).

## 4. Authority resolution (no hardcoding)

`resolveAuthority(categoryId, action, user)` in a server action helper:
granted iff any `signing_authority_grants` row for the category+action
matches (a) `user` = caller, (b) `role` = caller's role, or
(c) `department` = caller's department **or** a department the caller heads
(`departments.head_id = caller`). Document-level ACLs
(`document_access_permissions`) only *add* read/write, never grant
approve/sign. Step assignees resolve the same way at action time (steps
snapshot the *definition*; the *person* is resolved live, so staff changes
don't strand documents — while the workflow *structure* is snapshotted so
config edits never rewrite in-flight documents). Named officials from the
spec (General Manager / Operations Officer / Development Manager) receive
**no implicit rights**: an administrator must first create their accounts
(email + admin-set password, D19 exists), then grant authority rows, then
they enrol a signature profile which an administrator verifies.

## 5. Signing flow (Phase 3c)

1. Signer opens Signing inbox → document detail (signed-URL preview of the
   exact `version_id`).
2. Server action re-resolves authority for `sign` on the category, checks
   step assignee, checks caller's signature profile (`verified`+`is_active`),
   downloads the version bytes (service client), recomputes SHA-256 and
   compares to the stored hash (mismatch ⇒ refuse, audit `permission_denied`-style event).
3. `pdf-lib` stamps signature PNG + printed block (name, position,
   timestamp, short hash) into a **new version** (`version+1`, supersedes
   the signed-over version for display lineage but the signed-over version
   itself is immutable); hash of the new bytes recorded on the signature row.
   *(Alternative considered: stamp onto a copy stored separately from
   versions — rejected: version chain already models supersession.)*
4. Signature row inserted (append-only RLS), step marked `signed`,
   document status recomputed (`partially_signed`/`fully_signed`); when all
   required sign steps complete and any `issue` step completes → `issued`
   with `issued_at/by`. Notifications via existing `notifications` inserts.
5. Non-PDF versions cannot enter signing steps (submit guard).

## 6. Permission matrix (new codes)

| Code | Meaning | Default grant |
| --- | --- | --- |
| `documents.view` | See DMS dashboard/documents allowed by category ACLs | all roles except external_user (mirrors `department.view` set) |
| `documents.create` | Create/register documents (still needs category authority for submit/sign paths) | super_admin + association_management + operations_manager + department_head |
| `documents.approve` | Act on review/approve steps | resolved per-step; code is the coarse gate |
| `documents.sign` | Act on sign steps (own verified profile required additionally) | resolved per-step |
| `documents.verify` | Verify documents/signatures | super_admin |
| `documents.configure` | Edit categories, workflows, authority grants | super_admin only |
| `documents.confidential` | Read confidential-category contents | per-category grants |

`signing_authority_grants` is the fine-grained layer; codes are the coarse
gate. RLS policies combine owner/step-actor/ACL checks with these codes via
`has_permission()` (existing SECURITY DEFINER helper).

## 7. UI screen plan

| Route | Screen | Notes |
| --- | --- | --- |
| `/documents` | Dashboard + tabs (Overview / Approvals / Signing / Mine) | status tiles, recent issued, pending counts (sidebar badge = approvals+signings awaiting caller) |
| `/documents/new` | Create/upload (source, category, file, metadata, workflow preview) | category picker loads active workflow summary (read-only) |
| `/documents/[id]` | Detail: preview (signed URL), status tracker, versions, approvals/signatures timeline, actions (submit/review/approve/request changes/sign/issue/cancel/revoke) | signed versions read-only with lock note |
| `/settings/documents/authority` | Authority matrix (category × action × grantees) | super_admin; every change audited |
| `/settings/documents/workflows` | Workflow builder (steps, order, parallel groups, activation) | super_admin |
| `/settings/signatures` | My signature profile (enrol/replace, status) | own profile only |
| `/settings/documents/verifications` | Signature enrolment queue + document verifications | verify permission |

Mobile (later slice): lists/inboxes + approve actions; signing from web
only in v1 (camera/screen size + asset security).

## 8. Migration & rollout plan

- `00006_document_management_core.sql` — categories, documents, versions,
  workflows/steps, approvals, ACLs, authority grants, reference sequence,
  bucket `documents`, RLS, audit triggers, staff-documents category widening.
- `00007_document_signatures.sql` — signature profiles, signatures,
  `signatures` bucket + policies, immutability trigger.
- Each reviewed here, then applied **only on explicit approval**
  (`db push --remote --yes`), followed by read-only verification queries
  and the browser E2E. Local `db reset` exercises the full chain for
  development (never against hosted).

## 9. Testing plan

- **Unit**: workflow transition/parallel-completion pure functions
  (`@rca/shared` tests); validation schemas (categories, workflow steps,
  authority grants, signature enrolment).
- **RLS probes** (node script, user JWTs): staff A cannot read staff B's
  confidential document; department grant doesn't leak across departments;
  unsigned user cannot insert signature rows directly; signed version
  update/delete rejected by trigger.
- **Browser E2E**: admin configures workflow (GM-office category:
  creator→reviewer→signer) → officer uploads → reviewer requests changes →
  resubmit v2 → approver approves → two sequential signers sign → issued
  PDF opens with stamps → hash recomputation matches → revoke path with
  reason → superseding version re-runs workflow. Negative: signer without
  authority blocked; admin cannot sign *as* another person; staff cannot
  see confidential category contents.
- **Responsive**: 322px overflow checks (the dashboard grid bug class),
  drawer/dialog behaviour; build + Lighthouse spot-check.

## 10. Assumptions flagged for approval

1. Signable documents are PDF-only in v1; other formats are storable but
   not signable until a PDF version exists.
2. Visual signatures + SHA-256 hash-at-signing in v1; cryptographic PAdES
   via provider is a separate, later procurement/legal decision — the
   `method` column preserves the distinction and UI copy never claims
   legal certification.
3. Delegation (acting for another signatory) is **deferred** — needs
   explicit RCA approval and its own audited table.
4. The three named reference officials get rights only through the
   authority matrix after admin-created accounts + verified signature
   enrolment; nothing is seeded for them.
5. Personnel `staff_documents` and central `documents` coexist with an
   optional staff link; no data migration between them in v1.
