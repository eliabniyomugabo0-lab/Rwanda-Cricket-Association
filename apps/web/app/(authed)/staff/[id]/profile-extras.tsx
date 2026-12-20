'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/label';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { EDUCATION_LEVELS, type StaffEducation, type StaffEmergencyContact, type StaffExperience } from '@rca/types';
import {
  educationSchema,
  emergencyContactSchema,
  experienceSchema,
  type EducationInput,
  type EmergencyContactInput,
  type ExperienceInput,
} from '@rca/validation';
import {
  createEducationAction,
  createEmergencyContactAction,
  createExperienceAction,
  deleteEducationAction,
  deleteEmergencyContactAction,
  deleteExperienceAction,
  updateEducationAction,
  updateEmergencyContactAction,
  updateExperienceAction,
} from '../staff-profile-actions';
import type { ActionResult as StaffActionResult } from '../actions';

const humanize = (value: string) =>
  value.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

function useActionResult() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const handle = (result: StaffActionResult) => {
    if (!result.ok) {
      setError(result.error?.message ?? 'Something went wrong.');
      return false;
    }
    setError(null);
    router.refresh();
    return true;
  };
  return { error, setError, handle };
}

const errorBanner = (error: string | null) =>
  error ? (
    <p role="alert" className="mb-3 rounded-md border border-destructive-border bg-destructive-bg px-3 py-2 text-sm text-destructive">
      {error}
    </p>
  ) : null;

function SectionShell({
  id,
  title,
  description,
  action,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card id={id} className="scroll-mt-24">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <div>
          <CardTitle>{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Education                                                           */
/* ------------------------------------------------------------------ */

export function EducationSection({
  profileId,
  records,
  canEdit,
  documentOptions,
}: {
  profileId: string;
  records: StaffEducation[];
  canEdit: boolean;
  documentOptions: { id: string; title: string }[];
}) {
  const { error, setError, handle } = useActionResult();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const form = useForm<z.input<typeof educationSchema>, any, EducationInput>({
    resolver: zodResolver(educationSchema),
    defaultValues: { institution: '', level: 'secondary', qualification: '', fieldOfStudy: '', certificateDocumentId: '' },
  });

  const startEdit = (record: StaffEducation) => {
    setEditingId(record.id);
    setAdding(false);
    form.reset({
      institution: record.institution,
      level: record.level,
      qualification: record.qualification ?? '',
      fieldOfStudy: record.field_of_study ?? '',
      startYear: record.start_year ?? undefined,
      endYear: record.end_year ?? undefined,
      certificateDocumentId: record.certificate_document_id ?? '',
    });
  };

  const onSubmit = async (values: EducationInput) => {
    const result = editingId
      ? await updateEducationAction(editingId, values)
      : await createEducationAction(profileId, values);
    if (handle(result)) {
      setAdding(false);
      setEditingId(null);
      form.reset({ institution: '', level: 'secondary', qualification: '', fieldOfStudy: '', certificateDocumentId: '' });
    }
  };

  const showForm = canEdit && (adding || editingId !== null);

  return (
    <SectionShell
      id="education"
      title="Education & qualifications"
      description="Schools, colleges and qualifications held"
      action={
        canEdit && !showForm ? (
          <Button size="sm" variant="outline" onClick={() => { setAdding(true); setEditingId(null); }}>
            <Plus className="h-4 w-4" aria-hidden /> Add education
          </Button>
        ) : undefined
      }
    >
      {errorBanner(error)}
      {records.length === 0 ? (
        <p className="text-sm text-muted-foreground">No education records yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {records.map((record) => (
            <li key={record.id} className="flex items-start justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-medium">{record.institution}</p>
                <p className="text-sm text-muted-foreground">
                  {[humanize(record.level), record.qualification, record.field_of_study]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                <p className="text-xs text-muted-foreground">
                  {[record.start_year, record.end_year].filter(Boolean).join(' – ') || 'Years not recorded'}
                </p>
              </div>
              {canEdit && (
                <div className="flex shrink-0 gap-1">
                  <Button type="button" variant="ghost" size="sm" onClick={() => startEdit(record)} aria-label={`Edit ${record.institution}`}>
                    <Pencil className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setDeletingId(record.id)} aria-label={`Delete ${record.institution}`}>
                    <Trash2 className="h-4 w-4 text-destructive" aria-hidden />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {showForm && (
        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="mt-4 space-y-4 border-t border-border pt-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="eduInstitution" label="Institution" error={form.formState.errors.institution?.message} required>
              <Input id="eduInstitution" invalid={!!form.formState.errors.institution} {...form.register('institution')} />
            </Field>
            <Field id="eduLevel" label="Level" error={form.formState.errors.level?.message} required>
              <Select id="eduLevel" {...form.register('level')}>
                {EDUCATION_LEVELS.map((level) => (
                  <option key={level} value={level}>{humanize(level)}</option>
                ))}
              </Select>
            </Field>
            <Field id="eduQualification" label="Qualification" error={form.formState.errors.qualification?.message}>
              <Input id="eduQualification" placeholder="e.g. Bachelor of Education" {...form.register('qualification')} />
            </Field>
            <Field id="eduField" label="Field of study" error={form.formState.errors.fieldOfStudy?.message}>
              <Input id="eduField" {...form.register('fieldOfStudy')} />
            </Field>
            <Field id="eduStartYear" label="Start year" error={form.formState.errors.startYear?.message}>
              <Input id="eduStartYear" type="number" min={1950} max={2100} {...form.register('startYear', { setValueAs: (value: string) => (value === '' ? undefined : Number(value)) })} />
            </Field>
            <Field id="eduEndYear" label="Completion year" error={form.formState.errors.endYear?.message}>
              <Input id="eduEndYear" type="number" min={1950} max={2100} {...form.register('endYear', { setValueAs: (value: string) => (value === '' ? undefined : Number(value)) })} />
            </Field>
            {documentOptions.length > 0 && (
              <Field id="eduCertificate" label="Supporting certificate" error={form.formState.errors.certificateDocumentId?.message}>
                <Select id="eduCertificate" {...form.register('certificateDocumentId')}>
                  <option value="">None</option>
                  {documentOptions.map((doc) => (
                    <option key={doc.id} value={doc.id}>{doc.title}</option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => { setAdding(false); setEditingId(null); form.reset(); }}
            >
              Cancel
            </Button>
            <Button type="submit" loading={form.formState.isSubmitting}>
              {editingId ? 'Save changes' : 'Add education'}
            </Button>
          </div>
        </form>
      )}

      <ConfirmDialog
        open={deletingId !== null}
        onClose={() => setDeletingId(null)}
        onConfirm={async () => {
          if (!deletingId) return;
          if (handle(await deleteEducationAction(deletingId))) setDeletingId(null);
        }}
        title="Delete education record?"
        message="This removes the record from the profile. It cannot be recovered."
        confirmLabel="Delete"
        destructive
      />
    </SectionShell>
  );
}

/* ------------------------------------------------------------------ */
/* Professional experience                                           */
/* ------------------------------------------------------------------ */

export function ExperienceSection({
  profileId,
  records,
  canEdit,
}: {
  profileId: string;
  records: StaffExperience[];
  canEdit: boolean;
}) {
  const { error, handle } = useActionResult();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const form = useForm<ExperienceInput>({
    resolver: zodResolver(experienceSchema),
    defaultValues: { employer: '', position: '', industry: '', startDate: '', endDate: '', responsibilities: '', skills: '' },
  });

  const startEdit = (record: StaffExperience) => {
    setEditingId(record.id);
    setAdding(false);
    form.reset({
      employer: record.employer,
      position: record.position,
      industry: record.industry ?? '',
      startDate: record.start_date,
      endDate: record.end_date ?? '',
      responsibilities: record.responsibilities ?? '',
      skills: record.skills ?? '',
    });
  };

  const onSubmit = async (values: ExperienceInput) => {
    const result = editingId
      ? await updateExperienceAction(editingId, values)
      : await createExperienceAction(profileId, values);
    if (handle(result)) {
      setAdding(false);
      setEditingId(null);
      form.reset();
    }
  };

  const showForm = canEdit && (adding || editingId !== null);
  const totalYears = records.reduce((sum, r) => {
    const end = r.end_date ? new Date(r.end_date).getTime() : Date.now();
    return sum + Math.max(0, (end - new Date(r.start_date).getTime()) / (365.25 * 86400000));
  }, 0);

  return (
    <SectionShell
      id="experience"
      title="Professional experience"
      description={
        records.length > 0
          ? `${totalYears.toFixed(1)} years recorded (excluding RCA service)`
          : 'Previous employment before joining RCA'
      }
      action={
        canEdit && !showForm ? (
          <Button size="sm" variant="outline" onClick={() => { setAdding(true); setEditingId(null); }}>
            <Plus className="h-4 w-4" aria-hidden /> Add experience
          </Button>
        ) : undefined
      }
    >
      {errorBanner(error)}
      {records.length === 0 ? (
        <p className="text-sm text-muted-foreground">No previous employment recorded.</p>
      ) : (
        <ul className="divide-y divide-border">
          {records.map((record) => (
            <li key={record.id} className="flex items-start justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-medium">
                  {record.position} <span className="text-muted-foreground">at {record.employer}</span>
                </p>
                <p className="text-sm text-muted-foreground">
                  {record.start_date} – {record.end_date ?? 'Present'}
                  {record.industry ? ` · ${record.industry}` : ''}
                </p>
                {record.responsibilities && (
                  <p className="mt-1 text-sm text-muted-foreground">{record.responsibilities}</p>
                )}
                {record.skills && (
                  <p className="mt-1 text-xs text-muted-foreground">Skills: {record.skills}</p>
                )}
              </div>
              {canEdit && (
                <div className="flex shrink-0 gap-1">
                  <Button type="button" variant="ghost" size="sm" onClick={() => startEdit(record)} aria-label={`Edit ${record.employer}`}>
                    <Pencil className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setDeletingId(record.id)} aria-label={`Delete ${record.employer}`}>
                    <Trash2 className="h-4 w-4 text-destructive" aria-hidden />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {showForm && (
        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="mt-4 space-y-4 border-t border-border pt-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="expEmployer" label="Previous employer" error={form.formState.errors.employer?.message} required>
              <Input id="expEmployer" invalid={!!form.formState.errors.employer} {...form.register('employer')} />
            </Field>
            <Field id="expPosition" label="Position held" error={form.formState.errors.position?.message} required>
              <Input id="expPosition" invalid={!!form.formState.errors.position} {...form.register('position')} />
            </Field>
            <Field id="expIndustry" label="Industry / field" error={form.formState.errors.industry?.message}>
              <Input id="expIndustry" {...form.register('industry')} />
            </Field>
            <Field id="expStart" label="Start date" error={form.formState.errors.startDate?.message} required>
              <Input id="expStart" type="date" invalid={!!form.formState.errors.startDate} {...form.register('startDate')} />
            </Field>
            <Field id="expEnd" label="End date (blank if current)" error={form.formState.errors.endDate?.message}>
              <Input id="expEnd" type="date" invalid={!!errorsSafe(form)} {...form.register('endDate')} />
            </Field>
            <Field id="expSkills" label="Skills acquired" error={form.formState.errors.skills?.message}>
              <Input id="expSkills" {...form.register('skills')} />
            </Field>
          </div>
          <Field id="expResp" label="Responsibilities" error={form.formState.errors.responsibilities?.message}>
            <Textarea id="expResp" rows={3} {...form.register('responsibilities')} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => { setAdding(false); setEditingId(null); form.reset(); }}>
              Cancel
            </Button>
            <Button type="submit" loading={form.formState.isSubmitting}>
              {editingId ? 'Save changes' : 'Add experience'}
            </Button>
          </div>
        </form>
      )}

      <ConfirmDialog
        open={deletingId !== null}
        onClose={() => setDeletingId(null)}
        onConfirm={async () => {
          if (!deletingId) return;
          if (handle(await deleteExperienceAction(deletingId))) setDeletingId(null);
        }}
        title="Delete experience record?"
        message="This removes the record from the profile. It cannot be recovered."
        confirmLabel="Delete"
        destructive
      />
    </SectionShell>
  );
}

function errorsSafe(form: { formState: { errors: Record<string, { message?: string } | undefined> } }) {
  return !!form.formState.errors.endDate;
}

/* ------------------------------------------------------------------ */
/* Emergency contacts (confidential)                                   */
/* ------------------------------------------------------------------ */

export function EmergencySection({
  profileId,
  records,
  canEdit,
}: {
  profileId: string;
  records: StaffEmergencyContact[];
  canEdit: boolean;
}) {
  const { error, handle } = useActionResult();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const form = useForm<EmergencyContactInput>({
    resolver: zodResolver(emergencyContactSchema),
    defaultValues: { fullName: '', relationship: '', primaryPhone: '', alternatePhone: '', address: '', isPrimary: false },
  });

  const startEdit = (record: StaffEmergencyContact) => {
    setEditingId(record.id);
    setAdding(false);
    form.reset({
      fullName: record.full_name,
      relationship: record.relationship,
      primaryPhone: record.primary_phone,
      alternatePhone: record.alternate_phone ?? '',
      address: record.address ?? '',
      isPrimary: record.is_primary,
    });
  };

  const onSubmit = async (values: EmergencyContactInput) => {
    const result = editingId
      ? await updateEmergencyContactAction(editingId, values)
      : await createEmergencyContactAction(profileId, values);
    if (handle(result)) {
      setAdding(false);
      setEditingId(null);
      form.reset();
    }
  };

  const showForm = canEdit && (adding || editingId !== null);

  return (
    <SectionShell
      id="emergency"
      title="Emergency contacts"
      description="Confidential — visible only to authorised administrators and the member"
      action={
        canEdit && !showForm ? (
          <Button size="sm" variant="outline" onClick={() => { setAdding(true); setEditingId(null); }}>
            <Plus className="h-4 w-4" aria-hidden /> Add contact
          </Button>
        ) : undefined
      }
    >
      {errorBanner(error)}
      {records.length === 0 ? (
        <p className="text-sm text-muted-foreground">No emergency contact recorded.</p>
      ) : (
        <ul className="divide-y divide-border">
          {records.map((record) => (
            <li key={record.id} className="flex items-start justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {record.full_name}
                  {record.is_primary && <Badge>Primary</Badge>}
                </p>
                <p className="text-sm text-muted-foreground">
                  {record.relationship} · {record.primary_phone}
                  {record.alternate_phone ? ` · Alt ${record.alternate_phone}` : ''}
                </p>
                {record.address && <p className="text-sm text-muted-foreground">{record.address}</p>}
              </div>
              {canEdit && (
                <div className="flex shrink-0 gap-1">
                  <Button type="button" variant="ghost" size="sm" onClick={() => startEdit(record)} aria-label={`Edit ${record.full_name}`}>
                    <Pencil className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setDeletingId(record.id)} aria-label={`Delete ${record.full_name}`}>
                    <Trash2 className="h-4 w-4 text-destructive" aria-hidden />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {showForm && (
        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="mt-4 space-y-4 border-t border-border pt-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="emName" label="Full name" error={form.formState.errors.fullName?.message} required>
              <Input id="emName" invalid={!!form.formState.errors.fullName} {...form.register('fullName')} />
            </Field>
            <Field id="emRelationship" label="Relationship" error={form.formState.errors.relationship?.message} required>
              <Input id="emRelationship" placeholder="e.g. Spouse, Parent, Sibling" invalid={!!form.formState.errors.relationship} {...form.register('relationship')} />
            </Field>
            <Field id="emPhone" label="Primary phone" error={form.formState.errors.primaryPhone?.message} required>
              <Input id="emPhone" type="tel" invalid={!!form.formState.errors.primaryPhone} {...form.register('primaryPhone')} />
            </Field>
            <Field id="emAltPhone" label="Alternative phone" error={form.formState.errors.alternatePhone?.message}>
              <Input id="emAltPhone" type="tel" {...form.register('alternatePhone')} />
            </Field>
            <Field id="emAddress" label="Address (optional)" error={form.formState.errors.address?.message}>
              <Input id="emAddress" {...form.register('address')} />
            </Field>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" {...form.register('isPrimary')} className="h-4 w-4 accent-primary" />
              Primary emergency contact
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => { setAdding(false); setEditingId(null); form.reset(); }}>
              Cancel
            </Button>
            <Button type="submit" loading={form.formState.isSubmitting}>
              {editingId ? 'Save changes' : 'Add contact'}
            </Button>
          </div>
        </form>
      )}

      <ConfirmDialog
        open={deletingId !== null}
        onClose={() => setDeletingId(null)}
        onConfirm={async () => {
          if (!deletingId) return;
          if (handle(await deleteEmergencyContactAction(deletingId))) setDeletingId(null);
        }}
        title="Delete emergency contact?"
        message="This removes the contact from the profile. It cannot be recovered."
        confirmLabel="Delete"
        destructive
      />
    </SectionShell>
  );
}
