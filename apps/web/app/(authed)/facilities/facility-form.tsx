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
import {
  FACILITY_CONDITION_LABELS,
  FACILITY_STATUS_LABELS,
  FACILITY_TYPE_LABELS,
} from '@rca/shared';
import {
  FACILITY_CONDITIONS,
  FACILITY_STATUSES,
  FACILITY_TYPES,
} from '@rca/types';
import {
  createFacilitySchema,
  updateFacilitySchema,
  type CreateFacilityInput,
  type UpdateFacilityInput,
} from '@rca/validation';
import { createFacilityAction, updateFacilityAction, type ActionResult } from './actions';

/** Row shape the edit mode seeds its defaults from. */
export interface FacilityFormRow {
  id: string;
  name: string;
  type: string;
  location: string | null;
  condition: string;
  status: string;
  capacity: number | null;
  description: string | null;
}

/**
 * Create / edit facility form (FR-06).
 * Validation runs client-side for feedback and again inside the action.
 */
export function FacilityForm({
  mode,
  facility,
  onDone,
  onCancel,
}: {
  mode: 'create' | 'edit';
  facility?: FacilityFormRow;
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);

  // NaN (an emptied number input) is mapped to undefined so the schema sees
  // "not provided" instead of a failed coercion.
  const normaliseCapacity = <T extends { capacity?: number | string }>(values: T): T => ({
    ...values,
    capacity: Number.isFinite(values.capacity as number)
      ? (values.capacity as number)
      : undefined,
  });

  const createForm = useForm<z.input<typeof createFacilitySchema>, any, CreateFacilityInput>({
    resolver: zodResolver(createFacilitySchema),
    defaultValues: {
      name: '',
      type: 'ground',
      location: '',
      condition: 'good',
      status: 'operational',
      capacity: undefined,
      description: '',
    },
  });

  const editForm = useForm<z.input<typeof updateFacilitySchema>, any, UpdateFacilityInput>({
    resolver: zodResolver(updateFacilitySchema),
    defaultValues: {
      name: facility?.name ?? '',
      type: (facility?.type as never) ?? 'ground',
      location: facility?.location ?? '',
      condition: (facility?.condition as never) ?? 'good',
      status: (facility?.status as never) ?? 'operational',
      capacity: facility?.capacity ?? undefined,
      description: facility?.description ?? '',
    },
  });

  const handleResult = (result: ActionResult) => {
    if (!result.ok) {
      setServerError(result.error?.message ?? 'Something went wrong.');
      return;
    }
    setServerError(null);
    onDone?.();
    router.refresh();
  };

  const onCreateSubmit = async (values: CreateFacilityInput) => {
    handleResult(await createFacilityAction(normaliseCapacity(values)));
  };

  const onEditSubmit = async (values: UpdateFacilityInput) => {
    if (!facility) return;
    handleResult(await updateFacilityAction(facility.id, normaliseCapacity(values)));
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

  const form = mode === 'edit' ? editForm : createForm;
  const onSubmit = mode === 'edit' ? editForm.handleSubmit(onEditSubmit) : createForm.handleSubmit(onCreateSubmit);

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {errorBanner}

      <Field
        id="name"
        label="Facility name"
        error={form.formState.errors.name?.message}
        required
      >
        <Input
          id="name"
          placeholder="e.g. Gahanga Main Ground"
          invalid={!!form.formState.errors.name}
          {...form.register('name')}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="type" label="Type" error={form.formState.errors.type?.message}>
          <Select id="type" {...form.register('type')}>
            {FACILITY_TYPES.map((type) => (
              <option key={type} value={type}>
                {FACILITY_TYPE_LABELS[type]}
              </option>
            ))}
          </Select>
        </Field>

        <Field id="capacity" label="Capacity" error={form.formState.errors.capacity?.message}>
          <Input
            id="capacity"
            type="number"
            min={0}
            placeholder="e.g. 500"
            {...form.register('capacity', {
              setValueAs: (value: string) => (value === '' ? undefined : Number(value)),
            })}
          />
        </Field>

        <Field id="location" label="Location" error={form.formState.errors.location?.message}>
          <Input id="location" placeholder="e.g. Kigali" {...form.register('location')} />
        </Field>

        <Field id="condition" label="Condition" error={form.formState.errors.condition?.message}>
          <Select id="condition" {...form.register('condition')}>
            {FACILITY_CONDITIONS.map((condition) => (
              <option key={condition} value={condition}>
                {FACILITY_CONDITION_LABELS[condition]}
              </option>
            ))}
          </Select>
        </Field>

        <Field id="status" label="Operational status" error={form.formState.errors.status?.message}>
          <Select id="status" {...form.register('status')}>
            {FACILITY_STATUSES.map((status) => (
              <option key={status} value={status}>
                {FACILITY_STATUS_LABELS[status]}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <Field id="description" label="Description" error={form.formState.errors.description?.message}>
        <Textarea
          id="description"
          rows={3}
          placeholder="What is this facility used for?"
          {...form.register('description')}
        />
      </Field>

      <div className="flex justify-end gap-2 pt-2">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={form.formState.isSubmitting}>
          {mode === 'edit' ? 'Save changes' : 'Create facility'}
        </Button>
      </div>
    </form>
  );
}
