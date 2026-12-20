'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/label';
import { Input, Select } from '@/components/ui/input';
import { SYSTEM_ROLES, type DocumentCategoryRecord, type DocumentWorkflow, type WorkflowStep } from '@rca/types';
import { workflowSchema, workflowKindEnum, type WorkflowInput } from '@rca/validation';
import {
  createWorkflowAction,
  deleteWorkflowAction,
  setWorkflowActiveAction,
} from '../../../documents/actions';

const humanize = (value: string) =>
  value.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export type WorkflowWithSteps = DocumentWorkflow & { steps: WorkflowStep[] };

export function WorkflowManager({
  workflows,
  categories,
  departments,
  users,
}: {
  workflows: WorkflowWithSteps[];
  categories: DocumentCategoryRecord[];
  departments: { id: string; name: string }[];
  users: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const form = useForm<z.input<typeof workflowSchema>, any, WorkflowInput>({
    resolver: zodResolver(workflowSchema),
    defaultValues: {
      categoryId: '',
      departmentId: '',
      name: '',
      isActive: true,
      steps: [{ kind: 'review', title: '', assigneeKind: 'role', assigneeRef: '', required: true }],
    },
  });
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'steps' });

  const run = async (fn: () => Promise<{ ok: boolean; error?: { message: string } }>) => {
    setBusy(true);
    setError(null);
    const result = await fn();
    setBusy(false);
    if (!result.ok) {
      setError(result.error?.message ?? 'Something went wrong.');
      return false;
    }
    router.refresh();
    return true;
  };

  const onSubmit = async (values: WorkflowInput) => {
    if (await run(() => createWorkflowAction(values))) {
      setShowForm(false);
      form.reset();
    }
  };

  const categoryName = (id: string) => categories.find((c) => c.id === id)?.display_name ?? id;
  const deptName = (id: string | null) =>
    id ? (departments.find((d) => d.id === id)?.name ?? id) : 'All departments';

  return (
    <div className="space-y-6">
      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive-border bg-destructive-bg px-3 py-2 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </p>
      )}

      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Workflows snapshot onto each document at submission — editing a workflow never rewrites in-flight documents.
        </p>
        {!showForm && (
          <Button size="sm" onClick={() => setShowForm(true)}>
            <Plus className="h-4 w-4" aria-hidden /> New workflow
          </Button>
        )}
      </div>

      {showForm && (
        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4 rounded-xl border border-border p-4">
          <p className="text-sm font-semibold">New workflow</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field id="wfName" label="Workflow name" error={form.formState.errors.name?.message} required>
              <Input id="wfName" invalid={!!form.formState.errors.name} {...form.register('name')} />
            </Field>
            <Field id="wfCategory" label="Category" error={form.formState.errors.categoryId?.message} required>
              <Select id="wfCategory" invalid={!!form.formState.errors.categoryId} {...form.register('categoryId')}>
                <option value="">Select…</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.display_name}</option>
                ))}
              </Select>
            </Field>
            <Field id="wfDepartment" label="Department scope (optional)" error={form.formState.errors.departmentId?.message}>
              <Select id="wfDepartment" {...form.register('departmentId')}>
                <option value="">All departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="space-y-3">
            <p className="text-sm font-medium">Steps (in order)</p>
            {fields.map((field, index) => {
              const kind = form.watch(`steps.${index}.assigneeKind`);
              return (
                <div key={field.id} className="grid items-end gap-2 rounded-lg border border-border p-3 sm:grid-cols-[130px_1fr_130px_1fr_auto]">
                  <Field id={`wfStepKind${index}`} label="Kind">
                    <Select id={`wfStepKind${index}`} {...form.register(`steps.${index}.kind`)}>
                      {workflowKindEnum.options.map((k) => (
                        <option key={k} value={k}>{humanize(k)}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    id={`wfStepTitle${index}`}
                    label="Title"
                    required
                    error={form.formState.errors.steps?.[index]?.title?.message}
                  >
                    <Input
                      id={`wfStepTitle${index}`}
                      invalid={!!form.formState.errors.steps?.[index]?.title}
                      {...form.register(`steps.${index}.title`)}
                    />
                  </Field>
                  <Field id={`wfStepAK${index}`} label="Assignee type">
                    <Select id={`wfStepAK${index}`} {...form.register(`steps.${index}.assigneeKind`)}>
                      <option value="user">User</option>
                      <option value="role">Role</option>
                      <option value="department">Department</option>
                    </Select>
                  </Field>
                  <Field
                    id={`wfStepRef${index}`}
                    label="Assignee"
                    required
                    error={form.formState.errors.steps?.[index]?.assigneeRef?.message}
                  >
                    {kind === 'role' ? (
                      <Select id={`wfStepRef${index}`} {...form.register(`steps.${index}.assigneeRef`)}>
                        <option value="">Select role…</option>
                        {SYSTEM_ROLES.map((r) => (
                          <option key={r} value={r}>{humanize(r)}</option>
                        ))}
                      </Select>
                    ) : kind === 'department' ? (
                      <Select id={`wfStepRef${index}`} {...form.register(`steps.${index}.assigneeRef`)}>
                        <option value="">Select department…</option>
                        {departments.map((d) => (
                          <option key={d.id} value={d.id}>{d.name}</option>
                        ))}
                      </Select>
                    ) : (
                      <Select id={`wfStepRef${index}`} {...form.register(`steps.${index}.assigneeRef`)}>
                        <option value="">Select staff member…</option>
                        {users.map((u) => (
                          <option key={u.id} value={u.id}>{u.name}</option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <div className="flex items-center gap-2 pb-1">
                    <Select
                      aria-label="Signature placement"
                      className="h-8 w-auto"
                      {...form.register(`steps.${index}.signaturePlacement`)}
                    >
                      <option value="last_bottom_right">Sign: last page · right</option>
                      <option value="first_bottom_right">Sign: first page · right</option>
                      <option value="last_bottom_left">Sign: last page · left</option>
                    </Select>
                    <label className="flex items-center gap-1.5 text-xs">
                      <input type="checkbox" {...form.register(`steps.${index}.required`)} className="h-4 w-4 accent-primary" />
                      Required
                    </label>
                    <label className="flex items-center gap-1.5 text-xs">
                      Parallel grp
                      <Input
                        type="number"
                        min={1}
                        className="h-8 w-16"
                        {...form.register(`steps.${index}.parallelGroup`, {
                          setValueAs: (value: string) =>
                            value === '' || value === null || value === undefined ? null : Number(value),
                        })}
                      />
                    </label>
                    <Button type="button" variant="ghost" size="sm" aria-label={`Remove step ${index + 1}`} onClick={() => remove(index)}>
                      <Trash2 className="h-4 w-4 text-destructive" aria-hidden />
                    </Button>
                  </div>
                </div>
              );
            })}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => append({ kind: 'review', title: '', assigneeKind: 'role', assigneeRef: '', required: true })}
            >
              <Plus className="h-4 w-4" aria-hidden /> Add step
            </Button>
            <p className="text-xs text-muted-foreground">
              Steps sharing a parallel-group number run concurrently; all other steps run in order.
            </p>
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setShowForm(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={form.formState.isSubmitting}>
              Create workflow
            </Button>
          </div>
        </form>
      )}

      {workflows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No workflows configured. Until one exists for a category, its documents can be stored as
          drafts but cannot be submitted.
        </p>
      ) : (
        <ul className="space-y-3">
          {workflows.map((workflow) => (
            <li key={workflow.id} className="rounded-xl border border-border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">
                  {workflow.name}
                  <span className="ml-2 text-sm font-normal text-muted-foreground">
                    {categoryName(workflow.category_id)} · {deptName(workflow.department_id)}
                  </span>
                </p>
                <div className="flex items-center gap-2">
                  <Badge variant={workflow.is_active ? 'success' : 'outline'}>
                    {workflow.is_active ? 'Active' : 'Inactive'}
                  </Badge>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void run(() => setWorkflowActiveAction(workflow.id, { isActive: !workflow.is_active }))}
                  >
                    {workflow.is_active ? 'Deactivate' : 'Activate'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={`Delete workflow ${workflow.name}`}
                    onClick={() => setDeletingId(workflow.id)}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" aria-hidden />
                  </Button>
                </div>
              </div>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
                {workflow.steps.map((step) => (
                  <li key={step.id}>
                    <span className="font-medium text-foreground">{step.title}</span> —{' '}
                    {humanize(step.kind)} · {humanize(step.assignee_kind)}: {step.assignee_ref}
                    {!step.required ? ' (optional)' : ''}
                    {step.parallel_group !== null ? ` · parallel group ${step.parallel_group}` : ''}
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={deletingId !== null}
        onClose={() => setDeletingId(null)}
        onConfirm={async () => {
          if (!deletingId) return;
          if (await run(() => deleteWorkflowAction(deletingId))) setDeletingId(null);
        }}
        title="Delete workflow?"
        message="Documents already submitted keep their snapshotted steps. Deletion only affects future submissions."
        confirmLabel="Delete workflow"
        destructive
      />
    </div>
  );
}
