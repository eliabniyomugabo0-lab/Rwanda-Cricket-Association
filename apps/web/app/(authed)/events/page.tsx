import { CalendarDays, Plus } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { hasPermission, requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { EVENT_STATUSES, type EventStatus } from '@rca/types';
import { EventDirectory, type EventRow } from './event-directory';

export const metadata = { title: 'Events' };

const PAGE_SIZE = 20;

export default async function EventsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string; status?: string; new?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;

  const canView = hasPermission(user.profile, 'event.view');
  const canManage = hasPermission(user.profile, 'event.manage');

  const page = Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1);
  const search = (params.q ?? '').trim();
  // Unknown status values are ignored rather than erroring the whole page.
  const status: EventStatus | undefined = EVENT_STATUSES.find(
    (value) => value === params.status,
  );

  let events: EventRow[] = [];
  let total = 0;
  let loadError: string | null = null;

  if (canView) {
    const supabase = await createClient();
    let query = supabase
      .from('events')
      .select(
        `*, creator:profiles!events_created_by_fkey(first_name, last_name)`,
        { count: 'exact' },
      );

    if (search) {
      // PostgREST cannot ILIKE across several columns in one filter, so an
      // `or` chain is used. Characters that could break the grammar are
      // stripped from the user's input first.
      const pattern = `%${search.replace(/[%_,().]/g, ' ')}%`;
      query = query.or(
        `title.ilike.${pattern},location.ilike.${pattern},description.ilike.${pattern}`,
      );
    }
    if (status) query = query.eq('status', status);

    const { data, count, error } = await query
      .order('start_date', { ascending: true })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

    if (error) loadError = error.message;
    events = (data ?? []) as unknown as EventRow[];
    total = count ?? 0;
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader title="Events" />
        <EmptyState
          title="You do not have access to events"
          description="Contact an administrator if you believe this is incorrect."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Events"
        description="Fixtures, tournaments and association gatherings across the season."
        actions={
          canManage ? (
            <Link href="/events?new=1">
              <Button>
                <Plus className="h-4 w-4" aria-hidden />
                New event
              </Button>
            </Link>
          ) : undefined
        }
      />

      <Card>
        <CardContent className="p-0">
          {loadError ? (
            <div className="p-6">
              <EmptyState
                icon={<CalendarDays className="h-8 w-8" />}
                title="Could not load events"
                description={loadError}
              />
            </div>
          ) : (
            <EventDirectory
              events={events}
              page={page}
              totalPages={totalPages}
              total={total}
              pageSize={PAGE_SIZE}
              search={search}
              status={status}
              canManage={canManage}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
