import { PageHeader } from '@/components/shared/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { StatSkeleton, TableSkeleton } from '@/components/ui/feedback';

/** Route-level skeleton — placeholders mirror the figures + table layout. */
export default function ReportsLoading() {
  return (
    <div className="space-y-6">
      <PageHeader title="Reports" description="Summary figures for the association, scoped by a date range." />
      <StatSkeleton />
      <Card>
        <CardContent className="p-0">
          <TableSkeleton rows={8} columns={5} />
        </CardContent>
      </Card>
    </div>
  );
}
