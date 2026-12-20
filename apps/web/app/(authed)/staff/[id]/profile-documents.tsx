'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, Eye, FileText, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/label';
import { Input, Select, Textarea } from '@/components/ui/input';
import { createClient } from '@/lib/supabase/client';
import { formatRelativeTime } from '@rca/shared';
import {
  CORRECTION_FIELDS,
  DOCUMENT_CATEGORIES,
  type CorrectionField,
  type StaffCorrectionRequest,
  type StaffDocument,
} from '@rca/types';
import {
  correctionRequestSchema,
  documentMetaSchema,
  type CorrectionRequestInput,
} from '@rca/validation';
import {
  createCorrectionRequestAction,
  deleteDocumentAction,
  getDocumentUrlAction,
  registerDocumentAction,
  reviewCorrectionAction,
  verifyDocumentAction,
} from '../staff-profile-actions';
import type { ActionResult } from '../actions';

const humanize = (value: string) =>
  value.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

const FIELD_LABELS: Record<CorrectionField, string> = {
  first_name: 'First name',
  last_name: 'Last name',
  middle_name: 'Middle name',
  legal_name: 'Full legal name',
  phone: 'Primary phone',
  alternate_phone: 'Alternative phone',
  personal_email: 'Personal email',
  residential_address: 'Residential address',
  marital_status: 'Marital status',
  gender: 'Gender',
  date_of_birth: 'Date of birth',
};

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME = ['application/pdf', 'image/jpeg', 'image/png'];

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/* ------------------------------------------------------------------ */
/* Documents                                                           */
/* ------------------------------------------------------------------ */

const uploadSchema = z.object({
  title: z.string().trim().min(2, 'Title is required').max(160),
  category: z.enum(DOCUMENT_CATEGORIES),
  issueDate: z.string().optional(),
  expiryDate: z.string().optional(),
  supersedesId: z.string().optional(),
});
type UploadValues = z.infer<typeof uploadSchema>;

function VerificationBadge({ status }: { status: StaffDocument['verification_status'] }) {
  if (status === 'verified') return <Badge variant="success">Verified</Badge>;
  if (status === 'rejected') return <Badge variant="danger">Rejected</Badge>;
  return <Badge variant="secondary">Pending verification</Badge>;
}

export function DocumentsSection({
  profileId,
  documents,
  canManage,
  canVerify,
}: {
  profileId: string;
  documents: StaffDocument[];
  canManage: boolean;
  canVerify: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [verifyNotes, setVerifyNotes] = useState<Record<string, string>>({});
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const form = useForm<UploadValues>({
    resolver: zodResolver(uploadSchema),
    defaultValues: { title: '', category: 'employment_contract', supersedesId: '' },
  });

  const handle = (result: ActionResult) => {
    if (!result.ok) {
      setError(result.error?.message ?? 'Something went wrong.');
      return false;
    }
    setError(null);
    router.refresh();
    return true;
  };

  const onUpload = async (values: UploadValues) => {
    setError(null);
    if (!file) {
      setError('Choose a file to upload (PDF, JPG or PNG, up to 10 MB).');
      return;
    }
    if (!ALLOWED_MIME.includes(file.type)) {
      setError('Only PDF, JPG and PNG files are accepted.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('The file must be 10 MB or smaller.');
      return;
    }

    setUploading(true);
    const supabase = createClient();
    const safeName = file.name.replace(/[^\w.\-]+/g, '_');
    const storagePath = `${profileId}/${crypto.randomUUID()}-${safeName}`;
    const { error: uploadError } = await supabase.storage
      .from('staff-documents')
      .upload(storagePath, file, { contentType: file.type });
    if (uploadError) {
      setUploading(false);
      setError(uploadError.message);
      return;
    }

    const result = await registerDocumentAction(profileId, {
      title: values.title,
      category: values.category,
      storagePath,
      fileName: file.name,
      mimeType: file.type,
      fileSizeBytes: file.size,
      issueDate: values.issueDate || '',
      expiryDate: values.expiryDate || '',
      supersedesId: values.supersedesId || '',
    });
    setUploading(false);
    if (handle(result)) {
      setFile(null);
      form.reset({ title: '', category: 'employment_contract', supersedesId: '' });
      const input = document.getElementById('docFile') as HTMLInputElement | null;
      if (input) input.value = '';
    }
  };

  const onView = async (id: string) => {
    setBusyId(id);
    setError(null);
    const result = await getDocumentUrlAction(id);
    setBusyId(null);
    if (!result.ok || !result.data?.url) {
      setError(result.error?.message ?? 'Could not open the document.');
      return;
    }
    window.open(result.data.url, '_blank', 'noopener,noreferrer');
  };

  const onVerify = async (id: string, status: 'verified' | 'rejected') => {
    setBusyId(id);
    const result = await verifyDocumentAction(id, {
      status,
      notes: verifyNotes[id] ?? '',
    });
    setBusyId(null);
    handle(result);
  };

  const current = documents.filter((d) => d.is_current);
  const superseded = documents.filter((d) => !d.is_current);
  const today = new Date().toISOString().slice(0, 10);

  const renderRow = (doc: StaffDocument) => (
    <li key={doc.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="truncate">{doc.title}</span>
          <VerificationBadge status={doc.verification_status} />
          {doc.version > 1 && <Badge variant="outline">v{doc.version}</Badge>}
          {doc.expiry_date && doc.expiry_date < today && (
            <Badge variant="danger">Expired {doc.expiry_date}</Badge>
          )}
        </p>
        <p className="text-sm text-muted-foreground">
          {humanize(doc.category)} · {doc.file_name} · {formatSize(doc.file_size_bytes)}
        </p>
        <p className="text-xs text-muted-foreground">
          Uploaded {formatRelativeTime(doc.created_at)}
          {doc.issue_date ? ` · Issued ${doc.issue_date}` : ''}
          {doc.expiry_date ? ` · Expires ${doc.expiry_date}` : ''}
          {doc.verified_at ? ` · Verified ${formatRelativeTime(doc.verified_at)}` : ''}
        </p>
        {doc.verification_notes && (
          <p className="mt-0.5 text-xs text-muted-foreground">Notes: {doc.verification_notes}</p>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1">
        <Button type="button" variant="ghost" size="sm" onClick={() => void onView(doc.id)} disabled={busyId === doc.id}>
          <Eye className="h-4 w-4" aria-hidden /> View
        </Button>
        {canVerify && doc.verification_status === 'pending' && (
          <>
            <Input
              aria-label="Verification notes"
              placeholder="Verification notes (optional)"
              className="h-8 w-44"
              value={verifyNotes[doc.id] ?? ''}
              onChange={(e) => setVerifyNotes((prev) => ({ ...prev, [doc.id]: e.target.value }))}
            />
            <Button type="button" variant="outline" size="sm" onClick={() => void onVerify(doc.id, 'verified')} disabled={busyId === doc.id}>
              Verify
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => void onVerify(doc.id, 'rejected')} disabled={busyId === doc.id}>
              Reject
            </Button>
          </>
        )}
        {canManage && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setDeletingId(doc.id)}
            aria-label={`Delete ${doc.title}`}
          >
            <Trash2 className="h-4 w-4 text-destructive" aria-hidden />
          </Button>
        )}
      </div>
    </li>
  );

  return (
    <Card id="documents" className="scroll-mt-24">
      <CardHeader>
        <CardTitle>Documents &amp; files</CardTitle>
        <CardDescription>
          Confidential personnel files in private storage. Access is restricted and audited;
          documents open through short-lived signed links.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error && (
          <p role="alert" className="mb-3 rounded-md border border-destructive-border bg-destructive-bg px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}

        {current.length === 0 ? (
          <p className="text-sm text-muted-foreground">No documents filed yet.</p>
        ) : (
          <ul className="divide-y divide-border">{current.map(renderRow)}</ul>
        )}

        {superseded.length > 0 && (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm font-medium text-muted-foreground">
              Superseded versions ({superseded.length})
            </summary>
            <ul className="divide-y divide-border opacity-70">{superseded.map(renderRow)}</ul>
          </details>
        )}

        {canManage && (
          <form onSubmit={form.handleSubmit(onUpload)} noValidate className="mt-5 space-y-4 border-t border-border pt-4">
            <p className="text-sm font-semibold">Upload document</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="docTitle" label="Document title" error={form.formState.errors.title?.message} required>
                <Input id="docTitle" invalid={!!form.formState.errors.title} {...form.register('title')} />
              </Field>
              <Field id="docCategory" label="Category" error={form.formState.errors.category?.message} required>
                <Select id="docCategory" {...form.register('category')}>
                  {DOCUMENT_CATEGORIES.map((category) => (
                    <option key={category} value={category}>{humanize(category)}</option>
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
              <Field id="docSupersedes" label="Replaces document (optional)" error={form.formState.errors.supersedesId?.message}>
                <Select id="docSupersedes" {...form.register('supersedesId')}>
                  <option value="">New document</option>
                  {current.map((doc) => (
                    <option key={doc.id} value={doc.id}>{doc.title} (v{doc.version})</option>
                  ))}
                </Select>
              </Field>
              <Field id="docIssue" label="Issue date" error={form.formState.errors.issueDate?.message}>
                <Input id="docIssue" type="date" {...form.register('issueDate')} />
              </Field>
              <Field id="docExpiry" label="Expiry date (if any)" error={form.formState.errors.expiryDate?.message}>
                <Input id="docExpiry" type="date" {...form.register('expiryDate')} />
              </Field>
            </div>
            <div className="flex justify-end">
              <Button type="submit" loading={uploading}>
                Upload document
              </Button>
            </div>
          </form>
        )}
      </CardContent>

      <ConfirmDialog
        open={deletingId !== null}
        onClose={() => setDeletingId(null)}
        onConfirm={async () => {
          if (!deletingId) return;
          const result = await deleteDocumentAction(deletingId);
          if (result.ok) {
            setDeletingId(null);
            router.refresh();
          } else {
            setError(result.error?.message ?? 'Could not delete the document.');
            setDeletingId(null);
          }
        }}
        title="Delete document?"
        message="The file and its record will be permanently removed. This cannot be undone."
        confirmLabel="Delete"
        destructive
      />
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Correction requests                                                 */
/* ------------------------------------------------------------------ */

export function CorrectionRequestForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [field, setField] = useState<CorrectionField>('phone');

  const form = useForm<CorrectionRequestInput>({
    resolver: zodResolver(correctionRequestSchema),
    defaultValues: { fieldName: 'phone', requestedValue: '', reason: '' },
  });

  const onSubmit = async (values: CorrectionRequestInput) => {
    const result = await createCorrectionRequestAction(values);
    if (!result.ok) {
      setError(result.error?.message ?? 'Could not submit the correction request.');
      return;
    }
    setError(null);
    setDone(true);
    form.reset({ fieldName: values.fieldName, requestedValue: '', reason: '' });
    router.refresh();
  };

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-3">
      {error && (
        <p role="alert" className="rounded-md border border-destructive-border bg-destructive-bg px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="flex items-start gap-2 rounded-md border border-border bg-cricket-50 px-3 py-2 text-sm text-cricket-700 dark:bg-cricket-950 dark:text-cricket-300">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>Request submitted. An administrator will review it shortly.</span>
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="corrField" label="Field to correct" required>
          <Select
            id="corrField"
            {...form.register('fieldName', {
              onChange: (e) => setField(e.target.value as CorrectionField),
            })}
          >
            {CORRECTION_FIELDS.map((f) => (
              <option key={f} value={f}>{FIELD_LABELS[f]}</option>
            ))}
          </Select>
        </Field>
        <Field id="corrValue" label="Correct value" error={form.formState.errors.requestedValue?.message} required>
          {field === 'gender' ? (
            <Select id="corrValue" invalid={!!form.formState.errors.requestedValue} {...form.register('requestedValue')}>
              <option value="">Select…</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
              <option value="prefer_not_to_say">Prefer not to say</option>
            </Select>
          ) : field === 'marital_status' ? (
            <Select id="corrValue" invalid={!!form.formState.errors.requestedValue} {...form.register('requestedValue')}>
              <option value="">Select…</option>
              <option value="single">Single</option>
              <option value="married">Married</option>
              <option value="divorced">Divorced</option>
              <option value="widowed">Widowed</option>
              <option value="other">Other</option>
            </Select>
          ) : (
            <Input
              id="corrValue"
              type={field === 'date_of_birth' ? 'date' : field === 'personal_email' ? 'email' : 'text'}
              invalid={!!form.formState.errors.requestedValue}
              {...form.register('requestedValue')}
            />
          )}
        </Field>
      </div>
      <Field id="corrReason" label="Reason (optional)" error={form.formState.errors.reason?.message}>
        <Textarea id="corrReason" rows={2} placeholder="Why is this changing?" {...form.register('reason')} />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" loading={form.formState.isSubmitting}>
          Submit correction request
        </Button>
      </div>
    </form>
  );
}

export function CorrectionReviewItem({
  request,
  canReview,
}: {
  request: StaffCorrectionRequest;
  canReview: boolean;
}) {
  const router = useRouter();
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const review = async (status: 'approved' | 'rejected') => {
    setBusy(true);
    setError(null);
    const result = await reviewCorrectionAction(request.id, { status, notes });
    setBusy(false);
    if (!result.ok) {
      setError(result.error?.message ?? 'Could not review the request.');
      return;
    }
    router.refresh();
  };

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">
            {FIELD_LABELS[request.field_name] ?? humanize(request.field_name)}:{' '}
            <span className="text-primary">{request.requested_value}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            Requested {formatRelativeTime(request.created_at)}
            {request.reason ? ` · “${request.reason}”` : ''}
          </p>
          {request.review_notes && (
            <p className="mt-0.5 text-xs text-muted-foreground">Review: {request.review_notes}</p>
          )}
          {error && (
            <p role="alert" className="mt-1 text-sm text-destructive">{error}</p>
          )}
        </div>
        {request.status === 'approved' ? (
          <Badge variant="success">Approved</Badge>
        ) : request.status === 'rejected' ? (
          <Badge variant="danger">Rejected</Badge>
        ) : (
          <Badge variant="secondary">Pending</Badge>
        )}
      </div>
      {canReview && request.status === 'pending' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Input
            aria-label="Review notes"
            placeholder="Review notes (optional)"
            className="h-9 w-56"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <Button type="button" size="sm" disabled={busy} onClick={() => void review('approved')}>
            Approve &amp; apply
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void review('rejected')}>
            Reject
          </Button>
        </div>
      )}
    </li>
  );
}
