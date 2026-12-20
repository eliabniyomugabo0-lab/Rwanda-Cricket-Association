-- ============================================================================
-- RCA Management System — fix employment-history close-out date
-- Migration: 00005_fix_history_end_date.sql
--
-- 00004's record_employment_history() closed the previous row with
-- `end_date = current_date - 1`. For a profile hired (row inserted) and
-- updated on the same day — exactly what createStaffAction does — that
-- makes end_date < effective_date and violates
-- staff_employment_history_check, aborting the profile update.
-- Fix: never close a row before its own effective_date.
-- ============================================================================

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
       set end_date = greatest(effective_date, current_date - 1)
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
