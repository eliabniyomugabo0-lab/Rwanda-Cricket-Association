import { PageHeader } from '@/components/shared/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { TableSkeleton } from '@/components/ui/feedback';

/** Route-level skeleton — keeps the header stable while the list streams in. */
export default function AnnouncementsLoading() {
  return (
    <div className="space-y-6">
      <PageHeader title="Announcements" description="Messages published to everyone, or to a single department." />
      <Card>
        <CardContent className="p-0">
          <TableSkeleton rows={6} columns={5} />
        </CardContent>
      </Card>
    </div>
  );
}
