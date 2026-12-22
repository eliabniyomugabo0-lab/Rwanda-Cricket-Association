import { Redirect, Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { ColorValue } from 'react-native';
import { useAuth } from '@/lib/auth';
import { useRcaTheme } from '@/lib/theme-context';
import { permissionGranted } from '@rca/shared';

/**
 * `tabBarIcon` hands us React Navigation's wide `ColorValue`
 * (null | number | symbol | string) while `@expo/vector-icons` accepts only
 * `string | OpaqueColorValue`. Our tab tints are plain hex strings, so the
 * value is always a string at runtime — narrow it here, in one place.
 */
const iconColor = (color: ColorValue): string => color as string;

/**
 * Authenticated stack with bottom-tab navigation.
 *
 * Tabs are filtered by role permissions so a staff member never sees a
 * destination they cannot open — the database would deny it regardless.
 */
export default function AppLayout() {
  const { session, profile, initializing } = useAuth();
  const { colors } = useRcaTheme();

  if (initializing) return null;

  if (!session) return <Redirect href="/(auth)/login" />;
  if (profile && profile.status !== 'active') return <Redirect href="/(auth)/login" />;

  return (
    <Tabs
      screenOptions={{
        headerShown: true,
        headerStyle: { backgroundColor: colors.primaryDark },
        headerTintColor: colors.white,
        headerTitleStyle: { fontWeight: '600' },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="home-outline" color={iconColor(color)} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="tasks"
        options={{
          title: 'Tasks',
          href: profile && permissionGranted(profile.effective_permissions, 'task.view') ? undefined : null,
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="checkbox-outline" color={iconColor(color)} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="inventory"
        options={{
          title: 'Inventory',
          href: profile && permissionGranted(profile.effective_permissions, 'inventory.view') ? undefined : null,
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="cube-outline" color={iconColor(color)} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="notifications"
        options={{
          title: 'Alerts',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="notifications-outline" color={iconColor(color)} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="person-outline" color={iconColor(color)} size={size} />
          ),
        }}
      />
      {/* Reachable from Home but not shown as a tab. */}
      <Tabs.Screen name="announcements" options={{ href: null, title: 'Announcements' }} />
      <Tabs.Screen name="settings" options={{ href: null, title: 'Settings' }} />
    </Tabs>
  );
}
