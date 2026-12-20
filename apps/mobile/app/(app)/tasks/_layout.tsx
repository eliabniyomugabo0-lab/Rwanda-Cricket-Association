import { Stack } from 'expo-router';
import { useRcaTheme } from '@/lib/theme-context';

/** Tasks stack: list → detail → submit work. */
export default function TasksLayout() {
  const { colors } = useRcaTheme();

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.primaryDark },
        headerTintColor: colors.white,
        headerTitleStyle: { fontWeight: '600' },
      }}
    >
      <Stack.Screen name="index" options={{ title: 'My Tasks' }} />
      <Stack.Screen name="[id]" options={{ title: 'Task' }} />
    </Stack>
  );
}
