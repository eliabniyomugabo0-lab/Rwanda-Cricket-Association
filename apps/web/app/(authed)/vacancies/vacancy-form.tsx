'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/label';
import { Input, Select, Textarea } from '@/components/ui/input';
import { EMPLOYMENT_TYPES } from '@rca/types';
import { vacancySchema, type VacancyInput } from '@rca/validation';
import { createVacancyAction } from './actions';
import type { ActionResult } from '../staff/actions';

const humanize = (value: string) =>
  value.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export function VacancyForm({
  departments = [],
  onDone,
  onCancel,
}: {
  departments?: { id: string; name: string }[];
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm<z.input<typeof vacancySchema>, any, VacancyInput>({
    resolver: zodResolver(vacancySchema),
    defaultValues: {
      title: '',
      departmentId: '',
      description: '',
      qualifications: '',
      employmentType: '',
      positionsCount: 1,
      closingDate: '',
    },
  });

  const onSubmit = async (values: VacancyInput) => {
    const result: ActionResult = await createVacancyAction(values);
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
        <Field id="vacTitle" label="Position title" error={form.formState.errors.title?.message} required>
          <Input id="vacTitle" invalid={!!form.formState.errors.title} {...form.register('title')} />
        </Field>
        <Field id="vacDepartment" label="Department" error={form.formState.errors.departmentId?.message}>
          <Select id="vacDepartment" {...form.register('departmentId')}>
            <option value="">No department</option>
            {departments.map((dept) => (
              <option key={dept.id} value={dept.id}>{dept.name}</option>
            ))}
          </Select>
        </Field>
        <Field id="vacType" label="Employment type" error={form.formState.errors.employmentType?.message}>
          <Select id="vacType" {...form.register('employmentType')}>
            <option value="">Full-time</option>
            {EMPLOYMENT_TYPES.map((t) => (
              <option key={t} value={t}>{humanize(t)}</option>
            ))}
          </Select>
        </Field>
        <Field id="vacCount" label="Open positions" error={form.formState.errors.positionsCount?.message}>
          <Input id="vacCount" type="number" min={1} max={100} {...form.register('positionsCount', { setValueAs: (value: string) => (value === '' ? undefined : Number(value)) })} />
        </Field>
        <Field id="vacClosing" label="Closing date (optional)" error={form.formState.errors.closingDate?.message}>
          <Input id="vacClosing" type="date" {...form.register('closingDate')} />
        </Field>
      </div>

      <Field id="vacDescription" label="Job description" error={form.formState.errors.description?.message}>
        <Textarea id="vacDescription" rows={4} {...form.register('description')} />
      </Field>
      <Field id="vacQualifications" label="Required qualifications" error={form.formState.errors.qualifications?.message}>
        <Textarea id="vacQualifications" rows={3} {...form.register('qualifications')} />
      </Field>

      <div className="flex justify-end gap-2 pt-2">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={form.formState.isSubmitting}>
          Post vacancy
        </Button>
      </div>
    </form>
  );
}
