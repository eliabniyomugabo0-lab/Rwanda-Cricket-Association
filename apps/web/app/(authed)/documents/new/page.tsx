import { PageHeader } from '@/components/shared/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { hasPermission, requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import type { DocumentCategoryRecord } from '@rca/types';
import { NewDocumentForm } from './new-document-form';

export const metadata = { title: 'New document' };

export default async function NewDocumentPage({
  searchParams,
}: {
  searchParams: Promise<{ replaces?: string }>;
}) {
  const user = await requireUser();
  const { replaces } = await searchParams;

  const canOpenCreator =
    hasPermission(user.profile, 'documents.create') ||
    hasPermission(user.profile, 'documents.configure') ||
    hasPermission(user.profile, 'documents.view');

  if (!canOpenCreator) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="New document"
          breadcrumb={[{ label: 'Documents', href: '/documents' }]}
        />
        <EmptyState
          title="You cannot create documents"
          description="You need document access to open this page. Creating in a category still requires the appropriate category authority."
        />
      </div>
    );
  }

  const supabase = await createClient();
  let replacement: {
    documentId: string;
    reference: string | null;
    title: string;
    source: 'internal' | 'external';
    categoryId: string;
    departmentId: string | null;
    profileId: string | null;
  } | undefined;

  if (replaces) {
    const { data: original } = await supabase
      .from('documents')
      .select('id, reference_number, title, source, status, category_id, department_id, profile_id')
      .eq('id', replaces)
      .maybeSingle();
    if (!original || original.status !== 'issued') {
      return (
        <div className="space-y-6">
          <PageHeader title="New correction" breadcrumb={[{ label: 'Documents', href: '/documents' }]} />
          <EmptyState
            title="Correction unavailable"
            description="Only an accessible issued document can be corrected."
          />
        </div>
      );
    }
    replacement = {
      documentId: original.id,
      reference: original.reference_number,
      title: original.title,
      source: original.source,
      categoryId: original.category_id,
      departmentId: original.department_id,
      profileId: original.profile_id,
    };
  }

  const [{ data: categories }, { data: departments }, { data: profiles }, { data: workflows }, { data: templates }] =
    await Promise.all([
      supabase
        .from('document_categories')
        .select('*')
        .eq('is_active', true)
        .order('display_name'),
      supabase.from('departments').select('id, name').eq('is_active', true).order('name'),
      supabase
        .from('profiles')
        .select('id, first_name, last_name')
        .eq('status', 'active')
        .order('last_name', { ascending: true })
        .limit(200),
      supabase
        .from('document_workflows')
        .select('category_id, name')
        .eq('is_active', true),
      supabase
        .from('document_templates')
        .select('id, name, category_id, department_id, title_template')
        .eq('is_active', true)
        .order('name'),
    ]);

  const workflowHints: Record<string, string> = {};
  for (const w of workflows ?? []) {
    if (!workflowHints[w.category_id]) workflowHints[w.category_id] = w.name;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title={replacement ? 'New correction' : 'New document'}
        description={
          replacement
            ? `Create a linked correction to ${replacement.reference ?? replacement.title}.`
            : 'Create a draft, upload the file, then submit it into the configured approval and signing workflow.'
        }
        breadcrumb={[{ label: 'Documents', href: '/documents' }]}
      />
      <Card>
        <CardContent className="p-6">
          <NewDocumentForm
            categories={(categories ?? []) as DocumentCategoryRecord[]}
            departments={departments ?? []}
            profiles={(profiles ?? []).map((p) => ({
              id: p.id,
              name: `${p.first_name} ${p.last_name}`,
            }))}
            workflowHints={workflowHints}
            templates={templates ?? []}
            replacement={replacement}
          />
        </CardContent>
      </Card>
    </div>
  );
}
