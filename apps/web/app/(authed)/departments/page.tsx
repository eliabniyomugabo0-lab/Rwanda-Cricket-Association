import { Building2, Plus } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { hasPermission, requirePagePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { DepartmentDirectory, type DepartmentListRow } from './department-directory';
import type { ProfileOption } from './department-form';

export const metadata = { title: 'Departments' };

const PAGE_SIZE = 20;

export default async function DepartmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const user = await requirePagePermission('department.view');
  const params = await searchParams;

  const canView = hasPermission(user.profile, 'department.view');
  const canManage = hasPermission(user.profile, 'department.manage');

  const page = Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1);
  const search = (params.q ?? '').trim();

  let departments: DepartmentListRow[] = [];
  let total = 0;
  let loadError: string | null = null;
  let profileOptions: ProfileOption[] = [];

  if (canView) {
    const supabase = await createClient();
    let query = supabase
      .from('departments')
      .select(
        '*, head:profiles!departments_head_id_fkey(id, first_name, last_name), department_members(count)',
        { count: 'exact' },
      );

    if (search) {
      // PostgREST cannot ILIKE across several columns in one filter, so an
      // `or` chain is used. Characters that could break the grammar are
      // stripped from the user's input first.
      const pattern = `%${search.replace(/[%_,().]/g, ' ')}%`;
      query = query.or(
        `name.ilike.${pattern},code.ilike.${pattern},description.ilike.${pattern}`,
      );
    }

    const { data, count, error } = await query
      .order('name', { ascending: true })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

    if (error) loadError = error.message;
    total = count ?? 0;
    departments = (data ?? []) as unknown as DepartmentListRow[];

    // Head/member pickers are only needed by managers, and every role that
    // holds department.manage also holds staff.view (RLS on profiles).
    if (canManage) {
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, first_name, last_name, position')
        .eq('status', 'active')
        .order('last_name', { ascending: true })
        .limit(500);
      profileOptions = (profiles ?? []) as ProfileOption[];
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader title="Departments" />
        <EmptyState
          title="You do not have access to departments"
          description="Contact an administrator if you believe this is incorrect."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Departments"
        description="How the association is organised — teams, heads and membership."
        actions={
          canManage ? (
            <Link href="/departments?new=1">
              <Button>
                <Plus className="h-4 w-4" aria-hidden />
                New department
              </Button>
            </Link>
          ) : undefined
        }
      />

      <Card>
        <CardContent className="p-0">
          {loadError ? (
            <div className="p-6">
              <EmptyState
                title="Could not load departments"
                description={loadError}
              />
            </div>
          ) : departments.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<Building2 className="h-8 w-8" />}
                title={search ? 'No departments match your search' : 'No departments yet'}
                description={
                  search
                    ? 'Try a different name or code.'
                    : 'Create the first department to start organising the association.'
                }
                action={
                  canManage ? (
                    <Link href="/departments?new=1">
                      <Button>
                        <Plus className="h-4 w-4" aria-hidden />
                        New department
                      </Button>
                    </Link>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <DepartmentDirectory
              departments={departments}
              page={page}
              totalPages={totalPages}
              total={total}
              pageSize={PAGE_SIZE}
              search={search}
              canManage={canManage}
              profileOptions={profileOptions}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
