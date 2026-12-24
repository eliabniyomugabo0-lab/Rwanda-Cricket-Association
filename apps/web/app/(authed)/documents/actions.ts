'use server';

/**
 * Document management actions: create/register/submit documents, act on
 * workflow steps (review/approve), sign with a verified personal signature
 * profile, issue/revoke, administrator configuration (categories,
 * workflows, authority grants, ACLs) and signature-profile enrolment.
 *
 * Contract (mirrors staff/actions.ts): authenticate → global permission or
 * fine-grained category authority → Zod validation → writes (RLS user client for ordinary records; the
 * service-role admin client only where RLS deliberately denies direct
 * writes to everyone, e.g. step transitions and signature evidence) →
 * revalidate. Authority is resolved against `signing_authority_grants`
 * data — never hardcoded roles or names.
 */

import { createHash, randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { z } from 'zod';
import {
  isStepUnlocked,
} from '@rca/shared';
import {
  dmsFileMatches,
  zodErrorDetails,
} from '@rca/validation';
import {
  authorityGrantSchema,
  documentAclSchema,
  documentAttachmentSchema,
  documentCategorySchema,
  documentCreateSchema,
  documentReviewSchema,
  documentTemplateSchema,
  documentVersionSchema,
  revokeSchema,
  signatureProfileSchema,
  verifySignatureProfileSchema,
  workflowSchema,
} from '@rca/validation';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { hasPermission, requirePermission, requireUser } from '@/lib/auth';
import type { ActionResult } from '../staff/actions';
import type { SigningAction } from '@rca/types';

const fail = (message: string, details?: Record<string, string[]>): ActionResult => ({
  ok: false,
  error: { message, ...(details ? { details } : {}) },
});

const succeed = (id?: string): ActionResult => ({ ok: true, data: id ? { id } : {} });

function validate<T>(schema: z.ZodType<T>, input: unknown) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      result: fail('Please correct the highlighted fields.', zodErrorDetails(parsed.error)),
    };
  }
  return { ok: true as const, value: parsed.data };
}

function toFailure(error: unknown, fallback: string): ActionResult {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = String((error as { message: unknown }).message);
    if (message) return fail(message);
  }
  return fail(fallback);
}

type Admin = ReturnType<typeof createAdminClient>;
type Caller = Awaited<ReturnType<typeof requireUser>>;

/* ------------------------------------------------------------------ */
/* Authority resolution (category-scoped grants)                       */
/* ------------------------------------------------------------------ */

interface GrantRow {
  grantee_kind: string;
  grantee_ref: string;
}

async function loadGrants(admin: Admin, categoryId: string, action: SigningAction): Promise<GrantRow[]> {
  const { data, error } = await admin
    .from('signing_authority_grants')
    .select('grantee_kind, grantee_ref')
    .eq('category_id', categoryId)
    .eq('action', action);
  if (error) throw error;
  return (data ?? []) as GrantRow[];
}

async function headDepartmentIds(admin: Admin, userId: string): Promise<string[]> {
  const { data, error } = await admin.from('departments').select('id').eq('head_id', userId);
  if (error) throw error;
  return (data ?? []).map((d: { id: string }) => d.id);
}

function grantMatches(grants: GrantRow[], user: Caller, headedDeptIds: string[]): boolean {
  return grants.some((g) => {
    if (g.grantee_kind === 'user') return g.grantee_ref === user.id;
    if (g.grantee_kind === 'role') return g.grantee_ref === user.profile.role;
    if (g.grantee_kind === 'department') {
      return (
        g.grantee_ref === user.profile.department_id ||
        headedDeptIds.includes(g.grantee_ref)
      );
    }
    return false;
  });
}

/** Does any authority grant exist for this category+action (configured?). */
async function hasAnyGrant(admin: Admin, categoryId: string, action: SigningAction): Promise<boolean> {
  const grants = await loadGrants(admin, categoryId, action);
  return grants.length > 0;
}

async function userHasAuthority(
  admin: Admin,
  categoryId: string,
  action: SigningAction,
  user: Caller,
): Promise<boolean> {
  const grants = await loadGrants(admin, categoryId, action);
  if (grants.length === 0) return false;
  const headed = await headDepartmentIds(admin, user.id);
  return grantMatches(grants, user, headed);
}

/** Step assignee check (user / role / department incl. department heads). */
async function isStepAssignee(
  admin: Admin,
  step: { assignee_kind: string; assignee_ref: string },
  user: Caller,
): Promise<boolean> {
  if (step.assignee_kind === 'user') return step.assignee_ref === user.id;
  if (step.assignee_kind === 'role') return step.assignee_ref === user.profile.role;
  if (step.assignee_kind === 'department') {
    if (step.assignee_ref === user.profile.department_id) return true;
    const headed = await headDepartmentIds(admin, user.id);
    return headed.includes(step.assignee_ref);
  }
  return false;
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/* ------------------------------------------------------------------ */
/* Create / register versions / submit                                 */
/* ------------------------------------------------------------------ */

export async function createDocumentAction(input: unknown): Promise<ActionResult> {
  try {
    const caller = await requireUser();
    const parsed = validate(documentCreateSchema, input);
    if (!parsed.ok) return parsed.result;
    const v = parsed.value;

    const admin = createAdminClient();
    const [configured, categoryAuthority] = await Promise.all([
      hasAnyGrant(admin, v.categoryId, 'create'),
      userHasAuthority(admin, v.categoryId, 'create', caller),
    ]);
    const allowed =
      hasPermission(caller.profile, 'documents.configure') ||
      categoryAuthority ||
      (hasPermission(caller.profile, 'documents.create') && !configured);
    if (!allowed) {
      return fail('You are not authorised to create documents in this category. Ask an administrator to grant create authority.');
    }

    let replacesDocumentId: string | null = null;
    if (v.replacesDocumentId) {
      const { data: original, error: originalError } = await admin
        .from('documents')
        .select('id, status, category_id, source, department_id, profile_id')
        .eq('id', v.replacesDocumentId)
        .single();
      if (originalError || !original) return fail('The document being corrected is not accessible.');
      if (original.status !== 'issued') {
        return fail('Corrections can only replace an issued document.');
      }
      if (
        original.category_id !== v.categoryId ||
        original.source !== v.source ||
        original.department_id !== (v.departmentId || null) ||
        original.profile_id !== (v.profileId || null)
      ) {
        return fail('A correction must retain the original category, source, department, and staff link.');
      }
      replacesDocumentId = original.id;
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('documents')
      .insert({
        title: v.title,
        category_id: v.categoryId,
        source: v.source,
        department_id: v.departmentId || null,
        profile_id: v.profileId || null,
        author_id: caller.id,
        replaces_document_id: replacesDocumentId,
      })
      .select('id')
      .single();
    if (error) return fail(error.message);

    revalidatePath('/documents');
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not create the document.');
  }
}

export async function registerDocumentVersionAction(
  documentId: string,
  input: unknown,
): Promise<ActionResult> {
  try {
    const caller = await requireUser();
    const parsed = validate(documentVersionSchema, input);
    if (!parsed.ok) return parsed.result;
    const v = parsed.value;

    if (!v.storagePath.startsWith(`${documentId}/`)) {
      return fail('The uploaded file does not belong to this document.');
    }

    const supabase = await createClient();
    const { data: doc, error: docError } = await supabase
      .from('documents')
      .select('id, author_id, status')
      .eq('id', documentId)
      .single();
    if (docError) return fail('That document no longer exists or is not accessible.');
    if (doc.author_id !== caller.id && !hasPermission(caller.profile, 'documents.configure')) {
      return fail('Only the author or an administrator can add versions to this document.');
    }
    if (!['draft', 'changes_requested', 'rejected'].includes(doc.status)) {
      return fail('Versions can only be added while the document is a draft, changes-requested, or rejected.');
    }

    // Hash the exact stored bytes server-side (authoritative integrity).
    const admin = createAdminClient();
    const { data: file, error: downloadError } = await admin.storage
      .from('documents')
      .download(v.storagePath);
    if (downloadError || !file) return fail('The uploaded file could not be read back from storage.');
    if (file.size !== v.fileSizeBytes) return fail('The uploaded file size does not match the registered size.');
    const bytes = await file.arrayBuffer();
    if (!dmsFileMatches(new Uint8Array(bytes), v.fileName, v.mimeType)) {
      return fail('The file contents, extension, and declared MIME type must match an allowed PDF, JPG, or PNG file.');
    }
    const hash = sha256Hex(new Uint8Array(bytes));

    const { data: versionId, error } = await supabase.rpc('dms_register_document_version', {
      p_document_id: documentId,
      p_storage_path: v.storagePath,
      p_file_name: v.fileName,
      p_mime_type: v.mimeType,
      p_file_size_bytes: v.fileSizeBytes,
      p_sha256: hash,
    });
    if (error || !versionId) return fail(error?.message ?? 'Could not register the document version.');

    revalidatePath(`/documents/${documentId}`);
    return succeed(versionId);
  } catch (error) {
    return toFailure(error, 'Could not register the document version.');
  }
}

export async function submitDocumentAction(id: string): Promise<ActionResult> {
  try {
    const caller = await requireUser();
    const supabase = await createClient();
    const { data: doc, error: docError } = await supabase
      .from('documents')
      .select('id, author_id, status, category_id, department_id, current_version_id')
      .eq('id', id)
      .single();
    if (docError) return fail('That document no longer exists or is not accessible.');
    if (doc.author_id !== caller.id && !hasPermission(caller.profile, 'documents.configure')) {
      return fail('Only the author or an administrator can submit this document.');
    }
    if (!['draft', 'changes_requested', 'rejected'].includes(doc.status)) {
      return fail('This document cannot be submitted in its current state.');
    }
    if (!doc.current_version_id) {
      return fail('Upload a file version before submitting.');
    }

    const { error: submitError } = await supabase.rpc('dms_submit_document', {
      p_document_id: id,
    });
    if (submitError) return fail(submitError.message);

    revalidatePath(`/documents/${id}`);
    revalidatePath('/documents');
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not submit the document.');
  }
}

/* ------------------------------------------------------------------ */
/* Review / approve steps                                              */
/* ------------------------------------------------------------------ */

export async function actOnStepAction(stepId: string, input: unknown): Promise<ActionResult> {
  try {
    const caller = await requireUser();
    const parsed = validate(documentReviewSchema, input);
    if (!parsed.ok) return parsed.result;

    const admin = createAdminClient();
    const { data: step } = await admin
      .from('document_steps')
      .select('*, document:documents(id, title, status, category_id, current_version_id, author_id, workflow_round)')
      .eq('id', stepId)
      .single();
    if (!step) return fail('That workflow step no longer exists.');
    if (!['review', 'approve', 'verify'].includes(step.kind)) {
      return fail('Signing and issuance steps must use their dedicated actions.');
    }
    if (step.workflow_round !== step.document.workflow_round) {
      return fail('This step belongs to a previous submission round.');
    }

    const isVerify = step.kind === 'verify';
    if (isVerify) {
      await requirePermission('documents.verify');
    } else {
      await requirePermission('documents.approve');
      const allowed =
        hasPermission(caller.profile, 'documents.configure') ||
        (await userHasAuthority(admin, step.document.category_id, step.kind === 'sign' ? 'sign' : 'approve', caller)) ||
        (await isStepAssignee(admin, step, caller));
      if (!allowed) {
        return fail('You are not authorised to act on this step for this document category.');
      }
    }

    if (step.status !== 'pending') return fail('This step has already been completed.');
    if (!(await isStepAssignee(admin, step, caller))) {
      return fail('This step is assigned to someone else.');
    }

    const { data: allSteps } = await admin
      .from('document_steps')
      .select('kind, required, parallel_group, seq, status')
      .eq('document_id', step.document_id)
      .eq('workflow_round', step.workflow_round);
    if (!isStepUnlocked(allSteps ?? [], step)) {
      return fail('Earlier steps must be completed first.');
    }

    const decision = parsed.value.decision;
    const supabase = await createClient();
    const { error: actionError } = await supabase.rpc('dms_act_on_step', {
      p_step_id: stepId,
      p_decision: decision,
      p_notes: parsed.value.notes || null,
    });
    if (actionError) return fail(actionError.message);

    revalidatePath(`/documents/${step.document_id}`);
    revalidatePath('/documents');
    return succeed(stepId);
  } catch (error) {
    return toFailure(error, 'Could not record your decision.');
  }
}

/* ------------------------------------------------------------------ */
/* Signing                                                             */
/* ------------------------------------------------------------------ */

export async function signDocumentAction(stepId: string): Promise<ActionResult> {
  try {
    const caller = await requireUser();
    await requirePermission('documents.sign');

    const admin = createAdminClient();
    const { data: step } = await admin
      .from('document_steps')
      .select('*, document:documents(id, title, status, category_id, current_version_id, author_id, workflow_round)')
      .eq('id', stepId)
      .single();
    if (!step) return fail('That signing step no longer exists.');
    if (step.kind !== 'sign') return fail('This step is not a signing step.');
    if (step.workflow_round !== step.document.workflow_round) {
      return fail('This signing step belongs to a previous submission round.');
    }
    if (step.status !== 'pending') return fail('This signing step has already been completed.');
    if (!(await isStepAssignee(admin, step, caller))) {
      return fail('You are not the designated signer for this step. Signing as another person is not permitted.');
    }

    if (!(await userHasAuthority(admin, step.document.category_id, 'sign', caller))) {
      return fail('You do not hold signing authority for this document category.');
    }

    const { data: allSteps } = await admin
      .from('document_steps')
      .select('kind, required, parallel_group, seq, status')
      .eq('document_id', step.document_id)
      .eq('workflow_round', step.workflow_round);
    if (!isStepUnlocked(allSteps ?? [], step)) {
      return fail('Earlier steps must be completed before signing.');
    }
    if (!['under_review', 'awaiting_signature', 'partially_signed'].includes(step.document.status)) {
      return fail('This document is not ready for signature.');
    }

    // The caller's OWN verified, active signature profile is mandatory.
    const { data: sigProfile } = await admin
      .from('staff_signature_profiles')
      .select('*')
      .eq('profile_id', caller.id)
      .maybeSingle();
    if (!sigProfile || sigProfile.verification_status !== 'verified' || !sigProfile.is_active) {
      return fail(
        'You do not have a verified, active signature profile yet. Enrol one in Settings → My signature and ask an administrator to verify it.',
      );
    }

    const versionId = step.document.current_version_id;
    if (!versionId) return fail('The document has no current version to sign.');

    const { data: version } = await admin
      .from('document_versions')
      .select('*')
      .eq('id', versionId)
      .single();
    if (!version || version.mime_type !== 'application/pdf') {
      return fail('Only PDF versions can be signed.');
    }

    // Integrity: recompute the hash of the stored bytes and compare.
    const { data: originalFile, error: dlError } = await admin.storage
      .from('documents')
      .download(version.storage_path);
    if (dlError || !originalFile) return fail('Could not read the document version from storage.');
    const originalBytes = await originalFile.arrayBuffer();
    const recomputed = sha256Hex(new Uint8Array(originalBytes));
    if (!version.sha256 || recomputed !== version.sha256) {
      return fail('Document integrity check failed: the file changed since registration. Signing refused.');
    }

    // Download the signer's signature asset.
    const { data: sigFile, error: sigError } = await admin.storage
      .from('signatures')
      .download(sigProfile.signature_path);
    if (sigError || !sigFile) return fail('Your signature image could not be loaded. Please re-enrol your signature.');
    const sigBytes = new Uint8Array(await sigFile.arrayBuffer());
    if (
      sigFile.size !== sigProfile.file_size_bytes ||
      !dmsFileMatches(sigBytes, sigProfile.signature_path, 'image/png')
    ) {
      return fail('Your registered signature asset is invalid. Please re-enrol it before signing.');
    }

    // Stamp signature + printed attestation into a NEW version.
    const pdf = await PDFDocument.load(originalBytes);
    const signatureImage = await pdf.embedPng(sigBytes);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const placement =
      (step as { signature_placement?: string }).signature_placement ?? 'last_bottom_right';
    const pages = pdf.getPages();
    const stampPage =
      placement === 'first_bottom_right' ? pages[0] : pages[pages.length - 1];
    if (!stampPage) return fail('The document has no pages to sign.');
    const { width, height } = stampPage.getSize();
    const margin = 36;
    const maxWidth = Math.min(150, width - margin * 2);
    const maxHeight = Math.min(78, height - margin * 2 - 48);
    if (maxWidth <= 0 || maxHeight <= 0) {
      return fail('The selected PDF page is too small for a readable signature block.');
    }
    const imageScale = Math.min(
      1,
      maxWidth / signatureImage.width,
      maxHeight / signatureImage.height,
    );
    const imgW = signatureImage.width * imageScale;
    const imgH = signatureImage.height * imageScale;
    const x = placement === 'last_bottom_left' ? margin : width - margin - imgW;
    const imageY = margin + 48;
    stampPage.drawImage(signatureImage, { x, y: imageY, width: imgW, height: imgH });
    const lines = [
      sigProfile.display_name,
      sigProfile.official_position,
      new Date().toISOString().slice(0, 10),
      `Input SHA-256 ${recomputed.slice(0, 12)}…`,
    ];
    lines.forEach((line, i) => {
      stampPage.drawText(line, {
        x,
        y: margin + 32 - i * 9,
        size: 8,
        font,
        color: rgb(0.09, 0.13, 0.27),
        maxWidth,
      });
    });
    const stampedBytes = await pdf.save();
    if (stampedBytes.byteLength > 10 * 1024 * 1024) {
      return fail('The signed PDF exceeds the 10 MB document version limit.');
    }
    const stampedHash = sha256Hex(stampedBytes);

    const stampedPath = `${step.document_id}/${randomUUID()}-signed.pdf`;

    const { error: uploadError } = await admin.storage
      .from('documents')
      .upload(stampedPath, stampedBytes, { contentType: 'application/pdf', upsert: false });
    if (uploadError) return fail(uploadError.message);

    const { data: outputVersionId, error: commitError } = await admin.rpc('dms_commit_visual_signature', {
      p_actor_id: caller.id,
      p_step_id: stepId,
      p_input_version_id: version.id,
      p_input_sha256: recomputed,
      p_output_storage_path: stampedPath,
      p_output_file_name: 'signed.pdf',
      p_output_file_size_bytes: stampedBytes.byteLength,
      p_output_sha256: stampedHash,
    });
    if (commitError || !outputVersionId) {
      const { error: cleanupError } = await admin.storage
        .from('documents')
        .remove([stampedPath]);
      if (cleanupError) {
        return fail(`Signing was not committed (${commitError?.message ?? 'No output version returned'}); temporary file cleanup also failed: ${cleanupError.message}`);
      }
      return fail(commitError?.message ?? 'Signing was not committed.');
    }

    revalidatePath(`/documents/${step.document_id}`);
    revalidatePath('/documents');
    return succeed(stepId);
  } catch (error) {
    return toFailure(error, 'Signing failed. Please try again.');
  }
}

/* ------------------------------------------------------------------ */
/* Issue / cancel / revoke                                             */
/* ------------------------------------------------------------------ */

export async function issueDocumentAction(id: string): Promise<ActionResult> {
  try {
    await requireUser();
    const supabase = await createClient();
    const { error } = await supabase.rpc('dms_transition_document', {
      p_document_id: id,
      p_action: 'issue',
      p_reason: null,
    });
    if (error) return fail(error.message);

    revalidatePath(`/documents/${id}`);
    revalidatePath('/documents');
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not issue the document.');
  }
}

export async function cancelDocumentAction(id: string): Promise<ActionResult> {
  try {
    await requireUser();
    const supabase = await createClient();
    const { error } = await supabase.rpc('dms_transition_document', {
      p_document_id: id,
      p_action: 'cancel',
      p_reason: null,
    });
    if (error) return fail(error.message);

    revalidatePath(`/documents/${id}`);
    revalidatePath('/documents');
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not cancel the document.');
  }
}

export async function revokeDocumentAction(id: string, input: unknown): Promise<ActionResult> {
  try {
    await requirePermission('documents.configure');
    const parsed = validate(revokeSchema, input);
    if (!parsed.ok) return parsed.result;

    const supabase = await createClient();
    const { error } = await supabase.rpc('dms_transition_document', {
      p_document_id: id,
      p_action: 'revoke',
      p_reason: parsed.value.reason,
    });
    if (error) return fail(error.message);

    revalidatePath(`/documents/${id}`);
    revalidatePath('/documents');
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not revoke the document.');
  }
}

/* ------------------------------------------------------------------ */
/* Signed viewing                                                      */
/* ------------------------------------------------------------------ */

interface DocumentUrlResult {
  ok: boolean;
  error?: { message: string };
  data?: { url: string };
}

export async function getDocumentVersionUrlAction(
  versionId: string,
  download = false,
): Promise<DocumentUrlResult> {
  try {
    await requireUser();
    const supabase = await createClient();
    const { data: version, error } = await supabase
      .from('document_versions')
      .select('storage_path, file_name')
      .eq('id', versionId)
      .single();
    if (error || !version) {
      return { ok: false, error: { message: 'That version no longer exists or is not accessible.' } };
    }
    const { data, error: urlError } = await supabase.storage
      .from('documents')
      .createSignedUrl(
        version.storage_path,
        60,
        download ? { download: version.file_name } : undefined,
      );
    if (urlError || !data?.signedUrl) {
      return { ok: false, error: { message: 'Could not open the document. Please try again.' } };
    }
    return { ok: true, data: { url: data.signedUrl } };
  } catch (error) {
    return { ok: false, error: { message: error instanceof Error ? error.message : 'Could not open the document.' } };
  }
}

interface IntegrityCheckResult {
  ok: boolean;
  error?: { message: string };
  data?: { matches: boolean; expectedHash: string | null; actualHash: string };
}

export async function verifyDocumentVersionIntegrityAction(
  versionId: string,
): Promise<IntegrityCheckResult> {
  try {
    await requirePermission('documents.verify');
    const supabase = await createClient();
    const { data: version, error: versionError } = await supabase
      .from('document_versions')
      .select('document_id, storage_path, sha256')
      .eq('id', versionId)
      .single();
    if (versionError || !version) {
      return { ok: false, error: { message: 'That version is not accessible.' } };
    }

    const admin = createAdminClient();
    const { data: file, error: downloadError } = await admin.storage
      .from('documents')
      .download(version.storage_path);
    if (downloadError || !file) {
      return { ok: false, error: { message: 'The stored document bytes could not be read for verification.' } };
    }
    const actualHash = sha256Hex(new Uint8Array(await file.arrayBuffer()));
    const { data: matches, error: recordError } = await supabase.rpc('dms_record_integrity_check', {
      p_version_id: versionId,
      p_actual_sha256: actualHash,
    });
    if (recordError || matches === null) {
      return {
        ok: false,
        error: { message: recordError?.message ?? 'The integrity result could not be recorded.' },
      };
    }
    return {
      ok: true,
      data: { matches, expectedHash: version.sha256, actualHash },
    };
  } catch (error) {
    return {
      ok: false,
      error: { message: error instanceof Error ? error.message : 'Could not verify document integrity.' },
    };
  }
}

/* ------------------------------------------------------------------ */
/* Administration: categories, workflows, authority, ACLs              */
/* ------------------------------------------------------------------ */

export async function createCategoryAction(input: unknown): Promise<ActionResult> {
  try {
    await requirePermission('documents.configure');
    const parsed = validate(documentCategorySchema, input);
    if (!parsed.ok) return parsed.result;
    const v = parsed.value;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('document_categories')
      .insert({
        code: v.code,
        display_name: v.displayName,
        description: v.description || null,
        source_kind: v.sourceKind,
        is_confidential: v.isConfidential ?? false,
        is_active: v.isActive ?? true,
      })
      .select('id')
      .single();
    if (error) return fail(error.message);

    revalidatePath('/settings/documents/authority');
    revalidatePath('/documents/new');
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not create the category.');
  }
}

export async function updateCategoryAction(id: string, input: unknown): Promise<ActionResult> {
  try {
    await requirePermission('documents.configure');
    const parsed = validate(documentCategorySchema.partial(), input);
    if (!parsed.ok) return parsed.result;
    const v = parsed.value;

    const payload: Record<string, unknown> = {};
    if (v.code !== undefined) payload.code = v.code;
    if (v.displayName !== undefined) payload.display_name = v.displayName;
    if (v.description !== undefined) payload.description = v.description || null;
    if (v.sourceKind !== undefined) payload.source_kind = v.sourceKind;
    if (v.isConfidential !== undefined) payload.is_confidential = v.isConfidential;
    if (v.isActive !== undefined) payload.is_active = v.isActive;

    const supabase = await createClient();
    const { error } = await supabase.from('document_categories').update(payload).eq('id', id);
    if (error) return fail(error.message);

    revalidatePath('/settings/documents/authority');
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not update the category.');
  }
}

async function validateAssigneeRefs(
  admin: Admin,
  steps: { assigneeKind: string; assigneeRef: string }[],
): Promise<string | null> {
  for (const step of steps) {
    if (step.assigneeKind === 'role') {
      const { data: role, error: roleError } = await admin
        .from('roles')
        .select('name')
        .eq('name', step.assigneeRef)
        .maybeSingle();
      if (roleError) return roleError.message;
      if (!role) {
        return `Unknown role “${step.assigneeRef}” in workflow steps.`;
      }
      const { count, error } = await admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role', step.assigneeRef)
        .eq('status', 'active');
      if (error) return error.message;
      if (!count) return `Role “${step.assigneeRef}” has no active staff assignee.`;
    } else if (step.assigneeKind === 'user') {
      const { data, error } = await admin
        .from('profiles')
        .select('id, status')
        .eq('id', step.assigneeRef)
        .maybeSingle();
      if (error) return error.message;
      if (!data || data.status !== 'active') {
        return 'Each workflow user assignee must be an active staff account.';
      }
    } else if (step.assigneeKind === 'department') {
      const { data, error } = await admin
        .from('departments')
        .select('id, is_active, head_id')
        .eq('id', step.assigneeRef)
        .maybeSingle();
      if (error) return error.message;
      if (!data || !data.is_active) return 'Each workflow department assignee must be active.';
      const [{ count: memberCount, error: memberError }, head] = await Promise.all([
        admin
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('department_id', step.assigneeRef)
          .eq('status', 'active'),
        data.head_id
          ? admin.from('profiles').select('status').eq('id', data.head_id).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      if (memberError) return memberError.message;
      if (!memberCount && head.data?.status !== 'active') {
        return 'Each workflow department assignee must have an active member or department head.';
      }
    }
  }
  return null;
}

export async function createWorkflowAction(input: unknown): Promise<ActionResult> {
  try {
    await requirePermission('documents.configure');
    const parsed = validate(workflowSchema, input);
    if (!parsed.ok) return parsed.result;
    const v = parsed.value;

    const admin = createAdminClient();
    const refError = await validateAssigneeRefs(admin, v.steps);
    if (refError) return fail(refError);

    const supabase = await createClient();
    const { data: workflowId, error } = await supabase.rpc('dms_create_workflow', {
      p_category_id: v.categoryId,
      p_department_id: v.departmentId || null,
      p_name: v.name,
      p_is_active: v.isActive ?? true,
      p_steps: v.steps.map((step) => ({
        kind: step.kind,
        title: step.title,
        assignee_kind: step.assigneeKind,
        assignee_ref: step.assigneeRef,
        required: step.required ?? true,
        parallel_group: step.parallelGroup ?? null,
        signature_placement: step.signaturePlacement ?? 'last_bottom_right',
      })),
    });
    if (error || !workflowId) return fail(error?.message ?? 'Could not create the workflow.');

    revalidatePath('/settings/documents/workflows');
    return succeed(workflowId);
  } catch (error) {
    return toFailure(error, 'Could not create the workflow.');
  }
}

const workflowActiveSchema = z.object({ isActive: z.boolean() });

export async function setWorkflowActiveAction(id: string, input: unknown): Promise<ActionResult> {
  try {
    await requirePermission('documents.configure');
    const parsed = validate(workflowActiveSchema, input);
    if (!parsed.ok) return parsed.result;

    const supabase = await createClient();
    const { error } = await supabase
      .from('document_workflows')
      .update({ is_active: parsed.value.isActive })
      .eq('id', id);
    if (error) return fail(error.message);

    revalidatePath('/settings/documents/workflows');
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not update the workflow.');
  }
}

export async function deleteWorkflowAction(id: string): Promise<ActionResult> {
  try {
    await requirePermission('documents.configure');
    const supabase = await createClient();
    const { error } = await supabase.from('document_workflows').delete().eq('id', id);
    if (error) return fail(error.message);

    revalidatePath('/settings/documents/workflows');
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not delete the workflow.');
  }
}

export async function setAuthorityGrantAction(input: unknown): Promise<ActionResult> {
  try {
    const caller = await requirePermission('documents.configure');
    const parsed = validate(authorityGrantSchema, input);
    if (!parsed.ok) return parsed.result;
    const v = parsed.value;

    const admin = createAdminClient();
    const refError = await validateAssigneeRefs(admin, [
      { assigneeKind: v.granteeKind, assigneeRef: v.granteeRef },
    ]);
    if (refError) return fail(refError);

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('signing_authority_grants')
      .upsert(
        {
          category_id: v.categoryId,
          action: v.action,
          grantee_kind: v.granteeKind,
          grantee_ref: v.granteeRef,
          granted_by: caller.id,
        },
        { onConflict: 'category_id,action,grantee_kind,grantee_ref', ignoreDuplicates: true },
      )
      .select('id')
      .single();
    if (error) return fail(error.message);

    revalidatePath('/settings/documents/authority');
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not save the authority grant.');
  }
}

export async function deleteAuthorityGrantAction(id: string): Promise<ActionResult> {
  try {
    await requirePermission('documents.configure');
    const supabase = await createClient();
    const { error } = await supabase.from('signing_authority_grants').delete().eq('id', id);
    if (error) return fail(error.message);

    revalidatePath('/settings/documents/authority');
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not remove the authority grant.');
  }
}

export async function setDocumentAclAction(documentId: string, input: unknown): Promise<ActionResult> {
  try {
    const caller = await requireUser();
    const parsed = validate(documentAclSchema, input);
    if (!parsed.ok) return parsed.result;

    const supabase = await createClient();
    const { data: doc } = await supabase
      .from('documents')
      .select('author_id')
      .eq('id', documentId)
      .single();
    if (!doc) return fail('That document no longer exists or is not accessible.');
    if (doc.author_id !== caller.id && !hasPermission(caller.profile, 'documents.configure')) {
      return fail('Only the author or an administrator can share this document.');
    }

    const { error } = await supabase.from('document_access_permissions').insert({
      document_id: documentId,
      grantee_kind: parsed.value.granteeKind,
      grantee_ref: parsed.value.granteeRef,
      access: parsed.value.access,
      granted_by: caller.id,
    });
    if (error) {
      if (/unique|duplicate/i.test(error.message)) return fail('That access grant already exists.');
      return fail(error.message);
    }

    revalidatePath(`/documents/${documentId}`);
    return succeed(documentId);
  } catch (error) {
    return toFailure(error, 'Could not share the document.');
  }
}

/* ------------------------------------------------------------------ */
/* Signature profiles                                                  */
/* ------------------------------------------------------------------ */

export async function registerSignatureProfileAction(input: unknown): Promise<ActionResult> {
  try {
    const caller = await requireUser();
    const parsed = validate(signatureProfileSchema, input);
    if (!parsed.ok) return parsed.result;
    const v = parsed.value;

    if (!v.signaturePath.startsWith(`${caller.id}/`)) {
      return fail('The signature image does not belong to your account folder.');
    }

    const admin = createAdminClient();
    const { data: image, error: imageError } = await admin.storage
      .from('signatures')
      .download(v.signaturePath);
    if (imageError || !image) return fail('The uploaded signature image could not be read from storage.');
    if (
      image.size !== v.fileSizeBytes ||
      !dmsFileMatches(new Uint8Array(await image.arrayBuffer()), v.fileName, 'image/png')
    ) {
      return fail('The signature profile must be a valid PNG image with a matching file name and size.');
    }

    // Re-enrolment replaces the previous profile only after the new private
    // asset has passed content validation.
    const supabase = await createClient();
    const { data: existing, error: existingError } = await supabase
      .from('staff_signature_profiles')
      .select('id')
      .eq('profile_id', caller.id)
      .maybeSingle();
    if (existingError) return fail(existingError.message);

    const profileValues = {
      display_name: v.displayName,
      official_position: v.officialPosition,
      department_id: v.departmentId || null,
      signature_path: v.signaturePath,
      mime_type: v.mimeType,
      file_size_bytes: v.fileSizeBytes,
      verification_status: 'pending',
      verification_notes: null,
      verified_by: null,
      verified_at: null,
      is_active: false,
      revoked_at: null,
      revoked_by: null,
      revocation_reason: null,
    };

    let profileId: string;
    if (existing) {
      const { data, error } = await supabase
        .from('staff_signature_profiles')
        .update(profileValues)
        .eq('id', existing.id)
        .select('id')
        .single();
      if (error || !data) {
        return fail(error?.message ?? 'Could not save the replacement signature profile. The existing profile was preserved.');
      }
      profileId = data.id;
    } else {
      const { data, error } = await supabase
        .from('staff_signature_profiles')
        .insert({
        profile_id: caller.id,
          ...profileValues,
        })
        .select('id')
        .single();
      if (error || !data) return fail(error?.message ?? 'Could not save the signature profile.');
      profileId = data.id;
    }

    revalidatePath('/settings/signatures');
    revalidatePath('/settings/documents/verifications');
    return succeed(profileId);
  } catch (error) {
    return toFailure(error, 'Could not register your signature profile.');
  }
}

export async function verifySignatureProfileAction(
  profileId: string,
  input: unknown,
): Promise<ActionResult> {
  try {
    await requirePermission('documents.verify');
    const parsed = validate(verifySignatureProfileSchema, input);
    if (!parsed.ok) return parsed.result;

    const supabase = await createClient();
    const { data, error } = await supabase.rpc('dms_verify_signature_profile', {
      p_profile_id: profileId,
      p_status: parsed.value.status,
      p_notes: parsed.value.notes || null,
    });
    if (error || !data) return fail(error?.message ?? 'Could not update the signature profile.');

    revalidatePath('/settings/signatures');
    revalidatePath('/settings/documents/verifications');
    return succeed(data);
  } catch (error) {
    return toFailure(error, 'Could not update the signature profile.');
  }
}

export async function revokeSignatureProfileAction(
  profileId: string,
  input: unknown,
): Promise<ActionResult> {
  try {
    await requirePermission('documents.configure');
    const parsed = validate(revokeSchema, input);
    if (!parsed.ok) return parsed.result;

    const supabase = await createClient();
    const { data, error } = await supabase.rpc('dms_revoke_signature_profile', {
      p_profile_id: profileId,
      p_reason: parsed.value.reason,
    });
    if (error || !data) return fail(error?.message ?? 'Could not revoke the signature profile.');

    revalidatePath('/settings/signatures');
    revalidatePath('/settings/documents/verifications');
    return succeed(data);
  } catch (error) {
    return toFailure(error, 'Could not revoke the signature profile.');
  }
}

/** Mint a 60-second signed URL for a signature asset (owner/verifier only,
 *  enforced by storage RLS + the row read below). */
export async function getSignatureProfileUrlAction(profileId: string): Promise<DocumentUrlResult> {
  try {
    await requireUser();
    const supabase = await createClient();
    const { data: profile, error } = await supabase
      .from('staff_signature_profiles')
      .select('signature_path')
      .eq('profile_id', profileId)
      .maybeSingle();
    if (error || !profile) {
      return { ok: false, error: { message: 'No signature profile found or not accessible.' } };
    }
    const { data, error: urlError } = await supabase.storage
      .from('signatures')
      .createSignedUrl(profile.signature_path, 60);
    if (urlError || !data?.signedUrl) {
      return { ok: false, error: { message: 'Could not open the signature image.' } };
    }
    return { ok: true, data: { url: data.signedUrl } };
  } catch (error) {
    return {
      ok: false,
      error: { message: error instanceof Error ? error.message : 'Could not open the signature image.' },
    };
  }
}

/* ------------------------------------------------------------------ */
/* Document templates                                                  */
/* ------------------------------------------------------------------ */

export async function createTemplateAction(input: unknown): Promise<ActionResult> {
  try {
    const caller = await requirePermission('documents.configure');
    const parsed = validate(documentTemplateSchema, input);
    if (!parsed.ok) return parsed.result;
    const v = parsed.value;

    if (v.storagePath && !v.storagePath.startsWith('templates/')) {
      return fail('Template files must be stored under the templates/ prefix.');
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('document_templates')
      .insert({
        name: v.name,
        category_id: v.categoryId,
        department_id: v.departmentId || null,
        title_template: v.titleTemplate || null,
        description: v.description || null,
        storage_path: v.storagePath || null,
        file_name: v.fileName || null,
        mime_type: v.mimeType || null,
        file_size_bytes: v.fileSizeBytes ?? null,
        created_by: caller.id,
      })
      .select('id')
      .single();
    if (error) return fail(error.message);

    revalidatePath('/settings/documents/templates');
    revalidatePath('/documents/new');
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not create the template.');
  }
}

export async function deleteTemplateAction(id: string): Promise<ActionResult> {
  try {
    await requirePermission('documents.configure');

    const supabase = await createClient();
    const { data: template, error: fetchError } = await supabase
      .from('document_templates')
      .select('storage_path')
      .eq('id', id)
      .single();
    if (fetchError) return fail('That template no longer exists.');

    if (template.storage_path) {
      const admin = createAdminClient();
      await admin.storage.from('documents').remove([template.storage_path]).catch(() => undefined);
    }

    const { error } = await supabase.from('document_templates').delete().eq('id', id);
    if (error) return fail(error.message);

    revalidatePath('/settings/documents/templates');
    revalidatePath('/documents/new');
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not delete the template.');
  }
}

const fromTemplateSchema = z.object({
  title: z.string().trim().max(200).optional().or(z.literal('')),
});

/** Create a draft document from a template, copying its starter file (if any) as version 1. */
export async function createDocumentFromTemplateAction(
  templateId: string,
  input: unknown,
): Promise<ActionResult> {
  try {
    const caller = await requireUser();
    const parsed = validate(fromTemplateSchema, input ?? {});
    if (!parsed.ok) return parsed.result;

    const supabase = await createClient();
    const { data: template, error: templateError } = await supabase
      .from('document_templates')
      .select('*')
      .eq('id', templateId)
      .single();
    if (templateError || !template) return fail('That template no longer exists or is not accessible.');
    if (!template.is_active) return fail('That template is inactive.');

    const admin = createAdminClient();
    const [configured, categoryAuthority] = await Promise.all([
      hasAnyGrant(admin, template.category_id, 'create'),
      userHasAuthority(admin, template.category_id, 'create', caller),
    ]);
    const allowed =
      hasPermission(caller.profile, 'documents.configure') ||
      categoryAuthority ||
      (hasPermission(caller.profile, 'documents.create') && !configured);
    if (!allowed) {
      return fail('You are not authorised to create documents in this category.');
    }

    const title =
      parsed.value.title || template.title_template || template.name;

    let templateBytes: Uint8Array | null = null;
    if (template.storage_path) {
      const { data: file, error: downloadError } = await admin.storage
        .from('documents')
        .download(template.storage_path);
      if (downloadError || !file) {
        return fail('The template file could not be read from storage. No document was created.');
      }

      templateBytes = new Uint8Array(await file.arrayBuffer());
      if (
        file.size !== template.file_size_bytes ||
        !template.file_name ||
        !template.mime_type ||
        !dmsFileMatches(templateBytes, template.file_name, template.mime_type)
      ) {
        return fail('The template file is incomplete or invalid. No document was created.');
      }
    }

    const { data: doc, error: docError } = await supabase
      .from('documents')
      .insert({
        title,
        category_id: template.category_id,
        source: 'internal',
        department_id: template.department_id,
        author_id: caller.id,
      })
      .select('id')
      .single();
    if (docError) return fail(docError.message);

    if (templateBytes) {
      const safeName = template.file_name!.replace(/[^\w.\-]+/g, '_');
      const storagePath = `${doc.id}/${randomUUID()}-${safeName}`;
      const { error: uploadError } = await admin.storage
        .from('documents')
        .upload(storagePath, templateBytes, { contentType: template.mime_type! });
      if (uploadError) {
        return fail(`Document draft ${doc.id} was created, but its template file could not be copied: ${uploadError.message}`);
      }

      const registered = await registerDocumentVersionAction(doc.id, {
        storagePath,
        fileName: template.file_name!,
        mimeType: template.mime_type!,
        fileSizeBytes: template.file_size_bytes!,
      });
      if (!registered.ok) {
        return fail(`Document draft ${doc.id} was created, but its template version could not be registered: ${registered.error?.message ?? 'No version was returned.'}`);
      }
    }

    revalidatePath('/documents');
    return succeed(doc.id);
  } catch (error) {
    return toFailure(error, 'Could not create the document from the template.');
  }
}

/* ------------------------------------------------------------------ */
/* Supporting attachments                                              */
/* ------------------------------------------------------------------ */

export async function registerAttachmentAction(
  documentId: string,
  input: unknown,
): Promise<ActionResult> {
  try {
    const caller = await requireUser();
    const parsed = validate(documentAttachmentSchema, input);
    if (!parsed.ok) return parsed.result;
    const v = parsed.value;

    if (!v.storagePath.startsWith(`${documentId}/`)) {
      return fail('The uploaded file does not belong to this document.');
    }

    const supabase = await createClient();
    const { data: doc, error: docError } = await supabase
      .from('documents')
      .select('author_id')
      .eq('id', documentId)
      .single();
    if (docError) return fail('That document no longer exists or is not accessible.');
    if (doc.author_id !== caller.id && !hasPermission(caller.profile, 'documents.configure')) {
      return fail('Only the author or an administrator can add attachments to this document.');
    }

    const admin = createAdminClient();
    const { data: file, error: downloadError } = await admin.storage
      .from('documents')
      .download(v.storagePath);
    if (downloadError || !file) return fail('The uploaded attachment could not be read from storage.');
    if (
      file.size !== v.fileSizeBytes ||
      !dmsFileMatches(new Uint8Array(await file.arrayBuffer()), v.fileName, v.mimeType)
    ) {
      return fail('The attachment contents, extension, and declared MIME type must match an allowed PDF, JPG, or PNG file.');
    }

    const { data, error } = await supabase
      .from('document_attachments')
      .insert({
        document_id: documentId,
        storage_path: v.storagePath,
        file_name: v.fileName,
        mime_type: v.mimeType,
        file_size_bytes: v.fileSizeBytes,
        uploaded_by: caller.id,
      })
      .select('id')
      .single();
    if (error) return fail(error.message);

    revalidatePath(`/documents/${documentId}`);
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not register the attachment.');
  }
}

export async function deleteAttachmentAction(id: string): Promise<ActionResult> {
  try {
    const caller = await requireUser();
    const supabase = await createClient();
    const { data: attachment, error: fetchError } = await supabase
      .from('document_attachments')
      .select('storage_path, uploaded_by, document_id')
      .eq('id', id)
      .single();
    if (fetchError) return fail('That attachment no longer exists or is not accessible.');
    if (
      attachment.uploaded_by !== caller.id &&
      !hasPermission(caller.profile, 'documents.configure')
    ) {
      return fail('Only the uploader or an administrator can delete this attachment.');
    }

    const { error } = await supabase.from('document_attachments').delete().eq('id', id);
    if (error) return fail(error.message);

    const admin = createAdminClient();
    const { error: storageError } = await admin.storage
      .from('documents')
      .remove([attachment.storage_path]);
    if (storageError) {
      return fail(`Attachment record was removed, but its Storage object could not be cleaned up: ${storageError.message}`);
    }

    revalidatePath(`/documents/${attachment.document_id}`);
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not delete the attachment.');
  }
}

export async function getAttachmentUrlAction(
  id: string,
  download = false,
): Promise<DocumentUrlResult> {
  try {
    await requireUser();
    const supabase = await createClient();
    const { data: attachment, error } = await supabase
      .from('document_attachments')
      .select('storage_path, file_name')
      .eq('id', id)
      .single();
    if (error || !attachment) {
      return { ok: false, error: { message: 'That attachment no longer exists or is not accessible.' } };
    }
    const { data, error: urlError } = await supabase.storage
      .from('documents')
      .createSignedUrl(
        attachment.storage_path,
        60,
        download ? { download: attachment.file_name } : undefined,
      );
    if (urlError || !data?.signedUrl) {
      return { ok: false, error: { message: 'Could not open the attachment. Please try again.' } };
    }
    return { ok: true, data: { url: data.signedUrl } };
  } catch (error) {
    return {
      ok: false,
      error: { message: error instanceof Error ? error.message : 'Could not open the attachment.' },
    };
  }
}
