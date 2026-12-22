import { useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Chip, Divider, Modal, Portal, Text, TextInput } from 'react-native-paper';
import { TaskPriorityBadge, TaskStatusBadge } from '@/components/status-badge';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/states';
import { useAuth } from '@/lib/auth';
import { getSupabase } from '@/lib/supabase';
import { layout, type RcaColors } from '@/lib/theme';
import { useRcaTheme } from '@/lib/theme-context';
import {
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  allowedTransitions,
  canActOnTask,
  canReviewTask,
  permissionGranted,
  formatDate,
  formatRelativeTime,
  isOverdue,
} from '@rca/shared';
import type { Task, TaskStatus } from '@rca/types';

/**
 * Task detail (FR-04) — view, act on and submit a task.
 *
 * The client mirrors the state machine for UI affordances only; every write
 * is validated again by the `tasks_enforce_transition` trigger, so an illegal
 * action fails loudly at the database rather than corrupting state.
 */

interface AssigneeRow {
  profile_id: string;
  profiles: { id: string; first_name: string; last_name: string } | null;
}

interface CommentRow {
  id: string;
  body: string;
  created_at: string;
  author: { id: string; first_name: string; last_name: string } | null;
}

interface SubmissionRow {
  id: string;
  notes: string | null;
  status: string;
  created_at: string;
  submitted_by: string;
}

interface TaskDetail {
  task: Task;
  assignees: AssigneeRow[];
  comments: CommentRow[];
  submissions: SubmissionRow[];
}

/** Human labels for the transitions the mobile app exposes. */
const ACTION_LABELS: Partial<Record<TaskStatus, string>> = {
  accepted: 'Accept task',
  in_progress: 'Start work',
  submitted: 'Submit work',
  under_review: 'Review submission',
  completed: 'Approve',
  rejected: 'Reject',
  cancelled: 'Cancel task',
  draft: 'Reopen',
};

async function loadTask(id: string): Promise<TaskDetail> {
  const supabase = getSupabase();

  const [taskResult, assigneesResult, commentsResult, submissionsResult] = await Promise.all([
    supabase.from('tasks').select('*').eq('id', id).maybeSingle<Task>(),
    supabase
      .from('task_assignments')
      .select('profile_id, profiles:profiles(id, first_name, last_name)')
      .eq('task_id', id)
      .order('assigned_at', { ascending: true }),
    supabase
      .from('task_comments')
      .select('id, body, created_at, author:profiles(id, first_name, last_name)')
      .eq('task_id', id)
      .order('created_at', { ascending: true })
      .limit(100),
    supabase
      .from('task_submissions')
      .select('id, notes, status, created_at, submitted_by')
      .eq('task_id', id)
      .order('created_at', { ascending: false })
      .limit(5),
  ]);

  const firstError =
    taskResult.error ?? assigneesResult.error ?? commentsResult.error ?? submissionsResult.error;
  if (firstError) throw new Error(firstError.message);
  if (!taskResult.data) throw new Error('This task no longer exists.');

  return {
    task: taskResult.data,
    // Many-to-one embeds (`profiles:...`) come back as objects at runtime but
    // are typed as arrays by supabase-js — hence the `unknown` hop.
    assignees: (assigneesResult.data ?? []) as unknown as AssigneeRow[],
    comments: (commentsResult.data ?? []) as unknown as CommentRow[],
    submissions: (submissionsResult.data ?? []) as SubmissionRow[],
  };
}

export default function TaskDetailScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = String(params.id ?? '');
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const { colors } = useRcaTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [submitOpen, setSubmitOpen] = useState(false);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [commenting, setCommenting] = useState(false);

  const query = useQuery({
    queryKey: ['task-detail', id],
    queryFn: () => loadTask(id),
    enabled: !!id,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['task-detail', id] });

  async function moveTo(next: TaskStatus) {
    const { error } = await getSupabase().from('tasks').update({ status: next }).eq('id', id);
    if (error) {
      Alert.alert('Could not update status', error.message);
      return;
    }
    await invalidate();
  }

  function confirmMove(next: TaskStatus) {
    if (next === 'submitted') {
      setSubmitError(null);
      setSubmitOpen(true);
      return;
    }
    Alert.alert('Update status', `Move this task to "${TASK_STATUS_LABELS[next]}"?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Update', onPress: () => void moveTo(next) },
    ]);
  }

  async function submitWork() {
    const supabase = getSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    setSubmitting(true);
    setSubmitError(null);
    try {
      // Insert the submission note first: RLS requires the caller to be an
      // assignee, and there is no delete policy for submissions — keeping the
      // note is safer than moving the task to a state we cannot roll back.
      const { error: insertError } = await supabase.from('task_submissions').insert({
        task_id: id,
        submitted_by: user.id,
        notes: notes.trim() ? notes.trim() : null,
      });
      if (insertError) {
        setSubmitError(insertError.message);
        return;
      }

      const { error: updateError } = await supabase
        .from('tasks')
        .update({ status: 'submitted' })
        .eq('id', id);
      if (updateError) {
        setSubmitError(updateError.message);
        return;
      }

      setSubmitOpen(false);
      setNotes('');
      await invalidate();
    } finally {
      setSubmitting(false);
    }
  }

  async function postComment() {
    const body = comment.trim();
    if (!body) return;

    const supabase = getSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    setCommenting(true);
    const { error } = await supabase
      .from('task_comments')
      .insert({ task_id: id, author_id: user.id, body });
    setCommenting(false);

    if (error) {
      Alert.alert('Could not post comment', error.message);
      return;
    }
    setComment('');
    await invalidate();
  }

  if (query.isLoading) return <ListSkeleton />;

  if (query.isError) {
    return (
      <View style={styles.statePad}>
        <ErrorState
          title="Could not load this task"
          description={query.error instanceof Error ? query.error.message : undefined}
          onRetry={() => void query.refetch()}
        />
      </View>
    );
  }

  const detail = query.data;
  if (!detail || !profile) {
    return (
      <View style={styles.statePad}>
        <EmptyState title="Task not found" description="It may have been removed." />
      </View>
    );
  }

  const { task, assignees, comments, submissions } = detail;
  const overdue = isOverdue(task.status, task.due_date);

  const isAssignee = assignees.some((row) => row.profile_id === profile.id);
  const isCreator = task.created_by === profile.id;
  const canAct = canActOnTask({
    role: profile.role,
    isCreator,
    isAssignee,
    permissions: profile.effective_permissions,
  });
  const canReview = canReviewTask(profile.role, profile.effective_permissions);
  const canAssign = permissionGranted(profile.effective_permissions, 'task.assign');
  const transitions = canAct
    ? allowedTransitions(task.status as TaskStatus, canReview, canAssign).filter(
        // Assigning needs a people picker; the web app owns that flow.
        (next) => next !== 'assigned',
      )
    : [];

  const latestSubmission = submissions[0];

  return (
    <>
      <ScrollView contentContainerStyle={styles.content}>
        {/* Header */}
        <Card style={styles.card}>
          <Card.Content style={styles.headerBlock}>
            <Text variant="labelSmall" style={styles.reference}>
              {task.reference}
            </Text>
            <Text variant="titleLarge" style={styles.title}>
              {task.title}
            </Text>
            <View style={styles.badgeRow}>
              <TaskStatusBadge status={task.status} />
              <TaskPriorityBadge priority={task.priority} />
            </View>
            <View style={styles.metaGrid}>
              <Meta label="Start" value={task.start_date ? formatDate(task.start_date) : '—'} />
              <Meta
                label="Due"
                value={task.due_date ? formatDate(task.due_date) : '—'}
                alert={overdue}
              />
              <Meta
                label="Created"
                value={formatRelativeTime(task.created_at)}
              />
            </View>
            {overdue && (
              <Text variant="labelMedium" style={styles.overdue}>
                This task is overdue
              </Text>
            )}
          </Card.Content>
        </Card>

        {/* Description */}
        <Card style={styles.card}>
          <Card.Title title="Description" titleVariant="titleMedium" />
          <Card.Content>
            <Text variant="bodyMedium" style={styles.bodyText}>
              {task.description || 'No description has been provided.'}
            </Text>
          </Card.Content>
        </Card>

        {/* Assignees */}
        <Card style={styles.card}>
          <Card.Title title="Assignees" titleVariant="titleMedium" />
          <Card.Content style={styles.chipRow}>
            {assignees.length === 0 ? (
              <Text variant="bodySmall" style={styles.muted}>
                No one is assigned yet.
              </Text>
            ) : (
              assignees.map((row) => (
                <Chip key={row.profile_id} style={styles.chip} compact>
                  {row.profiles
                    ? `${row.profiles.first_name} ${row.profiles.last_name}`
                    : 'Unknown member'}
                </Chip>
              ))
            )}
          </Card.Content>
        </Card>

        {/* Actions */}
        <Card style={styles.card}>
          <Card.Title title="Actions" titleVariant="titleMedium" />
          <Card.Content style={styles.actionRow}>
            {transitions.length === 0 ? (
              <Text variant="bodySmall" style={styles.muted}>
                No actions are available for you on this task right now.
              </Text>
            ) : (
              transitions.map((next) => (
                <Button
                  key={next}
                  mode={next === 'submitted' ? 'contained' : 'outlined'}
                  compact
                  onPress={() => confirmMove(next)}
                  textColor={
                    next === 'rejected' || next === 'cancelled' ? colors.danger : undefined
                  }
                  style={[
                    styles.actionButton,
                    (next === 'rejected' || next === 'cancelled') && styles.destructiveOutline,
                  ]}
                >
                  {ACTION_LABELS[next] ?? TASK_STATUS_LABELS[next]}
                </Button>
              ))
            )}
          </Card.Content>
        </Card>

        {/* Latest submission */}
        {latestSubmission && (
          <Card style={styles.card}>
            <Card.Title title="Latest submission" titleVariant="titleMedium" />
            <Card.Content style={styles.headerBlock}>
              <View style={styles.badgeRow}>
                <Text variant="labelMedium" style={styles.muted}>
                  {latestSubmission.status === 'pending'
                    ? 'Awaiting review'
                    : latestSubmission.status === 'approved'
                      ? 'Approved'
                      : 'Rejected'}
                  {' · '}
                  {formatRelativeTime(latestSubmission.created_at)}
                </Text>
              </View>
              {latestSubmission.notes && (
                <Text variant="bodyMedium" style={styles.bodyText}>
                  {latestSubmission.notes}
                </Text>
              )}
            </Card.Content>
          </Card>
        )}

        {/* Comments */}
        <Card style={styles.card}>
          <Card.Title title={`Comments (${comments.length})`} titleVariant="titleMedium" />
          <Card.Content>
            {comments.length === 0 ? (
              <Text variant="bodySmall" style={styles.muted}>
                No comments yet. Start the conversation below.
              </Text>
            ) : (
              comments.map((row) => (
                <View key={row.id} style={styles.comment}>
                  <View style={styles.rowBetween}>
                    <Text variant="labelMedium" style={styles.commentAuthor}>
                      {row.author
                        ? `${row.author.first_name} ${row.author.last_name}`
                        : 'Unknown member'}
                    </Text>
                    <Text variant="labelSmall" style={styles.muted}>
                      {formatRelativeTime(row.created_at)}
                    </Text>
                  </View>
                  <Text variant="bodyMedium" style={styles.bodyText}>
                    {row.body}
                  </Text>
                  <Divider style={styles.commentDivider} />
                </View>
              ))
            )}

            <TextInput
              label="Add a comment"
              value={comment}
              onChangeText={setComment}
              mode="outlined"
              multiline
              numberOfLines={3}
              style={styles.commentInput}
            />
            <Button
              mode="contained"
              compact
              disabled={!comment.trim() || commenting}
              loading={commenting}
              onPress={() => void postComment()}
              style={styles.commentButton}
            >
              Post comment
            </Button>
          </Card.Content>
        </Card>
      </ScrollView>

      {/* Submit-work modal */}
      <Portal>
        <Modal
          visible={submitOpen}
          onDismiss={() => setSubmitOpen(false)}
          contentContainerStyle={styles.modal}
        >
          <Text variant="titleMedium" style={styles.modalTitle}>
            Submit work for review
          </Text>
          <Text variant="bodySmall" style={styles.muted}>
            Tell the reviewer what you completed. You can no longer edit the task once it is
            submitted.
          </Text>
          <TextInput
            label="Submission notes"
            value={notes}
            onChangeText={setNotes}
            mode="outlined"
            multiline
            numberOfLines={4}
            style={styles.commentInput}
          />
          {submitError && (
            <Text variant="bodySmall" style={styles.errorText}>
              {submitError}
            </Text>
          )}
          <View style={styles.modalActions}>
            <Button mode="text" onPress={() => setSubmitOpen(false)}>
              Cancel
            </Button>
            <Button
              mode="contained"
              onPress={() => void submitWork()}
              loading={submitting}
              disabled={submitting}
            >
              Submit work
            </Button>
          </View>
        </Modal>
      </Portal>
    </>
  );
}

function Meta({ label, value, alert }: { label: string; value: string; alert?: boolean }) {
  const { colors } = useRcaTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.metaItem}>
      <Text variant="labelSmall" style={styles.muted}>
        {label}
      </Text>
      <Text variant="bodyMedium" style={alert ? styles.overdue : styles.metaValue}>
        {value}
      </Text>
    </View>
  );
}

const createStyles = (colors: RcaColors) =>
  StyleSheet.create({
  content: { padding: layout.pagePadding, gap: layout.spacing[3], paddingBottom: layout.spacing[10] },
  statePad: { padding: layout.pagePadding },
  card: { backgroundColor: colors.surface, borderRadius: layout.radius.lg },
  headerBlock: { gap: layout.spacing[2] },
  reference: { color: colors.textMuted, letterSpacing: 0.5 },
  title: { color: colors.text, fontWeight: '700' },
  badgeRow: { flexDirection: 'row', gap: layout.spacing[2], flexWrap: 'wrap' },
  metaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: layout.spacing[5], marginTop: layout.spacing[1] },
  metaItem: { gap: 2, minWidth: 80 },
  metaValue: { color: colors.text },
  overdue: { color: colors.danger, fontWeight: '700' },
  bodyText: { color: colors.text },
  muted: { color: colors.textMuted },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: layout.spacing[2] },
  chip: { backgroundColor: colors.muted },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: layout.spacing[2] },
  actionButton: { borderColor: colors.border },
  destructiveOutline: { borderColor: colors.danger },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  comment: { gap: layout.spacing[1], paddingBottom: layout.spacing[2] },
  commentAuthor: { color: colors.text, fontWeight: '700' },
  commentDivider: { marginTop: layout.spacing[2] },
  commentInput: { marginTop: layout.spacing[3], backgroundColor: colors.surface },
  commentButton: { marginTop: layout.spacing[3], backgroundColor: colors.primary, alignSelf: 'flex-start' },
  modal: {
    backgroundColor: colors.surface,
    margin: layout.spacing[5],
    borderRadius: layout.radius.lg,
    padding: layout.spacing[5],
    gap: layout.spacing[3],
  },
  modalTitle: { color: colors.text, fontWeight: '700' },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: layout.spacing[2] },
  errorText: { color: colors.danger },
});
