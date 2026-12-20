'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useState, useTransition } from 'react';
import { Pagination } from '@/components/shared/pagination';
import { SearchInput } from '@/components/shared/search-input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { TableSkeleton } from '@/components/ui/feedback';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { DepartmentForm, type ProfileOption } from './department-form';

/** Row shape produced by the server page (head join + child count embedded). */
export interface DepartmentListRow {
  id: string;
  name: string;
  code: string;
  description: string | null;
  head_id: string | null;
  is_active: boolean;
  created_at: string;
  head: { id: string; first_name: string; last_name: string } | null;
  department_members: { count: number }[];
}

/**
 * Client half of the department directory: owns search, paging and the
 * create dialog, and re-issues navigations that the server page reads.
 */
export function DepartmentDirectory({
  departments,
  page,
  totalPages,
  total,
  pageSize,
  search,
  canManage,
  profileOptions,
}: {
  departments: DepartmentListRow[];
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  search: string;
  canManage: boolean;
  profileOptions: ProfileOption[];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [createOpen, setCreateOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [pendingList, setPendingList] = useState(false);

  const navigate = useCallback(
    (updates: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === '') next.delete(key);
        else next.set(key, value);
      }
      // Only list-affecting changes earn the skeleton; dialog deep links
      // re-render the very same data.
      setPendingList(['q', 'page'].some((key) => key in updates));
      startTransition(() => {
        router.push(`/departments?${next.toString()}`);
      });
    },
    [router, searchParams, startTransition],
  );

  // The create dialog is also reachable via /departments?new=1 (deep link).
  const createRequested = searchParams.get('new') === '1';

  return (
    <>
      <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          value={search}
          onChange={(value) => navigate({ q: value || null, page: null })}
          placeholder="Search name or code…"
          label="Search departments"
        />

        {canManage && (
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden />
            New department
          </Button>
        )}
      </div>

      {pendingList && isPending ? (
        <TableSkeleton rows={5} columns={6} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Department</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Head</TableHead>
              <TableHead>Members</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {departments.map((department) => {
              const memberCount = department.department_members?.[0]?.count ?? 0;
              return (
                <TableRow key={department.id}>
                  <TableCell>
                    <Link href={`/departments/${department.id}`} className="focus-ring rounded">
                      <span className="block font-medium">{department.name}</span>
                      <span className="block font-mono text-xs text-muted-foreground">
                        {department.code}
                      </span>
                    </Link>
                  </TableCell>
                  <TableCell className="max-w-[16rem] truncate text-muted-foreground">
                    {department.description || '—'}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {department.head
                      ? `${department.head.first_name} ${department.head.last_name}`
                      : '—'}
                  </TableCell>
                  <TableCell className="tabular-nums">{memberCount}</TableCell>
                  <TableCell>
                    <Badge variant={department.is_active ? 'success' : 'outline'}>
                      {department.is_active ? 'Active' : 'Inactive'}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Link href={`/departments/${department.id}`}>
                      <Button variant="ghost" size="sm">
                        View
                      </Button>
                    </Link>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <div className="px-4">
        <Pagination
          page={page}
          totalPages={totalPages}
          total={total}
          pageSize={pageSize}
          label="departments"
          onPageChange={(next) => navigate({ page: String(next) })}
        />
      </div>

      <Dialog
        open={createOpen || createRequested}
        onClose={() => {
          setCreateOpen(false);
          if (createRequested) navigate({ new: null });
        }}
        title="New department"
        description="Departments group staff and scope the tasks they own."
        className="sm:max-w-xl"
      >
        <DepartmentForm
          mode="create"
          profileOptions={profileOptions}
          onDone={() => {
            setCreateOpen(false);
            if (createRequested) navigate({ new: null });
            else router.refresh();
          }}
          onCancel={() => {
            setCreateOpen(false);
            if (createRequested) navigate({ new: null });
          }}
        />
      </Dialog>
    </>
  );
}
