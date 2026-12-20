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
import { TASK_PRIORITY_LABELS, TASK_SOURCE_LABELS } from '@rca/shared';
import { TASK_PRIORITIES as PRIORITY_VALUES, TASK_SOURCES as SOURCE_VALUES } from '@rca/types';
import { createTaskSchema, type CreateTaskInput } from '@rca/validation';
import { createTaskAction, type ActionResult } from './actions';

interface DepartmentOption {
  id: string;
  name: string;
}

interface AssigneeOption {
  id: string;
  first_name: string;
  last_name: string;
  position: string | null;
}

/**
 * Create task form (FR-04).
 *
 * Validation runs client-side for immediate feedback and again inside the
 * server action — the server copy is the one that counts.
 */
export function TaskForm({
  departments = [],
  assignees = [],
  onDone,
  onCancel,
}: {
  departments?: DepartmentOption[];
  assignees?: AssigneeOption[];
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);

  // zodResolver returns Resolver<z.input, …, z.output>: the form must be
  // keyed on the schema's INPUT type and transformed to its OUTPUT type.
  const form = useForm<z.input<typeof createTaskSchema>, any, CreateTaskInput>({
    resolver: zodResolver(createTaskSchema),
    defaultValues: {
      title: '',
      description: '',
      priority: 'medium',
      source: 'operations',
      departmentId: '',
      assigneeIds: [],
      startDate: '',
      dueDate: '',
      status: 'draft',
    },
  });

  const assigneeIds = form.watch('assigneeIds');
  // The error for an array field may be typed as a merged array shape
  // depending on RHF's version — narrow it to the message we render.
  const assigneeIdsMessage = (
    form.formState.errors.assigneeIds as { message?: string } | undefined
  )?.message;

  const toggleAssignee = (id: string, checked: boolean) => {
    const current = form.watch('assigneeIds');
    form.setValue(
      'assigneeIds',
      checked ? [...current, id] : current.filter((value) => value !== id),
      { shouldValidate: true, shouldDirty: true },
    );
  };

  const onSubmit = async (values: CreateTaskInput) => {
    const result: ActionResult = await createTaskAction(values);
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

      <Field
        id="title"
        label="Title"
        error={form.formState.errors.title?.message}
        required
      >
        <Input
          id="title"
          placeholder="e.g. Prepare Gahanga pitch for Saturday"
          invalid={!!form.formState.errors.title}
          {...form.register('title')}
        />
      </Field>

      <Field
        id="description"
        label="Description"
        error={form.formState.errors.description?.message}
      >
        <Textarea
          id="description"
          rows={3}
          placeholder="What needs to happen, and what “done” looks like"
          {...form.register('description')}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id="priority"
          label="Priority"
          error={form.formState.errors.priority?.message}
          required
        >
          <Select id="priority" {...form.register('priority')}>
            {PRIORITY_VALUES.map((priority) => (
              <option key={priority} value={priority}>
                {TASK_PRIORITY_LABELS[priority]}
              </option>
            ))}
          </Select>
        </Field>

        <Field id="source" label="Source" error={form.formState.errors.source?.message}>
          <Select id="source" {...form.register('source')}>
            {SOURCE_VALUES.map((source) => (
              <option key={source} value={source}>
                {TASK_SOURCE_LABELS[source]}
              </option>
            ))}
          </Select>
        </Field>

        <Field
          id="departmentId"
          label="Department"
          error={form.formState.errors.departmentId?.message}
        >
          <Select id="departmentId" {...form.register('departmentId')}>
            <option value="">No department</option>
            {departments.map((department) => (
              <option key={department.id} value={department.id}>
                {department.name}
              </option>
            ))}
          </Select>
        </Field>

        <div />

        <Field
          id="startDate"
          label="Start date"
          error={form.formState.errors.startDate?.message}
        >
          <Input id="startDate" type="date" {...form.register('startDate')} />
        </Field>

        <Field
          id="dueDate"
          label="Due date"
          error={form.formState.errors.dueDate?.message}
        >
          <Input
            id="dueDate"
            type="date"
            invalid={!!form.formState.errors.dueDate}
            {...form.register('dueDate')}
          />
        </Field>
      </div>

      <Field
        id="assignees"
        label="Assignees"
        error={assigneeIdsMessage ?? null}
        hint="At least one — assignees receive a notification."
        required
      >
        <div
          className={`max-h-48 overflow-y-auto rounded-md border border-input p-2 ${
            assigneeIdsMessage ? 'border-destructive-border bg-destructive-bg/30' : ''
          }`}
        >
          {assignees.length === 0 ? (
            <p className="px-1 py-2 text-sm text-muted-foreground">
              No staff members are available to assign.
            </p>
          ) : (
            <ul className="space-y-1">
              {assignees.map((assignee) => (
                <li key={assignee.id}>
                  <label
                    htmlFor={`assignee-${assignee.id}`}
                    className="flex cursor-pointer items-center gap-2 rounded px-1 py-1.5 text-sm hover:bg-muted focus-ring"
                  >
                    <Input
                      id={`assignee-${assignee.id}`}
                      type="checkbox"
                      className="h-4 w-4"
                      checked={assigneeIds.includes(assignee.id)}
                      onChange={(event) => toggleAssignee(assignee.id, event.target.checked)}
                    />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {assignee.first_name} {assignee.last_name}
                      </span>
                      {assignee.position && (
                        <span className="block truncate text-xs text-muted-foreground">
                          {assignee.position}
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Field>

      <div className="flex justify-end gap-2 pt-2">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={form.formState.isSubmitting}>
          Create task
        </Button>
      </div>
    </form>
  );
}
