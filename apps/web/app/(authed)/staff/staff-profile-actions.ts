'use server';

/**
 * Staff profile completion actions (FR-02): education, experience,
 * emergency contacts, documents and correction requests.
 *
 * Same contract as staff/actions.ts: authenticate → authorise → validate
 * with shared Zod schemas → write via the RLS-protected client (or the
 * service-role admin client only for the two operations RLS cannot
 * express: applying an approved correction, and storage removal) →
 * revalidate. RLS policies in migration 00004 remain the enforcement
 * point for direct API access.
 */

import { revalidatePath } from 'next/cache';
import type { ZodType } from 'zod';
import {
  correctionRequestSchema,
  documentMetaSchema,
  educationSchema,
  emergencyContactSchema,
  experienceSchema,
  reviewCorrectionSchema,
  verifyDocumentSchema,
  zodErrorDetails,
} from '@rca/validation';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { requirePermission, requireUser } from '@/lib/auth';
import type { ActionResult } from './actions';

const fail = (message: string, details?: Record<string, string[]>): ActionResult => ({
  ok: false,
  error: { message, ...(details ? { details } : {}) },
});

const succeed = (id?: string): ActionResult => ({ ok: true, data: id ? { id } : {} });

function validate<T>(schema: ZodType<T>, input: unknown): { ok: true; value: T } | { ok: false; result: ActionResult } {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      result: fail('Please correct the highlighted fields.', zodErrorDetails(parsed.error)),
    };
  }
  return { ok: true, value: parsed.data };
}

function toFailure(error: unknown, fallback: string): ActionResult {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = String((error as { message: unknown }).message);
    if (message) return fail(message);
  }
  return fail(fallback);
}

const revalidateStaff = (profileId: string) => {
  revalidatePath('/staff');
  revalidatePath(`/staff/${profileId}`);
};

/* ------------------------------------------------------------------ */
/* Education                                                           */
/* ------------------------------------------------------------------ */

export async function createEducationAction(profileId: string, input: unknown): Promise<ActionResult> {
  try {
    await requirePermission('staff.update');
    const parsed = validate(educationSchema, input);
    if (!parsed.ok) return parsed.result;
    const v = parsed.value;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('staff_education')
      .insert({
        profile_id: profileId,
        institution: v.institution,
        level: v.level,
        qualification: v.qualification || null,
        field_of_study: v.fieldOfStudy || null,
        start_year: v.startYear ?? null,
        end_year: v.endYear ?? null,
        certificate_document_id: v.certificateDocumentId || null,
      })
      .select('id')
      .single();
    if (error) return fail(error.message);

    revalidateStaff(profileId);
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not add the education record.');
  }
}

export async function updateEducationAction(id: string, input: unknown): Promise<ActionResult> {
  try {
    await requirePermission('staff.update');
    const parsed = validate(educationSchema, input);
    if (!parsed.ok) return parsed.result;
    const v = parsed.value;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('staff_education')
      .update({
        institution: v.institution,
        level: v.level,
        qualification: v.qualification || null,
        field_of_study: v.fieldOfStudy || null,
        start_year: v.startYear ?? null,
        end_year: v.endYear ?? null,
        certificate_document_id: v.certificateDocumentId || null,
      })
      .eq('id', id)
      .select('id, profile_id')
      .single();
    if (error) return fail(error.code === 'PGRST116' ? 'That record no longer exists.' : error.message);

    revalidateStaff(data.profile_id);
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not update the education record.');
  }
}

export async function deleteEducationAction(id: string): Promise<ActionResult> {
  try {
    await requirePermission('staff.update');
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('staff_education')
      .delete()
      .eq('id', id)
      .select('profile_id')
      .single();
    if (error) return fail(error.code === 'PGRST116' ? 'That record no longer exists.' : error.message);

    revalidateStaff(data.profile_id);
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not delete the education record.');
  }
}

/* ------------------------------------------------------------------ */
/* Professional experience                                             */
/* ------------------------------------------------------------------ */

export async function createExperienceAction(profileId: string, input: unknown): Promise<ActionResult> {
  try {
    await requirePermission('staff.update');
    const parsed = validate(experienceSchema, input);
    if (!parsed.ok) return parsed.result;
    const v = parsed.value;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('staff_experience')
      .insert({
        profile_id: profileId,
        employer: v.employer,
        position: v.position,
        industry: v.industry || null,
        start_date: v.startDate,
        end_date: v.endDate || null,
        responsibilities: v.responsibilities || null,
        skills: v.skills || null,
      })
      .select('id')
      .single();
    if (error) return fail(error.message);

    revalidateStaff(profileId);
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not add the experience record.');
  }
}

export async function updateExperienceAction(id: string, input: unknown): Promise<ActionResult> {
  try {
    await requirePermission('staff.update');
    const parsed = validate(experienceSchema, input);
    if (!parsed.ok) return parsed.result;
    const v = parsed.value;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('staff_experience')
      .update({
        employer: v.employer,
        position: v.position,
        industry: v.industry || null,
        start_date: v.startDate,
        end_date: v.endDate || null,
        responsibilities: v.responsibilities || null,
        skills: v.skills || null,
      })
      .eq('id', id)
      .select('id, profile_id')
      .single();
    if (error) return fail(error.code === 'PGRST116' ? 'That record no longer exists.' : error.message);

    revalidateStaff(data.profile_id);
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not update the experience record.');
  }
}

export async function deleteExperienceAction(id: string): Promise<ActionResult> {
  try {
    await requirePermission('staff.update');
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('staff_experience')
      .delete()
      .eq('id', id)
      .select('profile_id')
      .single();
    if (error) return fail(error.code === 'PGRST116' ? 'That record no longer exists.' : error.message);

    revalidateStaff(data.profile_id);
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not delete the experience record.');
  }
}

/* ------------------------------------------------------------------ */
/* Emergency contacts (confidential)                                   */
/* ------------------------------------------------------------------ */

async function clearOtherPrimaries(supabase: Awaited<ReturnType<typeof createClient>>, profileId: string, exceptId?: string) {
  let query = supabase
    .from('staff_emergency_contacts')
    .update({ is_primary: false })
    .eq('profile_id', profileId)
    .eq('is_primary', true);
  if (exceptId) query = query.neq('id', exceptId);
  await query;
}

export async function createEmergencyContactAction(profileId: string, input: unknown): Promise<ActionResult> {
  try {
    await requirePermission('staff.confidential.view');
    const parsed = validate(emergencyContactSchema, input);
    if (!parsed.ok) return parsed.result;
    const v = parsed.value;

    const supabase = await createClient();
    if (v.isPrimary) await clearOtherPrimaries(supabase, profileId);

    const { data, error } = await supabase
      .from('staff_emergency_contacts')
      .insert({
        profile_id: profileId,
        full_name: v.fullName,
        relationship: v.relationship,
        primary_phone: v.primaryPhone,
        alternate_phone: v.alternatePhone || null,
        address: v.address || null,
        is_primary: v.isPrimary ?? false,
      })
      .select('id')
      .single();
    if (error) return fail(error.message);

    revalidateStaff(profileId);
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not add the emergency contact.');
  }
}

export async function updateEmergencyContactAction(id: string, input: unknown): Promise<ActionResult> {
  try {
    await requirePermission('staff.confidential.view');
    const parsed = validate(emergencyContactSchema, input);
    if (!parsed.ok) return parsed.result;
    const v = parsed.value;

    const supabase = await createClient();
    const { data: existing, error: fetchError } = await supabase
      .from('staff_emergency_contacts')
      .select('profile_id')
      .eq('id', id)
      .single();
    if (fetchError) return fail('That contact no longer exists.');

    if (v.isPrimary) await clearOtherPrimaries(supabase, existing.profile_id, id);

    const { error } = await supabase
      .from('staff_emergency_contacts')
      .update({
        full_name: v.fullName,
        relationship: v.relationship,
        primary_phone: v.primaryPhone,
        alternate_phone: v.alternatePhone || null,
        address: v.address || null,
        is_primary: v.isPrimary ?? false,
      })
      .eq('id', id);
    if (error) return fail(error.message);

    revalidateStaff(existing.profile_id);
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not update the emergency contact.');
  }
}

export async function deleteEmergencyContactAction(id: string): Promise<ActionResult> {
  try {
    await requirePermission('staff.confidential.view');
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('staff_emergency_contacts')
      .delete()
      .eq('id', id)
      .select('profile_id')
      .single();
    if (error) return fail(error.code === 'PGRST116' ? 'That contact no longer exists.' : error.message);

    revalidateStaff(data.profile_id);
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not delete the emergency contact.');
  }
}

/* ------------------------------------------------------------------ */
/* Documents                                                           */
/* ------------------------------------------------------------------ */

export async function registerDocumentAction(profileId: string, input: unknown): Promise<ActionResult> {
  try {
    const caller = await requirePermission('staff.documents.manage');
    const parsed = validate(documentMetaSchema, input);
    if (!parsed.ok) return parsed.result;
    const v = parsed.value;

    // The stored object must live in this member's folder.
    if (!v.storagePath.startsWith(`${profileId}/`)) {
      return fail('The uploaded file does not belong to this staff profile.');
    }

    const supabase = await createClient();

    let version = 1;
    if (v.supersedesId) {
      const { data: previous, error: prevError } = await supabase
        .from('staff_documents')
        .select('version')
        .eq('id', v.supersedesId)
        .single();
      if (prevError) return fail('The document being replaced no longer exists.');
      version = previous.version + 1;
    }

    const { data, error } = await supabase
      .from('staff_documents')
      .insert({
        profile_id: profileId,
        title: v.title,
        category: v.category,
        storage_path: v.storagePath,
        file_name: v.fileName,
        mime_type: v.mimeType,
        file_size_bytes: v.fileSizeBytes,
        issue_date: v.issueDate || null,
        expiry_date: v.expiryDate || null,
        uploaded_by: caller.id,
        version,
        supersedes_id: v.supersedesId || null,
      })
      .select('id')
      .single();
    if (error) return fail(error.message);

    if (v.supersedesId) {
      await supabase
        .from('staff_documents')
        .update({ is_current: false })
        .eq('id', v.supersedesId);
    }

    revalidateStaff(profileId);
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not register the document.');
  }
}

export async function verifyDocumentAction(id: string, input: unknown): Promise<ActionResult> {
  try {
    let caller;
    try {
      caller = await requirePermission('staff.documents.verify');
    } catch {
      caller = await requirePermission('staff.documents.manage');
    }

    const parsed = validate(verifyDocumentSchema, input);
    if (!parsed.ok) return parsed.result;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('staff_documents')
      .update({
        verification_status: parsed.value.status,
        verification_notes: parsed.value.notes || null,
        verified_by: caller.id,
        verified_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('id, profile_id')
      .single();
    if (error) return fail(error.code === 'PGRST116' ? 'That document no longer exists.' : error.message);

    revalidateStaff(data.profile_id);
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not update the verification status.');
  }
}

export async function deleteDocumentAction(id: string): Promise<ActionResult> {
  try {
    await requirePermission('staff.documents.manage');

    const supabase = await createClient();
    const { data: doc, error: fetchError } = await supabase
      .from('staff_documents')
      .select('profile_id, storage_path')
      .eq('id', id)
      .single();
    if (fetchError) return fail('That document no longer exists.');

    const admin = createAdminClient();
    await admin.storage.from('staff-documents').remove([doc.storage_path]).catch(() => undefined);

    const { error } = await supabase.from('staff_documents').delete().eq('id', id);
    if (error) return fail(error.message);

    revalidateStaff(doc.profile_id);
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not delete the document.');
  }
}

export interface DocumentUrlResult {
  ok: boolean;
  error?: { message: string };
  data?: { url: string };
}

/** Mint a 60-second signed URL after RLS-backed read authorisation. */
export async function getDocumentUrlAction(id: string): Promise<DocumentUrlResult> {
  try {
    await requireUser();
    const supabase = await createClient();
    const { data: doc, error } = await supabase
      .from('staff_documents')
      .select('storage_path')
      .eq('id', id)
      .single();
    if (error || !doc) return { ok: false, error: { message: 'That document no longer exists or is not accessible.' } };

    const { data, error: urlError } = await supabase.storage
      .from('staff-documents')
      .createSignedUrl(doc.storage_path, 60);
    if (urlError || !data?.signedUrl) {
      return { ok: false, error: { message: 'Could not open the document. Please try again.' } };
    }
    return { ok: true, data: { url: data.signedUrl } };
  } catch (error) {
    return { ok: false, error: { message: error instanceof Error ? error.message : 'Could not open the document.' } };
  }
}

/* ------------------------------------------------------------------ */
/* Correction requests                                                 */
/* ------------------------------------------------------------------ */

export async function createCorrectionRequestAction(input: unknown): Promise<ActionResult> {
  try {
    const caller = await requireUser();
    const parsed = validate(correctionRequestSchema, input);
    if (!parsed.ok) return parsed.result;
    const v = parsed.value;

    const valueError = validateCorrectionValue(v.fieldName, v.requestedValue);
    if (valueError) return fail(valueError, { requestedValue: [valueError] });

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('staff_correction_requests')
      .insert({
        profile_id: caller.id,
        field_name: v.fieldName,
        requested_value: v.requestedValue,
        reason: v.reason || null,
        requested_by: caller.id,
      })
      .select('id')
      .single();
    if (error) return fail(error.message);

    revalidateStaff(caller.id);
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not submit the correction request.');
  }
}

const GENDER_VALUES = ['female', 'male', 'other', 'prefer_not_to_say'];
const MARITAL_VALUES = ['single', 'married', 'divorced', 'widowed', 'other'];

/** Per-field sanity for self-service correction values. */
function validateCorrectionValue(fieldName: string, value: string): string | null {
  if (fieldName === 'personal_email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return 'Enter a valid email address.';
  }
  if (fieldName === 'gender' && !GENDER_VALUES.includes(value)) {
    return 'Choose a valid option.';
  }
  if (fieldName === 'marital_status' && !MARITAL_VALUES.includes(value)) {
    return 'Choose a valid option.';
  }
  if (fieldName === 'date_of_birth' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return 'Use the YYYY-MM-DD date format.';
  }
  if ((fieldName === 'phone' || fieldName === 'alternate_phone') && !/^[+0-9()\-.\s]{7,20}$/.test(value)) {
    return 'Enter a valid phone number.';
  }
  return null;
}

export async function reviewCorrectionAction(id: string, input: unknown): Promise<ActionResult> {
  try {
    const reviewer = await requirePermission('staff.corrections.review');
    const parsed = validate(reviewCorrectionSchema, input);
    if (!parsed.ok) return parsed.result;

    const supabase = await createClient();
    const { data: request, error: fetchError } = await supabase
      .from('staff_correction_requests')
      .select('id, profile_id, field_name, requested_value, status')
      .eq('id', id)
      .single();
    if (fetchError) return fail('That correction request no longer exists.');
    if (request.status !== 'pending') return fail('This request has already been reviewed.');

    const valueError = validateCorrectionValue(request.field_name, request.requested_value);
    if (valueError) return fail(valueError);

    if (parsed.value.status === 'approved') {
      // Reviewers may lack staff.update (association_management), so the
      // approved patch is applied with the service-role client — this
      // action is already gated by corrections.review above.
      const admin = createAdminClient();
      const { error: applyError } = await admin
        .from('profiles')
        .update({ [request.field_name]: request.requested_value })
        .eq('id', request.profile_id);
      if (applyError) return fail(applyError.message);
    }

    const { error } = await supabase
      .from('staff_correction_requests')
      .update({
        status: parsed.value.status,
        review_notes: parsed.value.notes || null,
        reviewed_by: reviewer.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', id);
    if (error) return fail(error.message);

    revalidateStaff(request.profile_id);
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not review the correction request.');
  }
}
