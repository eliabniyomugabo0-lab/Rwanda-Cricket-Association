-- ============================================================================
-- RCA Management System — staff profile completion (HR profile upgrade)
-- Migration: 00004_staff_profile_completion.sql
--
-- Additive only. Adds personal/employment columns to profiles, the
-- employee-number sequence, and new tables for education, experience,
-- documents (private bucket), emergency contacts, employment history,
-- correction requests and vacancies. Existing tables/data are preserved;
-- the current employment record stays on profiles (see
-- docs/staff-profile-management.md for the design rationale).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Profiles: personal + employment completion fields
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column middle_name          text check (middle_name is null or length(trim(middle_name)) between 2 and 60),
  add column legal_name           text check (legal_name is null or length(trim(legal_name)) <= 161),
  add column date_of_birth        date check (date_of_birth is null or date_of_birth >= date '1900-01-01'),
  add column gender               text check (gender is null or gender in ('female', 'male', 'other', 'prefer_not_to_say')),
  add column marital_status       text check (marital_status is null or marital_status in ('single', 'married', 'divorced', 'widowed', 'other')),
  add column alternate_phone      text check (alternate_phone is null or alternate_phone ~ '^[+0-9()\-.\s]{7,20}$'),
  add column personal_email       text check (personal_email is null or (personal_email = lower(personal_email) and position('@' in personal_email) > 1)),
  add column residential_address  text check (residential_address is null or length(trim(residential_address)) <= 255),
  add column employment_type      text not null default 'full_time'
                                  check (employment_type in ('full_time', 'part_time', 'contract', 'seasonal', 'intern', 'volunteer')),
  add column position_status      text not null default 'substantive'
                                  check (position_status in ('substantive', 'acting', 'interim')),
  add column work_location        text check (work_location is null or length(trim(work_location)) <= 120),
  add column contract_start_date  date,
  add column contract_end_date    date,
  add column supervisor_id        uuid references public.profiles (id) on delete set null,
  add constraint profiles_contract_dates_check
    check (contract_end_date is null or contract_start_date is null or contract_end_date >= contract_start_date);

create index idx_profiles_supervisor on public.profiles (supervisor_id);
create index idx_profiles_employment_status on public.profiles (employee_status);

-- ---------------------------------------------------------------------------
-- Employee number: system-generated RCA-#### when not supplied
-- ---------------------------------------------------------------------------

create sequence public.employee_number_seq;

do $$
declare
  v_max integer;
begin
  select coalesce(max((regexp_replace(employee_number, '^RCA-', ''))::integer), 0)
    into v_max
    from public.profiles
   where employee_number ~ '^RCA-[0-9]+$';
  perform setval('public.employee_number_seq', v_max + 1, false);
end
$$;

update public.profiles
   set employee_number = 'RCA-' || lpad(nextval('public.employee_number_seq')::text, 4, '0')
 where employee_number is null;

create or replace function public.assign_employee_number()
returns trigger
language plpgsql
as $$
begin
  if new.employee_number is null or trim(new.employee_number) = '' then
    new.employee_number := 'RCA-' || lpad(nextval('public.employee_number_seq')::text, 4, '0');
  end if;
  return new;
end;
$$;

create trigger profiles_assign_employee_number
  before insert on public.profiles
  for each row execute function public.assign_employee_number();

-- ---------------------------------------------------------------------------
-- Education & qualifications
-- ---------------------------------------------------------------------------

create table public.staff_education (
  id                      uuid primary key default gen_random_uuid(),
  profile_id              uuid not null references public.profiles (id) on delete cascade,
  institution             text not null check (length(trim(institution)) between 2 and 160),
  level                   text not null check (level in ('primary', 'secondary', 'certificate', 'diploma', 'bachelor', 'master', 'doctorate', 'other')),
  qualification           text check (qualification is null or length(trim(qualification)) <= 160),
  field_of_study          text check (field_of_study is null or length(trim(field_of_study)) <= 160),
  start_year              integer check (start_year is null or start_year between 1950 and 2100),
  end_year                integer check (end_year is null or end_year between 1950 and 2100),
  certificate_document_id uuid,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  check (end_year is null or start_year is null or end_year >= start_year)
);

create index idx_staff_education_profile on public.staff_education (profile_id);

create trigger staff_education_set_updated_at
  before update on public.staff_education
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Professional experience
-- ---------------------------------------------------------------------------

create table public.staff_experience (
  id              uuid primary key default gen_random_uuid(),
  profile_id      uuid not null references public.profiles (id) on delete cascade,
  employer        text not null check (length(trim(employer)) between 2 and 160),
  position        text not null check (length(trim(position)) between 2 and 120),
  industry        text check (industry is null or length(trim(industry)) <= 80),
  start_date      date not null,
  end_date        date check (end_date is null or end_date >= start_date),
  responsibilities text check (responsibilities is null or length(responsibilities) <= 1000),
  skills          text check (skills is null or length(skills) <= 500),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index idx_staff_experience_profile on public.staff_experience (profile_id);

create trigger staff_experience_set_updated_at
  before update on public.staff_experience
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Documents (metadata; files live in the private staff-documents bucket)
-- ---------------------------------------------------------------------------

create table public.staff_documents (
  id                  uuid primary key default gen_random_uuid(),
  profile_id          uuid not null references public.profiles (id) on delete cascade,
  title               text not null check (length(trim(title)) between 2 and 160),
  category            text not null check (category in (
                        'employment_contract', 'appointment_letter', 'national_id',
                        'academic_certificate', 'professional_certificate', 'cv_resume',
                        'recommendation_letter', 'training_certificate', 'other')),
  storage_path        text not null unique,
  file_name           text not null check (length(trim(file_name)) between 1 and 255),
  mime_type           text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  file_size_bytes     bigint not null check (file_size_bytes > 0 and file_size_bytes <= 10485760),
  issue_date          date,
  expiry_date         date check (expiry_date is null or issue_date is null or expiry_date >= issue_date),
  uploaded_by         uuid references public.profiles (id) on delete set null,
  verification_status text not null default 'pending'
                      check (verification_status in ('pending', 'verified', 'rejected')),
  verification_notes  text check (verification_notes is null or length(verification_notes) <= 500),
  verified_by         uuid references public.profiles (id) on delete set null,
  verified_at         timestamptz,
  version             integer not null default 1 check (version >= 1),
  supersedes_id       uuid references public.staff_documents (id) on delete set null,
  is_current          boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index idx_staff_documents_profile on public.staff_documents (profile_id, is_current);

create trigger staff_documents_set_updated_at
  before update on public.staff_documents
  for each row execute function public.set_updated_at();

alter table public.staff_education
  add constraint fk_staff_education_certificate
  foreign key (certificate_document_id) references public.staff_documents (id) on delete set null;

-- ---------------------------------------------------------------------------
-- Emergency contacts (confidential)
-- ---------------------------------------------------------------------------

create table public.staff_emergency_contacts (
  id              uuid primary key default gen_random_uuid(),
  profile_id      uuid not null references public.profiles (id) on delete cascade,
  full_name       text not null check (length(trim(full_name)) between 2 and 120),
  relationship    text not null check (length(trim(relationship)) between 2 and 60),
  primary_phone   text not null check (primary_phone ~ '^[+0-9()\-.\s]{7,20}$'),
  alternate_phone text check (alternate_phone is null or alternate_phone ~ '^[+0-9()\-.\s]{7,20}$'),
  address         text check (address is null or length(trim(address)) <= 255),
  is_primary      boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index idx_staff_emergency_profile on public.staff_emergency_contacts (profile_id);
create unique index staff_emergency_one_primary
  on public.staff_emergency_contacts (profile_id) where is_primary;

create trigger staff_emergency_set_updated_at
  before update on public.staff_emergency_contacts
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Employment history (append-only; written by trigger, never by clients)
-- ---------------------------------------------------------------------------

create table public.staff_employment_history (
  id                      uuid primary key default gen_random_uuid(),
  profile_id              uuid not null references public.profiles (id) on delete cascade,
  previous_position       text,
  previous_department_id  uuid references public.departments (id) on delete set null,
  new_position            text,
  new_department_id       uuid references public.departments (id) on delete set null,
  previous_role           text,
  new_role                text,
  previous_employee_status text,
  new_employee_status     text,
  previous_position_status text,
  new_position_status     text,
  effective_date          date not null default current_date,
  end_date                date check (end_date is null or end_date >= effective_date),
  change_type             text not null check (change_type in (
                            'hire', 'promotion', 'transfer', 'reassignment',
                            'role_change', 'status_change', 'other')),
  reason                  text check (reason is null or length(reason) <= 500),
  changed_by              uuid references public.profiles (id) on delete set null,
  created_at              timestamptz not null default now()
);

create index idx_staff_history_profile on public.staff_employment_history (profile_id, effective_date desc);

create or replace function public.record_employment_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text;
begin
  if TG_OP = 'INSERT' then
    insert into public.staff_employment_history (
      profile_id, new_position, new_department_id, new_role,
      new_employee_status, new_position_status, effective_date, change_type, changed_by)
    values (
      new.id, new.position, new.department_id, new.role,
      new.employee_status, new.position_status,
      coalesce(new.hire_date, current_date), 'hire', auth.uid());
    return new;
  end if;

  if new.position is distinct from old.position
     or new.department_id is distinct from old.department_id
     or new.role is distinct from old.role
     or new.employee_status is distinct from old.employee_status
     or new.position_status is distinct from old.position_status then

    v_type := case
      when new.department_id is distinct from old.department_id
       and new.position is not distinct from old.position then 'transfer'
      when new.role is distinct from old.role then 'role_change'
      when new.department_id is distinct from old.department_id then 'reassignment'
      when new.employee_status is distinct from old.employee_status
       and new.position is not distinct from old.position
       and new.department_id is not distinct from old.department_id then 'status_change'
      else 'other'
    end;

    update public.staff_employment_history
       set end_date = current_date - 1
     where profile_id = new.id and end_date is null;

    insert into public.staff_employment_history (
      profile_id,
      previous_position, previous_department_id, new_position, new_department_id,
      previous_role, new_role,
      previous_employee_status, new_employee_status,
      previous_position_status, new_position_status,
      effective_date, change_type, changed_by)
    values (
      new.id,
      old.position, old.department_id, new.position, new.department_id,
      old.role, new.role,
      old.employee_status, new.employee_status,
      old.position_status, new.position_status,
      current_date, v_type, auth.uid());
  end if;

  return new;
end;
$$;

create trigger profiles_record_employment_history
  after insert or update on public.profiles
  for each row execute function public.record_employment_history();

-- Backfill hire rows for profiles that already exist.
insert into public.staff_employment_history (
  profile_id, new_position, new_department_id, new_role,
  new_employee_status, new_position_status, effective_date, change_type)
select id, position, department_id, role, employee_status, position_status,
       coalesce(hire_date, created_at::date), 'hire'
  from public.profiles;

-- ---------------------------------------------------------------------------
-- Profile correction requests (staff self-service)
-- ---------------------------------------------------------------------------

create table public.staff_correction_requests (
  id              uuid primary key default gen_random_uuid(),
  profile_id      uuid not null references public.profiles (id) on delete cascade,
  field_name      text not null check (field_name in (
                    'first_name', 'last_name', 'middle_name', 'legal_name',
                    'phone', 'alternate_phone', 'personal_email',
                    'residential_address', 'marital_status', 'gender', 'date_of_birth')),
  requested_value text not null check (length(trim(requested_value)) between 1 and 500),
  reason          text check (reason is null or length(reason) <= 500),
  status          text not null default 'pending'
                  check (status in ('pending', 'approved', 'rejected')),
  requested_by    uuid references public.profiles (id) on delete set null,
  reviewed_by     uuid references public.profiles (id) on delete set null,
  reviewed_at     timestamptz,
  review_notes    text check (review_notes is null or length(review_notes) <= 500),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index idx_corrections_profile on public.staff_correction_requests (profile_id, status);

create trigger staff_corrections_set_updated_at
  before update on public.staff_correction_requests
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Recruitment vacancies (separate from employee profiles)
-- ---------------------------------------------------------------------------

create table public.vacancies (
  id               uuid primary key default gen_random_uuid(),
  title            text not null check (length(trim(title)) between 2 and 120),
  department_id    uuid references public.departments (id) on delete set null,
  description      text check (description is null or length(description) <= 2000),
  qualifications   text check (qualifications is null or length(qualifications) <= 1000),
  employment_type  text not null default 'full_time'
                   check (employment_type in ('full_time', 'part_time', 'contract', 'seasonal', 'intern', 'volunteer')),
  positions_count  integer not null default 1 check (positions_count >= 1 and positions_count <= 100),
  status           text not null default 'open'
                   check (status in ('open', 'closed', 'filled', 'on_hold')),
  posted_date      date not null default current_date,
  closing_date     date check (closing_date is null or closing_date >= posted_date),
  created_by       uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index idx_vacancies_status on public.vacancies (status, closing_date);
create index idx_vacancies_department on public.vacancies (department_id);

create trigger vacancies_set_updated_at
  before update on public.vacancies
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- New permissions (super_admin: all; association_management: corrections)
-- ---------------------------------------------------------------------------

insert into public.permissions (code, module, description) values
  ('staff.documents.manage',   'staff', 'Upload, replace and delete staff documents'),
  ('staff.documents.verify',   'staff', 'Verify staff documents'),
  ('staff.confidential.view',  'staff', 'View confidential staff information (emergency contacts, sensitive personal fields)'),
  ('staff.corrections.review', 'staff', 'Review staff profile correction requests')
on conflict (code) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
  from public.roles r
  cross join public.permissions p
 where r.name = 'super_admin'
   and p.code in ('staff.documents.manage', 'staff.documents.verify',
                  'staff.confidential.view', 'staff.corrections.review')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
  from public.roles r
  join public.permissions p on p.code = 'staff.corrections.review'
 where r.name = 'association_management'
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Private storage bucket for staff documents
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'staff-documents', 'staff-documents', false,
  10485760, -- 10 MB
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.staff_education enable row level security;
alter table public.staff_experience enable row level security;
alter table public.staff_documents enable row level security;
alter table public.staff_emergency_contacts enable row level security;
alter table public.staff_employment_history enable row level security;
alter table public.staff_correction_requests enable row level security;
alter table public.vacancies enable row level security;

-- Education / experience: owner, or staff.update holders (HR/admin).
create policy staff_education_select on public.staff_education
  for select to authenticated
  using (profile_id = auth.uid() or coalesce(public.has_permission('staff.update'), false));

create policy staff_education_write on public.staff_education
  for all to authenticated
  using (coalesce(public.has_permission('staff.update'), false))
  with check (coalesce(public.has_permission('staff.update'), false));

create policy staff_experience_select on public.staff_experience
  for select to authenticated
  using (profile_id = auth.uid() or coalesce(public.has_permission('staff.update'), false));

create policy staff_experience_write on public.staff_experience
  for all to authenticated
  using (coalesce(public.has_permission('staff.update'), false))
  with check (coalesce(public.has_permission('staff.update'), false));

-- Documents: managers administer; the owner may read their own.
create policy staff_documents_select on public.staff_documents
  for select to authenticated
  using (
    profile_id = auth.uid()
    or coalesce(public.has_permission('staff.documents.manage'), false)
    or coalesce(public.has_permission('staff.documents.verify'), false)
  );

create policy staff_documents_insert on public.staff_documents
  for insert to authenticated
  with check (coalesce(public.has_permission('staff.documents.manage'), false));

create policy staff_documents_update on public.staff_documents
  for update to authenticated
  using (
    coalesce(public.has_permission('staff.documents.manage'), false)
    or coalesce(public.has_permission('staff.documents.verify'), false)
  )
  with check (
    coalesce(public.has_permission('staff.documents.manage'), false)
    or coalesce(public.has_permission('staff.documents.verify'), false)
  );

create policy staff_documents_delete on public.staff_documents
  for delete to authenticated
  using (coalesce(public.has_permission('staff.documents.manage'), false));

-- Emergency contacts: owner, or confidential.view holders.
create policy staff_emergency_select on public.staff_emergency_contacts
  for select to authenticated
  using (profile_id = auth.uid() or coalesce(public.has_permission('staff.confidential.view'), false));

create policy staff_emergency_write on public.staff_emergency_contacts
  for all to authenticated
  using (coalesce(public.has_permission('staff.confidential.view'), false))
  with check (coalesce(public.has_permission('staff.confidential.view'), false));

-- Employment history: read-only for clients (trigger writes bypass via
-- SECURITY DEFINER); visible to the owner and staff.view holders.
create policy staff_history_select on public.staff_employment_history
  for select to authenticated
  using (profile_id = auth.uid() or coalesce(public.has_permission('staff.view'), false));

-- Correction requests: owner creates/reads; reviewers update.
create policy staff_corrections_select on public.staff_correction_requests
  for select to authenticated
  using (
    requested_by = auth.uid()
    or profile_id = auth.uid()
    or coalesce(public.has_permission('staff.corrections.review'), false)
  );

create policy staff_corrections_insert on public.staff_correction_requests
  for insert to authenticated
  with check (profile_id = auth.uid() and requested_by = auth.uid());

create policy staff_corrections_update on public.staff_correction_requests
  for update to authenticated
  using (coalesce(public.has_permission('staff.corrections.review'), false))
  with check (coalesce(public.has_permission('staff.corrections.review'), false));

-- Vacancies: visible to all staff; managed by department managers.
create policy vacancies_select on public.vacancies
  for select to authenticated
  using (coalesce(public.has_permission('department.view'), false));

create policy vacancies_write on public.vacancies
  for all to authenticated
  using (coalesce(public.has_permission('department.manage'), false))
  with check (coalesce(public.has_permission('department.manage'), false));

-- Storage objects in the private staff-documents bucket.
create policy staff_documents_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'staff-documents'
    and (
      coalesce(public.has_permission('staff.documents.manage'), false)
      or exists (
        select 1 from public.staff_documents d
         where d.storage_path = name and d.profile_id = auth.uid()
      )
    )
  );

create policy staff_documents_write on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'staff-documents'
    and coalesce(public.has_permission('staff.documents.manage'), false)
  );

create policy staff_documents_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'staff-documents'
    and coalesce(public.has_permission('staff.documents.manage'), false)
  )
  with check (
    bucket_id = 'staff-documents'
    and coalesce(public.has_permission('staff.documents.manage'), false)
  );

create policy staff_documents_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'staff-documents'
    and coalesce(public.has_permission('staff.documents.manage'), false)
  );
