import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { layout, type RcaColors, type Tone } from '@/lib/theme';
import { useRcaTheme } from '@/lib/theme-context';
import type { TaskPriority, TaskStatus } from '@rca/types';

/**
 * Status/priority pills for the mobile app. Tones mirror the web
 * `StatusBadge` so a task looks the same on both platforms.
 */

const STATUS_TONE: Record<TaskStatus, Tone> = {
  draft: 'default',
  assigned: 'info',
  accepted: 'info',
  in_progress: 'info',
  submitted: 'warning',
  under_review: 'warning',
  completed: 'success',
  rejected: 'danger',
  cancelled: 'default',
};

const PRIORITY_TONE: Record<TaskPriority, Tone> = {
  low: 'default',
  medium: 'info',
  high: 'warning',
  urgent: 'danger',
};

const toneText = (colors: RcaColors): Record<Tone, string> => ({
  default: colors.primary,
  success: colors.success,
  warning: colors.warning,
  danger: colors.danger,
  info: colors.info,
});

const toneBg = (colors: RcaColors): Record<Tone, string> => ({
  default: colors.muted,
  success: colors.successBg,
  warning: colors.warningBg,
  danger: colors.dangerBg,
  info: colors.infoBg,
});

function Pill({ label, tone }: { label: string; tone: Tone }) {
  const { colors } = useRcaTheme();
  return (
    <View style={[styles.pill, { backgroundColor: toneBg(colors)[tone] }]}>
      <Text variant="labelSmall" style={[styles.text, { color: toneText(colors)[tone] }]}>
        {label}
      </Text>
    </View>
  );
}

export function TaskStatusBadge({ status }: { status: TaskStatus | string }) {
  const tone = STATUS_TONE[status as TaskStatus] ?? 'default';
  return <Pill label={String(status).replace(/_/g, ' ')} tone={tone} />;
}

export function TaskPriorityBadge({ priority }: { priority: TaskPriority | string }) {
  const tone = PRIORITY_TONE[priority as TaskPriority] ?? 'default';
  return <Pill label={String(priority)} tone={tone} />;
}

const styles = StyleSheet.create({
  pill: {
    borderRadius: layout.radius.full ?? 999,
    paddingHorizontal: layout.spacing[2],
    paddingVertical: 2,
    alignSelf: 'flex-start',
  },
  text: { textTransform: 'capitalize', fontWeight: '700', letterSpacing: 0.2 },
});
