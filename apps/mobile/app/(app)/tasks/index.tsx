import { useQuery } from '@tanstack/react-query';
import { Link } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { Chip, Text } from 'react-native-paper';
import { TaskPriorityBadge, TaskStatusBadge } from '@/components/status-badge';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/states';
import { getSupabase } from '@/lib/supabase';
import { layout, type RcaColors } from '@/lib/theme';
import { useRcaTheme } from '@/lib/theme-context';
import { isOverdue, formatDate } from '@rca/shared';
import { type Task, type TaskStatus } from '@rca/types';

interface TaskRow extends Task {
  creator: { first_name: string; last_name: string } | null;
}

const FILTERS: (TaskStatus | 'all')[] = ['all', 'in_progress', 'assigned', 'submitted', 'completed'];

/**
 * "My tasks" — the tasks the signed-in user is assigned to or created.
 * The RLS policy decides visibility; this screen only renders what the
 * database returns.
 */
export default function TasksScreen() {
  const [filter, setFilter] = useState<TaskStatus | 'all'>('all');
  const [refreshing, setRefreshing] = useState(false);
  const { colors } = useRcaTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const query = useQuery({
    queryKey: ['my-tasks', filter],
    queryFn: async (): Promise<TaskRow[]> => {
      const supabase = getSupabase();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return [];

      let builder = supabase
        .from('tasks')
        .select(
          `id, reference, title, status, priority, due_date, created_at, department_id,
           created_by, description, source, start_date, completed_at, updated_at,
           creator:profiles!tasks_created_by_fkey(first_name, last_name)`,
        )
        .order('created_at', { ascending: false })
        .limit(100);

      if (filter !== 'all') builder = builder.eq('status', filter);

      const { data, error } = await builder;
      if (error) throw new Error(error.message);
      return (data ?? []) as unknown as TaskRow[];
    },
  });

  const rows = useMemo(() => query.data ?? [], [query.data]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await query.refetch();
    } finally {
      setRefreshing(false);
    }
  };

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

  return (
    <View style={styles.flex}>
      <View style={styles.filterRow}>
        {FILTERS.map((value) => (
          <Chip
            key={value}
            selected={filter === value}
            onPress={() => setFilter(value)}
            style={styles.chip}
            selectedColor={colors.primary}
            showSelectedCheck={false}
          >
            {value === 'all' ? 'All' : value.replace('_', ' ')}
          </Chip>
        ))}
      </View>

      <FlatList
        data={rows}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
        ListEmptyComponent={
          <EmptyState
            title="No tasks here"
            description={
              filter === 'all'
                ? 'When a manager assigns you work, it will appear here.'
                : 'No tasks match this filter.'
            }
          />
        }
        renderItem={({ item }) => {
          const overdue = isOverdue(item.status, item.due_date);
          return (
            <Link href={`/(app)/tasks/${item.id}`} asChild>
              <Pressable style={styles.card} accessibilityRole="button">
                <View style={styles.cardHeader}>
                  <Text variant="labelSmall" style={styles.reference}>
                    {item.reference}
                  </Text>
                  <TaskPriorityBadge priority={item.priority} />
                </View>

                <Text variant="titleSmall" numberOfLines={2} style={styles.title}>
                  {item.title}
                </Text>

                <View style={styles.cardFooter}>
                  <TaskStatusBadge status={item.status} />
                  {item.due_date && (
                    <Text variant="labelSmall" style={overdue ? styles.overdue : styles.due}>
                      {overdue ? 'Overdue · ' : 'Due '}
                      {formatDate(item.due_date)}
                    </Text>
                  )}
                </View>
              </Pressable>
            </Link>
          );
        }}
      />
    </View>
  );
}

const createStyles = (colors: RcaColors) =>
  StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: layout.spacing[2],
    paddingHorizontal: layout.pagePadding,
    paddingVertical: layout.spacing[3],
  },
  chip: { backgroundColor: colors.muted },
  list: {
    paddingHorizontal: layout.pagePadding,
    paddingBottom: layout.spacing[6],
    gap: layout.spacing[3],
  },
  statePad: { padding: layout.pagePadding },
  card: {
    backgroundColor: colors.surface,
    borderRadius: layout.radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: layout.spacing[4],
    gap: layout.spacing[2],
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  reference: { color: colors.textMuted, letterSpacing: 0.4 },
  title: { color: colors.text, fontWeight: '600' },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  due: { color: colors.textMuted },
  overdue: { color: colors.danger, fontWeight: '700' },
});
