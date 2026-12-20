import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/shared/page-header';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { formatRelativeTime } from '@rca/shared';
import type { StaffSignatureProfile } from '@rca/types';
import { SignatureEnrolForm } from './signature-form';

export const metadata = { title: 'My signature' };

export default async function SignatureSettingsPage() {
  const user = await requireUser();
  const supabase = await createClient();

  const [{ data: existing }, { data: departments }, { data: profile }] = await Promise.all([
    supabase
      .from('staff_signature_profiles')
      .select('*')
      .eq('profile_id', user.id)
      .maybeSingle(),
    supabase.from('departments').select('id, name').eq('is_active', true).order('name'),
    supabase.from('profiles').select('first_name, last_name, position, department_id').eq('id', user.id).single(),
  ]);

  const sig = existing as StaffSignatureProfile | null;
  const deptName = (departments ?? []).find((d) => d.id === sig?.department_id)?.name ?? null;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="My signature"
        description="Your verified signature profile, used only when you sign documents yourself."
        breadcrumb={[{ label: 'Settings', href: '/settings' }]}
      />

      {sig && (
        <Card>
          <CardHeader>
            <CardTitle>Current signature profile</CardTitle>
            <CardDescription>
              {sig.display_name} · {sig.official_position}
              {deptName ? ` · ${deptName}` : ''}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2 text-sm">
            {sig.verification_status === 'verified' && sig.is_active && (
              <Badge variant="success">Verified &amp; active</Badge>
            )}
            {sig.verification_status === 'verified' && !sig.is_active && sig.revoked_at && (
              <Badge variant="danger">Revoked</Badge>
            )}
            {sig.verification_status === 'pending' && <Badge variant="warning">Pending verification</Badge>}
            {sig.verification_status === 'rejected' && <Badge variant="danger">Rejected</Badge>}
            <span className="text-muted-foreground">
              Registered {formatRelativeTime(sig.registered_at)}
              {sig.verified_at ? ` · Verified ${formatRelativeTime(sig.verified_at)}` : ''}
            </span>
            {sig.verification_notes && (
              <p className="w-full text-muted-foreground">Verifier notes: {sig.verification_notes}</p>
            )}
            {sig.revocation_reason && (
              <p className="w-full text-muted-foreground">Revocation reason: {sig.revocation_reason}</p>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{sig ? 'Replace signature' : 'Register your signature'}</CardTitle>
          <CardDescription>
            Upload a PNG of your signature. An administrator must verify it before it can be
            used — replacing it resets verification to pending.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SignatureEnrolForm
            userId={user.id}
            defaultDisplayName={`${profile?.first_name ?? ''} ${profile?.last_name ?? ''}`.trim()}
            defaultPosition={profile?.position ?? ''}
            departments={departments ?? []}
          />
        </CardContent>
      </Card>
    </div>
  );
}
