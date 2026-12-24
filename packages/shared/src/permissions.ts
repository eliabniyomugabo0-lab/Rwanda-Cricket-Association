/**
 * Permission catalogue and RBAC helpers.
 *
 * Permission codes are seeded into the `permissions` table by
 * `supabase/migrations/00002_rbac_seed.sql`. The application checks them in
 * UI to hide unreachable actions, but the database Row Level Security
 * policies are the authoritative enforcement point.
 */

import type { SystemRole } from '@rca/types';

export const PERMISSIONS = {
  /* staff */
  STAFF_VIEW: 'staff.view',
  STAFF_CREATE: 'staff.create',
  STAFF_UPDATE: 'staff.update',
  STAFF_DEACTIVATE: 'staff.deactivate',
  STAFF_DOCUMENTS_MANAGE: 'staff.documents.manage',
  STAFF_DOCUMENTS_VERIFY: 'staff.documents.verify',
  STAFF_CONFIDENTIAL_VIEW: 'staff.confidential.view',
  STAFF_CORRECTIONS_REVIEW: 'staff.corrections.review',
  /* departments */
  DEPARTMENT_VIEW: 'department.view',
  DEPARTMENT_MANAGE: 'department.manage',
  /* tasks */
  TASK_VIEW: 'task.view',
  TASK_CREATE: 'task.create',
  TASK_ASSIGN: 'task.assign',
  TASK_UPDATE_ANY: 'task.update_any',
  TASK_REVIEW: 'task.review',
  TASK_DELETE: 'task.delete',
  /* inventory */
  INVENTORY_VIEW: 'inventory.view',
  INVENTORY_MANAGE: 'inventory.manage',
  INVENTORY_TRANSACTIONS: 'inventory.transaction',
  INVENTORY_APPROVE: 'inventory.approve',
  INVENTORY_REQUEST_CREATE: 'inventory.request.create',
  INVENTORY_SUPPLIER_MANAGE: 'inventory.supplier.manage',
  INVENTORY_AUDIT_MANAGE: 'inventory.audit.manage',
  INVENTORY_PURCHASE_MANAGE: 'inventory.purchase.manage',
  /* facilities */
  FACILITY_VIEW: 'facility.view',
  FACILITY_MANAGE: 'facility.manage',
  MAINTENANCE_REPORT: 'maintenance.report',
  MAINTENANCE_MANAGE: 'maintenance.manage',
  /* events & communication */
  EVENT_VIEW: 'event.view',
  EVENT_MANAGE: 'event.manage',
  ANNOUNCEMENT_CREATE: 'announcement.create',
  COMMUNICATION_VIEW: 'communication.view',
  COMMUNICATION_CREATE: 'communication.create',
  COMMUNICATION_SEND: 'communication.send',
  COMMUNICATION_SEND_BULK: 'communication.send_bulk',
  /* reports & audit */
  REPORT_VIEW: 'report.view',
  REPORT_EXPORT: 'report.export',
  AUDIT_VIEW: 'audit.view',
  /* administration */
  SETTINGS_MANAGE: 'settings.manage',
  USER_ROLES_MANAGE: 'user.roles.manage',
  /* documents (DMS) */
  DOCUMENTS_VIEW: 'documents.view',
  DOCUMENTS_CREATE: 'documents.create',
  DOCUMENTS_APPROVE: 'documents.approve',
  DOCUMENTS_SIGN: 'documents.sign',
  DOCUMENTS_VERIFY: 'documents.verify',
  DOCUMENTS_CONFIGURE: 'documents.configure',
  DOCUMENTS_CONFIDENTIAL: 'documents.confidential',
  /* notifications */
  NOTIFICATIONS_CONFIGURE: 'notifications.configure',
  NOTIFICATIONS_MONITOR: 'notifications.monitor',
} as const;

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];
const PERMISSION_CODES = new Set<string>(Object.values(PERMISSIONS));

export function isPermissionCode(value: string): value is PermissionCode {
  return PERMISSION_CODES.has(value);
}

/** Default permission grants per role — mirrored in the RBAC seed migration. */
export const ROLE_PERMISSIONS: Record<SystemRole, PermissionCode[]> = {
  super_admin: [
    'staff.view', 'staff.create', 'staff.update', 'staff.deactivate',
    'staff.documents.manage', 'staff.documents.verify', 'staff.confidential.view', 'staff.corrections.review',
    'department.view', 'department.manage',
    'task.view', 'task.create', 'task.assign', 'task.update_any', 'task.review', 'task.delete',
    'inventory.view', 'inventory.manage', 'inventory.transaction', 'inventory.approve',
    'inventory.request.create', 'inventory.supplier.manage', 'inventory.audit.manage', 'inventory.purchase.manage',
    'facility.view', 'facility.manage', 'maintenance.report', 'maintenance.manage',
    'event.view', 'event.manage', 'announcement.create',
    'communication.view', 'communication.create', 'communication.send', 'communication.send_bulk',
    'report.view', 'report.export', 'audit.view',
    'settings.manage', 'user.roles.manage',
    'documents.view', 'documents.create', 'documents.approve', 'documents.sign',
    'documents.verify', 'documents.configure', 'documents.confidential',
    'notifications.configure', 'notifications.monitor',
  ],
  association_management: [
    'staff.view', 'department.view', 'task.view', 'inventory.view', 'inventory.request.create', 'facility.view',
    'event.view', 'announcement.create', 'report.view', 'report.export', 'audit.view',
    'communication.view', 'communication.create', 'communication.send', 'communication.send_bulk',
    'staff.corrections.review',
    'documents.view', 'documents.create',
    'notifications.monitor',
  ],
  operations_manager: [
    'staff.view', 'department.view',
    'task.view', 'task.create', 'task.assign', 'task.update_any', 'task.review',
    'inventory.view', 'inventory.manage', 'inventory.transaction', 'inventory.approve',
    'inventory.request.create', 'inventory.supplier.manage', 'inventory.audit.manage', 'inventory.purchase.manage',
    'facility.view', 'facility.manage', 'maintenance.report', 'maintenance.manage',
    'event.view', 'event.manage', 'announcement.create',
    'communication.view', 'communication.create', 'communication.send', 'communication.send_bulk',
    'report.view', 'report.export',
    'documents.view', 'documents.create', 'documents.approve', 'documents.sign',
  ],
  department_head: [
    'staff.view', 'department.view',
    'task.view', 'task.create', 'task.assign',
    'inventory.view', 'inventory.request.create', 'facility.view', 'maintenance.report',
    'event.view', 'report.view', 'communication.view', 'communication.create', 'communication.send',
    'documents.view', 'documents.create', 'documents.approve', 'documents.sign',
  ],
  staff: [
    'staff.view', 'department.view', 'task.view', 'inventory.view', 'inventory.request.create',
    'facility.view', 'maintenance.report', 'event.view', 'communication.view', 'communication.create', 'communication.send',
    'documents.view',
  ],
  external_user: [],
};

export function roleHasPermission(role: SystemRole, permission: PermissionCode): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function permissionGranted(
  grantedPermissions: readonly PermissionCode[],
  permission: PermissionCode,
): boolean {
  return grantedPermissions.includes(permission);
}

export function roleHasAny(role: SystemRole, permissions: PermissionCode[]): boolean {
  return permissions.some((p) => roleHasPermission(role, p));
}

/**
 * Can this user act on a task?
 * Creators and assignees may always update their own in-flight tasks;
 * elevated permissions widen that to department/all tasks.
 */
export function canActOnTask(params: {
  role: SystemRole;
  isCreator: boolean;
  isAssignee: boolean;
  permissions?: readonly PermissionCode[];
}): boolean {
  const { role, isCreator, isAssignee, permissions } = params;
  const canUpdateAny = permissions
    ? permissionGranted(permissions, 'task.update_any')
    : roleHasPermission(role, 'task.update_any');
  if (canUpdateAny) return true;
  return isCreator || isAssignee;
}

/** Only reviewers (ops manager+, or the reviewer role) may approve/reject. */
export function canReviewTask(role: SystemRole, permissions?: readonly PermissionCode[]): boolean {
  return permissions
    ? permissionGranted(permissions, 'task.review')
    : roleHasPermission(role, 'task.review');
}
