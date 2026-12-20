/**
 * Report data assembly (FR-08).
 *
 * The on-screen report and the CSV download MUST describe the same numbers,
 * so the queries live here exactly once and both consumers call in.
 *
 * Every read goes through the cookie-authenticated, RLS-protected client —
 * the service-role key is never used, which means a report can only ever
 * contain rows the caller is already allowed to see.
 */

import { createClient } from '@/lib/supabase/server';
import {
  AUDIT_ACTION_LABELS,
  INVENTORY_CONDITION_LABELS,
  INVENTORY_TRANSACTION_LABELS,
  INVENTORY_TRANSACTION_STATUS_LABELS,
  MAINTENANCE_PRIORITY_LABELS,
  MAINTENANCE_STATUS_LABELS,
  OPEN_MAINTENANCE_STATUSES,
  ROLE_LABELS,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  USER_STATUS_LABELS,
  formatDateTime,
  formatDate,
  formatFullName,
  formatNumber,
  internalError,
  isOverdue,
  isOpenTask,
} from '@rca/shared';
import type {
  AuditAction,
  EmployeeStatus,
  InventoryCondition,
  InventoryTransactionStatus,
  InventoryTransactionType,
  MaintenancePriority,
  MaintenanceStatus,
  ReportModule,
  SystemRole,
  TaskPriority,
  TaskStatus,
  UserStatus,
} from '@rca/types';

/**
 * Row cap for a single report. Reports must stay fast as tables grow
 * (performance requirement, spec §8) — the primary total always comes from
 * Postgres' exact count, secondary figures are derived from this bounded read
 * and flagged through `truncated`.
 */
export const PAGE_LIMIT = 100;
/** Exports may carry far more rows than the screen renders. */
export const EXPORT_LIMIT = 5000;

export interface ReportFigure {
  label: string;
  value: string;
}

export interface ReportTable {
  columns: string[];
  /** Pre-formatted cells so the page and the CSV writer stay in step. */
  rows: string[][];
  aggregates: ReportFigure[];
  /** True when the bounded read hit `limit` and more rows exist. */
  truncated: boolean;
}

export interface ReportOptions {
  module: ReportModule;
  from?: string;
  to?: string;
  limit?: number;
}

/** `to` is an inclusive calendar date — expand it to the end of that UTC day. */
function upperBound(to?: string): string | undefined {
  return to ? `${to}T23:59:59.999Z` : undefined;
}

const DASH = '—';

interface StaffRow {
  first_name: string;
  last_name: string;
  email: string;
  role: SystemRole;
  status: UserStatus;
  employee_status: EmployeeStatus;
  created_at: string;
}

interface DepartmentRow {
  name: string;
  code: string;
  is_active: boolean;
  created_at: string;
}

interface TaskReportRow {
  reference: string;
  title: string;
  priority: TaskPriority;
  status: TaskStatus;
  due_date: string | null;
  created_at: string;
}

interface InventoryRow {
  name: string;
  code: string;
  quantity: number;
  unit: string;
  minimum_stock: number;
  condition: InventoryCondition;
  created_at: string;
}

interface MovementRow {
  type: InventoryTransactionType;
  quantity: number;
  status: InventoryTransactionStatus;
  created_at: string;
  item: { name: string; code: string } | null;
  performer: { first_name: string; last_name: string } | null;
}

interface MaintenanceReportRow {
  reference: string;
  title: string;
  status: MaintenanceStatus;
  priority: MaintenancePriority;
  scheduled_date: string | null;
  created_at: string;
}

interface AuditReportRow {
  action: AuditAction;
  table_name: string | null;
  record_id: string | null;
  ip_address: string | null;
  created_at: string;
  actor: { first_name: string; last_name: string } | null;
}

function count(rows: boolean[]): number {
  return rows.filter(Boolean).length;
}

/** Build the summary table for `module`, filtered by the optional date range. */
export async function buildReport({
  module,
  from,
  to,
  limit = PAGE_LIMIT,
}: ReportOptions): Promise<ReportTable> {
  const supabase = await createClient();
  const upper = upperBound(to);

  switch (module) {
    case 'staff': {
      let query = supabase
        .from('profiles')
        .select('first_name, last_name, email, role, status, employee_status, created_at', {
          count: 'exact',
        });
      if (from) query = query.gte('created_at', from);
      if (upper) query = query.lte('created_at', upper);

      const { data, count: total, error } = await query
        .order('last_name', { ascending: true })
        .limit(limit);
      if (error) throw internalError(error.message);

      const rows = (data ?? []) as unknown as StaffRow[];
      return {
        columns: ['Name', 'Email', 'Role', 'Account', 'Joined'],
        rows: rows.map((row) => [
          formatFullName(row.first_name, row.last_name),
          row.email,
          ROLE_LABELS[row.role],
          USER_STATUS_LABELS[row.status],
          formatDate(row.created_at),
        ]),
        aggregates: [
          { label: 'Staff in range', value: formatNumber(total ?? 0) },
          { label: 'Active accounts', value: formatNumber(count(rows.map((r) => r.status === 'active'))) },
          { label: 'On leave', value: formatNumber(count(rows.map((r) => r.employee_status === 'on_leave'))) },
        ],
        truncated: rows.length >= limit,
      };
    }

    case 'departments': {
      let query = supabase
        .from('departments')
        .select('name, code, is_active, created_at', { count: 'exact' });
      if (from) query = query.gte('created_at', from);
      if (upper) query = query.lte('created_at', upper);

      const { data, count: total, error } = await query
        .order('name', { ascending: true })
        .limit(limit);
      if (error) throw internalError(error.message);

      const rows = (data ?? []) as unknown as DepartmentRow[];
      return {
        columns: ['Department', 'Code', 'Created'],
        rows: rows.map((row) => [row.name, row.code, formatDate(row.created_at)]),
        aggregates: [
          { label: 'Departments in range', value: formatNumber(total ?? 0) },
          { label: 'Active', value: formatNumber(count(rows.map((r) => r.is_active))) },
          { label: 'Inactive', value: formatNumber(count(rows.map((r) => !r.is_active))) },
        ],
        truncated: rows.length >= limit,
      };
    }

    case 'tasks': {
      let query = supabase
        .from('tasks')
        .select('reference, title, priority, status, due_date, created_at', { count: 'exact' });
      if (from) query = query.gte('created_at', from);
      if (upper) query = query.lte('created_at', upper);

      const { data, count: total, error } = await query
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw internalError(error.message);

      const rows = (data ?? []) as unknown as TaskReportRow[];
      return {
        columns: ['Reference', 'Title', 'Priority', 'Status', 'Due', 'Created'],
        rows: rows.map((row) => [
          row.reference,
          row.title,
          TASK_PRIORITY_LABELS[row.priority],
          TASK_STATUS_LABELS[row.status],
          row.due_date ? formatDate(row.due_date) : DASH,
          formatDate(row.created_at),
        ]),
        aggregates: [
          { label: 'Tasks in range', value: formatNumber(total ?? 0) },
          { label: 'Open', value: formatNumber(count(rows.map((r) => isOpenTask(r.status)))) },
          { label: 'Overdue', value: formatNumber(count(rows.map((r) => isOverdue(r.status, r.due_date)))) },
          { label: 'Completed', value: formatNumber(count(rows.map((r) => r.status === 'completed'))) },
        ],
        truncated: rows.length >= limit,
      };
    }

    case 'inventory': {
      let query = supabase
        .from('inventory_items')
        .select('name, code, quantity, unit, minimum_stock, condition, created_at', {
          count: 'exact',
        });
      if (from) query = query.gte('created_at', from);
      if (upper) query = query.lte('created_at', upper);

      const { data, count: total, error } = await query
        .order('name', { ascending: true })
        .limit(limit);
      if (error) throw internalError(error.message);

      const rows = (data ?? []) as unknown as InventoryRow[];
      const units = rows.reduce((sum, row) => sum + row.quantity, 0);
      return {
        columns: ['Item', 'Code', 'Quantity', 'Unit', 'Condition'],
        rows: rows.map((row) => [
          row.name,
          row.code,
          formatNumber(row.quantity),
          row.unit,
          INVENTORY_CONDITION_LABELS[row.condition],
        ]),
        aggregates: [
          { label: 'Items in range', value: formatNumber(total ?? 0) },
          {
            label: 'Low stock',
            value: formatNumber(count(rows.map((r) => r.minimum_stock > 0 && r.quantity <= r.minimum_stock))),
          },
          { label: 'Units in stock', value: formatNumber(units) },
        ],
        truncated: rows.length >= limit,
      };
    }

    case 'stock_movements': {
      let query = supabase
        .from('inventory_transactions')
        .select(
          `type, quantity, status, created_at,
           item:inventory_items(name, code),
           performer:profiles!inventory_transactions_performed_by_fkey(first_name, last_name)`,
          { count: 'exact' },
        );
      if (from) query = query.gte('created_at', from);
      if (upper) query = query.lte('created_at', upper);

      const { data, count: total, error } = await query
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw internalError(error.message);

      const rows = (data ?? []) as unknown as MovementRow[];
      return {
        columns: ['Date', 'Item', 'Type', 'Quantity', 'Status', 'Performed by'],
        rows: rows.map((row) => [
          formatDateTime(row.created_at),
          row.item ? `${row.item.name} (${row.item.code})` : DASH,
          INVENTORY_TRANSACTION_LABELS[row.type],
          formatNumber(row.quantity),
          INVENTORY_TRANSACTION_STATUS_LABELS[row.status],
          row.performer
            ? formatFullName(row.performer.first_name, row.performer.last_name)
            : DASH,
        ]),
        aggregates: [
          { label: 'Movements in range', value: formatNumber(total ?? 0) },
          {
            label: 'Stock received',
            value: formatNumber(count(rows.map((r) => r.type === 'addition' || r.type === 'return'))),
          },
          { label: 'Issued', value: formatNumber(count(rows.map((r) => r.type === 'issuance'))) },
          {
            label: 'Awaiting approval',
            value: formatNumber(count(rows.map((r) => r.status === 'pending'))),
          },
        ],
        truncated: rows.length >= limit,
      };
    }

    case 'maintenance': {
      let query = supabase
        .from('maintenance_requests')
        .select('reference, title, status, priority, scheduled_date, created_at', {
          count: 'exact',
        });
      if (from) query = query.gte('created_at', from);
      if (upper) query = query.lte('created_at', upper);

      const { data, count: total, error } = await query
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw internalError(error.message);

      const rows = (data ?? []) as unknown as MaintenanceReportRow[];
      return {
        columns: ['Reference', 'Title', 'Status', 'Priority', 'Scheduled', 'Created'],
        rows: rows.map((row) => [
          row.reference,
          row.title,
          MAINTENANCE_STATUS_LABELS[row.status],
          MAINTENANCE_PRIORITY_LABELS[row.priority],
          row.scheduled_date ? formatDate(row.scheduled_date) : DASH,
          formatDate(row.created_at),
        ]),
        aggregates: [
          { label: 'Requests in range', value: formatNumber(total ?? 0) },
          {
            label: 'Open',
            value: formatNumber(count(rows.map((r) => OPEN_MAINTENANCE_STATUSES.includes(r.status)))),
          },
          {
            label: 'Completed',
            value: formatNumber(count(rows.map((r) => r.status === 'completed'))),
          },
        ],
        truncated: rows.length >= limit,
      };
    }

    case 'activity': {
      // RLS only exposes audit rows to holders of `audit.view`; the page
      // checks the permission before calling, and the database enforces it.
      let query = supabase
        .from('audit_logs')
        .select(
          `action, table_name, record_id, ip_address, created_at,
           actor:profiles!audit_logs_user_id_fkey(first_name, last_name)`,
          { count: 'exact' },
        );
      if (from) query = query.gte('created_at', from);
      if (upper) query = query.lte('created_at', upper);

      const { data, count: total, error } = await query
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw internalError(error.message);

      const rows = (data ?? []) as unknown as AuditReportRow[];
      return {
        columns: ['Time', 'Actor', 'Action', 'Table', 'Record', 'IP address'],
        rows: rows.map((row) => [
          formatDateTime(row.created_at),
          row.actor ? formatFullName(row.actor.first_name, row.actor.last_name) : DASH,
          AUDIT_ACTION_LABELS[row.action],
          row.table_name ?? DASH,
          row.record_id ?? DASH,
          row.ip_address ?? DASH,
        ]),
        aggregates: [
          { label: 'Events in range', value: formatNumber(total ?? 0) },
          { label: 'Created', value: formatNumber(count(rows.map((r) => r.action === 'create'))) },
          { label: 'Updated', value: formatNumber(count(rows.map((r) => r.action === 'update'))) },
          { label: 'Deleted', value: formatNumber(count(rows.map((r) => r.action === 'delete'))) },
        ],
        truncated: rows.length >= limit,
      };
    }
  }
}

/**
 * RFC 4180 escaping — a single comma or quote inside a title would otherwise
 * shift every following column.
 */
function escapeCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** Render a report table as CSV (CRLF line endings, header row first). */
export function toCsv({ columns, rows }: ReportTable): string {
  const lines = [columns, ...rows].map((row) => row.map(escapeCell).join(','));
  return `${lines.join('\r\n')}\r\n`;
}
