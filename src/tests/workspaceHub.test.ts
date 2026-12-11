/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import { ModuleRegistry } from '../utils/moduleRegistry';
import {
  ToolRegistry,
  PAGING_PLACARD_TOOL_ID,
  ACTION_PLAN_TOOL_ID,
  ITT_BUS_TOOL_ID,
  ITT_BUS_TEAMS_CONVERTER_TOOL_ID,
  GOOGLE_EXCEL_TOOL_ID,
  NOTEBOOK_TEXT_TOOL_ID,
} from '../components/floating/ToolRegistry';
import { UserPreferencesStore } from '../utils/userPreferencesStore';
import { WorkspaceSettingsService, DEFAULT_WORKSPACE_SETTINGS } from '../services/WorkspaceSettingsService';
import { evaluateSpreadsheetFormula } from '../components/floating/GoogleExcelTool';
import { ThemeComplianceScanner } from '../utils/themeComplianceScanner';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${message}`);
    throw new Error(message);
  } else {
    console.log(`✅ ${message}`);
  }
}

export function runWorkspaceHubTests() {
  console.log('\n==================================================');
  console.log('🚀 RUNNING DXB OPS WORKSPACE HUB TESTS');
  console.log('==================================================\n');

  // 1. Verify DXB OPS Module Registry contains all core tools & navigation modules
  const allModules = ModuleRegistry.getAllModules();
  assert(allModules.length >= 10, `ModuleRegistry loaded ${allModules.length} dynamic modules`);
  assert(
    Boolean(ModuleRegistry.getModule(PAGING_PLACARD_TOOL_ID)) &&
      Boolean(ModuleRegistry.getModule(ACTION_PLAN_TOOL_ID)) &&
      !ModuleRegistry.getModule(ITT_BUS_TOOL_ID) &&
      Boolean(ModuleRegistry.getModule(ITT_BUS_TEAMS_CONVERTER_TOOL_ID)) &&
      Boolean(ModuleRegistry.getModule(GOOGLE_EXCEL_TOOL_ID)) &&
      Boolean(ModuleRegistry.getModule(NOTEBOOK_TEXT_TOOL_ID)),
    'Core tools include ITT Bus to Teams Converter (relocated) and omit redundant ITT Bus entry'
  );
  assert(
    Boolean(ToolRegistry.getTool(ITT_BUS_TEAMS_CONVERTER_TOOL_ID)) &&
      !ToolRegistry.getTool(ITT_BUS_TOOL_ID) &&
      Boolean(ToolRegistry.getTool(GOOGLE_EXCEL_TOOL_ID)) &&
      Boolean(ToolRegistry.getTool(NOTEBOOK_TEXT_TOOL_ID)),
    'ITT Bus to Teams Converter, Excel, and Notebook.text are registered in ToolRegistry'
  );
  assert(
    DEFAULT_WORKSPACE_SETTINGS.toolOrder.includes(ITT_BUS_TEAMS_CONVERTER_TOOL_ID) &&
      !DEFAULT_WORKSPACE_SETTINGS.toolOrder.includes(ITT_BUS_TOOL_ID),
    'Default toolOrder places ITT Bus to Teams Converter in place of legacy ITT Bus'
  );
  assert(
    DEFAULT_WORKSPACE_SETTINGS.hideFromMobileView === false &&
      WorkspaceSettingsService.loadSettings().hideFromMobileView === false,
    'Floating tools remain accessible on mobile view by default'
  );

  // 2. Verify future modules registered via ToolRegistry automatically appear in ModuleRegistry
  const futureToolId = 'future_ramp_monitor_test';
  ToolRegistry.registerTool({
    id: futureToolId,
    title: 'Ramp Turnaround Monitor',
    iconName: 'Activity',
    defaultWidth: 900,
    defaultHeight: 650,
    minWidth: 500,
    minHeight: 400,
    enabled: true,
    allowDuplicate: false,
    description: 'Future dynamically registered operational module.',
  });
  const afterDynamicAdd = ModuleRegistry.getAllModules();
  assert(
    afterDynamicAdd.some((m) => m.id === futureToolId && m.title === 'Ramp Turnaround Monitor'),
    'Future module registered in ToolRegistry automatically appears in ModuleRegistry All Modules'
  );

  // 3. Instant search across modules
  const searchFuture = ModuleRegistry.searchModules('Turnaround');
  assert(
    searchFuture.length === 1 && searchFuture[0].id === futureToolId,
    'Instant search locates future dynamically registered module'
  );
  const searchItt = ModuleRegistry.searchModules('ITT');
  assert(
    searchItt.some((m) => m.id === ITT_BUS_TEAMS_CONVERTER_TOOL_ID) &&
      !searchItt.some((m) => m.id === ITT_BUS_TOOL_ID),
    'Instant search locates relocated ITT Bus to Teams Converter module'
  );

  // 4. Per-User Favorites, Recent & Shortcuts Isolation
  UserPreferencesStore.clearAllForTesting();

  const defaultFavsA = UserPreferencesStore.getFavoriteModules('dispatcher_A');
  assert(
    defaultFavsA.includes(PAGING_PLACARD_TOOL_ID) &&
      defaultFavsA.includes(ACTION_PLAN_TOOL_ID) &&
      defaultFavsA.includes(ITT_BUS_TEAMS_CONVERTER_TOOL_ID) &&
      !defaultFavsA.includes(ITT_BUS_TOOL_ID),
    'Default Favorites include Paging Placard, Action Plan, and ITT Bus to Teams Converter'
  );

  // User A customizes Favorites & Recent & Shortcuts (verifies legacy itt_bus migration too)
  UserPreferencesStore.toggleFavoriteModule('nav_arrivals', 'dispatcher_A');
  UserPreferencesStore.recordRecentModule('action_plan', 'dispatcher_A');
  UserPreferencesStore.recordRecentModule(ITT_BUS_TEAMS_CONVERTER_TOOL_ID, 'dispatcher_A');
  UserPreferencesStore.recordRecentModule('paging_placard', 'dispatcher_A');
  UserPreferencesStore.setModuleShortcut('ALT+4', 'nav_arrivals', 'dispatcher_A');

  const favsA = UserPreferencesStore.getFavoriteModules('dispatcher_A');
  const recentA = UserPreferencesStore.getRecentModules('dispatcher_A');
  const shortcutsA = UserPreferencesStore.getModuleShortcuts('dispatcher_A');

  assert(favsA.includes('nav_arrivals'), 'User A pinned nav_arrivals to Favorites');
  assert(
    recentA.length === 3 && recentA[0].moduleId === 'paging_placard',
    'User A recent modules automatically sorted newest-first'
  );
  assert(
    shortcutsA['ALT+1'] === 'paging_placard' &&
      shortcutsA['ALT+2'] === 'action_plan' &&
      shortcutsA['ALT+3'] === ITT_BUS_TEAMS_CONVERTER_TOOL_ID &&
      shortcutsA['ALT+4'] === 'nav_arrivals',
    'User A shortcuts assign ALT+3 to ITT Bus to Teams Converter and custom ALT+4'
  );

  // User B remains untouched
  const favsB = UserPreferencesStore.getFavoriteModules('dispatcher_B');
  const recentB = UserPreferencesStore.getRecentModules('dispatcher_B');
  const shortcutsB = UserPreferencesStore.getModuleShortcuts('dispatcher_B');

  assert(!favsB.includes('nav_arrivals'), 'User B Favorites are completely isolated from User A');
  assert(recentB.length === 0, 'User B Recent history is completely isolated from User A');
  assert(!shortcutsB['ALT+4'], 'User B Shortcuts are completely isolated from User A');

  // 5. Theme Token Compliance & Single Launcher Audit on FloatingToolsMenu.tsx & WorkspaceSettingsModal.tsx
  const hubCode = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/floating/FloatingToolsMenu.tsx'),
    'utf-8'
  );
  const settingsModalCode = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/floating/WorkspaceSettingsModal.tsx'),
    'utf-8'
  );

  const hubScan = ThemeComplianceScanner.scanFileContent(
    'src/components/floating/FloatingToolsMenu.tsx',
    hubCode
  );
  const settingsScan = ThemeComplianceScanner.scanFileContent(
    'src/components/floating/WorkspaceSettingsModal.tsx',
    settingsModalCode
  );

  assert(
    hubScan.violations.length === 0,
    `FloatingToolsMenu.tsx has 0 hardcoded color violations (found ${hubScan.violations.length})`
  );
  assert(
    settingsScan.violations.length === 0,
    `WorkspaceSettingsModal.tsx has 0 hardcoded color violations (found ${settingsScan.violations.length})`
  );
  assert(
    hubScan.connection.usesHook && settingsScan.connection.usesHook,
    'Both FloatingToolsMenu and WorkspaceSettingsModal actively consume useDXBTheme hook'
  );
  assert(
    !hubCode.includes('Command Center') && hubCode.includes('Floating Tools') && hubCode.includes('Workspace Hub'),
    'Single launcher keeps "Floating Tools" button, opens "Workspace Hub", and adds no Command Center button'
  );

  // 6. Google Excel & Notebook.text Theme Compliance + Formula Engine Verification
  const excelCode = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/floating/GoogleExcelTool.tsx'),
    'utf-8'
  );
  const notebookCode = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/floating/NotebookTextTool.tsx'),
    'utf-8'
  );
  const excelScan = ThemeComplianceScanner.scanFileContent('src/components/floating/GoogleExcelTool.tsx', excelCode);
  const notebookScan = ThemeComplianceScanner.scanFileContent('src/components/floating/NotebookTextTool.tsx', notebookCode);

  assert(
    excelScan.violations.length === 0 && excelScan.connection.usesHook,
    `GoogleExcelTool.tsx passes ThemeComplianceScanner with 0 violations and uses useDXBTheme`
  );
  assert(
    notebookScan.violations.length === 0 && notebookScan.connection.usesHook,
    `NotebookTextTool.tsx passes ThemeComplianceScanner with 0 violations and uses useDXBTheme`
  );

  const mockCells: Record<string, string> = {
    A1: '10',
    A2: '20',
    A3: '30',
    B1: '=SUM(A1:A3)',
    B2: '=AVERAGE(A1:A3)+5',
    B3: '=10/0',
    C1: '=C2+1',
    C2: '=C1+1',
  };
  const getMockCell = (k: string) => mockCells[k] ?? '';
  assert(
    evaluateSpreadsheetFormula(mockCells.B1, getMockCell, new Set(['B1'])) === 60,
    'Excel formula engine computes =SUM(A1:A3) === 60'
  );
  assert(
    evaluateSpreadsheetFormula(mockCells.B2, getMockCell, new Set(['B2'])) === 25,
    'Excel formula engine computes =AVERAGE(A1:A3)+5 === 25'
  );
  assert(
    evaluateSpreadsheetFormula(mockCells.B3, getMockCell, new Set(['B3'])) === '#DIV/0!',
    'Excel formula engine guards division by zero (#DIV/0!)'
  );
  assert(
    evaluateSpreadsheetFormula(mockCells.C1, getMockCell, new Set(['C1'])) === '#CYCLE!',
    'Excel formula engine detects circular references (#CYCLE!)'
  );

  console.log('\n==================================================');
  console.log('🎉 ALL DXB OPS WORKSPACE HUB TESTS PASSED');
  console.log('==================================================\n');
}

runWorkspaceHubTests();
