'use client';

import { Plus, Wrench } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useState } from 'react';
import { Pagination } from '@/components/shared/pagination';
import { SearchInput } from '@/components/shared/search-input';
import {
  FacilityConditionBadge,
  FacilityStatusBadge,
} from '@/components/shared/status-badge';
import { Badge } from '@/components/ui/badge';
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
import {
  FACILITY_CONDITION_LABELS,
  FACILITY_STATUS_LABELS,
  FACILITY_TYPE_LABELS,
} from '@rca/shared';
import {
  FACILITY_CONDITIONS,
  FACILITY_STATUSES,
  FACILITY_TYPES,
} from '@rca/types';
import { FacilityForm, type FacilityFormRow } from './facility-form';

export type FacilityRow = FacilityFormRow & {
  created_at: string;
  updated_at: string;
};

/**
 * Client half of the facilities register: search, filters, paging and the
 * create/edit dialogs, all driven by the URL the server page reads.
 */
export function FacilityDirectory({
  facilities,
  openCounts,
  page,
  totalPages,
  total,
  pageSize,
  search,
  type,
  condition,
  status,
  canManage,
}: {
  facilities: FacilityRow[];
  openCounts: Record<string, number>;
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  search: string;
  type?: string;
  condition?: string;
  status?: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<FacilityRow | null>(null);

  const navigate = useCallback(
    (updates: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === '') next.delete(key);
        else next.set(key, value);
      }
      router.push(`/facilities?${next.toString()}`);
    },
    [router, searchParams],
  );

  const createRequested = searchParams.get('new') === '1';

  return (
    <>
      <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center lg:justify-between">
        <SearchInput
          value={search}
          onChange={(value) => navigate({ q: value || null, page: null })}
          placeholder="Search name or location…"
          label="Search facilities"
        />

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by type"
            value={type ?? ''}
            onChange={(event) => navigate({ type: event.target.value || null, page: null })}
            className="focus-ring h-9 rounded-md border border-border bg-background px-2 text-sm"
          >
            <option value="">All types</option>
            {FACILITY_TYPES.map((value) => (
              <option key={value} value={value}>
                {FACILITY_TYPE_LABELS[value]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by condition"
            value={condition ?? ''}
            onChange={(event) => navigate({ condition: event.target.value || null, page: null })}
            className="focus-ring h-9 rounded-md border border-border bg-background px-2 text-sm"
          >
            <option value="">All conditions</option>
            {FACILITY_CONDITIONS.map((value) => (
              <option key={value} value={value}>
                {FACILITY_CONDITION_LABELS[value]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={status ?? ''}
            onChange={(event) => navigate({ status: event.target.value || null, page: null })}
            className="focus-ring h-9 rounded-md border border-border bg-background px-2 text-sm"
          >
            <option value="">All statuses</option>
            {FACILITY_STATUSES.map((value) => (
              <option key={value} value={value}>
                {FACILITY_STATUS_LABELS[value]}
              </option>
            ))}
          </select>

          {canManage && (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden />
              Add
            </Button>
          )}
        </div>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Location</TableHead>
            <TableHead>Condition</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Capacity</TableHead>
            <TableHead>Open maintenance</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {facilities.map((facility) => {
            const open = openCounts[facility.id] ?? 0;
            return (
              <TableRow key={facility.id}>
                <TableCell className="font-medium">{facility.name}</TableCell>
                <TableCell>
                  <Badge variant="outline">
                    {FACILITY_TYPE_LABELS[facility.type as never] ?? facility.type}
                  </Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">{facility.location || '—'}</TableCell>
                <TableCell>
                  <FacilityConditionBadge condition={facility.condition as never} />
                </TableCell>
                <TableCell>
                  <FacilityStatusBadge status={facility.status as never} />
                </TableCell>
                <TableCell className="tabular-nums text-muted-foreground">
                  {facility.capacity ?? '—'}
                </TableCell>
                <TableCell>
                  {open > 0 ? (
                    <Badge variant="warning">{open} open</Badge>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <span className="flex justify-end gap-1">
                    <Link href={`/maintenance?facilityId=${facility.id}`}>
                      <Button variant="ghost" size="sm">
                        <Wrench className="h-4 w-4" aria-hidden />
                        Maintenance
                      </Button>
                    </Link>
                    {canManage && (
                      <Button variant="ghost" size="sm" onClick={() => setEditing(facility)}>
                        Edit
                      </Button>
                    )}
                  </span>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      <div className="px-4">
        <Pagination
          page={page}
          totalPages={totalPages}
          total={total}
          pageSize={pageSize}
          label="facilities"
          onPageChange={(next) => navigate({ page: String(next) })}
        />
      </div>

      <Dialog
        open={createOpen || createRequested}
        onClose={() => {
          setCreateOpen(false);
          if (createRequested) navigate({ new: null });
        }}
        title="New facility"
        description="Register a ground, pavilion or structure the association maintains."
        className="sm:max-w-xl"
      >
        <FacilityForm
          mode="create"
          onDone={() => {
            setCreateOpen(false);
            if (createRequested) navigate({ new: null });
            else router.refresh();
          }}
        />
      </Dialog>

      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title="Edit facility"
        description="Update details, condition and operational status."
        className="sm:max-w-xl"
      >
        {editing && (
          <FacilityForm
            mode="edit"
            facility={editing}
            onCancel={() => setEditing(null)}
            onDone={() => setEditing(null)}
          />
        )}
      </Dialog>
    </>
  );
}
