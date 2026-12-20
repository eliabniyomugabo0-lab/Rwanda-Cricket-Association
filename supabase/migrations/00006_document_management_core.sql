-- ============================================================================
-- RCA Management System — Document Management core (Phase 3a)
-- Migration: 00006_document_management_core.sql
--
-- Central DMS: category registry, documents + versions, configurable
-- workflows, approval records, per-document ACLs and administrator-managed
-- signing authority. Signatures themselves land in 00007. Additive only —
-- personnel files in staff_documents are untouched except widening their
-- category CHECK with promotion/transfer letters. Design:
-- docs/staff-document-management-design.md (approved 2026-12-18).
-- ============================================================================

-- authority_granted() below is defined before signing_authority_grants
-- exists; defer SQL body validation until the tables below are created.
set check_function_bodies = off;

-- Widen personnel document categories (promotion/transfer letters).
alter table public.staff_documents drop constraint staff_documents_category_check;
alter table public.staff_documents
  add constraint staff_documents_category_check
  check (category in (
    'employment_contract', 'appointment_letter', 'national_id',
    'academic_certificate', 'professional_certificate', 'cv_resume',
    'recommendation_letter', 'training_certificate', 'promotion_letter',
    'transfer_letter', 'warning_letter', 'other'));

-- ---------------------------------------------------------------------------
-- Document categories registry
-- ---------------------------------------------------------------------------

create table public.document_categories (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[a-z_]+$'),
  display_name text not null check (length(trim(display_name)) between 2 and 80),
  description text check (description is null or length(description) <= 500),
  source_kind text not null default 'internal'
              check (source_kind in ('internal', 'external', 'both')),
  is_confidential boolean not null default false,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger document_categories_set_updated_at
  before update on public.document_categories
  for each row execute function public.set_updated_at();

insert into public.document_categories (code, display_name, source_kind, is_confidential, description) values
  ('official_letter',       'Official letter',        'internal', false, 'Letters issued by RCA management'),
  ('management_instruction','Management instruction', 'internal', false, 'Instructions from management'),
  ('appointment_letter',    'Appointment letter',     'internal', true,  'Staff appointment letters'),
  ('employment_contract',   'Employment contract',    'internal', true,  'Employment contracts'),
  ('internal_circular',     'Internal circular',      'internal', false, 'Circulars to staff'),
  ('official_notice',       'Official notice',        'internal', false, 'Official notices'),
  ('promotion_letter',      'Promotion letter',       'internal', true,  'Promotion letters'),
  ('transfer_letter',       'Transfer letter',        'internal', true,  'Transfer letters'),
  ('warning_letter',        'Warning letter',         'internal', true,  'Disciplinary warning letters'),
  ('operations_report',     'Operations report',      'internal', false, 'Reports from Operations'),
  ('development_report',    'Development report',     'internal', false, 'Reports from Cricket Development'),
  ('department_report',     'Department report',      'internal', false, 'Departmental reports'),
  ('maintenance_request',   'Maintenance request',    'internal', false, 'Maintenance requests filed as documents'),
  ('procurement_request',   'Procurement request',    'internal', false, 'Procurement requests'),
  ('project_proposal',      'Project proposal',       'both',     false, 'Project proposals (internal or external)'),
  ('internal_memo',         'Internal memo',          'internal', false, 'Internal memoranda'),
  ('activity_report',       'Activity report',        'internal', false, 'Activity reports'),
  ('incoming_external',     'Incoming external document', 'external', false, 'Documents received from outside RCA'),
  ('other',                 'Other',                  'both',     false, 'Other authorised documents')
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- Authority resolution helper (used by RLS policies; mirrors the TS
-- resolver in server actions). SECURITY DEFINER: reads grants/profiles
-- without recursion into their RLS policies.
-- ---------------------------------------------------------------------------

create or replace function public.authority_granted(
  p_category_id uuid,
  p_action text,
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.signing_authority_grants g
      join public.profiles p on p.id = p_user_id
     where g.category_id = p_category_id
       and g.action = p_action
       and (
         (g.grantee_kind = 'user' and g.grantee_ref = p_user_id::text)
         or (g.grantee_kind = 'role' and g.grantee_ref = p.role)
         or (g.grantee_kind = 'department' and (
              g.grantee_ref = p.department_id::text
              or exists (select 1 from public.departments d
                          where d.id::text = g.grantee_ref and d.head_id = p_user_id)
         ))
       )
  );
$$;

-- ---------------------------------------------------------------------------
-- Documents + versions
-- ---------------------------------------------------------------------------

create table public.documents (
  id                uuid primary key default gen_random_uuid(),
  reference_number  text unique,
  title             text not null check (length(trim(title)) between 2 and 200),
  category_id       uuid not null references public.document_categories (id),
  source            text not null default 'internal' check (source in ('internal', 'external')),
  department_id     uuid references public.departments (id) on delete set null,
  profile_id        uuid references public.profiles (id) on delete set null,
  status            text not null default 'draft' check (status in (
                      'draft', 'submitted', 'under_review', 'changes_requested',
                      'rejected', 'awaiting_signature', 'partially_signed',
                      'fully_signed', 'issued', 'cancelled', 'revoked', 'superseded')),
  current_version_id uuid,
  workflow_id       uuid,
  author_id         uuid references public.profiles (id) on delete set null,
  submitted_at      timestamptz,
  issued_at         timestamptz,
  issued_by         uuid references public.profiles (id) on delete set null,
  issued_by_position text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index idx_documents_status on public.documents (status, created_at desc);
create index idx_documents_category on public.documents (category_id);
create index idx_documents_department on public.documents (department_id);
create index idx_documents_author on public.documents (author_id);

create trigger documents_set_updated_at
  before update on public.documents
  for each row execute function public.set_updated_at();

create sequence public.document_reference_seq;

create or replace function public.assign_document_reference()
returns trigger
language plpgsql
as $$
begin
  if new.reference_number is null or trim(new.reference_number) = '' then
    new.reference_number := 'RCA-DOC-' || lpad(nextval('public.document_reference_seq')::text, 4, '0');
  end if;
  return new;
end;
$$;

create trigger documents_assign_reference
  before insert on public.documents
  for each row execute function public.assign_document_reference();

create table public.document_versions (
  id              uuid primary key default gen_random_uuid(),
  document_id     uuid not null references public.documents (id) on delete cascade,
  version         integer not null check (version >= 1),
  storage_path    text not null unique,
  file_name       text not null check (length(trim(file_name)) between 1 and 255),
  mime_type       text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  file_size_bytes bigint not null check (file_size_bytes > 0 and file_size_bytes <= 10485760),
  sha256          text check (sha256 is null or sha256 ~ '^[a-f0-9]{64}$'),
  uploaded_by     uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  unique (document_id, version)
);

create index idx_document_versions_document on public.document_versions (document_id, version desc);

alter table public.documents
  add constraint fk_documents_current_version
  foreign key (current_version_id) references public.document_versions (id) on delete set null;

-- ---------------------------------------------------------------------------
-- Workflows (definitions) — configured by administrators, snapshotted
-- onto each document at submission (document_steps below).
-- ---------------------------------------------------------------------------

create table public.document_workflows (
  id            uuid primary key default gen_random_uuid(),
  category_id   uuid not null references public.document_categories (id) on delete cascade,
  department_id uuid references public.departments (id) on delete cascade,
  name          text not null check (length(trim(name)) between 2 and 120),
  is_active     boolean not null default true,
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create unique index doc_workflows_category_global
  on public.document_workflows (category_id) where department_id is null;
create unique index doc_workflows_category_dept
  on public.document_workflows (category_id, department_id) where department_id is not null;

create trigger document_workflows_set_updated_at
  before update on public.document_workflows
  for each row execute function public.set_updated_at();

alter table public.documents
  add constraint fk_documents_workflow
  foreign key (workflow_id) references public.document_workflows (id) on delete set null;

create table public.workflow_steps (
  id             uuid primary key default gen_random_uuid(),
  workflow_id    uuid not null references public.document_workflows (id) on delete cascade,
  step_order     integer not null check (step_order >= 1),
  kind           text not null check (kind in ('review', 'approve', 'sign', 'verify', 'issue')),
  title          text not null check (length(trim(title)) between 2 and 120),
  assignee_kind  text not null check (assignee_kind in ('user', 'role', 'department')),
  assignee_ref   text not null check (length(trim(assignee_ref)) between 1 and 100),
  required       boolean not null default true,
  parallel_group integer,
  signature_placement text not null default 'last_bottom_right'
                   check (signature_placement in ('last_bottom_right', 'first_bottom_right', 'last_bottom_left')),
  created_at     timestamptz not null default now(),
  unique (workflow_id, step_order)
);

create index idx_workflow_steps_workflow on public.workflow_steps (workflow_id, step_order);

-- Per-document snapshot of the steps that applied at submission.
create table public.document_steps (
  id              uuid primary key default gen_random_uuid(),
  document_id     uuid not null references public.documents (id) on delete cascade,
  workflow_step_id uuid references public.workflow_steps (id) on delete set null,
  kind            text not null check (kind in ('review', 'approve', 'sign', 'verify', 'issue')),
  title           text not null,
  assignee_kind   text not null check (assignee_kind in ('user', 'role', 'department')),
  assignee_ref    text not null,
  required        boolean not null default true,
  seq             integer not null check (seq >= 1),
  parallel_group  integer,
  signature_placement text not null default 'last_bottom_right'
                  check (signature_placement in ('last_bottom_right', 'first_bottom_right', 'last_bottom_left')),
  status          text not null default 'pending'
                  check (status in ('pending', 'approved', 'rejected', 'changes_requested', 'signed', 'skipped')),
  acted_by        uuid references public.profiles (id) on delete set null,
  acted_at        timestamptz,
  version_id      uuid references public.document_versions (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index idx_document_steps_document on public.document_steps (document_id, seq);

create trigger document_steps_set_updated_at
  before update on public.document_steps
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Approval events (audit of review decisions)
-- ---------------------------------------------------------------------------

create table public.document_approvals (
  id         uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  version_id uuid references public.document_versions (id) on delete set null,
  step_id    uuid references public.document_steps (id) on delete set null,
  actor_id   uuid references public.profiles (id) on delete set null,
  decision   text not null check (decision in ('review', 'approve', 'reject', 'changes_requested')),
  notes      text check (notes is null or length(notes) <= 1000),
  acted_at   timestamptz not null default now()
);

create index idx_document_approvals_document on public.document_approvals (document_id, acted_at desc);

-- ---------------------------------------------------------------------------
-- Document templates (reusable starting points; optional source PDF)
-- ---------------------------------------------------------------------------

create table public.document_templates (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (length(trim(name)) between 2 and 120),
  category_id    uuid not null references public.document_categories (id) on delete cascade,
  department_id  uuid references public.departments (id) on delete set null,
  title_template text check (title_template is null or length(trim(title_template)) <= 200),
  description    text check (description is null or length(description) <= 1000),
  storage_path   text unique,
  file_name      text,
  mime_type      text check (mime_type is null or mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  file_size_bytes bigint check (file_size_bytes is null or (file_size_bytes > 0 and file_size_bytes <= 10485760)),
  created_by     uuid references public.profiles (id) on delete set null,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create trigger document_templates_set_updated_at
  before update on public.document_templates
  for each row execute function public.set_updated_at();

-- Supporting attachments on a DMS document (separate from signed versions).
create table public.document_attachments (
  id              uuid primary key default gen_random_uuid(),
  document_id     uuid not null references public.documents (id) on delete cascade,
  storage_path    text not null unique,
  file_name       text not null check (length(trim(file_name)) between 1 and 255),
  mime_type       text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  file_size_bytes bigint not null check (file_size_bytes > 0 and file_size_bytes <= 10485760),
  uploaded_by     uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now()
);

create index idx_document_attachments_document on public.document_attachments (document_id);

-- ---------------------------------------------------------------------------
-- Per-document ACL exceptions + signing authority configuration
-- ---------------------------------------------------------------------------

create table public.document_access_permissions (
  id            uuid primary key default gen_random_uuid(),
  document_id   uuid not null references public.documents (id) on delete cascade,
  grantee_kind  text not null check (grantee_kind in ('user', 'role', 'department')),
  grantee_ref   text not null check (length(trim(grantee_ref)) between 1 and 100),
  access        text not null check (access in ('read', 'write')),
  granted_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (document_id, grantee_kind, grantee_ref, access)
);

create table public.signing_authority_grants (
  id          uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.document_categories (id) on delete cascade,
  action      text not null check (action in (
                'create', 'upload', 'review', 'approve',
                'sign', 'issue', 'verify', 'confidential_read')),
  grantee_kind text not null check (grantee_kind in ('user', 'role', 'department')),
  grantee_ref  text not null check (length(trim(grantee_ref)) between 1 and 100),
  granted_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (category_id, action, grantee_kind, grantee_ref)
);

create index idx_authority_grants_category on public.signing_authority_grants (category_id, action);

-- ---------------------------------------------------------------------------
-- Permission codes + role grants (coarse gate; fine-grained authority
-- lives in signing_authority_grants above)
-- ---------------------------------------------------------------------------

insert into public.permissions (code, module, description) values
  ('documents.view',        'documents', 'View the document management module'),
  ('documents.create',      'documents', 'Create and register documents'),
  ('documents.approve',     'documents', 'Act on review/approve workflow steps'),
  ('documents.sign',        'documents', 'Act on sign workflow steps (verified signature profile also required)'),
  ('documents.verify',      'documents', 'Verify documents and signature profiles'),
  ('documents.configure',   'documents', 'Configure categories, workflows and signing authority'),
  ('documents.confidential','documents', 'Read confidential-category documents')
on conflict (code) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
  from public.roles r
  cross join public.permissions p
 where r.name = 'super_admin'
   and p.code in ('documents.view', 'documents.create', 'documents.approve',
                  'documents.sign', 'documents.verify', 'documents.configure',
                  'documents.confidential')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
  from public.roles r
  join public.permissions p on p.code = 'documents.view'
 where r.name in ('association_management', 'operations_manager', 'department_head')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
  from public.roles r
  join public.permissions p on p.code in ('documents.view', 'documents.create')
 where r.name = 'association_management'
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
  from public.roles r
  join public.permissions p on p.code in ('documents.view', 'documents.create', 'documents.approve', 'documents.sign')
 where r.name = 'operations_manager'
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
  from public.roles r
  join public.permissions p on p.code in ('documents.view', 'documents.create', 'documents.approve', 'documents.sign')
 where r.name = 'department_head'
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Private storage bucket for DMS files
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'documents', 'documents', false,
  10485760, -- 10 MB
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Document visibility helper (SECURITY DEFINER avoids RLS recursion
-- between documents and its child tables; mirrors the policies below).
-- ---------------------------------------------------------------------------

create or replace function public.can_read_document(p_document_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.has_permission('documents.confidential'), false)
    or exists (
      select 1
        from public.documents d
        join public.document_categories c on c.id = d.category_id
        join public.profiles p on p.id = p_user_id
       where d.id = p_document_id
         and (
           d.author_id = p_user_id
           or d.profile_id = p_user_id
           or not c.is_confidential
           or public.authority_granted(d.category_id, 'confidential_read', p_user_id)
           or exists (
             select 1 from public.document_access_permissions a
              where a.document_id = d.id
                and a.access in ('read', 'write')
                and (
                  (a.grantee_kind = 'user' and a.grantee_ref = p_user_id::text)
                  or (a.grantee_kind = 'role' and a.grantee_ref = p.role)
                  or (a.grantee_kind = 'department' and a.grantee_ref = p.department_id::text)
                )
           )
           or exists (
             select 1 from public.document_steps s
              where s.document_id = d.id
                and s.status = 'pending'
                and (
                  (s.assignee_kind = 'user' and s.assignee_ref = p_user_id::text)
                  or (s.assignee_kind = 'role' and s.assignee_ref = p.role)
                  or (s.assignee_kind = 'department' and (
                        s.assignee_ref = p.department_id::text
                        or exists (select 1 from public.departments hd
                                    where hd.id::text = s.assignee_ref and hd.head_id = p_user_id)
                      ))
                )
           )
         )
    );
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.document_categories enable row level security;
alter table public.documents enable row level security;
alter table public.document_versions enable row level security;
alter table public.document_workflows enable row level security;
alter table public.workflow_steps enable row level security;
alter table public.document_steps enable row level security;
alter table public.document_approvals enable row level security;
alter table public.document_access_permissions enable row level security;
alter table public.signing_authority_grants enable row level security;
alter table public.document_templates enable row level security;
alter table public.document_attachments enable row level security;

-- Categories: readable by document viewers; writable by configurators.
create policy document_categories_select on public.document_categories
  for select to authenticated
  using (coalesce(public.has_permission('documents.view'), false));

create policy document_categories_write on public.document_categories
  for all to authenticated
  using (coalesce(public.has_permission('documents.configure'), false))
  with check (coalesce(public.has_permission('documents.configure'), false));

-- Documents: department.view gate + (author / subject / ACL / non-confidential
-- category / confidential authority). Writes: author (draft lifecycle in
-- app code) or configurators or authority-granted creators.
create policy documents_select on public.documents
  for select to authenticated
  using (
    coalesce(public.has_permission('documents.view'), false)
    and public.can_read_document(id, auth.uid())
  );

create policy documents_insert on public.documents
  for insert to authenticated
  with check (
    author_id = auth.uid()
    and (
      coalesce(public.has_permission('documents.configure'), false)
      or public.authority_granted(category_id, 'create', auth.uid())
      or (
        coalesce(public.has_permission('documents.create'), false)
        and not exists (
          select 1 from public.signing_authority_grants g
           where g.category_id = documents.category_id and g.action = 'create'
        )
      )
    )
  );

create policy documents_update on public.documents
  for update to authenticated
  using (
    author_id = auth.uid()
    or coalesce(public.has_permission('documents.configure'), false)
  )
  with check (
    author_id = auth.uid()
    or coalesce(public.has_permission('documents.configure'), false)
  );

create policy documents_delete on public.documents
  for delete to authenticated
  using (coalesce(public.has_permission('documents.configure'), false));

-- Versions: readable with the parent document; writable by author/configure.
create policy document_versions_select on public.document_versions
  for select to authenticated
  using (public.can_read_document(document_versions.document_id, auth.uid()));

create policy document_versions_insert on public.document_versions
  for insert to authenticated
  with check (
    coalesce(public.has_permission('documents.configure'), false)
    or exists (
      select 1 from public.documents d
       where d.id = document_versions.document_id and d.author_id = auth.uid()
    )
  );

-- Workflows/steps definitions: readable by viewers; configurable by admins.
create policy document_workflows_select on public.document_workflows
  for select to authenticated
  using (coalesce(public.has_permission('documents.view'), false));

create policy document_workflows_write on public.document_workflows
  for all to authenticated
  using (coalesce(public.has_permission('documents.configure'), false))
  with check (coalesce(public.has_permission('documents.configure'), false));

create policy workflow_steps_select on public.workflow_steps
  for select to authenticated
  using (coalesce(public.has_permission('documents.view'), false));

create policy workflow_steps_write on public.workflow_steps
  for all to authenticated
  using (coalesce(public.has_permission('documents.configure'), false))
  with check (coalesce(public.has_permission('documents.configure'), false));

-- Document steps (snapshot): readable with parent; writable by configurators
-- (state transitions are performed by gated server actions).
create policy document_steps_select on public.document_steps
  for select to authenticated
  using (
    public.can_read_document(document_steps.document_id, auth.uid())
    or acted_by = auth.uid()
  );

create policy document_steps_write on public.document_steps
  for all to authenticated
  using (coalesce(public.has_permission('documents.configure'), false))
  with check (coalesce(public.has_permission('documents.configure'), false));

-- Approvals: readable with parent; insert only as yourself.
create policy document_approvals_select on public.document_approvals
  for select to authenticated
  using (
    public.can_read_document(document_approvals.document_id, auth.uid())
    or actor_id = auth.uid()
  );

create policy document_approvals_insert on public.document_approvals
  for insert to authenticated
  with check (actor_id = auth.uid());

-- ACL exceptions: self-matching reads; writes by configurators/document author.
create policy document_acl_select on public.document_access_permissions
  for select to authenticated
  using (
    coalesce(public.has_permission('documents.configure'), false)
    or (grantee_kind = 'user' and grantee_ref = auth.uid()::text)
    or (grantee_kind = 'role' and grantee_ref = (select role from public.profiles where id = auth.uid()))
    or (grantee_kind = 'department' and grantee_ref = (select department_id::text from public.profiles where id = auth.uid()))
    or exists (select 1 from public.documents d where d.id = document_access_permissions.document_id and d.author_id = auth.uid())
  );

create policy document_acl_write on public.document_access_permissions
  for all to authenticated
  using (
    coalesce(public.has_permission('documents.configure'), false)
    or exists (select 1 from public.documents d where d.id = document_access_permissions.document_id and d.author_id = auth.uid())
  )
  with check (
    coalesce(public.has_permission('documents.configure'), false)
    or exists (select 1 from public.documents d where d.id = document_access_permissions.document_id and d.author_id = auth.uid())
  );

-- Authority configuration: configurators only, both directions.
create policy signing_authority_select on public.signing_authority_grants
  for select to authenticated
  using (coalesce(public.has_permission('documents.configure'), false));

create policy signing_authority_write on public.signing_authority_grants
  for all to authenticated
  using (coalesce(public.has_permission('documents.configure'), false))
  with check (coalesce(public.has_permission('documents.configure'), false));

-- Storage objects: path is <document_id>/<file>. Read follows the parent
-- document's visibility; write requires authority (checked again in actions).
create policy document_templates_select on public.document_templates
  for select to authenticated
  using (coalesce(public.has_permission('documents.view'), false));

create policy document_templates_write on public.document_templates
  for all to authenticated
  using (coalesce(public.has_permission('documents.configure'), false))
  with check (coalesce(public.has_permission('documents.configure'), false));

create policy document_attachments_select on public.document_attachments
  for select to authenticated
  using (public.can_read_document(document_attachments.document_id, auth.uid()));

create policy document_attachments_insert on public.document_attachments
  for insert to authenticated
  with check (
    uploaded_by = auth.uid()
    and (
      coalesce(public.has_permission('documents.configure'), false)
      or exists (
        select 1 from public.documents d
         where d.id = document_attachments.document_id and d.author_id = auth.uid()
      )
    )
  );

create policy document_attachments_delete on public.document_attachments
  for delete to authenticated
  using (
    uploaded_by = auth.uid()
    or coalesce(public.has_permission('documents.configure'), false)
  );

create policy documents_bucket_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'documents'
    and (
      exists (
        select 1 from public.document_versions v
          join public.documents d on d.id = v.document_id
         where v.storage_path = storage.objects.name
      )
      or exists (
        select 1 from public.document_attachments a
         where a.storage_path = storage.objects.name
           and public.can_read_document(a.document_id, auth.uid())
      )
      or (
        (storage.foldername(name))[1] = 'templates'
        and coalesce(public.has_permission('documents.view'), false)
      )
    )
  );

create policy documents_bucket_write on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'documents'
    and (
      coalesce(public.has_permission('documents.configure'), false)
      or (
        (storage.foldername(name))[1] = 'templates'
        and coalesce(public.has_permission('documents.configure'), false)
      )
      or exists (
        select 1 from public.documents d
         where d.id::text = (storage.foldername(name))[1] and d.author_id = auth.uid()
      )
    )
  );

create policy documents_bucket_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'documents'
    and coalesce(public.has_permission('documents.configure'), false)
  )
  with check (
    bucket_id = 'documents'
    and coalesce(public.has_permission('documents.configure'), false)
  );

create policy documents_bucket_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'documents'
    and coalesce(public.has_permission('documents.configure'), false)
  );

set check_function_bodies = on;
