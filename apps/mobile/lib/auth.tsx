import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import type { Profile } from '@rca/types';
import { isPermissionCode, type PermissionCode } from '@rca/shared';
import { getSupabase } from './supabase';

export interface MobileProfile extends Profile {
  effective_permissions: PermissionCode[];
}

/**
 * Authentication context for the mobile app.
 *
 * Exposes the Supabase session plus the application profile (role, status).
 * Route guarding happens in the (app)/(auth) layout groups — a user without
 * a session never renders inside the authenticated stack.
 */

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: MobileProfile | null;
  /** True until the initial session restore completes. */
  initializing: boolean;
  signIn: (email: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const supabase = getSupabase();

  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<MobileProfile | null>(null);
  const [initializing, setInitializing] = useState(true);

  const loadProfile = useCallback(
    async (userId: string | undefined) => {
      if (!userId) {
        setProfile(null);
        return;
      }
      const { data } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();
      if (!data) {
        setProfile(null);
        return;
      }

      const { data: roleData, error: roleError } = await supabase
        .from('roles')
        .select('role_permissions(permission:permissions(code))')
        .eq('name', data.role)
        .maybeSingle();
      const effectivePermissions: PermissionCode[] = roleError
        ? []
        : ((roleData?.role_permissions ?? []) as {
            permission: { code: string }[] | { code: string } | null;
          }[])
            .flatMap((grant) =>
              Array.isArray(grant.permission)
                ? grant.permission.map((permission) => permission.code)
                : grant.permission
                  ? [grant.permission.code]
                  : [],
            )
            .filter(isPermissionCode);

      setProfile({ ...data, effective_permissions: effectivePermissions } as MobileProfile);
    },
    [supabase],
  );

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      await loadProfile(data.session?.user.id);
      setInitializing(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      void loadProfile(nextSession?.user.id);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [supabase, loadProfile]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<string | null> => {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        // Deliberately generic — never reveal whether an account exists.
        return error.message === 'Invalid login credentials'
          ? 'Incorrect email or password. Please try again.'
          : error.message;
      }
      void supabase.rpc('record_auth_event', { p_action: 'login' });
      return null;
    },
    [supabase],
  );

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setProfile(null);
  }, [supabase]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      initializing,
      signIn,
      signOut,
      refreshProfile: async () => loadProfile(session?.user.id),
    }),
    [session, profile, initializing, signIn, signOut, loadProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>');
  return context;
}
