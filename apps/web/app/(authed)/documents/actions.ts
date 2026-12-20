'use server';

/**
 * Document management actions: create/register/submit documents, act on
 * workflow steps (review/approve), sign with a verified personal signature
 * profile, issue/revoke, administrator configuration (categories,
 * workflows, authority grants, ACLs) and signature-profile enrolment.
 *
 * Contract (mirrors staff/actions.ts): authenticate → coarse permission
 * (`requirePermission`) → fine-grained category authority resolution →
 * Zod validation → writes (RLS user client for ordinary records; the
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
  canTransitionDocument,
  deriveDocumentStatus,
  isStepUnlocked,
} from '@rca/shared';
import {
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
  verifyDocumentSchema,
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
  const { data } = await admin
    .from('signing_authority_grants')
    .select('grantee_kind, grantee_ref')
    .eq('category_id', categoryId)
    .eq('action', action);
  return (data ?? []) as GrantRow[];
}

async function headDepartmentIds(admin: Admin, userId: string): Promise<string[]> {
  const { data } = await admin.from('departments').select('id').eq('head_id', userId);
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

async function resolveAssigneeUserIds(
  admin: Admin,
  step: { assignee_kind: string; assignee_ref: string },
): Promise<string[]> {
  if (step.assignee_kind === 'user') return [step.assignee_ref];
  if (step.assignee_kind === 'role') {
    const { data } = await admin
      .from('profiles')
      .select('id')
      .eq('role', step.assignee_ref)
      .eq('status', 'active')
      .limit(100);
    return (data ?? []).map((p: { id: string }) => p.id);
  }
  const { data: members } = await admin
    .from('profiles')
    .select('id')
    .eq('department_id', step.assignee_ref)
    .eq('status', 'active')
    .limit(200);
  const { data: heads } = await admin
    .from('departments')
    .select('head_id')
    .eq('id', step.assignee_ref);
  const ids = (members ?? []).map((p: { id: string }) => p.id);
  const headId = heads?.[0]?.head_id;
  if (headId && !ids.includes(headId)) ids.push(headId);
  return ids;
}

async function notifyUsers(admin: Admin, userIds: string[], title: string, body: string, link: string) {
  const unique = [...new Set(userIds)].filter(Boolean);
  if (unique.length === 0) return;
  try {
    await admin
      .from('notifications')
      .insert(unique.map((user_id) => ({ user_id, type: 'system', title, body, link })));
  } catch {
    // Best effort — notifications never block the workflow action.
  }
}

function sha256Hex(bytes: ArrayBuffer): string {
  return createHash('sha256').update(Buffer.from(bytes)).digest('hex');
}

/* ------------------------------------------------------------------ */
/* Create / register versions / submit                                 */
/* ------------------------------------------------------------------ */

export async function createDocumentAction(input: unknown): Promise<ActionResult> {
  try {
    const caller = await requirePermission('documents.create');
    const parsed = validate(documentCreateSchema, input);
    if (!parsed.ok) return parsed.result;
    const v = parsed.value;

    const admin = createAdminClient();
    const configured = await hasAnyGrant(admin, v.categoryId, 'create');
    const allowed =
      hasPermission(caller.profile, 'documents.configure') ||
      (await userHasAuthority(admin, v.categoryId, 'create', caller)) ||
      !configured;
    if (!allowed) {
      return fail('You are not authorised to create documents in this category. Ask an administrator to grant create authority.');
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
    const hash = sha256Hex(await file.arrayBuffer());

    const { data: latest } = await admin
      .from('document_versions')
      .select('version')
      .eq('document_id', documentId)
      .order('version', { ascending: false })
      .limit(1)
      .maybeSingle();
    const nextVersion = ((latest?.version as number | undefined) ?? 0) + 1;

    const { data, error } = await supabase
      .from('document_versions')
      .insert({
        document_id: documentId,
        version: nextVersion,
        storage_path: v.storagePath,
        file_name: v.fileName,
        mime_type: v.mimeType,
        file_size_bytes: v.fileSizeBytes,
        sha256: hash,
        uploaded_by: caller.id,
      })
      .select('id')
      .single();
    if (error) return fail(error.message);

    const { error: updateError } = await supabase
      .from('documents')
      .update({ current_version_id: data.id })
      .eq('id', documentId);
    if (updateError) return fail(updateError.message);

    revalidatePath(`/documents/${documentId}`);
    return succeed(data.id);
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

    const admin = createAdminClient();

    // Resolve the applicable workflow: department-specific wins over global.
    const { data: workflows } = await admin
      .from('document_workflows')
      .select('id, department_id')
      .eq('category_id', doc.category_id)
      .eq('is_active', true);
    const workflow =
      (workflows ?? []).find((w) => w.department_id === doc.department_id) ??
      (workflows ?? []).find((w) => w.department_id === null) ??
      null;
    if (!workflow) {
      return fail(
        'No active workflow is configured for this category yet. Ask an administrator to configure one under Settings → Document workflows.',
      );
    }

    const { data: defSteps } = await admin
      .from('workflow_steps')
      .select('*')
      .eq('workflow_id', workflow.id)
      .order('step_order', { ascending: true });
    const steps = defSteps ?? [];
    if (steps.length === 0) {
      return fail('The configured workflow has no steps. Ask an administrator to complete it.');
    }

    // Signing workflows require a PDF current version.
    if (steps.some((s: { kind: string }) => s.kind === 'sign')) {
      const { data: version } = await admin
        .from('document_versions')
        .select('mime_type')
        .eq('id', doc.current_version_id)
        .single();
      if (version?.mime_type !== 'application/pdf') {
        return fail('This workflow requires signatures, so the current version must be a PDF.');
      }
    }

    // Snapshot the steps onto the document (replace any prior snapshot).
    await admin.from('document_steps').delete().eq('document_id', id);
    const { error: stepsError } = await admin.from('document_steps').insert(
      steps.map((s: Record<string, unknown>) => ({
        document_id: id,
        workflow_step_id: s.id,
        kind: s.kind,
        title: s.title,
        assignee_kind: s.assignee_kind,
        assignee_ref: s.assignee_ref,
        required: s.required,
        seq: s.step_order,
        parallel_group: s.parallel_group ?? null,
        signature_placement: s.signature_placement ?? 'last_bottom_right',
      })),
    );
    if (stepsError) return fail(stepsError.message);

    const { error: updateError } = await admin
      .from('documents')
      .update({
        workflow_id: workflow.id,
        status: 'under_review',
        submitted_at: new Date().toISOString(),
      })
      .eq('id', id);
    if (updateError) return fail(updateError.message);

    const firstGroup = steps.find((s: { step_order: number }) => s.step_order === Math.min(...steps.map((x: { step_order: number }) => x.step_order)))?.parallel_group ?? null;
    const firstSteps = steps.filter((s: { parallel_group: number | null; step_order: number }) =>
      firstGroup !== null
        ? s.parallel_group === firstGroup
        : s.step_order === Math.min(...steps.map((x: { step_order: number }) => x.step_order)),
    );
    const notifyIds: string[] = [];
    for (const step of firstSteps) {
      notifyIds.push(...(await resolveAssigneeUserIds(admin, step)));
    }
    await notifyUsers(admin, notifyIds, 'Document awaiting review', 'A document was submitted and needs your attention.', `/documents/${id}`);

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
      .select('*, document:documents(id, title, status, category_id, current_version_id, author_id)')
      .eq('id', stepId)
      .single();
    if (!step) return fail('That workflow step no longer exists.');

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
      .eq('document_id', step.document_id);
    if (!isStepUnlocked(allSteps ?? [], step)) {
      return fail('Earlier steps must be completed first.');
    }

    const decision = parsed.value.decision;
    const nextStepStatus =
      decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'changes_requested';

    const { error: stepError } = await admin
      .from('document_steps')
      .update({
        status: nextStepStatus,
        acted_by: caller.id,
        acted_at: new Date().toISOString(),
        version_id: step.document.current_version_id,
      })
      .eq('id', stepId);
    if (stepError) return fail(stepError.message);

    await admin.from('document_approvals').insert({
      document_id: step.document_id,
      version_id: step.document.current_version_id,
      step_id: stepId,
      actor_id: caller.id,
      decision,
      notes: parsed.value.notes || null,
    });

    let nextStatus = step.document.status;
    if (decision === 'reject') nextStatus = 'rejected';
    else if (decision === 'changes_requested') nextStatus = 'changes_requested';
    else {
      const { data: refreshed } = await admin
        .from('document_steps')
        .select('kind, required, parallel_group, seq, status')
        .eq('document_id', step.document_id);
      nextStatus = deriveDocumentStatus(refreshed ?? []);
    }

    if (nextStatus !== step.document.status) {
      if (!canTransitionDocument(step.document.status, nextStatus)) {
        return fail(`Document cannot move from ${step.document.status} to ${nextStatus}.`);
      }
      await admin.from('documents').update({ status: nextStatus }).eq('id', step.document_id);
    }

    if (step.document.author_id && step.document.author_id !== caller.id) {
      await notifyUsers(
        admin,
        [step.document.author_id],
        'Document update',
        `“${step.document.title}”: ${decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'changes requested'}.`,
        `/documents/${step.document_id}`,
      );
    }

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
      .select('*, document:documents(id, title, status, category_id, current_version_id, author_id)')
      .eq('id', stepId)
      .single();
    if (!step) return fail('That signing step no longer exists.');
    if (step.kind !== 'sign') return fail('This step is not a signing step.');
    if (step.status !== 'pending') return fail('This signing step has already been completed.');
    if (!(await isStepAssignee(admin, step, caller))) {
      return fail('You are not the designated signer for this step. Signing as another person is not permitted.');
    }

    const grantsConfigured = await hasAnyGrant(admin, step.document.category_id, 'sign');
    if (
      grantsConfigured &&
      !(await userHasAuthority(admin, step.document.category_id, 'sign', caller)) &&
      !(step.assignee_kind === 'user' && step.assignee_ref === caller.id)
    ) {
      return fail('You do not hold signing authority for this document category.');
    }

    const { data: allSteps } = await admin
      .from('document_steps')
      .select('kind, required, parallel_group, seq, status')
      .eq('document_id', step.document_id);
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
    const recomputed = sha256Hex(originalBytes);
    if (version.sha256 && recomputed !== version.sha256) {
      return fail('Document integrity check failed: the file changed since registration. Signing refused.');
    }
    const signedHash = recomputed;

    // Download the signer's signature asset.
    const { data: sigFile, error: sigError } = await admin.storage
      .from('signatures')
      .download(sigProfile.signature_path);
    if (sigError || !sigFile) return fail('Your signature image could not be loaded. Please re-enrol your signature.');
    const sigBytes = await sigFile.arrayBuffer();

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
    const { width } = stampPage.getSize();
    const imgW = 150;
    const imgH = (signatureImage.height / signatureImage.width) * imgW;
    const x = placement === 'last_bottom_left' ? 36 : width - imgW - 36;
    const y = 64;
    stampPage.drawImage(signatureImage, { x, y: y + 34, width: imgW, height: imgH });
    const lines = [
      sigProfile.display_name,
      sigProfile.official_position,
      new Date().toISOString().slice(0, 10),
      `SHA-256 ${signedHash.slice(0, 16)}…`,
    ];
    lines.forEach((line, i) => {
      stampPage.drawText(line, {
        x,
        y: y + 22 - i * 11,
        size: 8,
        font,
        color: rgb(0.09, 0.13, 0.27),
        maxWidth: imgW + 40,
      });
    });
    const stampedBytes = await pdf.save();
    const stampedHash = createHash('sha256').update(stampedBytes).digest('hex');

    const { data: latest } = await admin
      .from('document_versions')
      .select('version')
      .eq('document_id', step.document_id)
      .order('version', { ascending: false })
      .limit(1)
      .single();
    const nextVersion = ((latest?.version as number | undefined) ?? 0) + 1;
    const stampedPath = `${step.document_id}/${randomUUID()}-signed-v${nextVersion}.pdf`;

    const { error: uploadError } = await admin.storage
      .from('documents')
      .upload(stampedPath, stampedBytes, { contentType: 'application/pdf' });
    if (uploadError) return fail(uploadError.message);

    const { data: newVersion, error: versionError } = await admin
      .from('document_versions')
      .insert({
        document_id: step.document_id,
        version: nextVersion,
        storage_path: stampedPath,
        file_name: `signed-v${nextVersion}.pdf`,
        mime_type: 'application/pdf',
        file_size_bytes: stampedBytes.length,
        sha256: stampedHash,
        uploaded_by: caller.id,
      })
      .select('id')
      .single();
    if (versionError) return fail(versionError.message);

    const { error: sigError2 } = await admin.from('document_signatures').insert({
      document_id: step.document_id,
      version_id: versionId,
      step_id: stepId,
      signer_id: caller.id,
      signature_profile_id: sigProfile.id,
      signer_name: sigProfile.display_name,
      signer_position: sigProfile.official_position,
      signer_department_id: sigProfile.department_id,
      method: 'visual',
      document_hash: signedHash,
    });
    if (sigError2) return fail(sigError2.message);

    const { error: stepError } = await admin
      .from('document_steps')
      .update({
        status: 'signed',
        acted_by: caller.id,
        acted_at: new Date().toISOString(),
        version_id: versionId,
      })
      .eq('id', stepId);
    if (stepError) return fail(stepError.message);

    await admin
      .from('documents')
      .update({ current_version_id: newVersion.id })
      .eq('id', step.document_id);

    const { data: refreshed } = await admin
      .from('document_steps')
      .select('kind, required, parallel_group, seq, status')
      .eq('document_id', step.document_id);
    const nextStatus = deriveDocumentStatus(refreshed ?? []);
    if (nextStatus !== step.document.status && canTransitionDocument(step.document.status, nextStatus)) {
      await admin.from('documents').update({ status: nextStatus }).eq('id', step.document_id);
    }

    if (step.document.author_id && step.document.author_id !== caller.id) {
      await notifyUsers(
        admin,
        [step.document.author_id],
        'Document signed',
        `“${step.document.title}” was signed by ${sigProfile.display_name}.`,
        `/documents/${step.document_id}`,
      );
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
    const caller = await requireUser();
    const admin = createAdminClient();
    const { data: doc } = await admin
      .from('documents')
      .select('id, title, status, category_id, author_id')
      .eq('id', id)
      .single();
    if (!doc) return fail('That document no longer exists.');

    const allowed =
      hasPermission(caller.profile, 'documents.configure') ||
      (await userHasAuthority(admin, doc.category_id, 'issue', caller));
    if (!allowed) return fail('You are not authorised to issue this document category.');

    if (doc.status !== 'fully_signed') {
      return fail('Only a fully signed document can be issued.');
    }

    const { error } = await admin
      .from('documents')
      .update({
        status: 'issued',
        issued_at: new Date().toISOString(),
        issued_by: caller.id,
        issued_by_position: caller.profile.position,
      })
      .eq('id', id);
    if (error) return fail(error.message);

    if (doc.author_id && doc.author_id !== caller.id) {
      await notifyUsers(admin, [doc.author_id], 'Document issued', `“${doc.title}” has been issued.`, `/documents/${id}`);
    }

    revalidatePath(`/documents/${id}`);
    revalidatePath('/documents');
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not issue the document.');
  }
}

export async function cancelDocumentAction(id: string): Promise<ActionResult> {
  try {
    const caller = await requireUser();
    const admin = createAdminClient();
    const { data: doc } = await admin
      .from('documents')
      .select('id, status, author_id')
      .eq('id', id)
      .single();
    if (!doc) return fail('That document no longer exists.');
    if (doc.author_id !== caller.id && !hasPermission(caller.profile, 'documents.configure')) {
      return fail('Only the author or an administrator can cancel this document.');
    }
    if (['issued', 'revoked', 'superseded', 'cancelled'].includes(doc.status)) {
      return fail(`A ${doc.status} document cannot be cancelled.`);
    }

    const { error } = await admin.from('documents').update({ status: 'cancelled' }).eq('id', id);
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

    const admin = createAdminClient();
    const { data: doc } = await admin
      .from('documents')
      .select('id, title, status, author_id')
      .eq('id', id)
      .single();
    if (!doc) return fail('That document no longer exists.');
    if (!['issued', 'fully_signed'].includes(doc.status)) {
      return fail('Only an issued or fully signed document can be revoked.');
    }
    if (!canTransitionDocument(doc.status, 'revoked')) {
      return fail(`A ${doc.status} document cannot be revoked.`);
    }

    const { error } = await admin.from('documents').update({ status: 'revoked' }).eq('id', id);
    if (error) return fail(error.message);

    if (doc.author_id) {
      await notifyUsers(admin, [doc.author_id], 'Document revoked', `“${doc.title}” was revoked: ${parsed.value.reason}`, `/documents/${id}`);
    }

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

export interface DocumentUrlResult {
  ok: boolean;
  error?: { message: string };
  data?: { url: string };
}

export async function getDocumentVersionUrlAction(versionId: string): Promise<DocumentUrlResult> {
  try {
    await requireUser();
    const supabase = await createClient();
    const { data: version, error } = await supabase
      .from('document_versions')
      .select('storage_path')
      .eq('id', versionId)
      .single();
    if (error || !version) {
      return { ok: false, error: { message: 'That version no longer exists or is not accessible.' } };
    }
    const { data, error: urlError } = await supabase.storage
      .from('documents')
      .createSignedUrl(version.storage_path, 60);
    if (urlError || !data?.signedUrl) {
      return { ok: false, error: { message: 'Could not open the document. Please try again.' } };
    }
    return { ok: true, data: { url: data.signedUrl } };
  } catch (error) {
    return { ok: false, error: { message: error instanceof Error ? error.message : 'Could not open the document.' } };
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
  const { SYSTEM_ROLES } = await import('@rca/types');
  for (const step of steps) {
    if (step.assigneeKind === 'role') {
      if (!(SYSTEM_ROLES as readonly string[]).includes(step.assigneeRef)) {
        return `Unknown role “${step.assigneeRef}” in workflow steps.`;
      }
    } else if (step.assigneeKind === 'user') {
      const { data } = await admin.from('profiles').select('id').eq('id', step.assigneeRef).maybeSingle();
      if (!data) return 'One of the step assignees is not an existing staff account.';
    } else if (step.assigneeKind === 'department') {
      const { data } = await admin.from('departments').select('id').eq('id', step.assigneeRef).maybeSingle();
      if (!data) return 'One of the step assignees is not an existing department.';
    }
  }
  return null;
}

export async function createWorkflowAction(input: unknown): Promise<ActionResult> {
  try {
    const caller = await requirePermission('documents.configure');
    const parsed = validate(workflowSchema, input);
    if (!parsed.ok) return parsed.result;
    const v = parsed.value;

    const admin = createAdminClient();
    const refError = await validateAssigneeRefs(admin, v.steps);
    if (refError) return fail(refError);

    const supabase = await createClient();
    const { data: workflow, error } = await supabase
      .from('document_workflows')
      .insert({
        category_id: v.categoryId,
        department_id: v.departmentId || null,
        name: v.name,
        is_active: v.isActive ?? true,
        created_by: caller.id,
      })
      .select('id')
      .single();
    if (error) return fail(error.message);

    const { error: stepsError } = await supabase.from('workflow_steps').insert(
      v.steps.map((s, i) => ({
        workflow_id: workflow.id,
        step_order: i + 1,
        kind: s.kind,
        title: s.title,
        assignee_kind: s.assigneeKind,
        assignee_ref: s.assigneeRef,
        required: s.required ?? true,
        parallel_group: s.parallelGroup ?? null,
        signature_placement: s.signaturePlacement ?? 'last_bottom_right',
      })),
    );
    if (stepsError) return fail(stepsError.message);

    revalidatePath('/settings/documents/workflows');
    return succeed(workflow.id);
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

    const { data, error } = await admin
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
    const admin = createAdminClient();
    const { error } = await admin.from('signing_authority_grants').delete().eq('id', id);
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

    // Re-enrolment replaces the previous profile (verification resets to
    // pending); the service-role client is used because the verification
    // guard trigger correctly blocks owners from mutating those fields.
    const admin = createAdminClient();
    const { data: existing } = await admin
      .from('staff_signature_profiles')
      .select('id, signature_path')
      .eq('profile_id', caller.id)
      .maybeSingle();
    if (existing) {
      await admin.storage.from('signatures').remove([existing.signature_path]).catch(() => undefined);
      await admin.from('staff_signature_profiles').delete().eq('id', existing.id);
    }

    const { data, error } = await admin
      .from('staff_signature_profiles')
      .insert({
        profile_id: caller.id,
        display_name: v.displayName,
        official_position: v.officialPosition,
        department_id: v.departmentId || null,
        signature_path: v.signaturePath,
        mime_type: v.mimeType,
        file_size_bytes: v.fileSizeBytes,
        verification_status: 'pending',
        is_active: false,
      })
      .select('id')
      .single();
    if (error) return fail(error.message);

    revalidatePath('/settings/signatures');
    revalidatePath('/settings/documents/verifications');
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not register your signature profile.');
  }
}

export async function verifySignatureProfileAction(
  profileId: string,
  input: unknown,
): Promise<ActionResult> {
  try {
    const caller = await requirePermission('documents.verify');
    const parsed = validate(verifySignatureProfileSchema, input);
    if (!parsed.ok) return parsed.result;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('staff_signature_profiles')
      .update({
        verification_status: parsed.value.status,
        verification_notes: parsed.value.notes || null,
        verified_by: caller.id,
        verified_at: new Date().toISOString(),
        is_active: parsed.value.status === 'verified',
        revoked_at: null,
        revoked_by: null,
        revocation_reason: null,
      })
      .eq('id', profileId)
      .select('id, profile_id')
      .single();
    if (error) return fail(error.code === 'PGRST116' ? 'That signature profile no longer exists.' : error.message);

    const admin = createAdminClient();
    await notifyUsers(
      admin,
      [data.profile_id],
      'Signature profile',
      parsed.value.status === 'verified'
        ? 'Your signature profile has been verified and activated.'
        : 'Your signature profile was rejected. Please contact an administrator.',
      '/settings/signatures',
    );

    revalidatePath('/settings/signatures');
    revalidatePath('/settings/documents/verifications');
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not update the signature profile.');
  }
}

export async function revokeSignatureProfileAction(
  profileId: string,
  input: unknown,
): Promise<ActionResult> {
  try {
    const caller = await requirePermission('documents.configure');
    const parsed = validate(revokeSchema, input);
    if (!parsed.ok) return parsed.result;

    const admin = createAdminClient();
    const { data, error } = await admin
      .from('staff_signature_profiles')
      .update({
        is_active: false,
        revoked_at: new Date().toISOString(),
        revoked_by: caller.id,
        revocation_reason: parsed.value.reason,
      })
      .eq('id', profileId)
      .select('id, profile_id')
      .single();
    if (error) return fail(error.code === 'PGRST116' ? 'That signature profile no longer exists.' : error.message);

    await notifyUsers(
      admin,
      [data.profile_id],
      'Signature profile revoked',
      `Your signature profile was revoked: ${parsed.value.reason}`,
      '/settings/signatures',
    );

    revalidatePath('/settings/signatures');
    revalidatePath('/settings/documents/verifications');
    return succeed(data.id);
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
    const caller = await requirePermission('documents.create');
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
    const configured = await hasAnyGrant(admin, template.category_id, 'create');
    const allowed =
      hasPermission(caller.profile, 'documents.configure') ||
      (await userHasAuthority(admin, template.category_id, 'create', caller)) ||
      !configured;
    if (!allowed) {
      return fail('You are not authorised to create documents in this category.');
    }

    const title =
      parsed.value.title || template.title_template || template.name;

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

    if (template.storage_path && template.mime_type && template.file_size_bytes) {
      const { data: file, error: downloadError } = await admin.storage
        .from('documents')
        .download(template.storage_path);
      if (!downloadError && file) {
        const bytes = await file.arrayBuffer();
        const safeName = (template.file_name ?? 'template.pdf').replace(/[^\w.\-]+/g, '_');
        const storagePath = `${doc.id}/${randomUUID()}-${safeName}`;
        const { error: uploadError } = await admin.storage
          .from('documents')
          .upload(storagePath, new Uint8Array(bytes), { contentType: template.mime_type });
        if (!uploadError) {
          const { data: version } = await supabase
            .from('document_versions')
            .insert({
              document_id: doc.id,
              version: 1,
              storage_path: storagePath,
              file_name: template.file_name ?? safeName,
              mime_type: template.mime_type,
              file_size_bytes: template.file_size_bytes,
              sha256: sha256Hex(bytes),
              uploaded_by: caller.id,
            })
            .select('id')
            .single();
          if (version) {
            await supabase
              .from('documents')
              .update({ current_version_id: version.id })
              .eq('id', doc.id);
          }
        }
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

    const admin = createAdminClient();
    await admin.storage.from('documents').remove([attachment.storage_path]).catch(() => undefined);

    const { error } = await supabase.from('document_attachments').delete().eq('id', id);
    if (error) return fail(error.message);

    revalidatePath(`/documents/${attachment.document_id}`);
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not delete the attachment.');
  }
}

export async function getAttachmentUrlAction(id: string): Promise<DocumentUrlResult> {
  try {
    await requireUser();
    const supabase = await createClient();
    const { data: attachment, error } = await supabase
      .from('document_attachments')
      .select('storage_path')
      .eq('id', id)
      .single();
    if (error || !attachment) {
      return { ok: false, error: { message: 'That attachment no longer exists or is not accessible.' } };
    }
    const { data, error: urlError } = await supabase.storage
      .from('documents')
      .createSignedUrl(attachment.storage_path, 60);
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
