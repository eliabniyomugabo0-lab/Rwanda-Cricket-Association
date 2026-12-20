import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Text } from 'react-native-paper';
import { layout, type RcaColors } from '@/lib/theme';
import { useRcaTheme } from '@/lib/theme-context';

/**
 * Shared loading / empty / error states so every screen degrades the same
 * way (spec §16 — one design system across platforms).
 */

export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  const { colors } = useRcaTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.center} accessibilityLabel="Loading">
      <ActivityIndicator color={colors.primary} />
      <Text variant="bodySmall" style={styles.muted}>
        Loading…
      </Text>
      {/* Rows are announced to screen readers while data arrives. */}
      <View style={styles.skeletonList} accessibilityElementsHidden>
        {Array.from({ length: rows }, (_, index) => (
          <View key={index} style={styles.skeletonRow} />
        ))}
      </View>
    </View>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  const { colors } = useRcaTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.stateBox}>
      <Text variant="titleMedium" style={styles.stateTitle}>
        {title}
      </Text>
      {description && (
        <Text variant="bodyMedium" style={styles.muted}>
          {description}
        </Text>
      )}
      {action}
    </View>
  );
}

export function ErrorState({
  title = 'Something went wrong',
  description,
  onRetry,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
}) {
  const { colors } = useRcaTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.stateBox} accessibilityRole="alert">
      <Text variant="titleMedium" style={[styles.stateTitle, { color: colors.danger }]}>
        {title}
      </Text>
      {description && (
        <Text variant="bodyMedium" style={styles.muted}>
          {description}
        </Text>
      )}
      {onRetry && (
        <Button mode="outlined" onPress={onRetry} style={styles.retry}>
          Try again
        </Button>
      )}
    </View>
  );
}

const createStyles = (colors: RcaColors) =>
  StyleSheet.create({
  center: { alignItems: 'center', padding: layout.spacing[6], gap: layout.spacing[2] },
  muted: { color: colors.textMuted, textAlign: 'center' },
  skeletonList: { width: '100%', gap: layout.spacing[2], marginTop: layout.spacing[4] },
  skeletonRow: {
    height: 64,
    borderRadius: layout.radius.md,
    backgroundColor: colors.muted,
    opacity: 0.7,
  },
  stateBox: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: layout.spacing[2],
    padding: layout.spacing[6],
  },
  stateTitle: { color: colors.text, textAlign: 'center', fontWeight: '700' },
  retry: { marginTop: layout.spacing[2], borderColor: colors.primary },
});
