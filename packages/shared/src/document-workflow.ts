import type {
  DocumentStatus,
  DocumentStepStatus,
  WorkflowStepKind,
} from '@rca/types';

/**
 * Pure document-workflow state machine (DMS). Server actions use these
 * helpers to gate step actions and recompute document status; the same
 * rules are unit-tested here and mirrored by RLS/trigger enforcement.
 * See docs/staff-document-management-design.md §3.
 */

export interface WorkflowStepLike {
  kind: WorkflowStepKind;
  required: boolean;
  parallel_group: number | null;
  seq: number;
  status: DocumentStepStatus;
}

/** Allowed document status transitions. */
export const DOCUMENT_TRANSITIONS: Record<DocumentStatus, readonly DocumentStatus[]> = {
  draft: ['submitted', 'cancelled'],
  submitted: ['under_review', 'changes_requested', 'rejected', 'cancelled'],
  under_review: [
    'changes_requested',
    'rejected',
    'awaiting_signature',
    'partially_signed',
    'fully_signed',
    'cancelled',
  ],
  changes_requested: ['submitted', 'cancelled'],
  rejected: ['submitted', 'cancelled'],
  awaiting_signature: [
    'partially_signed',
    'fully_signed',
    'changes_requested',
    'rejected',
    'cancelled',
  ],
  partially_signed: [
    'partially_signed',
    'fully_signed',
    'changes_requested',
    'rejected',
    'cancelled',
  ],
  fully_signed: ['issued', 'cancelled'],
  issued: ['revoked', 'superseded'],
  cancelled: [],
  revoked: [],
  superseded: [],
};

export function canTransitionDocument(from: DocumentStatus, to: DocumentStatus): boolean {
  return DOCUMENT_TRANSITIONS[from].includes(to);
}

const COMPLETE_STATUSES: readonly DocumentStepStatus[] = ['approved', 'signed', 'skipped'];

/** A step is complete when it has been approved, signed, or skipped. */
export function isStepComplete(step: WorkflowStepLike): boolean {
  return COMPLETE_STATUSES.includes(step.status);
}

/**
 * A step is actionable when every *required* earlier step is complete.
 * Steps sharing a non-null `parallel_group` unlock together; sequential
 * steps (null group) unlock in `seq` order.
 */
export function isStepUnlocked(steps: readonly WorkflowStepLike[], step: WorkflowStepLike): boolean {
  return steps.every((other) => {
    if (other === step || !other.required || isStepComplete(other)) return true;
    if (
      step.parallel_group !== null &&
      other.parallel_group === step.parallel_group
    ) {
      return true;
    }
    // Earlier sequential steps (and earlier parallel groups) block.
    if (other.seq < step.seq) {
      if (
        step.parallel_group !== null &&
        other.parallel_group !== null &&
        other.parallel_group < step.parallel_group
      ) {
        return false;
      }
      if (other.parallel_group === null || step.parallel_group === null) {
        return false;
      }
      return !(other.parallel_group < step.parallel_group);
    }
    return true;
  });
}

/**
 * Recompute the document status from its (snapshotted) steps after an
 * action. Rejected/changes-requested outcomes are set explicitly by the
 * acting action; this helper covers the forward flow.
 */
export function deriveDocumentStatus(steps: readonly WorkflowStepLike[]): DocumentStatus {
  if (steps.length === 0) return 'submitted';

  const required = steps.filter((s) => s.required && s.kind !== 'issue');
  const signSteps = required.filter((s) => s.kind === 'sign');
  const allRequiredComplete = required.every(isStepComplete);

  if (signSteps.length === 0) {
    return allRequiredComplete ? 'fully_signed' : 'under_review';
  }

  const signedCount = signSteps.filter((s) => s.status === 'signed').length;
  if (signedCount === signSteps.length) {
    return allRequiredComplete ? 'fully_signed' : 'under_review';
  }
  if (signedCount > 0) return 'partially_signed';

  const nonSignRequired = required.filter((s) => s.kind !== 'sign');
  return nonSignRequired.every(isStepComplete) ? 'awaiting_signature' : 'under_review';
}
