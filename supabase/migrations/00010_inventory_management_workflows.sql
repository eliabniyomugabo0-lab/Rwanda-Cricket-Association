-- ============================================================================
-- RCA Management System — inventory request and asset workflows
-- Migration: 00010_inventory_management_workflows.sql
-- Additive only. Do not push to production before owner review and approval.
-- Existing inventory rows, balances and transaction history are preserved.
-- ============================================================================

-- Item classification remains NULL for existing rows until RCA staff review
-- them; no type is guessed from legacy item names.
alter table public.inventory_items
  add column item_type text,
  add column reorder_level integer,
  add constraint inventory_items_item_type_check
    check (item_type is null or item_type in ('consumable', 'equipment', 'clothing', 'award', 'other')),
  add constraint inventory_items_reorder_level_check
    check (reorder_level is null or reorder_level >= 0);

create table public.inventory_suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 160),
  contact_name text check (contact_name is null or length(trim(contact_name)) <= 120),
  email text check (email is null or length(trim(email)) <= 254),
  phone text check (phone is null or length(trim(phone)) <= 40),
  address text check (address is null or length(trim(address)) <= 500),
  notes text check (notes is null or length(notes) <= 2000),
  is_active boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_inventory_suppliers_active on public.inventory_suppliers (is_active, name);
create trigger inventory_suppliers_set_updated_at
  before update on public.inventory_suppliers
  for each row execute function public.set_updated_at();

alter table public.inventory_items
  add column supplier_id uuid references public.inventory_suppliers (id) on delete set null;

create table public.inventory_item_variants (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items (id) on delete restrict,
  variant_code text not null check (length(trim(variant_code)) between 1 and 60),
  size text check (size is null or length(trim(size)) <= 40),
  gender text check (gender is null or length(trim(gender)) <= 40),
  colour text check (colour is null or length(trim(colour)) <= 60),
  design text check (design is null or length(trim(design)) <= 100),
  quantity integer not null default 0 check (quantity >= 0),
  is_active boolean not null default true,
  notes text check (notes is null or length(notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (item_id, variant_code)
);

create index idx_inventory_variants_item on public.inventory_item_variants (item_id, is_active);
create trigger inventory_item_variants_set_updated_at
  before update on public.inventory_item_variants
  for each row execute function public.set_updated_at();

create or replace function public.guard_inventory_variant_quantity()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' and new.quantity <> 0 then
    raise exception 'Variant stock must be opened through an inventory transaction';
  end if;
  if tg_op = 'UPDATE'
     and new.quantity is distinct from old.quantity
     and pg_trigger_depth() < 2 then
    raise exception 'Variant stock may only change through an inventory transaction';
  end if;
  return new;
end;
$$;

create trigger inventory_item_variants_guard_quantity
  before insert or update on public.inventory_item_variants
  for each row execute function public.guard_inventory_variant_quantity();

create table public.inventory_assets (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items (id) on delete restrict,
  asset_tag text not null unique check (length(trim(asset_tag)) between 2 and 80),
  serial_number text unique check (serial_number is null or length(trim(serial_number)) <= 120),
  brand text check (brand is null or length(trim(brand)) <= 100),
  model text check (model is null or length(trim(model)) <= 100),
  condition text not null default 'good'
    check (condition in ('excellent', 'good', 'fair', 'poor', 'unserviceable')),
  status text not null default 'available'
    check (status in ('available', 'assigned', 'damaged', 'lost', 'retired')),
  notes text check (notes is null or length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_inventory_assets_item_status on public.inventory_assets (item_id, status);
create trigger inventory_assets_set_updated_at
  before update on public.inventory_assets
  for each row execute function public.set_updated_at();

create table public.stock_requests (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  requester_id uuid not null references public.profiles (id) on delete restrict,
  recipient_id uuid not null references public.profiles (id) on delete restrict,
  department_id uuid references public.departments (id) on delete set null,
  purpose text not null check (length(trim(purpose)) between 3 and 2000),
  needed_by date,
  status text not null default 'pending_approval'
    check (status in ('pending_approval', 'approved', 'partially_approved', 'rejected', 'partially_fulfilled', 'fulfilled', 'cancelled')),
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  decision_notes text check (decision_notes is null or length(decision_notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_stock_requests_requester on public.stock_requests (requester_id, created_at desc);
create index idx_stock_requests_status on public.stock_requests (status, created_at desc);
create index idx_stock_requests_department on public.stock_requests (department_id, created_at desc);
create trigger stock_requests_set_updated_at
  before update on public.stock_requests
  for each row execute function public.set_updated_at();

create sequence public.inventory_stock_request_reference_seq;

create or replace function public.assign_inventory_stock_request_reference()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.reference is null or trim(new.reference) = '' then
    new.reference := 'RCA-IR-' || lpad(nextval('public.inventory_stock_request_reference_seq')::text, 5, '0');
  end if;
  return new;
end;
$$;

create trigger stock_requests_assign_reference
  before insert on public.stock_requests
  for each row execute function public.assign_inventory_stock_request_reference();

create table public.stock_request_items (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.stock_requests (id) on delete restrict,
  item_id uuid not null references public.inventory_items (id) on delete restrict,
  variant_id uuid references public.inventory_item_variants (id) on delete restrict,
  requested_quantity integer not null check (requested_quantity > 0),
  approved_quantity integer not null default 0 check (approved_quantity >= 0),
  fulfilled_quantity integer not null default 0 check (fulfilled_quantity >= 0),
  notes text check (notes is null or length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint stock_request_item_approval_bound check (approved_quantity <= requested_quantity),
  constraint stock_request_item_fulfilment_bound check (fulfilled_quantity <= approved_quantity)
);

create index idx_stock_request_items_request on public.stock_request_items (request_id);
create index idx_stock_request_items_item on public.stock_request_items (item_id, variant_id);
create trigger stock_request_items_set_updated_at
  before update on public.stock_request_items
  for each row execute function public.set_updated_at();

create table public.stock_request_approvals (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.stock_requests (id) on delete restrict,
  actor_id uuid not null references public.profiles (id) on delete restrict,
  decision text not null check (decision in ('approved', 'partially_approved', 'rejected')),
  notes text check (notes is null or length(notes) <= 1000),
  decided_at timestamptz not null default now()
);

create index idx_stock_request_approvals_request on public.stock_request_approvals (request_id, decided_at desc);

create table public.stock_request_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.stock_requests (id) on delete restrict,
  actor_id uuid references public.profiles (id) on delete set null,
  event_type text not null check (event_type in ('created', 'submitted', 'approved', 'partially_approved', 'rejected', 'issue_prepared', 'issue_cancelled', 'receipt_confirmed', 'cancelled')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index idx_stock_request_events_request on public.stock_request_events (request_id, created_at);

create table public.inventory_equipment_assignments (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.inventory_assets (id) on delete restrict,
  assigned_to_profile_id uuid references public.profiles (id) on delete restrict,
  assigned_to_department_id uuid references public.departments (id) on delete restrict,
  assigned_by uuid not null references public.profiles (id) on delete restrict,
  assigned_at timestamptz not null default now(),
  expected_return_at timestamptz,
  returned_at timestamptz,
  condition_out text not null check (condition_out in ('excellent', 'good', 'fair', 'poor', 'unserviceable')),
  condition_in text check (condition_in is null or condition_in in ('excellent', 'good', 'fair', 'poor', 'unserviceable')),
  status text not null default 'assigned' check (status in ('assigned', 'returned', 'damaged', 'lost')),
  notes text check (notes is null or length(notes) <= 2000),
  created_at timestamptz not null default now(),
  constraint inventory_assignment_single_recipient check (num_nonnulls(assigned_to_profile_id, assigned_to_department_id) = 1),
  constraint inventory_assignment_return_time check (returned_at is null or returned_at >= assigned_at)
);

create unique index idx_inventory_assignment_active_asset on public.inventory_equipment_assignments (asset_id) where returned_at is null and status = 'assigned';
create index idx_inventory_assignment_profile on public.inventory_equipment_assignments (assigned_to_profile_id, assigned_at desc);
create index idx_inventory_assignment_department on public.inventory_equipment_assignments (assigned_to_department_id, assigned_at desc);

create table public.inventory_equipment_events (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.inventory_assets (id) on delete restrict,
  assignment_id uuid references public.inventory_equipment_assignments (id) on delete set null,
  actor_id uuid references public.profiles (id) on delete set null,
  event_type text not null check (event_type in ('assigned', 'returned', 'damaged', 'lost', 'repair_started', 'repair_completed', 'retired')),
  notes text check (notes is null or length(notes) <= 2000),
  created_at timestamptz not null default now()
);

create index idx_inventory_equipment_events_asset on public.inventory_equipment_events (asset_id, created_at desc);

create table public.inventory_purchase_requests (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  requested_by uuid not null references public.profiles (id) on delete restrict,
  supplier_id uuid references public.inventory_suppliers (id) on delete set null,
  department_id uuid references public.departments (id) on delete set null,
  purpose text not null check (length(trim(purpose)) between 3 and 2000),
  status text not null default 'draft' check (status in ('draft', 'pending_approval', 'approved', 'rejected', 'ordered', 'received', 'cancelled')),
  approved_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_inventory_purchase_requests_status on public.inventory_purchase_requests (status, created_at desc);
create trigger inventory_purchase_requests_set_updated_at
  before update on public.inventory_purchase_requests
  for each row execute function public.set_updated_at();

create table public.inventory_stock_audits (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  conducted_by uuid not null references public.profiles (id) on delete restrict,
  department_id uuid references public.departments (id) on delete set null,
  status text not null default 'draft' check (status in ('draft', 'in_progress', 'completed', 'cancelled')),
  notes text check (notes is null or length(notes) <= 2000),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint inventory_stock_audit_completion check (completed_at is null or completed_at >= started_at)
);

create index idx_inventory_stock_audits_status on public.inventory_stock_audits (status, started_at desc);

create table public.inventory_stock_audit_items (
  id uuid primary key default gen_random_uuid(),
  audit_id uuid not null references public.inventory_stock_audits (id) on delete restrict,
  item_id uuid not null references public.inventory_items (id) on delete restrict,
  variant_id uuid references public.inventory_item_variants (id) on delete restrict,
  expected_quantity integer not null check (expected_quantity >= 0),
  counted_quantity integer check (counted_quantity is null or counted_quantity >= 0),
  counted_by uuid references public.profiles (id) on delete set null,
  counted_at timestamptz,
  notes text check (notes is null or length(notes) <= 1000)
);

create index idx_inventory_stock_audit_items_audit on public.inventory_stock_audit_items (audit_id);
create unique index idx_inventory_stock_audit_items_unique
  on public.inventory_stock_audit_items (audit_id, item_id, coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid));

alter table public.inventory_transactions
  add column variant_id uuid references public.inventory_item_variants (id) on delete restrict,
  add column stock_request_item_id uuid references public.stock_request_items (id) on delete restrict,
  add column received_by uuid references public.profiles (id) on delete restrict,
  add column received_at timestamptz;

create index idx_inventory_transactions_request_item on public.inventory_transactions (stock_request_item_id, status);
create index idx_inventory_transactions_variant on public.inventory_transactions (variant_id, created_at desc);

-- New grants are role-configurable. Internal roles may create requests; actual
-- approvals still require inventory.approve, which is already database-backed.
insert into public.permissions (code, module, description) values
  ('inventory.request.create', 'inventory', 'Create and submit stock requests'),
  ('inventory.supplier.manage', 'inventory', 'Manage inventory suppliers'),
  ('inventory.audit.manage', 'inventory', 'Conduct and complete stock audits'),
  ('inventory.purchase.manage', 'inventory', 'Create and manage purchase requests')
on conflict (code) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code = 'inventory.request.create'
where r.name in ('super_admin', 'association_management', 'operations_manager', 'department_head', 'staff')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code in ('inventory.supplier.manage', 'inventory.audit.manage', 'inventory.purchase.manage')
where r.name in ('super_admin', 'operations_manager')
on conflict do nothing;

-- A request may only reduce stock through an issuance transaction attached to
-- an approved request line. Issuance is held pending until the recipient
-- confirms receipt.
create or replace function public.apply_inventory_transaction_for(p_tx public.inventory_transactions)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item public.inventory_items%rowtype;
  v_variant public.inventory_item_variants%rowtype;
  v_delta integer;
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

  if p_tx.variant_id is not null then
    select * into v_variant
    from public.inventory_item_variants
    where id = p_tx.variant_id and item_id = p_tx.item_id
    for update;

    if not found then
      raise exception 'Inventory variant does not belong to item %', p_tx.item_id;
    end if;

    if v_variant.quantity + v_delta < 0 then
      raise exception 'Insufficient variant stock for %: requested %, available %',
        v_variant.variant_code, p_tx.quantity, v_variant.quantity;
    end if;

    update public.inventory_item_variants
       set quantity = quantity + v_delta
     where id = p_tx.variant_id;
  end if;

  update public.inventory_items
     set quantity = v_new_qty,
         condition = coalesce(p_tx.condition_after, condition)
   where id = p_tx.item_id;
end;
$$;

create or replace function public.guard_inventory_request_issuance()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request_item public.stock_request_items%rowtype;
  v_request public.stock_requests%rowtype;
  v_reserved integer;
begin
  if new.type <> 'issuance' then
    if new.stock_request_item_id is not null then
      raise exception 'Only an issuance may reference a stock request line';
    end if;
    return new;
  end if;

  if new.stock_request_item_id is null then
    if tg_op = 'UPDATE'
       and old.stock_request_item_id is null
       and old.status = 'pending'
       and new.status = 'rejected' then
      return new;
    end if;
    if tg_op = 'UPDATE'
       and old.stock_request_item_id is null
       and old.status = 'approved'
       and new.status = old.status then
      return new;
    end if;
    raise exception 'Stock may only be issued against an approved stock request';
  end if;

  select * into v_request_item
  from public.stock_request_items
  where id = new.stock_request_item_id and item_id = new.item_id
  for update;

  if not found then
    raise exception 'The stock request line does not match the inventory item';
  end if;

  select * into v_request
  from public.stock_requests
  where id = v_request_item.request_id
  for update;

  if v_request.status not in ('approved', 'partially_approved', 'partially_fulfilled') then
    raise exception 'Stock request is not approved for issue';
  end if;

  if new.status = 'approved' then
    if tg_op <> 'UPDATE'
       or old.status <> 'pending'
       or new.received_by is null
       or new.received_by <> v_request.recipient_id
       or new.received_by <> auth.uid()
       or new.received_at is null then
      raise exception 'The named recipient must confirm receipt before stock is issued';
    end if;
    new.received_at := now();
  elsif new.status = 'rejected' then
    if tg_op <> 'UPDATE'
       or old.status <> 'pending'
       or old.performed_by <> auth.uid()
       or length(trim(coalesce(new.notes, ''))) < 2 then
      raise exception 'Only the stock officer may cancel a prepared issue with a reason';
    end if;
  elsif new.status <> 'pending' then
    raise exception 'An issuance must remain pending until recipient confirmation';
  end if;

  select coalesce(sum(t.quantity), 0)::integer into v_reserved
  from public.inventory_transactions t
  where t.stock_request_item_id = v_request_item.id
    and t.status in ('pending', 'approved')
    and (tg_op = 'INSERT' or t.id <> new.id);

  if v_reserved + new.quantity > v_request_item.approved_quantity then
    raise exception 'Issue quantity exceeds the approved request quantity';
  end if;

  if new.status = 'pending' and v_request_item.fulfilled_quantity + v_reserved + new.quantity > v_request_item.approved_quantity then
    raise exception 'Issue quantity exceeds the remaining approved quantity';
  end if;

  if new.approved_by is null then
    select a.actor_id into new.approved_by
    from public.stock_request_approvals a
    where a.request_id = v_request.id
      and a.decision in ('approved', 'partially_approved')
    order by a.decided_at desc
    limit 1;
  end if;

  return new;
end;
$$;

create trigger inventory_transactions_request_issuance
  before insert or update on public.inventory_transactions
  for each row execute function public.guard_inventory_request_issuance();

create or replace function public.guard_inventory_request_transaction_immutable()
returns trigger
language plpgsql
as $$
begin
  if old.status = 'approved' and new.status is distinct from old.status then
    raise exception 'Approved inventory transactions cannot be reopened or reversed';
  end if;
  if old.stock_request_item_id is not null
     and (new.stock_request_item_id is distinct from old.stock_request_item_id
          or new.variant_id is distinct from old.variant_id
          or new.received_by is distinct from old.received_by
          or new.received_at is distinct from old.received_at) then
    raise exception 'Request-linked issue evidence cannot be changed';
  end if;
  if old.stock_request_item_id is not null and old.status = 'approved'
     and to_jsonb(new) is distinct from to_jsonb(old) then
    raise exception 'Confirmed stock issues are immutable';
  end if;
  return new;
end;
$$;

create trigger inventory_request_transactions_immutable
  before update on public.inventory_transactions
  for each row execute function public.guard_inventory_request_transaction_immutable();

create or replace function public.create_inventory_stock_request(
  p_purpose text,
  p_needed_by date,
  p_department_id uuid,
  p_items jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request_id uuid;
  v_line record;
  v_item public.inventory_items%rowtype;
  v_variant public.inventory_item_variants%rowtype;
begin
  if auth.uid() is null or not coalesce(public.has_permission('inventory.request.create'), false) then
    raise exception 'You do not have permission to request stock';
  end if;
  if p_department_id is not null
     and p_department_id is distinct from (select department_id from public.profiles where id = auth.uid())
     and not coalesce(public.has_permission('inventory.manage'), false) then
    raise exception 'You may only request stock for your own department';
  end if;
  if length(trim(coalesce(p_purpose, ''))) < 3 or length(p_purpose) > 2000 then
    raise exception 'Request purpose must be between 3 and 2000 characters';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'A stock request must contain at least one item';
  end if;

  insert into public.stock_requests (requester_id, recipient_id, department_id, purpose, needed_by)
  values (auth.uid(), auth.uid(), p_department_id, trim(p_purpose), p_needed_by)
  returning id into v_request_id;

  for v_line in
    select * from jsonb_to_recordset(p_items) as x(item_id uuid, variant_id uuid, quantity integer, notes text)
  loop
    if v_line.quantity is null or v_line.quantity < 1 then
      raise exception 'Requested quantities must be positive integers';
    end if;

    select * into v_item
    from public.inventory_items
    where id = v_line.item_id and is_active
    for share;
    if not found then
      raise exception 'An inventory item in this request is unavailable';
    end if;

    if v_line.variant_id is not null then
      select * into v_variant
      from public.inventory_item_variants
      where id = v_line.variant_id and item_id = v_line.item_id and is_active
      for share;
      if not found then
        raise exception 'An inventory variant in this request is unavailable';
      end if;
    end if;

    insert into public.stock_request_items (request_id, item_id, variant_id, requested_quantity, notes)
    values (v_request_id, v_line.item_id, v_line.variant_id, v_line.quantity, nullif(trim(v_line.notes), ''));
  end loop;

  insert into public.stock_request_events (request_id, actor_id, event_type)
  values (v_request_id, auth.uid(), 'created'), (v_request_id, auth.uid(), 'submitted');

  update public.stock_requests set status = 'pending_approval' where id = v_request_id;
  return v_request_id;
end;
$$;

create or replace function public.decide_inventory_stock_request(
  p_request_id uuid,
  p_decision text,
  p_notes text,
  p_approved_items jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request public.stock_requests%rowtype;
  v_line public.stock_request_items%rowtype;
  v_quantity integer;
  v_any_approved boolean := false;
  v_partial boolean := false;
  v_final_status text;
begin
  if auth.uid() is null or not coalesce(public.has_permission('inventory.approve'), false) then
    raise exception 'You do not have permission to approve stock requests';
  end if;
  if p_decision not in ('approve', 'reject') then
    raise exception 'Decision must be approve or reject';
  end if;
  if p_notes is not null and length(p_notes) > 1000 then
    raise exception 'Decision notes must not exceed 1000 characters';
  end if;

  select * into v_request from public.stock_requests where id = p_request_id for update;
  if not found then raise exception 'Stock request not found'; end if;
  if v_request.status <> 'pending_approval' then raise exception 'Stock request has already been decided'; end if;
  if v_request.requester_id = auth.uid() then raise exception 'You cannot approve your own stock request'; end if;

  if p_decision = 'reject' then
    if length(trim(coalesce(p_notes, ''))) < 2 then
      raise exception 'A rejection reason is required';
    end if;
    update public.stock_request_items set approved_quantity = 0 where request_id = p_request_id;
    v_final_status := 'rejected';
  else
    if jsonb_typeof(p_approved_items) <> 'array' then
      raise exception 'Approved item quantities are required';
    end if;
    for v_line in select * from public.stock_request_items where request_id = p_request_id for update loop
      select x.quantity into v_quantity
      from jsonb_to_recordset(p_approved_items) as x(request_item_id uuid, quantity integer)
      where x.request_item_id = v_line.id;
      v_quantity := coalesce(v_quantity, 0);
      if v_quantity < 0 or v_quantity > v_line.requested_quantity then
        raise exception 'Approved quantity must be between zero and the requested quantity';
      end if;
      if v_quantity > 0 then v_any_approved := true; end if;
      if v_quantity < v_line.requested_quantity then v_partial := true; end if;
      update public.stock_request_items set approved_quantity = v_quantity where id = v_line.id;
    end loop;
    if not v_any_approved then raise exception 'At least one requested unit must be approved'; end if;
    v_final_status := case when v_partial then 'partially_approved' else 'approved' end;
  end if;

  insert into public.stock_request_approvals (request_id, actor_id, decision, notes)
  values (
    p_request_id,
    auth.uid(),
    case when p_decision = 'reject' then 'rejected' else v_final_status end,
    nullif(trim(p_notes), '')
  );
  update public.stock_requests
     set status = v_final_status,
         approved_by = case when p_decision = 'approve' then auth.uid() else null end,
         approved_at = now(),
         decision_notes = nullif(trim(p_notes), '')
   where id = p_request_id;
  insert into public.stock_request_events (request_id, actor_id, event_type, details)
  values (
    p_request_id,
    auth.uid(),
    v_final_status,
    jsonb_build_object('decision', p_decision)
  );
end;
$$;

create or replace function public.prepare_inventory_stock_issue(
  p_request_item_id uuid,
  p_quantity integer
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_line public.stock_request_items%rowtype;
  v_request public.stock_requests%rowtype;
  v_item public.inventory_items%rowtype;
  v_variant public.inventory_item_variants%rowtype;
  v_reserved integer;
  v_available integer;
  v_tx_id uuid;
begin
  if auth.uid() is null or not coalesce(public.has_permission('inventory.transaction'), false) then
    raise exception 'You do not have permission to prepare a stock issue';
  end if;
  if p_quantity is null or p_quantity < 1 then raise exception 'Issue quantity must be positive'; end if;

  select * into v_line from public.stock_request_items where id = p_request_item_id for update;
  if not found then raise exception 'Stock request line not found'; end if;
  select * into v_request from public.stock_requests where id = v_line.request_id for update;
  if v_request.status not in ('approved', 'partially_approved', 'partially_fulfilled') then
    raise exception 'Only an approved request may be issued';
  end if;

  select * into v_item from public.inventory_items where id = v_line.item_id for update;
  if v_line.variant_id is not null then
    select * into v_variant from public.inventory_item_variants where id = v_line.variant_id for update;
    v_available := v_variant.quantity;
  else
    v_available := v_item.quantity;
  end if;

  select coalesce(sum(quantity), 0)::integer into v_reserved
  from public.inventory_transactions
  where stock_request_item_id = v_line.id and status = 'pending';

  if v_line.fulfilled_quantity + v_reserved + p_quantity > v_line.approved_quantity then
    raise exception 'Issue quantity exceeds the unfulfilled approved quantity';
  end if;
  if v_reserved + p_quantity > v_available then
    raise exception 'Insufficient available stock';
  end if;

  insert into public.inventory_transactions (
    item_id, variant_id, stock_request_item_id, type, quantity, status,
    reference, notes, performed_by, approved_by, condition_before
  ) values (
    v_line.item_id, v_line.variant_id, v_line.id, 'issuance', p_quantity, 'pending',
    v_request.reference, 'Prepared for approved stock request ' || v_request.reference,
    auth.uid(), v_request.approved_by, v_item.condition
  ) returning id into v_tx_id;

  insert into public.stock_request_events (request_id, actor_id, event_type, details)
  values (v_request.id, auth.uid(), 'issue_prepared', jsonb_build_object('transaction_id', v_tx_id, 'quantity', p_quantity));
  return v_tx_id;
end;
$$;

create or replace function public.confirm_inventory_stock_receipt(p_transaction_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tx public.inventory_transactions%rowtype;
  v_line public.stock_request_items%rowtype;
  v_request public.stock_requests%rowtype;
  v_remaining integer;
  v_total_approved integer;
  v_total_fulfilled integer;
  v_next_status text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_tx from public.inventory_transactions where id = p_transaction_id for update;
  if not found or v_tx.type <> 'issuance' or v_tx.stock_request_item_id is null then
    raise exception 'This is not a request-linked stock issue';
  end if;
  if v_tx.status <> 'pending' then raise exception 'This issue has already been processed'; end if;
  select * into v_line from public.stock_request_items where id = v_tx.stock_request_item_id for update;
  select * into v_request from public.stock_requests where id = v_line.request_id for update;
  if v_request.recipient_id <> auth.uid() then raise exception 'Only the named recipient can confirm receipt'; end if;
  if v_request.status not in ('approved', 'partially_approved', 'partially_fulfilled') then
    raise exception 'The stock request is not approved';
  end if;
  v_remaining := v_line.approved_quantity - v_line.fulfilled_quantity;
  if v_tx.quantity > v_remaining then raise exception 'Issue exceeds the remaining approved quantity'; end if;

  update public.inventory_transactions
     set status = 'approved', received_by = auth.uid(), received_at = now()
   where id = p_transaction_id and status = 'pending';
  update public.stock_request_items
     set fulfilled_quantity = fulfilled_quantity + v_tx.quantity
   where id = v_line.id;

  select coalesce(sum(approved_quantity), 0), coalesce(sum(fulfilled_quantity), 0)
    into v_total_approved, v_total_fulfilled
  from public.stock_request_items
  where request_id = v_request.id;
  v_next_status := case
    when v_total_fulfilled >= v_total_approved then 'fulfilled'
    when v_total_fulfilled > 0 then 'partially_fulfilled'
    else v_request.status
  end;
  if v_next_status <> v_request.status then
    update public.stock_requests set status = v_next_status where id = v_request.id;
  end if;
  insert into public.stock_request_events (request_id, actor_id, event_type, details)
  values (v_request.id, auth.uid(), 'receipt_confirmed', jsonb_build_object('transaction_id', p_transaction_id, 'quantity', v_tx.quantity));
end;
$$;

create or replace function public.cancel_inventory_prepared_issue(p_transaction_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tx public.inventory_transactions%rowtype;
begin
  if auth.uid() is null or not coalesce(public.has_permission('inventory.transaction'), false) then
    raise exception 'You do not have permission to cancel a prepared issue';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 2 or length(p_reason) > 500 then
    raise exception 'A cancellation reason is required';
  end if;

  select * into v_tx from public.inventory_transactions where id = p_transaction_id for update;
  if not found or v_tx.type <> 'issuance' or v_tx.stock_request_item_id is null then
    raise exception 'This is not a request-linked issue';
  end if;
  if v_tx.status <> 'pending' then raise exception 'Only a pending prepared issue can be cancelled'; end if;
  if v_tx.performed_by <> auth.uid() then raise exception 'Only the stock officer who prepared this issue may cancel it'; end if;

  update public.inventory_transactions
     set status = 'rejected',
         notes = concat_ws(E'\n', nullif(notes, ''), 'Issue cancelled: ' || trim(p_reason))
   where id = p_transaction_id and status = 'pending';

  insert into public.stock_request_events (request_id, actor_id, event_type, details)
  select i.request_id, auth.uid(), 'issue_cancelled',
         jsonb_build_object('transaction_id', p_transaction_id, 'cancelled', true, 'reason', trim(p_reason))
  from public.stock_request_items i
  where i.id = v_tx.stock_request_item_id;
end;
$$;

create or replace function public.cancel_inventory_stock_request(p_request_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request public.stock_requests%rowtype;
begin
  select * into v_request from public.stock_requests where id = p_request_id for update;
  if not found then raise exception 'Stock request not found'; end if;
  if v_request.requester_id <> auth.uid() then raise exception 'Only the requester may cancel this request'; end if;
  if v_request.status not in ('pending_approval', 'approved', 'partially_approved') then
    raise exception 'This request can no longer be cancelled';
  end if;
  if exists (
    select 1
    from public.inventory_transactions t
    join public.stock_request_items i on i.id = t.stock_request_item_id
    where i.request_id = p_request_id and t.status in ('pending', 'approved')
  ) then
    raise exception 'A request with an issue in progress cannot be cancelled; finish or cancel the prepared issue first';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 2 or length(p_reason) > 500 then
    raise exception 'A cancellation reason is required';
  end if;
  update public.stock_requests set status = 'cancelled', decision_notes = trim(p_reason) where id = p_request_id;
  insert into public.stock_request_events (request_id, actor_id, event_type, details)
  values (p_request_id, auth.uid(), 'cancelled', jsonb_build_object('reason', trim(p_reason)));
end;
$$;

revoke all on function public.create_inventory_stock_request(text, date, uuid, jsonb) from public;
revoke all on function public.decide_inventory_stock_request(uuid, text, text, jsonb) from public;
revoke all on function public.prepare_inventory_stock_issue(uuid, integer) from public;
revoke all on function public.confirm_inventory_stock_receipt(uuid) from public;
revoke all on function public.cancel_inventory_prepared_issue(uuid, text) from public;
revoke all on function public.cancel_inventory_stock_request(uuid, text) from public;
grant execute on function public.create_inventory_stock_request(text, date, uuid, jsonb) to authenticated;
grant execute on function public.decide_inventory_stock_request(uuid, text, text, jsonb) to authenticated;
grant execute on function public.prepare_inventory_stock_issue(uuid, integer) to authenticated;
grant execute on function public.confirm_inventory_stock_receipt(uuid) to authenticated;
grant execute on function public.cancel_inventory_prepared_issue(uuid, text) to authenticated;
grant execute on function public.cancel_inventory_stock_request(uuid, text) to authenticated;

create or replace function public.notify_inventory_stock_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    if new.status = 'pending_approval' then
      insert into public.notifications (user_id, type, title, body, link)
      select p.id, 'system', 'Stock request awaiting approval',
             'A stock request is waiting for an authorised decision.',
             '/inventory/requests'
      from public.profiles p
      join public.roles r on r.name = p.role
      join public.role_permissions rp on rp.role_id = r.id
      join public.permissions perm on perm.id = rp.permission_id and perm.code = 'inventory.approve'
      where p.status = 'active'
      on conflict do nothing;
    elsif tg_op = 'UPDATE' then
      insert into public.notifications (user_id, type, title, body, link)
      values (
        new.requester_id,
        'system',
        'Stock request updated',
        'Your stock request ' || new.reference || ' is now ' || replace(new.status, '_', ' ') || '.',
        '/inventory/requests'
      );
    end if;
  end if;
  return new;
end;
$$;

create trigger stock_requests_notify
  after insert or update of status on public.stock_requests
  for each row execute function public.notify_inventory_stock_request();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.inventory_suppliers enable row level security;
alter table public.inventory_item_variants enable row level security;
alter table public.inventory_assets enable row level security;
alter table public.stock_requests enable row level security;
alter table public.stock_request_items enable row level security;
alter table public.stock_request_approvals enable row level security;
alter table public.stock_request_events enable row level security;
alter table public.inventory_equipment_assignments enable row level security;
alter table public.inventory_equipment_events enable row level security;
alter table public.inventory_purchase_requests enable row level security;
alter table public.inventory_stock_audits enable row level security;
alter table public.inventory_stock_audit_items enable row level security;

create policy inventory_suppliers_select on public.inventory_suppliers
  for select to authenticated using (coalesce(public.has_permission('inventory.view'), false));
create policy inventory_suppliers_insert on public.inventory_suppliers
  for insert to authenticated with check (coalesce(public.has_permission('inventory.supplier.manage'), false));
create policy inventory_suppliers_update on public.inventory_suppliers
  for update to authenticated using (coalesce(public.has_permission('inventory.supplier.manage'), false))
  with check (coalesce(public.has_permission('inventory.supplier.manage'), false));

create policy inventory_variants_select on public.inventory_item_variants
  for select to authenticated using (coalesce(public.has_permission('inventory.view'), false));
create policy inventory_variants_insert on public.inventory_item_variants
  for insert to authenticated with check (coalesce(public.has_permission('inventory.manage'), false));
create policy inventory_variants_update on public.inventory_item_variants
  for update to authenticated using (coalesce(public.has_permission('inventory.manage'), false))
  with check (coalesce(public.has_permission('inventory.manage'), false));

create policy inventory_assets_select on public.inventory_assets
  for select to authenticated using (coalesce(public.has_permission('inventory.view'), false));
create policy inventory_assets_insert on public.inventory_assets
  for insert to authenticated with check (coalesce(public.has_permission('inventory.manage'), false));
create policy inventory_assets_update on public.inventory_assets
  for update to authenticated using (coalesce(public.has_permission('inventory.manage'), false))
  with check (coalesce(public.has_permission('inventory.manage'), false));

create policy stock_requests_select on public.stock_requests
  for select to authenticated using (
    coalesce(public.has_permission('inventory.view'), false)
    and (requester_id = auth.uid() or recipient_id = auth.uid() or coalesce(public.has_permission('inventory.approve'), false))
  );
-- Creation, decisions, issue preparation, receipt and cancellation use the
-- validating SECURITY DEFINER functions above; no direct write policies.

create policy stock_request_items_select on public.stock_request_items
  for select to authenticated using (
    exists (select 1 from public.stock_requests r where r.id = request_id
      and (r.requester_id = auth.uid() or r.recipient_id = auth.uid() or coalesce(public.has_permission('inventory.approve'), false)))
  );
create policy stock_request_approvals_select on public.stock_request_approvals
  for select to authenticated using (
    exists (select 1 from public.stock_requests r where r.id = request_id
      and (r.requester_id = auth.uid() or r.recipient_id = auth.uid() or coalesce(public.has_permission('inventory.approve'), false)))
  );
create policy stock_request_events_select on public.stock_request_events
  for select to authenticated using (
    exists (select 1 from public.stock_requests r where r.id = request_id
      and (r.requester_id = auth.uid() or r.recipient_id = auth.uid() or coalesce(public.has_permission('inventory.approve'), false)))
  );

create policy inventory_assignments_select on public.inventory_equipment_assignments
  for select to authenticated using (coalesce(public.has_permission('inventory.view'), false));
create policy inventory_assignments_insert on public.inventory_equipment_assignments
  for insert to authenticated with check (coalesce(public.has_permission('inventory.manage'), false));
create policy inventory_assignments_update on public.inventory_equipment_assignments
  for update to authenticated using (coalesce(public.has_permission('inventory.manage'), false))
  with check (coalesce(public.has_permission('inventory.manage'), false));
create policy inventory_equipment_events_select on public.inventory_equipment_events
  for select to authenticated using (coalesce(public.has_permission('inventory.view'), false));
create policy inventory_equipment_events_insert on public.inventory_equipment_events
  for insert to authenticated with check (
    actor_id = auth.uid() and coalesce(public.has_permission('inventory.manage'), false)
  );

create policy inventory_purchase_requests_select on public.inventory_purchase_requests
  for select to authenticated using (coalesce(public.has_permission('inventory.view'), false));
create policy inventory_purchase_requests_insert on public.inventory_purchase_requests
  for insert to authenticated with check (coalesce(public.has_permission('inventory.purchase.manage'), false));
create policy inventory_purchase_requests_update on public.inventory_purchase_requests
  for update to authenticated using (coalesce(public.has_permission('inventory.purchase.manage'), false))
  with check (coalesce(public.has_permission('inventory.purchase.manage'), false));

create policy inventory_stock_audits_select on public.inventory_stock_audits
  for select to authenticated using (coalesce(public.has_permission('inventory.view'), false));
create policy inventory_stock_audits_insert on public.inventory_stock_audits
  for insert to authenticated with check (coalesce(public.has_permission('inventory.audit.manage'), false));
create policy inventory_stock_audits_update on public.inventory_stock_audits
  for update to authenticated using (coalesce(public.has_permission('inventory.audit.manage'), false))
  with check (coalesce(public.has_permission('inventory.audit.manage'), false));
create policy inventory_stock_audit_items_select on public.inventory_stock_audit_items
  for select to authenticated using (
    exists (select 1 from public.inventory_stock_audits a where a.id = audit_id
      and coalesce(public.has_permission('inventory.view'), false))
  );
create policy inventory_stock_audit_items_insert on public.inventory_stock_audit_items
  for insert to authenticated with check (
    exists (select 1 from public.inventory_stock_audits a where a.id = audit_id
      and coalesce(public.has_permission('inventory.audit.manage'), false))
  );
create policy inventory_stock_audit_items_update on public.inventory_stock_audit_items
  for update to authenticated using (
    exists (select 1 from public.inventory_stock_audits a where a.id = audit_id
      and coalesce(public.has_permission('inventory.audit.manage'), false))
  ) with check (
    exists (select 1 from public.inventory_stock_audits a where a.id = audit_id
      and coalesce(public.has_permission('inventory.audit.manage'), false))
  );

-- Append-only audit records for new inventory entities and request flow.
create trigger audit_inventory_suppliers
  after insert or update or delete on public.inventory_suppliers
  for each row execute function public.audit_row_change();
create trigger audit_inventory_variants
  after insert or update or delete on public.inventory_item_variants
  for each row execute function public.audit_row_change();
create trigger audit_inventory_assets
  after insert or update or delete on public.inventory_assets
  for each row execute function public.audit_row_change();
create trigger audit_stock_requests
  after insert or update or delete on public.stock_requests
  for each row execute function public.audit_row_change();
create trigger audit_stock_request_items
  after insert or update or delete on public.stock_request_items
  for each row execute function public.audit_row_change();
create trigger audit_stock_request_approvals
  after insert on public.stock_request_approvals
  for each row execute function public.audit_row_change();
create trigger audit_stock_request_events
  after insert on public.stock_request_events
  for each row execute function public.audit_row_change();
create trigger audit_inventory_assignments
  after insert or update or delete on public.inventory_equipment_assignments
  for each row execute function public.audit_row_change();
create trigger audit_inventory_equipment_events
  after insert on public.inventory_equipment_events
  for each row execute function public.audit_row_change();
create trigger audit_inventory_purchase_requests
  after insert or update or delete on public.inventory_purchase_requests
  for each row execute function public.audit_row_change();
create trigger audit_inventory_stock_audits
  after insert or update or delete on public.inventory_stock_audits
  for each row execute function public.audit_row_change();
create trigger audit_inventory_stock_audit_items
  after insert or update or delete on public.inventory_stock_audit_items
  for each row execute function public.audit_row_change();
