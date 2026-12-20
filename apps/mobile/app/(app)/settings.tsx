import { zodResolver } from '@hookform/resolvers/zod';
import { useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, SegmentedButtons, Text, TextInput } from 'react-native-paper';
import { useAuth } from '@/lib/auth';
import { getSupabase } from '@/lib/supabase';
import { layout, type RcaColors, type ThemeMode } from '@/lib/theme';
import { useRcaTheme } from '@/lib/theme-context';
import { APP_NAME, ORGANISATION_NAME } from '@rca/shared';
import { changePasswordSchema, type ChangePasswordInput } from '@rca/validation';

/**
 * Settings (FR-01) — password security and about information.
 *
 * Supabase Auth cannot verify a "current password" during updateUser, so the
 * caller re-authenticates with the current credentials first; this protects
 * against a hijacked session escalating to a new password.
 */
export default function SettingsScreen() {
  const { profile } = useAuth();
  const { colors, mode, setMode } = useRcaTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const { control, handleSubmit, reset, formState: { errors, isSubmitting } } =
    useForm<ChangePasswordInput>({
      resolver: zodResolver(changePasswordSchema),
      defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
    });

  const onSubmit = async (values: ChangePasswordInput) => {
    setFormError(null);
    setSuccess(false);

    if (!profile?.email) {
      setFormError('Your session could not be verified. Please sign in again.');
      return;
    }

    const supabase = getSupabase();

    // Step 1 — prove knowledge of the current password.
    const { error: reauthError } = await supabase.auth.signInWithPassword({
      email: profile.email,
      password: values.currentPassword,
    });
    if (reauthError) {
      setFormError('Your current password is incorrect.');
      return;
    }

    // Step 2 — set the new password.
    const { error: updateError } = await supabase.auth.updateUser({
      password: values.newPassword,
    });
    if (updateError) {
      setFormError(updateError.message);
      return;
    }

    setSuccess(true);
    reset();
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Card style={styles.card}>
        <Card.Title title="Appearance" titleVariant="titleMedium" />
        <Card.Content>
          <Text variant="bodySmall" style={styles.muted}>
            Theme for this device. Darkness is the deep-navy “Jarvis” dark theme; System
            follows your phone’s own Light/Dark setting.
          </Text>
          <SegmentedButtons
            value={mode}
            onValueChange={(value) => setMode(value as ThemeMode)}
            density="small"
            style={styles.themeButtons}
            buttons={[
              { value: 'light', label: 'Light', icon: 'weather-sunny' },
              { value: 'system', label: 'System', icon: 'cellphone' },
              { value: 'dark', label: 'Darkness', icon: 'weather-night' },
            ]}
          />
        </Card.Content>
      </Card>

      <Card style={styles.card}>
        <Card.Title title="Change password" titleVariant="titleMedium" />
        <Card.Content>
          <Text variant="bodySmall" style={styles.muted}>
            Confirm your current password, then choose a new one. You stay signed in on this
            device.
          </Text>

          {formError && (
            <View style={styles.errorBox} accessibilityRole="alert">
              <Text variant="bodySmall" style={styles.errorText}>
                {formError}
              </Text>
            </View>
          )}
          {success && (
            <View style={styles.successBox} accessibilityRole="alert">
              <Text variant="bodySmall" style={styles.successText}>
                Your password has been updated.
              </Text>
            </View>
          )}

          <Controller
            control={control}
            name="currentPassword"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                label="Current password"
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                secureTextEntry
                mode="outlined"
                error={!!errors.currentPassword}
                style={styles.input}
                accessibilityLabel="Current password"
              />
            )}
          />
          {errors.currentPassword && (
            <Text variant="bodySmall" style={styles.fieldError}>
              {errors.currentPassword.message}
            </Text>
          )}

          <Controller
            control={control}
            name="newPassword"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                label="New password"
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                secureTextEntry
                mode="outlined"
                error={!!errors.newPassword}
                style={styles.input}
                accessibilityLabel="New password"
              />
            )}
          />
          {errors.newPassword && (
            <Text variant="bodySmall" style={styles.fieldError}>
              {errors.newPassword.message}
            </Text>
          )}

          <Controller
            control={control}
            name="confirmPassword"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                label="Confirm new password"
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                secureTextEntry
                mode="outlined"
                error={!!errors.confirmPassword}
                style={styles.input}
                accessibilityLabel="Confirm new password"
              />
            )}
          />
          {errors.confirmPassword && (
            <Text variant="bodySmall" style={styles.fieldError}>
              {errors.confirmPassword.message}
            </Text>
          )}

          <Button
            mode="contained"
            onPress={() => void handleSubmit(onSubmit)()}
            loading={isSubmitting}
            disabled={isSubmitting}
            style={styles.button}
          >
            Update password
          </Button>
        </Card.Content>
      </Card>

      <Card style={styles.card}>
        <Card.Title title="About" titleVariant="titleMedium" />
        <Card.Content style={styles.about}>
          <Text variant="bodyMedium" style={styles.aboutValue}>
            {APP_NAME}
          </Text>
          <Text variant="bodySmall" style={styles.muted}>
            {ORGANISATION_NAME} · Version 0.1.0
          </Text>
          <Text variant="bodySmall" style={styles.muted}>
            Together for a stronger cricket in Rwanda
          </Text>
        </Card.Content>
      </Card>
    </ScrollView>
  );
}

const createStyles = (colors: RcaColors) =>
  StyleSheet.create({
  content: { padding: layout.pagePadding, gap: layout.spacing[3], paddingBottom: layout.spacing[8] },
  card: { backgroundColor: colors.surface, borderRadius: layout.radius.lg },
  muted: { color: colors.textMuted },
  errorBox: {
    backgroundColor: colors.dangerBg,
    borderRadius: layout.radius.md,
    padding: layout.spacing[3],
    marginTop: layout.spacing[3],
  },
  errorText: { color: colors.danger },
  successBox: {
    backgroundColor: colors.successBg,
    borderRadius: layout.radius.md,
    padding: layout.spacing[3],
    marginTop: layout.spacing[3],
  },
  successText: { color: colors.success },
  input: { marginTop: layout.spacing[3], backgroundColor: colors.surface },
  fieldError: { color: colors.danger, marginTop: layout.spacing[1] },
  button: { marginTop: layout.spacing[4], backgroundColor: colors.primary, borderRadius: layout.radius.md },
  about: { gap: layout.spacing[1], alignItems: 'center', paddingVertical: layout.spacing[2] },
  aboutValue: { color: colors.text, fontWeight: '700' },
  themeButtons: { marginTop: layout.spacing[3] },
});
