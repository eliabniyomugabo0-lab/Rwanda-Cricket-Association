/**
 * Task workflow business logic (FR-04).
 *
 * These rules are the canonical implementation of the task state machine and
 * are used by BOTH clients and the server — never re-implement transitions
 * in UI code.
 */

import { TASK_STATUS_TRANSITIONS, type TaskStatus } from '@rca/types';
import { OPEN_TASK_STATUSES, REVIEWABLE_TASK_STATUSES, TERMINAL_TASK_STATUSES } from './constants';

/** Is `next` a legal transition from `current`? */
export function canTransition(current: TaskStatus, next: TaskStatus): boolean {
  return TASK_STATUS_TRANSITIONS[current].includes(next);
}

/** Every status the current user may move this task to, given permissions. */
export function allowedTransitions(
  current: TaskStatus,
  canReview: boolean,
  canAssign: boolean,
): TaskStatus[] {
  const candidates = TASK_STATUS_TRANSITIONS[current];
  return candidates.filter((status) => {
    if (status === 'completed' || status === 'rejected') return canReview;
    if (status === 'assigned') return canAssign;
    return true;
  });
}

export function isOpenTask(status: TaskStatus): boolean {
  return OPEN_TASK_STATUSES.includes(status);
}

export function isTerminalTask(status: TaskStatus): boolean {
  return TERMINAL_TASK_STATUSES.includes(status);
}

export function isReviewable(status: TaskStatus): boolean {
  return REVIEWABLE_TASK_STATUSES.includes(status);
}

/**
 * A task is overdue when it has a due date in the past and has not reached a
 * terminal state. `today` is injected for deterministic tests.
 */
export function isOverdue(
  status: TaskStatus,
  dueDate: string | null | undefined,
  today = new Date(),
): boolean {
  if (!dueDate || isTerminalTask(status)) return false;
  const due = Date.parse(`${dueDate.slice(0, 10)}T23:59:59Z`);
  if (Number.isNaN(due)) return false;
  return due < today.getTime();
}

/** Days until (negative = past) the due date. `null` when no due date. */
export function daysUntilDue(dueDate: string | null | undefined, today = new Date()): number | null {
  if (!dueDate) return null;
  const due = Date.parse(`${dueDate.slice(0, 10)}T00:00:00Z`);
  const start = Date.parse(`${today.toISOString().slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(due) || Number.isNaN(start)) return null;
  return Math.round((due - start) / 86_400_000);
}

/** Progress percentage used by dashboards (0–100, coarse by design). */
export function taskProgressPercent(status: TaskStatus): number {
  switch (status) {
    case 'draft':
      return 0;
    case 'assigned':
      return 10;
    case 'accepted':
      return 25;
    case 'in_progress':
      return 50;
    case 'submitted':
      return 75;
    case 'under_review':
      return 90;
    case 'completed':
      return 100;
    case 'rejected':
      return 0;
    case 'cancelled':
      return 0;
    default:
      return 0;
  }
}
