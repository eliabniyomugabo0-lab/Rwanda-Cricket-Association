'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { TaskStatusBadge } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { TASK_STATUS_LABELS } from '@rca/shared';
import type { TaskStatus } from '@rca/types';
import { updateTaskStatusAction, type ActionResult } from '../actions';

const DESTRUCTIVE: readonly TaskStatus[] = ['rejected', 'cancelled'];

/**
 * Status action bar: only the transitions allowed by
 * `allowedTransitions(status, canReview, canAssign)` are offered, and every
 * move goes through a confirmation dialog.
 */
export function TaskActions({
  taskId,
  status,
  transitions,
}: {
  taskId: string;
  status: TaskStatus;
  transitions: TaskStatus[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState<TaskStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const apply = async () => {
    if (!pending) return;
    setBusy(true);
    setError(null);
    const result: ActionResult = await updateTaskStatusAction(taskId, { status: pending });
    setBusy(false);

    if (!result.ok) {
      setError(result.error?.message ?? 'Could not update the task status.');
      setPending(null);
      return;
    }
    setPending(null);
    router.refresh();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Status</CardTitle>
        <CardDescription>
          {transitions.length > 0
            ? 'Move the task to the next step in its workflow.'
            : 'No further actions are available from this status.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">Currently</span>
          <TaskStatusBadge status={status} />
        </div>

        {transitions.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {transitions.map((next) => (
              <Button
                key={next}
                variant={DESTRUCTIVE.includes(next) ? 'destructive' : 'outline'}
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setPending(next);
                }}
              >
                {TASK_STATUS_LABELS[next]}
              </Button>
            ))}
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </CardContent>

      <ConfirmDialog
        open={pending !== null}
        onClose={() => setPending(null)}
        onConfirm={apply}
        title={pending ? `Move to ${TASK_STATUS_LABELS[pending]}?` : 'Update status'}
        message={
          pending
            ? `This task will move from ${TASK_STATUS_LABELS[status]} to ${TASK_STATUS_LABELS[pending]}. Everyone involved is notified.`
            : ''
        }
        confirmLabel={pending ? TASK_STATUS_LABELS[pending] : 'Confirm'}
        destructive={pending !== null && DESTRUCTIVE.includes(pending)}
        loading={busy}
      />
    </Card>
  );
}
