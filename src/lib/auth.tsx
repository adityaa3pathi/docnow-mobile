import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { isAxiosError } from 'axios';

import type { SignupBody } from '@/lib/account/auth-forms';
import { api, clearTokens, hasTokens, saveTokens, setSessionExpiredHandler } from '@/lib/api';
import { clearPushRegistration, unregisterPushToken } from '@/lib/push-registration';
import { claimUserStorage, clearUserStorage } from '@/lib/user-storage';

export type User = {
  id: string;
  name: string | null;
  mobile: string;
  email: string | null;
  role: 'USER' | 'MANAGER' | 'SUPER_ADMIN' | 'DOCTOR';
};

type AuthState = {
  user: User | null;
  loading: boolean;
  /** Signed in, but DocNow could not be reached at launch; the session is kept. */
  offline: boolean;
  retry: () => void;
  sendOtp: (mobile: string) => Promise<void>;
  verifyOtp: (mobile: string, code: string) => Promise<void>;
  loginWithPassword: (mobile: string, password: string) => Promise<void>;
  sendSignupOtp: (mobile: string, email?: string) => Promise<void>;
  signUp: (body: SignupBody) => Promise<void>;
  sendResetOtp: (mobile: string) => Promise<void>;
  resetPassword: (mobile: string, code: string, newPassword: string) => Promise<void>;
  /** Picks up a name or email changed in Edit profile without a sign-out. */
  reloadUser: () => Promise<void>;
  signOut: () => Promise<void>;
  signOutEverywhere: () => Promise<void>;
  /** Deletes the account on the server, then signs out and clears this phone like signOut. */
  deleteAccount: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  // Every sign-out path ends here. Nothing in it may stop the sign-out: the session and everything
  // the account left on the phone (notes, drafts, support chat, ...) go, each on its own.
  const forget = useCallback(async () => {
    try {
      await clearTokens();
    } catch {
      // clearUserStorage below removes the tokens again, key by key.
    }
    try {
      await clearUserStorage();
    } finally {
      setUser(null);
    }
  }, []);

  const signOut = useCallback(async () => {
    // First, while the session is still valid: stop this phone receiving the account's notifications.
    await unregisterPushToken();
    try {
      await api.post('/api/auth/logout');
    } catch {
      // Local sign-out must work even when offline or the token is dead.
    }
    await forget();
  }, [forget]);

  // Ends every session in the family, so a lost phone loses its access too.
  // A failed logout-all throws so the screen can say so, and the session is kept.
  const signOutEverywhere = useCallback(async () => {
    // First, while the session is still valid, as in signOut.
    await unregisterPushToken();
    await api.post('/api/auth/logout-all');
    await forget();
  }, [forget]);

  const deleteAccount = useCallback(async () => {
    await api.delete('/api/profile');
    // The server already dropped this phone's push token; skip the call that would now be refused.
    await clearPushRegistration();
    await signOut();
  }, [signOut]);

  useEffect(() => {
    setSessionExpiredHandler(() => setUser(null));
  }, []);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        if (await hasTokens()) {
          const { data } = await api.get('/api/auth/me');
          if (!live) return;
          await claimUserStorage(data.user.id);
          if (!live) return;
          setUser(data.user);
        }
        if (live) setOffline(false);
      } catch (e) {
        if (!live) return;
        // No connection or a server fault says nothing about the session: keep it and offer a retry
        // instead of sending a signed-in patient to the OTP screen they can't use offline.
        const unreachable = isAxiosError(e) && (!e.response || e.response.status >= 500);
        setOffline(unreachable && (await hasTokens()));
        setUser(null);
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [attempt]);

  const reloadUser = useCallback(async () => {
    const { data } = await api.get('/api/auth/me');
    setUser(data.user);
  }, []);

  /**
   * Stores the new tokens, then reads the account back so the role is never missing. Anything a
   * different account left on the phone goes before any screen can read it.
   */
  const adoptSession = useCallback(async (data: { accessToken: string; refreshToken: string }) => {
    await saveTokens(data.accessToken, data.refreshToken);
    const { data: me } = await api.get('/api/auth/me');
    await claimUserStorage(me.user.id);
    setUser(me.user);
  }, []);

  const sendOtp = useCallback(async (mobile: string) => {
    await api.post('/api/auth/login/send-otp', { mobile });
  }, []);

  const verifyOtp = useCallback(
    async (mobile: string, code: string) => {
      const { data } = await api.post('/api/auth/login/verify-otp', { mobile, code });
      await adoptSession(data);
    },
    [adoptSession],
  );

  const loginWithPassword = useCallback(
    async (mobile: string, password: string) => {
      const { data } = await api.post('/api/auth/login/password', { mobile, password });
      await adoptSession(data);
    },
    [adoptSession],
  );

  const sendSignupOtp = useCallback(async (mobile: string, email?: string) => {
    await api.post('/api/auth/signup/send-otp', { mobile, ...(email ? { email } : {}) });
  }, []);

  const signUp = useCallback(
    async (body: SignupBody) => {
      const { data } = await api.post('/api/auth/signup/verify', body);
      await adoptSession(data);
    },
    [adoptSession],
  );

  const sendResetOtp = useCallback(async (mobile: string) => {
    await api.post('/api/auth/forgot-password/send-otp', { mobile });
  }, []);

  const resetPassword = useCallback(async (mobile: string, code: string, newPassword: string) => {
    await api.post('/api/auth/forgot-password/verify-reset', { mobile, code, newPassword });
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      offline,
      retry,
      sendOtp,
      verifyOtp,
      loginWithPassword,
      sendSignupOtp,
      signUp,
      sendResetOtp,
      resetPassword,
      reloadUser,
      signOut,
      signOutEverywhere,
      deleteAccount,
    }),
    [
      user,
      loading,
      offline,
      retry,
      sendOtp,
      verifyOtp,
      loginWithPassword,
      sendSignupOtp,
      signUp,
      sendResetOtp,
      resetPassword,
      reloadUser,
      signOut,
      signOutEverywhere,
      deleteAccount,
    ],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
