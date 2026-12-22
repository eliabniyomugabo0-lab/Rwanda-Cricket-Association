-- ============================================================================
-- RCA Management System — notification center type and preference extensions
-- Migration: 00011_notification_center_extensions.sql
-- Depends on C1 migration 00008, which creates notification_preferences,
-- notification_templates, notification_deliveries and their initial policies.
-- Additive only; do not apply to production before owner review/approval.
-- ============================================================================

-- Extend the C1 event catalogue for staff, inventory requests, scheduling,
-- and RCA Connect. Existing type values remain allowed.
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
    'document_revoked', 'security_alert',
    'staff_profile_created', 'staff_profile_updated',
    'inventory_request_submitted', 'inventory_request_approved',
    'inventory_request_rejected',
    'event_created', 'event_updated', 'connect_message'
  ));

alter table public.notification_preferences
  drop constraint if exists notification_preferences_event_key_check;

alter table public.notification_preferences
  add constraint notification_preferences_event_key_check
  check (event_key in (
    'task_assigned', 'task_status_changed', 'task_due_soon',
    'task_overdue', 'task_approved', 'task_rejected',
    'inventory_low_stock', 'inventory_transaction',
    'maintenance_update', 'announcement', 'system',
    'document_review_required', 'document_changes_requested',
    'document_rejected', 'document_signed', 'document_issued',
    'document_revoked', 'security_alert',
    'staff_profile_created', 'staff_profile_updated',
    'inventory_request_submitted', 'inventory_request_approved',
    'inventory_request_rejected',
    'event_created', 'event_updated', 'connect_message'
  ));

alter table public.notification_templates
  drop constraint if exists notification_templates_event_key_check;

alter table public.notification_templates
  add constraint notification_templates_event_key_check
  check (event_key in (
    'task_assigned', 'task_status_changed', 'task_due_soon',
    'task_overdue', 'task_approved', 'task_rejected',
    'inventory_low_stock', 'inventory_transaction',
    'maintenance_update', 'announcement', 'system',
    'document_review_required', 'document_changes_requested',
    'document_rejected', 'document_signed', 'document_issued',
    'document_revoked', 'security_alert',
    'staff_profile_created', 'staff_profile_updated',
    'inventory_request_submitted', 'inventory_request_approved',
    'inventory_request_rejected',
    'event_created', 'event_updated', 'connect_message'
  ));

-- Default priorities are server-assigned. A producer may explicitly set a
-- non-normal value when RCA policy requires it.
create or replace function public.set_notification_priority_default()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.priority is null or new.priority = 'normal' then
    new.priority := case
      when new.type = 'security_alert' then 'critical'
      when new.type in ('task_overdue', 'inventory_low_stock', 'document_review_required', 'document_revoked', 'inventory_request_submitted') then 'high'
      when new.type in ('announcement', 'staff_profile_created', 'staff_profile_updated', 'event_created', 'event_updated') then 'low'
      else 'normal'
    end;
  end if;
  return new;
end;
$$;

create trigger notifications_set_priority_default
  before insert on public.notifications
  for each row execute function public.set_notification_priority_default();

-- The C1 enqueue trigger now honors the in-app channel selection as well as
-- enabled=false. Mandatory security, overdue, and document revocation events
-- remain delivered regardless of preference.
create or replace function public.enqueue_notification_delivery()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_enabled boolean;
  v_channels jsonb;
  v_mandatory boolean;
  v_deliver_in_app boolean;
begin
  v_mandatory := new.type in ('security_alert', 'task_overdue', 'document_revoked');

  select enabled, channels into v_enabled, v_channels
    from public.notification_preferences
   where user_id = new.user_id
     and event_key = new.type;

  v_deliver_in_app := v_mandatory
    or (coalesce(v_enabled, true) and coalesce(v_channels, '["in_app"]'::jsonb) ? 'in_app');

  insert into public.notification_deliveries
    (notification_id, user_id, channel, status, attempts, last_error, sent_at)
  values (
    new.id,
    new.user_id,
    'in_app',
    case when v_deliver_in_app then 'delivered' else 'skipped' end,
    case when v_deliver_in_app then 1 else 0 end,
    case when v_deliver_in_app then null else 'Recipient disabled in-app delivery for this notification type.' end,
    case when v_deliver_in_app then now() else null end
  )
  on conflict (notification_id, channel) do nothing;

  return new;
end;
$$;

-- RLS hides opted-out in-app rows from that user's inbox without deleting
-- history. Re-enabling the preference makes retained rows visible again.
drop policy if exists notifications_select on public.notifications;

create policy notifications_select on public.notifications
  for select to authenticated
  using (
    user_id = auth.uid()
    and (
      type in ('security_alert', 'task_overdue', 'document_revoked')
      or not exists (
        select 1
          from public.notification_preferences pref
         where pref.user_id = auth.uid()
           and pref.event_key = notifications.type
           and (
             pref.enabled = false
             or not (coalesce(pref.channels, '["in_app"]'::jsonb) ? 'in_app')
           )
      )
    )
  );
