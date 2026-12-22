/**
 * Row → DTO mappers.
 *
 * Database rows are snake_case; application DTOs are camelCase. Every place
 * that turns a row into something the UI consumes goes through these
 * functions so renaming a column breaks exactly one file.
 */

import type {
  Announcement,
  AnnouncementDTO,
  AuditLog,
  AuditLogDTO,
  Department,
  DepartmentDTO,
  Event,
  EventDTO,
  Facility,
  FacilityDTO,
  InventoryCategory,
  InventoryCategoryDTO,
  InventoryItem,
  InventoryItemDTO,
  InventoryTransaction,
  InventoryTransactionDTO,
  MaintenanceRequest,
  MaintenanceRequestDTO,
  Notification,
  NotificationDTO,
  Profile,
  ProfileDTO,
  ProfileSummary,
  Task,
  TaskCommentDTO,
  TaskDTO,
  TaskComment,
} from '@rca/types';
import { formatFullName, isLowStockSafe } from './internal';

/* ------------------------------------------------------------------ */
/* Profiles                                                            */
/* ------------------------------------------------------------------ */

export function toProfileSummary(row: Pick<
  Profile,
  'id' | 'first_name' | 'last_name' | 'email' | 'avatar_url' | 'position'
>): ProfileSummary {
  return {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    fullName: formatFullName(row.first_name, row.last_name),
    email: row.email,
    avatarUrl: row.avatar_url,
    position: row.position,
  };
}

export function toProfileDTO(
  row: Profile,
  extras?: { departmentName?: string | null },
): ProfileDTO {
  return {
    ...toProfileSummary(row),
    phone: row.phone,
    employeeNumber: row.employee_number,
    status: row.status,
    employeeStatus: row.employee_status,
    hireDate: row.hire_date,
    bio: row.bio,
    role: row.role,
    departmentId: row.department_id,
    departmentName: extras?.departmentName ?? null,
    lastSeenAt: row.last_seen_at,
    createdAt: row.created_at,
  };
}

/* ------------------------------------------------------------------ */
/* Departments                                                         */
/* ------------------------------------------------------------------ */

export function toDepartmentDTO(
  row: Department,
  extras: {
    head?: ProfileSummary | null;
    memberCount?: number;
  } = {},
): DepartmentDTO {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    description: row.description,
    head: extras.head ?? null,
    memberCount: extras.memberCount ?? 0,
    isActive: row.is_active,
    createdAt: row.created_at,
  };
}

/* ------------------------------------------------------------------ */
/* Tasks                                                               */
/* ------------------------------------------------------------------ */

export interface TaskRowJoins {
  departmentName?: string | null;
  creator: ProfileSummary;
  assignees: ProfileSummary[];
  commentCount?: number;
  attachmentCount?: number;
  submissionStatus?: TaskDTO['submissionStatus'];
}

export function toTaskDTO(row: Task, joins: TaskRowJoins): TaskDTO {
  return {
    id: row.id,
    reference: row.reference,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    source: row.source,
    departmentId: row.department_id,
    departmentName: joins.departmentName ?? null,
    creator: joins.creator,
    assignees: joins.assignees,
    startDate: row.start_date,
    dueDate: row.due_date,
    completedAt: row.completed_at,
    commentCount: joins.commentCount ?? 0,
    attachmentCount: joins.attachmentCount ?? 0,
    submissionStatus: joins.submissionStatus ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toTaskCommentDTO(row: TaskComment, author: ProfileSummary): TaskCommentDTO {
  return {
    id: row.id,
    taskId: row.task_id,
    author,
    body: row.body,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/* ------------------------------------------------------------------ */
/* Inventory                                                           */
/* ------------------------------------------------------------------ */

export function toInventoryCategoryDTO(row: InventoryCategory): InventoryCategoryDTO {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    description: row.description,
  };
}

export function toInventoryItemDTO(
  row: InventoryItem,
  extras: { categoryName?: string | null } = {},
): InventoryItemDTO {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    categoryId: row.category_id,
    categoryName: extras.categoryName ?? null,
    quantity: row.quantity,
    unit: row.unit,
    minimumStock: row.minimum_stock,
    isLowStock: isLowStockSafe(row),
    condition: row.condition,
    location: row.location,
    notes: row.notes,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toInventoryTransactionDTO(
  row: InventoryTransaction,
  joins: {
    itemName: string;
    itemCode: string;
    performedBy: ProfileSummary;
    approvedBy?: ProfileSummary | null;
  },
): InventoryTransactionDTO {
  return {
    id: row.id,
    itemId: row.item_id,
    itemName: joins.itemName,
    itemCode: joins.itemCode,
    type: row.type,
    quantity: row.quantity,
    conditionBefore: row.condition_before,
    conditionAfter: row.condition_after,
    status: row.status,
    reference: row.reference,
    notes: row.notes,
    performedBy: joins.performedBy,
    approvedBy: joins.approvedBy ?? null,
    createdAt: row.created_at,
  };
}

/* ------------------------------------------------------------------ */
/* Facilities & maintenance                                            */
/* ------------------------------------------------------------------ */

export function toFacilityDTO(row: Facility, extras: { openMaintenanceCount?: number } = {}): FacilityDTO {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    location: row.location,
    condition: row.condition,
    status: row.status,
    capacity: row.capacity,
    description: row.description,
    openMaintenanceCount: extras.openMaintenanceCount ?? 0,
    createdAt: row.created_at,
  };
}

export function toMaintenanceDTO(
  row: MaintenanceRequest,
  joins: {
    facilityName?: string | null;
    reportedBy: ProfileSummary;
    assignedTo?: ProfileSummary | null;
  },
): MaintenanceRequestDTO {
  return {
    id: row.id,
    reference: row.reference,
    facilityId: row.facility_id,
    facilityName: joins.facilityName ?? null,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    reportedBy: joins.reportedBy,
    assignedTo: joins.assignedTo ?? null,
    scheduledDate: row.scheduled_date,
    completedAt: row.completed_at,
    resolutionNotes: row.resolution_notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/* ------------------------------------------------------------------ */
/* Events, notifications, announcements, audit                         */
/* ------------------------------------------------------------------ */

export function toEventDTO(row: Event, creator: ProfileSummary): EventDTO {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    startDate: row.start_date,
    endDate: row.end_date,
    location: row.location,
    status: row.status,
    createdBy: creator,
    createdAt: row.created_at,
  };
}

export function toNotificationDTO(row: Notification): NotificationDTO {
  return {
    id: row.id,
    type: row.type,
    priority: row.priority ?? 'normal',
    title: row.title,
    body: row.body,
    link: row.link,
    isRead: row.read_at !== null,
    createdAt: row.created_at,
  };
}

export function toAnnouncementDTO(
  row: Announcement,
  publisher: ProfileSummary,
): AnnouncementDTO {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    audience: row.audience,
    departmentId: row.department_id,
    publishedBy: publisher,
    publishedAt: row.published_at,
    createdAt: row.created_at,
  };
}

export function toAuditLogDTO(
  row: AuditLog,
  actor: ProfileSummary | null,
): AuditLogDTO {
  return {
    id: row.id,
    actor,
    action: row.action,
    tableName: row.table_name,
    recordId: row.record_id,
    oldData: row.old_data,
    newData: row.new_data,
    ipAddress: row.ip_address,
    createdAt: row.created_at,
  };
}
