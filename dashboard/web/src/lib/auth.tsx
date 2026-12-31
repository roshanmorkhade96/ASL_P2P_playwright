// Who is signed in. The server decides every permission; this only hides controls a person cannot use.
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { AuthState } from '@shared/types';
import { useApi } from './api';

interface AuthContext {
  auth: AuthState | null;
  reload: () => void;
  can: (permission: string) => boolean;
}

const Ctx = createContext<AuthContext>({ auth: null, reload: () => undefined, can: () => false });

export function AuthProvider({ children }: { children: ReactNode }) {
  const { data, reload } = useApi<AuthState>('/api/auth/me');
  const value = useMemo(
    () => ({ auth: data, reload, can: (p: string) => !!data?.user?.permissions.includes(p) }),
    [data, reload],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
