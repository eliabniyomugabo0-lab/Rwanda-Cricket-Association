import { FileSignature, Inbox } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { hasPermission, requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { formatRelativeTime } from '@rca/shared';
import type { DocumentStatus, DocumentStep } from '@rca/types';
import { humanize, STATUS_VARIANT } from '../documents/types';

export const metadata = { title: 'Approvals & Signatures' };

type StepRow = DocumentStep & {
  document: { id: string; title: string; reference_number: string | null; status: DocumentStatus } | null;
};

export default async function ApprovalsPage() {
  const user = await requireUser();
  const canApprove = hasPermission(user.profile, 'documents.approve');
  const canSign = hasPermission(user.profile, 'documents.sign');

  if (!canApprove && !canSign) {
    return (
      <div className="space-y-6">
        <PageHeader title="Approvals & Signatures" />
        <EmptyState
          title="Nothing is assigned to you"
          description="Approval and signing steps appear here once an administrator grants you that authority for a document category."
        />
      </div>
    );
  }

  const supabase = await createClient();
  const [{ data: stepRows }, { data: headDepts }] = await Promise.all([
    supabase
      .from('document_steps')
      .select('*, document:documents(id, title, reference_number, status)')
      .eq('status', 'pending')
      .order('seq', { ascending: true })
      .limit(300),
    supabase.from('departments').select('id').eq('head_id', user.id),
  ]);

  const headed = new Set(((headDepts ?? []) as { id: string }[]).map((d) => d.id));
  const mine = ((stepRows ?? []) as unknown as StepRow[]).filter((step) => {
    if (step.assignee_kind === 'user') return step.assignee_ref === user.id;
    if (step.assignee_kind === 'role') return step.assignee_ref === user.profile.role;
    return step.assignee_ref === user.profile.department_id || headed.has(step.assignee_ref);
  });

  const approvals = mine.filter((s) => s.kind !== 'sign');
  const signings = mine.filter((s) => s.kind === 'sign');

  const renderList = (steps: StepRow[], emptyText: string) =>
    steps.length === 0 ? (
      <p className="p-6 text-sm text-muted-foreground">{emptyText}</p>
    ) : (
      <ul className="divide-y divide-border">
        {steps.map((step) => (
          <li key={step.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <Link href={`/documents/${step.document_id}`} className="focus-ring min-w-0 rounded">
              <span className="block truncate font-medium">
                {step.document?.title ?? 'Document'}{' '}
                <span className="text-xs font-normal text-muted-foreground">
                  {step.document?.reference_number ?? ''}
                </span>
              </span>
              <span className="block text-xs text-muted-foreground">
                {step.title} · {humanize(step.kind)} · assigned {formatRelativeTime(step.created_at)}
              </span>
            </Link>
            {step.document && (
              <Badge variant={STATUS_VARIANT[step.document.status]}>
                {humanize(step.document.status)}
              </Badge>
            )}
          </li>
        ))}
      </ul>
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Approvals & Signatures"
        description="Documents waiting for your review, approval, verification, or signature."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Inbox className="h-4 w-4 text-primary" aria-hidden /> Approvals needed
              {approvals.length > 0 && <Badge variant="warning">{approvals.length}</Badge>}
            </CardTitle>
            <CardDescription>Review, approve, verify, or issue steps assigned to you</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {renderList(approvals, 'Nothing is waiting for your approval.')}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileSignature className="h-4 w-4 text-primary" aria-hidden /> Signatures needed
              {signings.length > 0 && <Badge variant="warning">{signings.length}</Badge>}
            </CardTitle>
            <CardDescription>Documents awaiting your verified signature</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {renderList(signings, 'No documents are waiting for your signature.')}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
