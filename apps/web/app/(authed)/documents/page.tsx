import { FileText } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { hasPermission, requirePagePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { formatRelativeTime } from '@rca/shared';
import type { Document, DocumentStatus, DocumentStep } from '@rca/types';

export const metadata = { title: 'Documents' };

export const STATUS_VARIANT: Record<DocumentStatus, 'success' | 'secondary' | 'outline' | 'warning' | 'danger' | 'info'> = {
  draft: 'outline',
  submitted: 'info',
  under_review: 'info',
  changes_requested: 'warning',
  rejected: 'danger',
  awaiting_signature: 'warning',
  partially_signed: 'warning',
  fully_signed: 'success',
  issued: 'success',
  cancelled: 'outline',
  revoked: 'danger',
  superseded: 'outline',
};

export const humanize = (value: string) =>
  value.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

type DocRow = Document & {
  category: { display_name: string } | null;
  department: { name: string } | null;
};

type StepRow = DocumentStep & {
  document: { id: string; title: string; reference_number: string | null; status: DocumentStatus } | null;
};

const TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'approvals', label: 'Approval inbox' },
  { value: 'signing', label: 'Signing inbox' },
  { value: 'mine', label: 'My documents' },
] as const;

export default async function DocumentsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const user = await requirePagePermission('documents.view');
  const params = await searchParams;
  const tab = (['overview', 'approvals', 'signing', 'mine'] as const).includes(
    (params.tab ?? 'overview') as never,
  )
    ? ((params.tab ?? 'overview') as (typeof TABS)[number]['value'])
    : 'overview';

  const canView = hasPermission(user.profile, 'documents.view');
  const canCreate =
    hasPermission(user.profile, 'documents.create') ||
    hasPermission(user.profile, 'documents.configure');

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader title="Documents" />
        <EmptyState
          title="You do not have access to documents"
          description="Contact an administrator if you believe this is incorrect."
        />
      </div>
    );
  }

  const supabase = await createClient();

  const [{ data: docRows }, { data: stepRows }, { data: headDepts }] = await Promise.all([
    supabase
      .from('documents')
      .select('*, category:document_categories(display_name), department:departments(name)')
      .order('updated_at', { ascending: false })
      .limit(100),
    supabase
      .from('document_steps')
      .select('*, document:documents(id, title, reference_number, status)')
      .eq('status', 'pending')
      .order('seq', { ascending: true })
      .limit(300),
    supabase.from('departments').select('id').eq('head_id', user.id),
  ]);

  const documents = (docRows ?? []) as unknown as DocRow[];
  const headedDeptIds = new Set(((headDepts ?? []) as { id: string }[]).map((d) => d.id));

  const mySteps = ((stepRows ?? []) as unknown as StepRow[]).filter((step) => {
    if (step.assignee_kind === 'user') return step.assignee_ref === user.id;
    if (step.assignee_kind === 'role') return step.assignee_ref === user.profile.role;
    return (
      step.assignee_ref === user.profile.department_id || headedDeptIds.has(step.assignee_ref)
    );
  });
  const approvalSteps = mySteps.filter((s) => s.kind !== 'sign');
  const signingSteps = mySteps.filter((s) => s.kind === 'sign');
  const myDocuments = documents.filter((d) => d.author_id === user.id);

  const countByStatus = (statuses: DocumentStatus[]) =>
    documents.filter((d) => statuses.includes(d.status)).length;

  const tiles = [
    { label: 'Drafts', value: countByStatus(['draft']) },
    { label: 'Under review', value: countByStatus(['submitted', 'under_review', 'changes_requested']) },
    { label: 'Awaiting signature', value: countByStatus(['awaiting_signature', 'partially_signed']) },
    { label: 'Issued', value: countByStatus(['issued']) },
  ];

  const renderStepList = (steps: StepRow[], emptyText: string) =>
    steps.length === 0 ? (
      <p className="p-6 text-sm text-muted-foreground">{emptyText}</p>
    ) : (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Document</TableHead>
            <TableHead>Step</TableHead>
            <TableHead>Kind</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {steps.map((step) => (
            <TableRow key={step.id}>
              <TableCell>
                <Link href={`/documents/${step.document_id}`} className="focus-ring block rounded">
                  <span className="block font-medium">{step.document?.title ?? 'Document'}</span>
                  <span className="block text-xs text-muted-foreground">
                    {step.document?.reference_number ?? ''}
                  </span>
                </Link>
              </TableCell>
              <TableCell>{step.title}</TableCell>
              <TableCell>{humanize(step.kind)}</TableCell>
              <TableCell>
                <Badge variant={step.document ? STATUS_VARIANT[step.document.status] : 'outline'}>
                  {step.document ? humanize(step.document.status) : '—'}
                </Badge>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Documents"
        description="Official and departmental documents — creation, approval, signing and issuance."
        actions={
          canCreate ? (
            <Link href="/documents/new">
              <Button>New document</Button>
            </Link>
          ) : undefined
        }
      />

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {tiles.map((tile) => (
          <Card key={tile.label}>
            <CardContent className="p-5">
              <p className="text-sm text-muted-foreground">{tile.label}</p>
              <p className="mt-1 text-3xl font-bold tabular-nums">{tile.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <nav aria-label="Document views" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link
            key={t.value}
            href={t.value === 'overview' ? '/documents' : `/documents?tab=${t.value}`}
            aria-current={tab === t.value ? 'page' : undefined}
            className={`focus-ring rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
              tab === t.value
                ? 'bg-primary text-primary-foreground'
                : 'border border-border bg-surface hover:bg-surface-raised'
            }`}
          >
            {t.label}
            {t.value === 'approvals' && approvalSteps.length > 0 ? ` (${approvalSteps.length})` : ''}
            {t.value === 'signing' && signingSteps.length > 0 ? ` (${signingSteps.length})` : ''}
          </Link>
        ))}
      </nav>

      <Card>
        <CardContent className="p-0">
          {tab === 'overview' && (
            documents.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<FileText className="h-8 w-8" />}
                  title="No documents yet"
                  description={
                    canCreate
                      ? 'Create the first document to start the approval and signing workflow.'
                      : 'Documents created by authorised staff will appear here.'
                  }
                  action={
                    canCreate ? (
                      <Link href="/documents/new">
                        <Button>New document</Button>
                      </Link>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Document</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Updated</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {documents.map((doc) => (
                    <TableRow key={doc.id}>
                      <TableCell>
                        <Link href={`/documents/${doc.id}`} className="focus-ring block rounded">
                          <span className="block font-medium">{doc.title}</span>
                          <span className="block text-xs text-muted-foreground">
                            {doc.reference_number ?? ''}
                          </span>
                        </Link>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {doc.category?.display_name ?? '—'}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {doc.department?.name ?? '—'}
                      </TableCell>
                      <TableCell>
                        <Badge variant={STATUS_VARIANT[doc.status]}>{humanize(doc.status)}</Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {formatRelativeTime(doc.updated_at)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )
          )}

          {tab === 'approvals' &&
            renderStepList(approvalSteps, 'Nothing is waiting for your review or approval.')}
          {tab === 'signing' &&
            renderStepList(signingSteps, 'Nothing is waiting for your signature.')}
          {tab === 'mine' &&
            (myDocuments.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground">You have not created any documents yet.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Document</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Updated</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {myDocuments.map((doc) => (
                    <TableRow key={doc.id}>
                      <TableCell>
                        <Link href={`/documents/${doc.id}`} className="focus-ring block rounded">
                          <span className="block font-medium">{doc.title}</span>
                          <span className="block text-xs text-muted-foreground">
                            {doc.reference_number ?? ''}
                          </span>
                        </Link>
                      </TableCell>
                      <TableCell>
                        <Badge variant={STATUS_VARIANT[doc.status]}>{humanize(doc.status)}</Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {formatRelativeTime(doc.updated_at)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ))}
        </CardContent>
      </Card>
    </div>
  );
}
