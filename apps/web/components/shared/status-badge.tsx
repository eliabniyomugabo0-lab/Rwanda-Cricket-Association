import { Badge } from '@/components/ui/badge';
import type {
  EmployeeStatus,
  EventStatus,
  FacilityCondition,
  FacilityStatus,
  InventoryCondition,
  InventoryTransactionStatus,
  InventoryTransactionType,
  MaintenancePriority,
  MaintenanceStatus,
  TaskPriority,
  TaskStatus,
  UserStatus,
} from '@rca/types';
import {
  EMPLOYEE_STATUS_LABELS,
  EVENT_STATUS_LABELS,
  FACILITY_CONDITION_LABELS,
  FACILITY_STATUS_LABELS,
  INVENTORY_CONDITION_LABELS,
  INVENTORY_TRANSACTION_LABELS,
  INVENTORY_TRANSACTION_STATUS_LABELS,
  MAINTENANCE_PRIORITY_LABELS,
  MAINTENANCE_STATUS_LABELS,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  USER_STATUS_LABELS,
} from '@rca/shared';
import type { ComponentProps, ReactNode } from 'react';

type BadgeVariant = NonNullable<ComponentProps<typeof Badge>['variant']>;

/**
 * Central status → colour mapping.
 *
 * Every screen renders status through these helpers so a given state always
 * looks identical across the application.
 */

const TASK_STATUS_VARIANT: Record<TaskStatus, BadgeVariant> = {
  draft: 'outline',
  assigned: 'info',
  accepted: 'info',
  in_progress: 'warning',
  submitted: 'info',
  under_review: 'warning',
  completed: 'success',
  rejected: 'danger',
  cancelled: 'outline',
};

const PRIORITY_VARIANT: Record<TaskPriority, BadgeVariant> = {
  low: 'outline',
  medium: 'info',
  high: 'warning',
  urgent: 'danger',
};

const MAINTENANCE_STATUS_VARIANT: Record<MaintenanceStatus, BadgeVariant> = {
  reported: 'info',
  assigned: 'info',
  in_progress: 'warning',
  on_hold: 'warning',
  completed: 'success',
  cancelled: 'outline',
};

const CONDITION_VARIANT: Record<InventoryCondition, BadgeVariant> = {
  excellent: 'success',
  good: 'success',
  fair: 'warning',
  poor: 'warning',
  unserviceable: 'danger',
};

const FACILITY_CONDITION_VARIANT: Record<FacilityCondition, BadgeVariant> = {
  excellent: 'success',
  good: 'success',
  fair: 'warning',
  poor: 'danger',
  critical: 'danger',
};

const FACILITY_STATUS_VARIANT: Record<FacilityStatus, BadgeVariant> = {
  operational: 'success',
  restricted: 'warning',
  closed: 'danger',
};

const USER_STATUS_VARIANT: Record<UserStatus, BadgeVariant> = {
  active: 'success',
  inactive: 'outline',
  suspended: 'danger',
};

const EMPLOYEE_STATUS_VARIANT: Record<EmployeeStatus, BadgeVariant> = {
  active: 'success',
  inactive: 'outline',
  on_leave: 'warning',
};

const EVENT_STATUS_VARIANT: Record<EventStatus, BadgeVariant> = {
  draft: 'outline',
  published: 'info',
  ongoing: 'warning',
  completed: 'success',
  cancelled: 'danger',
};

const TRANSACTION_STATUS_VARIANT: Record<InventoryTransactionStatus, BadgeVariant> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
};

const TRANSACTION_TYPE_VARIANT: Record<InventoryTransactionType, BadgeVariant> = {
  addition: 'success',
  issuance: 'info',
  return: 'secondary',
  adjustment: 'warning',
  disposal: 'danger',
};

function StatusBadge({ label, variant }: { label: string; variant: BadgeVariant }) {
  return <Badge variant={variant}>{label}</Badge>;
}

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  return <StatusBadge label={TASK_STATUS_LABELS[status]} variant={TASK_STATUS_VARIANT[status]} />;
}

export function TaskPriorityBadge({ priority }: { priority: TaskPriority }) {
  return (
    <StatusBadge label={TASK_PRIORITY_LABELS[priority]} variant={PRIORITY_VARIANT[priority]} />
  );
}

export function MaintenanceStatusBadge({ status }: { status: MaintenanceStatus }) {
  return (
    <StatusBadge label={MAINTENANCE_STATUS_LABELS[status]} variant={MAINTENANCE_STATUS_VARIANT[status]} />
  );
}

export function MaintenancePriorityBadge({ priority }: { priority: MaintenancePriority }) {
  return (
    <StatusBadge
      label={MAINTENANCE_PRIORITY_LABELS[priority]}
      variant={PRIORITY_VARIANT[priority]}
    />
  );
}

export function ConditionBadge({ condition }: { condition: InventoryCondition }) {
  return (
    <StatusBadge
      label={INVENTORY_CONDITION_LABELS[condition]}
      variant={CONDITION_VARIANT[condition]}
    />
  );
}

export function FacilityConditionBadge({ condition }: { condition: FacilityCondition }) {
  return (
    <StatusBadge
      label={FACILITY_CONDITION_LABELS[condition]}
      variant={FACILITY_CONDITION_VARIANT[condition]}
    />
  );
}

export function FacilityStatusBadge({ status }: { status: FacilityStatus }) {
  return <StatusBadge label={FACILITY_STATUS_LABELS[status]} variant={FACILITY_STATUS_VARIANT[status]} />;
}

export function UserStatusBadge({ status }: { status: UserStatus }) {
  return <StatusBadge label={USER_STATUS_LABELS[status]} variant={USER_STATUS_VARIANT[status]} />;
}

export function EmployeeStatusBadge({ status }: { status: EmployeeStatus }) {
  return (
    <StatusBadge label={EMPLOYEE_STATUS_LABELS[status]} variant={EMPLOYEE_STATUS_VARIANT[status]} />
  );
}

export function EventStatusBadge({ status }: { status: EventStatus }) {
  return <StatusBadge label={EVENT_STATUS_LABELS[status]} variant={EVENT_STATUS_VARIANT[status]} />;
}

export function TransactionStatusBadge({ status }: { status: InventoryTransactionStatus }) {
  return (
    <StatusBadge
      label={INVENTORY_TRANSACTION_STATUS_LABELS[status]}
      variant={TRANSACTION_STATUS_VARIANT[status]}
    />
  );
}

export function TransactionTypeBadge({ type }: { type: InventoryTransactionType }) {
  return (
    <StatusBadge label={INVENTORY_TRANSACTION_LABELS[type]} variant={TRANSACTION_TYPE_VARIANT[type]} />
  );
}

/** Overdue marker — used anywhere a due date is rendered. */
export function OverdueBadge({ overdue }: { overdue: boolean }): ReactNode | null {
  if (!overdue) return null;
  return <Badge variant="danger">Overdue</Badge>;
}
