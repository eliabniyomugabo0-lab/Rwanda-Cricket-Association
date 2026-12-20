# Staff Profile Management — Audit & Design

Upgrade of the staff module into a comprehensive HR-oriented profile system.
Owner-approved decisions (2026-12-16): comprehensive detail · marital status
optional · confidential documents restricted · employment history preserved ·
employee ID system-generated · staff self-access + correction requests ·
document verification by authorised HR · vacancies in a separate module.

## 1. Audit findings (existing system)

| Area | Current state |
| --- | --- |
| Identity | `profiles` (1:1 with `auth.users`, created by `handle_new_user` trigger from auth metadata). Holds names, email, phone, avatar_url, position (free text), employee_number (manual, unique), account `status`, `employee_status` (active/inactive/on_leave), hire_date, bio, department_id, role. |
| Organisation | `departments` + `department_members` (membership history with `left_at`; `profiles.department_id` is the primary pointer kept in sync by app code). |
| RBAC | DB-seeded `permissions`/`role_permissions` + shared `ROLE_PERMISSIONS`. Roles: super_admin, association_management, operations_manager, department_head, staff, external_user. **There is no HR role** — `staff.update` is effectively super_admin-only today. |
| RLS | `profiles`: select own or `staff.view`; update own or `staff.update`; privileged-field trigger (`protect_profile_privileges`) blocks role/email/id changes without `user.roles.manage`. Departments: view/manage split. Storage: `avatars` (public read, owner folder write), `task-attachments` (private, task-scoped). |
| Staff UI | Directory (search, account-status tabs, paging), profile detail (About, department history, assigned tasks), create/edit form, activate/deactivate/suspend, admin-set initial password + admin password reset (D19). No education/experience/documents/emergency/history/corrections. |
| Gaps vs requirements | No DOB/gender/marital/personal email/address/supervisor/contracts; employee_number manual; no education/experience/documents/emergency/history/correction persistence; directory lacks employee-status + position filters and employee-ID search. |

## 2. Design decisions

1. **Current employment stays on `profiles`** (position, department, role,
   statuses, hire_date, employee_number). A separate `staff_employment` copy
   would duplicate mutable facts and drift; instead **`staff_employment_history`**
   appends an immutable row on every relevant change (trigger, SECURITY
   DEFINER so it cannot be blocked by RLS or forged by clients) plus a `hire`
   row on creation. History timestamps: `effective_date` + `end_date` are
   maintainable by HR via the same update flow later; the trigger closes the
   previous row's `end_date` when a new assignment begins.
2. **Employee ID**: DB sequence + `BEFORE INSERT` trigger assign
   `RCA-####` (zero-padded 4, grows naturally) when blank — admin-supplied
   numbers are still honoured. Existing rows backfilled from the sequence
   seeded above the current maximum.
3. **New tables** (all UUID PKs, FKs to profiles, `created_at/updated_at`,
   `set_updated_at` triggers where mutable): `staff_education`,
   `staff_experience`, `staff_documents` (metadata; file in private bucket),
   `staff_emergency_contacts`, `staff_employment_history`,
   `staff_correction_requests`, `vacancies`. `staff_education.certificate_document_id`
   → `staff_documents` (added after both tables exist).
4. **Storage**: new private bucket `staff-documents` (10 MB, PDF/JPEG/PNG).
   Object paths `<profile_id>/<uuid>-<filename>`. Read via short-lived signed
   URLs (60s) minted by server actions after permission checks — never public
   URLs. Replacements create a new row (`version+1`, `supersedes_id`, previous
   row `is_current=false`); history is preserved.
5. **Confidentiality is row-level + column-selective**: RLS cannot hide
   columns, so sensitive profile columns (DOB, personal email, address,
   emergency contacts, documents) are only *rendered/selected into client
   props* for the owner or holders of `staff.confidential.view` /
   `staff.documents.*`. The underlying rows remain RLS-protected regardless.
6. **Corrections**: staff submit field-level requests against their own
   profile; reviewers (`staff.corrections.review`) approve (applied via the
   service-role client inside the gated action, since reviewers may lack
   `staff.update`) or reject with notes. Request history is preserved.
7. **Vacancies** are a separate `vacancies` table + `/vacancies` module linked
   to departments — never fake employee profiles.

## 3. New permission codes (seeded by migration 00004)

| Code | Meaning | super_admin | association_management |
| --- | --- | --- | --- |
| `staff.documents.manage` | Upload/replace/delete staff documents | ✓ | — |
| `staff.documents.verify` | Verify/reject documents with notes | ✓ | — |
| `staff.confidential.view` | View emergency contacts + sensitive personal fields of others | ✓ | — |
| `staff.corrections.review` | Approve/reject profile correction requests | ✓ | ✓ |

Grants live in the DB (`role_permissions`) and mirror `ROLE_PERMISSIONS` in
`@rca/shared`. Further HR roles can be granted these codes in the DB without
code changes. `staff.update` continues to gate education/experience edits;
department heads/staff edit nothing directly (corrections workflow instead).

## 4. RLS matrix (new tables)

| Table | Select | Insert/Update/Delete |
| --- | --- | --- |
| staff_education / staff_experience | self, or `staff.update` | `staff.update` |
| staff_documents | `staff.documents.manage`, or the document's owner | manage; verify-only update for `staff.documents.verify` (status/notes columns guarded in action + trigger-era RLS keeps row access) |
| staff_emergency_contacts | self, or `staff.confidential.view` | `staff.confidential.view` |
| staff_employment_history | self, or `staff.view` | — (trigger-only, append-only) |
| staff_correction_requests | requester, profile owner, or `staff.corrections.review` | insert: owner only; update: reviewer |
| vacancies | `department.view` | `department.manage` |
| storage `staff-documents` | manage, or owner via own folder + matching row | manage only |

## 5. Migration & rollout

- **00004_staff_profile_completion.sql** — additive only: new columns, new
  tables, sequence/trigger, history trigger, bucket + storage policies,
  permission seeds/grants, indexes. No existing data is rewritten except
  backfilling NULL employee numbers. Applied migrations 00001–00003 are not
  edited (00001/00002 carry only pre-application fixes from the initial
  push: `check_function_bodies`, permission-code regex).
- Rollout: review → (owner approval) → `supabase db push --remote --yes` →
  verify counts via read-only queries → browser E2E.
- Local development: `supabase start` + `db reset` exercises 00001–00004 +
  `seed.sql` (seed §1 now also populates a few profile-completion fields).

## 6. UI structure (staff profile page)

Anchor-tab sections on the existing detail page: Overview (existing cards) ·
Personal information (confidential-gated) · Employment (current record +
supervisor + contract + computed RCA tenure) · Education · Experience
(computed total years vs RCA years) · Documents (verification badges,
upload/replace/verify/delete, signed-URL view) · Emergency contacts
(confidential) · Employment history timeline · Correction requests
(self submit; reviewer approve/reject). Edit forms reuse `StaffForm`
(extended with the new fields + avatar upload); directory gains
employee-status + position filters and employee-ID search.

## 7. Assumptions flagged for management approval

- Controlled vocabularies not previously defined by RCA: gender
  (female/male/other/prefer_not_to_say), marital status
  (single/married/divorced/widowed/other), employment type
  (full_time/part_time/contract/seasonal/intern/volunteer), position status
  (substantive/acting/interim), education levels, document categories and
  vacancy statuses — all CHECK-constrained and centralised in
  `@rca/types` enums so they can be adjusted in one place.
- "Authorised HR" is mapped to the new permission codes (super_admin today);
  no new system role is introduced.
- Association management does **not** receive confidential-document access
  by default.

## 8. Testing results (executed 2026-12-17/18)

- **Typechecks**: validation, web and mobile all pass (`error TS` scan clean
  on all workspaces incl. shared/types).
- **Unit tests**: `@rca/validation` 20/20 (7 new: admin-set password
  required on create, weak-password rejection, contract-date refine,
  education/experience date refines, document size/mime bounds, correction
  field whitelist).
- **Production build** passes (28 routes incl. `/vacancies`).
- **Live E2E against production** (admin browser session):
  - Admin created `coach.test@rca.rw` via Staff → Add staff member with an
    admin-set initial password and Operations department →
    **employee number auto-assigned (`RCA-0018`)**, profile created,
    **hire history row written**.
  - Education (University of Rwanda, BSc, 2018–2022), experience
    (Test Sports Ltd) and an emergency contact were added via the profile
    UI and persisted.
  - Document uploaded to the private `staff-documents` bucket and
    registered; **Verify** with notes flipped it to Verified with
    `verified_by/at` recorded; owner can open it via signed URL.
  - Position change (Assistant Coach → Head Coach) appended a history row;
    HR edits never overwrite prior rows.
  - Coach signed in with the admin-set password (**Welcome Back, Test!**),
    submitted a phone correction request; admin approved → applied to the
    profile. Admin password reset → coach's **old password rejected,
    new password accepted**.
  - Staff-role viewer (`staff.one`) sees restricted placeholders for
    personal/emergency/documents, and sensitive values (personal phone,
    document titles, emergency names) are absent from the rendered HTML
    **and** the RSC payload (documents query skipped entirely when
    unauthorised; panel props sanitized). Work email/phone remain
    directory-visible by design.
  - Vacancy created via UI (Assistant Coach, Operations, Open) and listed.
  - Responsive: no horizontal page overflow at 322px on dashboard (after
    explicit `grid-cols-1` tracks — previously implicit tracks sized to
    the SVG chart's min-content and overflowed), staff, vacancies or
    profile pages; tables scroll inside `.table-scroll`; dialogs are
    bottom-sheets on mobile; mobile drawer + search shortcut verified.
  - The E2E also caught and fixed two defects before sign-off: the
    same-day history close-out violating `end_date >= effective_date`
    (migration 00005) and `createStaffAction` nulling the
    trigger-assigned employee number.
- Test account and its uploaded file were deleted after the run.

## 9. Remaining manual setup & limitations

- **Applied**: migrations 00004 + 00005 are live on the hosted project.
  Fresh environments: `supabase db push` applies 00001–00005 in order.
- **Optional**: grant `staff.documents.*` / `staff.confidential.view` to a
  future HR role in `role_permissions` (DB-only change; mirror in
  `ROLE_PERMISSIONS` for UI hints).
- Mobile app shows the new own-profile fields read-only; full profile
  editing (education/documents) remains web-only for now.
- Document verification notes are visible to anyone who can read the
  document row (owner/admins) — intended.
- Employment-history `reason` is captured by the trigger as NULL (triggers
  cannot ask); HR can annotate later via a future admin tool.

