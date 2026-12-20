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
  createDepartmentSchema,
  updateDepartmentSchema,
  type CreateDepartmentInput,
  type UpdateDepartmentInput,
} from '@rca/validation';
import {
  createDepartmentAction,
  updateDepartmentAction,
  type ActionResult,
} from './actions';

/** Candidate for department head / member pickers (active staff only). */
export interface ProfileOption {
  id: string;
  first_name: string;
  last_name: string;
  position: string | null;
}

/** The subset of a department record the edit form needs. */
export interface DepartmentEditTarget {
  id: string;
  name: string;
  code: string;
  description: string | null;
  head_id: string | null;
  is_active: boolean;
}

/**
 * Create / edit department form (FR-03).
 *
 * Validation runs client-side for immediate feedback and again inside the
 * server action — the server copy is the one that counts.
 */
export function DepartmentForm({
  mode,
  department,
  profileOptions = [],
  onDone,
  onCancel,
}: {
  mode: 'create' | 'edit';
  department?: DepartmentEditTarget;
  profileOptions?: ProfileOption[];
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);

  const isEdit = mode === 'edit' && department;

  const createForm = useForm<CreateDepartmentInput>({
    resolver: zodResolver(createDepartmentSchema),
    defaultValues: {
      name: '',
      code: '',
      description: '',
      headId: '',
    },
  });

  const editForm = useForm<UpdateDepartmentInput>({
    resolver: zodResolver(updateDepartmentSchema),
    defaultValues: {
      name: department?.name ?? '',
      code: department?.code ?? '',
      description: department?.description ?? '',
      headId: department?.head_id ?? '',
      isActive: department?.is_active ?? true,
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

  const onCreateSubmit = async (values: CreateDepartmentInput) => {
    handleResult(await createDepartmentAction(values));
  };

  const onEditSubmit = async (values: UpdateDepartmentInput) => {
    if (!department) return;
    handleResult(await updateDepartmentAction(department.id, values));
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

  const headSelect = (form: typeof createForm | typeof editForm) => {
    // Create/edit useForm instances don't share a value type, so their
    // register signatures don't unify — narrow to the create form's (both
    // schemas declare `headId`).
    const register = form.register as typeof createForm.register;
    return (
      <Field
        id="headId"
        label="Head of department"
        hint="Optional — the person accountable for this department."
      >
        <Select id="headId" {...register('headId')}>
          <option value="">No head of department</option>
          {profileOptions.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.first_name} {profile.last_name}
              {profile.position ? ` — ${profile.position}` : ''}
            </option>
          ))}
        </Select>
      </Field>
    );
  };

  if (isEdit) {
    return (
      <form onSubmit={editForm.handleSubmit(onEditSubmit)} noValidate className="space-y-4">
        {errorBanner}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="name"
            label="Department name"
            error={editForm.formState.errors.name?.message}
            required
          >
            <Input
              id="name"
              invalid={!!editForm.formState.errors.name}
              {...editForm.register('name')}
            />
          </Field>
          <Field
            id="code"
            label="Code"
            error={editForm.formState.errors.code?.message}
            hint="Uppercase letters, numbers, - and _ (max 12)."
            required
          >
            <Input
              id="code"
              placeholder="OPS"
              invalid={!!editForm.formState.errors.code}
              {...editForm.register('code')}
            />
          </Field>
        </div>

        <Field
          id="description"
          label="Description"
          error={editForm.formState.errors.description?.message}
        >
          <Textarea
            id="description"
            rows={3}
            placeholder="What this department is responsible for"
            {...editForm.register('description')}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          {headSelect(editForm)}
          <Field id="isActive" label="Department active">
            <div className="flex items-center gap-2 pt-1">
              <Input
                id="isActive"
                type="checkbox"
                className="h-4 w-4"
                {...editForm.register('isActive')}
              />
              <span className="text-sm text-muted-foreground">
                Members can be assigned to this department
              </span>
            </div>
          </Field>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          {onCancel && (
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
          )}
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
        <Field
          id="name"
          label="Department name"
          error={createForm.formState.errors.name?.message}
          required
        >
          <Input
            id="name"
            placeholder="e.g. Operations"
            invalid={!!createForm.formState.errors.name}
            {...createForm.register('name')}
          />
        </Field>
        <Field
          id="code"
          label="Code"
          error={createForm.formState.errors.code?.message}
          hint="Uppercase letters, numbers, - and _ (max 12)."
          required
        >
          <Input
            id="code"
            placeholder="OPS"
            invalid={!!createForm.formState.errors.code}
            {...createForm.register('code')}
          />
        </Field>
      </div>

      <Field
        id="description"
        label="Description"
        error={createForm.formState.errors.description?.message}
      >
        <Textarea
          id="description"
          rows={3}
          placeholder="What this department is responsible for"
          {...createForm.register('description')}
        />
      </Field>

      {headSelect(createForm)}

      <div className="flex justify-end gap-2 pt-2">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={createForm.formState.isSubmitting}>
          Create department
        </Button>
      </div>
    </form>
  );
}
