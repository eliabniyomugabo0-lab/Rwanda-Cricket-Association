import Image from 'next/image';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Landmark,
  ListChecks,
  MapPin,
  Package,
  ShieldCheck,
  TrendingUp,
  UserPlus,
  Users,
  Wrench,
  Zap,
} from 'lucide-react';
import { TaskPriorityBadge } from '@/components/shared/status-badge';
import { RcaLogo } from '@/components/shared/rca-logo';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { getSessionUser, hasPermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import {
  formatDate,
  formatRelativeTime,
  isOverdue,
  OPEN_TASK_STATUSES,
  ORGANISATION_LOCATION,
  ORGANISATION_NAME,
  ORGANISATION_TAGLINE,
} from '@rca/shared';
import type { Profile, Task } from '@rca/types';

export const metadata = { title: 'Dashboard' };

const TODAY = new Date().toISOString().slice(0, 10);
const CHART_WEEKS = 6;
const CHART_START = new Date(Date.now() - CHART_WEEKS * 7 * 86400000).toISOString().slice(0, 10);
const THIRTY_DAYS_AGO = new Date(Date.now() - 30 * 86400000).toISOString();
const SEVEN_DAYS_AGO = new Date(Date.now() - 7 * 86400000).toISOString();

const DONUT_COLORS = ['#2563EB', '#16A34A', '#F59E0B', '#9333EA', '#0D9488', '#64748B'];

const ACTIVITY_STYLE: Record<string, { icon: typeof ListChecks; tile: string }> = {
  completed: { icon: CheckCircle2, tile: 'bg-cricket-600' },
  submitted: { icon: ClipboardCheck, tile: 'bg-amber-500' },
  in_progress: { icon: Wrench, tile: 'bg-blue-600' },
  assigned: { icon: UserPlus, tile: 'bg-purple-600' },
};

export default async function DashboardPage() {
  const supabase = await createClient();

  // Shared with the (authed) layout via React `cache()` — one auth/profile
  // round-trip per request instead of two.
  const sessionUser = await getSessionUser();
  if (!sessionUser) redirect('/login');
  const user = { id: sessionUser.id };
  const profile = sessionUser.profile;

  /* ---------------------------------------------------------------- */
  /* Aggregate queries — kept to a fixed set so the dashboard stays    */
  /* fast as data grows (performance requirement, spec §8).            */
  /* ---------------------------------------------------------------- */

  const head = { count: 'exact' as const, head: true };

  const [
    staffCount,
    staffNewResult,
    departmentCount,
    openTaskCount,
    tasksNewResult,
    inventoryTotalResult,
    overdueTaskCount,
    openMaintenanceCount,
    upcomingEventCount,
    completedTasksResult,
    recentTasksResult,
    myTasksResult,
  ] = await Promise.all([
    supabase.from('profiles').select('id', { ...head, count: 'exact' }).eq('status', 'active'),
    supabase
      .from('profiles')
      .select('id', { ...head, count: 'exact' })
      .eq('status', 'active')
      .gte('created_at', THIRTY_DAYS_AGO),
    supabase.from('departments').select('id', { ...head, count: 'exact' }).eq('is_active', true),
    supabase
      .from('tasks')
      .select('id', { ...head, count: 'exact' })
      .in('status', [...OPEN_TASK_STATUSES]),
    supabase.from('tasks').select('id', { ...head, count: 'exact' }).gte('created_at', SEVEN_DAYS_AGO),
    supabase.from('inventory_items').select('id', { ...head, count: 'exact' }).eq('is_active', true),
    supabase
      .from('tasks')
      .select('id', { ...head, count: 'exact' })
      .lt('due_date', TODAY)
      .not('status', 'in', 'completed,cancelled'),
    supabase
      .from('maintenance_requests')
      .select('id', { ...head, count: 'exact' })
      .in('status', ['reported', 'assigned', 'in_progress', 'on_hold']),
    supabase
      .from('events')
      .select('id', { ...head, count: 'exact' })
      .in('status', ['published', 'ongoing'])
      .gte('start_date', new Date().toISOString()),
    supabase.from('tasks').select('id', { ...head, count: 'exact' }).eq('status', 'completed'),
    supabase
      .from('tasks')
      .select(
        `id, reference, title, status, priority, due_date, created_at,
         creator:profiles!tasks_created_by_fkey(first_name, last_name, avatar_url)`,
      )
      .order('created_at', { ascending: false })
      .limit(6),
    supabase
      .from('task_assignments')
      .select(
        `task:tasks!inner(id, reference, title, status, priority, due_date, created_at)`,
      )
      .eq('profile_id', user.id)
      .order('assigned_at', { ascending: false })
      .limit(5),
  ]);

  // Low-stock needs a computed comparison (`quantity <= minimum_stock`) that
  // PostgREST filters cannot express, so it is derived from a bounded read.
  const lowStockResult = await supabase
    .from('inventory_items')
    .select('id, quantity, minimum_stock')
    .eq('is_active', true)
    .gt('minimum_stock', 0)
    .limit(500);
  const lowStockCount = lowStockResult.data
    ? lowStockResult.data.filter((item) => item.quantity <= item.minimum_stock).length
    : 0;

  // --- Template widgets data (all derived from live rows) ---
  const [facilitiesResult, chartResult, upcomingEventsResult, departmentsResult, deptMembersResult, newsResult] =
    await Promise.all([
      supabase.from('facilities').select('status'),
      supabase
        .from('tasks')
        .select('created_at, completed_at')
        .or(`created_at.gte.${CHART_START},completed_at.gte.${CHART_START}`)
        .limit(1000),
      supabase
        .from('events')
        .select('id, title, start_date, end_date, location, status')
        .in('status', ['published', 'ongoing'])
        .gte('start_date', TODAY)
        .order('start_date', { ascending: true })
        .limit(3),
      supabase.from('departments').select('id, name').eq('is_active', true).order('name', { ascending: true }),
      supabase.from('profiles').select('department_id').eq('status', 'active').not('department_id', 'is', null),
      supabase
        .from('announcements')
        .select('id, title, body, published_at, created_at')
        .order('published_at', { ascending: false })
        .limit(1),
    ]);

  const facilityRows = facilitiesResult.data ?? [];
  const operationalFacilities = facilityRows.filter((f) => f.status === 'operational').length;
  const facilitiesPct =
    facilityRows.length > 0 ? Math.round((operationalFacilities / facilityRows.length) * 100) : null;

  // Weekly buckets for the operations chart (created vs completed).
  const bucketStartMs = new Date(`${CHART_START}T00:00:00`).getTime();
  const createdByWeek = Array.from({ length: CHART_WEEKS }, () => 0);
  const completedByWeek = Array.from({ length: CHART_WEEKS }, () => 0);
  for (const row of chartResult.data ?? []) {
    const createdIdx = Math.floor((new Date(row.created_at).getTime() - bucketStartMs) / (7 * 86400000));
    if (createdIdx >= 0 && createdIdx < CHART_WEEKS) {
      createdByWeek[createdIdx] = (createdByWeek[createdIdx] ?? 0) + 1;
    }
    if (row.completed_at) {
      const completedIdx = Math.floor((new Date(row.completed_at).getTime() - bucketStartMs) / (7 * 86400000));
      if (completedIdx >= 0 && completedIdx < CHART_WEEKS) {
        completedByWeek[completedIdx] = (completedByWeek[completedIdx] ?? 0) + 1;
      }
    }
  }
  const chartMax = Math.max(1, ...createdByWeek, ...completedByWeek);
  const chartLabels = Array.from({ length: CHART_WEEKS }, (_, i) =>
    new Date(bucketStartMs + i * 7 * 86400000).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
    }),
  );
  const toPoints = (values: number[]) =>
    values
      .map((value, i) => {
        const x = 36 + i * ((560 - 46) / (CHART_WEEKS - 1));
        const y = 150 - (value / chartMax) * 128;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  // Department distribution (active staff per department)
  const deptNameById = new Map((departmentsResult.data ?? []).map((d) => [d.id, d.name] as const));
  const deptCounts = new Map<string, number>();
  for (const row of deptMembersResult.data ?? []) {
    if (row.department_id) deptCounts.set(row.department_id, (deptCounts.get(row.department_id) ?? 0) + 1);
  }
  const deptShares = [...deptCounts.entries()]
    .map(([id, count]) => ({ name: deptNameById.get(id) ?? 'Unknown', count }))
    .sort((a, b) => b.count - a.count);
  const deptTotal = deptShares.reduce((sum, d) => sum + d.count, 0);
  const donutSlices = deptShares.slice(0, 5);
  if (deptShares.length > 5) {
    donutSlices.push({
      name: 'Others',
      count: deptShares.slice(5).reduce((sum, d) => sum + d.count, 0),
    });
  }
  const CIRCUMFERENCE = 2 * Math.PI * 62;

  const counts = {
    staff: staffCount.count ?? 0,
    staffNew: staffNewResult.count ?? 0,
    departments: departmentCount.count ?? 0,
    openTasks: openTaskCount.count ?? 0,
    tasksNew: tasksNewResult.count ?? 0,
    inventoryTotal: inventoryTotalResult.count ?? 0,
    overdueTasks: overdueTaskCount.count ?? 0,
    lowStock: lowStockCount,
    openMaintenance: openMaintenanceCount.count ?? 0,
    upcomingEvents: upcomingEventCount.count ?? 0,
  };
  const dbOk = !staffCount.error && !departmentCount.error;

  const canCreateTask = hasPermission(profile, 'task.create');
  const canManageStaff = hasPermission(profile, 'staff.create');
  const canSeeInventory = hasPermission(profile, 'inventory.view');
  const canSeeReports = hasPermission(profile, 'report.view');

  const completedTasks = completedTasksResult.count ?? 0;

  const recentTasks = (recentTasksResult.data ?? []) as unknown as (Task & {
    creator: Pick<Profile, 'first_name' | 'last_name' | 'avatar_url'> | null;
  })[];

  const myTasks = (myTasksResult.data ?? []) as unknown as {
    task: Task | null;
  }[];

  const upcomingEvents = upcomingEventsResult.data ?? [];
  const latestNews = (newsResult.data ?? [])[0] ?? null;

  const quickActions = [
    canCreateTask && { href: '/tasks?new=1', icon: CheckCircle2, tile: 'bg-blue-600', label: 'Add Task' },
    canManageStaff && { href: '/staff?new=1', icon: Users, tile: 'bg-cricket-600', label: 'Add Staff' },
    canSeeInventory && { href: '/inventory', icon: Package, tile: 'bg-purple-600', label: 'Update Inventory' },
    canSeeReports && { href: '/reports', icon: BarChart3, tile: 'bg-amber-500', label: 'View Reports' },
  ].filter(Boolean) as { href: string; icon: typeof Users; tile: string; label: string }[];

  const facilityLabel =
    facilitiesPct === null ? '—' : facilitiesPct >= 90 ? 'Excellent' : facilitiesPct >= 70 ? 'Good' : 'Needs attention';

  const stats: {
    label: string;
    value: string;
    href: string;
    icon: typeof Users;
    tile: string;
    linkLabel: string;
    chip?: { text: string; className: string };
    subtext?: { text: string; className: string };
  }[] = [
    {
      label: 'Total Staff',
      value: String(counts.staff),
      href: '/staff',
      icon: Users,
      tile: 'bg-blue-600',
      linkLabel: 'View Staff',
      chip:
        counts.staffNew > 0
          ? { text: `+${counts.staffNew} new`, className: 'text-cricket-600' }
          : undefined,
    },
    {
      label: 'Pending Tasks',
      value: String(counts.openTasks),
      href: '/tasks',
      icon: ListChecks,
      tile: 'bg-cricket-600',
      linkLabel: 'View Tasks',
      chip:
        counts.tasksNew > 0
          ? { text: `+${counts.tasksNew} this week`, className: 'text-amber-600' }
          : undefined,
    },
    {
      label: 'Inventory Items',
      value: String(counts.inventoryTotal),
      href: '/inventory',
      icon: Package,
      tile: 'bg-purple-600',
      linkLabel: 'View Inventory',
      subtext:
        counts.inventoryTotal === 0
          ? { text: 'No items yet', className: 'text-muted-foreground' }
          : counts.lowStock > 0
            ? { text: `${counts.lowStock} low stock`, className: 'text-destructive' }
            : { text: 'All items in stock', className: 'text-cricket-600' },
    },
    {
      label: 'Stadium Status',
      value: facilityLabel,
      href: '/facilities',
      icon: Landmark,
      tile: 'bg-teal-600',
      linkLabel: 'View Facilities',
      subtext:
        facilitiesPct !== null
          ? { text: `${facilitiesPct}% operational`, className: 'text-muted-foreground' }
          : { text: 'No facilities yet', className: 'text-muted-foreground' },
    },
  ];

  const todayLabel = new Date().toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return (
    <div className="space-y-6">
      {/* Hero banner */}
      <section className="relative h-48 overflow-hidden rounded-2xl shadow-sm sm:h-56">
        <Image
          src="/images/hero-stadium.jpg"
          alt="Gahanga Cricket Stadium pavilion and outfield"
          fill
          preload
          fetchPriority="high"
          sizes="(min-width: 1024px) 80vw, 100vw"
          className="object-cover"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-primary-950/80 via-primary-950/45 to-transparent"
        />
        <div className="absolute right-4 top-4 hidden items-center gap-2 rounded-full bg-primary-950/50 px-3 py-1.5 text-xs font-medium text-white backdrop-blur sm:flex">
          <CalendarDays className="h-3.5 w-3.5" aria-hidden />
          {todayLabel}
        </div>
        <div className="absolute inset-x-0 bottom-0 p-5 text-white sm:p-7">
          <h1 className="text-2xl font-bold sm:text-3xl">
            Welcome Back, {profile.first_name}! <span aria-hidden="true">👋</span>
          </h1>
          <p className="mt-1 text-sm text-primary-100">
            {ORGANISATION_NAME} · <span className="italic">{ORGANISATION_TAGLINE}</span>
          </p>
          <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-cricket-600/90 px-3 py-1 text-xs font-medium backdrop-blur">
            <MapPin className="h-3.5 w-3.5" aria-hidden />
            {ORGANISATION_LOCATION} — Kigali
          </p>
        </div>
      </section>

      {/* Stat tiles */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Link
              key={stat.label}
              href={stat.href}
              className="focus-ring group rounded-2xl border border-border bg-surface p-5 shadow-sm transition-shadow hover:shadow-md"
            >
              <div className="flex items-start gap-4">
                <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-white ${stat.tile}`}>
                  <Icon className="h-6 w-6" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-muted-foreground">{stat.label}</span>
                  <span className="mt-0.5 flex items-baseline gap-2">
                    <span className="text-2xl font-bold tabular-nums text-foreground">{stat.value}</span>
                    {stat.chip && (
                      <span className={`flex items-center gap-0.5 text-xs font-semibold ${stat.chip.className}`}>
                        <TrendingUp className="h-3.5 w-3.5" aria-hidden />
                        {stat.chip.text}
                      </span>
                    )}
                  </span>
                  {stat.subtext && (
                    <span className={`mt-0.5 block text-xs ${stat.subtext.className}`}>{stat.subtext.text}</span>
                  )}
                </span>
              </div>
              <span className="mt-3 flex items-center justify-end gap-1 text-xs font-medium text-primary group-hover:underline">
                {stat.linkLabel} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </span>
            </Link>
          );
        })}
      </div>

      {/* At-a-glance strip */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm shadow-sm">
        <span className="flex items-center gap-1.5">
          <AlertTriangle className={`h-4 w-4 ${counts.overdueTasks > 0 ? 'text-destructive' : 'text-muted-foreground'}`} aria-hidden />
          <Link href="/tasks?overdue=true" className="focus-ring rounded hover:underline">
            {counts.overdueTasks} overdue task{counts.overdueTasks === 1 ? '' : 's'}
          </Link>
        </span>
        <span className="flex items-center gap-1.5">
          <Wrench className="h-4 w-4 text-muted-foreground" aria-hidden />
          <Link href="/maintenance" className="focus-ring rounded hover:underline">
            {counts.openMaintenance} open maintenance request{counts.openMaintenance === 1 ? '' : 's'}
          </Link>
        </span>
        <span className="flex items-center gap-1.5">
          <CalendarDays className="h-4 w-4 text-muted-foreground" aria-hidden />
          <Link href="/events" className="focus-ring rounded hover:underline">
            {counts.upcomingEvents} upcoming event{counts.upcomingEvents === 1 ? '' : 's'}
          </Link>
        </span>
        <span className="flex items-center gap-1.5">
          <CheckCircle2 className="h-4 w-4 text-cricket-600" aria-hidden />
          {completedTasks} completed tasks
        </span>
        <span className="ml-auto flex gap-3">
          {canCreateTask && (
            <Link href="/tasks?new=1">
              <Button size="sm"><ListChecks className="h-4 w-4" aria-hidden /> New task</Button>
            </Link>
          )}
          {canManageStaff && (
            <Link href="/staff?new=1">
              <Button size="sm" variant="outline">Add staff member</Button>
            </Link>
          )}
        </span>
      </div>

      {/* Chart + activities + events */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-6">
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <CardTitle className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-primary" aria-hidden /> Operations Overview
            </CardTitle>
            <div className="flex items-center gap-3">
              <span className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:flex">
                <span className="h-2.5 w-2.5 rounded-full bg-blue-600" aria-hidden /> Tasks created
              </span>
              <span className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:flex">
                <span className="h-2.5 w-2.5 rounded-full bg-cricket-600" aria-hidden /> Tasks completed
              </span>
              <span className="rounded-full border border-border bg-muted/60 px-2.5 py-1 text-xs text-muted-foreground">
                Last {CHART_WEEKS} weeks
              </span>
            </div>
          </CardHeader>
          <CardContent>
            {(chartResult.data ?? []).length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No task activity in the last {CHART_WEEKS} weeks.
              </p>
            ) : (
              <>
                <svg viewBox="0 0 560 200" className="w-full text-muted-foreground" role="img" aria-label="Tasks created and completed per week, last 6 weeks">
                  {[0, 1, 2, 3].map((step) => {
                    const y = 22 + step * 42.6;
                    return (
                      <g key={step}>
                        <line x1="36" x2="550" y1={y} y2={y} stroke="currentColor" strokeOpacity="0.15" />
                        <text x="30" y={y + 3} textAnchor="end" fontSize="10" fill="currentColor">
                          {Math.round(chartMax * (1 - step / 3))}
                        </text>
                      </g>
                    );
                  })}
                  <polygon points={`36,150 ${toPoints(createdByWeek)} 550,150`} fill="#2563EB" opacity="0.08" />
                  <polygon points={`36,150 ${toPoints(completedByWeek)} 550,150`} fill="#16A34A" opacity="0.08" />
                  <polyline points={toPoints(createdByWeek)} fill="none" stroke="#2563EB" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
                  <polyline points={toPoints(completedByWeek)} fill="none" stroke="#16A34A" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
                  {createdByWeek.map((value, i) => {
                    const x = 36 + i * ((560 - 46) / (CHART_WEEKS - 1));
                    const yCreated = 150 - (value / chartMax) * 128;
                    const yCompleted = 150 - ((completedByWeek[i] ?? 0) / chartMax) * 128;
                    return (
                      <g key={i}>
                        <circle cx={x} cy={yCreated} r="3.5" fill="#2563EB" stroke="white" strokeWidth="1.5" />
                        <circle cx={x} cy={yCompleted} r="3.5" fill="#16A34A" stroke="white" strokeWidth="1.5" />
                        <text x={x} y="172" textAnchor="middle" fontSize="10" fill="currentColor">
                          {chartLabels[i]}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>Recent Activities</CardTitle>
            <Link href="/tasks" className="focus-ring flex items-center gap-1 rounded text-sm text-primary hover:underline">
              View All <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </CardHeader>
          <CardContent>
            {recentTasks.length === 0 ? (
              <p className="text-sm text-muted-foreground">No tasks yet.</p>
            ) : (
              <ul className="space-y-4">
                {recentTasks.slice(0, 4).map((task) => {
                  const style = ACTIVITY_STYLE[task.status] ?? { icon: ListChecks, tile: 'bg-primary' };
                  const Icon = style.icon;
                  return (
                    <li key={task.id} className="flex items-start gap-3">
                      <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white ${style.tile}`}>
                        <Icon className="h-4 w-4" aria-hidden />
                      </span>
                      <span className="min-w-0">
                        <Link href={`/tasks/${task.id}`} className="focus-ring block truncate rounded text-sm font-medium hover:text-primary">
                          {task.title}
                        </Link>
                        <span className="block text-xs text-muted-foreground">
                          {formatRelativeTime(task.created_at)}
                          {task.creator ? ` · By ${task.creator.first_name} ${task.creator.last_name}` : ''}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <div className="space-y-6 lg:col-span-3">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-primary" aria-hidden /> Upcoming Events
            </CardTitle>
            <Link href="/events" className="focus-ring flex items-center gap-1 rounded text-sm text-primary hover:underline">
              View All <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </CardHeader>
          <CardContent>
            {upcomingEvents.length === 0 ? (
              <p className="text-sm text-muted-foreground">No upcoming events.</p>
            ) : (
              <ul className="space-y-4">
                {upcomingEvents.map((event, index) => {
                  const start = new Date(event.start_date);
                  return (
                    <li key={event.id} className="flex items-start gap-3">
                      <span className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg bg-primary-50 text-primary dark:bg-primary-900">
                        <span className="text-base font-bold leading-none">{start.getDate()}</span>
                        <span className="text-[10px] font-medium uppercase leading-none">
                          {start.toLocaleDateString('en-GB', { month: 'short' })}
                        </span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <Link href="/events" className="focus-ring block truncate rounded text-sm font-medium hover:text-primary">
                          {event.title}
                        </Link>
                        <span className="block text-xs text-muted-foreground">
                          {formatDate(event.start_date)}
                          {event.end_date ? ` – ${formatDate(event.end_date)}` : ''}
                        </span>
                        {event.location && (
                          <span className="block truncate text-xs text-muted-foreground">{event.location}</span>
                        )}
                      </span>
                      {index === 0 && (
                        <span className="shrink-0 rounded-full bg-cricket-50 px-2 py-0.5 text-[11px] font-medium text-cricket-700 dark:bg-cricket-950 dark:text-cricket-300">
                          Upcoming
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Promo card (template right column) */}
        <Link
          href="/"
          className="focus-ring group relative block h-44 overflow-hidden rounded-2xl shadow-sm"
        >
          <Image
            src="/images/promo-pavilion.jpg"
            alt=""
            fill
            sizes="(min-width: 1024px) 25vw, 100vw"
            className="object-cover transition-transform duration-500 group-hover:scale-105"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-primary-950/85 via-primary-950/30 to-transparent"
          />
          <div className="absolute inset-x-0 bottom-0 p-4 text-white">
            <RcaLogo tone="onDark" markClassName="h-6" />
            <p className="mt-2 text-lg font-extrabold italic leading-tight">Play. Develop. Excel.</p>
            <span className="mt-3 inline-block rounded-full bg-cricket-600 px-4 py-1.5 text-sm font-semibold">
              About RCA →
            </span>
          </div>
        </Link>
        </div>
      </div>

      {/* Distribution + top tasks + news */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-4">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>Department Distribution</CardTitle>
            <Link href="/departments" className="focus-ring flex items-center gap-1 rounded text-sm text-primary hover:underline">
              View Details <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </CardHeader>
          <CardContent>
            {deptTotal === 0 ? (
              <p className="py-6 text-sm text-muted-foreground">No department memberships yet.</p>
            ) : (
              <div className="flex flex-wrap items-center gap-6">
                <div className="relative shrink-0">
                  <svg viewBox="0 0 160 160" className="h-36 w-36 -rotate-90" role="img" aria-label="Staff distribution by department">
                  <circle cx="80" cy="80" r="62" fill="none" stroke="currentColor" strokeOpacity="0.12" strokeWidth="16" />
                  {donutSlices.map((slice, i) => {
                    const length = (slice.count / deptTotal) * CIRCUMFERENCE;
                    const offset = -donutSlices.slice(0, i).reduce((sum, s) => sum + (s.count / deptTotal) * CIRCUMFERENCE, 0);
                    return (
                      <circle
                        key={slice.name}
                        cx="80"
                        cy="80"
                        r="62"
                        fill="none"
                        stroke={DONUT_COLORS[i % DONUT_COLORS.length]}
                        strokeWidth="16"
                        strokeDasharray={`${Math.max(0, length - 2)} ${CIRCUMFERENCE}`}
                        strokeDashoffset={offset}
                      />
                    );
                  })}
                </svg>
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-center" aria-hidden="true">
                  <span>
                    <span className="block text-2xl font-bold">{counts.departments}</span>
                    <span className="block text-xs text-muted-foreground">Departments</span>
                  </span>
                </div>
                </div>
                <ul className="min-w-40 flex-1 space-y-2 text-sm">
                  {donutSlices.map((slice, i) => (
                    <li key={slice.name} className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: DONUT_COLORS[i % DONUT_COLORS.length] }} aria-hidden />
                      <span className="truncate">{slice.name}</span>
                      <span className="ml-auto font-medium tabular-nums">
                        {Math.round((slice.count / deptTotal) * 100)}%
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Top Tasks</CardTitle>
              <CardDescription>Assigned to you</CardDescription>
            </div>
            <Link href="/tasks" className="focus-ring flex items-center gap-1 rounded text-sm text-primary hover:underline">
              View All <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </CardHeader>
          <CardContent>
            {myTasks.length === 0 ? (
              <EmptyState
                title="No tasks assigned to you"
                description="When a manager assigns you work, it will appear here."
              />
            ) : (
              <ul className="divide-y divide-border">
                {myTasks
                  .filter((row) => row.task)
                  .map(({ task }) => {
                    const overdue = isOverdue(task!.status, task!.due_date);
                    return (
                      <li key={task!.id}>
                        <Link
                          href={`/tasks/${task!.id}`}
                          className="focus-ring flex items-center gap-3 rounded px-2 py-3 transition-colors hover:bg-surface-raised"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{task!.title}</span>
                            <span className="block text-xs text-muted-foreground">
                              {task!.due_date ? `Due ${formatDate(task!.due_date)}` : 'No due date'}
                            </span>
                          </span>
                          {overdue && <span className="text-xs font-medium text-destructive">Overdue</span>}
                          <TaskPriorityBadge priority={task!.priority} />
                        </Link>
                      </li>
                    );
                  })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>Latest News</CardTitle>
            <Link href="/announcements" className="focus-ring flex items-center gap-1 rounded text-sm text-primary hover:underline">
              View All <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </CardHeader>
          <CardContent>
            {!latestNews ? (
              <p className="text-sm text-muted-foreground">No announcements yet.</p>
            ) : (
              <Link href="/announcements" className="focus-ring group flex gap-3 rounded-lg">
                <span className="relative h-24 w-24 shrink-0 overflow-hidden rounded-lg">
                  <Image
                    src="/images/news-training.jpg"
                    alt=""
                    fill
                    sizes="96px"
                    className="object-cover transition-transform group-hover:scale-105"
                  />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold leading-snug group-hover:text-primary">
                    {latestNews.title}
                  </span>
                  <span className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                    <CalendarDays className="h-3.5 w-3.5" aria-hidden />
                    {formatDate(latestNews.published_at ?? latestNews.created_at)}
                  </span>
                  <span className="mt-1 line-clamp-2 block text-xs leading-relaxed text-muted-foreground">
                    {latestNews.body}
                  </span>
                </span>
              </Link>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Quick actions */}
      {quickActions.length > 0 && (
        <Card className="overflow-hidden">
          <div className="flex items-center gap-2 bg-primary-900 px-4 py-3 text-sm font-semibold text-white">
            <Zap className="h-4 w-4 text-amber-400" aria-hidden /> Quick Actions
          </div>
          <CardContent className="grid grid-cols-2 gap-3 pt-4 lg:grid-cols-4">
            {quickActions.map((action) => {
              const Icon = action.icon;
              return (
                <Link
                  key={action.label}
                  href={action.href}
                  className="focus-ring flex items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-medium shadow-sm transition-shadow hover:shadow-md"
                >
                  <span className={`flex h-9 w-9 items-center justify-center rounded-lg text-white ${action.tile}`}>
                    <Icon className="h-4 w-4" aria-hidden />
                  </span>
                  {action.label}
                </Link>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* Status strip */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border pt-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <ShieldCheck className={`h-4 w-4 ${dbOk ? 'text-cricket-600' : 'text-destructive'}`} aria-hidden />
          <span className="font-medium text-foreground">System Status:</span>
          {dbOk ? 'All Systems Operational' : 'Degraded — some data may be unavailable'}
        </span>
        <span className="flex items-center gap-1.5">
          <Database className="h-4 w-4" aria-hidden />
          Database: {dbOk ? 'Connected' : 'Unreachable'}
        </span>
        <span className="ml-auto">Version v0.1.0</span>
      </div>

    </div>
  );
}
