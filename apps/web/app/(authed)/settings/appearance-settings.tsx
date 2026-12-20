'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme, type ThemeMode } from '@/components/theme-provider';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@rca/shared';

const OPTIONS: { mode: ThemeMode; label: string; hint: string; icon: typeof Sun }[] = [
  { mode: 'light', label: 'Light', hint: 'Bright interface for daylight work.', icon: Sun },
  { mode: 'dark', label: 'Jarvis darkness', hint: 'Deep-navy dark theme with a cyan accent.', icon: Moon },
  { mode: 'system', label: 'System', hint: 'Follows your device appearance automatically.', icon: Monitor },
];

/**
 * Appearance preferences (self-service). The choice is stored on this
 * device only — it never leaves the browser.
 */
export function AppearanceSettings() {
  const { mode, setMode } = useTheme();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Appearance</CardTitle>
        <CardDescription>
          How the dashboard looks on this device. You can also switch any time with the
          sun/moon button in the top bar.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Theme">
          {OPTIONS.map(({ mode: optionMode, label, hint, icon: Icon }) => {
            const selected = mode === optionMode;
            return (
              <button
                key={optionMode}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setMode(optionMode)}
                className={cn(
                  'focus-ring rounded-lg border p-4 text-left transition-colors',
                  selected
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-surface text-muted-foreground hover:border-border-strong hover:text-foreground',
                )}
              >
                <span className="flex items-center gap-2 text-sm font-semibold">
                  <Icon className="h-4 w-4" aria-hidden />
                  {label}
                </span>
                <span className="mt-1 block text-xs leading-relaxed">{hint}</span>
              </button>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
