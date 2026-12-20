'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/label';
import { Input, Select } from '@/components/ui/input';
import { formatRelativeTime } from '@rca/shared';
import { SYSTEM_ROLES, type DocumentCategoryRecord, type SigningAction, type SigningAuthorityGrant } from '@rca/types';
import {
  authorityGrantSchema,
  documentCategorySchema,
  signingActionEnum,
  type AuthorityGrantInput,
  type DocumentCategoryInput,
} from '@rca/validation';
import {
  createCategoryAction,
  deleteAuthorityGrantAction,
  setAuthorityGrantAction,
  updateCategoryAction,
} from '../../../documents/actions';

const humanize = (value: string) =>
  value.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export function AuthorityManager({
  categories,
  grants,
  users,
  departments,
}: {
  categories: DocumentCategoryRecord[];
  grants: SigningAuthorityGrant[];
  users: { id: string; name: string; role: string; department_id: string | null }[];
  departments: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [deletingGrantId, setDeletingGrantId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const userName = (id: string) => users.find((u) => u.id === id)?.name ?? id;
  const deptName = (id: string) => departments.find((d) => d.id === id)?.name ?? id;
  const granteeLabel = (grant: SigningAuthorityGrant) =>
    grant.grantee_kind === 'user'
      ? userName(grant.grantee_ref)
      : grant.grantee_kind === 'department'
        ? deptName(grant.grantee_ref)
        : humanize(grant.grantee_ref);

  const categoryForm = useForm<z.input<typeof documentCategorySchema>, any, DocumentCategoryInput>({
    resolver: zodResolver(documentCategorySchema),
    defaultValues: { code: '', displayName: '', description: '', sourceKind: 'internal', isConfidential: false, isActive: true },
  });

  const grantForm = useForm<AuthorityGrantInput>({
    resolver: zodResolver(authorityGrantSchema),
    defaultValues: { categoryId: '', action: 'create', granteeKind: 'user', granteeRef: '' },
  });
  const grantKind = grantForm.watch('granteeKind');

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

  const onCreateCategory = async (values: DocumentCategoryInput) => {
    if (await run(() => createCategoryAction(values))) categoryForm.reset();
  };

  const onGrant = async (values: AuthorityGrantInput) => {
    if (await run(() => setAuthorityGrantAction(values))) grantForm.reset();
  };

  const toggleCategory = async (category: DocumentCategoryRecord, patch: Record<string, unknown>) => {
    await run(() => updateCategoryAction(category.id, patch));
  };

  return (
    <div className="space-y-8">
      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive-border bg-destructive-bg px-3 py-2 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </p>
      )}

      <section aria-labelledby="cat-heading" className="space-y-3">
        <h3 id="cat-heading" className="text-base font-semibold">Document categories</h3>
        <ul className="divide-y divide-border rounded-xl border border-border">
          {categories.map((category) => (
            <li key={category.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div>
                <p className="font-medium">
                  {category.display_name}{' '}
                  <span className="font-mono text-xs text-muted-foreground">{category.code}</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {humanize(category.source_kind)} source
                  {category.is_confidential ? ' · confidential' : ''}
                  {!category.is_active ? ' · inactive' : ''}
                </p>
              </div>
              <div className="flex gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void toggleCategory(category, { isConfidential: !category.is_confidential })}
                >
                  {category.is_confidential ? 'Make non-confidential' : 'Make confidential'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void toggleCategory(category, { isActive: !category.is_active })}
                >
                  {category.is_active ? 'Deactivate' : 'Activate'}
                </Button>
              </div>
            </li>
          ))}
        </ul>

        <form onSubmit={categoryForm.handleSubmit(onCreateCategory)} noValidate className="space-y-3 rounded-xl border border-border p-4">
          <p className="text-sm font-semibold">Add category</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="catDisplayName" label="Display name" error={categoryForm.formState.errors.displayName?.message} required>
              <Input id="catDisplayName" invalid={!!categoryForm.formState.errors.displayName} {...categoryForm.register('displayName')} />
            </Field>
            <Field id="catCode" label="Code (lowercase_underscore)" error={categoryForm.formState.errors.code?.message} required>
              <Input id="catCode" placeholder="e.g. official_letter" invalid={!!categoryForm.formState.errors.code} {...categoryForm.register('code')} />
            </Field>
            <Field id="catSource" label="Source">
              <Select id="catSource" {...categoryForm.register('sourceKind')}>
                <option value="internal">Internal</option>
                <option value="external">External</option>
                <option value="both">Both</option>
              </Select>
            </Field>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" {...categoryForm.register('isConfidential')} className="h-4 w-4 accent-primary" />
              Confidential category
            </label>
          </div>
          <div className="flex justify-end">
            <Button type="submit" size="sm" loading={categoryForm.formState.isSubmitting}>
              <Plus className="h-4 w-4" aria-hidden /> Add category
            </Button>
          </div>
        </form>
      </section>

      <section aria-labelledby="grants-heading" className="space-y-3">
        <h3 id="grants-heading" className="text-base font-semibold">Signing authority grants</h3>
        <p className="text-sm text-muted-foreground">
          Who may create, upload, review, approve, sign, issue, verify, or read confidential
          content — per category. Changes take effect for new submissions; in-flight documents
          keep their snapshotted steps.
        </p>

        <form onSubmit={grantForm.handleSubmit(onGrant)} noValidate className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-2 lg:grid-cols-5">
          <Field id="grantCategory" label="Category" error={grantForm.formState.errors.categoryId?.message} required>
            <Select id="grantCategory" invalid={!!grantForm.formState.errors.categoryId} {...grantForm.register('categoryId')}>
              <option value="">Select…</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.display_name}</option>
              ))}
            </Select>
          </Field>
          <Field id="grantAction" label="Action" error={grantForm.formState.errors.action?.message} required>
            <Select id="grantAction" {...grantForm.register('action')}>
              {(signingActionEnum.options as readonly SigningAction[]).map((a) => (
                <option key={a} value={a}>{humanize(a)}</option>
              ))}
            </Select>
          </Field>
          <Field id="grantKind" label="Grantee type">
            <Select id="grantKind" {...grantForm.register('granteeKind')}>
              <option value="user">Individual user</option>
              <option value="role">Role</option>
              <option value="department">Department</option>
            </Select>
          </Field>
          <Field id="grantRef" label="Grantee" error={grantForm.formState.errors.granteeRef?.message} required>
            {grantKind === 'role' ? (
              <Select id="grantRef" invalid={!!grantForm.formState.errors.granteeRef} {...grantForm.register('granteeRef')}>
                <option value="">Select role…</option>
                {SYSTEM_ROLES.map((r) => (
                  <option key={r} value={r}>{humanize(r)}</option>
                ))}
              </Select>
            ) : grantKind === 'department' ? (
              <Select id="grantRef" invalid={!!grantForm.formState.errors.granteeRef} {...grantForm.register('granteeRef')}>
                <option value="">Select department…</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </Select>
            ) : (
              <Select id="grantRef" invalid={!!grantForm.formState.errors.granteeRef} {...grantForm.register('granteeRef')}>
                <option value="">Select staff member…</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </Select>
            )}
          </Field>
          <div className="flex items-end pb-1">
            <Button type="submit" size="sm" loading={grantForm.formState.isSubmitting}>
              <Plus className="h-4 w-4" aria-hidden /> Grant
            </Button>
          </div>
        </form>

        {grants.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No authority grants configured yet. Until a category has grants, only administrators
            (documents.configure) can create in it.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {grants.map((grant) => (
              <li key={grant.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                <span>
                  <Badge variant="secondary">{humanize(grant.action)}</Badge>{' '}
                  <span className="font-medium">{granteeLabel(grant)}</span>{' '}
                  <span className="text-muted-foreground">
                    ({humanize(grant.grantee_kind)}) · granted {formatRelativeTime(grant.created_at)}
                  </span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove grant ${humanize(grant.action)} for ${granteeLabel(grant)}`}
                  onClick={() => setDeletingGrantId(grant.id)}
                >
                  <Trash2 className="h-4 w-4 text-destructive" aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={deletingGrantId !== null}
        onClose={() => setDeletingGrantId(null)}
        onConfirm={async () => {
          if (!deletingGrantId) return;
          if (await run(() => deleteAuthorityGrantAction(deletingGrantId))) setDeletingGrantId(null);
        }}
        title="Remove authority grant?"
        message="Future submissions will no longer honour this grant. Documents already in flight keep their snapshotted steps."
        confirmLabel="Remove grant"
        destructive
      />
    </div>
  );
}
