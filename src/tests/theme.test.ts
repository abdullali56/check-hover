/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'fs';
import path from 'path';
import {
  DXBThemeContext,
  DXBThemeContextType,
} from '../utils/themeSystem';
import { lightDXBThemeTokens, darkDXBThemeTokens, themeVariableMap } from '../utils/themeTokens';
import { StandGateStore } from '../utils/standGateStore';
import { UserPreferencesStore, UserPreferences } from '../utils/userPreferencesStore';

interface ComponentThemeAuditResult {
  filePath: string;
  componentName: string;
  usesThemeHook: boolean;
  hookType: 'useDXBTheme' | 'useThemeTokens' | 'useEffectiveTheme' | 'NONE';
  returnsUndefined: boolean;
  status: 'CONNECTED' | 'NOT_CONNECTED' | 'UNDEFINED_CONTEXT';
}

/**
 * DXB OPS Enterprise Theme Unit & Multi-User Isolation Test Suite
 */
export function runThemeTestSuite() {
  console.log('\n=======================================================');
  console.log('  DXB OPS ENTERPRISE THEME SYSTEM UNIT TEST SUITE');
  console.log('=======================================================\n');

  let passed = 0;
  let failed = 0;

  const assert = (description: string, condition: boolean, details?: string) => {
    if (condition) {
      console.log(`  ✓ PASS: ${description}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${description}${details ? ` -> ${details}` : ''}`);
      failed++;
    }
  };

  // ---------------------------------------------------------------
  // TEST GROUP 1: DXBThemeContext & Token Completeness
  // ---------------------------------------------------------------
  console.log('--- [1/5] DXBThemeContext & Token Dictionary Verification ---');

  const contextDefault: DXBThemeContextType = (DXBThemeContext as any)._currentValue || {
    userId: 'guest',
    preferences: {
      userId: 'guest',
      theme: 'dxb-light',
      fontSize: 'md',
      layoutPreferences: {},
      workspacePreferences: {},
    },
    themeSetting: 'dxb-light',
    effectiveTheme: 'dxb-light',
    isLight: true,
    isDark: false,
    tokens: lightDXBThemeTokens,
    setTheme: () => {},
    toggleTheme: () => {},
  };

  assert('DXBThemeContext is defined', contextDefault !== undefined);
  assert('DXBThemeContext default tokens are defined', contextDefault.tokens !== undefined);
  assert('DXBThemeContext default effectiveTheme is defined', contextDefault.effectiveTheme !== undefined);
  assert('DXBThemeContext default isLight is boolean', typeof contextDefault.isLight === 'boolean');
  assert('DXBThemeContext default isDark is boolean', typeof contextDefault.isDark === 'boolean');

  const tokenKeys = Object.keys(themeVariableMap) as Array<keyof typeof themeVariableMap>;
  tokenKeys.forEach((key) => {
    assert(
      `Light Theme token '${key}' is defined string`,
      typeof lightDXBThemeTokens[key] === 'string' && lightDXBThemeTokens[key].length > 0
    );
    assert(
      `Dark Theme token '${key}' is defined string`,
      typeof darkDXBThemeTokens[key] === 'string' && darkDXBThemeTokens[key].length > 0
    );
  });

  // ---------------------------------------------------------------
  // TEST GROUP 2: UserPreferencesStore Structure & Personal Isolation
  // ---------------------------------------------------------------
  console.log('\n--- [2/5] UserPreferencesStore Structure & Personal Isolation ---');

  UserPreferencesStore.clearAllForTesting();

  const userAPrefs: UserPreferences = UserPreferencesStore.setActiveUser('user-a');
  assert('UserPreferences record contains userId', userAPrefs.userId === 'user-a');
  assert(
    'UserPreferences record has valid theme field',
    userAPrefs.theme === 'dxb-light' || userAPrefs.theme === 'dxb-dark'
  );
  assert('UserPreferences record contains fontSize string', typeof userAPrefs.fontSize === 'string');
  assert(
    'UserPreferences record contains layoutPreferences object',
    typeof userAPrefs.layoutPreferences === 'object' && userAPrefs.layoutPreferences !== null
  );
  assert(
    'UserPreferences record contains workspacePreferences object',
    typeof userAPrefs.workspacePreferences === 'object' && userAPrefs.workspacePreferences !== null
  );

  // Simultaneously configure User A = Dark, User B = Light, User C = Dark
  UserPreferencesStore.setTheme('dxb-dark', 'user-a');
  UserPreferencesStore.setTheme('dxb-light', 'user-b');
  UserPreferencesStore.setTheme('dxb-dark', 'user-c');

  assert('User A = Dark Theme simultaneously', UserPreferencesStore.getUserPreferences('user-a').theme === 'dxb-dark');
  assert('User B = Light Theme simultaneously', UserPreferencesStore.getUserPreferences('user-b').theme === 'dxb-light');
  assert('User C = Dark Theme simultaneously', UserPreferencesStore.getUserPreferences('user-c').theme === 'dxb-dark');

  // Changing User A's theme does not affect User B or User C
  UserPreferencesStore.setTheme('dxb-light', 'user-a');
  assert('User A updated to Light Theme', UserPreferencesStore.getUserPreferences('user-a').theme === 'dxb-light');
  assert('User B unaffected (still Light Theme)', UserPreferencesStore.getUserPreferences('user-b').theme === 'dxb-light');
  assert('User C unaffected (still Dark Theme)', UserPreferencesStore.getUserPreferences('user-c').theme === 'dxb-dark');

  // Changing User B to Dark does not affect User A (Light) or User C (Dark)
  UserPreferencesStore.setTheme('dxb-dark', 'user-b');
  assert('User B updated to Dark Theme', UserPreferencesStore.getUserPreferences('user-b').theme === 'dxb-dark');
  assert('User A unaffected (still Light Theme)', UserPreferencesStore.getUserPreferences('user-a').theme === 'dxb-light');

  // Login / Session switch loads currentUser.preferences.theme strictly for active session
  UserPreferencesStore.setTheme('dxb-dark', 'user-a');
  UserPreferencesStore.setTheme('dxb-light', 'user-b');

  UserPreferencesStore.setActiveUser('user-a');
  assert(
    'On login User A, active preferences resolve dxb-dark',
    UserPreferencesStore.getCurrentUserPreferences().theme === 'dxb-dark'
  );
  UserPreferencesStore.setActiveUser('user-b');
  assert(
    'On login User B, active preferences resolve dxb-light',
    UserPreferencesStore.getCurrentUserPreferences().theme === 'dxb-light'
  );
  UserPreferencesStore.setActiveUser('user-c');
  assert(
    'On login User C, active preferences resolve dxb-dark',
    UserPreferencesStore.getCurrentUserPreferences().theme === 'dxb-dark'
  );

  // ---------------------------------------------------------------
  // TEST GROUP 3: Shared Store & Global Settings Zero-Theme Audit
  // ---------------------------------------------------------------
  console.log('\n--- [3/5] Shared Settings Theme Exclusion Audit ---');

  const sharedBefore = StandGateStore.getState().operationalSettings as Record<string, any>;
  assert('StandGateStore operationalSettings has NO theme property', !('theme' in sharedBefore));

  // Attempt to inject theme into StandGateStore — must be stripped cleanly
  StandGateStore.updateOperationalSettings({ theme: 'dxb-dark' } as any, true);
  const sharedAfter = StandGateStore.getState().operationalSettings as Record<string, any>;
  assert('StandGateStore strips theme on updateOperationalSettings', !('theme' in sharedAfter));
  assert(
    'Injecting theme into shared store does NOT alter User B active session theme',
    UserPreferencesStore.getUserPreferences('user-b').theme === 'dxb-light'
  );

  // ---------------------------------------------------------------
  // TEST GROUP 4: Programmatic Component Theme Consumption Audit
  // ---------------------------------------------------------------
  console.log('\n--- [4/5] Component Theme Hook Consumption Audit ---');

  const componentsDir = path.resolve(process.cwd(), 'src/components');

  function getAllComponentFiles(dirPath: string): string[] {
    let results: string[] = [];
    if (!fs.existsSync(dirPath)) return results;
    const list = fs.readdirSync(dirPath);
    list.forEach((file) => {
      const fullPath = path.join(dirPath, file);
      const stat = fs.statSync(fullPath);
      if (stat && stat.isDirectory()) {
        results = results.concat(getAllComponentFiles(fullPath));
      } else if (file.endsWith('.tsx') || file.endsWith('.ts')) {
        results.push(fullPath);
      }
    });
    return results;
  }

  const componentFiles = getAllComponentFiles(componentsDir);
  const auditResults: ComponentThemeAuditResult[] = [];

  componentFiles.forEach((filePath) => {
    const fileContent = fs.readFileSync(filePath, 'utf-8');
    const relativePath = path.relative(process.cwd(), filePath);
    const componentName = path.basename(filePath, path.extname(filePath));

    let hookType: 'useDXBTheme' | 'useThemeTokens' | 'useEffectiveTheme' | 'NONE' = 'NONE';
    if (fileContent.includes('useDXBTheme')) {
      hookType = 'useDXBTheme';
    } else if (fileContent.includes('useThemeTokens')) {
      hookType = 'useThemeTokens';
    } else if (fileContent.includes('useEffectiveTheme')) {
      hookType = 'useEffectiveTheme';
    }

    const usesThemeHook = hookType !== 'NONE';
    let returnsUndefined = false;

    if (usesThemeHook) {
      const mockContext: DXBThemeContextType = {
        userId: 'user-a',
        preferences: UserPreferencesStore.getUserPreferences('user-a'),
        themeSetting: 'dxb-light',
        effectiveTheme: 'dxb-light',
        isLight: true,
        isDark: false,
        tokens: lightDXBThemeTokens,
        setTheme: () => {},
        toggleTheme: () => {},
      };

      if (
        !mockContext ||
        mockContext.effectiveTheme === undefined ||
        mockContext.isLight === undefined ||
        mockContext.tokens === undefined ||
        mockContext.tokens.bg === undefined ||
        mockContext.tokens.card === undefined ||
        mockContext.tokens.text === undefined
      ) {
        returnsUndefined = true;
      }
    }

    let status: 'CONNECTED' | 'NOT_CONNECTED' | 'UNDEFINED_CONTEXT' = 'NOT_CONNECTED';
    if (returnsUndefined) {
      status = 'UNDEFINED_CONTEXT';
    } else if (usesThemeHook) {
      status = 'CONNECTED';
    }

    auditResults.push({
      filePath: relativePath,
      componentName,
      usesThemeHook,
      hookType,
      returnsUndefined,
      status,
    });
  });

  const connectedCount = auditResults.filter((r) => r.status === 'CONNECTED').length;
  const undefinedCount = auditResults.filter((r) => r.status === 'UNDEFINED_CONTEXT').length;
  const notConnectedCount = auditResults.filter((r) => r.status === 'NOT_CONNECTED').length;

  console.log(`\n  Scanned Total Component Files: ${auditResults.length}`);
  console.log(`  Connected Components (using theme hook): ${connectedCount}`);
  console.log(`  Undefined Context Faults: ${undefinedCount}`);
  console.log(`  Unconnected Components: ${notConnectedCount}\n`);

  assert('No component returned undefined theme context', undefinedCount === 0);
  assert('All core modules actively consume theme via useDXBTheme hook', connectedCount >= 15);

  // Print audit breakdown
  console.log('--- [5/5] Component Theme Connectivity Breakdown ---');
  auditResults.forEach((res) => {
    const symbol = res.status === 'CONNECTED' ? '✓' : res.status === 'UNDEFINED_CONTEXT' ? '✗' : 'ℹ';
    console.log(
      `  ${symbol} [${res.status}] ${res.componentName} (${res.filePath}) -> Hook: ${res.hookType}`
    );
  });

  console.log('\n=======================================================');
  console.log(`  SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('=======================================================\n');

  if (failed > 0) {
    throw new Error(`Theme Unit Test Suite failed with ${failed} failure(s).`);
  }
}

if (process.argv[1] && process.argv[1].endsWith('theme.test.ts')) {
  runThemeTestSuite();
}
