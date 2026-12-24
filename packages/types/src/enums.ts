/**
 * RCA Management System — canonical enumerations.
 *
 * These values are the single source of truth for application-level status
 * vocabularies. They MUST stay in sync with the PostgreSQL CHECK constraints
 * defined in `supabase/migrations`. When adding a value here, add it there too
 * and record the change in docs/database.
 */

/* ------------------------------------------------------------------ */
/* Identity & access                                                   */
/* ------------------------------------------------------------------ */

/** System roles (RBAC). Mirrors seed data in `supabase/seed.sql`. */
export const SYSTEM_ROLES = [
  'super_admin',
  'association_management',
  'operations_manager',
  'department_head',
  'staff',
  'external_user',
] as const;
export type SystemRole = (typeof SYSTEM_ROLES)[number];

/** Lifecycle of a user account. */
export const USER_STATUSES = ['active', 'inactive', 'suspended'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/** Lifecycle of a profile record (staff member). */
export const EMPLOYEE_STATUSES = ['active', 'inactive', 'on_leave'] as const;
export type EmployeeStatus = (typeof EMPLOYEE_STATUSES)[number];

/* ------------------------------------------------------------------ */
/* Tasks (FR-04)                                                       */
/* ------------------------------------------------------------------ */

/**
 * Task workflow. Draft is the default for newly authored tasks; `assigned`
 * is reached once at least one assignee exists. Final workflow subject to
 * Operations Manager approval (see documentation, FR-04).
 */
export const TASK_STATUSES = [
  'draft',
  'assigned',
  'accepted',
  'in_progress',
  'submitted',
  'under_review',
  'completed',
  'rejected',
  'cancelled',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Allowed status transitions. Enforced in application logic and tests. */
export const TASK_STATUS_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  draft: ['assigned', 'cancelled'],
  assigned: ['accepted', 'in_progress', 'cancelled'],
  accepted: ['in_progress', 'cancelled'],
  in_progress: ['submitted', 'cancelled'],
  submitted: ['under_review', 'rejected'],
  under_review: ['completed', 'rejected'],
  completed: [],
  rejected: ['assigned', 'in_progress'],
  cancelled: ['draft'],
};

export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

/** Where a task originates — helps reporting and permission scoping. */
export const TASK_SOURCES = ['management', 'operations', 'department'] as const;
export type TaskSource = (typeof TASK_SOURCES)[number];

/* ------------------------------------------------------------------ */
/* Inventory (FR-05)                                                   */
/* ------------------------------------------------------------------ */

/**
 * Stock movement types. Every quantity change MUST be recorded as a
 * transaction; direct edits to `inventory_items.quantity` are prohibited
 * by a database trigger (see migration `00001`).
 */
export const INVENTORY_TRANSACTION_TYPES = [
  'addition',
  'issuance',
  'return',
  'adjustment',
  'disposal',
] as const;
export type InventoryTransactionType = (typeof INVENTORY_TRANSACTION_TYPES)[number];

/** Transactions that decrease available stock. */
export const STOCK_DECREASING_TYPES: readonly InventoryTransactionType[] = [
  'issuance',
  'disposal',
];

export const INVENTORY_CONDITIONS = [
  'excellent',
  'good',
  'fair',
  'poor',
  'unserviceable',
] as const;
export type InventoryCondition = (typeof INVENTORY_CONDITIONS)[number];

/** Approval state for adjustment/disposal transactions. */
export const INVENTORY_TRANSACTION_STATUSES = [
  'pending',
  'approved',
  'rejected',
] as const;
export type InventoryTransactionStatus = (typeof INVENTORY_TRANSACTION_STATUSES)[number];

/* ------------------------------------------------------------------ */
/* Facilities & maintenance (FR-06)                                    */
/* ------------------------------------------------------------------ */

export const FACILITY_TYPES = [
  'ground',
  'pitch',
  'pavilion',
  'stand',
  'nets',
  'storage',
  'office',
  'car_park',
  'utility',
  'other',
] as const;
export type FacilityType = (typeof FACILITY_TYPES)[number];

export const FACILITY_CONDITIONS = ['excellent', 'good', 'fair', 'poor', 'critical'] as const;
export type FacilityCondition = (typeof FACILITY_CONDITIONS)[number];

export const FACILITY_STATUSES = ['operational', 'restricted', 'closed'] as const;
export type FacilityStatus = (typeof FACILITY_STATUSES)[number];

export const MAINTENANCE_STATUSES = [
  'reported',
  'assigned',
  'in_progress',
  'on_hold',
  'completed',
  'cancelled',
] as const;
export type MaintenanceStatus = (typeof MAINTENANCE_STATUSES)[number];

export const MAINTENANCE_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type MaintenancePriority = (typeof MAINTENANCE_PRIORITIES)[number];

/* ------------------------------------------------------------------ */
/* Events (FR-06 / future match scheduling)                            */
/* ------------------------------------------------------------------ */

export const EVENT_STATUSES = ['draft', 'published', 'ongoing', 'completed', 'cancelled'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

/* ------------------------------------------------------------------ */
/* Notifications & announcements (FR-07)                                */
/* ------------------------------------------------------------------ */

export const NOTIFICATION_TYPES = [
  'task_assigned',
  'task_status_changed',
  'task_due_soon',
  'task_overdue',
  'task_approved',
  'task_rejected',
  'inventory_low_stock',
  'inventory_transaction',
  'maintenance_update',
  'announcement',
  'system',
  'document_review_required',
  'document_changes_requested',
  'document_rejected',
  'document_signed',
  'document_issued',
  'document_revoked',
  'security_alert',
  'staff_profile_created',
  'staff_profile_updated',
  'inventory_request_submitted',
  'inventory_request_approved',
  'inventory_request_rejected',
  'event_created',
  'event_updated',
  'connect_message',
  'communication_message',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_PRIORITIES = ['critical', 'high', 'normal', 'low'] as const;
export type NotificationPriority = (typeof NOTIFICATION_PRIORITIES)[number];

export const ANNOUNCEMENT_AUDIENCES = ['all', 'department'] as const;
export type AnnouncementAudience = (typeof ANNOUNCEMENT_AUDIENCES)[number];

/* ------------------------------------------------------------------ */
/* Audit & reporting (FR-08)                                           */
/* ------------------------------------------------------------------ */

export const AUDIT_ACTIONS = [
  'create',
  'update',
  'delete',
  'login',
  'logout',
  'login_failed',
  'password_reset',
  'permission_denied',
  'export',
  'approve',
  'reject',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const REPORT_MODULES = [
  'staff',
  'departments',
  'tasks',
  'inventory',
  'stock_movements',
  'maintenance',
  'activity',
] as const;
export type ReportModule = (typeof REPORT_MODULES)[number];

/* ------------------------------------------------------------------ */
/* Staff profile completion (FR-02)                                    */
/* ------------------------------------------------------------------ */

/** Optional personal demographics. Mirror the CHECK constraints in
 *  migration 00004; adjust in both places when RCA policy changes. */
export const GENDERS = ['female', 'male', 'other', 'prefer_not_to_say'] as const;
export type Gender = (typeof GENDERS)[number];

export const MARITAL_STATUSES = ['single', 'married', 'divorced', 'widowed', 'other'] as const;
export type MaritalStatus = (typeof MARITAL_STATUSES)[number];

/** Contractual engagement type (distinct from position/employee status). */
export const EMPLOYMENT_TYPES = [
  'full_time',
  'part_time',
  'contract',
  'seasonal',
  'intern',
  'volunteer',
] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

/** Nature of the current assignment to a position. */
export const POSITION_STATUSES = ['substantive', 'acting', 'interim'] as const;
export type PositionStatus = (typeof POSITION_STATUSES)[number];

export const EDUCATION_LEVELS = [
  'primary',
  'secondary',
  'certificate',
  'diploma',
  'bachelor',
  'master',
  'doctorate',
  'other',
] as const;
export type EducationLevel = (typeof EDUCATION_LEVELS)[number];

export const DOCUMENT_CATEGORIES = [
  'employment_contract',
  'appointment_letter',
  'national_id',
  'academic_certificate',
  'professional_certificate',
  'cv_resume',
  'recommendation_letter',
  'training_certificate',
  'other',
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export const DOCUMENT_VERIFICATION_STATUSES = ['pending', 'verified', 'rejected'] as const;
export type DocumentVerificationStatus = (typeof DOCUMENT_VERIFICATION_STATUSES)[number];

/** Profile fields a staff member may propose corrections for. */
export const CORRECTION_FIELDS = [
  'first_name',
  'last_name',
  'middle_name',
  'legal_name',
  'phone',
  'alternate_phone',
  'personal_email',
  'residential_address',
  'marital_status',
  'gender',
  'date_of_birth',
] as const;
export type CorrectionField = (typeof CORRECTION_FIELDS)[number];

export const CORRECTION_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type CorrectionStatus = (typeof CORRECTION_STATUSES)[number];

export const EMPLOYMENT_CHANGE_TYPES = [
  'hire',
  'promotion',
  'transfer',
  'reassignment',
  'role_change',
  'status_change',
  'other',
] as const;
export type EmploymentChangeType = (typeof EMPLOYMENT_CHANGE_TYPES)[number];

export const VACANCY_STATUSES = ['open', 'closed', 'filled', 'on_hold'] as const;
export type VacancyStatus = (typeof VACANCY_STATUSES)[number];

/* Document management (DMS) vocabularies — mirror migration 00006/00007. */
export const DOCUMENT_STATUSES = [
  'draft',
  'submitted',
  'under_review',
  'changes_requested',
  'rejected',
  'awaiting_signature',
  'partially_signed',
  'fully_signed',
  'issued',
  'cancelled',
  'revoked',
  'superseded',
] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

export const DOCUMENT_SOURCES = ['internal', 'external'] as const;
export type DocumentSource = (typeof DOCUMENT_SOURCES)[number];

export const WORKFLOW_STEP_KINDS = ['review', 'approve', 'sign', 'verify', 'issue'] as const;
export type WorkflowStepKind = (typeof WORKFLOW_STEP_KINDS)[number];

export const DOCUMENT_STEP_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'changes_requested',
  'signed',
  'skipped',
] as const;
export type DocumentStepStatus = (typeof DOCUMENT_STEP_STATUSES)[number];

export const SIGNING_ACTIONS = [
  'create',
  'upload',
  'review',
  'approve',
  'sign',
  'issue',
  'verify',
  'confidential_read',
] as const;
export type SigningAction = (typeof SIGNING_ACTIONS)[number];

export const GRANTEE_KINDS = ['user', 'role', 'department'] as const;
export type GranteeKind = (typeof GRANTEE_KINDS)[number];

export const SIGNATURE_METHODS = ['visual', 'cryptographic'] as const;
export type SignatureMethod = (typeof SIGNATURE_METHODS)[number];

/** Where a signatory's stamp is placed on the page. */
export const SIGNATURE_PLACEMENTS = [
  'last_bottom_right',
  'first_bottom_right',
  'last_bottom_left',
] as const;
export type SignaturePlacement = (typeof SIGNATURE_PLACEMENTS)[number];

/** Standard result shape for list endpoints. */
export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}
