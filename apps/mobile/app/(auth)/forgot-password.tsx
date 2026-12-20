import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'expo-router';
import { useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Text, TextInput } from 'react-native-paper';
import { getSupabase } from '@/lib/supabase';
import { layout, type RcaColors } from '@/lib/theme';
import { useRcaTheme } from '@/lib/theme-context';
import { forgotPasswordSchema, type ForgotPasswordInput } from '@rca/validation';

/** Password recovery (FR-01). Always reports the same outcome regardless of
 * whether the address exists, so the screen cannot be used to enumerate
 * accounts. */
export default function ForgotPasswordScreen() {
  const { colors } = useRcaTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const { control, handleSubmit, formState: { errors } } = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = async (values: ForgotPasswordInput) => {
    setFormError(null);
    setSubmitting(true);
    try {
      const supabase = getSupabase();
      const { error } = await supabase.auth.resetPasswordForEmail(values.email);
      if (error) {
        setFormError(error.message);
        return;
      }
      setSent(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" bounces={false}>
        <View style={styles.container}>
          <Text variant="headlineSmall" style={styles.title}>
            Reset your password
          </Text>

          {sent ? (
            <>
              <Text variant="bodyMedium" style={styles.subtitle}>
                If an account exists for that address, a reset link has been sent. Check your
                inbox and follow the link to choose a new password.
              </Text>
              <Link href="/(auth)/login" asChild>
                <Button mode="contained" style={styles.button} contentStyle={styles.buttonContent}>
                  Back to sign in
                </Button>
              </Link>
            </>
          ) : (
            <>
              <Text variant="bodyMedium" style={styles.subtitle}>
                We will email you a secure link to set a new password.
              </Text>

              {formError && (
                <View style={styles.errorBox} accessibilityRole="alert">
                  <Text variant="bodySmall" style={styles.errorText}>
                    {formError}
                  </Text>
                </View>
              )}

              <Controller
                control={control}
                name="email"
                render={({ field: { onChange, onBlur, value } }) => (
                  <TextInput
                    label="Email address"
                    value={value}
                    onChangeText={onChange}
                    onBlur={onBlur}
                    autoCapitalize="none"
                    autoComplete="email"
                    keyboardType="email-address"
                    mode="outlined"
                    error={!!errors.email}
                    style={styles.input}
                    accessibilityLabel="Email address"
                  />
                )}
              />
              {errors.email && (
                <Text variant="bodySmall" style={styles.fieldError}>
                  {errors.email.message}
                </Text>
              )}

              <Button
                mode="contained"
                onPress={() => void handleSubmit(onSubmit)()}
                loading={submitting}
                disabled={submitting}
                style={styles.button}
                contentStyle={styles.buttonContent}
              >
                Send reset link
              </Button>

              <Link href="/(auth)/login" asChild>
                <Button mode="text" textColor={colors.primary} style={styles.linkButton}>
                  Back to sign in
                </Button>
              </Link>
            </>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: RcaColors) =>
  StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  scroll: { flexGrow: 1, justifyContent: 'center' },
  container: { paddingHorizontal: layout.pagePadding, paddingVertical: layout.spacing[8] },
  title: { textAlign: 'center', color: colors.text, fontWeight: '700' },
  subtitle: {
    textAlign: 'center',
    color: colors.textMuted,
    marginTop: layout.spacing[2],
    marginBottom: layout.spacing[4],
  },
  errorBox: {
    backgroundColor: colors.dangerBg,
    borderRadius: layout.radius.md,
    padding: layout.spacing[3],
    marginBottom: layout.spacing[3],
  },
  errorText: { color: colors.danger },
  input: { backgroundColor: colors.surface },
  fieldError: { color: colors.danger, marginTop: layout.spacing[1] },
  button: { marginTop: layout.spacing[5], backgroundColor: colors.primary, borderRadius: layout.radius.md },
  buttonContent: { height: 46 },
  linkButton: { marginTop: layout.spacing[2] },
});
