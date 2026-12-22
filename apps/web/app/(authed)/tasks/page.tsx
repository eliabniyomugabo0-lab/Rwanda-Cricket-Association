import { ListChecks, Plus } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { hasPermission, requirePagePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@rca/validation';
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskPriority,
  type TaskStatus,
} from '@rca/types';
import { TaskDirectory, type TaskListRow } from './task-directory';

export const metadata = { title: 'Tasks' };

const PAGE_SIZE = 20;
const TODAY = new Date().toISOString().slice(0, 10);

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    page?: string;
    status?: string;
    priority?: string;
    departmentId?: string;
    assignee?: string;
    overdue?: string;
  }>;
}) {
  const user = await requirePagePermission('task.view');
  const params = await searchParams;

  const canView = hasPermission(user.profile, 'task.view');
  const canCreate = hasPermission(user.profile, 'task.create');

  const page = Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1);
  const search = (params.q ?? '').trim();

  // Junk query values are dropped instead of reaching PostgREST (an invalid
  // uuid there would fail the whole request).
  const statuses = (params.status ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter((value): value is TaskStatus =>
      (TASK_STATUSES as readonly string[]).includes(value),
    );
  const priority =
    params.priority && (TASK_PRIORITIES as readonly string[]).includes(params.priority)
      ? (params.priority as TaskPriority)
      : undefined;
  const departmentId =
    params.departmentId && uuidSchema.safeParse(params.departmentId).success
      ? params.departmentId
      : undefined;
  const assigneeId =
    params.assignee && uuidSchema.safeParse(params.assignee).success
      ? params.assignee
      : undefined;
  const overdueOnly = params.overdue === 'true';

  let tasks: TaskListRow[] = [];
  let total = 0;
  let loadError: string | null = null;
  let departments: { id: string; name: string }[] = [];
  let assignees: { id: string; first_name: string; last_name: string; position: string | null }[] =
    [];
  let assigneeName: string | null = null;

  if (canView) {
    const supabase = await createClient();

    // The assignee filter needs the task ids first: filtering inside the
    // embedded assignees would also hide the other assignees of each row.
    let assigneeTaskIds: string[] | null = null;
    if (assigneeId) {
      const [{ data: assignmentRows }, { data: assigneeProfile }] = await Promise.all([
        supabase.from('task_assignments').select('task_id').eq('profile_id', assigneeId),
        supabase
          .from('profiles')
          .select('first_name, last_name')
          .eq('id', assigneeId)
          .maybeSingle(),
      ]);
      assigneeTaskIds = (assignmentRows ?? []).map((row) => row.task_id);
      assigneeName = assigneeProfile
        ? `${assigneeProfile.first_name} ${assigneeProfile.last_name}`
        : null;
    }

    if (assigneeTaskIds === null || assigneeTaskIds.length > 0) {
      let query = supabase.from('tasks').select(
        `id, reference, title, status, priority, due_date, created_at,
         department:departments(id, name),
         assignees:task_assignments(profile_id, profile:profiles!task_assignments_profile_id_fkey(id, first_name, last_name))`,
        { count: 'exact' },
      );

      if (search) {
        // PostgREST cannot ILIKE across several columns in one filter, so an
        // `or` chain is used. Characters that could break the grammar are
        // stripped from the user's input first.
        const pattern = `%${search.replace(/[%_,().]/g, ' ')}%`;
        query = query.or(`title.ilike.${pattern},reference.ilike.${pattern}`);
      }
      if (statuses.length > 0) query = query.in('status', statuses);
      if (priority) query = query.eq('priority', priority);
      if (departmentId) query = query.eq('department_id', departmentId);
      if (assigneeTaskIds) query = query.in('id', assigneeTaskIds);
      if (overdueOnly) {
        query = query
          .lt('due_date', TODAY)
          .not('status', 'in', 'completed,cancelled');
      }

      const { data, count, error } = await query
        .order('created_at', { ascending: false })
        .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

      if (error) loadError = error.message;
      tasks = (data ?? []) as unknown as TaskListRow[];
      total = count ?? 0;
    }

    // Options for the create dialog — only needed by users who can create.
    if (canCreate) {
      const [departmentResult, profileResult] = await Promise.all([
        supabase
          .from('departments')
          .select('id, name')
          .eq('is_active', true)
          .order('name', { ascending: true }),
        supabase
          .from('profiles')
          .select('id, first_name, last_name, position')
          .eq('status', 'active')
          .order('last_name', { ascending: true })
          .limit(500),
      ]);
      departments = (departmentResult.data ?? []) as { id: string; name: string }[];
      assignees = (profileResult.data ?? []) as typeof assignees;
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilters = Boolean(
    search || statuses.length > 0 || priority || departmentId || assigneeId || overdueOnly,
  );

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader title="Tasks" />
        <EmptyState
          title="You do not have access to tasks"
          description="Contact an administrator if you believe this is incorrect."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tasks"
        description={
          assigneeId
            ? `Tasks assigned to ${assigneeName ?? 'the selected person'}.`
            : 'Work moving through the association, from draft to completion.'
        }
        actions={
          canCreate ? (
            <Link href="/tasks?new=1">
              <Button>
                <Plus className="h-4 w-4" aria-hidden />
                New task
              </Button>
            </Link>
          ) : undefined
        }
      />

      <Card>
        <CardContent className="p-0">
          {loadError ? (
            <div className="p-6">
              <EmptyState title="Could not load tasks" description={loadError} />
            </div>
          ) : tasks.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<ListChecks className="h-8 w-8" />}
                title={
                  hasFilters
                    ? 'No tasks match your filters'
                    : 'No tasks yet'
                }
                description={
                  hasFilters
                    ? 'Try clearing a filter or searching for something else.'
                    : 'Create the first task to start tracking work.'
                }
                action={
                  hasFilters ? (
                    <Link href="/tasks">
                      <Button variant="outline">Clear filters</Button>
                    </Link>
                  ) : canCreate ? (
                    <Link href="/tasks?new=1">
                      <Button>
                        <Plus className="h-4 w-4" aria-hidden />
                        New task
                      </Button>
                    </Link>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <TaskDirectory
              tasks={tasks}
              page={page}
              totalPages={totalPages}
              total={total}
              pageSize={PAGE_SIZE}
              search={search}
              status={params.status}
              priority={priority}
              overdue={overdueOnly}
              canCreate={canCreate}
              departments={departments}
              assignees={assignees}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
