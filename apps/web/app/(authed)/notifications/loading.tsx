import { PageHeader } from '@/components/shared/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { TableSkeleton } from '@/components/ui/feedback';

/** Route-level skeleton — keeps the header stable while the inbox streams in. */
export default function NotificationsLoading() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description="Everything assigned to you, plus announcements and system alerts."
      />
      <Card>
        <CardContent className="p-0">
          <TableSkeleton rows={8} columns={3} />
        </CardContent>
      </Card>
    </div>
  );
}
