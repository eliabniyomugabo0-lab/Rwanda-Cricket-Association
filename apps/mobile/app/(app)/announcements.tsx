import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Card, Text } from 'react-native-paper';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/states';
import { getSupabase } from '@/lib/supabase';
import { layout, type RcaColors } from '@/lib/theme';
import { useRcaTheme } from '@/lib/theme-context';
import { ANNOUNCEMENT_AUDIENCE_LABELS, formatRelativeTime } from '@rca/shared';
import type { AnnouncementAudience } from '@rca/types';

/**
 * Announcements (FR-07) — published news for the caller's audience. The
 * database filters visibility through RLS; the notification fan-out to
 * recipients is performed by a trigger, never by client code.
 */

interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  audience: string;
  published_at: string;
  publisher: { first_name: string; last_name: string } | null;
}

async function loadAnnouncements(): Promise<AnnouncementRow[]> {
  const { data, error } = await getSupabase()
    .from('announcements')
    .select(
      'id, title, body, audience, published_at, publisher:profiles(first_name, last_name)',
    )
    .order('published_at', { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as AnnouncementRow[];
}

export default function AnnouncementsScreen() {
  const { colors } = useRcaTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const query = useQuery({ queryKey: ['announcements'], queryFn: loadAnnouncements });

  if (query.isLoading) return <ListSkeleton rows={4} />;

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

  const announcements = query.data ?? [];

  return (
    <ScrollView contentContainerStyle={styles.content}>
      {announcements.length === 0 ? (
        <EmptyState
          title="No announcements"
          description="News published by the association will appear here."
        />
      ) : (
        announcements.map((item) => (
          <Card key={item.id} style={styles.card}>
            <Card.Content style={styles.body}>
              <View style={styles.headerRow}>
                <Text variant="labelSmall" style={styles.audience}>
                  {ANNOUNCEMENT_AUDIENCE_LABELS[item.audience as AnnouncementAudience] ??
                    item.audience}
                </Text>
                <Text variant="labelSmall" style={styles.time}>
                  {formatRelativeTime(item.published_at)}
                </Text>
              </View>
              <Text variant="titleMedium" style={styles.title}>
                {item.title}
              </Text>
              <Text variant="bodyMedium" style={styles.text}>
                {item.body}
              </Text>
              {item.publisher && (
                <Text variant="labelSmall" style={styles.time}>
                  {item.publisher.first_name} {item.publisher.last_name}
                </Text>
              )}
            </Card.Content>
          </Card>
        ))
      )}
    </ScrollView>
  );
}

const createStyles = (colors: RcaColors) =>
  StyleSheet.create({
  content: { padding: layout.pagePadding, gap: layout.spacing[3], paddingBottom: layout.spacing[8] },
  statePad: { padding: layout.pagePadding },
  card: { backgroundColor: colors.surface, borderRadius: layout.radius.lg },
  body: { gap: layout.spacing[2] },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  audience: { color: colors.primary, textTransform: 'uppercase', letterSpacing: 0.5 },
  time: { color: colors.textMuted },
  title: { color: colors.text, fontWeight: '700' },
  text: { color: colors.text },
});
