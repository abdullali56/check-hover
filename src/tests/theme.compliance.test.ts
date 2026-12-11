/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ThemeComplianceScanner } from '../utils/themeComplianceScanner';
import { ThemeFixEngine } from '../utils/themeFixEngine';
import { UserPreferencesStore } from '../utils/userPreferencesStore';
import { StandGateStore } from '../utils/standGateStore';

export function runThemeComplianceTestSuite() {
  console.log('\n=======================================================');
  console.log('  DXB OPS THEME COMPLIANCE AUTOMATED TEST SUITE');
  console.log('=======================================================\n');

  let passed = 0;
  let failed = 0;

  const assert = (desc: string, condition: boolean) => {
    if (condition) {
      console.log(`  ✓ PASS: ${desc}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${desc}`);
      failed++;
    }
  };

  UserPreferencesStore.clearAllForTesting();

  // 1. Personal Light Theme Test
  UserPreferencesStore.setActiveUser('compliance-user-1');
  UserPreferencesStore.setTheme('dxb-light');
  const currentTheme = UserPreferencesStore.getCurrentUserPreferences().theme;
  assert('Light theme successfully activated for user session', currentTheme === 'dxb-light');

  // 2. Hardcoded Color Detector Test
  const mockFileContent = '<div className="bg-slate-900 text-white border-slate-800">Test</div>';
  const scanResult = ThemeComplianceScanner.scanFileContent('src/components/TestComp.tsx', mockFileContent);
  assert('Scanner detects hardcoded color violations', scanResult.violations.length > 0);

  // 3. Automated Fix Engine Test
  const fixResult = ThemeFixEngine.fixContent(mockFileContent);
  assert('Fix engine replaces hardcoded classes with theme variables', !fixResult.fixedContent.includes('bg-slate-900') && fixResult.fixedContent.includes('bg-[var(--theme-card)]'));

  // 4. Personal Theme Isolation & Transition Test
  UserPreferencesStore.setTheme('dxb-dark', 'user-a');
  UserPreferencesStore.setTheme('dxb-light', 'user-b');
  UserPreferencesStore.setTheme('dxb-dark', 'user-c');

  assert('User A switches to dark independently', UserPreferencesStore.getUserPreferences('user-a').theme === 'dxb-dark');
  assert('User B stays on light independently', UserPreferencesStore.getUserPreferences('user-b').theme === 'dxb-light');
  assert('User C switches to dark independently', UserPreferencesStore.getUserPreferences('user-c').theme === 'dxb-dark');

  // Shared StandGateStore must never store theme
  assert('Shared operationalSettings excludes theme property', !('theme' in (StandGateStore.getState().operationalSettings as any)));

  // 5. Future Component Test Simulation
  const dummyComponent = 'export const DummyComp = () => <div className="bg-[var(--theme-surface)] text-[var(--theme-text)]">Dummy</div>;';
  const dummyScan = ThemeComplianceScanner.scanFileContent('src/components/DummyComp.tsx', dummyComponent);
  assert('Future component using theme variables has zero hardcoded violations', dummyScan.violations.length === 0);

  console.log(`\n=======================================================`);
  console.log(`  SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('=======================================================\n');

  if (failed > 0) {
    throw new Error(`Theme compliance test suite failed with ${failed} failure(s).`);
  }
}

if (process.argv[1] && process.argv[1].endsWith('theme.compliance.test.ts')) {
  runThemeComplianceTestSuite();
}
