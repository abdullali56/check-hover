/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import type { DesignStudioTheme } from '../types/designStudio';

export type UserTheme = 'dxb-light' | 'dxb-dark';
export type AppTheme = UserTheme;

export type AppFontFamily = 'jakarta' | 'inter' | 'space' | 'plex';
export type AppDensity = 'compact' | 'comfortable' | 'spacious';
export type AppAccentColor = 'amber' | 'emerald' | 'sky' | 'gold' | 'rose' | 'violet';

export interface UserLayoutPreferences {
  accentColor?: AppAccentColor;
  fontFamily?: AppFontFamily;
  density?: AppDensity;
  [key: string]: any;
}

export interface RecentModuleEntry {
  moduleId: string;
  openedAt: number;
}

export const DEFAULT_FAVORITE_MODULES: string[] = [
  'paging_placard',
  'action_plan',
  'itt_bus_teams_converter',
  'google_excel',
  'notebook_text',
];

export const DEFAULT_MODULE_SHORTCUTS: Record<string, string> = {
  'ALT+1': 'paging_placard',
  'ALT+2': 'action_plan',
  'ALT+3': 'itt_bus_teams_converter',
  'ALT+5': 'google_excel',
  'ALT+6': 'notebook_text',
};

export interface UserPreferences {
  userId: string;
  theme: UserTheme;
  fontSize: string;
  layoutPreferences: UserLayoutPreferences;
  workspacePreferences: Record<string, any>;
}

export interface DxbThemeConfig {
  id: UserTheme;
  name: string;
  tagline: string;
  styleDesc: string;
  colors: {
    bg: string;
    card: string;
    border: string;
    text: string;
    secondaryText: string;
    accent: string;
    selected: string;
    selectedText: string;
  };
}

export const DXB_OPS_THEMES: DxbThemeConfig[] = [
  {
    id: 'dxb-dark',
    name: '🌙 DXB OPS Dark',
    tagline: 'Personal Preference · Airport Operations Control Center Dark Mode',
    styleDesc: 'Deep midnight operations control room aesthetics with high-visibility amber accents',
    colors: {
      bg: '#050B17',
      card: '#071225',
      border: '#1A2A45',
      text: '#FFFFFF',
      secondaryText: '#94A3B8',
      accent: '#F5A300',
      selected: '#F5A300',
      selectedText: '#000000',
    },
  },
  {
    id: 'dxb-light',
    name: '☀ DXB OPS Light',
    tagline: 'Personal Preference · High Contrast Daylight Operations Mode',
    styleDesc: 'Clean, minimal, high-readability daylight operations dashboard with emerald & blue indicators',
    colors: {
      bg: '#F1F5F9',
      card: '#FFFFFF',
      border: '#E2E8F0',
      text: '#0F172A',
      secondaryText: '#475569',
      accent: '#2563EB',
      selected: '#DBEAFE',
      selectedText: '#1D4ED8',
    },
  },
];

export const DXB_THEME_IDS: UserTheme[] = ['dxb-dark', 'dxb-light'];

const USER_PREFS_STORAGE_KEY = 'dxb_user_preferences_v1';
const USER_DESIGN_THEMES_STORAGE_KEY = 'dxb_user_design_themes_v1';
const ACTIVE_USER_STORAGE_KEY = 'dxb_active_pref_user_id_v1';
const LEGACY_USER_PROFILE_KEY = 'dxb_aocc_chat_user_profile_v2';
const LEGACY_CLIENT_ID_KEY = 'dxb_aocc_client_id';
const DEFAULT_USER_ID = 'guest';

export function normalizeUserTheme(rawTheme: unknown): UserTheme {
  return rawTheme === 'dxb-dark' ? 'dxb-dark' : 'dxb-light';
}

export function createDefaultUserPreferences(userId: string): UserPreferences {
  const cleanUserId = (userId || DEFAULT_USER_ID).trim() || DEFAULT_USER_ID;
  return {
    userId: cleanUserId,
    theme: 'dxb-light',
    fontSize: 'md',
    layoutPreferences: {
      accentColor: 'amber',
      fontFamily: 'jakarta',
      density: 'comfortable',
    },
    workspacePreferences: {},
  };
}

function sanitizePreferencesRecord(userId: string, raw: any): UserPreferences {
  const defaults = createDefaultUserPreferences(userId);
  if (!raw || typeof raw !== 'object') return defaults;
  return {
    userId: defaults.userId,
    theme: normalizeUserTheme(raw.theme),
    fontSize: typeof raw.fontSize === 'string' && raw.fontSize.trim() ? raw.fontSize.trim() : defaults.fontSize,
    layoutPreferences: {
      ...defaults.layoutPreferences,
      ...(raw.layoutPreferences && typeof raw.layoutPreferences === 'object' ? raw.layoutPreferences : {}),
    },
    workspacePreferences: {
      ...(raw.workspacePreferences && typeof raw.workspacePreferences === 'object' ? raw.workspacePreferences : {}),
    },
  };
}

function resolveInitialUserId(): string {
  if (typeof window === 'undefined') return DEFAULT_USER_ID;
  try {
    const rawUser = localStorage.getItem(LEGACY_USER_PROFILE_KEY);
    if (rawUser) {
      const parsed = JSON.parse(rawUser);
      if (parsed?.hasJoined !== false && parsed?.id && String(parsed.id).trim()) {
        return String(parsed.id).trim();
      }
    }
    const savedActive = localStorage.getItem(ACTIVE_USER_STORAGE_KEY);
    if (savedActive && savedActive.trim()) {
      return savedActive.trim();
    }
    const cid = localStorage.getItem(LEGACY_CLIENT_ID_KEY);
    if (cid && cid.trim()) {
      return cid.trim();
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_USER_ID;
}

function loadPersistedPreferencesMap(): Record<string, UserPreferences> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(USER_PREFS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const result: Record<string, UserPreferences> = {};
        Object.entries(parsed).forEach(([uid, record]) => {
          if (uid && uid.trim()) {
            result[uid.trim()] = sanitizePreferencesRecord(uid.trim(), record);
          }
        });
        return result;
      }
    }
  } catch {
    // ignore corrupted local storage
  }
  return {};
}

function persistPreferencesMap(map: Record<string, UserPreferences>): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(USER_PREFS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

let activeUserId: string = resolveInitialUserId();
let preferencesByUser: Record<string, UserPreferences> = loadPersistedPreferencesMap();
let designThemesByUser: Record<string, DesignStudioTheme[]> = loadPersistedDesignThemesMap();
const listeners = new Set<() => void>();

function loadPersistedDesignThemesMap(): Record<string, DesignStudioTheme[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(USER_DESIGN_THEMES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const result: Record<string, DesignStudioTheme[]> = {};
        Object.entries(parsed).forEach(([uid, list]) => {
          if (uid && uid.trim() && Array.isArray(list)) {
            result[uid.trim()] = list.filter((t) => t && typeof t === 'object' && typeof t.id === 'string');
          }
        });
        return result;
      }
    }
  } catch {
    // ignore corrupted local storage
  }
  return {};
}

function persistDesignThemesMap(map: Record<string, DesignStudioTheme[]>): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(USER_DESIGN_THEMES_STORAGE_KEY, JSON.stringify(map));
    // Also mirror per-user logical path userPreferences/{userId}/themes
    Object.entries(map).forEach(([uid, themes]) => {
      localStorage.setItem(`userPreferences/${uid}/themes`, JSON.stringify(themes));
    });
  } catch {
    // ignore storage quota errors
  }
}

// Ensure active user always has a materialized record
if (!preferencesByUser[activeUserId]) {
  preferencesByUser[activeUserId] = createDefaultUserPreferences(activeUserId);
}

function notifyListeners(): void {
  queueMicrotask(() => {
    listeners.forEach((listener) => listener());
  });
}

/**
 * DXB OPS Per-User Preferences Store
 *
 * Strictly client-local and keyed by userId.
 * Never writes theme to shared operational settings, server APIs, WebSockets, or team/workspace shared state.
 */
export const UserPreferencesStore = {
  getActiveUserId: (): string => activeUserId,

  setActiveUser: (userId: string): UserPreferences => {
    const nextId = (userId || DEFAULT_USER_ID).trim() || DEFAULT_USER_ID;
    const isChanged = activeUserId !== nextId;
    activeUserId = nextId;

    if (!preferencesByUser[nextId]) {
      preferencesByUser = {
        ...preferencesByUser,
        [nextId]: createDefaultUserPreferences(nextId),
      };
      persistPreferencesMap(preferencesByUser);
    }

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(ACTIVE_USER_STORAGE_KEY, nextId);
      } catch {
        // ignore
      }
    }

    if (isChanged) {
      notifyListeners();
    }
    return preferencesByUser[nextId];
  },

  getUserPreferences: (userId?: string): UserPreferences => {
    const targetId = (userId || activeUserId || DEFAULT_USER_ID).trim() || DEFAULT_USER_ID;
    if (!preferencesByUser[targetId]) {
      preferencesByUser = {
        ...preferencesByUser,
        [targetId]: createDefaultUserPreferences(targetId),
      };
      persistPreferencesMap(preferencesByUser);
    }
    return preferencesByUser[targetId];
  },

  getCurrentUserPreferences: (): UserPreferences => {
    return UserPreferencesStore.getUserPreferences(activeUserId);
  },

  updateUserPreferences: (
    updates: Partial<Omit<UserPreferences, 'userId'>>,
    userId?: string
  ): UserPreferences => {
    const targetId = (userId || activeUserId || DEFAULT_USER_ID).trim() || DEFAULT_USER_ID;
    const current = UserPreferencesStore.getUserPreferences(targetId);

    const nextRecord: UserPreferences = {
      userId: targetId,
      theme: updates.theme !== undefined ? normalizeUserTheme(updates.theme) : current.theme,
      fontSize:
        typeof updates.fontSize === 'string' && updates.fontSize.trim()
          ? updates.fontSize.trim()
          : current.fontSize,
      layoutPreferences: updates.layoutPreferences
        ? { ...current.layoutPreferences, ...updates.layoutPreferences }
        : current.layoutPreferences,
      workspacePreferences: updates.workspacePreferences
        ? { ...current.workspacePreferences, ...updates.workspacePreferences }
        : current.workspacePreferences,
    };

    preferencesByUser = {
      ...preferencesByUser,
      [targetId]: nextRecord,
    };
    persistPreferencesMap(preferencesByUser);
    notifyListeners();
    return nextRecord;
  },

  setTheme: (theme: UserTheme, userId?: string): UserPreferences => {
    return UserPreferencesStore.updateUserPreferences({ theme: normalizeUserTheme(theme) }, userId);
  },

  setFontSize: (fontSize: string, userId?: string): UserPreferences => {
    return UserPreferencesStore.updateUserPreferences({ fontSize }, userId);
  },

  setLayoutPreferences: (
    layoutPreferences: Partial<UserLayoutPreferences>,
    userId?: string
  ): UserPreferences => {
    return UserPreferencesStore.updateUserPreferences({ layoutPreferences }, userId);
  },

  setWorkspacePreferences: (
    workspacePreferences: Record<string, any>,
    userId?: string
  ): UserPreferences => {
    return UserPreferencesStore.updateUserPreferences({ workspacePreferences }, userId);
  },

  getSelectedArrivalAreas: (userId?: string): string[] => {
    const prefs = UserPreferencesStore.getUserPreferences(userId);
    const saved = prefs.workspacePreferences?.selectedArrivalAreas;
    if (Array.isArray(saved)) {
      return saved.filter((s): s is string => typeof s === 'string' && Boolean(s.trim()));
    }
    return [];
  },

  setSelectedArrivalAreas: (areas: string[], userId?: string): UserPreferences => {
    const current = UserPreferencesStore.getUserPreferences(userId);
    const cleanAreas = Array.from(new Set(areas.filter((s) => typeof s === 'string' && Boolean(s.trim()))));
    return UserPreferencesStore.updateUserPreferences(
      {
        workspacePreferences: {
          ...(current.workspacePreferences || {}),
          selectedArrivalAreas: cleanAreas,
        },
      },
      userId
    );
  },

  getFavoriteModules: (userId?: string): string[] => {
    const prefs = UserPreferencesStore.getUserPreferences(userId);
    const saved = prefs.workspacePreferences?.favoriteModules;
    if (Array.isArray(saved)) {
      return Array.from(
        new Set(
          saved
            .filter((id): id is string => typeof id === 'string' && Boolean(id.trim()))
            .map((id) => (id === 'itt_bus' ? 'itt_bus_teams_converter' : id))
        )
      );
    }
    return [...DEFAULT_FAVORITE_MODULES];
  },

  setFavoriteModules: (moduleIds: string[], userId?: string): UserPreferences => {
    const current = UserPreferencesStore.getUserPreferences(userId);
    const cleanIds = Array.from(new Set(moduleIds.filter((id) => typeof id === 'string' && Boolean(id.trim()))));
    return UserPreferencesStore.updateUserPreferences(
      {
        workspacePreferences: {
          ...(current.workspacePreferences || {}),
          favoriteModules: cleanIds,
        },
      },
      userId
    );
  },

  toggleFavoriteModule: (moduleId: string, userId?: string): UserPreferences => {
    const currentFavs = UserPreferencesStore.getFavoriteModules(userId);
    const nextFavs = currentFavs.includes(moduleId)
      ? currentFavs.filter((id) => id !== moduleId)
      : [...currentFavs, moduleId];
    return UserPreferencesStore.setFavoriteModules(nextFavs, userId);
  },

  getRecentModules: (userId?: string): RecentModuleEntry[] => {
    const prefs = UserPreferencesStore.getUserPreferences(userId);
    const saved = prefs.workspacePreferences?.recentModules;
    if (!Array.isArray(saved)) return [];
    const seen = new Set<string>();
    return saved
      .filter(
        (item): item is RecentModuleEntry =>
          Boolean(item) &&
          typeof item.moduleId === 'string' &&
          Boolean(item.moduleId.trim()) &&
          typeof item.openedAt === 'number'
      )
      .map((item) => ({
        ...item,
        moduleId: item.moduleId === 'itt_bus' ? 'itt_bus_teams_converter' : item.moduleId,
      }))
      .sort((a, b) => b.openedAt - a.openedAt)
      .filter((item) => {
        if (seen.has(item.moduleId)) return false;
        seen.add(item.moduleId);
        return true;
      });
  },

  recordRecentModule: (moduleId: string, userId?: string, maxItems = 8): UserPreferences => {
    const cleanId = (moduleId || '').trim();
    if (!cleanId) return UserPreferencesStore.getUserPreferences(userId);
    const current = UserPreferencesStore.getUserPreferences(userId);
    const existing = UserPreferencesStore.getRecentModules(userId);
    const filtered = existing.filter((entry) => entry.moduleId !== cleanId);
    const nextRecent: RecentModuleEntry[] = [
      { moduleId: cleanId, openedAt: Date.now() },
      ...filtered,
    ].slice(0, maxItems);

    return UserPreferencesStore.updateUserPreferences(
      {
        workspacePreferences: {
          ...(current.workspacePreferences || {}),
          recentModules: nextRecent,
        },
      },
      userId
    );
  },

  getModuleShortcuts: (userId?: string): Record<string, string> => {
    const prefs = UserPreferencesStore.getUserPreferences(userId);
    const saved = prefs.workspacePreferences?.moduleShortcuts;
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      const clean: Record<string, string> = {};
      Object.entries(saved).forEach(([key, val]) => {
        if (typeof key === 'string' && typeof val === 'string' && key.trim() && val.trim()) {
          const cleanVal = val.trim();
          clean[key.trim().toUpperCase()] =
            cleanVal === 'itt_bus' ? 'itt_bus_teams_converter' : cleanVal;
        }
      });
      return clean;
    }
    return { ...DEFAULT_MODULE_SHORTCUTS };
  },

  setModuleShortcut: (
    shortcutKey: string,
    moduleId: string | null,
    userId?: string
  ): UserPreferences => {
    const cleanShortcut = (shortcutKey || '').trim().toUpperCase();
    if (!cleanShortcut) return UserPreferencesStore.getUserPreferences(userId);
    const current = UserPreferencesStore.getUserPreferences(userId);
    const currentMap = { ...UserPreferencesStore.getModuleShortcuts(userId) };

    if (!moduleId || !moduleId.trim()) {
      delete currentMap[cleanShortcut];
    } else {
      const cleanMod = moduleId.trim();
      // Keep 1-to-1 shortcut uniqueness: remove any previous shortcut pointing to cleanMod
      Object.keys(currentMap).forEach((k) => {
        if (currentMap[k] === cleanMod) {
          delete currentMap[k];
        }
      });
      currentMap[cleanShortcut] = cleanMod;
    }

    return UserPreferencesStore.updateUserPreferences(
      {
        workspacePreferences: {
          ...(current.workspacePreferences || {}),
          moduleShortcuts: currentMap,
        },
      },
      userId
    );
  },

  getShortcutForModule: (moduleId: string, userId?: string): string | undefined => {
    const map = UserPreferencesStore.getModuleShortcuts(userId);
    return Object.entries(map).find(([, modId]) => modId === moduleId)?.[0];
  },

  resetUserPreferences: (userId?: string): UserPreferences => {
    const targetId = (userId || activeUserId || DEFAULT_USER_ID).trim() || DEFAULT_USER_ID;
    const fresh = createDefaultUserPreferences(targetId);
    preferencesByUser = {
      ...preferencesByUser,
      [targetId]: fresh,
    };
    persistPreferencesMap(preferencesByUser);
    notifyListeners();
    return fresh;
  },

  getUserThemesStoragePath: (userId?: string): string => {
    const targetId = (userId || activeUserId || DEFAULT_USER_ID).trim() || DEFAULT_USER_ID;
    return `userPreferences/${targetId}/themes`;
  },

  getUserDesignThemes: (userId?: string): DesignStudioTheme[] => {
    const targetId = (userId || activeUserId || DEFAULT_USER_ID).trim() || DEFAULT_USER_ID;
    const list = designThemesByUser[targetId];
    return Array.isArray(list) ? list.map((t) => ({ ...t })) : [];
  },

  saveUserDesignTheme: (theme: DesignStudioTheme, userId?: string): DesignStudioTheme[] => {
    const targetId = (userId || activeUserId || DEFAULT_USER_ID).trim() || DEFAULT_USER_ID;
    const existing = Array.isArray(designThemesByUser[targetId]) ? designThemesByUser[targetId] : [];
    const cleanTheme: DesignStudioTheme = {
      ...theme,
      isBuiltIn: false,
      updatedAt: Date.now(),
    };
    const idx = existing.findIndex((t) => t.id === cleanTheme.id);
    const nextList =
      idx >= 0
        ? existing.map((t, i) => (i === idx ? cleanTheme : t))
        : [cleanTheme, ...existing];

    designThemesByUser = {
      ...designThemesByUser,
      [targetId]: nextList,
    };
    persistDesignThemesMap(designThemesByUser);
    notifyListeners();
    return nextList;
  },

  deleteUserDesignTheme: (themeId: string, userId?: string): DesignStudioTheme[] => {
    const targetId = (userId || activeUserId || DEFAULT_USER_ID).trim() || DEFAULT_USER_ID;
    const existing = Array.isArray(designThemesByUser[targetId]) ? designThemesByUser[targetId] : [];
    const nextList = existing.filter((t) => t.id !== themeId);
    designThemesByUser = {
      ...designThemesByUser,
      [targetId]: nextList,
    };
    persistDesignThemesMap(designThemesByUser);

    const activeId = UserPreferencesStore.getActiveDesignThemeId(targetId);
    if (activeId === themeId) {
      UserPreferencesStore.setActiveDesignThemeId(null, targetId);
    } else {
      notifyListeners();
    }
    return nextList;
  },

  getActiveDesignThemeId: (userId?: string): string | null => {
    const prefs = UserPreferencesStore.getUserPreferences(userId);
    const val = prefs.workspacePreferences?.activeDesignThemeId;
    return typeof val === 'string' && val.trim() ? val.trim() : null;
  },

  setActiveDesignThemeId: (themeId: string | null, userId?: string): UserPreferences => {
    const current = UserPreferencesStore.getUserPreferences(userId);
    return UserPreferencesStore.updateUserPreferences(
      {
        workspacePreferences: {
          ...(current.workspacePreferences || {}),
          activeDesignThemeId: themeId ? themeId.trim() : null,
        },
      },
      userId
    );
  },

  getAllStoredUserIds: (): string[] => Object.keys(preferencesByUser),

  clearAllForTesting: (): void => {
    activeUserId = DEFAULT_USER_ID;
    preferencesByUser = {
      [DEFAULT_USER_ID]: createDefaultUserPreferences(DEFAULT_USER_ID),
    };
    designThemesByUser = {};
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(USER_PREFS_STORAGE_KEY);
        localStorage.removeItem(USER_DESIGN_THEMES_STORAGE_KEY);
        localStorage.removeItem(ACTIVE_USER_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    notifyListeners();
  },

  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export function useUserPreferences(userId?: string): UserPreferences {
  const [prefs, setPrefs] = useState<UserPreferences>(() =>
    UserPreferencesStore.getUserPreferences(userId)
  );

  useEffect(() => {
    setPrefs(UserPreferencesStore.getUserPreferences(userId));
    const unsubscribe = UserPreferencesStore.subscribe(() => {
      setPrefs(UserPreferencesStore.getUserPreferences(userId));
    });
    return unsubscribe;
  }, [userId]);

  return prefs;
}

export function useActiveUserId(): string {
  const [uid, setUid] = useState<string>(() => UserPreferencesStore.getActiveUserId());

  useEffect(() => {
    setUid(UserPreferencesStore.getActiveUserId());
    const unsubscribe = UserPreferencesStore.subscribe(() => {
      setUid(UserPreferencesStore.getActiveUserId());
    });
    return unsubscribe;
  }, []);

  return uid;
}
