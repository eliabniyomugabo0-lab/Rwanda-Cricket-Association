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
import { documentCreateSchema } from '@rca/validation';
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
  replacement,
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
  replacement?: {
    documentId: string;
    reference: string | null;
    title: string;
    source: 'internal' | 'external';
    categoryId: string;
    departmentId: string | null;
    profileId: string | null;
  };
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [phase, setPhase] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [templateId, setTemplateId] = useState('');
  const [isRetrying, setIsRetrying] = useState(false);
  const [pendingUpload, setPendingUpload] = useState<{
    documentId: string;
    storagePath?: string;
  } | null>(null);

  const form = useForm<z.input<typeof documentCreateSchema>, any, z.output<typeof documentCreateSchema>>({
    resolver: zodResolver(documentCreateSchema),
    defaultValues: {
      title: replacement ? `Corrected: ${replacement.title}` : '',
      categoryId: replacement?.categoryId ?? '',
      source: replacement?.source ?? 'internal',
      departmentId: replacement?.departmentId ?? '',
      profileId: replacement?.profileId ?? '',
    },
  });

  const watchedCategory = form.watch('categoryId');

  const onSubmit = async (values: z.input<typeof documentCreateSchema>) => {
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

    let documentId = pendingUpload?.documentId;
    let storagePath = pendingUpload?.storagePath;
    if (!documentId) {
      setPhase('Creating draft…');
      const created = await createDocumentAction({
        ...values,
        ...(replacement
          ? {
              title: values.title || `Corrected: ${replacement.title}`,
              source: replacement.source,
              categoryId: replacement.categoryId,
              departmentId: replacement.departmentId ?? '',
              profileId: replacement.profileId ?? '',
              replacesDocumentId: replacement.documentId,
            }
          : {}),
      });
      if (!created.ok || !created.data?.id) {
        setPhase(null);
        setServerError(created.error?.message ?? 'Could not create the document.');
        return;
      }
      documentId = created.data.id;
      setPendingUpload({ documentId });
    }

    const supabase = createClient();
    if (!storagePath) {
      setPhase('Uploading file…');
      const safeName = file.name.replace(/[^\w.\-]+/g, '_');
      storagePath = `${documentId}/${crypto.randomUUID()}-${safeName}`;
      try {
        const { error: uploadError } = await supabase.storage
          .from('documents')
          .upload(storagePath, file, { contentType: file.type });
        if (uploadError) {
          setPhase(null);
          setServerError(`Draft ${documentId} is saved. ${uploadError.message} Retry to finish adding the document.`);
          return;
        }
        setPendingUpload({ documentId, storagePath });
      } catch (error) {
        setPhase(null);
        const message = error instanceof Error ? error.message : 'The file upload failed.';
        setServerError(`Draft ${documentId} is saved. ${message} Retry to finish adding the document.`);
        return;
      }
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
      setServerError(
        `Draft ${documentId} is saved. ${registered.error?.message ?? 'Could not register the file version.'} Retry to finish adding the document.`,
      );
      return;
    }

    setPendingUpload(null);
    router.push(`/documents/${documentId}`);
    router.refresh();
  };

  const submitSafely = async (values: z.input<typeof documentCreateSchema>) => {
    try {
      await onSubmit(values);
    } catch (error) {
      setPhase(null);
      setServerError(error instanceof Error ? error.message : 'Could not add the document.');
    }
  };

  return (
    <form
      onSubmit={(event) => {
        if (pendingUpload) {
          event.preventDefault();
          setIsRetrying(true);
          void submitSafely(form.getValues()).finally(() => setIsRetrying(false));
          return;
        }
        void form.handleSubmit(submitSafely)(event);
      }}
      noValidate
      className="space-y-4"
    >
      {replacement && (
        <div className="rounded-md border border-warning-border bg-warning-bg px-3 py-2 text-sm text-warning">
          This correction will be linked to {replacement.reference ?? replacement.title}. The issued original remains in force until the replacement completes its workflow and is issued.
        </div>
      )}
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
        {templates.length > 0 && !replacement && (
          <Field
            id="docTemplate"
            label="Start from template (optional)"
            hint="Prefills category/department and copies the template file as version 1. Enter a title above-right to override the default."
          >
            <Select
              id="docTemplate"
              value={templateId}
              disabled={!!pendingUpload}
              onChange={(e) => {
                const nextTemplateId = e.target.value;
                setTemplateId(nextTemplateId);
                const selectedTemplate = templates.find((template) => template.id === nextTemplateId);
                if (selectedTemplate) {
                  form.setValue('categoryId', selectedTemplate.category_id, { shouldValidate: true });
                  form.setValue('departmentId', selectedTemplate.department_id ?? '');
                }
              }}
            >
              <option value="">No template — upload a file below</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </Select>
          </Field>
        )}
        <Field id="docTitle" label="Title" error={form.formState.errors.title?.message} required>
          <Input
            id="docTitle"
            disabled={!!pendingUpload}
            invalid={!!form.formState.errors.title}
            {...form.register('title')}
          />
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
          {replacement ? (
            <>
              <input type="hidden" {...form.register('categoryId')} />
              <Select id="docCategory" value={replacement.categoryId} disabled>
                {categories.filter((category) => category.id === replacement.categoryId).map((category) => (
                  <option key={category.id} value={category.id}>{category.display_name}</option>
                ))}
              </Select>
            </>
          ) : (
            <Select
              id="docCategory"
              disabled={!!pendingUpload}
              invalid={!!form.formState.errors.categoryId}
              {...form.register('categoryId')}
            >
              <option value="">Select a category…</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.display_name}
                  {category.is_confidential ? ' (confidential)' : ''}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field id="docSource" label="Source" error={form.formState.errors.source?.message}>
          {replacement ? (
            <>
              <input type="hidden" {...form.register('source')} />
              <Select id="docSource" value={replacement.source} disabled>
                <option value="internal">Prepared by RCA</option>
                <option value="external">Received from outside RCA</option>
              </Select>
            </>
          ) : (
            <Select id="docSource" disabled={!!pendingUpload} {...form.register('source')}>
              <option value="internal">Prepared by RCA</option>
              <option value="external">Received from outside RCA</option>
            </Select>
          )}
        </Field>
        <Field id="docDepartment" label="Owning department" error={form.formState.errors.departmentId?.message}>
          {replacement ? (
            <>
              <input type="hidden" {...form.register('departmentId')} />
              <Select id="docDepartment" value={replacement.departmentId ?? ''} disabled>
                <option value="">No department</option>
                {departments.filter((dept) => dept.id === replacement.departmentId).map((dept) => (
                  <option key={dept.id} value={dept.id}>{dept.name}</option>
                ))}
              </Select>
            </>
          ) : (
            <Select id="docDepartment" disabled={!!pendingUpload} {...form.register('departmentId')}>
              <option value="">No department</option>
              {departments.map((dept) => (
                <option key={dept.id} value={dept.id}>{dept.name}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field id="docProfile" label="Related staff member (optional)" error={form.formState.errors.profileId?.message}>
          {replacement ? (
            <>
              <input type="hidden" {...form.register('profileId')} />
              <Select id="docProfile" value={replacement.profileId ?? ''} disabled>
                <option value="">None</option>
                {profiles.filter((person) => person.id === replacement.profileId).map((person) => (
                  <option key={person.id} value={person.id}>{person.name}</option>
                ))}
              </Select>
            </>
          ) : (
            <Select id="docProfile" disabled={!!pendingUpload} {...form.register('profileId')}>
              <option value="">None</option>
              {profiles.map((person) => (
                <option key={person.id} value={person.id}>{person.name}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field id="docFile" label="File (PDF, JPG or PNG — max 10 MB)" required>
          <Input
            id="docFile"
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            disabled={!!pendingUpload?.storagePath}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </Field>
      </div>

      <div className="flex items-center justify-end gap-2 pt-2">
        {phase && <span className="mr-auto text-sm text-muted-foreground">{phase}</span>}
        <Button type="submit" loading={form.formState.isSubmitting || isRetrying}>
          {pendingUpload ? 'Retry document upload' : 'Create document'}
        </Button>
      </div>
    </form>
  );
}
