'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useState } from 'react';
import { Pagination } from '@/components/shared/pagination';
import { SearchInput } from '@/components/shared/search-input';
import { EmployeeStatusBadge, UserStatusBadge } from '@/components/shared/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select } from '@/components/ui/input';
import { getInitials, ROLE_LABELS } from '@rca/shared';
import type { Profile } from '@rca/types';
import { StaffForm } from './staff-form';

/**
 * Client half of the staff directory: owns search, paging and the create
 * dialog, and re-issues navigations that the server page reads.
 */
export function StaffDirectory({
  profiles,
  page,
  totalPages,
  total,
  pageSize,
  search,
  status,
  employmentStatus,
  position,
  positions = [],
  departments = [],
  supervisors = [],
  canCreate,
  canManageRoles,
}: {
  profiles: Profile[];
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  search: string;
  status?: string;
  employmentStatus?: string;
  position?: string;
  positions?: string[];
  departments?: { id: string; name: string }[];
  supervisors?: { id: string; name: string }[];
  canCreate: boolean;
  canManageRoles: boolean;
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
      router.push(`/staff?${next.toString()}`);
    },
    [router, searchParams],
  );

  // The create dialog is also reachable via /staff?new=1 (deep link).
  const createRequested = searchParams.get('new') === '1';

  return (
    <>
      <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          value={search}
          onChange={(value) => navigate({ q: value || null, page: null })}
          placeholder="Search name, email, ID or position…"
          label="Search staff"
        />

        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label="Filter by employment status"
            className="h-9 w-auto"
            value={employmentStatus ?? ''}
            onChange={(e) => navigate({ employmentStatus: e.target.value || null, page: null })}
          >
            <option value="">All employment statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="on_leave">On leave</option>
          </Select>
          <Select
            aria-label="Filter by position"
            className="h-9 w-auto"
            value={position ?? ''}
            onChange={(e) => navigate({ position: e.target.value || null, page: null })}
          >
            <option value="">All positions</option>
            {positions.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </Select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {['active', 'inactive', 'suspended'].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => navigate({ status: status === value ? null : value, page: null })}
              aria-pressed={status === value}
              className="focus-ring rounded"
            >
              <Badge variant={status === value ? 'default' : 'outline'}>
                {value.charAt(0).toUpperCase() + value.slice(1)}
              </Badge>
            </button>
          ))}
          {canCreate && (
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
            <TableHead>Employee ID</TableHead>
            <TableHead>Position</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Account</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {profiles.map((profile) => (
            <TableRow key={profile.id}>
              <TableCell>
                <Link
                  href={`/staff/${profile.id}`}
                  className="flex items-center gap-3 focus-ring rounded"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-100 text-xs font-semibold text-primary">
                    {getInitials(profile.first_name, profile.last_name)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">
                      {profile.first_name} {profile.last_name}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {profile.email}
                    </span>
                  </span>
                </Link>
              </TableCell>
              <TableCell className="font-mono text-muted-foreground">
                {profile.employee_number ?? '—'}
              </TableCell>
              <TableCell className="text-muted-foreground">{profile.position ?? '—'}</TableCell>
              <TableCell>
                <Badge variant="secondary">{ROLE_LABELS[profile.role]}</Badge>
              </TableCell>
              <TableCell>
                <EmployeeStatusBadge status={profile.employee_status} />
              </TableCell>
              <TableCell>
                <UserStatusBadge status={profile.status} />
              </TableCell>
              <TableCell className="text-right">
                <Link href={`/staff/${profile.id}`}>
                  <Button variant="ghost" size="sm">
                    View
                  </Button>
                </Link>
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
          label="staff members"
          onPageChange={(next) => navigate({ page: String(next) })}
        />
      </div>

      <Dialog
        open={createOpen || createRequested}
        onClose={() => {
          setCreateOpen(false);
          if (createRequested) navigate({ new: null });
        }}
        title="Add staff member"
        description="Set the member's email, role and initial password. Share the password securely — they can change it later in Settings → Security."
        className="sm:max-w-xl"
      >
        <StaffForm
          mode="create"
          departments={departments}
          supervisors={supervisors}
          onDone={() => {
            setCreateOpen(false);
            if (createRequested) navigate({ new: null });
            else router.refresh();
          }}
          canManageRoles={canManageRoles}
        />
      </Dialog>

      {/* Deep-linked create dialog and paging live inside this component. */}
    </>
  );
}
