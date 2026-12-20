import { Redirect, Stack } from 'expo-router';
import { useAuth } from '@/lib/auth';

/** Unauthenticated stack: login and password recovery. */
export default function AuthLayout() {
  const { session, initializing } = useAuth();

  if (!initializing && session) return <Redirect href="/(app)" />;

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="login" />
      <Stack.Screen name="forgot-password" />
    </Stack>
  );
}
