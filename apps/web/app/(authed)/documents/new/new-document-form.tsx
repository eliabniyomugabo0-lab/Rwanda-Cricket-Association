'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/label';
import { Input, Select } from '@/components/ui/input';
import { createClient } from '@/lib/supabase/client';
import type { DocumentCategoryRecord } from '@rca/types';
import { documentCreateSchema, type DocumentCreateInput } from '@rca/validation';
import {
  createDocumentAction,
  createDocumentFromTemplateAction,
  registerDocumentVersionAction,
} from '../actions';
import type { z } from 'zod';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME = ['application/pdf', 'image/jpeg', 'image/png'];

export function NewDocumentForm({
  categories,
  departments,
  profiles,
  workflowHints,
  templates = [],
}: {
  categories: DocumentCategoryRecord[];
  departments: { id: string; name: string }[];
  profiles: { id: string; name: string }[];
  workflowHints: Record<string, string>;
  templates?: {
    id: string;
    name: string;
    category_id: string;
    department_id: string | null;
    title_template: string | null;
  }[];
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [phase, setPhase] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [templateId, setTemplateId] = useState('');

  const form = useForm<z.input<typeof documentCreateSchema>, any, DocumentCreateInput>({
    resolver: zodResolver(documentCreateSchema),
    defaultValues: { title: '', categoryId: '', source: 'internal', departmentId: '', profileId: '' },
  });

  const watchedCategory = form.watch('categoryId');

  const onSubmit = async (values: DocumentCreateInput) => {
    setServerError(null);

    if (templateId) {
      setPhase('Creating from template…');
      const created = await createDocumentFromTemplateAction(templateId, { title: values.title });
      setPhase(null);
      if (!created.ok || !created.data?.id) {
        setServerError(created.error?.message ?? 'Could not create the document from the template.');
        return;
      }
      router.push(`/documents/${created.data.id}`);
      router.refresh();
      return;
    }

    if (!file) {
      setServerError('Choose the document file (PDF, JPG or PNG, up to 10 MB).');
      return;
    }
    if (!ALLOWED_MIME.includes(file.type)) {
      setServerError('Only PDF, JPG and PNG files are accepted.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setServerError('The file must be 10 MB or smaller.');
      return;
    }

    setPhase('Creating draft…');
    const created = await createDocumentAction(values);
    if (!created.ok || !created.data?.id) {
      setPhase(null);
      setServerError(created.error?.message ?? 'Could not create the document.');
      return;
    }
    const documentId = created.data.id;

    setPhase('Uploading file…');
    const supabase = createClient();
    const safeName = file.name.replace(/[^\w.\-]+/g, '_');
    const storagePath = `${documentId}/${crypto.randomUUID()}-${safeName}`;
    const { error: uploadError } = await supabase.storage
      .from('documents')
      .upload(storagePath, file, { contentType: file.type });
    if (uploadError) {
      setPhase(null);
      setServerError(uploadError.message);
      return;
    }

    setPhase('Registering version…');
    const registered = await registerDocumentVersionAction(documentId, {
      storagePath,
      fileName: file.name,
      mimeType: file.type,
      fileSizeBytes: file.size,
    });
    setPhase(null);
    if (!registered.ok) {
      setServerError(registered.error?.message ?? 'Could not register the file version.');
      return;
    }

    router.push(`/documents/${documentId}`);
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
        {templates.length > 0 && (
          <Field
            id="docTemplate"
            label="Start from template (optional)"
            hint="Prefills category/department and copies the template file as version 1. Enter a title above-right to override the default."
          >
            <Select id="docTemplate" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
              <option value="">No template — upload a file below</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </Select>
          </Field>
        )}
        <Field id="docTitle" label="Title" error={form.formState.errors.title?.message} required>
          <Input id="docTitle" invalid={!!form.formState.errors.title} {...form.register('title')} />
        </Field>
        <Field
          id="docCategory"
          label="Category"
          error={form.formState.errors.categoryId?.message}
          hint={
            watchedCategory && workflowHints[watchedCategory]
              ? `Workflow: ${workflowHints[watchedCategory]}`
              : watchedCategory
                ? 'No workflow configured for this category yet — it can be stored as a draft.'
                : undefined
          }
          required
        >
          <Select id="docCategory" invalid={!!form.formState.errors.categoryId} {...form.register('categoryId')}>
            <option value="">Select a category…</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.display_name}
                {category.is_confidential ? ' (confidential)' : ''}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="docSource" label="Source" error={form.formState.errors.source?.message}>
          <Select id="docSource" {...form.register('source')}>
            <option value="internal">Prepared by RCA</option>
            <option value="external">Received from outside RCA</option>
          </Select>
        </Field>
        <Field id="docDepartment" label="Owning department" error={form.formState.errors.departmentId?.message}>
          <Select id="docDepartment" {...form.register('departmentId')}>
            <option value="">No department</option>
            {departments.map((dept) => (
              <option key={dept.id} value={dept.id}>{dept.name}</option>
            ))}
          </Select>
        </Field>
        <Field id="docProfile" label="Related staff member (optional)" error={form.formState.errors.profileId?.message}>
          <Select id="docProfile" {...form.register('profileId')}>
            <option value="">None</option>
            {profiles.map((person) => (
              <option key={person.id} value={person.id}>{person.name}</option>
            ))}
          </Select>
        </Field>
        <Field id="docFile" label="File (PDF, JPG or PNG — max 10 MB)" required>
          <Input
            id="docFile"
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </Field>
      </div>

      <div className="flex items-center justify-end gap-2 pt-2">
        {phase && <span className="mr-auto text-sm text-muted-foreground">{phase}</span>}
        <Button type="submit" loading={form.formState.isSubmitting}>
          Create document
        </Button>
      </div>
    </form>
  );
}
