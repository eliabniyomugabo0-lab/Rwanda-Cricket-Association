import { Plus, Users } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/ui/feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { hasPermission, requirePagePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import type { Profile } from '@rca/types';
import { StaffDirectory } from './staff-directory';

export const metadata = { title: 'Staff' };

const PAGE_SIZE = 20;

export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string; status?: string; role?: string; employmentStatus?: string; position?: string }>;
}) {
  const user = await requirePagePermission('staff.view');
  const params = await searchParams;

  const canView = hasPermission(user.profile, 'staff.view');

  const page = Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1);
  const search = (params.q ?? '').trim();

  let profiles: Profile[] = [];
  let total = 0;
  let loadError: string | null = null;
  let positionOptions: string[] = [];
  let departmentOptions: { id: string; name: string }[] = [];
  let supervisorOptions: { id: string; name: string }[] = [];

  if (canView) {
    const supabase = await createClient();
    let query = supabase.from('profiles').select('*', { count: 'exact' });

    if (search) {
      // PostgREST cannot ILIKE across several columns in one filter, so an
      // `or` chain is used. Characters that could break the grammar are
      // stripped from the user's input first.
      const pattern = `%${search.replace(/[%_,().]/g, ' ')}%`;
      query = query.or(
        `first_name.ilike.${pattern},last_name.ilike.${pattern},email.ilike.${pattern},position.ilike.${pattern},employee_number.ilike.${pattern}`,
      );
    }
    if (params.status) query = query.eq('status', params.status);
    if (params.role) query = query.eq('role', params.role);
    if (params.employmentStatus) query = query.eq('employee_status', params.employmentStatus);
    if (params.position) {
      query = query.ilike('position', `%${params.position.replace(/[%_,().]/g, ' ')}%`);
    }

    const { data, count, error } = await query
      .order('first_name', { ascending: true })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

    if (error) loadError = error.message;
    profiles = (data ?? []) as Profile[];
    total = count ?? 0;

    // Filter/create-dialog option lists (bounded reads).
    const [{ data: positionRows }, { data: deptRows }, { data: supervisorRows }] = await Promise.all([
      supabase.from('profiles').select('position').not('position', 'is', null).limit(200),
      supabase.from('departments').select('id, name').eq('is_active', true).order('name'),
      supabase
        .from('profiles')
        .select('id, first_name, last_name')
        .eq('status', 'active')
        .order('last_name', { ascending: true })
        .limit(500),
    ]);
    positionOptions = [
      ...new Set((positionRows ?? []).map((r) => r.position).filter((p): p is string => Boolean(p))),
    ].sort();
    departmentOptions = deptRows ?? [];
    supervisorOptions = (supervisorRows ?? []).map((p) => ({
      id: p.id,
      name: `${p.first_name} ${p.last_name}`,
    }));
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const canCreate = hasPermission(user.profile, 'staff.create');

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader title="Staff" />
        <EmptyState
          title="You do not have access to the staff directory"
          description="Contact an administrator if you believe this is incorrect."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Staff directory"
        description="Everyone registered with the association, their roles and departments."
        actions={
          canCreate ? (
            <Link href="/staff?new=1">
              <Button>
                <Plus className="h-4 w-4" aria-hidden />
                Add staff member
              </Button>
            </Link>
          ) : undefined
        }
      />

      <Card>
        <CardContent className="p-0">
          {loadError ? (
            <div className="p-6">
              <EmptyState title="Could not load the staff directory" description={loadError} />
            </div>
          ) : profiles.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<Users className="h-8 w-8" />}
                title={search ? 'No staff match your search' : 'No staff members yet'}
                description={
                  search
                    ? 'Try a different name, email or position.'
                    : 'Add the first staff member to start building the directory.'
                }
                action={
                  canCreate ? (
                    <Link href="/staff?new=1">
                      <Button>
                        <Plus className="h-4 w-4" aria-hidden />
                        Add staff member
                      </Button>
                    </Link>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <StaffDirectory
              profiles={profiles}
              page={page}
              totalPages={totalPages}
              total={total}
              pageSize={PAGE_SIZE}
              search={search}
              status={params.status}
              employmentStatus={params.employmentStatus}
              position={params.position}
              positions={positionOptions}
              departments={departmentOptions}
              supervisors={supervisorOptions}
              canCreate={canCreate}
              canManageRoles={hasPermission(user.profile, 'user.roles.manage')}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
