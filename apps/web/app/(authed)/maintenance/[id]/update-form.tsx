'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import {
  MAINTENANCE_PRIORITY_LABELS,
  MAINTENANCE_STATUS_LABELS,
} from '@rca/shared';
import { MAINTENANCE_PRIORITIES, MAINTENANCE_STATUSES } from '@rca/types';
import {
  updateMaintenanceSchema,
  type UpdateMaintenanceInput,
} from '@rca/validation';
import { updateMaintenanceAction, type ActionResult } from '../actions';

export interface MaintenanceDetailRow {
  id: string;
  reference: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  assigned_to: string | null;
  scheduled_date: string | null;
  resolution_notes: string | null;
}

export interface StaffOption {
  id: string;
  label: string;
}

/**
 * Inline update panel for maintenance managers (FR-06): status, priority,
 * assignee, schedule and resolution notes — validated by the shared schema
 * and again by RLS.
 */
export function MaintenanceUpdateForm({
  request,
  staff,
  onDone,
}: {
  request: MaintenanceDetailRow;
  staff: StaffOption[];
  onDone?: () => void;
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm<UpdateMaintenanceInput>({
    resolver: zodResolver(updateMaintenanceSchema),
    defaultValues: {
      status: request.status as never,
      priority: request.priority as never,
      assignedTo: request.assigned_to ?? '',
      scheduledDate: request.scheduled_date ?? '',
      resolutionNotes: request.resolution_notes ?? '',
    },
  });

  const onSubmit = async (values: UpdateMaintenanceInput) => {
    const result: ActionResult = await updateMaintenanceAction(request.id, values);
    if (!result.ok) {
      setServerError(result.error?.message ?? 'Something went wrong.');
      return;
    }
    setServerError(null);
    onDone?.();
    router.refresh();
  };

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
      {serverError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-destructive-border bg-destructive-bg px-3 py-2 text-sm text-destructive"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{serverError}</span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="status" label="Status" error={form.formState.errors.status?.message}>
          <Select id="status" {...form.register('status')}>
            {MAINTENANCE_STATUSES.map((value) => (
              <option key={value} value={value}>
                {MAINTENANCE_STATUS_LABELS[value]}
              </option>
            ))}
          </Select>
        </Field>

        <Field id="priority" label="Priority" error={form.formState.errors.priority?.message}>
          <Select id="priority" {...form.register('priority')}>
            {MAINTENANCE_PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {MAINTENANCE_PRIORITY_LABELS[value]}
              </option>
            ))}
          </Select>
        </Field>

        <Field id="assignedTo" label="Assign to" error={form.formState.errors.assignedTo?.message}>
          <Select id="assignedTo" {...form.register('assignedTo')}>
            <option value="">Unassigned</option>
            {staff.map((member) => (
              <option key={member.id} value={member.id}>
                {member.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field
          id="scheduledDate"
          label="Scheduled date"
          error={form.formState.errors.scheduledDate?.message}
        >
          <Input id="scheduledDate" type="date" {...form.register('scheduledDate')} />
        </Field>
      </div>

      <Field
        id="resolutionNotes"
        label="Resolution notes"
        error={form.formState.errors.resolutionNotes?.message}
        hint="What was done to fix it — required in practice when marking completed"
      >
        <Textarea
          id="resolutionNotes"
          rows={3}
          placeholder="e.g. Netting replaced and tensioned on 12 Dec"
          {...form.register('resolutionNotes')}
        />
      </Field>

      <div className="flex justify-end gap-2 pt-2">
        <Button type="submit" loading={form.formState.isSubmitting}>
          Save update
        </Button>
      </div>
    </form>
  );
}
