import { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import {
  fetchCurrentUser,
  isValidAuthUser,
  loginUser,
  logoutUser,
  registerUser,
} from '../services/authService.js';

export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [signedOut, setSignedOut] = useState(false);

  useEffect(() => {
    let active = true;
    fetchCurrentUser()
      .then((current) => {
        if (active) setUser(current && isValidAuthUser(current) ? current : null);
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });

    function handleUnauthorized() {
      setUser(null);
    }
    window.addEventListener('bizflow:unauthorized', handleUnauthorized);
    return () => {
      active = false;
      window.removeEventListener('bizflow:unauthorized', handleUnauthorized);
    };
  }, []);

  const login = useCallback(async (credentials) => {
    const authenticatedUser = await loginUser(credentials);
    setSignedOut(false);
    setUser(authenticatedUser);
    return authenticatedUser;
  }, []);

  const register = useCallback(async (payload) => {
    const createdUser = await registerUser(payload);
    setSignedOut(false);
    setUser(null);
    return createdUser;
  }, []);

  const logout = useCallback(async () => {
    setSignedOut(true);
    try {
      await logoutUser();
    } finally {
      setUser(null);
    }
  }, []);

  const value = useMemo(() => ({
    user,
    isAuthenticated: isValidAuthUser(user),
    authLoading,
    signedOut,
    setUser,
    login,
    register,
    logout,
  }), [authLoading, login, logout, register, signedOut, user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
