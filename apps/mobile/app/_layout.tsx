import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { PaperProvider } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from '@/lib/auth';
import { ThemeProvider, useRcaTheme } from '@/lib/theme-context';

/**
 * Root layout: providers only. Navigation stacks live in the (auth) and
 * (app) group layouts so the two worlds stay cleanly separated.
 *
 * PaperProvider sits *inside* ThemeProvider so the Paper theme follows the
 * user's Light / Jarvis-darkness / System choice (Settings → Appearance).
 */
function ThemedProviders({ children }: { children: ReactNode }) {
  const { paperTheme } = useRcaTheme();
  return <PaperProvider theme={paperTheme}>{children}</PaperProvider>;
}

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, retry: 1 },
        },
      }),
  );

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <ThemedProviders>
          <QueryClientProvider client={queryClient}>
            <AuthProvider>
              <Stack screenOptions={{ headerShown: false }}>
                <Stack.Screen name="index" />
                <Stack.Screen name="(auth)" />
                <Stack.Screen name="(app)" />
              </Stack>
            </AuthProvider>
          </QueryClientProvider>
        </ThemedProviders>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
