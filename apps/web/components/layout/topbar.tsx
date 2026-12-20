'use client';

import { Bell, CalendarDays, LogOut, Menu, Search, User } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { createClient } from '@/lib/supabase/client';
import { getInitials } from '@rca/shared';
import type { Profile } from '@rca/types';

/** Top bar: mobile menu trigger, notifications shortcut, user menu, sign out. */
export function Topbar({
  profile,
  unreadCount,
  onOpenMenu,
  onToggleSidebar,
}: {
  profile: Profile;
  unreadCount: number;
  onOpenMenu: () => void;
  onToggleSidebar?: () => void;
}) {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const signOut = async () => {
    setSigningOut(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      router.replace('/login');
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-surface/95 px-4 backdrop-blur">
      <Button
        variant="ghost"
        size="icon"
        className="hidden lg:flex"
        onClick={onToggleSidebar}
        aria-label="Toggle sidebar"
        disabled={!onToggleSidebar}
      >
        <Menu className="h-5 w-5" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="lg:hidden"
        onClick={onOpenMenu}
        aria-label="Open navigation menu"
      >
        <Menu className="h-5 w-5" />
      </Button>

      <form
        action="/search"
        method="GET"
        role="search"
        className="relative hidden w-full max-w-xl flex-1 md:block"
      >
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <input
          name="q"
          type="search"
          placeholder="Search anything… (e.g. staff, tasks, inventory)"
          aria-label="Search staff, tasks and inventory"
          className="focus-ring h-9 w-full rounded-full border border-border bg-muted/60 pl-9 pr-3 text-sm placeholder:text-muted-foreground"
        />
      </form>
      <div className="flex-1 md:hidden" aria-hidden="true" />

      <Link
        href="/search"
        className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-ring md:hidden"
        aria-label="Search staff, tasks and inventory"
      >
        <Search className="h-5 w-5" />
      </Link>

      <Link
        href="/notifications"
        className="relative rounded-md p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-ring"
        aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
      >
        <Bell className="h-5 w-5" />
        {unreadCount > 0 && (
          <span
            className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-white"
            aria-hidden="true"
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </Link>

      <span className="hidden items-center sm:flex" role="img" aria-label="Rwanda">
        <span
          className="flex h-6 w-6 flex-col overflow-hidden rounded-full border border-border"
          aria-hidden="true"
        >
          <span className="flex-[2] bg-[#00A1DE]" />
          <span className="flex-1 bg-[#FAD165]" />
          <span className="flex-1 bg-[#20603D]" />
        </span>
        <span className="sr-only">Rwanda</span>
      </span>

      <div className="hidden items-center gap-2 text-xs text-muted-foreground xl:flex">
        <CalendarDays className="h-4 w-4" aria-hidden />
        {now ? (
          <span className="leading-tight">
            <span className="block font-medium text-foreground">
              {now.toLocaleDateString('en-GB', {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}
            </span>
            <span className="block">
              {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          </span>
        ) : (
          <span className="block h-8 w-36" aria-hidden="true" />
        )}
      </div>

      <ThemeToggle />

      <div className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen((open) => !open)}
          className="flex items-center gap-2 rounded-md p-1 transition-colors hover:bg-muted focus-ring"
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          aria-label="Account menu"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-xs font-semibold text-white">
            {getInitials(profile.first_name, profile.last_name)}
          </span>
          <span className="hidden max-w-[10rem] truncate text-sm font-medium sm:inline">
            {profile.first_name} {profile.last_name}
          </span>
        </button>

        {menuOpen && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} aria-hidden="true" />
            <div
              role="menu"
              className="absolute right-0 z-50 mt-2 w-56 overflow-hidden rounded-md border border-border bg-surface shadow-lg"
            >
              <div className="border-b border-border px-3 py-2">
                <p className="truncate text-sm font-medium">{profile.first_name} {profile.last_name}</p>
                <p className="truncate text-xs text-muted-foreground">{profile.email}</p>
              </div>
              <Link
                href="/settings?tab=profile"
                role="menuitem"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted focus-ring"
              >
                <User className="h-4 w-4" aria-hidden />
                My profile
              </Link>
              <button
                type="button"
                role="menuitem"
                onClick={signOut}
                disabled={signingOut}
                className="flex w-full items-center gap-2 px-3 py-2 text-sm text-destructive hover:bg-destructive-bg focus-ring disabled:opacity-50"
              >
                <LogOut className="h-4 w-4" aria-hidden />
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          </>
        )}
      </div>
    </header>
  );
}
