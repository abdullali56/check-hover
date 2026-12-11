/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo } from 'react';
import {
  UserPreferences,
  UserPreferencesStore,
  UserTheme,
  useUserPreferences,
} from './userPreferencesStore';
import { DXBThemeTokens, lightDXBThemeTokens, darkDXBThemeTokens, themeVariableMap } from './themeTokens';
import { applyDesignThemeToDom, resolveThemeById } from '../services/designStudioService';

export interface DXBThemeContextType {
  userId: string;
  preferences: UserPreferences;
  themeSetting: UserTheme;
  effectiveTheme: UserTheme;
  isLight: boolean;
  isDark: boolean;
  tokens: DXBThemeTokens;
  setTheme: (theme: UserTheme) => void;
  toggleTheme: () => void;
}

const defaultPreferences: UserPreferences = {
  userId: 'guest',
  theme: 'dxb-light',
  fontSize: 'md',
  layoutPreferences: {},
  workspacePreferences: {},
};

export const DXBThemeContext = createContext<DXBThemeContextType>({
  userId: 'guest',
  preferences: defaultPreferences,
  themeSetting: 'dxb-light',
  effectiveTheme: 'dxb-light',
  isLight: true,
  isDark: false,
  tokens: lightDXBThemeTokens,
  setTheme: () => {},
  toggleTheme: () => {},
});

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export const DXBThemeProvider: React.FC<{ children: React.ReactNode; userId?: string }> = ({
  children,
  userId,
}) => {
  // Read theme strictly from currentUser.preferences.theme via UserPreferencesStore
  const preferences = useUserPreferences(userId);
  const themeSetting: UserTheme = preferences.theme === 'dxb-dark' ? 'dxb-dark' : 'dxb-light';
  const effectiveTheme: UserTheme = themeSetting;

  const isLight = effectiveTheme === 'dxb-light';
  const isDark = !isLight;
  const tokens = useMemo(() => (isLight ? lightDXBThemeTokens : darkDXBThemeTokens), [isLight]);

  const setTheme = (newTheme: UserTheme) => {
    // Update ONLY currentUser.preferences.theme and clear custom DESIGN.md override so Light/Dark toggle works cleanly
    UserPreferencesStore.setActiveDesignThemeId(null, preferences.userId);
    UserPreferencesStore.setTheme(newTheme, preferences.userId);
  };

  const toggleTheme = () => {
    const nextTheme: UserTheme = isLight ? 'dxb-dark' : 'dxb-light';
    setTheme(nextTheme);
  };

  // Sync DOM attributes, theme classes, and CSS custom properties synchronously on :root & body
  // strictly for this browser session.
  const activeDesignThemeId = preferences.workspacePreferences?.activeDesignThemeId || null;

  useIsomorphicLayoutEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const body = document.body;

    const userThemes = UserPreferencesStore.getUserDesignThemes(preferences.userId);
    const activeDesignTheme = resolveThemeById(activeDesignThemeId, userThemes);

    if (activeDesignTheme) {
      applyDesignThemeToDom(activeDesignTheme, effectiveTheme);
      return;
    }

    root.removeAttribute('data-design-active');
    root.setAttribute('data-theme', effectiveTheme);
    body.setAttribute('data-theme', effectiveTheme);
    root.style.colorScheme = isLight ? 'light' : 'dark';

    if (isLight) {
      root.classList.remove('theme-dxb-dark', 'theme-stealth');
      root.classList.add('theme-dxb-light');
      body.classList.remove('theme-dxb-dark', 'theme-stealth');
      body.classList.add('theme-dxb-light');
    } else {
      root.classList.remove('theme-dxb-light');
      root.classList.add('theme-dxb-dark');
      body.classList.remove('theme-dxb-light');
      body.classList.add('theme-dxb-dark');
    }

    Object.entries(tokens).forEach(([key, value]) => {
      if (key === 'name') return;
      const cssVar = themeVariableMap[key as keyof Omit<DXBThemeTokens, 'name'>];
      if (cssVar) {
        root.style.setProperty(cssVar, value);
      }
    });
  }, [effectiveTheme, isLight, tokens, activeDesignThemeId, preferences.userId]);

  const contextValue = useMemo(
    () => ({
      userId: preferences.userId,
      preferences,
      themeSetting,
      effectiveTheme,
      isLight,
      isDark,
      tokens,
      setTheme,
      toggleTheme,
    }),
    [preferences, themeSetting, effectiveTheme, isLight, isDark, tokens]
  );

  return (
    <DXBThemeContext.Provider value={contextValue}>
      <div
        data-theme={effectiveTheme}
        className={`min-h-screen transition-colors duration-200 theme-${effectiveTheme} bg-[var(--theme-bg)] text-[var(--theme-text)]`}
      >
        {children}
      </div>
    </DXBThemeContext.Provider>
  );
};

export function useDXBTheme(): DXBThemeContextType {
  return useContext(DXBThemeContext);
}

// Backward Compatibility Exports
export const GlobalThemeRegistry = DXBThemeProvider;
export function useThemeTokens() {
  return useDXBTheme();
}
export function useEffectiveTheme() {
  const theme = useDXBTheme();
  return {
    themeSetting: theme.themeSetting,
    effectiveTheme: theme.effectiveTheme,
    isLight: theme.isLight,
  };
}
