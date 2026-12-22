-- ============================================================================
-- RCA Management System — role permission grant audit
-- Migration: 00009_role_permission_audit.sql
-- Incremental only; no existing migration or table is modified.
-- ============================================================================

create or replace function public.audit_role_permission_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role_id uuid;
  v_permission_id uuid;
begin
  if tg_op = 'DELETE' then
    v_role_id := old.role_id;
    v_permission_id := old.permission_id;
    insert into public.audit_logs (
      user_id, action, table_name, record_id, old_data, new_data
    ) values (
      auth.uid(), 'delete', tg_table_name, v_role_id,
      jsonb_build_object('role_id', v_role_id, 'permission_id', v_permission_id), null
    );
    return old;
  end if;

  v_role_id := new.role_id;
  v_permission_id := new.permission_id;
  insert into public.audit_logs (
    user_id, action, table_name, record_id, old_data, new_data
  ) values (
    auth.uid(), 'create', tg_table_name, v_role_id,
    null,
    jsonb_build_object('role_id', v_role_id, 'permission_id', v_permission_id)
  );
  return new;
end;
$$;

create trigger audit_role_permissions
  after insert or delete on public.role_permissions
  for each row execute function public.audit_role_permission_change();
