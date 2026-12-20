'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, FileText, Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/label';
import { Input, Select, Textarea } from '@/components/ui/input';
import { createClient } from '@/lib/supabase/client';
import type { DocumentCategoryRecord, DocumentTemplate } from '@rca/types';
import { documentTemplateSchema, type DocumentTemplateInput } from '@rca/validation';
import { createTemplateAction, deleteTemplateAction } from '../../../documents/actions';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME = ['application/pdf', 'image/jpeg', 'image/png'];

export function TemplatesManager({
  templates,
  categories,
  departments,
}: {
  templates: DocumentTemplate[];
  categories: DocumentCategoryRecord[];
  departments: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [showForm, setShowForm] = useState(false);

  const form = useForm<DocumentTemplateInput>({
    resolver: zodResolver(documentTemplateSchema),
    defaultValues: {
      name: '',
      categoryId: '',
      departmentId: '',
      titleTemplate: '',
      description: '',
      storagePath: '',
      fileName: '',
      mimeType: '',
      fileSizeBytes: undefined,
    },
  });

  const categoryName = (id: string) =>
    categories.find((c) => c.id === id)?.display_name ?? id;
  const deptName = (id: string | null) =>
    id ? (departments.find((d) => d.id === id)?.name ?? id) : 'All departments';

  const onSubmit = async (values: DocumentTemplateInput) => {
    setError(null);
    let storagePath = '';
    let fileName = '';
    let mimeType: DocumentTemplateInput['mimeType'] = '';
    let fileSizeBytes: number | undefined;

    if (file) {
      if (!ALLOWED_MIME.includes(file.type)) {
        setError('Template file must be PDF, JPG or PNG.');
        return;
      }
      if (file.size > MAX_FILE_BYTES) {
        setError('Template file must be 10 MB or smaller.');
        return;
      }
      setBusy(true);
      const supabase = createClient();
      const safeName = file.name.replace(/[^\w.\-]+/g, '_');
      storagePath = `templates/${crypto.randomUUID()}-${safeName}`;
      const { error: uploadError } = await supabase.storage
        .from('documents')
        .upload(storagePath, file, { contentType: file.type });
      if (uploadError) {
        setBusy(false);
        setError(uploadError.message);
        return;
      }
      fileName = file.name;
      mimeType = file.type as DocumentTemplateInput['mimeType'];
      fileSizeBytes = file.size;
    }

    setBusy(true);
    const result = await createTemplateAction({ ...values, storagePath, fileName, mimeType, fileSizeBytes });
    setBusy(false);
    if (!result.ok) {
      setError(result.error?.message ?? 'Could not create the template.');
      return;
    }
    setShowForm(false);
    setFile(null);
    form.reset();
    router.refresh();
  };

  return (
    <div className="space-y-4">
      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive-border bg-destructive-bg px-3 py-2 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </p>
      )}

      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Templates prefill category, department and title — and optionally carry a starter PDF
          that becomes version 1 of documents created from them.
        </p>
        {!showForm && (
          <Button size="sm" onClick={() => setShowForm(true)}>
            <Plus className="h-4 w-4" aria-hidden /> New template
          </Button>
        )}
      </div>

      {showForm && (
        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-3 rounded-xl border border-border p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="tplName" label="Template name" error={form.formState.errors.name?.message} required>
              <Input id="tplName" invalid={!!form.formState.errors.name} {...form.register('name')} />
            </Field>
            <Field id="tplCategory" label="Category" error={form.formState.errors.categoryId?.message} required>
              <Select id="tplCategory" invalid={!!form.formState.errors.categoryId} {...form.register('categoryId')}>
                <option value="">Select…</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.display_name}</option>
                ))}
              </Select>
            </Field>
            <Field id="tplDepartment" label="Department (optional)">
              <Select id="tplDepartment" {...form.register('departmentId')}>
                <option value="">All departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </Select>
            </Field>
            <Field id="tplTitle" label="Default document title (optional)" error={form.formState.errors.titleTemplate?.message}>
              <Input id="tplTitle" {...form.register('titleTemplate')} />
            </Field>
            <Field id="tplFile" label="Starter file (optional, PDF/JPG/PNG ≤10 MB)">
              <Input
                id="tplFile"
                type="file"
                accept="application/pdf,image/jpeg,image/png"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </Field>
          </div>
          <Field id="tplDescription" label="Description (optional)" error={form.formState.errors.description?.message}>
            <Textarea id="tplDescription" rows={2} {...form.register('description')} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setShowForm(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Create template
            </Button>
          </div>
        </form>
      )}

      {templates.length === 0 ? (
        <p className="text-sm text-muted-foreground">No templates yet.</p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {templates.map((template) => (
            <li key={template.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div>
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  <FileText className="h-4 w-4 text-muted-foreground" aria-hidden />
                  {template.name}
                  {!template.is_active && <Badge variant="outline">Inactive</Badge>}
                  {template.storage_path && <Badge variant="secondary">Has starter file</Badge>}
                </p>
                <p className="text-xs text-muted-foreground">
                  {categoryName(template.category_id)} · {deptName(template.department_id)}
                  {template.title_template ? ` · “${template.title_template}”` : ''}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Delete template ${template.name}`}
                onClick={() => setDeletingId(template.id)}
              >
                <Trash2 className="h-4 w-4 text-destructive" aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={deletingId !== null}
        onClose={() => setDeletingId(null)}
        onConfirm={async () => {
          if (!deletingId) return;
          const result = await deleteTemplateAction(deletingId);
          if (result.ok) {
            setDeletingId(null);
            router.refresh();
          } else {
            setError(result.error?.message ?? 'Could not delete the template.');
            setDeletingId(null);
          }
        }}
        title="Delete template?"
        message="Existing documents created from this template are unaffected. Future creation from it will no longer be possible."
        confirmLabel="Delete template"
        destructive
      />
    </div>
  );
}
