-- ============================================================================
-- RCA Management System — Communication Phase C1 (in-app engine)
-- Additive only: notification priorities + idempotency, per-user
-- preferences, channel templates (config only — no external senders in
-- C1), and a deliveries ledger fed by an enqueue trigger on
-- public.notifications. No external providers are contacted in this
-- phase; the only live channel is in-app.
--
-- Safety notes:
--  * Existing notifications rows are preserved. The new `priority`
--    column backfills to 'normal' (existing rows keep a sane default),
--    then task_overdue / inventory_low_stock rows are raised to 'high'.
--  * Existing notification rows gain a delivered in-app ledger entry
--    (status='delivered', sent_at=created_at) so the ledger is complete.
--  * The type CHECK is widened (same pattern as 00006): the old
--    constraint is dropped and replaced in this same migration with a
--    superset. No other constraints are touched.
--  * No tables/columns are dropped; no data is deleted.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Notification priorities + idempotency keys
-- ---------------------------------------------------------------------------

alter table public.notifications
  add column if not exists priority text not null default 'normal'
    check (priority in ('low', 'normal', 'high', 'critical')),
  add column if not exists source_event_id text
    check (source_event_id is null or length(source_event_id) between 1 and 200);

update public.notifications
   set priority = 'high'
 where type in ('task_overdue', 'inventory_low_stock')
   and priority = 'normal';

-- Idempotency: at most one inbox row per (user, source event). Producers
-- that cannot supply a stable event id leave it null (legacy behaviour).
create unique index if not exists uq_notifications_source_event
  on public.notifications (user_id, source_event_id)
  where source_event_id is not null;

create index if not exists idx_notifications_priority
  on public.notifications (user_id, priority, created_at desc);

-- Widen the notification-type CHECK with DMS/security types so producers
-- no longer have to collapse everything into 'system'.
alter table public.notifications
  drop constraint if exists notifications_type_check;

alter table public.notifications
  add constraint notifications_type_check
  check (type in (
    'task_assigned', 'task_status_changed', 'task_due_soon',
    'task_overdue', 'task_approved', 'task_rejected',
    'inventory_low_stock', 'inventory_transaction',
    'maintenance_update', 'announcement', 'system',
    'document_review_required', 'document_changes_requested',
    'document_rejected', 'document_signed', 'document_issued',
    'document_revoked', 'security_alert'
  ));

-- ---------------------------------------------------------------------------
-- 2. Per-user notification preferences (event_key = notification type)
-- ---------------------------------------------------------------------------

create table public.notification_preferences (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  event_key   text not null
              check (event_key in (
                'task_assigned', 'task_status_changed', 'task_due_soon',
                'task_overdue', 'task_approved', 'task_rejected',
                'inventory_low_stock', 'inventory_transaction',
                'maintenance_update', 'announcement', 'system',
                'document_review_required', 'document_changes_requested',
                'document_rejected', 'document_signed', 'document_issued',
                'document_revoked', 'security_alert'
              )),
  -- Channels the user accepts for this event. C1 only delivers in_app;
  -- additional channels are recorded ahead of phases C2-C5.
  channels    jsonb not null default '["in_app"]'::jsonb
              check (jsonb_typeof(channels) = 'array'),
  enabled     boolean not null default true,
  -- Quiet-hours window (e.g. {"start":"22:00","end":"06:00"}); stored
  -- now, enforced by the external-channel dispatchers in later phases.
  quiet_hours jsonb
              check (quiet_hours is null or jsonb_typeof(quiet_hours) = 'object'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (user_id, event_key)
);

create trigger notification_preferences_set_updated_at
  before update on public.notification_preferences
  for each row execute function public.set_updated_at();

create trigger audit_notification_preferences
  after insert or update or delete on public.notification_preferences
  for each row execute function public.audit_row_change();

alter table public.notification_preferences enable row level security;

create policy notification_preferences_select on public.notification_preferences
  for select to authenticated
  using (user_id = auth.uid());

create policy notification_preferences_insert on public.notification_preferences
  for insert to authenticated
  with check (user_id = auth.uid());

create policy notification_preferences_update on public.notification_preferences
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy notification_preferences_delete on public.notification_preferences
  for delete to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 3. Channel templates (configuration only in C1 — no senders yet)
-- ---------------------------------------------------------------------------

create table public.notification_templates (
  id              uuid primary key default gen_random_uuid(),
  event_key       text not null
                  check (event_key in (
                    'task_assigned', 'task_status_changed', 'task_due_soon',
                    'task_overdue', 'task_approved', 'task_rejected',
                    'inventory_low_stock', 'inventory_transaction',
                    'maintenance_update', 'announcement', 'system',
                    'document_review_required', 'document_changes_requested',
                    'document_rejected', 'document_signed', 'document_issued',
                    'document_revoked', 'security_alert'
                  )),
  channel         text not null
                  check (channel in ('in_app', 'push', 'email', 'whatsapp', 'sms')),
  subject_template text check (subject_template is null or length(subject_template) <= 300),
  body_template   text check (body_template is null or length(body_template) <= 4000),
  is_active       boolean not null default true,
  updated_by      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (event_key, channel)
);

create trigger notification_templates_set_updated_at
  before update on public.notification_templates
  for each row execute function public.set_updated_at();

create trigger audit_notification_templates
  after insert or update or delete on public.notification_templates
  for each row execute function public.audit_row_change();

alter table public.notification_templates enable row level security;

create policy notification_templates_select on public.notification_templates
  for select to authenticated
  using (coalesce(public.has_permission('notifications.configure'), false)
         or coalesce(public.has_permission('notifications.monitor'), false));

create policy notification_templates_write on public.notification_templates
  for all to authenticated
  using (coalesce(public.has_permission('notifications.configure'), false))
  with check (coalesce(public.has_permission('notifications.configure'), false));

-- Starter in-app templates mirror what producers already render
-- ({title} / {body}); they become editable routing config when the
-- email/push phases (C2/C3) start sending.
insert into public.notification_templates (event_key, channel, subject_template, body_template)
values
  ('task_assigned',             'in_app', '{title}', '{body}'),
  ('task_overdue',              'in_app', '{title}', '{body}'),
  ('document_review_required',  'in_app', '{title}', '{body}'),
  ('document_signed',           'in_app', '{title}', '{body}'),
  ('document_issued',           'in_app', '{title}', '{body}'),
  ('document_revoked',          'in_app', '{title}', '{body}'),
  ('security_alert',            'in_app', '{title}', '{body}')
on conflict (event_key, channel) do nothing;

-- ---------------------------------------------------------------------------
-- 4. Deliveries ledger + enqueue trigger
-- ---------------------------------------------------------------------------

create table public.notification_deliveries (
  id                  uuid primary key default gen_random_uuid(),
  notification_id     uuid not null references public.notifications (id) on delete cascade,
  user_id             uuid not null references public.profiles (id) on delete cascade,
  channel             text not null
                      check (channel in ('in_app', 'push', 'email', 'whatsapp', 'sms')),
  status              text not null
                      check (status in ('queued', 'sent', 'delivered', 'failed', 'skipped')),
  attempts            integer not null default 0 check (attempts >= 0),
  last_error          text check (last_error is null or length(last_error) <= 1000),
  provider_message_id text check (provider_message_id is null or length(provider_message_id) <= 200),
  next_retry_at       timestamptz,
  sent_at             timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (notification_id, channel)
);

create index idx_notification_deliveries_status
  on public.notification_deliveries (status, created_at desc);
create index idx_notification_deliveries_user
  on public.notification_deliveries (user_id, created_at desc);

create trigger notification_deliveries_set_updated_at
  before update on public.notification_deliveries
  for each row execute function public.set_updated_at();

alter table public.notification_deliveries enable row level security;

-- Owners see their own ledger rows; communication admins see all rows
-- for monitoring/retry. Writes happen via the SECURITY DEFINER enqueue
-- trigger, the service role, or the gated admin retry action.
create policy notification_deliveries_select on public.notification_deliveries
  for select to authenticated
  using (user_id = auth.uid()
         or coalesce(public.has_permission('notifications.monitor'), false)
         or coalesce(public.has_permission('notifications.configure'), false));

create policy notification_deliveries_update on public.notification_deliveries
  for update to authenticated
  using (coalesce(public.has_permission('notifications.configure'), false)
         or coalesce(public.has_permission('notifications.monitor'), false))
  with check (coalesce(public.has_permission('notifications.configure'), false)
              or coalesce(public.has_permission('notifications.monitor'), false));

-- Enqueue the in-app delivery the moment a notification lands.
-- Mandatory types (security alerts, overdue escalations) ignore
-- opt-outs; every other type honours the recipient's preference.
create or replace function public.enqueue_notification_delivery()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_enabled   boolean;
  v_mandatory boolean;
begin
  v_mandatory := new.type in ('security_alert', 'task_overdue');

  select enabled into v_enabled
    from public.notification_preferences
   where user_id = new.user_id
     and event_key = new.type;

  insert into public.notification_deliveries
    (notification_id, user_id, channel, status, attempts, last_error, sent_at)
  values (
    new.id,
    new.user_id,
    'in_app',
    case
      when v_mandatory then 'delivered'
      when v_enabled is false then 'skipped'
      else 'delivered'
    end,
    case when v_enabled is false and not v_mandatory then 0 else 1 end,
    case
      when v_enabled is false and not v_mandatory
        then 'Recipient opted out of this notification type.'
      else null
    end,
    case
      when v_enabled is false and not v_mandatory then null
      else now()
    end
  )
  on conflict (notification_id, channel) do nothing;

  return new;
end;
$$;

create trigger trg_notifications_enqueue_delivery
  after insert on public.notifications
  for each row execute function public.enqueue_notification_delivery();

-- Backfill the ledger for notifications that already exist.
insert into public.notification_deliveries
  (notification_id, user_id, channel, status, attempts, sent_at, created_at)
select n.id, n.user_id, 'in_app', 'delivered', 1, n.created_at, n.created_at
  from public.notifications n
on conflict (notification_id, channel) do nothing;

-- ---------------------------------------------------------------------------
-- 5. Permission codes + role grants
-- ---------------------------------------------------------------------------

insert into public.permissions (code, module, description) values
  ('notifications.configure', 'notifications', 'Configure notification preferences routing, templates and retries'),
  ('notifications.monitor',   'notifications', 'Monitor the communication delivery ledger')
on conflict (code) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
  from public.roles r
  cross join public.permissions p
 where r.name = 'super_admin'
   and p.code in ('notifications.configure', 'notifications.monitor')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
  from public.roles r
  join public.permissions p on p.code = 'notifications.monitor'
 where r.name = 'association_management'
on conflict do nothing;
