'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useState } from 'react';
import { Pagination } from '@/components/shared/pagination';
import { SearchInput } from '@/components/shared/search-input';
import {
  MaintenancePriorityBadge,
  MaintenanceStatusBadge,
} from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDate } from '@rca/shared';
import {
  MAINTENANCE_PRIORITIES,
  MAINTENANCE_STATUSES,
} from '@rca/types';
import {
  MAINTENANCE_PRIORITY_LABELS,
  MAINTENANCE_STATUS_LABELS,
} from '@rca/shared';
import { MaintenanceForm, type FacilityOption, type StaffOption } from './maintenance-form';

export interface MaintenanceRow {
  id: string;
  reference: string;
  title: string;
  status: string;
  priority: string;
  scheduled_date: string | null;
  created_at: string;
  facility: { id: string; name: string } | null;
  reporter: { first_name: string; last_name: string } | null;
  assignee: { first_name: string; last_name: string } | null;
}

/** Client half: search, filters, paging and the report dialog. */
export function MaintenanceDirectory({
  rows,
  facilities,
  staff,
  page,
  totalPages,
  total,
  pageSize,
  search,
  status,
  priority,
  facilityId,
  canReport,
  canManage,
}: {
  rows: MaintenanceRow[];
  facilities: FacilityOption[];
  staff: StaffOption[];
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  search: string;
  status?: string;
  priority?: string;
  facilityId: string;
  canReport: boolean;
  canManage: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [createOpen, setCreateOpen] = useState(false);

  const navigate = useCallback(
    (updates: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === '') next.delete(key);
        else next.set(key, value);
      }
      router.push(`/maintenance?${next.toString()}`);
    },
    [router, searchParams],
  );

  const createRequested = searchParams.get('new') === '1';
  const selectedFacilityName = facilities.find((facility) => facility.id === facilityId)?.name;

  return (
    <>
      <div className="flex flex-col gap-3 border-b border-border p-4 xl:flex-row xl:items-center xl:justify-between">
        <SearchInput
          value={search}
          onChange={(value) => navigate({ q: value || null, page: null })}
          placeholder="Search title or reference…"
          label="Search maintenance"
        />

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by status"
            value={status ?? ''}
            onChange={(event) => navigate({ status: event.target.value || null, page: null })}
            className="focus-ring h-9 rounded-md border border-border bg-background px-2 text-sm"
          >
            <option value="">All statuses</option>
            {MAINTENANCE_STATUSES.map((value) => (
              <option key={value} value={value}>
                {MAINTENANCE_STATUS_LABELS[value]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by priority"
            value={priority ?? ''}
            onChange={(event) => navigate({ priority: event.target.value || null, page: null })}
            className="focus-ring h-9 rounded-md border border-border bg-background px-2 text-sm"
          >
            <option value="">All priorities</option>
            {MAINTENANCE_PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {MAINTENANCE_PRIORITY_LABELS[value]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by facility"
            value={facilityId}
            onChange={(event) => navigate({ facilityId: event.target.value || null, page: null })}
            className="focus-ring h-9 rounded-md border border-border bg-background px-2 text-sm"
          >
            <option value="">All facilities</option>
            {facilities.map((facility) => (
              <option key={facility.id} value={facility.id}>
                {facility.name}
              </option>
            ))}
          </select>

          {selectedFacilityName && (
            <Button variant="ghost" size="sm" onClick={() => navigate({ facilityId: null, page: null })}>
              Clear facility filter
            </Button>
          )}

          {canReport && (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden />
              Report
            </Button>
          )}
        </div>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Reference</TableHead>
            <TableHead>Issue</TableHead>
            <TableHead>Facility</TableHead>
            <TableHead>Priority</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Reported by</TableHead>
            <TableHead>Assigned to</TableHead>
            <TableHead>Scheduled</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell className="font-mono text-xs">{row.reference}</TableCell>
              <TableCell>
                <Link
                  href={`/maintenance/${row.id}`}
                  className="font-medium text-primary hover:underline focus-ring rounded"
                >
                  {row.title}
                </Link>
              </TableCell>
              <TableCell className="text-muted-foreground">
                {row.facility?.name ?? '—'}
              </TableCell>
              <TableCell>
                <MaintenancePriorityBadge priority={row.priority as never} />
              </TableCell>
              <TableCell>
                <MaintenanceStatusBadge status={row.status as never} />
              </TableCell>
              <TableCell className="text-muted-foreground">
                {row.reporter
                  ? `${row.reporter.first_name} ${row.reporter.last_name}`
                  : '—'}
              </TableCell>
              <TableCell className="text-muted-foreground">
                {row.assignee
                  ? `${row.assignee.first_name} ${row.assignee.last_name}`
                  : 'Unassigned'}
              </TableCell>
              <TableCell className="text-muted-foreground">
                {row.scheduled_date ? formatDate(row.scheduled_date) : '—'}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <div className="px-4">
        <Pagination
          page={page}
          totalPages={totalPages}
          total={total}
          pageSize={pageSize}
          label="requests"
          onPageChange={(next) => navigate({ page: String(next) })}
        />
      </div>

      <Dialog
        open={createOpen || createRequested}
        onClose={() => {
          setCreateOpen(false);
          if (createRequested) navigate({ new: null });
        }}
        title="Report an issue"
        description="Describe the problem — a reference number is assigned automatically."
        className="sm:max-w-xl"
      >
        <MaintenanceForm
          facilities={facilities}
          staff={staff}
          showAssignee={canManage}
          onDone={() => {
            setCreateOpen(false);
            if (createRequested) navigate({ new: null });
            else router.refresh();
          }}
        />
      </Dialog>
    </>
  );
}
