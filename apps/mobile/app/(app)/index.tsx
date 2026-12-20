import { useQuery } from '@tanstack/react-query';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Link } from 'expo-router';
import { useMemo } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Card, Text } from 'react-native-paper';
import { TaskPriorityBadge, TaskStatusBadge } from '@/components/status-badge';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/states';
import { useAuth } from '@/lib/auth';
import { getSupabase } from '@/lib/supabase';
import { layout, type RcaColors } from '@/lib/theme';
import { useRcaTheme } from '@/lib/theme-context';
import { OPEN_TASK_STATUSES, ROLE_LABELS, formatDate, formatRelativeTime, getInitials } from '@rca/shared';
import type { SystemRole } from '@rca/types';

/** Home — the association at a glance for the signed-in member (FR-08). */

interface OpenTask {
  id: string;
  reference: string;
  title: string;
  status: string;
  priority: string;
  due_date: string | null;
}

interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  published_at: string;
}

interface HomeData {
  openTaskCount: number;
  unreadCount: number;
  inventoryCount: number;
  nextTask: OpenTask | null;
  announcements: AnnouncementRow[];
}

/**
 * Four bounded queries. `!inner` lets us filter tasks by status through the
 * assignment join so counts reflect *my* work only; the next-due task is
 * chosen client-side from a capped read to avoid ordering on embedded
 * columns, which PostgREST does not support reliably.
 */
async function loadHome(userId: string): Promise<HomeData> {
  const supabase = getSupabase();

  const [openCountResult, unreadResult, assignmentsResult, announcementsResult, inventoryResult] = await Promise.all([
    supabase
      .from('task_assignments')
      .select('tasks!inner(id)', { count: 'exact', head: true })
      .eq('profile_id', userId)
      .in('tasks.status', [...OPEN_TASK_STATUSES]),
    supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .is('read_at', null),
    supabase
      .from('task_assignments')
      .select('tasks!inner(id, reference, title, status, priority, due_date)')
      .eq('profile_id', userId)
      .in('tasks.status', [...OPEN_TASK_STATUSES])
      .limit(100),
    supabase
      .from('announcements')
      .select('id, title, body, published_at')
      .order('published_at', { ascending: false })
      .limit(3),
    supabase
      .from('inventory_items')
      .select('id', { count: 'exact', head: true })
      .eq('is_active', true),
  ]);

  const firstError =
    openCountResult.error ??
    unreadResult.error ??
    assignmentsResult.error ??
    announcementsResult.error ??
    inventoryResult.error;
  if (firstError) throw new Error(firstError.message);

  // `tasks!inner` embeds a single object at runtime, but supabase-js types
  // embedded resources as arrays — normalise both shapes instead of casting.
  const openTasks = (assignmentsResult.data ?? [])
    .map((row) => {
      const embedded: unknown = row.tasks;
      return (Array.isArray(embedded) ? (embedded[0] ?? null) : embedded) as OpenTask | null;
    })
    .filter((task): task is OpenTask => task !== null);

  const withDueDate = openTasks
    .filter((task) => task.due_date)
    .sort((a, b) => (a.due_date! < b.due_date! ? -1 : 1));

  return {
    openTaskCount: openCountResult.count ?? openTasks.length,
    unreadCount: unreadResult.count ?? 0,
    inventoryCount: inventoryResult.count ?? 0,
    nextTask: withDueDate[0] ?? null,
    announcements: (announcementsResult.data ?? []) as AnnouncementRow[],
  };
}

export default function HomeScreen() {
  const { profile } = useAuth();
  const { colors } = useRcaTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const userId = profile?.id ?? '';

  const query = useQuery({
    queryKey: ['home', userId],
    queryFn: () => loadHome(userId),
    enabled: !!userId,
  });

  if (query.isLoading) return <ListSkeleton />;

  if (query.isError) {
    return (
      <View style={styles.statePad}>
        <ErrorState
          description={query.error instanceof Error ? query.error.message : undefined}
          onRetry={() => void query.refetch()}
        />
      </View>
    );
  }

  const data = query.data;

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.heroBanner}>
        <Image
          source={require('../../assets/images/hero-stadium.jpg')}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
        />
        <View style={styles.heroOverlay}>
          <View style={styles.heroRow}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>
                {getInitials(profile?.first_name ?? '', profile?.last_name ?? '')}
              </Text>
            </View>
            <View>
              <Text variant="titleMedium" style={styles.heroTitle}>
                Hello, {profile?.first_name ?? ''}!
              </Text>
              <Text variant="bodySmall" style={styles.heroText}>
                {profile ? ROLE_LABELS[profile.role as SystemRole] : 'Gahanga Cricket Stadium'}
              </Text>
            </View>
          </View>
        </View>
      </View>

      {/* Quick tiles */}
      <View style={styles.tileGrid}>
        <Link href="/(app)/tasks" asChild>
          <Pressable style={styles.tile} accessibilityRole="button">
            <View style={styles.tileIcon}>
              <MaterialCommunityIcons name="clipboard-check-outline" size={22} color={colors.primary} />
            </View>
            <Text variant="labelLarge" style={styles.tileLabel}>My Tasks</Text>
            <Text variant="titleLarge" style={styles.tileValue}>{data?.openTaskCount ?? 0}</Text>
          </Pressable>
        </Link>
        <Link href="/(app)/inventory" asChild>
          <Pressable style={styles.tile} accessibilityRole="button">
            <View style={styles.tileIcon}>
              <MaterialCommunityIcons name="package-variant-closed" size={22} color={colors.secondary} />
            </View>
            <Text variant="labelLarge" style={styles.tileLabel}>Inventory</Text>
            <Text variant="titleLarge" style={styles.tileValue}>{data?.inventoryCount ?? 0}</Text>
          </Pressable>
        </Link>
        <Link href="/(app)/notifications" asChild>
          <Pressable style={styles.tile} accessibilityRole="button">
            <View style={styles.tileIcon}>
              <MaterialCommunityIcons name="bell-outline" size={22} color={colors.danger} />
            </View>
            <Text variant="labelLarge" style={styles.tileLabel}>Alerts</Text>
            <Text variant="titleLarge" style={[styles.tileValue, (data?.unreadCount ?? 0) > 0 && styles.tileAlert]}>
              {data?.unreadCount ?? 0}
            </Text>
          </Pressable>
        </Link>
        <Link href="/(app)/profile" asChild>
          <Pressable style={styles.tile} accessibilityRole="button">
            <View style={styles.tileIcon}>
              <MaterialCommunityIcons name="account-circle-outline" size={22} color={colors.info} />
            </View>
            <Text variant="labelLarge" style={styles.tileLabel}>Profile</Text>
            <Text variant="titleMedium" style={styles.tileValue} numberOfLines={1}>{profile?.first_name ?? 'Account'}</Text>
          </Pressable>
        </Link>
      </View>

      {/* Next due task */}
      <Card style={styles.card}>
        <Card.Title
          title="Next Task"
          titleVariant="titleMedium"
          right={() => (
            <Link href="/(app)/tasks" asChild>
              <Text variant="labelMedium" style={styles.link} accessibilityRole="link">
                See all
              </Text>
            </Link>
          )}
        />
        <Card.Content>
          {data?.nextTask ? (
            <Link href={`/(app)/tasks/${data.nextTask.id}`} asChild>
              <Pressable style={styles.nextTask} accessibilityRole="button">
                <View style={styles.rowBetween}>
                  <Text variant="labelSmall" style={styles.reference}>
                    {data.nextTask.reference}
                  </Text>
                  <TaskPriorityBadge priority={data.nextTask.priority} />
                </View>
                <Text variant="titleSmall" numberOfLines={2} style={styles.taskTitle}>
                  {data.nextTask.title}
                </Text>
                <View style={styles.rowBetween}>
                  <TaskStatusBadge status={data.nextTask.status} />
                  <Text variant="labelSmall" style={styles.due}>
                    Due {formatDate(data.nextTask.due_date)}
                  </Text>
                </View>
                <View style={styles.viewDetails}>
                  <Text variant="labelLarge" style={styles.viewDetailsText}>
                    View Details
                  </Text>
                </View>
              </Pressable>
            </Link>
          ) : (
            <EmptyState
              title="Nothing due right now"
              description="Tasks assigned to you with a due date will appear here."
            />
          )}
        </Card.Content>
      </Card>

      {/* Announcements */}
      <Card style={styles.card}>
        <Card.Title
          title="Latest News"
          titleVariant="titleMedium"
          right={() => (
            <Link href="/(app)/announcements" asChild>
              <Text variant="labelMedium" style={styles.link} accessibilityRole="link">
                See all
              </Text>
            </Link>
          )}
        />
        <Card.Content>
          {(data?.announcements.length ?? 0) === 0 ? (
            <EmptyState title="No announcements yet" />
          ) : (
            data?.announcements.map((item) => (
              <View key={item.id} style={styles.announcement}>
                <Text variant="titleSmall" numberOfLines={1}>
                  {item.title}
                </Text>
                <Text variant="bodySmall" numberOfLines={2} style={styles.muted}>
                  {item.body}
                </Text>
                <Text variant="labelSmall" style={styles.timestamp}>
                  {formatRelativeTime(item.published_at)}
                </Text>
              </View>
            ))
          )}
        </Card.Content>
      </Card>
    </ScrollView>
  );
}

const createStyles = (colors: RcaColors) =>
  StyleSheet.create({
  content: { padding: layout.pagePadding, gap: layout.spacing[4], paddingBottom: layout.spacing[8] },
  statePad: { padding: layout.pagePadding },
  heroBanner: {
    height: 150,
    borderRadius: layout.radius.xl,
    overflow: 'hidden',
    backgroundColor: colors.primaryDark,
  },
  heroOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: layout.spacing[4],
    backgroundColor: 'rgba(5, 11, 20, 0.45)',
  },
  heroTitle: { color: colors.white, fontWeight: '700' },
  heroText: { color: colors.white, opacity: 0.9 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: layout.spacing[3] },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: colors.white, fontWeight: '800', fontSize: 16 },
  muted: { color: colors.textMuted },
  tileGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: layout.spacing[3] },
  tile: {
    flexBasis: '47%',
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: layout.radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: layout.spacing[3],
    gap: layout.spacing[1],
  },
  tileIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.muted,
    marginBottom: layout.spacing[1],
  },
  tileLabel: { color: colors.text, fontWeight: '700' },
  tileValue: { color: colors.text, fontWeight: '800' },
  tileAlert: { color: colors.danger, fontWeight: '700' },
  card: { backgroundColor: colors.surface, borderRadius: layout.radius.lg },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  nextTask: { gap: layout.spacing[2] },
  viewDetails: {
    backgroundColor: colors.primary,
    borderRadius: layout.radius.md,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: layout.spacing[2],
  },
  viewDetailsText: { color: colors.white, fontWeight: '700' },
  reference: { color: colors.textMuted, letterSpacing: 0.4 },
  taskTitle: { color: colors.text, fontWeight: '600' },
  due: { color: colors.textMuted },
  link: { color: colors.primary, marginRight: layout.spacing[4], marginTop: layout.spacing[4] },
  announcement: {
    gap: 2,
    paddingVertical: layout.spacing[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  timestamp: { color: colors.textMuted },
});
