-- ============================================================================
-- RCA Management System — digital signature profiles & signing records
-- Migration: 00007_document_signatures.sql
--
-- A signature profile is an administrator-verified enrolment of a staff
-- member's signature representation (private PNG asset). Signing actions
-- (server-side, Phase 3c) verify the caller's own active profile before
-- use; admins configure authority but can never sign as someone else.
-- Visual signatures + SHA-256 hash-at-signing in v1; cryptographic PAdES
-- signing is a later provider/legal decision (method column preserves
-- the distinction). Design: docs/staff-document-management-design.md.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Signature profiles (one per staff member)
-- ---------------------------------------------------------------------------

create table public.staff_signature_profiles (
  id                  uuid primary key default gen_random_uuid(),
  profile_id          uuid not null unique references public.profiles (id) on delete cascade,
  display_name        text not null check (length(trim(display_name)) between 2 and 161),
  official_position   text not null check (length(trim(official_position)) between 2 and 120),
  department_id       uuid references public.departments (id) on delete set null,
  signature_path      text not null unique,
  mime_type           text not null default 'image/png' check (mime_type = 'image/png'),
  file_size_bytes     bigint not null check (file_size_bytes > 0 and file_size_bytes <= 2097152),
  registered_at       timestamptz not null default now(),
  verification_status text not null default 'pending'
                      check (verification_status in ('pending', 'verified', 'rejected')),
  verification_notes  text check (verification_notes is null or length(verification_notes) <= 500),
  verified_by         uuid references public.profiles (id) on delete set null,
  verified_at         timestamptz,
  is_active           boolean not null default false,
  revoked_at          timestamptz,
  revoked_by          uuid references public.profiles (id) on delete set null,
  revocation_reason   text check (revocation_reason is null or length(revocation_reason) <= 500),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create trigger staff_signature_profiles_set_updated_at
  before update on public.staff_signature_profiles
  for each row execute function public.set_updated_at();

-- Verification/activation fields may only be changed by users holding
-- documents.verify (or documents.configure). Self-service edits to the
-- asset/display fields remain allowed for the owner via RLS below.
create or replace function public.protect_signature_verification()
returns trigger
language plpgsql
as $$
begin
  if new.verification_status is distinct from old.verification_status
     or new.verified_by is distinct from old.verified_by
     or new.verified_at is distinct from old.verified_at
     or new.is_active is distinct from old.is_active
     or new.revoked_at is distinct from old.revoked_at
     or new.revoked_by is distinct from old.revoked_by
     or new.revocation_reason is distinct from old.revocation_reason then
    if coalesce(public.has_permission('documents.verify'), false) = false
       and coalesce(public.has_permission('documents.configure'), false) = false then
      raise exception 'Only authorised verifiers may change signature verification state';
    end if;
  end if;
  return new;
end;
$$;

create trigger staff_signature_profiles_protect_verification
  before update on public.staff_signature_profiles
  for each row execute function public.protect_signature_verification();

-- ---------------------------------------------------------------------------
-- Signature records (append-only evidence of signing events)
-- ---------------------------------------------------------------------------

create table public.document_signatures (
  id                  uuid primary key default gen_random_uuid(),
  document_id         uuid not null references public.documents (id) on delete cascade,
  version_id          uuid not null references public.document_versions (id) on delete restrict,
  step_id             uuid references public.document_steps (id) on delete set null,
  signer_id           uuid not null references public.profiles (id) on delete restrict,
  signature_profile_id uuid not null references public.staff_signature_profiles (id) on delete restrict,
  signer_name         text not null,
  signer_position     text not null,
  signer_department_id uuid references public.departments (id) on delete set null,
  method              text not null check (method in ('visual', 'cryptographic')),
  document_hash       text not null check (document_hash ~ '^[a-f0-9]{64}$'),
  signed_at           timestamptz not null default now(),
  status              text not null default 'valid' check (status in ('valid', 'revoked')),
  revoked_at          timestamptz,
  revoked_by          uuid references public.profiles (id) on delete set null,
  revocation_reason   text check (revocation_reason is null or length(revocation_reason) <= 500)
);

create index idx_document_signatures_document on public.document_signatures (document_id, signed_at);

-- Signed versions are immutable: any version referenced by a signature
-- row can neither be updated nor deleted. Corrections after signing must
-- create a new version and repeat the workflow.
create or replace function public.protect_signed_version()
returns trigger
language plpgsql
as $$
begin
  if exists (select 1 from public.document_signatures s where s.version_id = old.id) then
    raise exception 'Signed document versions are immutable';
  end if;
  return old;
end;
$$;

create trigger document_versions_immutable_when_signed
  before update or delete on public.document_versions
  for each row execute function public.protect_signed_version();

-- ---------------------------------------------------------------------------
-- Private bucket for signature assets
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'signatures', 'signatures', false,
  2097152, -- 2 MB
  array['image/png']
)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.staff_signature_profiles enable row level security;
alter table public.document_signatures enable row level security;

-- Signature profiles: owner reads own; verifiers/configurators read all.
create policy signature_profiles_select on public.staff_signature_profiles
  for select to authenticated
  using (
    profile_id = auth.uid()
    or coalesce(public.has_permission('documents.verify'), false)
    or coalesce(public.has_permission('documents.configure'), false)
  );

create policy signature_profiles_insert on public.staff_signature_profiles
  for insert to authenticated
  with check (profile_id = auth.uid());

create policy signature_profiles_update on public.staff_signature_profiles
  for update to authenticated
  using (
    profile_id = auth.uid()
    or coalesce(public.has_permission('documents.verify'), false)
    or coalesce(public.has_permission('documents.configure'), false)
  )
  with check (
    profile_id = auth.uid()
    or coalesce(public.has_permission('documents.verify'), false)
    or coalesce(public.has_permission('documents.configure'), false)
  );

-- Signature records: readable with the parent document or as the signer;
-- insertable only as yourself (server actions additionally enforce
-- authority + step state); revocable only by configurators.
create policy document_signatures_select on public.document_signatures
  for select to authenticated
  using (
    signer_id = auth.uid()
    or public.can_read_document(document_signatures.document_id, auth.uid())
  );

create policy document_signatures_insert on public.document_signatures
  for insert to authenticated
  with check (signer_id = auth.uid());

create policy document_signatures_revoke on public.document_signatures
  for update to authenticated
  using (coalesce(public.has_permission('documents.configure'), false))
  with check (coalesce(public.has_permission('documents.configure'), false));

-- Signature assets: owner writes own folder <profile_id>/…; reads for
-- owner and verifiers/configurators. Never public.
create policy signatures_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'signatures'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or coalesce(public.has_permission('documents.verify'), false)
      or coalesce(public.has_permission('documents.configure'), false)
    )
  );

create policy signatures_write on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'signatures'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy signatures_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'signatures'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'signatures'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy signatures_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'signatures'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ---------------------------------------------------------------------------
-- Audit trail: generic row-change auditor on every sensitive DMS table.
-- (audit_logs.action vocabulary is shared; actor = auth.uid() already
-- enforced inside audit_row_change.)
-- ---------------------------------------------------------------------------

create trigger audit_documents
  after insert or update or delete on public.documents
  for each row execute function public.audit_row_change();

create trigger audit_document_versions
  after insert or update or delete on public.document_versions
  for each row execute function public.audit_row_change();

create trigger audit_document_steps
  after insert or update or delete on public.document_steps
  for each row execute function public.audit_row_change();

create trigger audit_document_approvals
  after insert or update or delete on public.document_approvals
  for each row execute function public.audit_row_change();

create trigger audit_document_signatures
  after insert or update or delete on public.document_signatures
  for each row execute function public.audit_row_change();

create trigger audit_signature_profiles
  after insert or update or delete on public.staff_signature_profiles
  for each row execute function public.audit_row_change();

create trigger audit_signing_authority_grants
  after insert or update or delete on public.signing_authority_grants
  for each row execute function public.audit_row_change();

create trigger audit_document_workflows
  after insert or update or delete on public.document_workflows
  for each row execute function public.audit_row_change();

create trigger audit_workflow_steps
  after insert or update or delete on public.workflow_steps
  for each row execute function public.audit_row_change();

create trigger audit_document_access_permissions
  after insert or update or delete on public.document_access_permissions
  for each row execute function public.audit_row_change();
