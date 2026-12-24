import {
  Bell,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  FileSignature,
  Megaphone,
  MessagesSquare,
  Package,
  Search,
  Settings,
  ShieldAlert,
  Trash2,
  Wrench,
} from 'lucide-react';
import Link from 'next/link';
import { LinkPagination } from '@/components/shared/link-pagination';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import {
  NOTIFICATION_TYPE_LABELS,
  cn,
  formatDateTime,
  formatRelativeTime,
  toNotificationDTO,
  truncate,
} from '@rca/shared';
import type { Notification, NotificationDTO, NotificationType } from '@rca/types';
import { deleteNotificationAction, markAllReadAction, markReadAction, markUnreadAction } from './actions';

export const metadata = { title: 'Notifications' };

const PAGE_SIZE = 10;
const TASK_TYPES: NotificationType[] = [
  'task_assigned', 'task_status_changed', 'task_due_soon', 'task_overdue', 'task_approved', 'task_rejected',
];
const INVENTORY_TYPES: NotificationType[] = ['inventory_low_stock', 'inventory_transaction'];
const DOCUMENT_TYPES: NotificationType[] = [
  'document_review_required', 'document_changes_requested', 'document_rejected',
  'document_signed', 'document_issued', 'document_revoked',
];
const EVENT_TYPES: NotificationType[] = ['event_created', 'event_updated'];
const CONNECT_TYPES: NotificationType[] = ['connect_message'];
const SECURITY_TYPES: NotificationType[] = ['security_alert'];
const ANNOUNCEMENT_TYPES: NotificationType[] = ['announcement'];
const OTHER_TYPES: NotificationType[] = [
  'maintenance_update',
  'staff_profile_created',
  'staff_profile_updated',
  'communication_message',
];

const TABS = [
  { id: 'all', label: 'All', icon: Bell },
  { id: 'unread', label: 'Unread', icon: Bell },
  { id: 'read', label: 'Read', icon: Check },
  { id: 'system', label: 'System', icon: CheckCircle2 },
  { id: 'inventory', label: 'Inventory', icon: Package },
  { id: 'tasks', label: 'Tasks', icon: ClipboardCheck },
  { id: 'documents', label: 'Documents & Signatures', icon: FileSignature },
  { id: 'events', label: 'Events & Scheduling', icon: CalendarDays },
  { id: 'announcements', label: 'Announcements', icon: Megaphone },
  { id: 'connect', label: 'RCA Connect', icon: MessagesSquare },
  { id: 'security', label: 'Security Alerts', icon: ShieldAlert },
  { id: 'other', label: 'Others', icon: Megaphone },
] as const;

type NotificationTab = (typeof TABS)[number]['id'];

function typesFor(tab: NotificationTab): NotificationType[] | null {
  if (tab === 'system') return ['system'];
  if (tab === 'inventory') return INVENTORY_TYPES;
  if (tab === 'tasks') return TASK_TYPES;
  if (tab === 'documents') return DOCUMENT_TYPES;
  if (tab === 'events') return EVENT_TYPES;
  if (tab === 'announcements') return ANNOUNCEMENT_TYPES;
  if (tab === 'connect') return CONNECT_TYPES;
  if (tab === 'security') return SECURITY_TYPES;
  if (tab === 'other') return OTHER_TYPES;
  return null;
}

function visualFor(type: NotificationType) {
  if (type.startsWith('task_')) return { icon: ClipboardCheck, color: 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300' };
  if (type.startsWith('inventory_')) return { icon: Package, color: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' };
  if (type === 'announcement') return { icon: Megaphone, color: 'bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300' };
  if (type === 'maintenance_update') return { icon: Wrench, color: 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300' };
  return { icon: Bell, color: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300' };
}

function categoryFor(type: NotificationType): string {
  if (type.startsWith('task_')) return 'Tasks & Activities';
  if (type.startsWith('inventory_')) return 'Inventory';
  if (type.startsWith('document_')) return 'Documents & Signatures';
  if (type.startsWith('event_')) return 'Events & Scheduling';
  if (type === 'announcement') return 'Announcements';
  if (type === 'connect_message') return 'RCA Connect';
  if (type === 'communication_message') return 'Communication Center';
  if (type === 'security_alert') return 'Security Alerts';
  if (type === 'system') return 'System';
  return 'Other Notifications';
}

function priorityBadge(priority: NotificationDTO['priority']) {
  if (priority === 'critical') return { label: 'Critical', variant: 'danger' as const };
  if (priority === 'high') return { label: 'High', variant: 'warning' as const };
  if (priority === 'low') return { label: 'Low', variant: 'outline' as const };
  return { label: 'Normal', variant: 'secondary' as const };
}

function paramsHref(values: Record<string, string | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value) search.set(key, value);
  const query = search.toString();
  return query ? `/notifications?${query}` : '/notifications';
}

function NotificationListRow({
  notification,
  selected,
  href,
}: {
  notification: NotificationDTO;
  selected: boolean;
  href: string;
}) {
  const unread = !notification.isRead;
  const visual = visualFor(notification.type);
  const Icon = visual.icon;
  const priority = priorityBadge(notification.priority);

  return (
    <li>
      <Link
        href={href}
        aria-current={selected ? 'true' : undefined}
        className={cn(
          'flex min-h-[76px] items-start gap-3 border-l-4 px-3 py-3 transition-colors sm:px-4',
          selected ? 'border-primary bg-primary/10' : 'border-transparent hover:bg-muted/70',
          unread && !selected && 'bg-surface-raised',
        )}
      >
        <span className={cn('mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full', visual.color)}>
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-start justify-between gap-2">
            <span className={cn('line-clamp-2 text-sm leading-snug', unread ? 'font-semibold text-foreground' : 'font-medium text-foreground/85')}>
              {notification.title}
            </span>
            <time dateTime={notification.createdAt} className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">
              {formatRelativeTime(notification.createdAt)}
            </time>
          </span>
          {notification.body && <span className="mt-1 block line-clamp-2 text-xs leading-relaxed text-muted-foreground">{truncate(notification.body, 160)}</span>}
          <span className="mt-1 flex flex-wrap items-center justify-between gap-2">
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-muted-foreground">{NOTIFICATION_TYPE_LABELS[notification.type]}</span>
              <Badge variant={priority.variant} className="px-1.5 py-0 text-[10px]">{priority.label}</Badge>
            </span>
            {unread && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
          </span>
        </span>
      </Link>
    </li>
  );
}

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; category?: string; q?: string; selected?: string; from?: string; to?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const category: NotificationTab = TABS.some((tab) => tab.id === params.category)
    ? params.category as NotificationTab
    : 'all';
  const page = Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1);
  const search = (params.q ?? '').trim().slice(0, 100);
  const validDate = (value: string | undefined) =>
    value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
      ? value
      : undefined;
  const from = validDate(params.from);
  const to = validDate(params.to);
  const types = typesFor(category);
  const supabase = await createClient();

  const countFor = async (
    countTypes: NotificationType[] | null,
    unreadOnly = false,
    readOnly = false,
  ) => {
    let query = supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', user.id);
    if (countTypes) query = query.in('type', countTypes);
    if (unreadOnly) query = query.is('read_at', null);
    if (readOnly) query = query.not('read_at', 'is', null);
    return query;
  };

  let query = supabase
    .from('notifications')
    .select('*', { count: 'exact' })
    .eq('user_id', user.id);
  if (types) query = query.in('type', types);
  if (category === 'unread') query = query.is('read_at', null);
  if (category === 'read') query = query.not('read_at', 'is', null);
  if (search) {
    const pattern = `%${search.replace(/[%_,().]/g, ' ')}%`;
    query = query.or(`title.ilike.${pattern},body.ilike.${pattern}`);
  }
  if (from) query = query.gte('created_at', `${from}T00:00:00.000Z`);
  if (to) query = query.lte('created_at', `${to}T23:59:59.999Z`);

  const [listResult, allCountResult, unreadCountResult, readCountResult, systemCountResult, inventoryCountResult, taskCountResult, documentCountResult, eventCountResult, announcementCountResult, connectCountResult, securityCountResult, otherCountResult] = await Promise.all([
    query.order('created_at', { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    countFor(null),
    countFor(null, true),
    countFor(null, false, true),
    countFor(['system']),
    countFor(INVENTORY_TYPES),
    countFor(TASK_TYPES),
    countFor(DOCUMENT_TYPES),
    countFor(EVENT_TYPES),
    countFor(ANNOUNCEMENT_TYPES),
    countFor(CONNECT_TYPES),
    countFor(SECURITY_TYPES),
    countFor(OTHER_TYPES),
  ]);

  const notifications: NotificationDTO[] = ((listResult.data ?? []) as unknown as Notification[]).map(toNotificationDTO);
  const total = listResult.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const counts: Record<NotificationTab, number> = {
    all: allCountResult.count ?? 0,
    unread: unreadCountResult.count ?? 0,
    read: readCountResult.count ?? 0,
    system: systemCountResult.count ?? 0,
    inventory: inventoryCountResult.count ?? 0,
    tasks: taskCountResult.count ?? 0,
    documents: documentCountResult.count ?? 0,
    events: eventCountResult.count ?? 0,
    announcements: announcementCountResult.count ?? 0,
    connect: connectCountResult.count ?? 0,
    security: securityCountResult.count ?? 0,
    other: otherCountResult.count ?? 0,
  };
  const selected = notifications.find((notification) => notification.id === params.selected) ?? notifications[0] ?? null;
  const selectedUnread = selected ? !selected.isRead : false;
  const selectedVisual = selected ? visualFor(selected.type) : null;
  const selectedPriority = selected ? priorityBadge(selected.priority) : null;
  const SelectedIcon = selectedVisual?.icon;
  const tabParams = { category, q: search || undefined, from, to };
  const filterParams: Record<string, string> = {
    ...(category !== 'all' ? { category } : {}),
    ...(search ? { q: search } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Notifications"
        description="Updates and activities for your account."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/settings/notifications">
              <Button variant="outline" size="sm"><Settings className="h-4 w-4" aria-hidden /> Settings</Button>
            </Link>
            <form action={markAllReadAction}>
              <Button type="submit" variant="outline" size="sm" disabled={(unreadCountResult.count ?? 0) === 0}>
                <Check className="h-4 w-4" aria-hidden /> Mark all as read
              </Button>
            </form>
          </div>
        }
      />

      <nav aria-label="Notification categories" className="-mx-1 overflow-x-auto px-1">
        <div className="flex min-w-max gap-1.5 border-b border-border pb-2">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = category === tab.id;
            return (
              <Link
                key={tab.id}
                href={paramsHref({ category: tab.id === 'all' ? undefined : tab.id, q: search || undefined, from, to })}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'focus-ring inline-flex h-10 items-center gap-2 rounded-md border px-3 text-sm font-medium transition-colors',
                  active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-surface hover:bg-muted',
                )}
              >
                <Icon className="h-4 w-4" aria-hidden />
                {tab.label}
                <span className={cn('tabular-nums', active ? 'text-primary-foreground/80' : 'text-muted-foreground')}>
                  {counts[tab.id]}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>

      <form method="GET" action="/notifications" role="search" className="grid max-w-3xl gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto] sm:items-end">
        {category !== 'all' && <input type="hidden" name="category" value={category} />}
        <label className="relative min-w-0">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" name="q" defaultValue={search} placeholder="Search notifications…" aria-label="Search notifications" className="pl-9" />
        </label>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          From <Input type="date" name="from" defaultValue={from} aria-label="Notifications from date" className="w-36" />
        </label>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          To <Input type="date" name="to" defaultValue={to} aria-label="Notifications to date" className="w-36" />
        </label>
        <Button type="submit" variant="outline" size="sm">Filter</Button>
      </form>

      {listResult.error ? (
        <Card><CardContent className="p-6"><EmptyState icon={<Bell className="h-8 w-8" />} title="Could not load notifications" description={listResult.error.message} /></CardContent></Card>
      ) : notifications.length === 0 ? (
        <Card><CardContent className="p-6"><EmptyState icon={<Bell className="h-8 w-8" />} title={category === 'unread' ? 'You are all caught up' : 'No notifications found'} description={search ? 'Try another search.' : 'New updates for your account will appear here.'} /></CardContent></Card>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.08fr)_minmax(20rem,0.92fr)]">
          <Card className="overflow-hidden">
            <CardContent className="p-0">
              <ul className="divide-y divide-border">
                {notifications.map((notification) => (
                  <NotificationListRow
                    key={notification.id}
                    notification={notification}
                    selected={notification.id === selected?.id}
                    href={paramsHref({ ...tabParams, page: String(page), selected: notification.id })}
                  />
                ))}
              </ul>
              <div className="border-t border-border px-3 py-2">
                <LinkPagination page={page} totalPages={totalPages} total={total} pageSize={PAGE_SIZE} basePath="/notifications" params={filterParams} label="notifications" />
              </div>
            </CardContent>
          </Card>

          {selected && selectedVisual && SelectedIcon && (
            <Card className="lg:sticky lg:top-20">
              <CardContent className="space-y-5 p-4 sm:p-5">
                <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-full', selectedVisual.color)}>
                      <SelectedIcon className="h-5 w-5" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-lg font-semibold leading-snug">{selected.title}</h2>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <Badge variant="outline">{categoryFor(selected.type)}</Badge>
                        <Badge variant={selectedPriority?.variant ?? 'secondary'}>{selectedPriority?.label ?? 'Normal'} priority</Badge>
                      </div>
                    </div>
                  </div>
                  <time dateTime={selected.createdAt} className="shrink-0 text-xs text-muted-foreground">
                    {formatRelativeTime(selected.createdAt)}
                  </time>
                </div>

                <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
                  {selected.body || 'There are no additional details for this notification.'}
                </p>

                <div className="rounded-md border border-border bg-surface-raised p-3">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <CalendarDays className="h-4 w-4" aria-hidden /> Received {formatDateTime(selected.createdAt)}
                  </div>
                  <div className="mt-2 flex items-center gap-2 text-sm">
                    <FileText className="h-4 w-4 text-primary" aria-hidden />
                    <span>{NOTIFICATION_TYPE_LABELS[selected.type]}</span>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">Source: RCA notification service</p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {selectedUnread && (
                    <form action={markReadAction.bind(null, [selected.id])} className="flex-1">
                      <Button type="submit" className="w-full">
                        <Check className="h-4 w-4" aria-hidden /> Mark as read
                      </Button>
                    </form>
                  )}
                  {!selectedUnread && (
                    <form action={markUnreadAction.bind(null, [selected.id])} className="flex-1">
                      <Button type="submit" variant="outline" className="w-full">
                        <Bell className="h-4 w-4" aria-hidden /> Mark as unread
                      </Button>
                    </form>
                  )}
                  {selected.link && (
                    <Link href={selected.link} className="flex-1">
                      <Button variant="outline" className="w-full">View related item</Button>
                    </Link>
                  )}
                  <form action={deleteNotificationAction.bind(null, selected.id)}>
                    <Button type="submit" variant="ghost" size="icon" aria-label="Dismiss notification" title="Dismiss notification">
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </Button>
                  </form>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}