-- ============================================================================
-- RCA Management System — initial schema
-- Organisation: Rwanda Cricket Association (Rwanda Cricket Association)
-- Migration: 00001_initial_schema.sql
--
-- Design notes
--  * UUID primary keys (spec §12).
--  * TEXT + CHECK constraints instead of PostgreSQL enums — easier to evolve
--    without locking the table.
--  * All status vocabularies mirror packages/types/src/enums.ts. When you add
--    a value there, add it here (and vice versa).
--  * Business rules that must hold regardless of client (stock integrity,
--    task state machine, reference generation) are enforced by triggers so
--    that no client can bypass them.
--  * Row Level Security is applied in 00003_rls_policies.sql.
-- ============================================================================

create extension if not exists "pgcrypto" with schema "extensions";

-- The SQL helper functions below (current_app_role, has_permission, …)
-- reference tables created later in this file. Defer body validation until
-- they exist; restored to the default at the end of the migration.
set check_function_bodies = off;

-- ---------------------------------------------------------------------------
-- Shared helpers
-- ---------------------------------------------------------------------------

-- updated_at maintenance
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Current authenticated user id (NULL when unauthenticated).
create or replace function public.current_uid()
returns uuid
language sql
stable
as $$
  select auth.uid();
$$;

-- The application role of the current user (NULL when unauthenticated).
create or replace function public.current_app_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select p.role from public.profiles p where p.id = auth.uid();
$$;

-- Does the current user hold the given permission code?
-- SECURITY DEFINER: permission checks must work even when the caller's
-- SELECT on role_permissions/permissions would otherwise be restricted.
create or replace function public.has_permission(p_code text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.roles r
    join public.role_permissions rp on rp.role_id = r.id
    join public.permissions  perm on perm.id = rp.permission_id
    where r.name = public.current_app_role()
      and perm.code = p_code
  );
$$;

-- ---------------------------------------------------------------------------
-- Identity: roles, permissions, role_permissions
-- ---------------------------------------------------------------------------

create table public.roles (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique
              check (name in (
                'super_admin',
                'association_management',
                'operations_manager',
                'department_head',
                'staff',
                'external_user'
              )),
  display_name text not null,
  description text,
  is_system   boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.permissions (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique
              check (code ~ '^[a-z_]+(\.[a-z_]+)+$'),
  module      text not null,
  description text
);

create table public.role_permissions (
  role_id       uuid not null references public.roles (id) on delete cascade,
  permission_id uuid not null references public.permissions (id) on delete cascade,
  primary key (role_id, permission_id)
);

create index idx_role_permissions_permission on public.role_permissions (permission_id);

-- ---------------------------------------------------------------------------
-- Profiles (FR-02)
-- Passwords are NEVER stored here — authentication is handled by Supabase
-- Auth (auth.users). This table holds application-level identity only.
-- ---------------------------------------------------------------------------

create table public.profiles (
  id               uuid primary key references auth.users (id) on delete cascade,
  first_name       text not null check (length(trim(first_name)) between 2 and 60),
  last_name        text not null check (length(trim(last_name)) between 2 and 60),
  email            text not null unique check (email = lower(email)),
  phone            text check (phone is null or phone ~ '^[+0-9()\-.\s]{7,20}$'),
  avatar_url       text,
  position         text check (position is null or length(trim(position)) <= 80),
  employee_number  text unique,
  status           text not null default 'active'
                   check (status in ('active', 'inactive', 'suspended')),
  employee_status  text not null default 'active'
                   check (employee_status in ('active', 'inactive', 'on_leave')),
  hire_date        date,
  bio              text check (bio is null or length(bio) <= 1000),
  -- Primary department. FK constraint is added after departments exists
  -- (both tables reference each other: departments.head_id -> profiles.id).
  department_id    uuid,
  role             text not null default 'staff'
                   check (role in (
                     'super_admin',
                     'association_management',
                     'operations_manager',
                     'department_head',
                     'staff',
                     'external_user'
                   )),
  last_seen_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index idx_profiles_role on public.profiles (role);
create index idx_profiles_status on public.profiles (status);
create index idx_profiles_name on public.profiles (lower(first_name), lower(last_name));
create index idx_profiles_department on public.profiles (department_id);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create a profile automatically when a Supabase Auth user is created.
-- Metadata keys: first_name, last_name, role, status, position, department_id.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_first text;
  v_last  text;
begin
  v_first := coalesce(nullif(trim(new.raw_user_meta_data ->> 'first_name'), ''),
                      split_part(coalesce(new.email, 'user'), '@', 1));
  v_last  := coalesce(nullif(trim(new.raw_user_meta_data ->> 'last_name'), ''), 'User');

  insert into public.profiles (
    id, first_name, last_name, email, phone, role, status, position, employee_number, hire_date
  ) values (
    new.id,
    left(v_first, 60),
    left(v_last, 60),
    lower(coalesce(new.email, new.id::text || '@placeholder.local')),
    nullif(trim(new.raw_user_meta_data ->> 'phone'), ''),
    coalesce(new.raw_user_meta_data ->> 'role', 'staff'),
    coalesce(new.raw_user_meta_data ->> 'status', 'active'),
    nullif(trim(new.raw_user_meta_data ->> 'position'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'employee_number'), ''),
    nullif(new.raw_user_meta_data ->> 'hire_date', '')::date
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

create or replace trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Defence in depth: only users with user.roles.manage may change a role.
-- RLS already restricts who can UPDATE profiles; this guard is the second
-- lock on the door (spec §22 — least privilege, server-side enforcement).
create or replace function public.protect_profile_privileges()
returns trigger
language plpgsql
as $$
begin
  if new.role is distinct from old.role
     and coalesce(public.has_permission('user.roles.manage'), false) = false then
    raise exception 'Only administrators may change user roles';
  end if;

  if new.id is distinct from old.id or new.email is distinct from old.email then
    raise exception 'Profile identity fields cannot be changed';
  end if;

  return new;
end;
$$;

create or replace trigger profiles_protect_privileges
  before update on public.profiles
  for each row execute function public.protect_profile_privileges();

-- ---------------------------------------------------------------------------
-- Departments (FR-03)
-- ---------------------------------------------------------------------------

create table public.departments (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) between 2 and 80),
  code        text not null unique
              check (code ~ '^[A-Z0-9_-]{2,12}$'),
  description text check (description is null or length(description) <= 1000),
  head_id     uuid references public.profiles (id) on delete set null,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index idx_departments_active on public.departments (is_active);
create index idx_departments_head on public.departments (head_id);

-- Close the profiles <-> departments cycle now that both tables exist.
alter table public.profiles
  add constraint fk_profiles_department
  foreign key (department_id) references public.departments (id)
  on delete set null;

create trigger departments_set_updated_at
  before update on public.departments
  for each row execute function public.set_updated_at();

-- Primary department of a profile (kept in sync with profiles.department_id
-- by application code; this table is the membership history).
create table public.department_members (
  id            uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.departments (id) on delete cascade,
  profile_id    uuid not null references public.profiles (id) on delete cascade,
  title         text check (title is null or length(trim(title)) <= 80),
  is_primary    boolean not null default true,
  joined_at     timestamptz not null default now(),
  left_at       timestamptz,
  unique (department_id, profile_id)
);

create index idx_dept_members_profile on public.department_members (profile_id)
  where left_at is null;
create index idx_dept_members_department on public.department_members (department_id)
  where left_at is null;

-- ---------------------------------------------------------------------------
-- Tasks (FR-04)
-- ---------------------------------------------------------------------------

create table public.tasks (
  id            uuid primary key default gen_random_uuid(),
  reference     text not null unique,
  title         text not null check (length(trim(title)) between 1 and 150),
  description   text check (description is null or length(description) <= 5000),
  status        text not null default 'draft'
                check (status in (
                  'draft', 'assigned', 'accepted', 'in_progress', 'submitted',
                  'under_review', 'completed', 'rejected', 'cancelled'
                )),
  priority      text not null default 'medium'
                check (priority in ('low', 'medium', 'high', 'urgent')),
  source        text not null default 'operations'
                check (source in ('management', 'operations', 'department')),
  created_by    uuid not null references public.profiles (id) on delete restrict,
  department_id uuid references public.departments (id) on delete set null,
  start_date    date,
  due_date      date,
  completed_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint chk_task_dates check (due_date is null or start_date is null or due_date >= start_date)
);

create index idx_tasks_status on public.tasks (status);
create index idx_tasks_priority on public.tasks (priority);
create index idx_tasks_due_date on public.tasks (due_date) where due_date is not null;
create index idx_tasks_department on public.tasks (department_id);
create index idx_tasks_created_by on public.tasks (created_by);
create index idx_tasks_created_at on public.tasks (created_at desc);
create index idx_tasks_title_search on public.tasks using gin (to_tsvector('english', title));

create trigger tasks_set_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

-- Sequential task references: RCA-T-0001
create sequence public.task_reference_seq;

create or replace function public.assign_task_reference()
returns trigger
language plpgsql
as $$
begin
  if new.reference is null or new.reference = '' then
    new.reference := 'RCA-T-' || lpad(nextval('public.task_reference_seq')::text, 4, '0');
  end if;
  return new;
end;
$$;

create or replace trigger tasks_assign_reference
  before insert on public.tasks
  for each row execute function public.assign_task_reference();

create table public.task_assignments (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references public.tasks (id) on delete cascade,
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  assigned_by uuid not null references public.profiles (id) on delete restrict,
  assigned_at timestamptz not null default now(),
  unique (task_id, profile_id)
);

create index idx_task_assignments_profile on public.task_assignments (profile_id);
create index idx_task_assignments_task on public.task_assignments (task_id);

create table public.task_comments (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.tasks (id) on delete cascade,
  author_id  uuid not null references public.profiles (id) on delete cascade,
  body       text not null check (length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_task_comments_task on public.task_comments (task_id, created_at);

create trigger task_comments_set_updated_at
  before update on public.task_comments
  for each row execute function public.set_updated_at();

create table public.task_attachments (
  id           uuid primary key default gen_random_uuid(),
  task_id      uuid not null references public.tasks (id) on delete cascade,
  uploaded_by  uuid not null references public.profiles (id) on delete cascade,
  file_name    text not null check (length(file_name) <= 255),
  storage_path text not null unique,
  file_size    bigint not null check (file_size > 0 and file_size <= 10485760),
  mime_type    text not null check (length(mime_type) <= 120),
  created_at   timestamptz not null default now()
);

create index idx_task_attachments_task on public.task_attachments (task_id);

create table public.task_submissions (
  id           uuid primary key default gen_random_uuid(),
  task_id      uuid not null references public.tasks (id) on delete cascade,
  submitted_by uuid not null references public.profiles (id) on delete cascade,
  notes        text check (notes is null or length(notes) <= 2000),
  status       text not null default 'pending'
               check (status in ('pending', 'approved', 'rejected')),
  reviewed_by  uuid references public.profiles (id) on delete set null,
  reviewed_at  timestamptz,
  review_notes text check (review_notes is null or length(review_notes) <= 2000),
  created_at   timestamptz not null default now()
);

create index idx_task_submissions_task on public.task_submissions (task_id);
create index idx_task_submissions_status on public.task_submissions (status);

-- ---------------------------------------------------------------------------
-- Task state machine (FR-04)
--
-- Mirrors TASK_STATUS_TRANSITIONS in packages/types/src/enums.ts. Enforced
-- here so no client can move a task to an illegal state.
-- ---------------------------------------------------------------------------

create or replace function public.enforce_task_transition()
returns trigger
language plpgsql
as $$
declare
  v_allowed text[];
  v_is_assignee boolean;
begin
  if new.status = old.status then
    return new;
  end if;

  case old.status
    when 'draft'         then v_allowed := array['assigned', 'cancelled'];
    when 'assigned'      then v_allowed := array['accepted', 'in_progress', 'cancelled'];
    when 'accepted'      then v_allowed := array['in_progress', 'cancelled'];
    when 'in_progress'   then v_allowed := array['submitted', 'cancelled'];
    when 'submitted'     then v_allowed := array['under_review', 'rejected'];
    when 'under_review'  then v_allowed := array['completed', 'rejected'];
    when 'rejected'      then v_allowed := array['assigned', 'in_progress'];
    when 'cancelled'     then v_allowed := array['draft'];
    else                      v_allowed := array[]::text[];
  end case;

  if not (new.status = any (v_allowed)) then
    raise exception 'Illegal task status transition: % -> %', old.status, new.status;
  end if;

  -- Reviewer-only outcomes.
  if new.status in ('completed', 'rejected', 'under_review')
     and coalesce(public.has_permission('task.review'), false) = false then
    raise exception 'Only reviewers may move a task to %', new.status;
  end if;

  -- Assignment-related outcomes require task.assign.
  if new.status = 'assigned'
     and coalesce(public.has_permission('task.assign'), false) = false then
    raise exception 'Only users with task.assign may assign a task';
  end if;

  -- Workers may only progress their own tasks.
  if new.status in ('accepted', 'in_progress', 'submitted') then
    select exists (
      select 1 from public.task_assignments
      where task_id = new.id and profile_id = auth.uid()
    ) into v_is_assignee;

    if coalesce(public.has_permission('task.update_any'), false) = false
       and new.created_by <> auth.uid()
       and v_is_assignee = false then
      raise exception 'You are not assigned to this task';
    end if;
  end if;

  if new.status = 'completed' and new.completed_at is null then
    new.completed_at := now();
  end if;
  if new.status <> 'completed' then
    new.completed_at := null;
  end if;

  return new;
end;
$$;

create or replace trigger tasks_enforce_transition
  before update on public.tasks
  for each row
  when (old.status is distinct from new.status)
  execute function public.enforce_task_transition();

-- ---------------------------------------------------------------------------
-- Inventory (FR-05)
-- ---------------------------------------------------------------------------

create table public.inventory_categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (length(trim(name)) between 2 and 60),
  code        text not null unique check (code ~ '^[A-Z0-9_-]{2,12}$'),
  description text check (description is null or length(description) <= 500),
  created_at  timestamptz not null default now()
);

create table public.inventory_items (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (length(trim(name)) between 1 and 120),
  code           text not null unique check (code ~ '^[A-Za-z0-9_-]{2,40}$'),
  category_id    uuid references public.inventory_categories (id) on delete set null,
  quantity       integer not null default 0 check (quantity >= 0),
  unit           text not null check (length(trim(unit)) between 1 and 20),
  minimum_stock  integer not null default 0 check (minimum_stock >= 0),
  condition      text not null default 'good'
                 check (condition in ('excellent', 'good', 'fair', 'poor', 'unserviceable')),
  location       text check (location is null or length(trim(location)) <= 120),
  notes          text check (notes is null or length(notes) <= 5000),
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index idx_inventory_items_category on public.inventory_items (category_id);
create index idx_inventory_items_active on public.inventory_items (is_active);
create index idx_inventory_items_name_search on public.inventory_items using gin (to_tsvector('english', name));
create index idx_inventory_items_low_stock on public.inventory_items (id)
  where is_active and minimum_stock > 0;

create trigger inventory_items_set_updated_at
  before update on public.inventory_items
  for each row execute function public.set_updated_at();

create table public.inventory_transactions (
  id               uuid primary key default gen_random_uuid(),
  item_id          uuid not null references public.inventory_items (id) on delete restrict,
  type             text not null
                   check (type in ('addition', 'issuance', 'return', 'adjustment', 'disposal')),
  quantity         integer not null check (quantity > 0),
  condition_before text check (condition_before in ('excellent', 'good', 'fair', 'poor', 'unserviceable')),
  condition_after  text check (condition_after in ('excellent', 'good', 'fair', 'poor', 'unserviceable')),
  status           text not null default 'approved'
                   check (status in ('pending', 'approved', 'rejected')),
  reference        text check (reference is null or length(reference) <= 60),
  notes            text check (notes is null or length(notes) <= 5000),
  performed_by     uuid not null references public.profiles (id) on delete restrict,
  approved_by      uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now()
);

create index idx_inv_transactions_item on public.inventory_transactions (item_id, created_at desc);
create index idx_inv_transactions_type on public.inventory_transactions (type);
create index idx_inv_transactions_status on public.inventory_transactions (status);
create index idx_inv_transactions_performed_by on public.inventory_transactions (performed_by);
create index idx_inv_transactions_created_at on public.inventory_transactions (created_at desc);

-- Stock integrity: quantity may ONLY move through a transaction row.
-- Shared by both the insert trigger and the approval path.
create or replace function public.apply_inventory_transaction_for(p_tx public.inventory_transactions)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item    public.inventory_items%rowtype;
  v_delta   integer;
  v_new_qty integer;
begin
  select * into v_item
  from public.inventory_items
  where id = p_tx.item_id
  for update;

  if not found then
    raise exception 'Inventory item % not found', p_tx.item_id;
  end if;

  v_delta := case when p_tx.type in ('issuance', 'disposal')
                  then -p_tx.quantity
                  else p_tx.quantity end;

  v_new_qty := v_item.quantity + v_delta;

  if v_new_qty < 0 then
    raise exception 'Insufficient stock for %: requested %, available %',
      v_item.name, p_tx.quantity, v_item.quantity;
  end if;

  -- Temporarily lift the quantity guard: this UPDATE fires from inside the
  -- transaction trigger, so pg_trigger_depth() > 1 identifies it as legitimate.
  update public.inventory_items
     set quantity = v_new_qty,
         condition = coalesce(p_tx.condition_after, condition)
   where id = p_tx.item_id;
end;
$$;

-- Insert path: approved transactions move stock immediately; pending and
-- rejected transactions are inert until approved.
create or replace function public.apply_inventory_transaction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'approved' then
    perform public.apply_inventory_transaction_for(new);
  end if;
  return new;
end;
$$;

create or replace trigger inventory_transactions_apply
  before insert on public.inventory_transactions
  for each row execute function public.apply_inventory_transaction();

-- Approval path (pending -> approved) applies the movement and stamps the
-- approver. Runs as SECURITY DEFINER so approval works under RLS.
create or replace function public.apply_pending_inventory_approval()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tx public.inventory_transactions;
begin
  v_tx := new;
  new.approved_by := coalesce(new.approved_by, auth.uid());
  v_tx.approved_by := new.approved_by;
  perform public.apply_inventory_transaction_for(v_tx);
  return new;
end;
$$;

create or replace trigger inventory_transactions_approve
  before update on public.inventory_transactions
  for each row
  when (old.status = 'pending' and new.status = 'approved')
  execute function public.apply_pending_inventory_approval();

-- An approved transaction is immutable: quantity, type and item can no longer
-- be edited (corrective movements are recorded as new transactions).
create or replace function public.guard_inventory_transaction_immutable()
returns trigger
language plpgsql
as $$
begin
  if old.status = 'approved'
     and (new.item_id is distinct from old.item_id
          or new.type is distinct from old.type
          or new.quantity is distinct from old.quantity) then
    raise exception 'Approved inventory transactions cannot be altered — record a new transaction instead';
  end if;
  return new;
end;
$$;

create or replace trigger inventory_transactions_guard
  before update on public.inventory_transactions
  for each row execute function public.guard_inventory_transaction_immutable();

-- Block direct quantity edits outside of transactions.
-- Legitimate writes originate from the inventory_transactions trigger and
-- therefore run at trigger depth >= 2; a plain client UPDATE runs at depth 1.
create or replace function public.guard_inventory_quantity()
returns trigger
language plpgsql
as $$
begin
  if new.quantity is distinct from old.quantity
     and pg_trigger_depth() < 2 then
    raise exception 'Stock quantity may only change through an inventory transaction';
  end if;
  return new;
end;
$$;

create or replace trigger inventory_items_guard_quantity
  before update on public.inventory_items
  for each row execute function public.guard_inventory_quantity();

-- ---------------------------------------------------------------------------
-- Facilities & maintenance (FR-06)
-- ---------------------------------------------------------------------------

create table public.facilities (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) between 1 and 100),
  type        text not null default 'other'
              check (type in ('ground', 'pitch', 'pavilion', 'stand', 'nets',
                              'storage', 'office', 'car_park', 'utility', 'other')),
  location    text check (location is null or length(trim(location)) <= 120),
  condition   text not null default 'good'
              check (condition in ('excellent', 'good', 'fair', 'poor', 'critical')),
  status      text not null default 'operational'
              check (status in ('operational', 'restricted', 'closed')),
  capacity    integer check (capacity is null or capacity >= 0),
  description text check (description is null or length(description) <= 5000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index idx_facilities_type on public.facilities (type);
create index idx_facilities_status on public.facilities (status);

create trigger facilities_set_updated_at
  before update on public.facilities
  for each row execute function public.set_updated_at();

create table public.maintenance_requests (
  id               uuid primary key default gen_random_uuid(),
  reference        text not null unique,
  facility_id      uuid references public.facilities (id) on delete set null,
  title            text not null check (length(trim(title)) between 1 and 150),
  description      text check (description is null or length(description) <= 5000),
  status           text not null default 'reported'
                   check (status in ('reported', 'assigned', 'in_progress',
                                     'on_hold', 'completed', 'cancelled')),
  priority         text not null default 'medium'
                   check (priority in ('low', 'medium', 'high', 'urgent')),
  reported_by      uuid not null references public.profiles (id) on delete restrict,
  assigned_to      uuid references public.profiles (id) on delete set null,
  scheduled_date   date,
  completed_at     timestamptz,
  resolution_notes text check (resolution_notes is null or length(resolution_notes) <= 2000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index idx_maintenance_facility on public.maintenance_requests (facility_id);
create index idx_maintenance_status on public.maintenance_requests (status);
create index idx_maintenance_priority on public.maintenance_requests (priority);
create index idx_maintenance_assigned on public.maintenance_requests (assigned_to);
create index idx_maintenance_created_at on public.maintenance_requests (created_at desc);

create trigger maintenance_requests_set_updated_at
  before update on public.maintenance_requests
  for each row execute function public.set_updated_at();

create sequence public.maintenance_reference_seq;

create or replace function public.assign_maintenance_reference()
returns trigger
language plpgsql
as $$
begin
  if new.reference is null or new.reference = '' then
    new.reference := 'RCA-M-' || lpad(nextval('public.maintenance_reference_seq')::text, 4, '0');
  end if;
  return new;
end;
$$;

create or replace trigger maintenance_assign_reference
  before insert on public.maintenance_requests
  for each row execute function public.assign_maintenance_reference();

-- ---------------------------------------------------------------------------
-- Events (FR-06 extension)
-- ---------------------------------------------------------------------------

create table public.events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(trim(title)) between 1 and 150),
  description text check (description is null or length(description) <= 5000),
  start_date  timestamptz not null,
  end_date    timestamptz,
  location    text check (location is null or length(trim(location)) <= 150),
  status      text not null default 'draft'
              check (status in ('draft', 'published', 'ongoing', 'completed', 'cancelled')),
  created_by  uuid not null references public.profiles (id) on delete restrict,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint chk_event_dates check (end_date is null or end_date >= start_date)
);

create index idx_events_start_date on public.events (start_date);
create index idx_events_status on public.events (status);

create trigger events_set_updated_at
  before update on public.events
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Notifications & announcements (FR-07)
-- ---------------------------------------------------------------------------

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  type       text not null
             check (type in ('task_assigned', 'task_status_changed', 'task_due_soon',
                             'task_overdue', 'task_approved', 'task_rejected',
                             'inventory_low_stock', 'inventory_transaction',
                             'maintenance_update', 'announcement', 'system')),
  title      text not null check (length(trim(title)) between 1 and 200),
  body       text check (body is null or length(body) <= 2000),
  link       text check (link is null or length(link) <= 500),
  read_at    timestamptz,
  created_at timestamptz not null default now()
);

create index idx_notifications_user on public.notifications (user_id, created_at desc);
create index idx_notifications_unread on public.notifications (user_id) where read_at is null;

create table public.announcements (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (length(trim(title)) between 1 and 150),
  body          text not null check (length(trim(body)) between 1 and 5000),
  audience      text not null default 'all'
                check (audience in ('all', 'department')),
  department_id uuid references public.departments (id) on delete cascade,
  published_by  uuid not null references public.profiles (id) on delete restrict,
  published_at  timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  constraint chk_announcement_scope check (
    audience = 'all' or department_id is not null
  )
);

create index idx_announcements_published on public.announcements (published_at desc);
create index idx_announcements_department on public.announcements (department_id);

-- Fan an announcement out to its audience.
create or replace function public.notify_announcement_recipients()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.audience = 'department' then
    insert into public.notifications (user_id, type, title, body, link)
    select dm.profile_id,
           'announcement',
           new.title,
           left(new.body, 2000),
           '/announcements'
    from public.department_members dm
    where dm.department_id = new.department_id
      and dm.left_at is null
      and exists (select 1 from public.profiles p where p.id = dm.profile_id and p.status = 'active')
    on conflict do nothing;
  else
    insert into public.notifications (user_id, type, title, body, link)
    select p.id, 'announcement', new.title, left(new.body, 2000), '/announcements'
    from public.profiles p
    where p.status = 'active'
    on conflict do nothing;
  end if;
  return new;
end;
$$;

create or replace trigger announcements_notify
  after insert on public.announcements
  for each row execute function public.notify_announcement_recipients();

-- Notify assignees when they are assigned a task.
create or replace function public.notify_task_assignment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text;
begin
  select title into v_title from public.tasks where id = new.task_id;

  if new.profile_id <> new.assigned_by then
    insert into public.notifications (user_id, type, title, body, link)
    values (
      new.profile_id,
      'task_assigned',
      'New task assigned to you',
      v_title,
      '/tasks/' || new.task_id
    );
  end if;
  return new;
end;
$$;

create or replace trigger task_assignments_notify
  after insert on public.task_assignments
  for each row execute function public.notify_task_assignment();

-- Notify participants when task status changes.
create or replace function public.notify_task_status_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text;
  v_title text;
begin
  v_type := case new.status
    when 'completed' then 'task_approved'
    when 'rejected'  then 'task_rejected'
    when 'submitted' then 'task_status_changed'
    else 'task_status_changed'
  end;

  v_title := 'Task ' || new.reference || ' is now ' || replace(new.status, '_', ' ');

  insert into public.notifications (user_id, type, title, body, link)
  select u.profile_id, v_type, v_title, new.title, '/tasks/' || new.id
  from (
    select profile_id from public.task_assignments where task_id = new.id
    union
    select new.created_by as profile_id
  ) u(profile_id)
  where u.profile_id <> auth.uid()
    and exists (select 1 from public.profiles p where p.id = u.profile_id and p.status = 'active');

  return new;
end;
$$;

create or replace trigger tasks_notify_status
  after update on public.tasks
  for each row
  when (old.status is distinct from new.status)
  execute function public.notify_task_status_change();

-- Helper used by the low-stock fan-out (avoids re-checking per row).
create or replace function public.has_permission_for_role(p_role text, p_code text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.roles r
    join public.role_permissions rp on rp.role_id = r.id
    join public.permissions perm on perm.id = rp.permission_id
    where r.name = p_role and perm.code = p_code
  );
$$;

-- Raise a low-stock alert when quantity first falls to/below the threshold.
-- `tg_op` lets the same body serve both INSERT (new item under threshold)
-- and UPDATE (crossing the threshold) triggers.
create or replace function public.notify_low_stock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_previous integer;
begin
  v_previous := case when tg_op = 'UPDATE' then old.quantity else null end;

  if new.is_active
     and new.minimum_stock > 0
     and new.quantity <= new.minimum_stock
     and (v_previous is null or v_previous > new.minimum_stock) then

    insert into public.notifications (user_id, type, title, body, link)
    select p.id,
           'inventory_low_stock',
           'Low stock: ' || new.name,
           'Available: ' || new.quantity || ' ' || new.unit ||
             ' (threshold ' || new.minimum_stock || ')',
           '/inventory/' || new.id
    from public.profiles p
    where p.status = 'active'
      and public.has_permission_for_role(p.role, 'inventory.manage')
      and not exists (
        select 1 from public.notifications n
        where n.user_id = p.id
          and n.type = 'inventory_low_stock'
          and n.link = '/inventory/' || new.id
          and n.read_at is null
      );
  end if;

  return new;
end;
$$;

create or replace trigger inventory_items_low_stock_insert
  after insert on public.inventory_items
  for each row execute function public.notify_low_stock();

create or replace trigger inventory_items_low_stock_update
  after update on public.inventory_items
  for each row
  when (new.quantity is distinct from old.quantity)
  execute function public.notify_low_stock();

-- ---------------------------------------------------------------------------
-- Audit trail (spec §22, FR-08)
-- ---------------------------------------------------------------------------

create table public.audit_logs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references public.profiles (id) on delete set null,
  action     text not null
             check (action in ('create', 'update', 'delete', 'login', 'logout',
                               'login_failed', 'password_reset', 'permission_denied',
                               'export', 'approve', 'reject')),
  table_name text check (table_name is null or length(table_name) <= 60),
  record_id  uuid,
  old_data   jsonb,
  new_data   jsonb,
  ip_address text check (ip_address is null or length(ip_address) <= 45),
  user_agent text check (user_agent is null or length(user_agent) <= 500),
  created_at timestamptz not null default now()
);

create index idx_audit_user on public.audit_logs (user_id, created_at desc);
create index idx_audit_action on public.audit_logs (action, created_at desc);
create index idx_audit_table on public.audit_logs (table_name, created_at desc);
create index idx_audit_created_at on public.audit_logs (created_at desc);

-- Generic row-change auditor for sensitive tables.
create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    insert into public.audit_logs (user_id, action, table_name, record_id, old_data)
    values (auth.uid(), 'delete', tg_table_name, old.id, to_jsonb(old));
    return old;
  elsif tg_op = 'UPDATE' then
    -- Only record meaningful changes to avoid noise.
    if to_jsonb(new) is distinct from to_jsonb(old) then
      insert into public.audit_logs (user_id, action, table_name, record_id, old_data, new_data)
      values (auth.uid(), 'update', tg_table_name, new.id, to_jsonb(old), to_jsonb(new));
    end if;
    return new;
  else
    insert into public.audit_logs (user_id, action, table_name, record_id, new_data)
    values (auth.uid(), 'create', tg_table_name, new.id, to_jsonb(new));
    return new;
  end if;
end;
$$;

create or replace trigger audit_profiles
  after insert or update or delete on public.profiles
  for each row execute function public.audit_row_change();

create or replace trigger audit_inventory_transactions
  after insert or update or delete on public.inventory_transactions
  for each row execute function public.audit_row_change();

create or replace trigger audit_departments
  after insert or update or delete on public.departments
  for each row execute function public.audit_row_change();

create or replace trigger audit_maintenance
  after insert or update or delete on public.maintenance_requests
  for each row execute function public.audit_row_change();

-- Record authentication and security events from client code.
-- Forces user_id to the caller — clients cannot forge someone else's audit.
create or replace function public.record_auth_event(
  p_action text,
  p_ip text default null,
  p_user_agent text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if p_action not in ('login', 'logout', 'login_failed', 'password_reset', 'permission_denied', 'export') then
    raise exception 'Invalid audit action';
  end if;

  insert into public.audit_logs (user_id, action, ip_address, user_agent)
  values (auth.uid(), p_action, p_ip, left(p_user_agent, 500))
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.record_auth_event(text, text, text) from public;
grant execute on function public.record_auth_event(text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime (supabase_realtime publication)
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.notifications;
    alter publication supabase_realtime add table public.tasks;
    alter publication supabase_realtime add table public.announcements;
  end if;
exception
  when duplicate_object then null; -- already part of the publication
  when undefined_object then null; -- publication not present (local tooling)
end;
$$;

set check_function_bodies = on;
