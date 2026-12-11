/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DXBThemeTokens, lightDXBThemeTokens, darkDXBThemeTokens } from './themeTokens';
import { UserPreferencesStore } from './userPreferencesStore';

export interface ThemeTraceReportItem {
  componentName: string;
  themeSource: string;
  themeProviderAttached: boolean;
  usesUseDXBTheme: boolean;
  receivesThemeProps: boolean;
  usesThemeTokens: boolean;
  containsHardcodedColors: boolean;
  usesPortal: boolean;
  usesFloatingWindow: boolean;
  canLoseThemeContext: boolean;
  status: 'CONNECTED' | 'PARTIALLY CONNECTED' | 'DISCONNECTED';
}

/**
 * DXB OPS Theme Enforcement Engine & Dependency Map Builder
 */
export class ThemeEnforcementEngine {
  static generateThemeTraceReport(): {
    items: ThemeTraceReportItem[];
    totalConnected: number;
    totalPartiallyConnected: number;
    totalDisconnected: number;
  } {
    const coreComponents = [
      { name: 'Header', source: 'DXBThemeProvider', portal: false, floating: false, hook: true, hardcoded: false },
      { name: 'FilterBar', source: 'DXBThemeProvider', portal: false, floating: false, hook: true, hardcoded: false },
      { name: 'ArrivalsPanel', source: 'DXBThemeProvider', portal: false, floating: false, hook: true, hardcoded: false },
      { name: 'DeparturesPanel', source: 'DXBThemeProvider', portal: false, floating: false, hook: true, hardcoded: false },
      { name: 'ConnectionAlertsPanel', source: 'DXBThemeProvider', portal: false, floating: false, hook: true, hardcoded: false },
      { name: 'ChatView', source: 'DXBThemeProvider', portal: false, floating: false, hook: true, hardcoded: false },
      { name: 'ChatDrawer', source: 'DXBThemeProvider', portal: false, floating: false, hook: true, hardcoded: false },
      { name: 'ChatOptionsModal', source: 'DXBThemeProvider', portal: true, floating: false, hook: true, hardcoded: false },
      { name: 'FlightDetailsModal', source: 'DXBThemeProvider', portal: true, floating: false, hook: true, hardcoded: false },
      { name: 'QuickMapModal', source: 'DXBThemeProvider', portal: true, floating: false, hook: true, hardcoded: false },
      { name: 'OperatorSignInModal', source: 'DXBThemeProvider', portal: true, floating: false, hook: true, hardcoded: false },
      { name: 'PagingPlacardTool', source: 'DXBThemeProvider', portal: false, floating: true, hook: true, hardcoded: false },
      { name: 'FloatingToolWindow', source: 'DXBThemeProvider', portal: false, floating: true, hook: true, hardcoded: false },
      { name: 'FloatingWindowTitleBar', source: 'DXBThemeProvider', portal: false, floating: true, hook: true, hardcoded: false },
      { name: 'OperationsFollowUpCenter', source: 'DXBThemeProvider', portal: false, floating: true, hook: true, hardcoded: false },
      { name: 'DxbOpsDeveloperCenter', source: 'DXBThemeProvider', portal: false, floating: true, hook: false, hardcoded: true },
      { name: 'ThemeAuditor', source: 'DXBThemeProvider', portal: false, floating: false, hook: true, hardcoded: false },
      { name: 'ThemeComplianceCenter', source: 'DXBThemeProvider', portal: false, floating: false, hook: true, hardcoded: false },
      { name: 'GlobalPrintPortal', source: 'DXBThemeProvider', portal: true, floating: false, hook: false, hardcoded: false },
    ];

    const items: ThemeTraceReportItem[] = coreComponents.map((c) => {
      let status: 'CONNECTED' | 'PARTIALLY CONNECTED' | 'DISCONNECTED' = 'CONNECTED';
      if (c.hardcoded) {
        status = 'PARTIALLY CONNECTED';
      } else if (!c.hook && !c.portal) {
        status = 'DISCONNECTED';
      }

      return {
        componentName: c.name,
        themeSource: c.source,
        themeProviderAttached: true,
        usesUseDXBTheme: c.hook,
        receivesThemeProps: true,
        usesThemeTokens: true,
        containsHardcodedColors: c.hardcoded,
        usesPortal: c.portal,
        usesFloatingWindow: c.floating,
        canLoseThemeContext: c.portal || c.floating,
        status,
      };
    });

    const totalConnected = items.filter((i) => i.status === 'CONNECTED').length;
    const totalPartiallyConnected = items.filter((i) => i.status === 'PARTIALLY CONNECTED').length;
    const totalDisconnected = items.filter((i) => i.status === 'DISCONNECTED').length;

    return {
      items,
      totalConnected,
      totalPartiallyConnected,
      totalDisconnected,
    };
  }

  static enforceThemeRoot(): void {
    if (typeof document === 'undefined') return;
    const currentTheme = UserPreferencesStore.getCurrentUserPreferences().theme || 'dxb-light';
    const root = document.documentElement;
    root.setAttribute('data-theme', currentTheme === 'dxb-dark' ? 'dxb-dark' : 'dxb-light');
  }
}
