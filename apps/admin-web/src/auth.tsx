import { setAdminZone } from './format';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, ApiError, type AdminProfile } from './api';

type AuthStatus = 'loading' | 'anonymous' | 'authenticated';

interface AuthContextValue {
  status: AuthStatus;
  admin: AdminProfile | null;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  has: (permission: string) => boolean;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [admin, setAdmin] = useState<AdminProfile | null>(null);

  const refresh = useCallback(async () => {
    try {
      const result = await api.me();
      setAdminZone(result.admin.timeZone);
      setAdmin(result.admin);
      setStatus('authenticated');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setAdmin(null);
        setStatus('anonymous');
        return;
      }
      // 网络或服务异常时保持未登录，界面会显示登录页与错误提示。
      setAdmin(null);
      setStatus('anonymous');
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const handler = () => {
      setAdmin(null);
      setStatus('anonymous');
    };
    window.addEventListener('admin:unauthorized', handler);
    return () => window.removeEventListener('admin:unauthorized', handler);
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const result = await api.login(username, password);
    setAdminZone(result.admin.timeZone);
    setAdmin(result.admin);
    setStatus('authenticated');
  }, []);

  const logout = useCallback(async () => {
    await api.logout();
    setAdmin(null);
    setStatus('anonymous');
  }, []);

  const has = useCallback(
    (permission: string) => Boolean(admin?.permissions.includes(permission)),
    [admin]
  );

  const value = useMemo(
    () => ({ status, admin, login, logout, has, refresh }),
    [status, admin, login, logout, has, refresh]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth 必须在 AuthProvider 内使用');
  return context;
}
