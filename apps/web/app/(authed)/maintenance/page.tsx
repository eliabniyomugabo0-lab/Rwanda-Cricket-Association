import { Plus, Wrench } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/feedback';
import { hasPermission, requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import {
  MAINTENANCE_PRIORITIES,
  MAINTENANCE_STATUSES,
  type MaintenancePriority,
  type MaintenanceStatus,
} from '@rca/types';
import {
  MaintenanceDirectory,
  type MaintenanceRow,
} from './maintenance-directory';
import type { FacilityOption, StaffOption } from './maintenance-form';

export const metadata = { title: 'Maintenance' };

const PAGE_SIZE = 20;
const OPTION_SCAN_LIMIT = 500;

/** Drop hand-edited values that would trip the database CHECK constraints. */
function firstValid<T extends string>(raw: string | undefined, allowed: readonly T[]): T | undefined {
  if (!raw) return undefined;
  const value = raw.split(',')[0]?.trim();
  return allowed.includes(value as T) ? (value as T) : undefined;
}

export default async function MaintenancePage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    page?: string;
    status?: string;
    priority?: string;
    facilityId?: string;
    new?: string;
  }>;
}) {
  const user = await requireUser();
  const params = await searchParams;

  const canView = hasPermission(user.profile, 'facility.view');
  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader title="Maintenance" />
        <EmptyState
          title="You do not have access to maintenance requests"
          description="Contact an administrator if you believe this is incorrect."
        />
      </div>
    );
  }

  const page = Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1);
  const search = (params.q ?? '').trim();
  const status = firstValid<MaintenanceStatus>(params.status, MAINTENANCE_STATUSES);
  const priority = firstValid<MaintenancePriority>(params.priority, MAINTENANCE_PRIORITIES);
  const facilityId = (params.facilityId ?? '').trim();

  const canReport = hasPermission(user.profile, 'maintenance.report');
  const canManage = hasPermission(user.profile, 'maintenance.manage');
  const dialogRequested = params.new === '1';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Maintenance"
        description="Reported issues across association facilities, from report to resolution."
        actions={
          canReport ? (
            <Link href="/maintenance?new=1">
              <Button>
                <Plus className="h-4 w-4" aria-hidden />
                Report issue
              </Button>
            </Link>
          ) : undefined
        }
      />

      <Card>
        <CardContent className="p-0">
          <MaintenanceList
            page={page}
            search={search}
            status={status}
            priority={priority}
            facilityId={facilityId}
            canReport={canReport}
            canManage={canManage}
            dialogRequested={dialogRequested}
          />
        </CardContent>
      </Card>
    </div>
  );
}

async function MaintenanceList({
  page,
  search,
  status,
  priority,
  facilityId,
  canReport,
  canManage,
  dialogRequested,
}: {
  page: number;
  search: string;
  status?: MaintenanceStatus;
  priority?: MaintenancePriority;
  facilityId: string;
  canReport: boolean;
  canManage: boolean;
  dialogRequested: boolean;
}) {
  const supabase = await createClient();

  const [{ data: facilityRows, error: facilityError }, { data: staffRows }] = await Promise.all([
    supabase
      .from('facilities')
      .select('id, name')
      .order('name', { ascending: true })
      .limit(OPTION_SCAN_LIMIT),
    canManage || dialogRequested
      ? supabase
          .from('profiles')
          .select('id, first_name, last_name')
          .eq('status', 'active')
          .order('first_name', { ascending: true })
          .limit(OPTION_SCAN_LIMIT)
      : Promise.resolve({ data: [] }),
  ]);

  const facilities: FacilityOption[] = ((facilityRows ?? []) as FacilityOption[]) ?? [];
  const staff: StaffOption[] = ((staffRows ?? []) as { id: string; first_name: string; last_name: string }[]).map(
    (row) => ({ id: row.id, label: `${row.first_name} ${row.last_name}` }),
  );

  let query = supabase
    .from('maintenance_requests')
    .select(
      `id, reference, title, status, priority, scheduled_date, created_at,
       facility:facilities(id, name),
       reporter:profiles!maintenance_requests_reported_by_fkey(first_name, last_name),
       assignee:profiles!maintenance_requests_assigned_to_fkey(first_name, last_name)`,
      { count: 'exact' },
    );

  if (facilityError) {
    return (
      <div className="p-6">
        <ErrorState title="Could not load facilities" description={facilityError.message} />
      </div>
    );
  }

  if (search) {
    const pattern = `%${search.replace(/[%_,().]/g, ' ')}%`;
    query = query.or(`title.ilike.${pattern},reference.ilike.${pattern}`);
  }
  if (status) query = query.eq('status', status);
  if (priority) query = query.eq('priority', priority);
  if (facilityId) query = query.eq('facility_id', facilityId);

  const { data, count, error } = await query
    .order('created_at', { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  if (error) {
    return (
      <div className="p-6">
        <ErrorState title="Could not load maintenance requests" description={error.message} />
      </div>
    );
  }

  const rows = (data ?? []) as unknown as MaintenanceRow[];
  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilters = Boolean(search) || Boolean(status) || Boolean(priority) || Boolean(facilityId);

  if (rows.length === 0 && !dialogRequested) {
    return (
      <div className="p-6">
        <EmptyState
          icon={<Wrench className="h-8 w-8" />}
          title={hasFilters ? 'No requests match your filters' : 'No maintenance requests yet'}
          description={
            hasFilters
              ? 'Try a different status, priority or facility.'
              : 'Report the first issue to start tracking facility upkeep.'
          }
          action={
            canReport ? (
              <Link href="/maintenance?new=1">
                <Button>
                  <Plus className="h-4 w-4" aria-hidden />
                  Report issue
                </Button>
              </Link>
            ) : undefined
          }
        />
      </div>
    );
  }

  return (
    <MaintenanceDirectory
      rows={rows}
      facilities={facilities}
      staff={staff}
      page={page}
      totalPages={totalPages}
      total={total}
      pageSize={PAGE_SIZE}
      search={search}
      status={status}
      priority={priority}
      facilityId={facilityId}
      canReport={canReport}
      canManage={canManage}
    />
  );
}
