import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { getIdTokenResult, onIdTokenChanged } from 'firebase/auth';
import { getFirebaseAuth, signInWithGoogle, signOutFirebase } from '../storage/firebase';

type AuthState = {
  isAuthReady: boolean;
  user: User | null;
  userEmail: string | null;
  isAdmin: boolean;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshClaims: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [{ isAuthReady, user, isAdmin }, setIdentity] = useState({
    isAuthReady: false,
    user: null as User | null,
    isAdmin: false,
  });

  useEffect(() => {
    const auth = getFirebaseAuth();
    if (!auth) {
      setIdentity({ isAuthReady: true, user: null, isAdmin: false });
      return;
    }

    let revision = 0;
    const unsubscribe = onIdTokenChanged(auth, async nextUser => {
      const current = ++revision;
      if (!nextUser) {
        setIdentity({ isAuthReady: true, user: null, isAdmin: false });
        return;
      }
      setIdentity(previous => previous.user?.uid === nextUser.uid
        ? previous
        : { isAuthReady: false, user: nextUser, isAdmin: false });
      const claims = await getIdTokenResult(nextUser, false).catch(() => null);
      if (current !== revision) return;
      setIdentity({ isAuthReady: true, user: nextUser, isAdmin: claims?.claims.admin === true });
    });

    return () => { revision++; unsubscribe(); };
  }, []);

  const value = useMemo<AuthState>(() => {
    return {
      isAuthReady,
      user,
      userEmail: user?.email ?? null,
      isAdmin,
      loginWithGoogle: async () => {
        await signInWithGoogle();
        // onIdTokenChanged will update user/admin status
      },
      logout: async () => {
        await signOutFirebase();
        // onIdTokenChanged will update state
      },
      refreshClaims: async () => {
        if (!user) return;
        await user.getIdToken(true);
      },
    };
  }, [isAuthReady, user, isAdmin]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}

