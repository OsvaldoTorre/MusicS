import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  getMe,
  guestJoinRoom,
  login as apiLogin,
  logout as apiLogout,
  readGuest,
  writeGuest,
} from '../api/client';
import type { GuestSession, User } from '../api/client';

interface AuthState {
  me: User | null;
  guest: GuestSession | null;
  loading: boolean;
  isGuest: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  guestJoin: (code: string, nickname: string) => Promise<void>;
  exitGuest: () => void;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<User | null>(null);
  const [guest, setGuest] = useState<GuestSession | null>(() => readGuest());
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const user = await getMe();
      setMe(user);
    } catch {
      setMe(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Invitado: no hay sesión de usuario; /api/me daría 401 y no pasa
    // nada: el token de invitado ya está guardado y vale para
    // /api/tracks, /api/tracks/:id, /api/cover/:id y su sala.
    if (readGuest()) {
      setLoading(false);
      return;
    }
    void refresh();
  }, [refresh]);

  const login = useCallback(async (username: string, password: string) => {
    await apiLogin(username, password);
    writeGuest(null);
    setGuest(null);
    const user = await getMe();
    setMe(user);
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiLogout();
    } catch {
      /* la sesión ya no existía */
    }
    setMe(null);
  }, []);

  const guestJoin = useCallback(async (code: string, nickname: string) => {
    const data = await guestJoinRoom(code, nickname);
    const session: GuestSession = {
      guestToken: data.guestToken,
      roomCode: data.roomCode,
      nickname: data.nickname,
      guestId: data.guestId,
    };
    writeGuest(session);
    setGuest(session);
    setMe(null);
  }, []);

  const exitGuest = useCallback(() => {
    writeGuest(null);
    setGuest(null);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      me,
      guest,
      loading,
      isGuest: !!guest && !me,
      login,
      logout,
      guestJoin,
      exitGuest,
      refresh,
    }),
    [me, guest, loading, login, logout, guestJoin, exitGuest, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth fuera de AuthProvider');
  return ctx;
}
