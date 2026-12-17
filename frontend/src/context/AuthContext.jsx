import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getStoredToken, setStoredToken } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [dataSource, setDataSource] = useState('synthetic_demo');
  const [authMode, setAuthMode] = useState('demo_auth');
  const [loading, setLoading] = useState(true);

  const refreshMe = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const res = await api.getMe();
      setUser(res.user);
      setDataSource(res.dataSource || 'synthetic_demo');
      setAuthMode(res.authMode || 'demo_auth');
    } catch {
      setStoredToken('');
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
    setStoredToken(res.token, rememberMe);
    setUser(res.user);
    setDataSource(res.dataSource || 'synthetic_demo');
    setAuthMode(res.authMode || 'demo_auth');
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      if (getStoredToken()) {
        await api.logout();
      }
    } catch {
      // ignore logout error
    } finally {
      setStoredToken('');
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
