import { CalendarDays, Hash, ListChecks, Users } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/shared/page-header';
import { OverdueBadge, TaskPriorityBadge, TaskStatusBadge } from '@/components/shared/status-badge';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { hasPermission, requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { formatDate, isOverdue, OPEN_TASK_STATUSES } from '@rca/shared';
import type { TaskPriority, TaskStatus } from '@rca/types';
import { DepartmentDetailClient, type MemberRow } from './department-detail-client';
import type { ProfileOption } from '../department-form';

export const metadata = { title: 'Department' };

interface DepartmentHead {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  position: string | null;
}

interface DepartmentDetail {
  id: string;
  name: string;
  code: string;
  description: string | null;
  head_id: string | null;
  is_active: boolean;
  created_at: string;
  head: DepartmentHead | null;
}

interface OpenTaskRow {
  id: string;
  reference: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  due_date: string | null;
}

export default async function DepartmentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const viewer = await requireUser();

  const canView = hasPermission(viewer.profile, 'department.view');
  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Department"
          breadcrumb={[{ label: 'Departments', href: '/departments' }]}
        />
        <EmptyState title="You do not have access to departments" />
      </div>
    );
  }

  const canManage = hasPermission(viewer.profile, 'department.manage');
  const supabase = await createClient();

  const { data: departmentData } = await supabase
    .from('departments')
    .select(
      '*, head:profiles!departments_head_id_fkey(id, first_name, last_name, email, position)',
    )
    .eq('id', id)
    .maybeSingle();
  const department = departmentData as DepartmentDetail | null;
  if (!department) notFound();

  const [membersResult, tasksResult, profilesResult] = await Promise.all([
    supabase
      .from('department_members')
      .select(
        `id, profile_id, title, is_primary, joined_at,
         profile:profiles!department_members_profile_id_fkey(id, first_name, last_name, email, position, status)`,
      )
      .eq('department_id', id)
      .is('left_at', null)
      .order('is_primary', { ascending: false })
      .order('joined_at', { ascending: true }),
    supabase
      .from('tasks')
      .select('id, reference, title, status, priority, due_date')
      .eq('department_id', id)
      .in('status', [...OPEN_TASK_STATUSES])
      .order('due_date', { ascending: true, nullsFirst: false })
      .limit(10),
    canManage
      ? supabase
          .from('profiles')
          .select('id, first_name, last_name, position')
          .eq('status', 'active')
          .order('last_name', { ascending: true })
          .limit(500)
      : Promise.resolve({ data: [] }),
  ]);

  const members = (membersResult.data ?? []) as unknown as MemberRow[];
  const openTasks = (tasksResult.data ?? []) as unknown as OpenTaskRow[];
  const profileOptions = (profilesResult.data ?? []) as ProfileOption[];

  const headName = department.head
    ? `${department.head.first_name} ${department.head.last_name}`
    : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={department.name}
        description={department.description ?? `Department code ${department.code}`}
        breadcrumb={[
          { label: 'Departments', href: '/departments' },
          { label: department.name },
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Department facts */}
        <Card>
          <CardHeader>
            <CardTitle>Overview</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="flex items-center gap-2 text-muted-foreground">
              <Hash className="h-4 w-4 shrink-0" aria-hidden />
              <span className="font-mono">{department.code}</span>
            </p>
            <p className="flex items-center gap-2 text-muted-foreground">
              <Users className="h-4 w-4 shrink-0" aria-hidden />
              <span>
                {members.length} active member{members.length === 1 ? '' : 's'}
              </span>
            </p>
            <p className="flex items-center gap-2 text-muted-foreground">
              <CalendarDays className="h-4 w-4 shrink-0" aria-hidden />
              <span>Created {formatDate(department.created_at)}</span>
            </p>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Badge variant={department.is_active ? 'success' : 'outline'}>
                {department.is_active ? 'Active' : 'Inactive'}
              </Badge>
              {headName && department.head && (
                <Link
                  href={`/staff/${department.head.id}`}
                  className="focus-ring rounded text-sm font-medium hover:underline"
                >
                  Head: {headName}
                </Link>
              )}
              {!headName && (
                <span className="text-sm text-muted-foreground">No head of department</span>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Members + management controls */}
        <div className="lg:col-span-2">
          <DepartmentDetailClient
            department={department}
            members={members}
            profileOptions={profileOptions}
            canManage={canManage}
          />
        </div>
      </div>

      {/* Open work owned by this department */}
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle>Open tasks</CardTitle>
            <CardDescription>Work currently assigned to this department</CardDescription>
          </div>
          <Link
            href={`/tasks?departmentId=${department.id}`}
            className="text-sm text-primary hover:underline"
          >
            View all
          </Link>
        </CardHeader>
        <CardContent>
          {openTasks.length === 0 ? (
            <EmptyState
              icon={<ListChecks className="h-8 w-8" />}
              title="No open tasks"
              description="Tasks assigned to this department will appear here."
            />
          ) : (
            <ul className="divide-y divide-border">
              {openTasks.map((task) => {
                const overdue = isOverdue(task.status, task.due_date);
                return (
                  <li key={task.id}>
                    <Link
                      href={`/tasks/${task.id}`}
                      className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm hover:bg-surface-raised focus-ring rounded px-2 -mx-2"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{task.title}</span>
                        <span className="block text-xs text-muted-foreground">
                          {task.reference}
                          {task.due_date ? ` · due ${formatDate(task.due_date)}` : ''}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <OverdueBadge overdue={overdue} />
                        <TaskPriorityBadge priority={task.priority} />
                        <TaskStatusBadge status={task.status} />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
