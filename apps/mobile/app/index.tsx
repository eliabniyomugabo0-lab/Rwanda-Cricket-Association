import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '@/lib/auth';
import { useRcaTheme } from '@/lib/theme-context';

/** Entry point — routes to the correct world based on the restored session. */
export default function Index() {
  const { session, profile, initializing } = useAuth();
  const { colors } = useRcaTheme();

  if (initializing) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  // A deactivated account must not reach the authenticated stack (FR-01).
  if (session && profile && profile.status !== 'active') {
    return <Redirect href="/(auth)/login" />;
  }

  return <Redirect href={session ? '/(app)' : '/(auth)/login'} />;
}
