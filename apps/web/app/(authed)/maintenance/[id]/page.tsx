import { notFound } from 'next/navigation';
import { ArrowLeft, Building2 } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/shared/page-header';
import {
  MaintenancePriorityBadge,
  MaintenanceStatusBadge,
} from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { hasPermission, requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { formatDate, formatDateTime, formatMaintenanceReference } from '@rca/shared';
import { MaintenanceUpdateForm, type StaffOption } from './update-form';

export const metadata = { title: 'Maintenance request' };

const OPTION_SCAN_LIMIT = 500;

interface MaintenanceDetail {
  id: string;
  reference: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  assigned_to: string | null;
  scheduled_date: string | null;
  completed_at: string | null;
  resolution_notes: string | null;
  created_at: string;
  facility: { id: string; name: string } | null;
  reporter: { first_name: string; last_name: string; email: string } | null;
  assignee: { first_name: string; last_name: string } | null;
}

export default async function MaintenanceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireUser();

  if (!hasPermission(user.profile, 'facility.view')) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Maintenance request"
          breadcrumb={[{ label: 'Maintenance', href: '/maintenance' }]}
        />
        <EmptyState title="You do not have access to maintenance requests" />
      </div>
    );
  }

  const supabase = await createClient();

  const { data: request } = await supabase
    .from('maintenance_requests')
    .select(
      `id, reference, title, description, status, priority, assigned_to, scheduled_date,
       completed_at, resolution_notes, created_at,
       facility:facilities(id, name),
       reporter:profiles!maintenance_requests_reported_by_fkey(first_name, last_name, email),
       assignee:profiles!maintenance_requests_assigned_to_fkey(first_name, last_name)`,
    )
    .eq('id', id)
    .maybeSingle<MaintenanceDetail>();

  if (!request) notFound();

  const canManage = hasPermission(user.profile, 'maintenance.manage');

  let staff: StaffOption[] = [];
  if (canManage) {
    const { data: staffRows } = await supabase
      .from('profiles')
      .select('id, first_name, last_name')
      .eq('status', 'active')
      .order('first_name', { ascending: true })
      .limit(OPTION_SCAN_LIMIT);

    staff = ((staffRows ?? []) as { id: string; first_name: string; last_name: string }[]).map(
      (row) => ({ id: row.id, label: `${row.first_name} ${row.last_name}` }),
    );
  }

  const facts: Array<{ label: string; value: React.ReactNode }> = [
    {
      label: 'Facility',
      value: request.facility ? (
        <Link
          href={`/facilities?q=${encodeURIComponent(request.facility.name)}`}
          className="text-primary hover:underline"
        >
          {request.facility.name}
        </Link>
      ) : (
        'General issue'
      ),
    },
    {
      label: 'Reported by',
      value: request.reporter
        ? `${request.reporter.first_name} ${request.reporter.last_name}`
        : '—',
    },
    {
      label: 'Assigned to',
      value: request.assignee
        ? `${request.assignee.first_name} ${request.assignee.last_name}`
        : 'Unassigned',
    },
    { label: 'Reported at', value: formatDateTime(request.created_at) },
    {
      label: 'Scheduled',
      value: request.scheduled_date ? formatDate(request.scheduled_date) : '—',
    },
    {
      label: 'Completed',
      value: request.completed_at ? formatDateTime(request.completed_at) : '—',
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={request.title}
        description={request.reference}
        breadcrumb={[{ label: 'Maintenance', href: '/maintenance' }, { label: request.reference }]}
        actions={
          <Link href="/maintenance">
            <Button variant="outline">
              <ArrowLeft className="h-4 w-4" aria-hidden />
              Back to list
            </Button>
          </Link>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <MaintenanceStatusBadge status={request.status as never} />
        <MaintenancePriorityBadge priority={request.priority as never} />
        {request.status === 'completed' && request.completed_at && (
          <span className="text-sm text-muted-foreground">
            Completed {formatDateTime(request.completed_at)}
          </span>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Facts + description */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Request details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="space-y-3 text-sm">
                {facts.map((fact) => (
                  <div key={fact.label} className="flex items-start justify-between gap-3">
                    <dt className="text-muted-foreground">{fact.label}</dt>
                    <dd className="text-right font-medium">{fact.value}</dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Description</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                {request.description || 'No description was provided.'}
              </p>
            </CardContent>
          </Card>

          {request.resolution_notes && (
            <Card>
              <CardHeader>
                <CardTitle>Resolution</CardTitle>
                <CardDescription>How the issue was fixed</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">{request.resolution_notes}</p>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Update panel */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-4 w-4" aria-hidden />
              {canManage ? 'Update request' : 'Progress'}
            </CardTitle>
            <CardDescription>
              {canManage
                ? 'Change status, priority, assignment and schedule.'
                : 'Only maintenance managers can change a request.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {canManage ? (
              <MaintenanceUpdateForm request={request} staff={staff} />
            ) : (
              <p className="text-sm text-muted-foreground">
                Current status:{' '}
                <span className="font-medium">
                  {request.status.replace('_', ' ').replace(/^./, (char) => char.toUpperCase())}
                </span>
                . A manager will update this request as work progresses.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
