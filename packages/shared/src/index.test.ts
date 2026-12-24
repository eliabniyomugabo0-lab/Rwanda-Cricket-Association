/**
 * Task workflow and inventory rule tests — executable specification of the
 * business rules documented in FR-04 and FR-05.
 */

import {
  canTransition,
  daysUntilDue,
  isLowStock,
  isOverdue,
  isStockDecreasing,
  isTerminalTask,
  allowedTransitions,
  projectedQuantity,
  requiresApprovalByDefault,
  taskProgressPercent,
  wouldGoNegative,
  roleHasPermission,
  permissionGranted,
  isPermissionCode,
  canReviewTask,
  canActOnTask,
  canTransitionDocument,
  deriveDocumentStatus,
  isStepUnlocked,
  type WorkflowStepLike,
} from './index';

describe('task state machine (FR-04)', () => {
  it('allows assigned → in_progress', () => {
    expect(canTransition('assigned', 'in_progress')).toBe(true);
  });

  it('forbids completed → anything', () => {
    expect(canTransition('completed', 'in_progress')).toBe(false);
    expect(isTerminalTask('completed')).toBe(true);
  });

  it('requires review permission to approve', () => {
    expect(allowedTransitions('under_review', false, true)).not.toContain('completed');
    expect(allowedTransitions('under_review', true, true)).toContain('completed');
  });

  it('requires assign permission to reassign a rejected task', () => {
    expect(allowedTransitions('rejected', true, false)).not.toContain('assigned');
    expect(allowedTransitions('rejected', true, true)).toContain('assigned');
  });

  it('reports monotonic progress', () => {
    const order = ['draft', 'assigned', 'accepted', 'in_progress', 'submitted', 'under_review', 'completed'] as const;
    let previous = -1;
    for (const status of order) {
      const pct = taskProgressPercent(status);
      expect(pct).toBeGreaterThanOrEqual(previous);
      previous = pct;
    }
    expect(taskProgressPercent('completed')).toBe(100);
  });
});

describe('overdue detection', () => {
  const today = new Date('2026-12-11T00:00:00Z');

  it('flags an open task past its due date', () => {
    expect(isOverdue('in_progress', '2026-12-10', today)).toBe(true);
  });

  it('ignores completed tasks', () => {
    expect(isOverdue('completed', '2026-12-10', today)).toBe(false);
  });

  it('ignores tasks without a due date', () => {
    expect(isOverdue('in_progress', null, today)).toBe(false);
  });

  it('computes days until due', () => {
    expect(daysUntilDue('2026-12-16', today)).toBe(5);
    expect(daysUntilDue('2026-12-06', today)).toBe(-5);
    expect(daysUntilDue(null, today)).toBeNull();
  });
});

describe('inventory rules (FR-05)', () => {
  it('classifies decreasing transaction types', () => {
    expect(isStockDecreasing('issuance')).toBe(true);
    expect(isStockDecreasing('disposal')).toBe(true);
    expect(isStockDecreasing('addition')).toBe(false);
    expect(isStockDecreasing('return')).toBe(false);
  });

  it('projects stock correctly', () => {
    expect(projectedQuantity(10, 'addition', 5)).toBe(15);
    expect(projectedQuantity(10, 'issuance', 5)).toBe(5);
    expect(projectedQuantity(10, 'return', 5)).toBe(15);
  });

  it('detects negative projections', () => {
    expect(wouldGoNegative(3, 'issuance', 5)).toBe(true);
    expect(wouldGoNegative(10, 'issuance', 5)).toBe(false);
  });

  it('detects low stock only when a threshold is set', () => {
    expect(isLowStock({ quantity: 2, minimum_stock: 5 })).toBe(true);
    expect(isLowStock({ quantity: 7, minimum_stock: 5 })).toBe(false);
    expect(isLowStock({ quantity: 0, minimum_stock: 0 })).toBe(false);
  });

  it('requires approval for adjustments and disposals', () => {
    expect(requiresApprovalByDefault('adjustment')).toBe(true);
    expect(requiresApprovalByDefault('disposal')).toBe(true);
    expect(requiresApprovalByDefault('addition')).toBe(false);
  });
});

describe('RBAC (FR-01 / FR-06)', () => {
  it('recognises inventory workflow grants from the database catalogue', () => {
    expect(isPermissionCode('inventory.request.create')).toBe(true);
    expect(isPermissionCode('inventory.audit.manage')).toBe(true);
    expect(isPermissionCode('inventory.unknown')).toBe(false);
  });

  it('uses the effective permission grants supplied for the current role', () => {
    expect(permissionGranted(['staff.view', 'task.review'], 'task.review')).toBe(true);
    expect(permissionGranted(['staff.view'], 'task.review')).toBe(false);
  });

  it('gives super admins every listed permission', () => {
    expect(roleHasPermission('super_admin', 'settings.manage')).toBe(true);
    expect(roleHasPermission('super_admin', 'audit.view')).toBe(true);
  });

  it('gives staff no approval rights', () => {
    expect(roleHasPermission('staff', 'task.review')).toBe(false);
    expect(canReviewTask('staff')).toBe(false);
  });

  it('lets staff act only on their own tasks', () => {
    expect(canActOnTask({ role: 'staff', isCreator: false, isAssignee: true })).toBe(true);
    expect(canActOnTask({ role: 'staff', isCreator: true, isAssignee: false })).toBe(true);
    expect(canActOnTask({ role: 'staff', isCreator: false, isAssignee: false })).toBe(false);
  });

  it('lets operations managers act on any task', () => {
    expect(canActOnTask({ role: 'operations_manager', isCreator: false, isAssignee: false })).toBe(true);
  });

  it('uses database-backed task grants when provided', () => {
    expect(canActOnTask({ role: 'staff', isCreator: false, isAssignee: false, permissions: ['task.update_any'] })).toBe(true);
    expect(canReviewTask('staff', ['task.review'])).toBe(true);
    expect(canReviewTask('operations_manager', [])).toBe(false);
  });

  it('grants external users no permissions', () => {
    expect(roleHasPermission('external_user', 'task.view')).toBe(false);
  });
});

describe('document workflow state machine (DMS)', () => {
  const step = (over: Partial<WorkflowStepLike>): WorkflowStepLike => ({
    kind: 'review',
    required: true,
    parallel_group: null,
    seq: 1,
    status: 'pending',
    ...over,
  });

  it('moves draft → submitted → under_review with approvals', () => {
    expect(canTransitionDocument('draft', 'submitted')).toBe(true);
    expect(canTransitionDocument('draft', 'issued')).toBe(false);
    expect(deriveDocumentStatus([step({})])).toBe('under_review');
    expect(deriveDocumentStatus([step({ status: 'approved' })])).toBe('fully_signed');
  });

  it('gates signing behind completed review steps', () => {
    const steps = [
      step({ seq: 1, kind: 'review' }),
      step({ seq: 2, kind: 'sign' }),
    ];
    expect(isStepUnlocked(steps, steps[1]!)).toBe(false);
    expect(deriveDocumentStatus(steps)).toBe('under_review');
    const reviewed = steps.map((s) => (s.seq === 1 ? { ...s, status: 'approved' as const } : s));
    expect(isStepUnlocked(reviewed, reviewed[1]!)).toBe(true);
    expect(deriveDocumentStatus(reviewed)).toBe('awaiting_signature');
  });

  it('tracks partial and full signing across parallel signers', () => {
    const steps = [
      step({ seq: 1, kind: 'approve', status: 'approved' }),
      step({ seq: 2, kind: 'sign', parallel_group: 1, status: 'signed' }),
      step({ seq: 3, kind: 'sign', parallel_group: 1 }),
    ];
    expect(isStepUnlocked(steps, steps[2]!)).toBe(true);
    expect(deriveDocumentStatus(steps)).toBe('partially_signed');
    const done = steps.map((s) => (s.seq === 3 ? { ...s, status: 'signed' as const } : s));
    expect(deriveDocumentStatus(done)).toBe('fully_signed');
  });

  it('keeps issuance as a final action after all required review and signing steps', () => {
    const steps = [
      step({ seq: 1, kind: 'review', status: 'approved' }),
      step({ seq: 2, kind: 'sign', status: 'signed' }),
      step({ seq: 3, kind: 'issue' }),
    ];

    expect(deriveDocumentStatus(steps)).toBe('fully_signed');
    expect(isStepUnlocked(steps, steps[2]!)).toBe(true);
  });

  it('allows revocation only after issuance and cancellation before issuance', () => {
    expect(canTransitionDocument('issued', 'revoked')).toBe(true);
    expect(canTransitionDocument('issued', 'superseded')).toBe(true);
    expect(canTransitionDocument('fully_signed', 'cancelled')).toBe(true);
    expect(canTransitionDocument('fully_signed', 'revoked')).toBe(false);
    expect(canTransitionDocument('revoked', 'superseded')).toBe(false);
    expect(canTransitionDocument('partially_signed', 'changes_requested')).toBe(true);
    expect(canTransitionDocument('issued', 'draft')).toBe(false);
    expect(canTransitionDocument('cancelled', 'draft')).toBe(false);
  });
});
