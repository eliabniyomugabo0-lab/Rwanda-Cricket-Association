import { PageHeader } from '@/components/shared/page-header';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { hasPermission, requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import type { DocumentWorkflow, WorkflowStep } from '@rca/types';
import { WorkflowManager, type WorkflowWithSteps } from './workflow-manager';

export const metadata = { title: 'Document workflows' };

export default async function WorkflowsPage() {
  const user = await requireUser();

  if (!hasPermission(user.profile, 'documents.configure')) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Document workflows"
          breadcrumb={[{ label: 'Settings', href: '/settings' }]}
        />
        <EmptyState
          title="Administrators only"
          description="Configuring approval and signing workflows requires the documents.configure permission."
        />
      </div>
    );
  }

  const supabase = await createClient();
  const [{ data: workflowRows }, { data: stepRows }, { data: categories }, { data: departments }, { data: users }] =
    await Promise.all([
      supabase.from('document_workflows').select('*').order('created_at', { ascending: false }),
      supabase.from('workflow_steps').select('*').order('step_order', { ascending: true }),
      supabase.from('document_categories').select('*').eq('is_active', true).order('display_name'),
      supabase.from('departments').select('id, name').order('name'),
      supabase
        .from('profiles')
        .select('id, first_name, last_name')
        .eq('status', 'active')
        .order('last_name', { ascending: true })
        .limit(300),
    ]);

  const stepsByWorkflow = new Map<string, WorkflowStep[]>();
  for (const step of (stepRows ?? []) as WorkflowStep[]) {
    const list = stepsByWorkflow.get(step.workflow_id) ?? [];
    list.push(step);
    stepsByWorkflow.set(step.workflow_id, list);
  }

  const workflows: WorkflowWithSteps[] = ((workflowRows ?? []) as DocumentWorkflow[]).map((w) => ({
    ...w,
    steps: stepsByWorkflow.get(w.id) ?? [],
  }));

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Document workflows"
        description="Review, approval, signing, verification and issuance steps per category. Documents snapshot the active workflow at submission."
        breadcrumb={[{ label: 'Settings', href: '/settings' }]}
      />
      <Card>
        <CardHeader>
          <CardTitle>Workflows</CardTitle>
          <CardDescription>
            A department-specific workflow wins over the all-departments one for its category.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <WorkflowManager
            workflows={workflows}
            categories={(categories ?? []) as never}
            departments={departments ?? []}
            users={((users ?? []) as { id: string; first_name: string; last_name: string }[]).map((u) => ({
              id: u.id,
              name: `${u.first_name} ${u.last_name}`,
            }))}
          />
        </CardContent>
      </Card>
    </div>
  );
}
