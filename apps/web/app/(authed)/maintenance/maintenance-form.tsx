'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { MAINTENANCE_PRIORITY_LABELS } from '@rca/shared';
import { MAINTENANCE_PRIORITIES } from '@rca/types';
import {
  createMaintenanceSchema,
  type CreateMaintenanceInput,
} from '@rca/validation';
import { createMaintenanceAction, type ActionResult } from './actions';

export interface FacilityOption {
  id: string;
  name: string;
}

export interface StaffOption {
  id: string;
  label: string;
}

/**
 * Report-an-issue form (FR-06). The assignee picker is only rendered for
 * users who can actually set it (`maintenance.manage`).
 */
export function MaintenanceForm({
  facilities,
  staff = [],
  showAssignee = false,
  onDone,
  onCancel,
}: {
  facilities: FacilityOption[];
  staff?: StaffOption[];
  showAssignee?: boolean;
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm<z.input<typeof createMaintenanceSchema>, any, CreateMaintenanceInput>({
    resolver: zodResolver(createMaintenanceSchema),
    defaultValues: {
      facilityId: '',
      title: '',
      description: '',
      priority: 'medium',
      assignedTo: '',
      scheduledDate: '',
    },
  });

  const onSubmit = async (values: CreateMaintenanceInput) => {
    const result: ActionResult = await createMaintenanceAction(values);
    if (!result.ok) {
      setServerError(result.error?.message ?? 'Something went wrong.');
      return;
    }
    setServerError(null);
    onDone?.();
    router.refresh();
  };

  const errorBanner = serverError && (
    <div
      role="alert"
      className="mb-4 flex items-start gap-2 rounded-md border border-destructive-border bg-destructive-bg px-3 py-2 text-sm text-destructive"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span>{serverError}</span>
    </div>
  );

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
      {errorBanner}

      <Field
        id="facilityId"
        label="Facility"
        error={form.formState.errors.facilityId?.message}
        hint="Leave as “No facility” only when describing a general issue"
      >
        <Select id="facilityId" {...form.register('facilityId')}>
          <option value="">No facility</option>
          {facilities.map((facility) => (
            <option key={facility.id} value={facility.id}>
              {facility.name}
            </option>
          ))}
        </Select>
      </Field>

      <Field
        id="title"
        label="Issue summary"
        error={form.formState.errors.title?.message}
        required
      >
        <Input
          id="title"
          placeholder="e.g. Broken sight-screen netting"
          invalid={!!form.formState.errors.title}
          {...form.register('title')}
        />
      </Field>

      <Field
        id="description"
        label="Description"
        error={form.formState.errors.description?.message}
        hint="What is wrong, where exactly, and how urgent it feels"
      >
        <Textarea
          id="description"
          rows={4}
          placeholder="Describe the problem"
          {...form.register('description')}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="priority" label="Priority" error={form.formState.errors.priority?.message}>
          <Select id="priority" {...form.register('priority')}>
            {MAINTENANCE_PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {MAINTENANCE_PRIORITY_LABELS[priority]}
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

        {showAssignee && (
          <Field
            id="assignedTo"
            label="Assign to"
            error={form.formState.errors.assignedTo?.message}
          >
            <Select id="assignedTo" {...form.register('assignedTo')}>
              <option value="">Unassigned</option>
              {staff.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>

      <div className="flex justify-end gap-2 pt-2">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={form.formState.isSubmitting}>
          Report issue
        </Button>
      </div>
    </form>
  );
}
