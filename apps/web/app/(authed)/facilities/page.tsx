import { Building2, Plus } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/feedback';
import { hasPermission, requirePagePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import {
  FACILITY_CONDITIONS,
  FACILITY_STATUSES,
  FACILITY_TYPES,
  type FacilityCondition,
  type FacilityStatus,
  type FacilityType,
} from '@rca/types';
import { OPEN_MAINTENANCE_STATUSES } from '@rca/shared';
import { FacilityDirectory, type FacilityRow } from './facility-directory';

export const metadata = { title: 'Facilities' };

const PAGE_SIZE = 20;

/** Guard against hand-edited URLs smuggling values past the CHECK constraints. */
function firstValid<T extends string>(raw: string | undefined, allowed: readonly T[]): T | undefined {
  if (!raw) return undefined;
  const value = raw.split(',')[0]?.trim();
  return allowed.includes(value as T) ? (value as T) : undefined;
}

export default async function FacilitiesPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    page?: string;
    type?: string;
    condition?: string;
    status?: string;
    new?: string;
  }>;
}) {
  const user = await requirePagePermission('facility.view');
  const params = await searchParams;

  const canView = hasPermission(user.profile, 'facility.view');
  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader title="Facilities" />
        <EmptyState
          title="You do not have access to the facilities register"
          description="Contact an administrator if you believe this is incorrect."
        />
      </div>
    );
  }

  const page = Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1);
  const search = (params.q ?? '').trim();
  const type = firstValid<FacilityType>(params.type, FACILITY_TYPES);
  const condition = firstValid<FacilityCondition>(params.condition, FACILITY_CONDITIONS);
  const status = firstValid<FacilityStatus>(params.status, FACILITY_STATUSES);
  const canManage = hasPermission(user.profile, 'facility.manage');

  // Keep the create dialog mounted while a deep link asks for it.
  const dialogRequested = params.new === '1';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Facilities"
        description="Every ground, pavilion and structure the association looks after."
        actions={
          <>
            <Link href="/maintenance">
              <Button variant="outline">Maintenance requests</Button>
            </Link>
            {canManage ? (
              <Link href="/facilities?new=1">
                <Button>
                  <Plus className="h-4 w-4" aria-hidden />
                  New facility
                </Button>
              </Link>
            ) : null}
          </>
        }
      />

      <Card>
        <CardContent className="p-0">
          <FacilityList
            page={page}
            search={search}
            type={type}
            condition={condition}
            status={status}
            canManage={canManage}
            dialogRequested={dialogRequested}
          />
        </CardContent>
      </Card>
    </div>
  );
}

async function FacilityList({
  page,
  search,
  type,
  condition,
  status,
  canManage,
  dialogRequested,
}: {
  page: number;
  search: string;
  type?: FacilityType;
  condition?: FacilityCondition;
  status?: FacilityStatus;
  canManage: boolean;
  dialogRequested: boolean;
}) {
  const supabase = await createClient();

  let query = supabase.from('facilities').select('*', { count: 'exact' });

  if (search) {
    // PostgREST cannot ILIKE across several columns in one filter, so an
    // `or` chain is used with grammar-breaking characters stripped first.
    const pattern = `%${search.replace(/[%_,().]/g, ' ')}%`;
    query = query.or(`name.ilike.${pattern},location.ilike.${pattern}`);
  }
  if (type) query = query.eq('type', type);
  if (condition) query = query.eq('condition', condition);
  if (status) query = query.eq('status', status);

  const { data, count, error } = await query
    .order('name', { ascending: true })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  if (error) {
    return (
      <div className="p-6">
        <ErrorState title="Could not load facilities" description={error.message} />
      </div>
    );
  }

  const facilities = (data ?? []) as FacilityRow[];

  // Open maintenance counts are derived for the visible page only — a
  // per-row aggregate would need an RPC the schema does not define.
  const openCounts: Record<string, number> = {};
  if (facilities.length > 0) {
    const { data: maintenanceRows } = await supabase
      .from('maintenance_requests')
      .select('facility_id')
      .in('facility_id', facilities.map((row) => row.id))
      .in('status', [...OPEN_MAINTENANCE_STATUSES]);

    for (const row of maintenanceRows ?? []) {
      const facilityId = (row as { facility_id: string | null }).facility_id;
      if (facilityId) openCounts[facilityId] = (openCounts[facilityId] ?? 0) + 1;
    }
  }

  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilters = Boolean(search) || Boolean(type) || Boolean(condition) || Boolean(status);

  if (facilities.length === 0 && !dialogRequested) {
    return (
      <div className="p-6">
        <EmptyState
          icon={<Building2 className="h-8 w-8" />}
          title={hasFilters ? 'No facilities match your filters' : 'No facilities yet'}
          description={
            hasFilters
              ? 'Try a different name, type or status.'
              : 'Register the association’s grounds and buildings to track their condition.'
          }
          action={
            canManage ? (
              <Link href="/facilities?new=1">
                <Button>
                  <Plus className="h-4 w-4" aria-hidden />
                  New facility
                </Button>
              </Link>
            ) : undefined
          }
        />
      </div>
    );
  }

  return (
    <FacilityDirectory
      facilities={facilities}
      openCounts={openCounts}
      page={page}
      totalPages={totalPages}
      total={total}
      pageSize={PAGE_SIZE}
      search={search}
      type={type}
      condition={condition}
      status={status}
      canManage={canManage}
    />
  );
}
