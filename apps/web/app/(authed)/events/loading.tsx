import { PageHeader } from '@/components/shared/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { TableSkeleton } from '@/components/ui/feedback';

/** Route-level skeleton — keeps the header stable while the list streams in. */
export default function EventsLoading() {
  return (
    <div className="space-y-6">
      <PageHeader title="Events" description="Fixtures, tournaments and association gatherings across the season." />
      <Card>
        <CardContent className="p-0">
          <TableSkeleton rows={6} columns={6} />
        </CardContent>
      </Card>
    </div>
  );
}
