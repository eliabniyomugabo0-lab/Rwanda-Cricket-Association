/**
 * Consistent error handling.
 *
 * Server handlers throw `AppError`; a single Express/Next wrapper converts it
 * to the `ApiError` envelope defined in `@rca/types`.
 */

import type { ApiErrorCode } from '@rca/types';

export class AppError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly details?: Record<string, string[]>;

  constructor(
    code: ApiErrorCode,
    message: string,
    options?: { details?: Record<string, string[]>; cause?: unknown },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'AppError';
    this.code = code;
    this.status = STATUS_BY_CODE[code];
    this.details = options?.details;
  }

  toJSON() {
    return {
      ok: false as const,
      error: {
        code: this.code,
        message: this.message,
        ...(this.details ? { details: this.details } : {}),
      },
    };
  }
}

const STATUS_BY_CODE: Record<ApiErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  validation_error: 422,
  rate_limited: 429,
  internal_error: 500,
};

export const badRequest = (message: string, details?: Record<string, string[]>) =>
  new AppError('bad_request', message, { details });

export const unauthorized = (message = 'You must sign in to continue.') =>
  new AppError('unauthorized', message);

export const forbidden = (message = 'You do not have permission to perform this action.') =>
  new AppError('forbidden', message);

export const notFound = (message = 'The requested resource was not found.') =>
  new AppError('not_found', message);

export const conflict = (message: string, details?: Record<string, string[]>) =>
  new AppError('conflict', message, { details });

export const validationError = (message: string, details?: Record<string, string[]>) =>
  new AppError('validation_error', message, { details });

export const internalError = (message = 'Something went wrong. Please try again.') =>
  new AppError('internal_error', message);

/** Normalise any thrown value into an `AppError` (never leak internals). */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  // Supabase/Postgres unique-violation
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = String((error as { code: unknown }).code);
    if (code === '23505') return conflict('That value is already in use.');
    if (code === '23503') return badRequest('A related record does not exist.');
    if (code === '42501') return forbidden();
  }
  return internalError();
}
