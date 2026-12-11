/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { UserTheme, useUserPreferences } from './userPreferencesStore';

export function useEffectiveTheme(): {
  themeSetting: UserTheme;
  effectiveTheme: UserTheme;
  isLight: boolean;
} {
  const preferences = useUserPreferences();
  const themeSetting: UserTheme = preferences.theme === 'dxb-dark' ? 'dxb-dark' : 'dxb-light';

  return {
    themeSetting,
    effectiveTheme: themeSetting,
    isLight: themeSetting === 'dxb-light',
  };
}
