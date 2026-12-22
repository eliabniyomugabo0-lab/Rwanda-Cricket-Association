import { Download, FileBarChart } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { hasPermission, requirePagePermission } from '@/lib/auth';
import { toAppError } from '@rca/shared';
import { REPORT_MODULES, type ReportModule } from '@rca/types';
import { reportQuerySchema } from '@rca/validation';
import { buildReport, type ReportTable } from './report-data';

export const metadata = { title: 'Reports' };

/** Columns that read better in the primary (non-muted) style. */
const EMPHASISED_COLUMNS = new Set(['Name', 'Title', 'Item', 'Department']);

/**
 * Module names come from the `REPORT_MODULES` enum, which has no label map —
 * derive the heading instead of hardcoding a second copy of the vocabulary.
 * `stock_movements` → `Stock movements`.
 */
function moduleLabel(module: ReportModule): string {
  const words = module.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Figures + summary table for the selected module. */
function ReportBody({
  report,
  module,
  from,
  to,
}: {
  report: ReportTable;
  module: ReportModule;
  from?: string;
  to?: string;
}) {
  // Bound to `const`s so narrowing survives the render callbacks below.
  const { columns, rows, aggregates, truncated } = report;

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {aggregates.map((figure) => (
          <div key={figure.label} className="rounded-lg border border-border bg-surface p-4 shadow-sm">
            <p className="text-sm text-muted-foreground">{figure.label}</p>
            <p className="mt-2 text-2xl font-semibold">{figure.value}</p>
          </div>
        ))}
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle>{moduleLabel(module)}</CardTitle>
            <CardDescription>
              {from || to ? `${from ? `From ${from}` : 'All time'}${to ? ` to ${to}` : ''}` : 'All available records'}
            </CardDescription>
          </div>
          {truncated && <Badge variant="warning">First rows only</Badge>}
        </CardHeader>
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<FileBarChart className="h-8 w-8" />}
                title="No records in this range"
                description="Widen the date range or pick another module."
              />
            </div>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    {columns.map((column) => (
                      <TableHead key={column}>{column}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row, index) => (
                    <TableRow key={`${module}-${index}`}>
                      {row.map((cell, cellIndex) => {
                        const column = columns[cellIndex] ?? '';
                        return (
                          <TableCell
                            key={column || String(cellIndex)}
                            className={EMPHASISED_COLUMNS.has(column) ? 'font-medium' : 'text-muted-foreground'}
                          >
                            {cell}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">
                {truncated
                  ? `Showing the first ${rows.length} matching records; totals above cover the full range.`
                  : 'Totals are computed by the database over the full range.'}
              </p>
            </>
          )}
        </CardContent>
      </Card>
    </>
  );
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ module?: string; from?: string; to?: string }>;
}) {
  const user = await requirePagePermission('report.view');
  const params = await searchParams;

  if (!hasPermission(user.profile, 'report.view')) {
    return (
      <div className="space-y-6">
        <PageHeader title="Reports" />
        <EmptyState
          title="You do not have access to reports"
          description="Contact an administrator if you believe this is incorrect."
        />
      </div>
    );
  }

  // HTML date inputs submit an empty string when cleared — drop those before
  // validation so an empty range means "no filter", not an error.
  const from = (params.from ?? '').trim() || undefined;
  const to = (params.to ?? '').trim() || undefined;

  const parsed = reportQuerySchema.safeParse({
    module: params.module ?? 'staff',
    format: 'json',
    from,
    to,
  });

  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? 'The selected date range is not valid.';
    return (
      <div className="space-y-6">
        <PageHeader title="Reports" />
        <ErrorState title="Invalid report parameters" description={message} />
        <div className="flex justify-center">
          <Link href="/reports">
            <Button variant="outline" size="sm">
              Reset report
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  const module = parsed.data.module;
  const canExport = hasPermission(user.profile, 'report.export');
  const canViewActivity = hasPermission(user.profile, 'audit.view');

  let report: ReportTable | null = null;
  let loadError: string | null = null;
  const restricted = module === 'activity' && !canViewActivity;

  if (!restricted) {
    try {
      report = await buildReport({ module, from, to });
    } catch (error) {
      loadError = toAppError(error).message;
    }
  }

  const rangeParams = new URLSearchParams();
  if (from) rangeParams.set('from', from);
  if (to) rangeParams.set('to', to);

  const moduleHref = (value: ReportModule) => {
    const search = new URLSearchParams(rangeParams);
    search.set('module', value);
    return `/reports?${search.toString()}`;
  };

  const exportSearch = new URLSearchParams(rangeParams);
  exportSearch.set('module', module);
  exportSearch.set('format', 'csv');
  const exportHref = `/reports/export?${exportSearch.toString()}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        description="Summary figures for the association, scoped by a date range."
        actions={
          canExport ? (
            <ButtonLink href={exportHref} variant="outline">
              <Download className="h-4 w-4" aria-hidden />
              Export CSV
            </ButtonLink>
          ) : undefined
        }
      />

      {/* Module chooser */}
      <div className="flex flex-wrap gap-2" aria-label="Report modules">
        {REPORT_MODULES.map((value) => (
          <Link key={value} href={moduleHref(value)} className="focus-ring rounded">
            <Badge variant={value === module ? 'default' : 'outline'}>{moduleLabel(value)}</Badge>
          </Link>
        ))}
      </div>

      {/* Date range — a plain GET form so it works without client JavaScript. */}
      <Card>
        <CardContent className="pt-5">
          <form method="get" className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="module" value={module} />
            <Field id="from" label="From">
              <Input id="from" type="date" name="from" defaultValue={from ?? ''} />
            </Field>
            <Field id="to" label="To">
              <Input id="to" type="date" name="to" defaultValue={to ?? ''} />
            </Field>
            <Button type="submit" variant="outline" size="sm">
              Apply range
            </Button>
            {(from || to) && (
              <Link href={`/reports?module=${module}`}>
                <Button variant="ghost" size="sm">
                  Clear
                </Button>
              </Link>
            )}
          </form>
        </CardContent>
      </Card>

      {restricted ? (
        <EmptyState
          title="The activity report requires the audit.view permission"
          description="Ask an administrator if you need access to the audit trail."
        />
      ) : loadError ? (
        <ErrorState title="Could not build the report" description={loadError} />
      ) : report ? (
        <ReportBody report={report} module={module} from={from} to={to} />
      ) : null}

      {/* Export availability note */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-4">
        <p className="max-w-2xl text-sm text-muted-foreground">
          {canExport
            ? 'CSV export uses the same module and date range shown above, and only contains records you are already allowed to see.'
            : 'CSV export (report.export) is available to authorised users — ask an administrator if you need it.'}
        </p>
        {canExport && (
          <ButtonLink href={exportHref} variant="outline" size="sm">
            <Download className="h-4 w-4" aria-hidden />
            Download CSV
          </ButtonLink>
        )}
      </div>
    </div>
  );
}
