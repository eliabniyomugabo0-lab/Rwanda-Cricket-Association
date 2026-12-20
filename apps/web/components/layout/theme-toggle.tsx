'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTheme, type ThemeMode } from '@/components/theme-provider';

const MODE_LABEL: Record<ThemeMode, string> = {
  light: 'Light theme',
  dark: 'Jarvis darkness (dark theme)',
  system: 'System theme',
};

const MODE_ICON: Record<ThemeMode, typeof Sun> = {
  light: Sun,
  dark: Moon,
  system: Monitor,
};

/**
 * Top-bar theme switcher. Clicking cycles Light → Jarvis darkness → System
 * → Light…; the choice is remembered on this device (see ThemeProvider).
 */
export function ThemeToggle() {
  const { mode, cycleMode } = useTheme();
  const [mounted, setMounted] = useState(false);

  // The mode comes from localStorage, which the server cannot see — render a
  // neutral placeholder until hydration has read it (avoids icon mismatch).
  useEffect(() => setMounted(true), []);

  const Icon = MODE_ICON[mode];
  const label = MODE_LABEL[mode];

  return (
    <button
      type="button"
      onClick={cycleMode}
      className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-ring"
      aria-label={`Theme: ${label}. Activate to change theme.`}
      title={`Theme: ${label} — click to switch`}
    >
      {mounted ? <Icon className="h-5 w-5" aria-hidden /> : <span className="block h-5 w-5" aria-hidden />}
    </button>
  );
}
