'use client';

import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { isReviewable } from '@rca/shared';
import type { TaskStatus } from '@rca/types';
import { reviewTaskAction, type ActionResult } from '../actions';

/**
 * Reviewer panel — rendered only for holders of `task.review` while the
 * task is `submitted` or `under_review`.
 */
export function TaskReviewPanel({ taskId, status }: { taskId: string; status: TaskStatus }) {
  const router = useRouter();
  const [notes, setNotes] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  if (!isReviewable(status)) return null;

  const decide = async (decision: 'approve' | 'reject') => {
    setBusy(true);
    setServerError(null);
    const result: ActionResult = await reviewTaskAction(taskId, { decision, notes });
    setBusy(false);

    if (!result.ok) {
      setServerError(result.error?.message ?? 'Could not record the decision.');
      setRejectOpen(false);
      return;
    }
    setRejectOpen(false);
    setNotes('');
    router.refresh();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Review</CardTitle>
        <CardDescription>
          {status === 'submitted'
            ? 'Intake check: accept the submission for review, or send it back.'
            : 'Sign-off: approve the work as complete, or reject it with feedback.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {serverError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-destructive-border bg-destructive-bg px-3 py-2 text-sm text-destructive"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>{serverError}</span>
          </div>
        )}

        <Field id="reviewNotes" label="Review notes" hint="Optional — shared with the assignee.">
          <Textarea
            id="reviewNotes"
            rows={3}
            placeholder="What was checked, what still needs work"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </Field>

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="destructive" disabled={busy} onClick={() => setRejectOpen(true)}>
            <XCircle className="h-4 w-4" aria-hidden />
            Reject
          </Button>
          <Button loading={busy} onClick={() => void decide('approve')}>
            <CheckCircle2 className="h-4 w-4" aria-hidden />
            {status === 'submitted' ? 'Accept for review' : 'Approve'}
          </Button>
        </div>
      </CardContent>

      <ConfirmDialog
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        onConfirm={() => void decide('reject')}
        title="Reject this task?"
        message="The task moves to Rejected so the assignee can act on your notes and submit again."
        confirmLabel="Reject"
        destructive
        loading={busy}
      />
    </Card>
  );
}
