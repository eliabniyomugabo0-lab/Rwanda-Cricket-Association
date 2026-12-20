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
import { EVENT_STATUS_LABELS } from '@rca/shared';
import { EVENT_STATUSES } from '@rca/types';
import {
  createEventSchema,
  updateEventSchema,
  type CreateEventInput,
  type UpdateEventInput,
} from '@rca/validation';
import { createEventAction, updateEventAction, type ActionResult } from './actions';
import type { EventRow } from './event-directory';

/**
 * `datetime-local` inputs speak local wall time (`2026-12-11T09:30`) while the
 * shared schemas require an ISO instant with an offset. The form therefore
 * stores ISO strings in React Hook Form state and converts only at the input
 * boundary, so validation always runs against what the server will persist.
 */
function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

function toIso(local: string): string {
  if (!local) return '';
  const date = new Date(local);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

interface DateTimeFieldProps {
  id: string;
  label: string;
  value: string;
  error?: string;
  required?: boolean;
  onChange: (value: string) => void;
}

function DateTimeField({ id, label, value, error, required, onChange }: DateTimeFieldProps) {
  return (
    <Field id={id} label={label} error={error} required={required}>
      <Input
        id={id}
        type="datetime-local"
        invalid={!!error}
        value={toLocalInput(value)}
        onChange={(event) => onChange(toIso(event.target.value))}
      />
    </Field>
  );
}

/**
 * Create / edit event form (FR-06).
 *
 * Validation runs client-side for immediate feedback and again inside the
 * server action — the server copy is the one that counts.
 */
export function EventForm({
  mode,
  event,
  onDone,
  onCancel,
}: {
  mode: 'create' | 'edit';
  event?: EventRow;
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);

  const createForm = useForm<z.input<typeof createEventSchema>, any, CreateEventInput>({
    resolver: zodResolver(createEventSchema),
    defaultValues: {
      title: '',
      description: '',
      startDate: '',
      endDate: '',
      location: '',
      status: 'draft',
    },
  });

  const editForm = useForm<UpdateEventInput>({
    resolver: zodResolver(updateEventSchema),
    defaultValues: {
      title: event?.title ?? '',
      description: event?.description ?? '',
      startDate: event?.start_date ?? '',
      endDate: event?.end_date ?? '',
      location: event?.location ?? '',
      status: event?.status ?? 'draft',
    },
  });

  const handleResult = (result: ActionResult) => {
    if (!result.ok) {
      setServerError(result.error?.message ?? 'Something went wrong.');
      return false;
    }
    setServerError(null);
    onDone?.();
    router.refresh();
    return true;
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

  const statusField = (form: typeof createForm | typeof editForm) => (
    <Field id="status" label="Status">
      <Select id="status" {...form.register('status')}>
        {EVENT_STATUSES.map((status) => (
          <option key={status} value={status}>
            {EVENT_STATUS_LABELS[status]}
          </option>
        ))}
      </Select>
    </Field>
  );

  const onEditSubmit = async (values: UpdateEventInput) => {
    if (!event) return;
    handleResult(await updateEventAction(event.id, values));
  };

  const onCreateSubmit = async (values: CreateEventInput) => {
    handleResult(await createEventAction(values));
  };

  const cancel =
    onCancel && (
      <Button type="button" variant="outline" onClick={onCancel}>
        Cancel
      </Button>
    );

  if (mode === 'edit') {
    return (
      <form onSubmit={editForm.handleSubmit(onEditSubmit)} noValidate className="space-y-4">
        {errorBanner}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="title"
            label="Title"
            error={editForm.formState.errors.title?.message}
            required
          >
            <Input
              id="title"
              invalid={!!editForm.formState.errors.title}
              placeholder="e.g. Kigali T20 Tournament"
              {...editForm.register('title')}
            />
          </Field>
          <Field id="location" label="Location" error={editForm.formState.errors.location?.message}>
            <Input
              id="location"
              placeholder="e.g. Gahanga Cricket Stadium"
              {...editForm.register('location')}
            />
          </Field>
          <DateTimeField
            id="startDate"
            label="Starts"
            required
            value={editForm.watch('startDate') ?? ''}
            error={editForm.formState.errors.startDate?.message}
            onChange={(value) => {
              editForm.setValue('startDate', value, { shouldDirty: true });
              editForm.clearErrors(['startDate', 'endDate']);
            }}
          />
          <DateTimeField
            id="endDate"
            label="Ends"
            value={editForm.watch('endDate') ?? ''}
            error={editForm.formState.errors.endDate?.message}
            onChange={(value) => {
              editForm.setValue('endDate', value, { shouldDirty: true });
              editForm.clearErrors(['startDate', 'endDate']);
            }}
          />
          {statusField(editForm)}
        </div>

        <Field
          id="description"
          label="Description"
          error={editForm.formState.errors.description?.message}
        >
          <Textarea
            id="description"
            rows={4}
            placeholder="What is this event about?"
            {...editForm.register('description')}
          />
        </Field>

        <div className="flex justify-end gap-2 pt-2">
          {cancel}
          <Button type="submit" loading={editForm.formState.isSubmitting}>
            Save changes
          </Button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={createForm.handleSubmit(onCreateSubmit)} noValidate className="space-y-4">
      {errorBanner}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="title" label="Title" error={createForm.formState.errors.title?.message} required>
          <Input
            id="title"
            invalid={!!createForm.formState.errors.title}
            placeholder="e.g. Kigali T20 Tournament"
            {...createForm.register('title')}
          />
        </Field>
        <Field id="location" label="Location" error={createForm.formState.errors.location?.message}>
          <Input
            id="location"
            placeholder="e.g. Gahanga Cricket Stadium"
            {...createForm.register('location')}
          />
        </Field>
        <DateTimeField
          id="startDate"
          label="Starts"
          required
          value={createForm.watch('startDate')}
          error={createForm.formState.errors.startDate?.message}
          onChange={(value) => {
            createForm.setValue('startDate', value, { shouldDirty: true });
            createForm.clearErrors(['startDate', 'endDate']);
          }}
        />
        <DateTimeField
          id="endDate"
          label="Ends"
          value={createForm.watch('endDate') ?? ''}
          error={createForm.formState.errors.endDate?.message}
          onChange={(value) => {
            createForm.setValue('endDate', value, { shouldDirty: true });
            createForm.clearErrors(['startDate', 'endDate']);
          }}
        />
        {statusField(createForm)}
      </div>

      <Field
        id="description"
        label="Description"
        error={createForm.formState.errors.description?.message}
      >
        <Textarea
          id="description"
          rows={4}
          placeholder="What is this event about?"
          {...createForm.register('description')}
        />
      </Field>

      <div className="flex justify-end gap-2 pt-2">
        {cancel}
        <Button type="submit" loading={createForm.formState.isSubmitting}>
          Create event
        </Button>
      </div>
    </form>
  );
}
