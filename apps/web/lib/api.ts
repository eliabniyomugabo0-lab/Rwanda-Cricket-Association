import { NextResponse, type NextRequest } from 'next/server';
import { toAppError, validationError } from '@rca/shared';
import { zodErrorDetails } from '@rca/validation';
import type { ApiResult } from '@rca/types';
import type { ZodType } from 'zod';

/**
 * Route Handler plumbing shared by every `/api` endpoint:
 *  - consistent success / error envelopes (`ApiOk` / `ApiError`);
 *  - server-side validation via Zod (client validation is never trusted);
 *  - a single place that converts thrown errors into safe responses.
 */

/** Validate untrusted input. Throws `AppError('validation_error')` on failure. */
export function parseInput<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw validationError('Please correct the highlighted fields.', zodErrorDetails(result.error));
  }
  return result.data;
}

/** Validate query-string parameters (strings) against a schema. */
export function parseQuery<T>(schema: ZodType<T>, request: NextRequest): T {
  return parseInput(schema, Object.fromEntries(request.nextUrl.searchParams.entries()));
}

/** Convert any thrown value into the standard error response. */
export function errorResponse(error: unknown): NextResponse {
  const appError = toAppError(error);
  return NextResponse.json(appError.toJSON(), { status: appError.status });
}

/** Wrap a Route Handler with the standard error envelope. */
export function apiRoute<T>(
  handler: (request: NextRequest, context?: unknown) => Promise<ApiResult<T>>,
) {
  return async (request: NextRequest, context?: unknown): Promise<NextResponse> => {
    try {
      const result = await handler(request, context);
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    } catch (error) {
      return errorResponse(error);
    }
  };
}

/** Successful response helper. */
export function ok<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json({ ok: true, data } satisfies ApiResult<T>, init);
}

/**
 * Standard list response with pagination metadata.
 * Keeps paging shape identical for every paginated endpoint.
 */
export function okList<T>(
  items: T[],
  page: number,
  pageSize: number,
  total: number,
): NextResponse {
  return NextResponse.json({
    ok: true,
    data: {
      items,
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  });
}

/** Require JSON body content type — rejects accidental form posts. */
export async function readJson(request: NextRequest): Promise<unknown> {
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    return {};
  }
  try {
    return await request.json();
  } catch {
    return {};
  }
}
