import { Briefcase } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { hasPermission, requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { VacanciesDirectory, type VacancyRow } from './vacancies-directory';

export const metadata = { title: 'Vacancies' };

export default async function VacanciesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;

  const canView = hasPermission(user.profile, 'department.view');
  const canManage = hasPermission(user.profile, 'department.manage');

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader title="Vacancies" />
        <EmptyState
          title="You do not have access to vacancies"
          description="Contact an administrator if you believe this is incorrect."
        />
      </div>
    );
  }

  const supabase = await createClient();
  let query = supabase
    .from('vacancies')
    .select('*, department:departments(name)')
    .order('posted_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (params.status) query = query.eq('status', params.status);

  const [{ data, error }, { data: departments }] = await Promise.all([
    query,
    canManage
      ? supabase.from('departments').select('id, name').eq('is_active', true).order('name')
      : Promise.resolve({ data: [] }),
  ]);

  const vacancies = (data ?? []) as unknown as VacancyRow[];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Vacancies"
        description="Open positions at the association, linked to departments. Appointed staff get profiles from Staff — vacancies are never fake profiles."
        actions={
          canManage ? (
            <Link href="/vacancies?new=1">
              <Button>New vacancy</Button>
            </Link>
          ) : undefined
        }
      />

      <Card>
        <CardContent className="p-0">
          {error ? (
            <div className="p-6">
              <EmptyState
                icon={<Briefcase className="h-8 w-8" />}
                title="Could not load vacancies"
                description={error.message}
              />
            </div>
          ) : (
            <VacanciesDirectory
              vacancies={vacancies}
              departments={departments ?? []}
              status={params.status}
              canManage={canManage}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
