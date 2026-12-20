/**
 * RCA Management System — API contracts.
 *
 * Shared envelope shapes used by Next.js Route Handlers and consumed by both
 * the web dashboard and the mobile app. Keeping these in one place prevents
 * the two clients from drifting apart (see architectural principle:
 * "Do not duplicate important business rules").
 */

/** Standard success envelope for mutations and simple reads. */
export interface ApiOk<T = undefined> {
  ok: true;
  data: T;
}

/** Standard failure envelope. `code` is machine-readable; `message` is safe to display. */
export interface ApiError {
  ok: false;
  error: {
    code: ApiErrorCode;
    message: string;
    /** Field-level validation errors, keyed by input path. */
    details?: Record<string, string[]>;
    /** Correlation id for support / audit lookup. */
    requestId?: string;
  };
}

export type ApiResult<T = undefined> = ApiOk<T> | ApiError;

export const API_ERROR_CODES = [
  'bad_request',
  'unauthorized',
  'forbidden',
  'not_found',
  'conflict',
  'validation_error',
  'rate_limited',
  'internal_error',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/* ------------------------------------------------------------------ */
/* Request payloads                                                     */
/* ------------------------------------------------------------------ */

export interface ListQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  sort?: string;
  order?: 'asc' | 'desc';
}

export interface DateRangeQuery {
  from?: string;
  to?: string;
}

/** Common filter set for task listings. */
export interface TaskListQuery extends ListQuery {
  status?: string[];
  priority?: string[];
  departmentId?: string;
  assigneeId?: string;
  overdue?: boolean;
}

export interface InventoryListQuery extends ListQuery {
  categoryId?: string;
  lowStock?: boolean;
  condition?: string[];
}

/** Cursor-free pagination metadata returned alongside list payloads. */
export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}
