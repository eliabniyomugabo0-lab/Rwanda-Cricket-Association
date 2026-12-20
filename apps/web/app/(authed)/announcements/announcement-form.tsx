'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { ANNOUNCEMENT_AUDIENCE_LABELS } from '@rca/shared';
import { ANNOUNCEMENT_AUDIENCES } from '@rca/types';
import {
  createAnnouncementSchema,
  type CreateAnnouncementInput,
} from '@rca/validation';
import { createAnnouncementAction, deleteAnnouncementAction, type ActionResult } from './actions';

interface DepartmentOption {
  id: string;
  name: string;
}

/**
 * Create-announcement form (FR-07).
 *
 * Rendered by the server page (inside a card) — so navigation back to the
 * list happens through `cancelHref` rather than a callback, which cannot
 * cross the Server → Client boundary.
 */
export function AnnouncementForm({
  departments,
  cancelHref = '/announcements',
}: {
  departments: DepartmentOption[];
  cancelHref?: string;
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm<z.input<typeof createAnnouncementSchema>, any, CreateAnnouncementInput>({
    resolver: zodResolver(createAnnouncementSchema),
    defaultValues: {
      title: '',
      body: '',
      audience: 'all',
      departmentId: '',
    },
  });

  const audience = form.watch('audience');

  const onSubmit = async (values: CreateAnnouncementInput) => {
    const result: ActionResult = await createAnnouncementAction(values);
    if (!result.ok) {
      setServerError(result.error?.message ?? 'Something went wrong.');
      return;
    }
    setServerError(null);
    // Drop `?new=1` and re-render the list so the new row is visible.
    router.push(cancelHref);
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
          invalid={!!form.formState.errors.title}
          placeholder="e.g. Annual General Meeting"
          {...form.register('title')}
        />
      </Field>

      <Field id="body" label="Message" error={form.formState.errors.body?.message} required>
        <Textarea
          id="body"
          rows={6}
          invalid={!!form.formState.errors.body}
          placeholder="What should everyone know?"
          {...form.register('body')}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="audience" label="Audience" required>
          <Select id="audience" {...form.register('audience')}>
            {ANNOUNCEMENT_AUDIENCES.map((value) => (
              <option key={value} value={value}>
                {ANNOUNCEMENT_AUDIENCE_LABELS[value]}
              </option>
            ))}
          </Select>
        </Field>

        {/* Only meaningful for a department-scoped announcement — keeping it
            hidden otherwise avoids a field the schema would reject. */}
        {audience === 'department' && (
          <Field
            id="departmentId"
            label="Department"
            error={form.formState.errors.departmentId?.message}
            required
          >
            <Select
              id="departmentId"
              invalid={!!form.formState.errors.departmentId}
              {...form.register('departmentId')}
            >
              <option value="">Select a department</option>
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>

      <div className="flex justify-end gap-2 pt-2">
        <Link href={cancelHref}>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </Link>
        <Button type="submit" loading={form.formState.isSubmitting}>
          Publish announcement
        </Button>
      </div>
    </form>
  );
}

/**
 * Delete control for a row the caller published.
 *
 * The confirmation lives in a `Dialog` (rather than a bare submit) so a stray
 * click cannot destroy an announcement, and so the server's error message has
 * somewhere to render.
 */
export function DeleteAnnouncementButton({ id }: { id: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setOpen(false);
    setError(null);
  };

  const confirm = async () => {
    setLoading(true);
    const result = await deleteAnnouncementAction(id);
    setLoading(false);
    if (!result.ok) {
      setError(result.error?.message ?? 'Could not delete the announcement.');
      return;
    }
    setOpen(false);
    router.refresh();
  };

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        aria-label="Delete announcement"
      >
        <Trash2 className="h-4 w-4" aria-hidden />
      </Button>

      <Dialog
        open={open}
        onClose={close}
        title="Delete announcement"
        description="This cannot be undone."
        footer={
          <>
            <Button variant="outline" onClick={close} disabled={loading}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={confirm} loading={loading}>
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted-foreground">
          The announcement will be removed from the list for everyone.
        </p>
        {error && (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2 rounded-md border border-destructive-border bg-destructive-bg px-3 py-2 text-sm text-destructive"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>{error}</span>
          </div>
        )}
      </Dialog>
    </>
  );
}
