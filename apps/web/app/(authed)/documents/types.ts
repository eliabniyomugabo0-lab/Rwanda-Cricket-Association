import type { Document, DocumentStatus } from '@rca/types';

/** Document row with joined display names (list/detail pages). */
export type DocumentListRow = Document & {
  category: { display_name: string; is_confidential: boolean } | null;
  department: { name: string } | null;
};

export const STATUS_VARIANT: Record<
  DocumentStatus,
  'success' | 'secondary' | 'outline' | 'warning' | 'danger' | 'info'
> = {
  draft: 'outline',
  submitted: 'info',
  under_review: 'info',
  changes_requested: 'warning',
  rejected: 'danger',
  awaiting_signature: 'warning',
  partially_signed: 'warning',
  fully_signed: 'success',
  issued: 'success',
  cancelled: 'outline',
  revoked: 'danger',
  superseded: 'outline',
};

export const humanize = (value: string) =>
  value.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
