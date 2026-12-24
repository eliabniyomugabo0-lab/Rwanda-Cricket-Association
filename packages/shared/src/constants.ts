/**
 * Presentation constants shared by web and mobile.
 *
 * Keeping user-facing labels in one place guarantees the two clients describe
 * the same workflow with the same words.
 */

import type {
  AnnouncementAudience,
  AuditAction,
  EmployeeStatus,
  EventStatus,
  FacilityCondition,
  FacilityStatus,
  FacilityType,
  InventoryCondition,
  InventoryTransactionStatus,
  InventoryTransactionType,
  MaintenancePriority,
  MaintenanceStatus,
  NotificationType,
  SystemRole,
  TaskPriority,
  TaskSource,
  TaskStatus,
  UserStatus,
} from '@rca/types';

export const APP_NAME = 'RCA Management';
export const APP_SHORT_NAME = 'RCA';
export const ORGANISATION_NAME = 'Rwanda Cricket Association';
export const ORGANISATION_TAGLINE = 'Manage. Organise. Grow.';
export const ORGANISATION_LOCATION = 'Gahanga Cricket Stadium, Kigali, Rwanda';

/* ------------------------------------------------------------------ */
/* Label maps                                                          */
/* ------------------------------------------------------------------ */

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  draft: 'Draft',
  assigned: 'Assigned',
  accepted: 'Accepted',
  in_progress: 'In Progress',
  submitted: 'Submitted',
  under_review: 'Under Review',
  completed: 'Completed',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

export const TASK_SOURCE_LABELS: Record<TaskSource, string> = {
  management: 'Management',
  operations: 'Operations',
  department: 'Department',
};

export const ROLE_LABELS: Record<SystemRole, string> = {
  super_admin: 'Super Administrator',
  association_management: 'Association Management',
  operations_manager: 'Operations Manager',
  department_head: 'Department Head',
  staff: 'Staff Member',
  external_user: 'External User',
};

export const USER_STATUS_LABELS: Record<UserStatus, string> = {
  active: 'Active',
  inactive: 'Inactive',
  suspended: 'Suspended',
};

export const EMPLOYEE_STATUS_LABELS: Record<EmployeeStatus, string> = {
  active: 'Active',
  inactive: 'Inactive',
  on_leave: 'On Leave',
};

export const INVENTORY_TRANSACTION_LABELS: Record<InventoryTransactionType, string> = {
  addition: 'Stock Added',
  issuance: 'Issued',
  return: 'Returned',
  adjustment: 'Adjustment',
  disposal: 'Disposed',
};

export const INVENTORY_CONDITION_LABELS: Record<InventoryCondition, string> = {
  excellent: 'Excellent',
  good: 'Good',
  fair: 'Fair',
  poor: 'Poor',
  unserviceable: 'Unserviceable',
};

export const INVENTORY_TRANSACTION_STATUS_LABELS: Record<InventoryTransactionStatus, string> = {
  pending: 'Pending Approval',
  approved: 'Approved',
  rejected: 'Rejected',
};

export const FACILITY_TYPE_LABELS: Record<FacilityType, string> = {
  ground: 'Ground',
  pitch: 'Pitch',
  pavilion: 'Pavilion',
  stand: 'Stand',
  nets: 'Practice Nets',
  storage: 'Storage',
  office: 'Office',
  car_park: 'Car Park',
  utility: 'Utility',
  other: 'Other',
};

export const FACILITY_CONDITION_LABELS: Record<FacilityCondition, string> = {
  excellent: 'Excellent',
  good: 'Good',
  fair: 'Fair',
  poor: 'Poor',
  critical: 'Critical',
};

export const FACILITY_STATUS_LABELS: Record<FacilityStatus, string> = {
  operational: 'Operational',
  restricted: 'Restricted',
  closed: 'Closed',
};

export const MAINTENANCE_STATUS_LABELS: Record<MaintenanceStatus, string> = {
  reported: 'Reported',
  assigned: 'Assigned',
  in_progress: 'In Progress',
  on_hold: 'On Hold',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const MAINTENANCE_PRIORITY_LABELS: Record<MaintenancePriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  draft: 'Draft',
  published: 'Published',
  ongoing: 'Ongoing',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const ANNOUNCEMENT_AUDIENCE_LABELS: Record<AnnouncementAudience, string> = {
  all: 'Everyone',
  department: 'Department only',
};

export const NOTIFICATION_TYPE_LABELS: Record<NotificationType, string> = {
  task_assigned: 'Task assigned to you',
  task_status_changed: 'Task status updated',
  task_due_soon: 'Task due soon',
  task_overdue: 'Task overdue',
  task_approved: 'Task approved',
  task_rejected: 'Task rejected',
  inventory_low_stock: 'Low stock alert',
  inventory_transaction: 'Stock movement',
  maintenance_update: 'Maintenance update',
  announcement: 'Announcement',
  system: 'System',
  document_review_required: 'Document review required',
  document_changes_requested: 'Document changes requested',
  document_rejected: 'Document rejected',
  document_signed: 'Document signed',
  document_issued: 'Document issued',
  document_revoked: 'Document revoked',
  security_alert: 'Security alert',
  staff_profile_created: 'Staff profile created',
  staff_profile_updated: 'Staff profile updated',
  inventory_request_submitted: 'Stock request submitted',
  inventory_request_approved: 'Stock request approved',
  inventory_request_rejected: 'Stock request rejected',
  event_created: 'Event scheduled',
  event_updated: 'Event updated',
  connect_message: 'New RCA Connect message',
  communication_message: 'New website message',
};

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  create: 'Created',
  update: 'Updated',
  delete: 'Deleted',
  login: 'Logged in',
  logout: 'Logged out',
  login_failed: 'Failed login',
  password_reset: 'Password reset',
  permission_denied: 'Access denied',
  export: 'Data exported',
  approve: 'Approved',
  reject: 'Rejected',
};

/* ------------------------------------------------------------------ */
/* Workflow helpers                                                     */
/* ------------------------------------------------------------------ */

/** Statuses considered "open" work for dashboard counters. */
export const OPEN_TASK_STATUSES: readonly TaskStatus[] = [
  'assigned',
  'accepted',
  'in_progress',
  'submitted',
  'under_review',
];

export const TERMINAL_TASK_STATUSES: readonly TaskStatus[] = ['completed', 'cancelled'];

/** Statuses a reviewer acts upon. */
export const REVIEWABLE_TASK_STATUSES: readonly TaskStatus[] = ['submitted', 'under_review'];

/** Transaction types that consume stock (quantity decreases). */
export const STOCK_DECREASING_TRANSACTION_TYPES: readonly InventoryTransactionType[] = [
  'issuance',
  'disposal',
];

/** Maintenance states that still require work. */
export const OPEN_MAINTENANCE_STATUSES: readonly MaintenanceStatus[] = [
  'reported',
  'assigned',
  'in_progress',
  'on_hold',
];
