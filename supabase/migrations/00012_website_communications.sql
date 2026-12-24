-- ============================================================================
-- RCA Management System — first-party website communications
-- Migration: 00012_website_communications.sql
--
-- Website messages are separate from system notifications and RCA Connect.
-- External delivery channels are deliberately not activated here.
-- ============================================================================

create table public.communication_messages (
  id              uuid primary key default gen_random_uuid(),
  sender_id       uuid not null references public.profiles (id) on delete restrict,
  idempotency_key uuid not null unique,
  subject         text not null check (length(trim(subject)) between 1 and 200),
  body            text not null check (length(trim(body)) between 1 and 5000),
  priority        text not null default 'normal'
                  check (priority in ('low', 'normal', 'high', 'critical')),
  sent_at         timestamptz not null default now(),
  created_at      timestamptz not null default now()
);

create index idx_communication_messages_sender on public.communication_messages (sender_id, sent_at desc);

create table public.communication_recipients (
  message_id uuid not null references public.communication_messages (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete restrict,
  read_at    timestamptz,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create index idx_communication_recipients_inbox on public.communication_recipients (user_id, created_at desc);
create index idx_communication_recipients_unread on public.communication_recipients (user_id, message_id)
  where read_at is null;

insert into public.permissions (code, module, description) values
  ('communication.view', 'communication', 'View website messages addressed to or sent by the user'),
  ('communication.create', 'communication', 'Compose a website message'),
  ('communication.send', 'communication', 'Send a website message to one active staff member'),
  ('communication.send_bulk', 'communication', 'Send website messages to multiple active staff members')
on conflict (code) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
  from public.roles r
  join public.permissions p on p.code in ('communication.view', 'communication.create', 'communication.send')
 where r.name in ('super_admin', 'association_management', 'operations_manager', 'department_head', 'staff')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
  from public.roles r
  join public.permissions p on p.code = 'communication.send_bulk'
 where r.name in ('super_admin', 'association_management', 'operations_manager')
on conflict do nothing;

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
    'event_created', 'event_updated', 'connect_message',
    'communication_message'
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
    'event_created', 'event_updated', 'connect_message',
    'communication_message'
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
    'event_created', 'event_updated', 'connect_message',
    'communication_message'
  ));

create or replace function public.can_access_communication_message(p_message_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.communication_messages m
     where m.id = p_message_id
       and (
         m.sender_id = auth.uid()
         or exists (
           select 1
             from public.communication_recipients r
            where r.message_id = m.id
              and r.user_id = auth.uid()
         )
       )
  );
$$;

revoke all on function public.can_access_communication_message(uuid) from public;
grant execute on function public.can_access_communication_message(uuid) to authenticated;

alter table public.communication_messages enable row level security;
alter table public.communication_recipients enable row level security;

create policy communication_messages_select on public.communication_messages
  for select to authenticated
  using (
    coalesce(public.has_permission('communication.view'), false)
    and public.can_access_communication_message(id)
  );

create policy communication_recipients_select on public.communication_recipients
  for select to authenticated
  using (
    coalesce(public.has_permission('communication.view'), false)
    and public.can_access_communication_message(message_id)
  );

create or replace function public.audit_communication_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_data jsonb;
  v_new_data jsonb;
  v_record_id uuid;
begin
  if tg_table_name = 'communication_messages' then
    if tg_op <> 'INSERT' then
      v_old_data := jsonb_build_object(
        'id', old.id, 'sender_id', old.sender_id,
        'priority', old.priority, 'sent_at', old.sent_at
      );
    end if;
    if tg_op <> 'DELETE' then
      v_new_data := jsonb_build_object(
        'id', new.id, 'sender_id', new.sender_id,
        'priority', new.priority, 'sent_at', new.sent_at
      );
      v_record_id := new.id;
    else
      v_record_id := old.id;
    end if;
  else
    if tg_op <> 'INSERT' then
      v_old_data := jsonb_build_object(
        'message_id', old.message_id, 'user_id', old.user_id,
        'read_at', old.read_at
      );
    end if;
    if tg_op <> 'DELETE' then
      v_new_data := jsonb_build_object(
        'message_id', new.message_id, 'user_id', new.user_id,
        'read_at', new.read_at
      );
      v_record_id := new.message_id;
    else
      v_record_id := old.message_id;
    end if;
  end if;

  if tg_op = 'DELETE' then
    insert into public.audit_logs (user_id, action, table_name, record_id, old_data)
    values (auth.uid(), 'delete', tg_table_name, v_record_id, v_old_data);
    return old;
  elsif tg_op = 'UPDATE' then
    if v_new_data is distinct from v_old_data then
      insert into public.audit_logs (user_id, action, table_name, record_id, old_data, new_data)
      values (auth.uid(), 'update', tg_table_name, v_record_id, v_old_data, v_new_data);
    end if;
    return new;
  else
    insert into public.audit_logs (user_id, action, table_name, record_id, new_data)
    values (auth.uid(), 'create', tg_table_name, v_record_id, v_new_data);
    return new;
  end if;
end;
$$;

create trigger audit_communication_messages
  after insert or update or delete on public.communication_messages
  for each row execute function public.audit_communication_change();

create trigger audit_communication_recipients
  after insert or update or delete on public.communication_recipients
  for each row execute function public.audit_communication_change();

create or replace function public.send_website_message(
  p_subject text,
  p_body text,
  p_recipient_ids uuid[],
  p_priority text,
  p_idempotency_key uuid
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sender_id uuid := auth.uid();
  v_message_id uuid;
  v_requested_count integer;
  v_active_count integer;
begin
  if v_sender_id is null
     or not coalesce(public.has_permission('communication.create'), false)
     or not coalesce(public.has_permission('communication.send'), false) then
    raise exception 'You are not authorised to send website messages';
  end if;

  if p_subject is null or length(trim(p_subject)) not between 1 and 200
     or p_body is null or length(trim(p_body)) not between 1 and 5000
     or p_priority is null
     or p_priority not in ('low', 'normal', 'high', 'critical')
     or p_idempotency_key is null then
    raise exception 'The message content or delivery options are invalid';
  end if;

  if p_recipient_ids is null or cardinality(p_recipient_ids) = 0 then
    raise exception 'Choose at least one recipient';
  end if;

  select count(distinct recipient_id)
    into v_requested_count
    from unnest(p_recipient_ids) as recipients(recipient_id)
   where recipient_id is not null;

  if v_requested_count = 0 or v_requested_count > 100 then
    raise exception 'Choose between 1 and 100 recipients';
  end if;

  if v_requested_count > 1
     and not coalesce(public.has_permission('communication.send_bulk'), false) then
    raise exception 'You are not authorised to send to multiple recipients';
  end if;

  select count(*)
    into v_active_count
    from public.profiles p
   where p.id = any(p_recipient_ids)
     and p.id <> v_sender_id
     and p.status = 'active'
     and p.role <> 'external_user';

  if v_active_count <> v_requested_count then
    raise exception 'One or more recipients are unavailable';
  end if;

  insert into public.communication_messages
    (sender_id, idempotency_key, subject, body, priority)
  values
    (v_sender_id, p_idempotency_key, trim(p_subject), trim(p_body), p_priority)
  on conflict (idempotency_key) do nothing
  returning id into v_message_id;

  if v_message_id is null then
    select m.id
      into v_message_id
      from public.communication_messages m
     where m.idempotency_key = p_idempotency_key
       and m.sender_id = v_sender_id;
    if v_message_id is null then
      raise exception 'The idempotency key is already in use';
    end if;
    return v_message_id;
  end if;

  insert into public.communication_recipients (message_id, user_id)
  select v_message_id, recipient_id
    from (select distinct unnest(p_recipient_ids) as recipient_id) selected;

  insert into public.notifications
    (user_id, type, title, body, link, priority, source_event_id)
  select recipient_id,
         'communication_message',
         'New website message',
         'You received a new message. Sign in to read it.',
         '/communications/' || v_message_id::text,
         p_priority,
         'website-message:' || v_message_id::text
    from (select distinct unnest(p_recipient_ids) as recipient_id) selected;

  return v_message_id;
end;
$$;

revoke all on function public.send_website_message(text, text, uuid[], text, uuid) from public;
grant execute on function public.send_website_message(text, text, uuid[], text, uuid) to authenticated;

create or replace function public.mark_website_message_read(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null
     or not coalesce(public.has_permission('communication.view'), false) then
    raise exception 'You are not authorised to view website messages';
  end if;

  update public.communication_recipients
     set read_at = coalesce(read_at, now())
   where message_id = p_message_id
     and user_id = auth.uid();

  if not found then
    raise exception 'This message is not addressed to you';
  end if;

  update public.notifications
     set read_at = coalesce(read_at, now())
   where user_id = auth.uid()
     and type = 'communication_message'
     and link = '/communications/' || p_message_id::text
     and read_at is null;
end;
$$;

revoke all on function public.mark_website_message_read(uuid) from public;
grant execute on function public.mark_website_message_read(uuid) to authenticated;
