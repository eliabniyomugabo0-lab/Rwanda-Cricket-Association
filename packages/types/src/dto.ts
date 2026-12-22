/**
 * RCA Management System — application DTOs.
 *
 * API responses and client-side state use camelCase DTOs so that UI code is
 * never coupled to database column naming. Mapping helpers live in
 * `@rca/shared/mappers`.
 */

import type {
  Announcement,
  AuditLog,
  Department,
  DepartmentMember,
  Event,
  Facility,
  InventoryCategory,
  InventoryItem,
  InventoryTransaction,
  MaintenanceRequest,
  Notification,
  Permission,
  Profile,
  Role,
  Task,
  TaskAttachment,
  TaskComment,
  TaskSubmission,
} from './domain';

/** Strip `*_at` nullability helpers are intentionally avoided — keep DTOs explicit. */

/** User-facing profile summary used in lists, avatars and mentions. */
export interface ProfileSummary {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  position: string | null;
}

/** Full profile record for the directory and profile screens. */
export interface ProfileDTO extends ProfileSummary {
  phone: string | null;
  employeeNumber: string | null;
  status: Profile['status'];
  employeeStatus: Profile['employee_status'];
  hireDate: string | null;
  bio: string | null;
  role: Profile['role'];
  departmentId: string | null;
  departmentName?: string | null;
  lastSeenAt: string | null;
  createdAt: string;
}

export interface RoleDTO {
  id: string;
  name: Role['name'];
  displayName: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
}

export interface PermissionDTO {
  id: string;
  code: string;
  module: string;
  description: string | null;
}

export interface DepartmentDTO {
  id: string;
  name: string;
  code: string;
  description: string | null;
  head: ProfileSummary | null;
  memberCount: number;
  isActive: boolean;
  createdAt: string;
}

export interface DepartmentMemberDTO {
  id: string;
  departmentId: string;
  profile: ProfileSummary;
  title: string | null;
  isPrimary: boolean;
  joinedAt: string;
}

export interface TaskDTO {
  id: string;
  reference: string;
  title: string;
  description: string | null;
  status: Task['status'];
  priority: Task['priority'];
  source: Task['source'];
  departmentId: string | null;
  departmentName: string | null;
  creator: ProfileSummary;
  assignees: ProfileSummary[];
  startDate: string | null;
  dueDate: string | null;
  completedAt: string | null;
  commentCount: number;
  attachmentCount: number;
  submissionStatus: TaskSubmission['status'] | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskCommentDTO {
  id: string;
  taskId: string;
  author: ProfileSummary;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaskAttachmentDTO {
  id: string;
  taskId: string;
  uploadedBy: ProfileSummary;
  fileName: string;
  fileSize: number;
  mimeType: string;
  /** Signed, time-limited download URL (generated on demand). */
  url?: string;
  createdAt: string;
}

export interface TaskSubmissionDTO {
  id: string;
  taskId: string;
  submittedBy: ProfileSummary;
  notes: string | null;
  status: TaskSubmission['status'];
  reviewedBy: ProfileSummary | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  createdAt: string;
}

export interface InventoryCategoryDTO {
  id: string;
  name: string;
  code: string;
  description: string | null;
}

export interface InventoryItemDTO {
  id: string;
  name: string;
  code: string;
  categoryId: string | null;
  categoryName: string | null;
  quantity: number;
  unit: string;
  minimumStock: number;
  isLowStock: boolean;
  condition: InventoryItem['condition'];
  location: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryTransactionDTO {
  id: string;
  itemId: string;
  itemName: string;
  itemCode: string;
  type: InventoryTransaction['type'];
  quantity: number;
  conditionBefore: InventoryTransaction['condition_before'];
  conditionAfter: InventoryTransaction['condition_after'];
  status: InventoryTransaction['status'];
  reference: string | null;
  notes: string | null;
  performedBy: ProfileSummary;
  approvedBy: ProfileSummary | null;
  createdAt: string;
}

export interface FacilityDTO {
  id: string;
  name: string;
  type: Facility['type'];
  location: string | null;
  condition: Facility['condition'];
  status: Facility['status'];
  capacity: number | null;
  description: string | null;
  openMaintenanceCount: number;
  createdAt: string;
}

export interface MaintenanceRequestDTO {
  id: string;
  reference: string;
  facilityId: string | null;
  facilityName: string | null;
  title: string;
  description: string | null;
  status: MaintenanceRequest['status'];
  priority: MaintenanceRequest['priority'];
  reportedBy: ProfileSummary;
  assignedTo: ProfileSummary | null;
  scheduledDate: string | null;
  completedAt: string | null;
  resolutionNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EventDTO {
  id: string;
  title: string;
  description: string | null;
  startDate: string;
  endDate: string | null;
  location: string | null;
  status: Event['status'];
  createdBy: ProfileSummary;
  createdAt: string;
}

export interface NotificationDTO {
  id: string;
  type: Notification['type'];
  priority: Notification['priority'];
  title: string;
  body: string | null;
  link: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface AnnouncementDTO {
  id: string;
  title: string;
  body: string;
  audience: Announcement['audience'];
  departmentId: string | null;
  publishedBy: ProfileSummary;
  publishedAt: string;
  createdAt: string;
}

export interface AuditLogDTO {
  id: string;
  actor: ProfileSummary | null;
  action: AuditLog['action'];
  tableName: string | null;
  recordId: string | null;
  oldData: Record<string, unknown> | null;
  newData: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}

/* ------------------------------------------------------------------ */
/* Dashboard aggregates                                                */
/* ------------------------------------------------------------------ */

export interface DashboardStats {
  activeStaff: number;
  departments: number;
  openTasks: number;
  overdueTasks: number;
  completedTasksThisMonth: number;
  lowStockItems: number;
  openMaintenance: number;
  upcomingEvents: number;
}

export interface TaskStatusBreakdown {
  status: Task['status'];
  count: number;
}
