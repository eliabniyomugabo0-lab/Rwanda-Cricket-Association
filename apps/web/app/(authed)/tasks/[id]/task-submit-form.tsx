'use client';

import { AlertTriangle, Upload } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { submitTaskAction, type ActionResult } from '../actions';

/**
 * Completion submission (FR-04): the assignee records what was done and
 * hands the task to review. Shown only when the workflow allows
 * `in_progress → submitted`.
 */
export function TaskSubmitForm({ taskId }: { taskId: string }) {
  const router = useRouter();
  const [notes, setNotes] = useState('');
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    setSubmitting(true);
    setServerError(null);
    const result: ActionResult = await submitTaskAction(taskId, { notes, attachmentIds: [] });
    setSubmitting(false);

    if (!result.ok) {
      setServerError(result.error?.message ?? 'Could not submit the task.');
      return;
    }
    setNotes('');
    router.refresh();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Submit for review</CardTitle>
        <CardDescription>
          Tell the reviewer what was done — they will approve or reject the submission.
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

        <Field id="submissionNotes" label="Completion notes" hint="Optional.">
          <Textarea
            id="submissionNotes"
            rows={4}
            placeholder="What was completed, and anything the reviewer should check"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </Field>

        <div className="flex justify-end">
          <Button loading={submitting} onClick={() => void submit()}>
            <Upload className="h-4 w-4" aria-hidden />
            Submit for review
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
