import { Bell, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { LinkPagination } from '@/components/shared/link-pagination';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import {
  NOTIFICATION_TYPE_LABELS,
  cn,
  formatRelativeTime,
  toNotificationDTO,
  truncate,
} from '@rca/shared';
import type { Notification, NotificationDTO } from '@rca/types';
import { deleteNotificationAction, markAllReadAction, markReadAction } from './actions';

export const metadata = { title: 'Notifications' };

const PAGE_SIZE = 20;

function NotificationRow({ notification }: { notification: NotificationDTO }) {
  const unread = !notification.isRead;

  return (
    <li
      className={cn(
        'flex flex-wrap items-start gap-3 px-4 py-3',
        unread && 'bg-surface-raised',
      )}
    >
      <span className="mt-2 w-2 shrink-0" aria-hidden="true">
        {unread && <span className="block h-2 w-2 rounded-full bg-primary" />}
      </span>

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{NOTIFICATION_TYPE_LABELS[notification.type]}</Badge>
          <span className={cn('min-w-0 text-sm', unread ? 'font-medium' : 'text-muted-foreground')}>
            {notification.link ? (
              <Link href={notification.link} className="focus-ring rounded hover:underline">
                {notification.title}
              </Link>
            ) : (
              notification.title
            )}
          </span>
        </div>

        {notification.body && (
          <p className="text-sm text-muted-foreground">{truncate(notification.body, 180)}</p>
        )}

        <time dateTime={notification.createdAt} className="text-xs text-muted-foreground">
          {formatRelativeTime(notification.createdAt)}
        </time>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {unread && (
          <form action={markReadAction.bind(null, [notification.id])}>
            <Button type="submit" variant="ghost" size="sm">
              Mark read
            </Button>
          </form>
        )}
        <form action={deleteNotificationAction.bind(null, notification.id)}>
          <Button
            type="submit"
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            aria-label="Dismiss notification"
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </Button>
        </form>
      </div>
    </li>
  );
}

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; unreadOnly?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;

  const page = Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1);
  const unreadOnly = params.unreadOnly === 'true';

  const supabase = await createClient();

  // The inbox is always scoped to the caller — RLS enforces the same rule.
  let query = supabase
    .from('notifications')
    .select('*', { count: 'exact' })
    .eq('user_id', user.id);
  if (unreadOnly) query = query.is('read_at', null);

  const [{ data, count, error }, { count: unreadCount }] = await Promise.all([
    query.order('created_at', { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .is('read_at', null),
  ]);

  const notifications: NotificationDTO[] = ((data ?? []) as unknown as Notification[]).map(
    toNotificationDTO,
  );
  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const unread = unreadCount ?? 0;

  const filterParams: Record<string, string> = unreadOnly ? { unreadOnly: 'true' } : {};

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description="Everything assigned to you, plus announcements and system alerts."
        actions={
          <>
            <Link href={unreadOnly ? '/notifications' : '/notifications?unreadOnly=true'}>
              <Button variant={unreadOnly ? 'default' : 'outline'} size="sm" aria-pressed={unreadOnly}>
                Unread only
                {unread > 0 && ` (${unread})`}
              </Button>
            </Link>
            <form action={markAllReadAction}>
              <Button type="submit" variant="outline" size="sm" disabled={unread === 0}>
                Mark all as read
              </Button>
            </form>
          </>
        }
      />

      <Card>
        <CardContent className="p-0">
          {error ? (
            <div className="p-6">
              <EmptyState
                icon={<Bell className="h-8 w-8" />}
                title="Could not load notifications"
                description={error.message}
              />
            </div>
          ) : notifications.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<Bell className="h-8 w-8" />}
                title={
                  unreadOnly
                    ? 'You are all caught up'
                    : 'No notifications yet'
                }
                description={
                  unreadOnly
                    ? 'There are no unread notifications left.'
                    : 'When a task is assigned to you or an announcement is published, it will appear here.'
                }
              />
            </div>
          ) : (
            <>
              <ul className="divide-y divide-border">
                {notifications.map((notification) => (
                  <NotificationRow key={notification.id} notification={notification} />
                ))}
              </ul>

              <LinkPagination
                page={page}
                totalPages={totalPages}
                total={total}
                pageSize={PAGE_SIZE}
                basePath="/notifications"
                params={filterParams}
                label="notifications"
              />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
