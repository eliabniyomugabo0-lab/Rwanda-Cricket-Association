import { PageHeader } from '@/components/shared/page-header';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { hasPermission, requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import type { StaffSignatureProfile } from '@rca/types';
import { VerificationsList, type VerificationRow } from './verifications-list';

export const metadata = { title: 'Signature verifications' };

export default async function VerificationsPage() {
  const user = await requireUser();
  const canVerify = hasPermission(user.profile, 'documents.verify');
  const canConfigure = hasPermission(user.profile, 'documents.configure');

  if (!canVerify && !canConfigure) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Signature verifications"
          breadcrumb={[{ label: 'Settings', href: '/settings' }]}
        />
        <EmptyState
          title="You cannot verify signatures"
          description="Signature verification requires the documents.verify permission. Ask an administrator if you believe this is incorrect."
        />
      </div>
    );
  }

  const supabase = await createClient();
  const [{ data: rows }, { data: deptRows }] = await Promise.all([
    supabase
      .from('staff_signature_profiles')
      .select('*, person:profiles!staff_signature_profiles_profile_id_fkey(first_name, last_name)')
      .order('registered_at', { ascending: true })
      .limit(200),
    supabase.from('departments').select('id, name'),
  ]);

  const deptNames = new Map(
    ((deptRows ?? []) as { id: string; name: string }[]).map((d) => [d.id, d.name]),
  );
  const all = ((rows ?? []) as unknown as (StaffSignatureProfile & { person: { first_name: string; last_name: string } | null })[]).map(
    (row) => ({
      ...row,
      person_name: row.person ? `${row.person.first_name} ${row.person.last_name}` : 'Unknown',
      department_name: row.department_id ? (deptNames.get(row.department_id) ?? null) : null,
    }),
  ) as VerificationRow[];

  const pending = all.filter((r) => r.verification_status === 'pending');
  const verified = all.filter((r) => r.verification_status === 'verified' && r.is_active);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Signature verifications"
        description="Review enrolled signature images and activate verified signatories. A profile photograph is never a signature."
        breadcrumb={[{ label: 'Settings', href: '/settings' }]}
      />
      <Card>
        <CardHeader>
          <CardTitle>Enrolment queue</CardTitle>
          <CardDescription>
            Preview each signature image before verifying. Only verified, active profiles may sign.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <VerificationsList pending={pending} verified={verified} canRevoke={canConfigure} />
        </CardContent>
      </Card>
    </div>
  );
}
