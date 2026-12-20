import {
  CalendarDays,
  ClipboardList,
  Hash,
  Paperclip,
  User,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/shared/page-header';
import { OverdueBadge, TaskPriorityBadge, TaskStatusBadge } from '@/components/shared/status-badge';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { hasPermission, requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import {
  allowedTransitions,
  canTransition,
  formatFileSize,
  formatDate,
  formatDateTime,
  formatFullName,
  isOverdue,
  isReviewable,
  TASK_SOURCE_LABELS,
} from '@rca/shared';
import type { TaskPriority, TaskSource, TaskStatus } from '@rca/types';
import { TaskActions } from './task-actions';
import { TaskComments, type CommentItem } from './task-comments';
import { TaskReviewPanel } from './task-review-panel';
import { TaskSubmitForm } from './task-submit-form';

export const metadata = { title: 'Task' };

interface TaskDetail {
  id: string;
  reference: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  source: TaskSource;
  created_by: string;
  department_id: string | null;
  start_date: string | null;
  due_date: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  department: { id: string; name: string; code: string } | null;
  creator: { id: string; first_name: string; last_name: string; avatar_url: string | null } | null;
  assignees: {
    profile_id: string;
    assigned_at: string;
    profile: { id: string; first_name: string; last_name: string; position: string | null } | null;
  }[];
}

interface AttachmentRow {
  id: string;
  file_name: string;
  file_size: number;
  mime_type: string;
  created_at: string;
  uploader: { id: string; first_name: string; last_name: string } | null;
}

interface SubmissionRow {
  id: string;
  status: 'pending' | 'approved' | 'rejected';
  notes: string | null;
  created_at: string;
  reviewed_at: string | null;
  review_notes: string | null;
  submitted_by: { id: string; first_name: string; last_name: string } | null;
  reviewed_by: { id: string; first_name: string; last_name: string } | null;
}

const SUBMISSION_LABELS: Record<SubmissionRow['status'], string> = {
  pending: 'Pending review',
  approved: 'Approved',
  rejected: 'Rejected',
};

const SUBMISSION_VARIANT: Record<SubmissionRow['status'], 'warning' | 'success' | 'danger'> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
};

export default async function TaskDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const viewer = await requireUser();

  const canView = hasPermission(viewer.profile, 'task.view');
  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader title="Task" breadcrumb={[{ label: 'Tasks', href: '/tasks' }]} />
        <EmptyState title="You do not have access to tasks" />
      </div>
    );
  }

  const supabase = await createClient();

  // RLS returns nothing for tasks the caller cannot see, so a null here is
  // indistinguishable from a deleted task — both are 404s.
  const { data: taskData } = await supabase
    .from('tasks')
    .select(
      `id, reference, title, description, status, priority, source, created_by,
       department_id, start_date, due_date, completed_at, created_at, updated_at,
       department:departments(id, name, code),
       creator:profiles!tasks_created_by_fkey(id, first_name, last_name, avatar_url),
       assignees:task_assignments(profile_id, assigned_at,
         profile:profiles!task_assignments_profile_id_fkey(id, first_name, last_name, position))`,
    )
    .eq('id', id)
    .maybeSingle();
  const task = taskData as TaskDetail | null;
  if (!task) notFound();

  const [commentsResult, attachmentsResult, submissionsResult] = await Promise.all([
    supabase
      .from('task_comments')
      .select(
        `id, body, created_at,
         author:profiles!task_comments_author_id_fkey(id, first_name, last_name)`,
      )
      .eq('task_id', task.id)
      .order('created_at', { ascending: true })
      .limit(200),
    supabase
      .from('task_attachments')
      .select(
        `id, file_name, file_size, mime_type, created_at,
         uploader:profiles!task_attachments_uploaded_by_fkey(id, first_name, last_name)`,
      )
      .eq('task_id', task.id)
      .order('created_at', { ascending: false }),
    supabase
      .from('task_submissions')
      .select(
        `id, status, notes, created_at, reviewed_at, review_notes,
         submitted_by:profiles!task_submissions_submitted_by_fkey(id, first_name, last_name),
         reviewed_by:profiles!task_submissions_reviewed_by_fkey(id, first_name, last_name)`,
      )
      .eq('task_id', task.id)
      .order('created_at', { ascending: false })
      .limit(5),
  ]);

  const comments = (commentsResult.data ?? []) as unknown as CommentItem[];
  const attachments = (attachmentsResult.data ?? []) as unknown as AttachmentRow[];
  const submissions = (submissionsResult.data ?? []) as unknown as SubmissionRow[];

  const canReview = hasPermission(viewer.profile, 'task.review');
  const canAssign = hasPermission(viewer.profile, 'task.assign');
  const isCreator = task.created_by === viewer.id;
  const isAssignee = task.assignees.some((row) => row.profile_id === viewer.id);

  const transitions = allowedTransitions(task.status, canReview, canAssign);
  const showSubmit = isAssignee && canTransition(task.status, 'submitted');
  const showReview = canReview && isReviewable(task.status);
  const overdue = isOverdue(task.status, task.due_date);

  return (
    <div className="space-y-6">
      <PageHeader
        title={task.title}
        description={task.description ?? undefined}
        breadcrumb={[{ label: 'Tasks', href: '/tasks' }, { label: task.reference }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <OverdueBadge overdue={overdue} />
            <TaskPriorityBadge priority={task.priority} />
            <TaskStatusBadge status={task.status} />
          </div>
        }
      />

      <TaskActions taskId={task.id} status={task.status} transitions={transitions} />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {task.description && (
            <Card>
              <CardHeader>
                <CardTitle>Description</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="prose-rca whitespace-pre-wrap text-sm text-muted-foreground">
                  {task.description}
                </p>
              </CardContent>
            </Card>
          )}

          <TaskComments taskId={task.id} comments={comments} canComment={canView} />

          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle>Attachments</CardTitle>
                <CardDescription>Files shared with this task</CardDescription>
              </div>
              <Paperclip className="h-4 w-4 text-muted-foreground" aria-hidden />
            </CardHeader>
            <CardContent>
              {attachments.length === 0 ? (
                <p className="text-sm text-muted-foreground">No attachments yet.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {attachments.map((file) => (
                    <li key={file.id} className="flex items-center justify-between gap-3 py-2">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{file.file_name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {formatFileSize(file.file_size)} · {file.mime_type}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-xs text-muted-foreground">
                        <span className="block">
                          {file.uploader
                            ? formatFullName(file.uploader.first_name, file.uploader.last_name)
                            : 'Unknown'}
                        </span>
                        <span className="block">{formatDate(file.created_at)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          {/* Facts */}
          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="flex items-center gap-2 text-muted-foreground">
                <Hash className="h-4 w-4 shrink-0" aria-hidden />
                <span className="font-mono">{task.reference}</span>
                <Badge variant="outline">{TASK_SOURCE_LABELS[task.source]}</Badge>
              </p>

              <div className="flex items-start gap-2 text-muted-foreground">
                <Users className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-wide">Assignees</p>
                  {task.assignees.length === 0 ? (
                    <p className="text-sm">Nobody assigned yet</p>
                  ) : (
                    <ul className="space-y-0.5">
                      {task.assignees.map((row) => (
                        <li key={row.profile_id}>
                          <Link
                            href={`/staff/${row.profile_id}`}
                            className="text-sm hover:text-foreground hover:underline"
                          >
                            {row.profile
                              ? formatFullName(row.profile.first_name, row.profile.last_name)
                              : 'Unknown member'}
                          </Link>
                          {row.profile?.position && (
                            <span className="text-xs text-muted-foreground">
                              {' '}
                              · {row.profile.position}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <p className="flex items-center gap-2 text-muted-foreground">
                <CalendarDays className="h-4 w-4 shrink-0" aria-hidden />
                <span>
                  {task.start_date ? `Starts ${formatDate(task.start_date)}` : 'No start date'}
                  {' · '}
                  {task.due_date ? `due ${formatDate(task.due_date)}` : 'no due date'}
                </span>
              </p>

              {task.completed_at && (
                <p className="flex items-center gap-2 text-muted-foreground">
                  <ClipboardList className="h-4 w-4 shrink-0" aria-hidden />
                  <span>Completed {formatDateTime(task.completed_at)}</span>
                </p>
              )}

              <p className="flex items-center gap-2 text-muted-foreground">
                <User className="h-4 w-4 shrink-0" aria-hidden />
                <span>
                  Created by{' '}
                  {task.creator ? (
                    <Link href={`/staff/${task.creator.id}`} className="hover:text-foreground hover:underline">
                      {formatFullName(task.creator.first_name, task.creator.last_name)}
                    </Link>
                  ) : (
                    'Unknown'
                  )}
                  {isCreator && ' (you)'}
                </span>
              </p>

              {task.department && (
                <p className="flex items-center gap-2 text-muted-foreground">
                  <ClipboardList className="h-4 w-4 shrink-0" aria-hidden />
                  <Link
                    href={`/departments/${task.department.id}`}
                    className="hover:text-foreground hover:underline"
                  >
                    {task.department.name} ({task.department.code})
                  </Link>
                </p>
              )}

              <p className="text-xs text-muted-foreground">
                Created {formatDate(task.created_at)} · updated{' '}
                {formatDateTime(task.updated_at)}
              </p>
            </CardContent>
          </Card>

          {showSubmit && <TaskSubmitForm taskId={task.id} />}
          {showReview && <TaskReviewPanel taskId={task.id} status={task.status} />}

          {/* Submission history */}
          <Card>
            <CardHeader>
              <CardTitle>Submissions</CardTitle>
              <CardDescription>Completion attempts and their outcomes</CardDescription>
            </CardHeader>
            <CardContent>
              {submissions.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing submitted yet.</p>
              ) : (
                <ul className="space-y-3">
                  {submissions.map((submission) => (
                    <li key={submission.id} className="rounded-md border border-border p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium">
                          {submission.submitted_by
                            ? formatFullName(
                                submission.submitted_by.first_name,
                                submission.submitted_by.last_name,
                              )
                            : 'Unknown'}
                        </span>
                        <Badge variant={SUBMISSION_VARIANT[submission.status]}>
                          {SUBMISSION_LABELS[submission.status]}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {formatDateTime(submission.created_at)}
                        {submission.reviewed_at &&
                          submission.reviewed_by &&
                          ` · reviewed by ${formatFullName(submission.reviewed_by.first_name, submission.reviewed_by.last_name)}`}
                      </p>
                      {submission.notes && (
                        <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
                          {submission.notes}
                        </p>
                      )}
                      {submission.review_notes && (
                        <p className="mt-2 whitespace-pre-wrap text-sm text-destructive/90">
                          Review: {submission.review_notes}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
