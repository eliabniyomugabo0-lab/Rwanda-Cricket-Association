import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { Avatar, Button, Card, Divider, Text } from 'react-native-paper';
import { useAuth } from '@/lib/auth';
import { layout, type RcaColors } from '@/lib/theme';
import { useRcaTheme } from '@/lib/theme-context';
import {
  EMPLOYEE_STATUS_LABELS,
  ROLE_LABELS,
  USER_STATUS_LABELS,
  formatDate,
  getInitials,
} from '@rca/shared';
import type { EmployeeStatus, UserStatus } from '@rca/types';

/** Profile (FR-01/FR-02) — identity, account state and sign-out. */

function Row({ label, value }: { label: string; value: string }) {
  const { colors } = useRcaTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.row}>
      <Text variant="bodySmall" style={styles.label}>
        {label}
      </Text>
      <Text variant="bodyMedium" style={styles.value}>
        {value}
      </Text>
    </View>
  );
}

export default function ProfileScreen() {
  const router = useRouter();
  const { profile, signOut } = useAuth();
  const { colors } = useRcaTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (!profile) return null;

  const confirmSignOut = () => {
    Alert.alert('Sign out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => {
          void signOut().then(() => router.replace('/(auth)/login'));
        },
      },
    ]);
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Card style={styles.card}>
        <Card.Content style={styles.identity}>
          <Avatar.Text
            size={72}
            label={getInitials(profile.first_name, profile.last_name)}
            style={styles.avatar}
          />
          <Text variant="titleLarge" style={styles.name}>
            {profile.first_name} {profile.last_name}
          </Text>
          <Text variant="bodyMedium" style={styles.muted}>
            {profile.position ?? 'Staff member'}
          </Text>
          <View style={styles.badgeRow}>
            <Text variant="labelSmall" style={styles.badge}>
              {ROLE_LABELS[profile.role]}
            </Text>
            <Text
              variant="labelSmall"
              style={[
                styles.badge,
                profile.status === 'active' ? styles.badgeOk : styles.badgeWarn,
              ]}
            >
              {USER_STATUS_LABELS[profile.status as UserStatus]}
            </Text>
          </View>
        </Card.Content>
      </Card>

      <Card style={styles.card}>
        <Card.Title title="Account details" titleVariant="titleMedium" />
        <Card.Content style={styles.details}>
          <Row label="Email" value={profile.email} />
          {profile.phone && <Row label="Phone" value={profile.phone} />}
          {profile.employee_number && <Row label="Employee number" value={profile.employee_number} />}
          {profile.hire_date && <Row label="Hire date" value={formatDate(profile.hire_date)} />}
          {profile.legal_name && <Row label="Full legal name" value={profile.legal_name} />}
          {profile.date_of_birth && <Row label="Date of birth" value={formatDate(profile.date_of_birth)} />}
          {profile.personal_email && <Row label="Personal email" value={profile.personal_email} />}
          {profile.residential_address && <Row label="Address" value={profile.residential_address} />}
          {profile.work_location && <Row label="Work location" value={profile.work_location} />}
          <Row
            label="Employment type"
            value={(profile.employment_type ?? 'full_time').replace(/_/g, ' ')}
          />
          <Row
            label="Employment"
            value={EMPLOYEE_STATUS_LABELS[profile.employee_status as EmployeeStatus] ?? profile.employee_status}
          />
          <Divider />
          <Row label="Account status" value={USER_STATUS_LABELS[profile.status as UserStatus]} />
        </Card.Content>
      </Card>

      <Button
        mode="outlined"
        onPress={() => router.push('/(app)/settings')}
        style={styles.button}
      >
        Settings &amp; security
      </Button>

      <Button mode="contained" textColor={colors.white} onPress={confirmSignOut} style={styles.signOut}>
        Sign out
      </Button>
    </ScrollView>
  );
}

const createStyles = (colors: RcaColors) =>
  StyleSheet.create({
  content: { padding: layout.pagePadding, gap: layout.spacing[3], paddingBottom: layout.spacing[8] },
  card: { backgroundColor: colors.surface, borderRadius: layout.radius.lg },
  identity: { alignItems: 'center', gap: layout.spacing[1], paddingVertical: layout.spacing[3] },
  avatar: { backgroundColor: colors.primary },
  name: { color: colors.text, fontWeight: '700', marginTop: layout.spacing[2] },
  muted: { color: colors.textMuted },
  badgeRow: { flexDirection: 'row', gap: layout.spacing[2], marginTop: layout.spacing[2] },
  badge: {
    color: colors.primary,
    backgroundColor: colors.infoBg,
    paddingHorizontal: layout.spacing[2],
    paddingVertical: 2,
    borderRadius: layout.radius.full,
    overflow: 'hidden',
    textTransform: 'capitalize',
  },
  badgeOk: { color: colors.success, backgroundColor: colors.successBg },
  badgeWarn: { color: colors.warning, backgroundColor: colors.warningBg },
  details: { gap: layout.spacing[3] },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: layout.spacing[3] },
  label: { color: colors.textMuted },
  value: { color: colors.text, fontWeight: '500', flexShrink: 1, textAlign: 'right' },
  button: { borderColor: colors.primary, borderRadius: layout.radius.md },
  signOut: { backgroundColor: colors.danger, borderRadius: layout.radius.md },
});
