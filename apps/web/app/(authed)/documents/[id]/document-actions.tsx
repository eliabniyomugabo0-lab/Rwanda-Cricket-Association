'use client';

import {
  CheckCircle2,
  Download,
  Eye,
  FileWarning,
  Lock,
  Paperclip,
  Send,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { formatRelativeTime } from '@rca/shared';
import type {
  DocumentApproval,
  DocumentAttachment,
  DocumentSignature,
  DocumentStatus,
  DocumentStep,
  DocumentVersion,
} from '@rca/types';
import { humanize, STATUS_VARIANT } from '../types';
import { createClient } from '@/lib/supabase/client';
import {
  actOnStepAction,
  cancelDocumentAction,
  deleteAttachmentAction,
  getAttachmentUrlAction,
  getDocumentVersionUrlAction,
  issueDocumentAction,
  registerAttachmentAction,
  revokeDocumentAction,
  signDocumentAction,
  submitDocumentAction,
  verifyDocumentVersionIntegrityAction,
} from '../actions';

export interface EnrichedStep extends DocumentStep {
  mine: boolean;
  unlocked: boolean;
}

type ConfirmKind =
  | { kind: 'sign'; stepId: string }
  | { kind: 'cancel' }
  | { kind: 'issue' }
  | { kind: 'revoke' }
  | { kind: 'delete-attachment'; attachmentId: string };

export function DocumentActions({
  document,
  versions,
  steps,
  signatures,
  approvals,
  attachments,
  currentVersion,
  canSubmit,
  canIssue,
  canCancel,
  canRevoke,
  canCreateCorrection,
  canVerifyIntegrity,
  canUploadAttachments,
}: {
  document: { id: string; title: string; status: DocumentStatus; author_id: string | null };
  versions: DocumentVersion[];
  steps: EnrichedStep[];
  signatures: DocumentSignature[];
  approvals: DocumentApproval[];
  attachments: DocumentAttachment[];
  currentVersion: DocumentVersion | null;
  canSubmit: boolean;
  canIssue: boolean;
  canCancel: boolean;
  canRevoke: boolean;
  canCreateCorrection: boolean;
  canVerifyIntegrity: boolean;
  canUploadAttachments: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmKind | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [showRevokeForm, setShowRevokeForm] = useState(false);
  const [attFile, setAttFile] = useState<File | null>(null);
  const [attBusy, setAttBusy] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [integrityResult, setIntegrityResult] = useState<{
    versionId: string;
    matches: boolean;
    expectedHash: string | null;
    actualHash: string;
  } | null>(null);
  const [verifyingVersionId, setVerifyingVersionId] = useState<string | null>(null);

  const run = async (fn: () => Promise<{ ok: boolean; error?: { message: string } }>, success: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await fn();
    setBusy(false);
    if (!result.ok) {
      setError(result.error?.message ?? 'Something went wrong.');
      return false;
    }
    setNotice(success);
    router.refresh();
    return true;
  };

  const onView = async (versionId: string) => {
    setError(null);
    const result = await getDocumentVersionUrlAction(versionId);
    if (!result.ok || !result.data?.url) {
      setError(result.error?.message ?? 'Could not open the document.');
      return;
    }
    window.open(result.data.url, '_blank', 'noopener,noreferrer');
  };

  const onDownload = async (versionId: string) => {
    setError(null);
    const result = await getDocumentVersionUrlAction(versionId, true);
    if (!result.ok || !result.data?.url) {
      setError(result.error?.message ?? 'Could not download the document.');
      return;
    }
    window.open(result.data.url, '_blank', 'noopener,noreferrer');
  };

  const onVerifyIntegrity = async (versionId: string) => {
    setError(null);
    setIntegrityResult(null);
    setVerifyingVersionId(versionId);
    const result = await verifyDocumentVersionIntegrityAction(versionId);
    setVerifyingVersionId(null);
    if (!result.ok || !result.data) {
      setError(result.error?.message ?? 'Could not verify the document hash.');
      return;
    }
    setIntegrityResult({ versionId, ...result.data });
  };

  const onConfirm = async () => {
    if (!confirm) return;
    let ok = false;
    if (confirm.kind === 'sign') {
      ok = await run(() => signDocumentAction(confirm.stepId), 'Document signed. The signed copy is now the current version.');
    } else if (confirm.kind === 'cancel') {
      ok = await run(() => cancelDocumentAction(document.id), 'Document cancelled.');
    } else if (confirm.kind === 'issue') {
      ok = await run(() => issueDocumentAction(document.id), 'Document issued.');
    } else if (confirm.kind === 'revoke') {
      if (revokeReason.trim().length < 2) {
        setError('Give a reason for revoking this document.');
        return;
      }
      ok = await run(() => revokeDocumentAction(document.id, { reason: revokeReason.trim() }), 'Document revoked.');
    } else if (confirm.kind === 'delete-attachment') {
      ok = await run(() => deleteAttachmentAction(confirm.attachmentId), 'Attachment deleted.');
    }
    if (ok) setConfirm(null);
  };

  const onAddAttachment = async () => {
    if (!attFile) {
      setError('Choose a file to attach.');
      return;
    }
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(attFile.type)) {
      setError('Attachments must be PDF, JPG or PNG files.');
      return;
    }
    if (attFile.size > 10 * 1024 * 1024) {
      setError('Attachment must be 10 MB or smaller.');
      return;
    }
    setAttBusy(true);
    setError(null);
    setNotice(null);
    const supabase = createClient();
    const safeName = attFile.name.replace(/[^\w.\-]+/g, '_');
    const storagePath = `${document.id}/${crypto.randomUUID()}-${safeName}`;
    const { error: uploadError } = await supabase.storage
      .from('documents')
      .upload(storagePath, attFile, { contentType: attFile.type });
    if (uploadError) {
      setAttBusy(false);
      setError(uploadError.message);
      return;
    }
    const result = await registerAttachmentAction(document.id, {
      storagePath,
      fileName: attFile.name,
      mimeType: attFile.type,
      fileSizeBytes: attFile.size,
    });
    setAttBusy(false);
    if (!result.ok) {
      setError(result.error?.message ?? 'Could not add the attachment.');
      return;
    }
    setNotice('Attachment added.');
    setAttFile(null);
    const input = window.document.getElementById('attFileInput') as HTMLInputElement | null;
    if (input) input.value = '';
    router.refresh();
  };

  const onViewAttachment = async (id: string) => {
    setError(null);
    const result = await getAttachmentUrlAction(id);
    if (!result.ok || !result.data?.url) {
      setError(result.error?.message ?? 'Could not open the attachment.');
      return;
    }
    window.open(result.data.url, '_blank', 'noopener,noreferrer');
  };

  const onDownloadAttachment = async (id: string) => {
    setError(null);
    const result = await getAttachmentUrlAction(id, true);
    if (!result.ok || !result.data?.url) {
      setError(result.error?.message ?? 'Could not download the attachment.');
      return;
    }
    window.open(result.data.url, '_blank', 'noopener,noreferrer');
  };

  const stepStatusBadge = (step: EnrichedStep) => {
    switch (step.status) {
      case 'approved':
        return <Badge variant="success">Approved</Badge>;
      case 'signed':
        return <Badge variant="success">Signed</Badge>;
      case 'rejected':
        return <Badge variant="danger">Rejected</Badge>;
      case 'changes_requested':
        return <Badge variant="warning">Changes requested</Badge>;
      case 'skipped':
        return <Badge variant="outline">Skipped</Badge>;
      default:
        return <Badge variant="secondary">Pending</Badge>;
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <p role="alert" className="rounded-md border border-destructive-border bg-destructive-bg px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      {canCreateCorrection && (
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => router.push(`/documents/new?replaces=${encodeURIComponent(document.id)}`)}
        >
          Create correction
        </Button>
      )}
      {notice && (
        <p role="status" className="flex items-start gap-2 rounded-md border border-border bg-cricket-50 px-3 py-2 text-sm text-cricket-700 dark:bg-cricket-950 dark:text-cricket-300">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{notice}</span>
        </p>
      )}

      {/* Document-level actions */}
      <div className="flex flex-wrap gap-2">
        {canSubmit && (
          <Button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(() => submitDocumentAction(document.id), 'Document submitted into its workflow.')
            }
          >
            <Send className="h-4 w-4" aria-hidden /> Submit for review
          </Button>
        )}
        {canIssue && (
          <Button type="button" disabled={busy} onClick={() => setConfirm({ kind: 'issue' })}>
            <ShieldCheck className="h-4 w-4" aria-hidden /> Issue document
          </Button>
        )}
        {canCancel && (
          <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirm({ kind: 'cancel' })}>
            <XCircle className="h-4 w-4" aria-hidden /> Cancel document
          </Button>
        )}
        {canRevoke && (
          <Button type="button" variant="destructive" disabled={busy} onClick={() => setShowRevokeForm((v) => !v)}>
            <FileWarning className="h-4 w-4" aria-hidden /> Revoke…
          </Button>
        )}
      </div>

      {showRevokeForm && (
        <div className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-surface p-4">
          <Field id="revokeReason" label="Reason for revocation" required>
            <Input
              id="revokeReason"
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder="e.g. Superseded by corrected issue"
              className="w-72"
            />
          </Field>
          <Button
            type="button"
            variant="destructive"
            disabled={busy || revokeReason.trim().length < 2}
            onClick={() => setConfirm({ kind: 'revoke' })}
          >
            Revoke document
          </Button>
        </div>
      )}

      {/* Current version preview */}
      {currentVersion && (
        <Card>
          <CardHeader>
            <CardTitle>Current version (v{currentVersion.version})</CardTitle>
            <CardDescription>
              {currentVersion.file_name} · {(currentVersion.file_size_bytes / 1024).toFixed(1)} KB
              {currentVersion.sha256 ? ` · SHA-256 ${currentVersion.sha256.slice(0, 12)}…` : ''}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button type="button" variant="outline" onClick={() => void onView(currentVersion.id)}>
              <Eye className="h-4 w-4" aria-hidden /> Preview current version
            </Button>
            <Button type="button" variant="outline" onClick={() => void onDownload(currentVersion.id)}>
              <Download className="h-4 w-4" aria-hidden /> Download
            </Button>
            {canVerifyIntegrity && (
              <Button
                type="button"
                variant="outline"
                disabled={verifyingVersionId === currentVersion.id}
                loading={verifyingVersionId === currentVersion.id}
                onClick={() => void onVerifyIntegrity(currentVersion.id)}
              >
                Verify SHA-256
              </Button>
            )}
            <p className="mt-2 text-xs text-muted-foreground">
              Opens through a short-lived signed link. The exact bytes shown are the version in force.
            </p>
            {integrityResult?.versionId === currentVersion.id && (
              <p
                role="status"
                className={`mt-2 break-all text-xs ${integrityResult.matches ? 'text-cricket-700 dark:text-cricket-300' : 'text-destructive'}`}
              >
                {integrityResult.matches ? 'Hash matches stored version.' : 'Hash mismatch: stored bytes have changed.'}
                <span className="mt-1 block font-mono">Expected: {integrityResult.expectedHash ?? 'not recorded'}</span>
                <span className="block font-mono">Actual: {integrityResult.actualHash}</span>
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Workflow steps */}
      <Card>
        <CardHeader>
          <CardTitle>Approval &amp; signing workflow</CardTitle>
          <CardDescription>
            Steps were snapshotted from the configured workflow at submission. Signatures apply
            to the exact version shown and can never be made by anyone else.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {steps.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No workflow steps yet — submit the document to start the configured workflow.
            </p>
          ) : (
            <ol className="space-y-4">
              {steps.map((step) => (
                <li key={step.id} className="rounded-xl border border-border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">
                      {step.seq}. {step.title}
                      <span className="ml-2 text-sm font-normal text-muted-foreground">
                        {humanize(step.kind)}
                        {step.parallel_group !== null ? ` · parallel group ${step.parallel_group}` : ''}
                        {!step.required ? ' · optional' : ''}
                      </span>
                    </p>
                    {step.kind === 'issue' && step.status === 'approved'
                      ? <Badge variant="success">Issued</Badge>
                      : stepStatusBadge(step)}
                  </div>
                  {step.kind === 'sign' && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Placement: {
                        step.signature_placement === 'first_bottom_right'
                          ? 'first page, bottom right'
                          : step.signature_placement === 'last_bottom_left'
                            ? 'last page, bottom left'
                            : 'last page, bottom right'
                      }
                    </p>
                  )}
                  <p className="mt-1 text-xs text-muted-foreground">
                    {step.status === 'pending'
                      ? step.unlocked
                        ? step.mine
                          ? 'Waiting for you.'
                          : 'Waiting for the assigned ' + humanize(step.assignee_kind) + '.'
                        : 'Locked until earlier steps complete.'
                      : step.acted_at
                        ? `Acted ${formatRelativeTime(step.acted_at)}`
                        : ''}
                  </p>

                  {step.mine && step.status === 'pending' && step.unlocked && (
                    <div className="mt-3 space-y-2">
                      {step.kind === 'sign' ? (
                        <Button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirm({ kind: 'sign', stepId: step.id })}
                        >
                          <Lock className="h-4 w-4" aria-hidden /> Sign this version
                        </Button>
                      ) : step.kind === 'issue' ? (
                        <Button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirm({ kind: 'issue' })}
                        >
                          <ShieldCheck className="h-4 w-4" aria-hidden /> Issue document
                        </Button>
                      ) : (
                        <>
                          <Input
                            aria-label={`Notes for ${step.title}`}
                            placeholder="Notes (optional)"
                            value={notes[step.id] ?? ''}
                            onChange={(e) => setNotes((prev) => ({ ...prev, [step.id]: e.target.value }))}
                          />
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              size="sm"
                              disabled={busy}
                              onClick={() =>
                                void run(
                                  () => actOnStepAction(step.id, { decision: 'approve', notes: notes[step.id] ?? '' }),
                                  'Step approved.',
                                )
                              }
                            >
                              Approve
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() =>
                                void run(
                                  () => actOnStepAction(step.id, { decision: 'changes_requested', notes: notes[step.id] ?? '' }),
                                  'Changes requested from the author.',
                                )
                              }
                            >
                              Request changes
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() =>
                                void run(
                                  () => actOnStepAction(step.id, { decision: 'reject', notes: notes[step.id] ?? '' }),
                                  'Document rejected.',
                                )
                              }
                            >
                              Reject
                            </Button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>

      {/* Supporting attachments (not part of the signed version) */}
      <Card>
        <CardHeader>
          <CardTitle>Supporting attachments</CardTitle>
          <CardDescription>Reference files kept with this document. They are not stamped or signed.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {attachments.length === 0 ? (
            <p className="text-sm text-muted-foreground">No attachments yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {attachments.map((attachment) => (
                <li key={attachment.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <Paperclip className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="truncate">{attachment.file_name}</span>
                    <span className="text-xs text-muted-foreground">
                      {(attachment.file_size_bytes / 1024).toFixed(1)} KB · {formatRelativeTime(attachment.created_at)}
                    </span>
                  </span>
                  <span className="flex gap-1">
                    <Button type="button" variant="ghost" size="sm" onClick={() => void onViewAttachment(attachment.id)}>
                      <Eye className="h-4 w-4" aria-hidden /> View
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => void onDownloadAttachment(attachment.id)}>
                      <Download className="h-4 w-4" aria-hidden /> Download
                    </Button>
                    {canUploadAttachments && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Delete ${attachment.file_name}`}
                        onClick={() => setConfirm({ kind: 'delete-attachment', attachmentId: attachment.id })}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" aria-hidden />
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {canUploadAttachments && (
            <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
              <Field id="attFileInput" label="Add attachment (PDF/JPG/PNG ≤10 MB)">
                <Input
                  id="attFileInput"
                  type="file"
                  accept="application/pdf,image/jpeg,image/png"
                  onChange={(e) => setAttFile(e.target.files?.[0] ?? null)}
                />
              </Field>
              <Button type="button" size="sm" variant="outline" disabled={!attFile} loading={attBusy} onClick={() => void onAddAttachment()}>
                Add attachment
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Signatures + approvals evidence */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Signatures</CardTitle>
          </CardHeader>
          <CardContent>
            {signatures.length === 0 ? (
              <p className="text-sm text-muted-foreground">No signatures recorded yet.</p>
            ) : (
              <ul className="space-y-3 text-sm">
                {signatures.map((sig) => (
                  <li key={sig.id} className="rounded-lg border border-border p-3">
                    <p className="font-medium">
                      {sig.signer_name}
                      <span className="text-muted-foreground"> · {sig.signer_position}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {humanize(sig.method)} signature · {formatRelativeTime(sig.signed_at)} · hash{' '}
                      <span className="font-mono">{sig.document_hash.slice(0, 12)}…</span>
                      {sig.input_version_id && (
                        <span> · input v{versions.find((version) => version.id === sig.input_version_id)?.version ?? '?'} hash {sig.input_sha256?.slice(0, 12)}…</span>
                      )}
                      {sig.output_version_id && (
                        <span> · output v{versions.find((version) => version.id === sig.output_version_id)?.version ?? '?'} hash {sig.output_sha256?.slice(0, 12)}…</span>
                      )}
                      {sig.status === 'revoked' ? ' · REVOKED' : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Versions &amp; approvals</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="space-y-1 text-sm">
              {versions.map((version) => (
                <li key={version.id} className="flex items-center justify-between gap-2 py-1">
                  <span>
                    v{version.version} · {version.file_name}
                    {version.id === currentVersion?.id ? ' (current)' : ''}
                  </span>
                  <span className="flex items-center gap-1">
                    <Button type="button" variant="ghost" size="sm" onClick={() => void onView(version.id)}>
                      <Eye className="h-4 w-4" aria-hidden /> View
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => void onDownload(version.id)}>
                      <Download className="h-4 w-4" aria-hidden /> Download
                    </Button>
                    {canVerifyIntegrity && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={verifyingVersionId === version.id}
                        onClick={() => void onVerifyIntegrity(version.id)}
                      >
                        Verify hash
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            {integrityResult && (
              <p role="status" className={`break-all border-t border-border pt-3 text-xs ${integrityResult.matches ? 'text-cricket-700 dark:text-cricket-300' : 'text-destructive'}`}>
                v{versions.find((version) => version.id === integrityResult.versionId)?.version ?? '?'}{' '}
                {integrityResult.matches ? 'hash matches stored version.' : 'hash mismatch: stored bytes have changed.'}
                <span className="mt-1 block font-mono">Expected: {integrityResult.expectedHash ?? 'not recorded'}</span>
                <span className="block font-mono">Actual: {integrityResult.actualHash}</span>
              </p>
            )}
            {approvals.length > 0 && (
              <ul className="space-y-2 border-t border-border pt-3 text-sm">
                {approvals.map((approval) => (
                  <li key={approval.id}>
                    <span className="font-medium">{humanize(approval.decision)}</span>{' '}
                    <span className="text-muted-foreground">· {formatRelativeTime(approval.acted_at)}</span>
                    {approval.notes && (
                      <span className="block text-xs text-muted-foreground">“{approval.notes}”</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        onConfirm={() => void onConfirm()}
        title={
          confirm?.kind === 'sign'
            ? 'Sign this document version?'
            : confirm?.kind === 'issue'
              ? 'Issue this document?'
              : confirm?.kind === 'revoke'
                ? 'Revoke this document?'
                : confirm?.kind === 'delete-attachment'
                  ? 'Delete attachment?'
                  : 'Cancel this document?'
        }
        message={
          confirm?.kind === 'sign'
            ? 'Your independently verified visual signature will be stamped onto the current PDF version and recorded with both input and output SHA-256 hashes. This is a visual stamp, not a cryptographic PAdES signature. Signed versions cannot be overwritten.'
            : confirm?.kind === 'issue'
              ? 'The fully signed document becomes the issued record.'
              : confirm?.kind === 'revoke'
                ? 'Revocation is recorded with your reason and the document can no longer be relied on as issued. The signed copies and audit trail are preserved.'
                : confirm?.kind === 'delete-attachment'
                  ? 'The attachment file and its record will be permanently removed.'
                  : 'The document will be cancelled. Drafts and history are preserved.'
        }
        confirmLabel={
          confirm?.kind === 'sign'
            ? 'Sign document'
            : confirm?.kind === 'issue'
              ? 'Issue document'
              : confirm?.kind === 'revoke'
                ? 'Revoke document'
                : confirm?.kind === 'delete-attachment'
                  ? 'Delete attachment'
                  : 'Cancel document'
        }
        destructive={confirm?.kind === 'cancel' || confirm?.kind === 'revoke' || confirm?.kind === 'delete-attachment'}
        loading={busy}
      />
    </div>
  );
}
