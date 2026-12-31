import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { User } from '../types';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (input: { organizationSlug: string; email: string; password: string }) => Promise<User>;
  register: (input: {
    organizationSlug: string;
    fullName: string;
    email: string;
    password: string;
    phone?: string;
  }) => Promise<User>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiRequest<{ user: User }>('/api/auth/me');
      setUser(data.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = useCallback(
    async (input: { organizationSlug: string; email: string; password: string }) => {
      const data = await apiRequest<{ user: User }>('/api/auth/login', {
        method: 'POST',
        body: input,
        skipAuthRefresh: true,
      });
      setUser(data.user);
      return data.user;
    },
    []
  );

  const register = useCallback(
    async (input: {
      organizationSlug: string;
      fullName: string;
      email: string;
      password: string;
      phone?: string;
    }) => {
      const data = await apiRequest<{ user: User }>('/api/auth/register', {
        method: 'POST',
        body: input,
        skipAuthRefresh: true,
      });
      setUser(data.user);
      return data.user;
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST', skipAuthRefresh: true });
    } finally {
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
