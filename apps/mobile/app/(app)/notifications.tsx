import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState, useMemo } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { Button, Chip, Text } from 'react-native-paper';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/states';
import { getSupabase } from '@/lib/supabase';
import { layout, type RcaColors } from '@/lib/theme';
import { useRcaTheme } from '@/lib/theme-context';
import { NOTIFICATION_TYPE_LABELS, formatRelativeTime } from '@rca/shared';
import type { NotificationType } from '@rca/types';

/**
 * Notifications (FR-07) — strictly the caller's own rows; RLS scopes every
 * read and write to `auth.uid()` regardless of what this screen requests.
 */

interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

async function loadNotifications(): Promise<NotificationRow[]> {
  const { data, error } = await getSupabase()
    .from('notifications')
    .select('id, type, title, body, link, read_at, created_at')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return (data ?? []) as NotificationRow[];
}

export default function NotificationsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const { colors } = useRcaTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const query = useQuery({
    queryKey: ['notifications'],
    queryFn: loadNotifications,
  });

  const rows = (query.data ?? []).filter((row) => !unreadOnly || !row.read_at);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['notifications'] });

  async function markRead(row: NotificationRow) {
    if (row.read_at) return;
    const { error } = await getSupabase()
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('id', row.id);
    if (!error) void invalidate();
  }

  async function markAllRead() {
    const { error } = await getSupabase()
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .is('read_at', null);
    if (!error) void invalidate();
  }

  /** Follow in-app links the mobile app can render; ignore web-only paths. */
  function open(row: NotificationRow) {
    void markRead(row);
    const match = row.link?.match(/^\/tasks\/([0-9a-f-]{36})/i);
    if (match?.[1]) router.push(`/(app)/tasks/${match[1]}`);
  }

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

  const unreadCount = (query.data ?? []).filter((row) => !row.read_at).length;

  return (
    <View style={styles.flex}>
      <View style={styles.controls}>
        <Chip
          selected={unreadOnly}
          onPress={() => setUnreadOnly((value) => !value)}
          style={styles.chip}
          selectedColor={colors.primary}
          showSelectedCheck={false}
        >
          Unread only{unreadCount > 0 ? ` (${unreadCount})` : ''}
        </Chip>
        <View style={styles.spacer} />
        <Button
          mode="text"
          compact
          onPress={() => void markAllRead()}
          disabled={unreadCount === 0}
          textColor={colors.primary}
        >
          Mark all read
        </Button>
      </View>

      <FlatList
        data={rows}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />
        }
        ListEmptyComponent={
          <EmptyState
            title={unreadOnly ? 'No unread notifications' : 'No notifications yet'}
            description="Assignments, status changes and announcements will appear here."
          />
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => void open(item)}
            accessibilityRole="button"
            style={[styles.row, !item.read_at && styles.rowUnread]}
          >
            <View style={styles.rowHeader}>
              <Text variant="labelSmall" style={styles.type}>
                {NOTIFICATION_TYPE_LABELS[item.type as NotificationType] ?? item.type}
              </Text>
              <Text variant="labelSmall" style={styles.time}>
                {formatRelativeTime(item.created_at)}
              </Text>
            </View>
            <Text variant="titleSmall" style={styles.title}>
              {item.title}
            </Text>
            {item.body && (
              <Text variant="bodySmall" numberOfLines={3} style={styles.body}>
                {item.body}
              </Text>
            )}
          </Pressable>
        )}
      />
    </View>
  );
}

const createStyles = (colors: RcaColors) =>
  StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  statePad: { padding: layout.pagePadding },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: layout.pagePadding,
    paddingVertical: layout.spacing[3],
    gap: layout.spacing[2],
  },
  spacer: { flex: 1 },
  chip: { backgroundColor: colors.muted },
  list: {
    paddingHorizontal: layout.pagePadding,
    paddingBottom: layout.spacing[6],
    gap: layout.spacing[2],
    flexGrow: 1,
  },
  row: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: layout.radius.lg,
    padding: layout.spacing[3],
    gap: 2,
  },
  rowUnread: { borderLeftWidth: 3, borderLeftColor: colors.primary },
  rowHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  type: { color: colors.primary, textTransform: 'uppercase', letterSpacing: 0.5 },
  time: { color: colors.textMuted },
  title: { color: colors.text, fontWeight: '600' },
  body: { color: colors.textMuted },
});
