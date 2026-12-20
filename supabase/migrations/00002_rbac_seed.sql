-- ============================================================================
-- RCA Management System — RBAC seed
-- Migration: 00002_rbac_seed.sql
--
-- Roles, permissions and role→permission mappings. These MUST stay in sync
-- with ROLE_PERMISSIONS in packages/shared/src/permissions.ts — that file is
-- what the UI reads to hide unreachable actions; this table is what Row
-- Level Security reads to deny them.
--
-- Storage buckets are also created here so a fresh environment is usable
-- after migrations alone.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------------

insert into public.roles (name, display_name, description, is_system)
values
  ('super_admin',           'Super Administrator',
   'Full system configuration, user and role management, audit access.', true),
  ('association_management','Association Management',
   'Organisation-wide oversight, approved reports and operational monitoring.', true),
  ('operations_manager',    'Operations Manager',
   'Task creation and assignment, inventory workflows, operational reports.', true),
  ('department_head',       'Department Head',
   'Department supervision, task assignment within department scope.', true),
  ('staff',                 'Staff Member',
   'Assigned tasks, authorised inventory view, announcements.', true),
  ('external_user',         'External User',
   'Access limited to explicitly approved external services.', true)
on conflict (name) do nothing;

-- ---------------------------------------------------------------------------
-- Correct the permission-code format check from 00001 (it allowed only a
-- single dot; codes such as user.roles.manage have two). Idempotent: the
-- DROP/ADD pair is a no-op in effect on databases created from the fixed
-- 00001. This statement must precede the Permissions insert below.
-- ---------------------------------------------------------------------------
alter table public.permissions
  drop constraint permissions_code_check,
  add constraint permissions_code_check
  check (code ~ '^[a-z_]+(\.[a-z_]+)+$');

-- ---------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------

insert into public.permissions (code, module, description) values
  ('staff.view',           'staff',       'View the staff directory'),
  ('staff.create',         'staff',       'Create staff records'),
  ('staff.update',         'staff',       'Edit staff records'),
  ('staff.deactivate',     'staff',       'Activate, deactivate or suspend accounts'),
  ('department.view',      'department',  'View departments and membership'),
  ('department.manage',    'department',  'Create and edit departments'),
  ('task.view',            'task',        'View tasks'),
  ('task.create',          'task',        'Create tasks'),
  ('task.assign',          'task',        'Assign tasks to users'),
  ('task.update_any',      'task',        'Edit any task'),
  ('task.review',          'task',        'Review, approve or reject submissions'),
  ('task.delete',          'task',        'Delete tasks'),
  ('inventory.view',       'inventory',   'View inventory and stock levels'),
  ('inventory.manage',     'inventory',   'Create and edit inventory items'),
  ('inventory.transaction','inventory',   'Record stock movements'),
  ('inventory.approve',    'inventory',   'Approve or reject stock adjustments'),
  ('facility.view',        'facility',    'View facilities and maintenance records'),
  ('facility.manage',      'facility',    'Create and edit facilities'),
  ('maintenance.report',   'maintenance', 'Report maintenance issues'),
  ('maintenance.manage',   'maintenance', 'Assign and resolve maintenance issues'),
  ('event.view',           'event',       'View events'),
  ('event.manage',         'event',       'Create and edit events'),
  ('announcement.create',  'announcement','Publish announcements'),
  ('report.view',          'report',      'View operational reports'),
  ('report.export',        'report',      'Export reports'),
  ('audit.view',           'audit',       'View audit records'),
  ('settings.manage',      'settings',    'Manage system settings'),
  ('user.roles.manage',    'user',        'Manage user roles and access')
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- Role → permission mappings
-- Mirrors ROLE_PERMISSIONS in packages/shared/src/permissions.ts exactly.
-- ---------------------------------------------------------------------------

-- Super Administrator: everything.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on true
where r.name = 'super_admin'
on conflict do nothing;

-- Association Management: read-mostly oversight plus publishing and exports.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code in (
  'staff.view', 'department.view', 'task.view', 'inventory.view', 'facility.view',
  'event.view', 'announcement.create', 'report.view', 'report.export', 'audit.view'
)
where r.name = 'association_management'
on conflict do nothing;

-- Operations Manager: full day-to-day operational control.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code in (
  'staff.view', 'department.view',
  'task.view', 'task.create', 'task.assign', 'task.update_any', 'task.review',
  'inventory.view', 'inventory.manage', 'inventory.transaction', 'inventory.approve',
  'facility.view', 'facility.manage', 'maintenance.report', 'maintenance.manage',
  'event.view', 'event.manage', 'announcement.create',
  'report.view', 'report.export'
)
where r.name = 'operations_manager'
on conflict do nothing;

-- Department Head: scoped to their department.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code in (
  'staff.view', 'department.view',
  'task.view', 'task.create', 'task.assign',
  'inventory.view', 'facility.view', 'maintenance.report',
  'event.view', 'report.view'
)
where r.name = 'department_head'
on conflict do nothing;

-- Staff Member: consume and progress own work only.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code in (
  'staff.view', 'department.view', 'task.view', 'inventory.view',
  'facility.view', 'maintenance.report', 'event.view'
)
where r.name = 'staff'
on conflict do nothing;

-- External User: no permissions. Each future external grant is explicit.
-- (intentionally empty)

-- ---------------------------------------------------------------------------
-- Storage buckets (FR-02 avatars, FR-04 attachments)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars', 'avatars', true,
  2097152, -- 2 MB
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'task-attachments', 'task-attachments', false,
  10485760, -- 10 MB
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/plain']
)
on conflict (id) do nothing;
