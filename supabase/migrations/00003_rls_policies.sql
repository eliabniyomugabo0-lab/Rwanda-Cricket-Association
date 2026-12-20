-- ============================================================================
-- RCA Management System — Row Level Security policies
-- Migration: 00003_rls_policies.sql
--
-- Rules of this file:
--  * RLS is the AUTHORISATION boundary. UI permission checks are cosmetic.
--  * Default deny: every table gets `enable row level security`, and a table
--    with no policy for an operation denies it for everyone.
--  * Helper functions are SECURITY DEFINER so a policy can evaluate
--    relationships without re-entering RLS (and deadlocking on it).
--  * The `postgres` and `service_role` roles hold BYPASSRLS, so migrations,
--    seeds and Edge Functions are unaffected.
--
-- Visibility model for tasks (documented assumption — confirm with RCA):
--  * staff            → tasks they created or are assigned to
--  * department_head  → additionally, tasks of departments they head
--  * ops / management → all tasks (task.update_any)
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Helper functions used by policies
-- ---------------------------------------------------------------------------

create or replace function public.is_department_head()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.departments d where d.head_id = auth.uid()
  );
$$;

create or replace function public.is_task_assignee(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.task_assignments a
    where a.task_id = p_task_id and a.profile_id = auth.uid()
  );
$$;

create or replace function public.can_view_task(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.tasks t
    where t.id = p_task_id
      and coalesce(public.has_permission('task.view'), false)
      and (
           t.created_by = auth.uid()
        or public.is_task_assignee(t.id)
        or coalesce(public.has_permission('task.update_any'), false)
        or t.department_id in (select d.id from public.departments d where d.head_id = auth.uid())
      )
  );
$$;

create or replace function public.can_edit_task(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.tasks t
    where t.id = p_task_id
      and (
           t.created_by = auth.uid()
        or public.is_task_assignee(t.id)
        or coalesce(public.has_permission('task.update_any'), false)
        or t.department_id in (select d.id from public.departments d where d.head_id = auth.uid())
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- Enable RLS on every application table
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  for t in
    select schemaname || '.' || tablename
    from pg_tables
    where schemaname = 'public'
      and tablename in (
        'roles', 'permissions', 'role_permissions',
        'profiles', 'departments', 'department_members',
        'tasks', 'task_assignments', 'task_comments', 'task_attachments', 'task_submissions',
        'inventory_categories', 'inventory_items', 'inventory_transactions',
        'facilities', 'maintenance_requests', 'events',
        'notifications', 'announcements', 'audit_logs'
      )
  loop
    execute format('alter table %s enable row level security', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- roles / permissions / role_permissions (reference data)
-- Readable by any signed-in user (needed to render role pickers); writable
-- only by administrators. `permissions` has no write policy at all — it is
-- catalogue data owned by migrations.
-- ---------------------------------------------------------------------------

create policy roles_select on public.roles
  for select to authenticated using (true);

create policy roles_manage on public.roles
  for all to authenticated
  using (coalesce(public.has_permission('user.roles.manage'), false))
  with check (coalesce(public.has_permission('user.roles.manage'), false));

create policy permissions_select on public.permissions
  for select to authenticated using (true);

create policy role_permissions_select on public.role_permissions
  for select to authenticated using (true);

create policy role_permissions_manage on public.role_permissions
  for all to authenticated
  using (coalesce(public.has_permission('user.roles.manage'), false))
  with check (coalesce(public.has_permission('user.roles.manage'), false));

-- ---------------------------------------------------------------------------
-- profiles (FR-02)
-- ---------------------------------------------------------------------------

create policy profiles_select on public.profiles
  for select to authenticated
  using (
    id = auth.uid()
    or coalesce(public.has_permission('staff.view'), false)
  );

-- No INSERT policy: profiles are created by the on_auth_user_created trigger
-- (SECURITY DEFINER) when an admin invites a user through Supabase Auth.

create policy profiles_update on public.profiles
  for update to authenticated
  using (
    id = auth.uid()
    or coalesce(public.has_permission('staff.update'), false)
  )
  with check (
    id = auth.uid()
    or coalesce(public.has_permission('staff.update'), false)
  );

-- No DELETE policy: account removal is expressed as status = 'inactive' so
-- history (tasks, transactions, audit rows) stays intact.

-- ---------------------------------------------------------------------------
-- departments (FR-03)
-- ---------------------------------------------------------------------------

create policy departments_select on public.departments
  for select to authenticated
  using (coalesce(public.has_permission('department.view'), false));

create policy departments_insert on public.departments
  for insert to authenticated
  with check (coalesce(public.has_permission('department.manage'), false));

create policy departments_update on public.departments
  for update to authenticated
  using (coalesce(public.has_permission('department.manage'), false))
  with check (coalesce(public.has_permission('department.manage'), false));

create policy departments_delete on public.departments
  for delete to authenticated
  using (coalesce(public.has_permission('department.manage'), false));

create policy department_members_select on public.department_members
  for select to authenticated
  using (coalesce(public.has_permission('department.view'), false));

create policy department_members_insert on public.department_members
  for insert to authenticated
  with check (coalesce(public.has_permission('department.manage'), false));

create policy department_members_update on public.department_members
  for update to authenticated
  using (coalesce(public.has_permission('department.manage'), false))
  with check (coalesce(public.has_permission('department.manage'), false));

create policy department_members_delete on public.department_members
  for delete to authenticated
  using (coalesce(public.has_permission('department.manage'), false));

-- ---------------------------------------------------------------------------
-- tasks (FR-04)
-- ---------------------------------------------------------------------------

create policy tasks_select on public.tasks
  for select to authenticated
  using (
    coalesce(public.has_permission('task.view'), false)
    and (
         created_by = auth.uid()
      or public.is_task_assignee(id)
      or coalesce(public.has_permission('task.update_any'), false)
      or department_id in (select d.id from public.departments d where d.head_id = auth.uid())
    )
  );

create policy tasks_insert on public.tasks
  for insert to authenticated
  with check (
    coalesce(public.has_permission('task.create'), false)
    and created_by = auth.uid()
  );

create policy tasks_update on public.tasks
  for update to authenticated
  using (public.can_edit_task(id))
  with check (public.can_edit_task(id));

create policy tasks_delete on public.tasks
  for delete to authenticated
  using (coalesce(public.has_permission('task.delete'), false));

-- task_assignments ---------------------------------------------------------

create policy task_assignments_select on public.task_assignments
  for select to authenticated
  using (public.can_view_task(task_id));

create policy task_assignments_insert on public.task_assignments
  for insert to authenticated
  with check (
    public.can_view_task(task_id)
    and (
      coalesce(public.has_permission('task.assign'), false)
      or exists (select 1 from public.tasks t where t.id = task_id and t.created_by = auth.uid())
    )
    and assigned_by = auth.uid()
  );

create policy task_assignments_delete on public.task_assignments
  for delete to authenticated
  using (
    coalesce(public.has_permission('task.assign'), false)
    or exists (select 1 from public.tasks t where t.id = task_id and t.created_by = auth.uid())
  );

-- task_comments ------------------------------------------------------------

create policy task_comments_select on public.task_comments
  for select to authenticated
  using (public.can_view_task(task_id));

create policy task_comments_insert on public.task_comments
  for insert to authenticated
  with check (public.can_view_task(task_id) and author_id = auth.uid());

create policy task_comments_update on public.task_comments
  for update to authenticated
  using (author_id = auth.uid())
  with check (author_id = auth.uid());

create policy task_comments_delete on public.task_comments
  for delete to authenticated
  using (
    author_id = auth.uid()
    or coalesce(public.has_permission('task.update_any'), false)
  );

-- task_attachments ---------------------------------------------------------

create policy task_attachments_select on public.task_attachments
  for select to authenticated
  using (public.can_view_task(task_id));

create policy task_attachments_insert on public.task_attachments
  for insert to authenticated
  with check (
    public.can_edit_task(task_id)
    and uploaded_by = auth.uid()
    and file_size <= 10485760
  );

create policy task_attachments_delete on public.task_attachments
  for delete to authenticated
  using (
    uploaded_by = auth.uid()
    or coalesce(public.has_permission('task.update_any'), false)
  );

-- task_submissions ---------------------------------------------------------

create policy task_submissions_select on public.task_submissions
  for select to authenticated
  using (public.can_view_task(task_id));

create policy task_submissions_insert on public.task_submissions
  for insert to authenticated
  with check (
    public.is_task_assignee(task_id)
    and submitted_by = auth.uid()
  );

create policy task_submissions_update on public.task_submissions
  for update to authenticated
  using (coalesce(public.has_permission('task.review'), false))
  with check (coalesce(public.has_permission('task.review'), false));

-- ---------------------------------------------------------------------------
-- inventory (FR-05)
-- ---------------------------------------------------------------------------

create policy inventory_categories_select on public.inventory_categories
  for select to authenticated
  using (coalesce(public.has_permission('inventory.view'), false));

create policy inventory_categories_manage on public.inventory_categories
  for all to authenticated
  using (coalesce(public.has_permission('inventory.manage'), false))
  with check (coalesce(public.has_permission('inventory.manage'), false));

create policy inventory_items_select on public.inventory_items
  for select to authenticated
  using (coalesce(public.has_permission('inventory.view'), false));

create policy inventory_items_insert on public.inventory_items
  for insert to authenticated
  with check (coalesce(public.has_permission('inventory.manage'), false));

create policy inventory_items_update on public.inventory_items
  for update to authenticated
  using (coalesce(public.has_permission('inventory.manage'), false))
  with check (coalesce(public.has_permission('inventory.manage'), false));

create policy inventory_items_delete on public.inventory_items
  for delete to authenticated
  using (coalesce(public.has_permission('inventory.manage'), false));

create policy inventory_transactions_select on public.inventory_transactions
  for select to authenticated
  using (coalesce(public.has_permission('inventory.view'), false));

create policy inventory_transactions_insert on public.inventory_transactions
  for insert to authenticated
  with check (
    coalesce(public.has_permission('inventory.transaction'), false)
    and performed_by = auth.uid()
    and status in ('pending', 'approved')
  );

-- Approval is the only permitted change; the immutability trigger protects
-- the rest of the row.
create policy inventory_transactions_update on public.inventory_transactions
  for update to authenticated
  using (coalesce(public.has_permission('inventory.approve'), false))
  with check (coalesce(public.has_permission('inventory.approve'), false));

-- No DELETE policy: transaction history is permanent.

-- ---------------------------------------------------------------------------
-- facilities & maintenance (FR-06)
-- ---------------------------------------------------------------------------

create policy facilities_select on public.facilities
  for select to authenticated
  using (coalesce(public.has_permission('facility.view'), false));

create policy facilities_insert on public.facilities
  for insert to authenticated
  with check (coalesce(public.has_permission('facility.manage'), false));

create policy facilities_update on public.facilities
  for update to authenticated
  using (coalesce(public.has_permission('facility.manage'), false))
  with check (coalesce(public.has_permission('facility.manage'), false));

create policy facilities_delete on public.facilities
  for delete to authenticated
  using (coalesce(public.has_permission('facility.manage'), false));

create policy maintenance_select on public.maintenance_requests
  for select to authenticated
  using (coalesce(public.has_permission('facility.view'), false));

create policy maintenance_insert on public.maintenance_requests
  for insert to authenticated
  with check (
    coalesce(public.has_permission('maintenance.report'), false)
    and reported_by = auth.uid()
  );

create policy maintenance_update on public.maintenance_requests
  for update to authenticated
  using (
    coalesce(public.has_permission('maintenance.manage'), false)
    or reported_by = auth.uid()
    or assigned_to = auth.uid()
  )
  with check (
    coalesce(public.has_permission('maintenance.manage'), false)
    or reported_by = auth.uid()
    or assigned_to = auth.uid()
  );

create policy maintenance_delete on public.maintenance_requests
  for delete to authenticated
  using (coalesce(public.has_permission('maintenance.manage'), false));

-- ---------------------------------------------------------------------------
-- events
-- ---------------------------------------------------------------------------

create policy events_select on public.events
  for select to authenticated
  using (coalesce(public.has_permission('event.view'), false));

create policy events_insert on public.events
  for insert to authenticated
  with check (
    coalesce(public.has_permission('event.manage'), false)
    and created_by = auth.uid()
  );

create policy events_update on public.events
  for update to authenticated
  using (coalesce(public.has_permission('event.manage'), false))
  with check (coalesce(public.has_permission('event.manage'), false));

create policy events_delete on public.events
  for delete to authenticated
  using (coalesce(public.has_permission('event.manage'), false));

-- ---------------------------------------------------------------------------
-- notifications (FR-07) — strictly private to their owner
-- ---------------------------------------------------------------------------

create policy notifications_select on public.notifications
  for select to authenticated
  using (user_id = auth.uid());

create policy notifications_update on public.notifications
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy notifications_delete on public.notifications
  for delete to authenticated
  using (user_id = auth.uid());

-- No INSERT policy: rows are created by SECURITY DEFINER triggers
-- (assignment, status change, announcements, low stock) or the service role.

-- ---------------------------------------------------------------------------
-- announcements (FR-07)
-- ---------------------------------------------------------------------------

create policy announcements_select on public.announcements
  for select to authenticated
  using (
    audience = 'all'
    or department_id in (
      select dm.department_id from public.department_members dm
      where dm.profile_id = auth.uid() and dm.left_at is null
    )
    or coalesce(public.has_permission('announcement.create'), false)
  );

create policy announcements_insert on public.announcements
  for insert to authenticated
  with check (
    coalesce(public.has_permission('announcement.create'), false)
    and published_by = auth.uid()
  );

create policy announcements_update on public.announcements
  for update to authenticated
  using (
    published_by = auth.uid()
    or coalesce(public.has_permission('event.manage'), false)
  )
  with check (
    published_by = auth.uid()
    or coalesce(public.has_permission('event.manage'), false)
  );

create policy announcements_delete on public.announcements
  for delete to authenticated
  using (published_by = auth.uid());

-- ---------------------------------------------------------------------------
-- audit_logs — read-only, append-only (spec §22)
-- ---------------------------------------------------------------------------

create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (coalesce(public.has_permission('audit.view'), false));

-- No INSERT / UPDATE / DELETE policies: rows are written by SECURITY DEFINER
-- triggers and record_auth_event() only. The trail cannot be edited by
-- application users.

-- ===========================================================================
-- Storage policies (Supabase Storage / storage.objects)
-- ===========================================================================

-- Avatars: publicly readable, each user writes only inside their own folder
-- (`<uid>/<filename>`).
create policy avatars_public_read on storage.objects
  for select to public
  using (bucket_id = 'avatars');

create policy avatars_owner_write on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy avatars_owner_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy avatars_owner_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Task attachments: object path is `<task_id>/<file>`. Read requires task
-- visibility; write requires task edit rights.
create policy task_attachments_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'task-attachments'
    and public.can_view_task(((storage.foldername(name))[1])::uuid)
  );

create policy task_attachments_write on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'task-attachments'
    and public.can_edit_task(((storage.foldername(name))[1])::uuid)
    and owner_id::text = (storage.foldername(name))[1]
  );

create policy task_attachments_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'task-attachments'
    and (
      owner_id::text = auth.uid()::text
      or coalesce(public.has_permission('task.update_any'), false)
    )
  );
