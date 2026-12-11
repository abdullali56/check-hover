/**
 * Admin Security & Password Protection Module
 * Requires Password "2026" to modify, add, edit, or delete any Settings & Mappings.
 */

import { useState, useEffect } from 'react';

const ADMIN_PASSWORD = '2026';
const SESSION_STORAGE_KEY = 'dxb_admin_auth_session';

let isAuthorizedGlobal = false;

// Check session storage on initialization if in browser
if (typeof window !== 'undefined') {
  try {
    isAuthorizedGlobal =
      sessionStorage.getItem(SESSION_STORAGE_KEY) === 'true' ||
      localStorage.getItem(SESSION_STORAGE_KEY) === 'true';
  } catch (e) {
    isAuthorizedGlobal = false;
  }
}

const listeners = new Set<(auth: boolean) => void>();

export const AdminAuth = {
  MASTER_PASSWORD: ADMIN_PASSWORD,

  isAuthorized(): boolean {
    if (typeof window !== 'undefined') {
      try {
        const stored =
          sessionStorage.getItem(SESSION_STORAGE_KEY) === 'true' ||
          localStorage.getItem(SESSION_STORAGE_KEY) === 'true';
        if (stored) isAuthorizedGlobal = true;
      } catch (e) {
        // ignore
      }
    }
    return isAuthorizedGlobal;
  },

  verifyAndLogin(password: string): { success: boolean; error?: string } {
    if (password.trim() === ADMIN_PASSWORD) {
      isAuthorizedGlobal = true;
      if (typeof window !== 'undefined') {
        try {
          sessionStorage.setItem(SESSION_STORAGE_KEY, 'true');
          localStorage.setItem(SESSION_STORAGE_KEY, 'true');
        } catch (e) {
          // ignore
        }
      }
      listeners.forEach((l) => l(true));
      return { success: true };
    }
    return { success: false, error: 'Incorrect password. Authorization required to modify settings.' };
  },

  logout(): void {
    isAuthorizedGlobal = false;
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.removeItem(SESSION_STORAGE_KEY);
        localStorage.removeItem(SESSION_STORAGE_KEY);
      } catch (e) {
        // ignore
      }
    }
    listeners.forEach((l) => l(false));
  },

  subscribe(callback: (auth: boolean) => void): () => void {
    listeners.add(callback);
    return () => listeners.delete(callback);
  },
};

export function useAdminAuth(): {
  isAuthorized: boolean;
  login: (password: string) => { success: boolean; error?: string };
  logout: () => void;
} {
  const [authorized, setAuthorized] = useState<boolean>(AdminAuth.isAuthorized());

  useEffect(() => {
    return AdminAuth.subscribe((auth) => setAuthorized(auth));
  }, []);

  return {
    isAuthorized: authorized,
    login: AdminAuth.verifyAndLogin,
    logout: AdminAuth.logout,
  };
}
