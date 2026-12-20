import { Megaphone, Plus } from 'lucide-react';
import Link from 'next/link';
import { LinkPagination } from '@/components/shared/link-pagination';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { hasPermission, requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import {
  ANNOUNCEMENT_AUDIENCE_LABELS,
  formatDateTime,
  formatFullName,
  truncate,
} from '@rca/shared';
import type { AnnouncementAudience } from '@rca/types';
import { AnnouncementForm, DeleteAnnouncementButton } from './announcement-form';

export const metadata = { title: 'Announcements' };

const PAGE_SIZE = 20;

interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  audience: AnnouncementAudience;
  department_id: string | null;
  published_by: string;
  published_at: string;
  department: { name: string; code: string } | null;
  publisher: { first_name: string; last_name: string } | null;
}

export default async function AnnouncementsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; new?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;

  const canView = hasPermission(user.profile, 'event.view');
  const canCreate = hasPermission(user.profile, 'announcement.create');

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader title="Announcements" />
        <EmptyState
          title="You do not have access to announcements"
          description="Contact an administrator if you believe this is incorrect."
        />
      </div>
    );
  }

  const page = Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1);
  const createRequested = canCreate && params.new === '1';

  const supabase = await createClient();

  // Department choices are only needed when the create form is on screen.
  let departments: { id: string; name: string }[] = [];
  if (canCreate) {
    const { data } = await supabase
      .from('departments')
      .select('id, name')
      .eq('is_active', true)
      .order('name');
    departments = (data ?? []) as { id: string; name: string }[];
  }

  let announcements: AnnouncementRow[] = [];
  let total = 0;
  let loadError: string | null = null;

  const { data, count, error } = await supabase
    .from('announcements')
    .select(
      `id, title, body, audience, department_id, published_by, published_at,
       department:departments!announcements_department_id_fkey(name, code),
       publisher:profiles!announcements_published_by_fkey(first_name, last_name)`,
      { count: 'exact' },
    )
    .order('published_at', { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  if (error) loadError = error.message;
  announcements = (data ?? []) as unknown as AnnouncementRow[];
  total = count ?? 0;

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Announcements"
        description="Messages published to everyone, or to a single department."
        actions={
          canCreate && !createRequested ? (
            <Link href="/announcements?new=1">
              <Button>
                <Plus className="h-4 w-4" aria-hidden />
                New announcement
              </Button>
            </Link>
          ) : undefined
        }
      />

      {createRequested && (
        <Card>
          <CardContent>
            <AnnouncementForm departments={departments} />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-0">
          {loadError ? (
            <div className="p-6">
              <EmptyState
                icon={<Megaphone className="h-8 w-8" />}
                title="Could not load announcements"
                description={loadError}
              />
            </div>
          ) : announcements.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<Megaphone className="h-8 w-8" />}
                title="No announcements yet"
                description="Publish the first message to keep everyone informed."
                action={
                  canCreate ? (
                    <Link href="/announcements?new=1">
                      <Button>
                        <Plus className="h-4 w-4" aria-hidden />
                        New announcement
                      </Button>
                    </Link>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Announcement</TableHead>
                    <TableHead>Audience</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Published by</TableHead>
                    <TableHead>Published</TableHead>
                    {canCreate && <TableHead className="text-right">Actions</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {announcements.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>
                        <span className="block font-medium">{row.title}</span>
                        <span className="block max-w-md truncate text-xs text-muted-foreground">
                          {truncate(row.body, 140)}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge variant={row.audience === 'all' ? 'secondary' : 'info'}>
                          {ANNOUNCEMENT_AUDIENCE_LABELS[row.audience]}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {row.department ? `${row.department.name} (${row.department.code})` : '—'}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {row.publisher
                          ? formatFullName(row.publisher.first_name, row.publisher.last_name)
                          : '—'}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {formatDateTime(row.published_at)}
                      </TableCell>
                      {canCreate && (
                        <TableCell className="text-right">
                          {/* RLS only allows publishers to delete their own rows,
                              so the control is shown only for those. */}
                          {row.published_by === user.id && (
                            <DeleteAnnouncementButton id={row.id} />
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              <LinkPagination
                page={page}
                totalPages={totalPages}
                total={total}
                pageSize={PAGE_SIZE}
                basePath="/announcements"
                label="announcements"
              />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
