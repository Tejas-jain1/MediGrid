import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  api,
  getStoredRefreshToken,
  getStoredToken,
  setStoredToken,
} from '../api/client';
import { hasFrontendSupabase, supabaseFrontend } from '../lib/supabase';

const AuthContext = createContext(null);

async function syncSupabaseRealtimeSession(accessToken, refreshToken) {
  if (!hasFrontendSupabase || !supabaseFrontend || !accessToken) return;
  try {
    supabaseFrontend.realtime.setAuth(accessToken);
    if (refreshToken) {
      await supabaseFrontend.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
    }
  } catch {
    // ignore realtime session sync errors
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [dataSource, setDataSource] = useState('supabase');
  const [authMode, setAuthMode] = useState('supabase_auth');
  const [loading, setLoading] = useState(true);

  const refreshMe = useCallback(async () => {
    const token = getStoredToken();
    const refreshToken = getStoredRefreshToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      await syncSupabaseRealtimeSession(token, refreshToken);
      const res = await api.getMe();
      setUser(res.user);
      setDataSource(res.dataSource || 'supabase');
      setAuthMode(res.authMode || 'supabase_auth');
    } catch {
      setStoredToken('', true, '');
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  const login = useCallback(async ({ email, password, rememberMe }) => {
    const res = await api.login({ email, password, rememberMe });
    setStoredToken(res.token, rememberMe, res.refreshToken || '');
    await syncSupabaseRealtimeSession(res.token, res.refreshToken);
    setUser(res.user);
    setDataSource(res.dataSource || 'supabase');
    setAuthMode(res.authMode || 'supabase_auth');
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      if (getStoredToken()) {
        await api.logout();
      }
      if (hasFrontendSupabase && supabaseFrontend) {
        await supabaseFrontend.auth.signOut().catch(() => {});
      }
    } catch {
      // ignore logout error
    } finally {
      setStoredToken('', true, '');
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        dataSource,
        setDataSource,
        authMode,
        loading,
        login,
        logout,
        refreshMe,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
