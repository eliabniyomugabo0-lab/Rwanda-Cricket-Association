import { PageHeader } from '@/components/shared/page-header';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { hasPermission, requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import type { DocumentCategoryRecord, SigningAuthorityGrant } from '@rca/types';
import { AuthorityManager } from './authority-manager';

export const metadata = { title: 'Signing authority' };

export default async function AuthorityPage() {
  const user = await requireUser();

  if (!hasPermission(user.profile, 'documents.configure')) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Signing authority"
          breadcrumb={[{ label: 'Settings', href: '/settings' }]}
        />
        <EmptyState
          title="Administrators only"
          description="Configuring who may create, review, approve, sign, issue, or verify each document category requires the documents.configure permission."
        />
      </div>
    );
  }

  const supabase = await createClient();
  const [{ data: categories }, { data: grants }, { data: users }, { data: departments }] =
    await Promise.all([
      supabase.from('document_categories').select('*').order('display_name'),
      supabase
        .from('signing_authority_grants')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(300),
      supabase
        .from('profiles')
        .select('id, first_name, last_name, role, department_id')
        .eq('status', 'active')
        .order('last_name', { ascending: true })
        .limit(300),
      supabase.from('departments').select('id, name').order('name'),
    ]);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Signing authority"
        description="Configure — per document category — who may create, review, approve, sign, issue, verify, and read confidential content. Every change is audit-logged; nothing is hardcoded to individuals or titles."
        breadcrumb={[{ label: 'Settings', href: '/settings' }]}
      />
      <Card>
        <CardHeader>
          <CardTitle>Categories &amp; authority grants</CardTitle>
          <CardDescription>
            Grants can target an individual user, a system role, or a department (including its head).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AuthorityManager
            categories={(categories ?? []) as DocumentCategoryRecord[]}
            grants={(grants ?? []) as SigningAuthorityGrant[]}
            users={((users ?? []) as { id: string; first_name: string; last_name: string; role: string; department_id: string | null }[]).map(
              (u) => ({ id: u.id, name: `${u.first_name} ${u.last_name}`, role: u.role, department_id: u.department_id }),
            )}
            departments={departments ?? []}
          />
        </CardContent>
      </Card>
    </div>
  );
}
