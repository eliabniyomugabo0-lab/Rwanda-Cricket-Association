import { NextResponse, type NextRequest } from 'next/server';
import { badRequest } from '@rca/shared';
import { errorResponse, parseQuery } from '@/lib/api';
import { requirePermission } from '@/lib/auth';
import { exportRequestSchema } from '@rca/validation';
import { EXPORT_LIMIT, buildReport, toCsv } from '../report-data';

/**
 * CSV export for reports (FR-08).
 *
 * `apiRoute` always answers with the JSON envelope, which is wrong for a file
 * download, so its `parseQuery` / `errorResponse` helpers are reused directly:
 * invalid query strings and missing permissions still produce the standard
 * `ApiError` body and status code.
 *
 * Reads go through the cookie-authenticated, RLS-protected client built by
 * `buildReport`. The service-role key is never used here — an export can only
 * contain rows the caller is already allowed to see.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    // Authorise before touching the data or validating the query string, so
    // an unauthorised caller learns nothing about the parameter contract.
    await requirePermission('report.export');

    const query = parseQuery(exportRequestSchema, request);
    if (query.format !== 'csv') {
      throw badRequest('Only CSV export is supported for this report.');
    }

    const report = await buildReport({
      module: query.module,
      from: query.from,
      to: query.to,
      limit: EXPORT_LIMIT,
    });

    const filename = [
      'rca',
      query.module,
      query.from ?? 'all',
      query.to ?? 'all',
    ].join('-').replace(/[^\w.-]+/g, '_') + '.csv';

    return new NextResponse(toCsv(report), {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
