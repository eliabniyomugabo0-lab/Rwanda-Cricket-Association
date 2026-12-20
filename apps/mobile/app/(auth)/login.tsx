import { zodResolver } from '@hookform/resolvers/zod';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { createURL } from 'expo-linking';
import { Link, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Image, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, SegmentedButtons, Text, TextInput } from 'react-native-paper';
import { useAuth } from '@/lib/auth';
import { getSupabase } from '@/lib/supabase';
import { layout, type RcaColors } from '@/lib/theme';
import { useRcaTheme } from '@/lib/theme-context';
import { colors as tokenColors } from '@rca/design-tokens';
import { loginSchema, type LoginInput } from '@rca/validation';
import type { Provider } from '@supabase/supabase-js';

/**
 * Which social providers are enabled (public GoTrue `/settings` probe,
 * mirroring web). Disabled providers must never bounce the user onto
 * Supabase's raw 400 page — block early with an honest message. Fails
 * open after retries so sign-in is never blocked by the probe itself.
 */
let providersProbe: Promise<Record<string, boolean>> | null = null;

async function fetchEnabledProvidersOnce(): Promise<Record<string, boolean> | null> {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('probe timeout')), 12_000),
  );
  const res = await Promise.race([
    fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } }),
    timeout,
  ]);
  if (!res.ok) return null;
  const data: unknown = await res.json();
  const external = (data as { external?: Record<string, unknown> })?.external;
  if (!external || typeof external !== 'object') return null;
  const map: Record<string, boolean> = {};
  for (const [name, config] of Object.entries(external)) {
    map[name] =
      typeof config === 'boolean'
        ? config
        : !!(config as { enabled?: boolean } | null)?.enabled;
  }
  return map;
}

function probeEnabledProviders(): Promise<Record<string, boolean>> {
  if (!providersProbe) {
    providersProbe = (async () => {
      try {
        return (await fetchEnabledProvidersOnce()) ?? (await fetchEnabledProvidersOnce()) ?? {};
      } catch {
        try {
          return (await fetchEnabledProvidersOnce()) ?? {};
        } catch {
          return {};
        }
      }
    })();
  }
  return providersProbe;
}

/**
 * Sign-in screen (FR-01).
 * Client validation is immediate feedback; `AuthProvider.signIn` performs the
 * real authentication against Supabase Auth.
 */
export default function LoginScreen() {
  const { signIn } = useAuth();
  const { colors } = useRcaTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [roleTab, setRoleTab] = useState<'staff' | 'manager' | 'external'>('staff');
  const [oauthBusy, setOAuthBusy] = useState<Provider | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  // Social sign-in return: the provider redirects to rca://auth/callback?code=…
  // (the PKCE verifier persists in AsyncStorage via the mobile client).
  useEffect(() => {
    const subscription = Linking.addEventListener('url', ({ url }) => {
      void (async () => {
        const codeMatch = url.match(/[?&]code=([^&]+)/);
        const errorMatch = url.match(/[?&]error_description=([^&]+)/);
        if (errorMatch && !codeMatch?.[1]) {
          setFormError(
            `Social sign-in failed (${decodeURIComponent(errorMatch[1] ?? '')}). Please sign in with email and password.`,
          );
          return;
        }
        if (!codeMatch?.[1]) return;
        const { error } = await getSupabase().auth.exchangeCodeForSession(
          decodeURIComponent(codeMatch[1]),
        );
        if (error) {
          setFormError('Social sign-in failed. Please try again or sign in with email and password.');
          return;
        }
        router.replace('/(app)');
      })();
    });
    return () => subscription.remove();
  }, [router]);

  const onOAuth = async (provider: Provider) => {
    setFormError(null);
    setOAuthBusy(provider);
    try {
      const enabled = await probeEnabledProviders();
      if (Object.keys(enabled).length > 0 && enabled[provider] === false) {
        setFormError(
          'Social sign-in is not configured for this project yet. Please sign in with email and password, or ask an administrator to enable it.',
        );
        return;
      }
      const redirectTo = createURL('auth/callback');
      const { data, error } = await getSupabase().auth.signInWithOAuth({
        provider,
        options: { redirectTo, skipBrowserRedirect: true },
      });
      if (error || !data?.url) {
        setFormError(
          `Could not start social sign-in (${error?.message ?? 'unknown error'}). Please sign in with email and password.`,
        );
        return;
      }
      await Linking.openURL(data.url);
    } catch {
      setFormError('Could not start social sign-in. Please sign in with email and password.');
    } finally {
      setOAuthBusy(null);
    }
  };

  const onSubmit = async (values: LoginInput) => {
    setFormError(null);
    setSubmitting(true);
    try {
      const message = await signIn(values.email, values.password);
      if (message) {
        setFormError(message);
        return;
      }
      router.replace('/(app)');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        bounces={false}
      >
        <View style={styles.container}>
          <View style={styles.banner}>
            <Image
              source={require('../../assets/images/login-team.jpg')}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
            />
            <View style={styles.bannerOverlay}>
              <View style={styles.logoLockup}>
                <Text style={styles.logoText}>RCA</Text>
                <View style={styles.swooshRow}>
                  <View style={styles.swooshYellow} />
                  <View style={styles.swooshGreen} />
                </View>
              </View>
              <View>
                <Text variant="titleLarge" style={styles.bannerTitle}>
                  Welcome Back!
                </Text>
                <Text style={styles.bannerTagline}>Manage. Organise. Grow.</Text>
              </View>
            </View>
          </View>

          <View style={styles.formCard}>
          <SegmentedButtons
            value={roleTab}
            onValueChange={(value) => setRoleTab(value as 'staff' | 'manager' | 'external')}
            density="small"
            style={styles.roleTabs}
            buttons={[
              { value: 'staff', label: 'Staff', icon: 'account-multiple' },
              { value: 'manager', label: 'Manager', icon: 'shield-account' },
              { value: 'external', label: 'External', icon: 'earth' },
            ]}
          />
          <Text variant="bodySmall" style={styles.roleCaption}>
            {roleTab === 'manager'
              ? 'Managers & administrators · All roles sign in with their RCA account.'
              : roleTab === 'external'
                ? 'External users — by invitation · All roles sign in with their RCA account.'
                : 'RCA staff sign-in · All roles sign in with their RCA account.'}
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

          <Controller
            control={control}
            name="password"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                label="Password"
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                secureTextEntry={!showPassword}
                right={
                  <TextInput.Icon
                    icon={showPassword ? 'eye-off' : 'eye'}
                    onPress={() => setShowPassword((value) => !value)}
                    accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                  />
                }
                autoComplete="password"
                mode="outlined"
                error={!!errors.password}
                style={styles.input}
                accessibilityLabel="Password"
              />
            )}
          />
          {errors.password && (
            <Text variant="bodySmall" style={styles.fieldError}>
              {errors.password.message}
            </Text>
          )}

          <Link href="/(auth)/forgot-password" asChild>
            <Button mode="text" textColor={colors.primary} style={styles.linkButton}>
              Forgot password?
            </Button>
          </Link>

          <Button
            mode="contained"
            onPress={() => void handleSubmit(onSubmit)()}
            loading={submitting}
            disabled={submitting}
            style={styles.button}
            contentStyle={styles.buttonContent}
          >
            Sign in
          </Button>

          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <Text variant="bodySmall" style={styles.dividerText}>
              Or continue with
            </Text>
            <View style={styles.dividerLine} />
          </View>

          <View style={styles.oauthRow}>
            <Pressable
              style={[styles.oauthButton, oauthBusy !== null && styles.oauthButtonDisabled]}
              onPress={() => void onOAuth('google')}
              disabled={oauthBusy !== null}
              accessibilityRole="button"
              accessibilityLabel="Continue with Google"
            >
              {oauthBusy === 'google' ? (
                <ActivityIndicator size={20} color={colors.primary} />
              ) : (
                <Text style={styles.googleGlyph}>G</Text>
              )}
            </Pressable>
            <Pressable
              style={[styles.oauthButton, oauthBusy !== null && styles.oauthButtonDisabled]}
              onPress={() => void onOAuth('azure')}
              disabled={oauthBusy !== null}
              accessibilityRole="button"
              accessibilityLabel="Continue with Microsoft"
            >
              {oauthBusy === 'azure' ? (
                <ActivityIndicator size={20} color={colors.primary} />
              ) : (
                <View style={styles.microsoftGlyph}>
                  <View style={[styles.msSquare, { backgroundColor: '#F25022' }]} />
                  <View style={[styles.msSquare, { backgroundColor: '#7FBA00' }]} />
                  <View style={[styles.msSquare, { backgroundColor: '#00A4EF' }]} />
                  <View style={[styles.msSquare, { backgroundColor: '#FFB900' }]} />
                </View>
              )}
            </Pressable>
            <Pressable
              style={[styles.oauthButton, oauthBusy !== null && styles.oauthButtonDisabled]}
              onPress={() => void onOAuth('apple')}
              disabled={oauthBusy !== null}
              accessibilityRole="button"
              accessibilityLabel="Continue with Apple"
            >
              {oauthBusy === 'apple' ? (
                <ActivityIndicator size={20} color={colors.primary} />
              ) : (
                <MaterialCommunityIcons name="apple" size={24} color={colors.text} />
              )}
            </Pressable>
          </View>

          <Text variant="bodySmall" style={styles.oauthNote}>
            New to RCA? Accounts are issued by an administrator.
          </Text>
          </View>

          <Text variant="bodySmall" style={styles.footer}>
            Together for a stronger cricket in Rwanda
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: RcaColors) =>
  StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  scroll: { flexGrow: 1, justifyContent: 'flex-start' },
  container: { paddingHorizontal: layout.pagePadding, paddingBottom: layout.spacing[8] },
  banner: {
    height: 270,
    marginHorizontal: -layout.pagePadding,
    overflow: 'hidden',
    backgroundColor: colors.primaryDark,
  },
  bannerOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(5, 11, 20, 0.45)',
    justifyContent: 'space-between',
    padding: layout.pagePadding,
  },
  logoLockup: { alignItems: 'center' },
  logoText: { color: colors.white, fontSize: 26, fontWeight: '800', letterSpacing: 2 },
  swooshRow: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 3,
    transform: [{ rotate: '-8deg' }],
  },
  swooshYellow: { width: 26, height: 5, borderRadius: 3, backgroundColor: '#FAD165' },
  swooshGreen: { width: 18, height: 5, borderRadius: 3, backgroundColor: colors.secondary },
  bannerTitle: {
    color: colors.white,
    fontSize: 26,
    fontWeight: '800',
  },
  bannerTagline: {
    color: colors.white,
    fontSize: 15,
    fontStyle: 'italic',
    opacity: 0.9,
  },
  roleTabs: { marginTop: layout.spacing[1] },
  roleCaption: { color: colors.textMuted, marginTop: layout.spacing[2], textAlign: 'center' },
  formCard: {
    marginTop: -layout.spacing[8],
    backgroundColor: colors.surface,
    borderRadius: layout.radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: layout.spacing[5],
    shadowColor: '#000000',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: layout.spacing[3],
    marginTop: layout.spacing[5],
  },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  dividerText: { color: colors.textMuted },
  oauthRow: { flexDirection: 'row', gap: layout.spacing[3], marginTop: layout.spacing[4] },
  oauthButton: {
    flex: 1,
    height: 48,
    borderRadius: layout.radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  oauthButtonDisabled: { opacity: 0.5 },
  googleGlyph: { fontSize: 20, fontWeight: '800', color: '#4285F4' },
  microsoftGlyph: { width: 18, height: 18, flexDirection: 'row', flexWrap: 'wrap', gap: 2 },
  msSquare: { width: 8, height: 8 },
  oauthNote: {
    textAlign: 'center',
    color: colors.textMuted,
    marginTop: layout.spacing[4],
  },
  errorBox: {
    backgroundColor: colors.warningBg,
    borderColor: tokenColors.amber[300],
    borderWidth: 1,
    borderRadius: layout.radius.md,
    padding: layout.spacing[3],
    marginTop: layout.spacing[5],
  },
  errorText: { color: colors.warning },
  input: { marginTop: layout.spacing[4], backgroundColor: colors.surface },
  fieldError: { color: colors.danger, marginTop: layout.spacing[1] },
  button: { marginTop: layout.spacing[3], backgroundColor: colors.secondary, borderRadius: layout.radius.md },
  buttonContent: { height: 46 },
  linkButton: { alignSelf: 'flex-end', marginTop: layout.spacing[2] },
  footer: {
    textAlign: 'center',
    color: colors.textMuted,
    marginTop: layout.spacing[6],
  },
});
