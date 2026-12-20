import { PageHeader } from '@/components/shared/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { TableSkeleton } from '@/components/ui/feedback';

/** Route-level skeleton for the audit trail viewer. */
export default function AuditLogLoading() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit log"
        description="Who changed what, and when."
        breadcrumb={[{ label: 'Settings', href: '/settings' }, { label: 'Audit log' }]}
      />
      <Card>
        <CardContent className="p-0">
          <TableSkeleton rows={8} columns={6} />
        </CardContent>
      </Card>
    </div>
  );
}
