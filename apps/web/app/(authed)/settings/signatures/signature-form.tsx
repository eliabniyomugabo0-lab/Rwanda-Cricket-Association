'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/label';
import { Input, Select } from '@/components/ui/input';
import { createClient } from '@/lib/supabase/client';
import { signatureProfileSchema, type SignatureProfileInput } from '@rca/validation';
import { registerSignatureProfileAction } from '../../documents/actions';

export function SignatureEnrolForm({
  userId,
  defaultDisplayName,
  defaultPosition,
  departments,
}: {
  userId: string;
  defaultDisplayName: string;
  defaultPosition: string;
  departments: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [file, setFile] = useState<File | null>(null);

  const form = useForm<SignatureProfileInput>({
    resolver: zodResolver(signatureProfileSchema),
    defaultValues: {
      displayName: defaultDisplayName,
      officialPosition: defaultPosition,
      departmentId: '',
      signaturePath: '',
      fileName: '',
      mimeType: 'image/png',
      fileSizeBytes: 1,
    },
  });

  const onSubmit = async (values: SignatureProfileInput) => {
    setServerError(null);
    if (!file) {
      setServerError('Choose a PNG image of your signature (up to 2 MB).');
      return;
    }
    if (file.type !== 'image/png') {
      setServerError('Signature image must be a PNG file.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setServerError('Signature image must be 2 MB or smaller.');
      return;
    }

    const supabase = createClient();
    const signaturePath = `${userId}/${crypto.randomUUID()}.png`;
    const { error: uploadError } = await supabase.storage
      .from('signatures')
      .upload(signaturePath, file, { contentType: 'image/png' });
    if (uploadError) {
      setServerError(uploadError.message);
      return;
    }

    const result = await registerSignatureProfileAction({
      ...values,
      signaturePath,
      fileName: file.name,
      mimeType: 'image/png',
      fileSizeBytes: file.size,
    });
    if (!result.ok) {
      setServerError(result.error?.message ?? 'Could not register your signature.');
      return;
    }
    setDone(true);
    setFile(null);
    form.reset({ ...values, signaturePath: '', fileName: '' });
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
      {done && (
        <p role="status" className="flex items-start gap-2 rounded-md border border-border bg-cricket-50 px-3 py-2 text-sm text-cricket-700 dark:bg-cricket-950 dark:text-cricket-300">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>Signature submitted for verification. An administrator must verify it before you can sign.</span>
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="sigDisplayName" label="Full name (as it should appear)" error={form.formState.errors.displayName?.message} required>
          <Input id="sigDisplayName" invalid={!!form.formState.errors.displayName} {...form.register('displayName')} />
        </Field>
        <Field id="sigPosition" label="Official position" error={form.formState.errors.officialPosition?.message} required>
          <Input id="sigPosition" invalid={!!form.formState.errors.officialPosition} {...form.register('officialPosition')} />
        </Field>
        <Field id="sigDepartment" label="Department" error={form.formState.errors.departmentId?.message}>
          <Select id="sigDepartment" {...form.register('departmentId')}>
            <option value="">None</option>
            {departments.map((dept) => (
              <option key={dept.id} value={dept.id}>{dept.name}</option>
            ))}
          </Select>
        </Field>
        <Field id="sigFile" label="Signature image (PNG, transparent background recommended)" required>
          <Input
            id="sigFile"
            type="file"
            accept="image/png"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </Field>
      </div>

      <p className="text-xs text-muted-foreground">
        Your signature image is stored privately and is only applied to documents you sign
        yourself, after an administrator verifies this profile. Your profile photograph is
        never used as a signature.
      </p>

      <div className="flex justify-end">
        <Button type="submit" loading={form.formState.isSubmitting}>
          Submit for verification
        </Button>
      </div>
    </form>
  );
}
