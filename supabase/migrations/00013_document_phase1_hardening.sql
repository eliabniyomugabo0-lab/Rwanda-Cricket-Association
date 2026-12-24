-- RCA DMS Phase 1 hardening.
-- Additive/forward-only: preserve all existing document, workflow, signature,
-- audit, and Storage records. Historical signature provenance remains NULL
-- where it cannot be established reliably.

alter table public.documents
  add column replaces_document_id uuid references public.documents (id) on delete restrict,
  add column workflow_round integer not null default 1,
  add constraint documents_not_self_replacement
    check (replaces_document_id is null or replaces_document_id <> id),
  add constraint documents_workflow_round_positive
    check (workflow_round > 0);

create unique index idx_documents_replacement on public.documents (replaces_document_id)
  where replaces_document_id is not null and status <> 'cancelled';

alter table public.document_steps
  add column workflow_round integer not null default 1,
  add constraint document_steps_workflow_round_positive check (workflow_round > 0);

create index idx_document_steps_active_round
  on public.document_steps (document_id, workflow_round, seq);

alter table public.document_signatures
  add column input_version_id uuid references public.document_versions (id) on delete restrict,
  add column input_sha256 text check (input_sha256 is null or input_sha256 ~ '^[a-f0-9]{64}$'),
  add column output_version_id uuid references public.document_versions (id) on delete restrict,
  add column output_sha256 text check (output_sha256 is null or output_sha256 ~ '^[a-f0-9]{64}$');

alter table public.document_signatures
  drop constraint if exists document_signatures_method_check;

alter table public.document_signatures
  add constraint document_signatures_method_check check (method = 'visual');

create unique index idx_document_signatures_step_once
  on public.document_signatures (step_id)
  where step_id is not null;

-- Direct table writes are replaced by narrowly-scoped actions/RPCs below.
drop policy if exists documents_update on public.documents;
drop policy if exists documents_delete on public.documents;
drop policy if exists document_versions_insert on public.document_versions;
drop policy if exists document_steps_write on public.document_steps;
drop policy if exists document_approvals_insert on public.document_approvals;
drop policy if exists document_signatures_insert on public.document_signatures;

drop policy if exists signature_profiles_insert on public.staff_signature_profiles;
create policy signature_profiles_insert on public.staff_signature_profiles
  for insert to authenticated
  with check (
    profile_id = auth.uid()
    and verification_status = 'pending'
    and not is_active
    and verified_by is null
    and verified_at is null
    and revoked_at is null
    and revoked_by is null
  );

drop policy if exists documents_bucket_update on storage.objects;
create policy documents_bucket_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'documents'
    and coalesce(public.has_permission('documents.configure'), false)
    and not exists (
      select 1
        from public.document_signatures s
        join public.document_versions v on v.id = s.version_id
       where v.storage_path = storage.objects.name
    )
    and not exists (
      select 1
        from public.document_signatures s
        join public.document_versions v on v.id = s.input_version_id
       where v.storage_path = storage.objects.name
    )
  )
  with check (
    bucket_id = 'documents'
    and coalesce(public.has_permission('documents.configure'), false)
    and not exists (
      select 1
        from public.document_signatures s
        join public.document_versions v on v.id = s.version_id
       where v.storage_path = storage.objects.name
    )
    and not exists (
      select 1
        from public.document_signatures s
        join public.document_versions v on v.id = s.input_version_id
       where v.storage_path = storage.objects.name
    )
  );

drop policy if exists documents_bucket_delete on storage.objects;
create policy documents_bucket_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'documents'
    and coalesce(public.has_permission('documents.configure'), false)
    and not exists (
      select 1
        from public.document_signatures s
        join public.document_versions v on v.id = s.version_id
       where v.storage_path = storage.objects.name
    )
    and not exists (
      select 1
        from public.document_signatures s
        join public.document_versions v on v.id = s.input_version_id
       where v.storage_path = storage.objects.name
    )
  );

create or replace function public.dms_user_has_permission(p_user_id uuid, p_code text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.profiles p
      join public.roles r on r.name = p.role
      join public.role_permissions rp on rp.role_id = r.id
      join public.permissions perm on perm.id = rp.permission_id
     where p.id = p_user_id
       and p.status = 'active'
       and perm.code = p_code
  );
$$;

revoke all on function public.dms_user_has_permission(uuid, text) from public, anon, authenticated;
grant execute on function public.dms_user_has_permission(uuid, text) to service_role;

create or replace function public.dms_step_is_assigned(p_step_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.document_steps s
      join public.profiles p on p.id = p_user_id and p.status = 'active'
     where s.id = p_step_id
       and (
         (s.assignee_kind = 'user' and s.assignee_ref = p_user_id::text)
         or (s.assignee_kind = 'role' and s.assignee_ref = p.role)
         or (
           s.assignee_kind = 'department'
           and (
             s.assignee_ref = p.department_id::text
             or exists (
               select 1 from public.departments d
                where d.id::text = s.assignee_ref and d.head_id = p_user_id
             )
           )
         )
       )
  );
$$;

revoke all on function public.dms_step_is_assigned(uuid, uuid) from public, anon, authenticated;
grant execute on function public.dms_step_is_assigned(uuid, uuid) to service_role;

create or replace function public.dms_step_is_unlocked(p_step_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.document_steps target where target.id = p_step_id)
     and not exists (
       select 1
         from public.document_steps target
         join public.document_steps prior
           on prior.document_id = target.document_id
          and prior.workflow_round = target.workflow_round
        where target.id = p_step_id
          and prior.id <> target.id
          and prior.required
          and prior.status not in ('approved', 'signed', 'skipped')
          and prior.seq < target.seq
          and (
            prior.parallel_group is null
            or target.parallel_group is null
            or prior.parallel_group < target.parallel_group
          )
     );
$$;

revoke all on function public.dms_step_is_unlocked(uuid) from public, anon, authenticated;
grant execute on function public.dms_step_is_unlocked(uuid) to service_role;

create or replace function public.dms_derived_document_status(p_document_id uuid, p_round integer)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_required integer;
  v_incomplete integer;
  v_sign_steps integer;
  v_signed_steps integer;
  v_non_sign_incomplete integer;
begin
  select
    count(*) filter (where required and kind <> 'issue'),
    count(*) filter (
      where required and kind <> 'issue'
        and status not in ('approved', 'signed', 'skipped')
    ),
    count(*) filter (where required and kind = 'sign'),
    count(*) filter (where required and kind = 'sign' and status = 'signed'),
    count(*) filter (
      where required and kind not in ('sign', 'issue')
        and status not in ('approved', 'signed', 'skipped')
    )
  into v_required, v_incomplete, v_sign_steps, v_signed_steps, v_non_sign_incomplete
  from public.document_steps
  where document_id = p_document_id
    and workflow_round = p_round;

  if v_required = 0 then return 'fully_signed'; end if;
  if v_sign_steps = 0 then
    return case when v_incomplete = 0 then 'fully_signed' else 'under_review' end;
  end if;
  if v_signed_steps = v_sign_steps then
    return case when v_incomplete = 0 then 'fully_signed' else 'under_review' end;
  end if;
  if v_signed_steps > 0 then return 'partially_signed'; end if;
  if v_non_sign_incomplete = 0 then return 'awaiting_signature'; end if;
  return 'under_review';
end;
$$;

revoke all on function public.dms_derived_document_status(uuid, integer) from public, anon, authenticated;
grant execute on function public.dms_derived_document_status(uuid, integer) to service_role;

create or replace function public.guard_dms_document_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_replacement_category uuid;
  v_replacement_status text;
  v_signature_context text := current_setting('app.dms_signature_write_authorized', true);
begin
  if new.replaces_document_id is not null then
    if new.replaces_document_id = new.id then
      raise exception 'A document cannot replace itself';
    end if;
    select category_id, status into v_replacement_category, v_replacement_status
      from public.documents
     where id = new.replaces_document_id;
    if not found or v_replacement_status not in ('issued', 'superseded') then
      raise exception 'A correction must link to an issued document';
    end if;
    if new.category_id <> v_replacement_category then
      raise exception 'A replacement document must keep the original category';
    end if;
    if not exists (
      select 1
        from public.documents original
       where original.id = new.replaces_document_id
         and original.source = new.source
         and original.department_id is not distinct from new.department_id
         and original.profile_id is not distinct from new.profile_id
    ) then
      raise exception 'A replacement document must retain the original source, department, and staff link';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    if new.replaces_document_id is distinct from old.replaces_document_id then
      raise exception 'Document replacement lineage is immutable';
    end if;

    if new.status is distinct from old.status and not (
      (old.status = 'draft' and new.status in ('submitted', 'cancelled'))
      or (old.status = 'submitted' and new.status in ('under_review', 'changes_requested', 'rejected', 'cancelled'))
      or (old.status = 'under_review' and new.status in ('changes_requested', 'rejected', 'awaiting_signature', 'partially_signed', 'fully_signed', 'cancelled'))
      or (old.status in ('changes_requested', 'rejected') and new.status in ('submitted', 'cancelled'))
      or (old.status = 'awaiting_signature' and new.status in ('partially_signed', 'fully_signed', 'changes_requested', 'rejected', 'cancelled'))
      or (old.status = 'partially_signed' and new.status in ('partially_signed', 'fully_signed', 'changes_requested', 'rejected', 'cancelled'))
      or (old.status = 'fully_signed' and new.status in ('issued', 'cancelled'))
      or (old.status = 'issued' and new.status in ('revoked', 'superseded'))
    ) then
      raise exception 'Invalid document lifecycle transition: % to %', old.status, new.status;
    end if;

    if new.status = 'superseded'
       and old.status = 'issued'
       and not exists (
         select 1 from public.documents replacement
          where replacement.replaces_document_id = old.id
            and replacement.status = 'issued'
       ) then
      raise exception 'An issued document can be superseded only by its issued replacement';
    end if;

    if new.current_version_id is distinct from old.current_version_id
       and old.status not in ('draft', 'changes_requested', 'rejected')
       and v_signature_context is distinct from '1' then
      raise exception 'A submitted document version can change only through signing or resubmission';
    end if;
  end if;

  if new.current_version_id is not null and not exists (
    select 1 from public.document_versions v
     where v.id = new.current_version_id
       and v.document_id = new.id
  ) then
    raise exception 'The current version must belong to this document';
  end if;

  return new;
end;
$$;

create trigger documents_guard_lifecycle
  before insert or update on public.documents
  for each row execute function public.guard_dms_document_lifecycle();

create or replace function public.guard_dms_record_consistency()
returns trigger
language plpgsql
security definer
set search_path = public, storage, pg_temp
as $$
begin
  if tg_table_name = 'document_versions' then
    if new.storage_path !~ ('^' || new.document_id::text || '/') then
      raise exception 'Document version Storage path must be inside its document folder';
    end if;
    if not exists (
      select 1 from storage.objects o
       where o.bucket_id = 'documents' and o.name = new.storage_path
    ) then
      raise exception 'Document version Storage object does not exist';
    end if;
  elsif tg_table_name = 'document_attachments' then
    if new.storage_path !~ ('^' || new.document_id::text || '/') then
      raise exception 'Attachment Storage path must be inside its document folder';
    end if;
    if not exists (
      select 1 from storage.objects o
       where o.bucket_id = 'documents' and o.name = new.storage_path
    ) then
      raise exception 'Attachment Storage object does not exist';
    end if;
  elsif tg_table_name = 'document_steps' then
    if new.version_id is not null and not exists (
      select 1 from public.document_versions v
       where v.id = new.version_id and v.document_id = new.document_id
    ) then
      raise exception 'Workflow step version must belong to its document';
    end if;
  elsif tg_table_name = 'document_approvals' then
    if new.version_id is not null and not exists (
      select 1 from public.document_versions v
       where v.id = new.version_id and v.document_id = new.document_id
    ) then
      raise exception 'Approval version must belong to its document';
    end if;
    if new.step_id is not null and not exists (
      select 1 from public.document_steps s
       where s.id = new.step_id and s.document_id = new.document_id
    ) then
      raise exception 'Approval step must belong to its document';
    end if;
  elsif tg_table_name = 'document_signatures' then
    if new.method <> 'visual' then
      raise exception 'Only visual PDF signatures are currently supported';
    end if;
    if tg_op = 'INSERT'
       and current_setting('app.dms_signature_write_authorized', true) is distinct from '1' then
      raise exception 'Signature events can only be recorded by the authorised signing action';
    end if;
    if tg_op = 'INSERT' and (
      new.input_version_id is null
      or new.input_sha256 is null
      or new.output_version_id is null
      or new.output_sha256 is null
      or new.version_id is distinct from new.output_version_id
      or new.document_hash is distinct from new.output_sha256
    ) then
      raise exception 'Signature input and output version/hash provenance is required';
    end if;
    if new.version_id is null or not exists (
      select 1 from public.document_versions v
       where v.id = new.version_id and v.document_id = new.document_id
    ) then
      raise exception 'Signed output version must belong to its document';
    end if;
    if new.input_version_id is not null and not exists (
      select 1 from public.document_versions v
       where v.id = new.input_version_id
         and v.document_id = new.document_id
         and v.sha256 = new.input_sha256
    ) then
      raise exception 'Signed input version/hash does not match the document';
    end if;
    if new.output_version_id is not null and not exists (
      select 1 from public.document_versions v
       where v.id = new.output_version_id
         and v.document_id = new.document_id
         and v.sha256 = new.output_sha256
    ) then
      raise exception 'Signed output version/hash does not match the document';
    end if;
    if new.step_id is not null and not exists (
      select 1 from public.document_steps s
       where s.id = new.step_id
         and s.document_id = new.document_id
         and s.kind = 'sign'
    ) then
      raise exception 'Signature workflow step must be a signing step for this document';
    end if;
    if tg_op = 'UPDATE' and (
      new.document_id is distinct from old.document_id
      or new.version_id is distinct from old.version_id
      or new.input_version_id is distinct from old.input_version_id
      or new.input_sha256 is distinct from old.input_sha256
      or new.output_version_id is distinct from old.output_version_id
      or new.output_sha256 is distinct from old.output_sha256
      or new.document_hash is distinct from old.document_hash
      or new.signer_id is distinct from old.signer_id
      or new.signature_profile_id is distinct from old.signature_profile_id
      or new.method is distinct from old.method
      or new.signed_at is distinct from old.signed_at
    ) then
      raise exception 'Signature evidence is immutable';
    end if;
  elsif tg_table_name = 'staff_signature_profiles' then
    if new.signature_path !~ ('^' || new.profile_id::text || '/') then
      raise exception 'Signature asset must be inside its owner folder';
    end if;
    if not exists (
      select 1 from storage.objects o
       where o.bucket_id = 'signatures' and o.name = new.signature_path
    ) then
      raise exception 'Signature asset Storage object does not exist';
    end if;
  end if;
  return new;
end;
$$;

create trigger document_versions_guard_consistency
  before insert on public.document_versions
  for each row execute function public.guard_dms_record_consistency();
create trigger document_attachments_guard_consistency
  before insert or update on public.document_attachments
  for each row execute function public.guard_dms_record_consistency();
create trigger document_steps_guard_consistency
  before insert or update on public.document_steps
  for each row execute function public.guard_dms_record_consistency();
create trigger document_approvals_guard_consistency
  before insert or update on public.document_approvals
  for each row execute function public.guard_dms_record_consistency();
create trigger document_signatures_guard_consistency
  before insert or update on public.document_signatures
  for each row execute function public.guard_dms_record_consistency();
create trigger signature_profiles_guard_consistency
  before insert or update on public.staff_signature_profiles
  for each row execute function public.guard_dms_record_consistency();

create or replace function public.protect_dms_immutable_evidence()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_table_name = 'document_versions' then
    raise exception 'Document versions are immutable; register a new version instead';
  end if;
  if tg_table_name = 'document_signatures' then
    if old.status <> 'valid'
       or new.status <> 'revoked'
       or new.revoked_at is null
       or new.revoked_by is distinct from auth.uid()
       or length(trim(coalesce(new.revocation_reason, ''))) < 2
       or not coalesce(public.has_permission('documents.configure'), false) then
      raise exception 'Only an authorised document administrator may revoke a signature event';
    end if;
  end if;
  return new;
end;
$$;

create trigger document_versions_append_only
  before update or delete on public.document_versions
  for each row execute function public.protect_dms_immutable_evidence();

create trigger document_signatures_authorised_revoke
  before update on public.document_signatures
  for each row execute function public.protect_dms_immutable_evidence();

create or replace function public.guard_dms_storage_object()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.bucket_id = 'documents' and (
    exists (
      select 1 from public.document_versions v
      join public.document_signatures s on s.version_id = v.id
      where v.storage_path = old.name
    )
    or exists (
      select 1 from public.document_versions v
      join public.document_signatures s on s.input_version_id = v.id
      where v.storage_path = old.name
    )
  ) then
    raise exception 'Storage objects used by signed documents are immutable';
  end if;

  if old.bucket_id = 'signatures' and exists (
    select 1 from public.staff_signature_profiles p where p.signature_path = old.name
  ) then
    raise exception 'A registered signature asset cannot be changed or deleted';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger guard_dms_storage_objects
  before update or delete on storage.objects
  for each row execute function public.guard_dms_storage_object();

create or replace function public.guard_signature_profile_state()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner_reset boolean;
begin
  if tg_op = 'INSERT' then
    if new.verification_status <> 'pending'
       or new.is_active
       or new.verified_by is not null
       or new.verified_at is not null
       or new.revoked_at is not null
       or new.revoked_by is not null then
      raise exception 'New signature profiles must remain pending and inactive until verified';
    end if;
    return new;
  end if;

  if new.verification_status is distinct from old.verification_status
     or new.verification_notes is distinct from old.verification_notes
     or new.verified_by is distinct from old.verified_by
     or new.verified_at is distinct from old.verified_at
     or new.is_active is distinct from old.is_active
     or new.revoked_at is distinct from old.revoked_at
     or new.revoked_by is distinct from old.revoked_by
     or new.revocation_reason is distinct from old.revocation_reason
     or new.display_name is distinct from old.display_name
     or new.official_position is distinct from old.official_position
     or new.department_id is distinct from old.department_id
     or new.signature_path is distinct from old.signature_path
     or new.mime_type is distinct from old.mime_type
     or new.file_size_bytes is distinct from old.file_size_bytes then
    v_owner_reset :=
      auth.uid() = old.profile_id
      and new.profile_id = old.profile_id
      and new.verification_status = 'pending'
      and not new.is_active
      and new.verified_by is null
      and new.verified_at is null
      and new.revoked_at is null
      and new.revoked_by is null
      and new.revocation_reason is null;

    if not v_owner_reset
       and not coalesce(public.has_permission('documents.verify'), false)
       and not coalesce(public.has_permission('documents.configure'), false) then
      raise exception 'Only an authorised verifier may change signature verification state';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists staff_signature_profiles_protect_verification
  on public.staff_signature_profiles;
create trigger staff_signature_profiles_protect_verification
  before insert or update on public.staff_signature_profiles
  for each row execute function public.guard_signature_profile_state();

create or replace function public.dms_register_document_version(
  p_document_id uuid,
  p_storage_path text,
  p_file_name text,
  p_mime_type text,
  p_file_size_bytes bigint,
  p_sha256 text
)
returns uuid
language plpgsql
security definer
set search_path = public, storage, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_doc public.documents%rowtype;
  v_version integer;
  v_version_id uuid;
begin
  if v_actor is null
     or not exists (select 1 from public.profiles p where p.id = v_actor and p.status = 'active') then
    raise exception 'An active authenticated user is required';
  end if;
  select * into v_doc from public.documents where id = p_document_id for update;
  if not found then raise exception 'Document not found'; end if;
  if v_doc.author_id is distinct from v_actor
     and not coalesce(public.has_permission('documents.configure'), false) then
    raise exception 'Only the document author or an administrator can add a version';
  end if;
  if v_doc.status not in ('draft', 'changes_requested', 'rejected') then
    raise exception 'Versions can only be added before workflow submission or during correction';
  end if;
  if p_storage_path !~ ('^' || p_document_id::text || '/')
     or p_sha256 !~ '^[a-f0-9]{64}$'
     or p_file_size_bytes < 1
     or p_file_size_bytes > 10485760
     or p_mime_type not in ('application/pdf', 'image/jpeg', 'image/png')
     or length(trim(p_file_name)) not between 1 and 255
     or not exists (
       select 1 from storage.objects o
        where o.bucket_id = 'documents' and o.name = p_storage_path
     ) then
    raise exception 'Version file metadata or Storage object is invalid';
  end if;

  select coalesce(max(version), 0) + 1 into v_version
    from public.document_versions
   where document_id = p_document_id;

  insert into public.document_versions (
    document_id, version, storage_path, file_name, mime_type,
    file_size_bytes, sha256, uploaded_by
  ) values (
    p_document_id, v_version, p_storage_path, p_file_name, p_mime_type,
    p_file_size_bytes, p_sha256, v_actor
  ) returning id into v_version_id;

  update public.documents
     set current_version_id = v_version_id
   where id = p_document_id;
  return v_version_id;
end;
$$;

revoke all on function public.dms_register_document_version(uuid, text, text, text, bigint, text) from public, anon;
grant execute on function public.dms_register_document_version(uuid, text, text, text, bigint, text) to authenticated;

create or replace function public.dms_create_workflow(
  p_category_id uuid,
  p_department_id uuid,
  p_name text,
  p_is_active boolean,
  p_steps jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_workflow_id uuid;
  v_step_count integer;
begin
  if v_actor is null
     or not exists (select 1 from public.profiles p where p.id = v_actor and p.status = 'active')
     or not coalesce(public.has_permission('documents.configure'), false) then
    raise exception 'Document configuration permission is required';
  end if;
  if p_category_id is null
     or not exists (
       select 1 from public.document_categories c
        where c.id = p_category_id and c.is_active
     )
     or (
       p_department_id is not null
       and not exists (
         select 1 from public.departments d
          where d.id = p_department_id and d.is_active
       )
     ) then
    raise exception 'Workflow category or department is unavailable';
  end if;
  if p_name is null or length(trim(p_name)) not between 2 and 120
     or p_steps is null
     or jsonb_typeof(p_steps) is distinct from 'array'
     or jsonb_array_length(p_steps) not between 1 and 20 then
    raise exception 'Workflow details or steps are invalid';
  end if;
  select count(*) into v_step_count
    from jsonb_to_recordset(p_steps) as s(
      kind text, title text, assignee_kind text, assignee_ref text,
      required boolean, parallel_group integer, signature_placement text
    );
  if v_step_count <> jsonb_array_length(p_steps)
     or exists (
       select 1
         from jsonb_to_recordset(p_steps) as s(
           kind text, title text, assignee_kind text, assignee_ref text,
           required boolean, parallel_group integer, signature_placement text
         )
        where s.kind not in ('review', 'approve', 'sign', 'verify', 'issue')
           or length(trim(coalesce(s.title, ''))) not between 2 and 120
           or s.assignee_kind not in ('user', 'role', 'department')
           or length(trim(coalesce(s.assignee_ref, ''))) not between 1 and 100
           or coalesce(s.signature_placement, 'last_bottom_right')
              not in ('last_bottom_right', 'first_bottom_right', 'last_bottom_left')
     ) then
    raise exception 'Workflow contains an invalid step';
  end if;
  if (
    select count(*) from jsonb_to_recordset(p_steps) as s(
      kind text, title text, assignee_kind text, assignee_ref text,
      required boolean, parallel_group integer, signature_placement text
    ) where s.kind = 'issue'
  ) <> 1
  or (
    select x.kind <> 'issue'
        or coalesce(x.required, true) = false
        or x.parallel_group is not null
      from jsonb_to_recordset(p_steps) with ordinality as x(
        kind text, title text, assignee_kind text, assignee_ref text,
        required boolean, parallel_group integer, signature_placement text, ord bigint
      )
     order by x.ord desc
     limit 1
  ) then
    raise exception 'Workflow must end with one required sequential issue step';
  end if;

  if exists (
    select 1
      from jsonb_to_recordset(p_steps) as s(
        kind text, title text, assignee_kind text, assignee_ref text,
        required boolean, parallel_group integer, signature_placement text
      )
     where
       (s.assignee_kind = 'user' and not exists (
         select 1 from public.profiles p where p.id::text = s.assignee_ref and p.status = 'active'
       ))
       or (s.assignee_kind = 'role' and (
         not exists (select 1 from public.roles r where r.name = s.assignee_ref)
         or not exists (select 1 from public.profiles p where p.role = s.assignee_ref and p.status = 'active')
       ))
       or (s.assignee_kind = 'department' and (
         not exists (select 1 from public.departments d where d.id::text = s.assignee_ref and d.is_active)
         or not exists (
           select 1 from public.profiles p
            where p.status = 'active'
              and (
                p.department_id::text = s.assignee_ref
                or exists (
                  select 1 from public.departments d
                   where d.id::text = s.assignee_ref and d.head_id = p.id
                )
              )
         )
       ))
  ) then
    raise exception 'Workflow contains an inactive or unavailable assignee';
  end if;

  insert into public.document_workflows (category_id, department_id, name, is_active, created_by)
  values (p_category_id, p_department_id, trim(p_name), coalesce(p_is_active, true), v_actor)
  returning id into v_workflow_id;

  insert into public.workflow_steps (
    workflow_id, step_order, kind, title, assignee_kind, assignee_ref,
    required, parallel_group, signature_placement
  )
  select
    v_workflow_id, x.ord::integer, x.kind, trim(x.title), x.assignee_kind,
    trim(x.assignee_ref), coalesce(x.required, true), x.parallel_group,
    coalesce(x.signature_placement, 'last_bottom_right')
  from jsonb_to_recordset(p_steps) with ordinality as x(
    kind text, title text, assignee_kind text, assignee_ref text,
    required boolean, parallel_group integer, signature_placement text, ord bigint
  )
  order by x.ord;

  return v_workflow_id;
end;
$$;

revoke all on function public.dms_create_workflow(uuid, uuid, text, boolean, jsonb) from public, anon;
grant execute on function public.dms_create_workflow(uuid, uuid, text, boolean, jsonb) to authenticated;

create or replace function public.dms_submit_document(p_document_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, storage, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_doc public.documents%rowtype;
  v_workflow public.document_workflows%rowtype;
  v_round integer;
  v_first_order integer;
  v_first_group integer;
begin
  if v_actor is null
     or not exists (select 1 from public.profiles p where p.id = v_actor and p.status = 'active') then
    raise exception 'An active authenticated user is required';
  end if;
  select * into v_doc from public.documents where id = p_document_id for update;
  if not found then raise exception 'Document not found'; end if;
  if v_doc.author_id is distinct from v_actor
     and not coalesce(public.has_permission('documents.configure'), false) then
    raise exception 'Only the author or an administrator can submit this document';
  end if;
  if v_doc.status not in ('draft', 'changes_requested', 'rejected') then
    raise exception 'Document cannot be submitted from its current state';
  end if;
  if v_doc.current_version_id is null then raise exception 'Upload a file version before submitting'; end if;

  select * into v_workflow
    from public.document_workflows w
   where w.category_id = v_doc.category_id
     and w.is_active
     and (w.department_id = v_doc.department_id or w.department_id is null)
   order by (w.department_id is not null) desc
   limit 1;
  if not found then raise exception 'No active workflow is configured for this category'; end if;

  if not exists (select 1 from public.workflow_steps s where s.workflow_id = v_workflow.id) then
    raise exception 'The configured workflow has no steps';
  end if;
  if (
    select count(*) from public.workflow_steps s
     where s.workflow_id = v_workflow.id and s.kind = 'issue'
  ) <> 1
  or not exists (
    select 1 from public.workflow_steps s
     where s.workflow_id = v_workflow.id
       and s.kind = 'issue'
       and s.required
       and s.parallel_group is null
       and s.step_order = (
         select max(last_step.step_order)
           from public.workflow_steps last_step
          where last_step.workflow_id = v_workflow.id
       )
  ) then
    raise exception 'Workflow must end with one required sequential issue step';
  end if;

  if exists (
    select 1
      from public.workflow_steps s
     where s.workflow_id = v_workflow.id
       and (
         (s.assignee_kind = 'user' and not exists (
           select 1 from public.profiles p where p.id::text = s.assignee_ref and p.status = 'active'
         ))
         or (s.assignee_kind = 'role' and (
           not exists (select 1 from public.roles r where r.name = s.assignee_ref)
           or not exists (select 1 from public.profiles p where p.role = s.assignee_ref and p.status = 'active')
         ))
         or (s.assignee_kind = 'department' and (
           not exists (select 1 from public.departments d where d.id::text = s.assignee_ref and d.is_active)
           or not exists (
             select 1 from public.profiles p
              where p.status = 'active'
                and (
                  p.department_id::text = s.assignee_ref
                  or exists (
                    select 1 from public.departments d
                     where d.id::text = s.assignee_ref and d.head_id = p.id
                  )
                )
           )
         ))
       )
  ) then
    raise exception 'Workflow contains an inactive or unavailable assignee';
  end if;

  if exists (select 1 from public.workflow_steps s where s.workflow_id = v_workflow.id and s.kind = 'sign')
     and not exists (
       select 1 from public.document_versions v
        where v.id = v_doc.current_version_id
          and v.document_id = p_document_id
          and v.mime_type = 'application/pdf'
     ) then
    raise exception 'A workflow with signing steps requires a PDF version';
  end if;

  select coalesce(max(workflow_round), 0) + 1 into v_round
    from public.document_steps
   where document_id = p_document_id;
  v_round := greatest(v_round, 1);

  if v_doc.status <> 'submitted' then
    update public.documents
       set status = 'submitted'
     where id = p_document_id;
  end if;

  insert into public.document_steps (
    document_id, workflow_step_id, kind, title, assignee_kind, assignee_ref,
    required, seq, parallel_group, signature_placement, workflow_round
  )
  select
    p_document_id, s.id, s.kind, s.title, s.assignee_kind, s.assignee_ref,
    s.required, s.step_order, s.parallel_group, s.signature_placement, v_round
  from public.workflow_steps s
  where s.workflow_id = v_workflow.id
  order by s.step_order;

  update public.documents
     set workflow_id = v_workflow.id,
         workflow_round = v_round,
         status = 'under_review',
         submitted_at = now()
   where id = p_document_id;

  select min(step_order) into v_first_order
    from public.workflow_steps
   where workflow_id = v_workflow.id;
  select parallel_group into v_first_group
    from public.workflow_steps
   where workflow_id = v_workflow.id and step_order = v_first_order;

  insert into public.notifications (user_id, type, title, body, link)
  select distinct p.id, 'document_review_required', 'Document awaiting review',
         'A document was submitted and needs your attention.',
         '/documents/' || p_document_id::text
    from public.workflow_steps s
    join public.profiles p
      on p.status = 'active'
     and (
       (s.assignee_kind = 'user' and p.id::text = s.assignee_ref)
       or (s.assignee_kind = 'role' and p.role = s.assignee_ref)
       or (s.assignee_kind = 'department' and (
         p.department_id::text = s.assignee_ref
         or exists (
           select 1 from public.departments d
            where d.id::text = s.assignee_ref and d.head_id = p.id
         )
       ))
     )
   where s.workflow_id = v_workflow.id
     and (
       (v_first_group is null and s.step_order = v_first_order)
       or (v_first_group is not null and s.parallel_group = v_first_group)
     )
  on conflict do nothing;

  return v_round;
end;
$$;

revoke all on function public.dms_submit_document(uuid) from public, anon;
grant execute on function public.dms_submit_document(uuid) to authenticated;

create or replace function public.dms_act_on_step(
  p_step_id uuid,
  p_decision text,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_step public.document_steps%rowtype;
  v_doc public.documents%rowtype;
  v_status text;
  v_notification_type text;
  v_notification_title text;
  v_notification_body text;
begin
  if v_actor is null
     or not exists (select 1 from public.profiles p where p.id = v_actor and p.status = 'active') then
    raise exception 'An active authenticated user is required';
  end if;
  if p_decision not in ('approve', 'reject', 'changes_requested') then
    raise exception 'Invalid workflow decision';
  end if;
  if p_notes is not null and length(p_notes) > 1000 then raise exception 'Notes are too long'; end if;

  select * into v_step from public.document_steps where id = p_step_id for update;
  if not found then raise exception 'Workflow step not found'; end if;
  select * into v_doc from public.documents where id = v_step.document_id for update;
  if not found then raise exception 'Document not found'; end if;
  if v_step.workflow_round <> v_doc.workflow_round then
    raise exception 'This step belongs to a previous submission round';
  end if;
  if v_step.kind not in ('review', 'approve', 'verify') then
    raise exception 'Signing and issuance steps require their dedicated actions';
  end if;
  if v_step.status <> 'pending' then raise exception 'This step has already been completed'; end if;
  if not public.dms_step_is_assigned(p_step_id, v_actor) then
    raise exception 'Only an active assigned user may act on this step';
  end if;
  if not public.dms_step_is_unlocked(p_step_id) then
    raise exception 'Earlier required workflow steps must be completed first';
  end if;
  if v_doc.current_version_id is null then raise exception 'The document has no current version'; end if;
  if v_step.kind = 'verify' then
    if not coalesce(public.dms_user_has_permission(v_actor, 'documents.verify'), false) then
      raise exception 'Document verification permission is required';
    end if;
  elsif not coalesce(public.dms_user_has_permission(v_actor, 'documents.approve'), false) then
    raise exception 'Document approval permission is required';
  end if;

  update public.document_steps
     set status = case p_decision
           when 'approve' then 'approved'
           when 'reject' then 'rejected'
           else 'changes_requested'
         end,
         acted_by = v_actor,
         acted_at = now(),
         version_id = v_doc.current_version_id
   where id = p_step_id;

  insert into public.document_approvals (
    document_id, version_id, step_id, actor_id, decision, notes
  ) values (
    v_step.document_id, v_doc.current_version_id, p_step_id, v_actor,
    p_decision, nullif(trim(p_notes), '')
  );

  if p_decision = 'reject' then
    v_status := 'rejected';
    v_notification_type := 'document_rejected';
    v_notification_title := 'Document rejected';
    v_notification_body := 'A workflow reviewer rejected your document.';
  elsif p_decision = 'changes_requested' then
    v_status := 'changes_requested';
    v_notification_type := 'document_changes_requested';
    v_notification_title := 'Document changes requested';
    v_notification_body := 'A workflow reviewer requested changes to your document.';
  else
    v_status := public.dms_derived_document_status(v_doc.id, v_doc.workflow_round);
    v_notification_type := 'document_review_required';
    v_notification_title := 'Document workflow updated';
    v_notification_body := 'A workflow step on your document was approved.';
  end if;

  if v_status is distinct from v_doc.status then
    update public.documents set status = v_status where id = v_doc.id;
  end if;
  if v_doc.author_id is not null and v_doc.author_id <> v_actor then
    insert into public.notifications (user_id, type, title, body, link)
    values (
      v_doc.author_id, v_notification_type, v_notification_title,
      v_notification_body, '/documents/' || v_doc.id::text
    )
    on conflict do nothing;
  end if;
end;
$$;

revoke all on function public.dms_act_on_step(uuid, text, text) from public, anon;
grant execute on function public.dms_act_on_step(uuid, text, text) to authenticated;

create or replace function public.dms_commit_visual_signature(
  p_actor_id uuid,
  p_step_id uuid,
  p_input_version_id uuid,
  p_input_sha256 text,
  p_output_storage_path text,
  p_output_file_name text,
  p_output_file_size_bytes bigint,
  p_output_sha256 text
)
returns uuid
language plpgsql
security definer
set search_path = public, storage, pg_temp
as $$
declare
  v_step public.document_steps%rowtype;
  v_doc public.documents%rowtype;
  v_input public.document_versions%rowtype;
  v_profile public.staff_signature_profiles%rowtype;
  v_next_version integer;
  v_output_version_id uuid;
  v_next_status text;
begin
  if p_actor_id is null
     or not public.dms_user_has_permission(p_actor_id, 'documents.sign') then
    raise exception 'An active user with documents.sign permission is required';
  end if;
  select * into v_step from public.document_steps where id = p_step_id for update;
  if not found or v_step.kind <> 'sign' then raise exception 'Signing step not found'; end if;
  select * into v_doc from public.documents where id = v_step.document_id for update;
  if not found or v_step.workflow_round <> v_doc.workflow_round then
    raise exception 'Signing step does not belong to the active workflow';
  end if;
  if v_step.status <> 'pending'
     or v_doc.status not in ('under_review', 'awaiting_signature', 'partially_signed')
     or not public.dms_step_is_assigned(p_step_id, p_actor_id)
     or not public.dms_step_is_unlocked(p_step_id) then
    raise exception 'The signing step is not currently authorised for this user';
  end if;
  if not public.authority_granted(v_doc.category_id, 'sign', p_actor_id) then
    raise exception 'Category-level signing authority is required';
  end if;

  select * into v_profile
    from public.staff_signature_profiles
   where profile_id = p_actor_id
     and verification_status = 'verified'
     and is_active
   for share;
  if not found then raise exception 'An active verified personal signature profile is required'; end if;

  select * into v_input
    from public.document_versions
   where id = p_input_version_id
     and document_id = v_doc.id
     and id = v_doc.current_version_id
   for share;
  if not found
     or v_input.mime_type <> 'application/pdf'
     or v_input.sha256 is null
     or v_input.sha256 <> p_input_sha256 then
    raise exception 'Input version/hash does not match the current PDF version';
  end if;
  if p_output_storage_path !~ ('^' || v_doc.id::text || '/')
     or p_output_file_size_bytes < 1
     or p_output_file_size_bytes > 10485760
     or p_output_file_name is null
     or length(trim(p_output_file_name)) not between 1 and 255
     or p_output_sha256 !~ '^[a-f0-9]{64}$'
     or exists (select 1 from public.document_versions v where v.storage_path = p_output_storage_path)
     or not exists (
       select 1 from storage.objects o
        where o.bucket_id = 'documents' and o.name = p_output_storage_path
     ) then
    raise exception 'Signed output file metadata or Storage object is invalid';
  end if;

  select coalesce(max(version), 0) + 1 into v_next_version
    from public.document_versions where document_id = v_doc.id;

  perform set_config('request.jwt.claim.sub', p_actor_id::text, true);
  perform set_config('app.dms_signature_write_authorized', '1', true);

  insert into public.document_versions (
    document_id, version, storage_path, file_name, mime_type,
    file_size_bytes, sha256, uploaded_by
  ) values (
    v_doc.id, v_next_version, p_output_storage_path, p_output_file_name,
    'application/pdf', p_output_file_size_bytes, p_output_sha256, p_actor_id
  ) returning id into v_output_version_id;

  insert into public.document_signatures (
    document_id, version_id, step_id, signer_id, signature_profile_id,
    signer_name, signer_position, signer_department_id, method, document_hash,
    input_version_id, input_sha256, output_version_id, output_sha256
  ) values (
    v_doc.id, v_output_version_id, p_step_id, p_actor_id, v_profile.id,
    v_profile.display_name, v_profile.official_position, v_profile.department_id,
    'visual', p_output_sha256, v_input.id, v_input.sha256,
    v_output_version_id, p_output_sha256
  );

  update public.document_steps
     set status = 'signed', acted_by = p_actor_id, acted_at = now(),
         version_id = v_input.id
   where id = p_step_id;
  update public.documents
     set current_version_id = v_output_version_id
   where id = v_doc.id;

  v_next_status := public.dms_derived_document_status(v_doc.id, v_doc.workflow_round);
  if v_next_status is distinct from v_doc.status then
    update public.documents set status = v_next_status where id = v_doc.id;
  end if;

  if v_doc.author_id is not null and v_doc.author_id <> p_actor_id then
    insert into public.notifications (user_id, type, title, body, link)
    values (
      v_doc.author_id, 'document_signed', 'Document signed',
      'A document workflow signer completed their signing step.',
      '/documents/' || v_doc.id::text
    )
    on conflict do nothing;
  end if;
  return v_output_version_id;
end;
$$;

revoke all on function public.dms_commit_visual_signature(uuid, uuid, uuid, text, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.dms_commit_visual_signature(uuid, uuid, uuid, text, text, text, bigint, text) to service_role;

create or replace function public.dms_transition_document(
  p_document_id uuid,
  p_action text,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_doc public.documents%rowtype;
  v_issue_step public.document_steps%rowtype;
  v_status text;
  v_author_position text;
begin
  if v_actor is null
     or not exists (select 1 from public.profiles p where p.id = v_actor and p.status = 'active') then
    raise exception 'An active authenticated user is required';
  end if;
  if p_action not in ('issue', 'cancel', 'revoke') then raise exception 'Invalid document action'; end if;
  if p_reason is not null and length(trim(p_reason)) > 500 then raise exception 'Reason is too long'; end if;

  select * into v_doc from public.documents where id = p_document_id for update;
  if not found then raise exception 'Document not found'; end if;

  if p_action = 'issue' then
    if v_doc.status <> 'fully_signed'
       or not public.authority_granted(v_doc.category_id, 'issue', v_actor) then
      raise exception 'Only an authorised issuer may issue a fully signed document';
    end if;
    select * into v_issue_step
      from public.document_steps
     where document_id = v_doc.id
       and workflow_round = v_doc.workflow_round
       and kind = 'issue'
     for update;
    if not found
       or not v_issue_step.required
       or v_issue_step.status <> 'pending'
       or not public.dms_step_is_assigned(v_issue_step.id, v_actor)
       or not public.dms_step_is_unlocked(v_issue_step.id) then
      raise exception 'The final issue step must be pending, unlocked, and assigned to the issuer';
    end if;
    if exists (
      select 1 from public.document_steps s
       where s.document_id = v_doc.id
         and s.workflow_round = v_doc.workflow_round
         and s.required
         and s.kind <> 'issue'
         and s.status not in ('approved', 'signed', 'skipped')
    ) then
      raise exception 'All required review and signing steps must be complete before issuance';
    end if;

    update public.document_steps
       set status = 'approved', acted_by = v_actor, acted_at = now(),
           version_id = v_doc.current_version_id
     where id = v_issue_step.id;
    select position into v_author_position from public.profiles where id = v_actor;
    update public.documents
       set status = 'issued', issued_at = now(), issued_by = v_actor,
           issued_by_position = v_author_position
     where id = v_doc.id;

    if v_doc.replaces_document_id is not null then
      update public.documents
         set status = 'superseded'
       where id = v_doc.replaces_document_id
         and status = 'issued';
      if not found then raise exception 'The issued source document is no longer available for replacement'; end if;
    end if;

    if v_doc.author_id is not null then
      insert into public.notifications (user_id, type, title, body, link)
      values (v_doc.author_id, 'document_issued', 'Document issued',
              'Your document has been issued.', '/documents/' || v_doc.id::text)
      on conflict do nothing;
    end if;
    return;
  end if;

  if p_action = 'cancel' then
    if v_doc.author_id is distinct from v_actor
       and not coalesce(public.has_permission('documents.configure'), false) then
      raise exception 'Only the author or a document administrator may cancel this document';
    end if;
    if v_doc.status not in (
      'draft', 'submitted', 'under_review', 'changes_requested', 'rejected',
      'awaiting_signature', 'partially_signed', 'fully_signed'
    ) then
      raise exception 'Only a not-yet-issued document may be cancelled';
    end if;
    update public.documents set status = 'cancelled' where id = v_doc.id;
    return;
  end if;

  if not coalesce(public.has_permission('documents.configure'), false) then
    raise exception 'Document administrator permission is required to revoke';
  end if;
  if v_doc.status <> 'issued' then raise exception 'Only an issued document may be revoked'; end if;
  if length(trim(coalesce(p_reason, ''))) < 2 then raise exception 'A revocation reason is required'; end if;
  update public.documents set status = 'revoked' where id = v_doc.id;
  insert into public.audit_logs (user_id, action, table_name, record_id, old_data, new_data)
  values (
    v_actor, 'revoke', 'documents', v_doc.id,
    jsonb_build_object('status', 'issued'),
    jsonb_build_object('status', 'revoked', 'reason', trim(p_reason))
  );
  if v_doc.author_id is not null then
    insert into public.notifications (user_id, type, title, body, link)
    values (
      v_doc.author_id, 'document_revoked', 'Document revoked',
      'Your issued document was revoked: ' || trim(p_reason),
      '/documents/' || v_doc.id::text
    )
    on conflict do nothing;
  end if;
end;
$$;

revoke all on function public.dms_transition_document(uuid, text, text) from public, anon;
grant execute on function public.dms_transition_document(uuid, text, text) to authenticated;

create or replace function public.dms_verify_signature_profile(
  p_profile_id uuid,
  p_status text,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_profile public.staff_signature_profiles%rowtype;
begin
  if v_actor is null
     or not exists (select 1 from public.profiles p where p.id = v_actor and p.status = 'active')
     or not coalesce(public.has_permission('documents.verify'), false) then
    raise exception 'Signature verification permission is required';
  end if;
  if p_status not in ('verified', 'rejected')
     or (p_notes is not null and length(p_notes) > 500) then
    raise exception 'Signature verification decision is invalid';
  end if;
  update public.staff_signature_profiles
     set verification_status = p_status,
         verification_notes = nullif(trim(p_notes), ''),
         verified_by = v_actor,
         verified_at = now(),
         is_active = (p_status = 'verified'),
         revoked_at = null,
         revoked_by = null,
         revocation_reason = null
   where id = p_profile_id
   returning * into v_profile;
  if not found then raise exception 'Signature profile not found'; end if;
  insert into public.notifications (user_id, type, title, body, link)
  values (
    v_profile.profile_id, 'system', 'Signature profile',
    case when p_status = 'verified'
      then 'Your signature profile has been verified and activated.'
      else 'Your signature profile was rejected. Please contact an administrator.'
    end,
    '/settings/signatures'
  )
  on conflict do nothing;
  return v_profile.id;
end;
$$;

revoke all on function public.dms_verify_signature_profile(uuid, text, text) from public, anon;
grant execute on function public.dms_verify_signature_profile(uuid, text, text) to authenticated;

create or replace function public.dms_revoke_signature_profile(
  p_profile_id uuid,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_profile public.staff_signature_profiles%rowtype;
begin
  if v_actor is null
     or not exists (select 1 from public.profiles p where p.id = v_actor and p.status = 'active')
     or not coalesce(public.has_permission('documents.configure'), false) then
    raise exception 'Document configuration permission is required';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 2 or length(p_reason) > 500 then
    raise exception 'A revocation reason is required';
  end if;
  update public.staff_signature_profiles
     set is_active = false,
         revoked_at = now(),
         revoked_by = v_actor,
         revocation_reason = trim(p_reason)
   where id = p_profile_id
   returning * into v_profile;
  if not found then raise exception 'Signature profile not found'; end if;
  insert into public.notifications (user_id, type, title, body, link)
  values (
    v_profile.profile_id, 'system', 'Signature profile revoked',
    'Your signature profile was revoked: ' || trim(p_reason),
    '/settings/signatures'
  )
  on conflict do nothing;
  return v_profile.id;
end;
$$;

revoke all on function public.dms_revoke_signature_profile(uuid, text) from public, anon;
grant execute on function public.dms_revoke_signature_profile(uuid, text) to authenticated;

create table public.document_integrity_checks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete restrict,
  version_id uuid not null references public.document_versions (id) on delete restrict,
  expected_sha256 text check (expected_sha256 is null or expected_sha256 ~ '^[a-f0-9]{64}$'),
  actual_sha256 text not null check (actual_sha256 ~ '^[a-f0-9]{64}$'),
  matches boolean not null,
  checked_by uuid not null references public.profiles (id) on delete restrict,
  checked_at timestamptz not null default now()
);

create index idx_document_integrity_checks_version
  on public.document_integrity_checks (version_id, checked_at desc);

alter table public.document_integrity_checks enable row level security;
create policy document_integrity_checks_select on public.document_integrity_checks
  for select to authenticated
  using (
    coalesce(public.has_permission('documents.verify'), false)
    and public.can_read_document(document_id, auth.uid())
  );

create trigger audit_document_integrity_checks
  after insert on public.document_integrity_checks
  for each row execute function public.audit_row_change();

create or replace function public.dms_record_integrity_check(
  p_version_id uuid,
  p_actual_sha256 text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_version public.document_versions%rowtype;
  v_matches boolean;
begin
  if v_actor is null
     or not exists (select 1 from public.profiles p where p.id = v_actor and p.status = 'active')
     or not coalesce(public.has_permission('documents.verify'), false)
     or p_actual_sha256 !~ '^[a-f0-9]{64}$' then
    raise exception 'Internal document verification permission or hash is invalid';
  end if;
  select * into v_version from public.document_versions where id = p_version_id;
  if not found
     or not public.can_read_document(v_version.document_id, v_actor) then
    raise exception 'Document version is not accessible';
  end if;
  v_matches := v_version.sha256 is not null and v_version.sha256 = p_actual_sha256;
  insert into public.document_integrity_checks (
    document_id, version_id, expected_sha256, actual_sha256, matches, checked_by
  ) values (
    v_version.document_id, v_version.id, v_version.sha256,
    p_actual_sha256, v_matches, v_actor
  );
  return v_matches;
end;
$$;

revoke all on function public.dms_record_integrity_check(uuid, text) from public, anon;
grant execute on function public.dms_record_integrity_check(uuid, text) to authenticated;
