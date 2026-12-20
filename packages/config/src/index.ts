/**
 * Application configuration shared by web and mobile.
 *
 * Environment access is centralised here so that missing configuration fails
 * loudly during development instead of silently at runtime.
 */

/* ------------------------------------------------------------------ */
/* Routes                                                              */
/* ------------------------------------------------------------------ */

/** Web routes (Next.js App Router). */
export const WEB_ROUTES = {
  home: '/',
  login: '/login',
  forgotPassword: '/forgot-password',
  resetPassword: '/reset-password',
  dashboard: '/dashboard',
  staff: '/staff',
  staffDetail: (id: string) => `/staff/${id}`,
  departments: '/departments',
  departmentsDetail: (id: string) => `/departments/${id}`,
  tasks: '/tasks',
  taskDetail: (id: string) => `/tasks/${id}`,
  inventory: '/inventory',
  inventoryItem: (id: string) => `/inventory/${id}`,
  facilities: '/facilities',
  maintenance: '/maintenance',
  events: '/events',
  reports: '/reports',
  notifications: '/notifications',
  announcements: '/announcements',
  settings: '/settings',
  audit: '/settings/audit',
} as const;

/** Mobile routes (Expo Router). */
export const MOBILE_ROUTES = {
  login: '/(auth)/login',
  home: '/(app)',
  profile: '/(app)/profile',
  tasks: '/(app)/tasks',
  taskDetail: (id: string) => `/(app)/tasks/${id}`,
  submitTask: (id: string) => `/(app)/tasks/${id}/submit`,
  inventory: '/(app)/inventory',
  notifications: '/(app)/notifications',
  announcements: '/(app)/announcements',
  settings: '/(app)/settings',
} as const;

/* ------------------------------------------------------------------ */
/* Navigation                                                          */
/* ------------------------------------------------------------------ */

export interface NavItem {
  label: string;
  href: string;
  /** Permission required to see this entry (hidden otherwise). */
  permission?: string;
  icon: string;
}

/** Primary sidebar navigation for the web dashboard. */
export const PRIMARY_NAV: NavItem[] = [
  { label: 'Dashboard', href: WEB_ROUTES.dashboard, icon: 'layout-dashboard' },
  { label: 'Staff', href: WEB_ROUTES.staff, icon: 'users', permission: 'staff.view' },
  { label: 'Departments', href: WEB_ROUTES.departments, icon: 'building-2', permission: 'department.view' },
  { label: 'Tasks', href: WEB_ROUTES.tasks, icon: 'list-checks', permission: 'task.view' },
  { label: 'Inventory', href: WEB_ROUTES.inventory, icon: 'package', permission: 'inventory.view' },
  { label: 'Facilities', href: WEB_ROUTES.facilities, icon: 'landmark', permission: 'facility.view' },
  { label: 'Maintenance', href: WEB_ROUTES.maintenance, icon: 'wrench', permission: 'facility.view' },
  { label: 'Events', href: WEB_ROUTES.events, icon: 'calendar-days', permission: 'event.view' },
  { label: 'Reports', href: WEB_ROUTES.reports, icon: 'bar-chart-3', permission: 'report.view' },
  { label: 'Announcements', href: WEB_ROUTES.announcements, icon: 'megaphone', permission: 'event.view' },
  { label: 'Settings', href: WEB_ROUTES.settings, icon: 'settings', permission: 'settings.manage' },
];

/* ------------------------------------------------------------------ */
/* Business constants                                                  */
/* ------------------------------------------------------------------ */

/** Days before a due date that a "due soon" reminder fires. */
export const DUE_SOON_DAYS = 2;

/** Maximum upload size for task attachments (bytes). */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

/** Allowed attachment MIME types (server must re-verify). */
export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
] as const;

/** Avatar upload constraints. */
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB
export const ALLOWED_AVATAR_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

/** Default page size for paginated lists. */
export const DEFAULT_PAGE_SIZE = 20;

/** Pagination window for numbered page controls. */
export const MAX_PAGE_SIZE = 100;

/** Rate limits (per IP/user window) for sensitive endpoints. */
export const RATE_LIMITS = {
  login: { windowSeconds: 300, maxAttempts: 5 },
  passwordReset: { windowSeconds: 900, maxAttempts: 3 },
  export: { windowSeconds: 60, maxAttempts: 5 },
} as const;

/* ------------------------------------------------------------------ */
/* Environment                                                         */
/* ------------------------------------------------------------------ */

export interface WebEnv {
  NEXT_PUBLIC_SUPABASE_URL: string;
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  NEXT_PUBLIC_APP_URL: string;
}

/**
 * Read web environment variables. Throws when a required value is missing so
 * misconfiguration is caught at boot, not by a cryptic runtime failure.
 */
export function getWebEnv(source: Record<string, string | undefined> = process.env): WebEnv {
  const required = [
    'NEXT_PUBLIC_SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
    'NEXT_PUBLIC_APP_URL',
  ] as const;
  const missing = required.filter((key) => !source[key]);
  if (missing.length > 0) {
    throw new Error(
      `[config] Missing required environment variables: ${missing.join(', ')}. ` +
        `Copy .env.example to .env.local and fill in your Supabase project values.`,
    );
  }
  return {
    NEXT_PUBLIC_SUPABASE_URL: source.NEXT_PUBLIC_SUPABASE_URL!,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: source.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    SUPABASE_SERVICE_ROLE_KEY: source.SUPABASE_SERVICE_ROLE_KEY,
    NEXT_PUBLIC_APP_URL: source.NEXT_PUBLIC_APP_URL!,
  };
}
