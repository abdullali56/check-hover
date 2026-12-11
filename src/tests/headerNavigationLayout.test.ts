/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'fs';
import path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Header } from '../components/Header';
import { ModuleRegistry } from '../utils/moduleRegistry';
import { OPERATIONS_FOLLOW_UP_TOOL_ID, ACTION_PLAN_TOOL_ID } from '../components/floating/ToolRegistry';
import { DXBThemeProvider } from '../utils/themeSystem';
import { ThemeComplianceScanner } from '../utils/themeComplianceScanner';
import { ViewTab } from '../types/flight';

let passed = 0;
let failed = 0;

function assert(name: string, condition: boolean, detail?: string): void {
  if (condition) {
    console.log(`  ✓ PASS: ${name}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${name}${detail ? ` -> ${detail}` : ''}`);
    failed++;
  }
}

function renderHeaderMarkup(activeTab: ViewTab): string {
  return renderToStaticMarkup(
    React.createElement(DXBThemeProvider, {
      userId: 'test-header-user',
      children: React.createElement(Header, {
        activeTab,
        onSelectTab: () => {},
        isFetching: false,
        onRefresh: () => {},
        totalFlightsCount: 42,
      }),
    })
  );
}

function extractNavSection(html: string, ariaLabel: string): string {
  const marker = `aria-label="${ariaLabel}"`;
  const start = html.indexOf(marker);
  if (start === -1) return '';
  const openTagStart = html.lastIndexOf('<nav', start);
  const closeTagEnd = html.indexOf('</nav>', start);
  if (openTagStart === -1 || closeTagEnd === -1) return '';
  return html.slice(openTagStart, closeTagEnd + '</nav>'.length);
}

function extractButtons(navHtml: string): string[] {
  return navHtml.match(/<button\b[\s\S]*?<\/button>/g) || [];
}

function runHeaderNavigationTests(): void {
  console.log('==================================================');
  console.log('RUNNING DXB OPS HEADER NAVIGATION LAYOUT TESTS');
  console.log('==================================================');

  // 1. Verify Header.tsx does not hardcode duplicate module titles
  const headerSource = fs.readFileSync(path.resolve(process.cwd(), 'src/components/Header.tsx'), 'utf-8');
  const expectedRegistryTitles: Record<Exclude<ViewTab, 'gates'>, string> = {
    all: ModuleRegistry.getModule('nav_overview')!.title,
    arrivals: ModuleRegistry.getModule('nav_arrivals')!.title,
    departures: ModuleRegistry.getModule('nav_departures')!.title,
    alerts: ModuleRegistry.getModule('nav_alerts')!.title,
    followup: ModuleRegistry.getModule(OPERATIONS_FOLLOW_UP_TOOL_ID)!.title,
    action_plan: ModuleRegistry.getModule(ACTION_PLAN_TOOL_ID)!.title,
    chat: ModuleRegistry.getModule('nav_chat')!.title,
    settings: ModuleRegistry.getModule('nav_settings')!.title,
  };

  assert(
    'Header.tsx consumes ModuleRegistry/ToolRegistry without hardcoded duplicate module names',
    !headerSource.includes("'AOCC Overview'") &&
      !headerSource.includes("'Arrivals Feed'") &&
      !headerSource.includes("'Departures Feed'") &&
      !headerSource.includes("'Control Settings'") &&
      headerSource.includes('ModuleRegistry.getModule') &&
      headerSource.includes('ToolRegistry.getTool')
  );

  // 2. Verify selection updates across all ViewTabs in desktop/tablet & mobile navs
  const tabsToVerify: Exclude<ViewTab, 'gates'>[] = [
    'all',
    'arrivals',
    'departures',
    'alerts',
    'followup',
    'action_plan',
    'chat',
    'settings',
  ];

  for (const tab of tabsToVerify) {
    const expectedTitle = expectedRegistryTitles[tab];
    const html = renderHeaderMarkup(tab);
    const desktopNav = extractNavSection(html, 'Operational Navigation');
    const mobileNav = extractNavSection(html, 'Mobile Navigation');

    const desktopButtons = extractButtons(desktopNav);
    const activeDesktopButtons = desktopButtons.filter((b) => b.includes('aria-current="page"'));
    const inactiveDesktopButtons = desktopButtons.filter((b) => !b.includes('aria-current="page"'));

    assert(
      `Desktop nav [${tab}] has exactly 1 selected button with aria-current="page"`,
      desktopButtons.length === 8 && activeDesktopButtons.length === 1
    );

    const activeBtn = activeDesktopButtons[0] || '';
    assert(
      `Desktop nav [${tab}] renders exact ModuleRegistry title "${expectedTitle}" below centered flex-col icon`,
      activeBtn.includes('flex-col items-center justify-center') &&
        activeBtn.includes('text-center') &&
        activeBtn.includes('bg-amber-500') &&
        !activeBtn.includes('sr-only') &&
        activeBtn.includes(expectedTitle.replace(/&/g, '&amp;'))
    );

    const allInactiveHiddenOnly = inactiveDesktopButtons.every(
      (btn) => btn.includes('class="sr-only"') && btn.includes('w-4 h-4 shrink-0') && !btn.includes('bg-amber-500')
    );
    assert(
      `Desktop nav [${tab}] hides non-selected labels visually via sr-only and keeps consistent w-4 h-4 icons`,
      allInactiveHiddenOnly
    );

    // Verify mobile nav for non-chat tabs
    if (tab !== 'chat') {
      const mobileButtons = extractButtons(mobileNav);
      const activeMobileButtons = mobileButtons.filter((b) => b.includes('aria-current="page"'));
      const inactiveMobileButtons = mobileButtons.filter((b) => !b.includes('aria-current="page"'));
      const activeMobBtn = activeMobileButtons[0] || '';

      assert(
        `Mobile nav [${tab}] renders only active title "${expectedTitle}" below centered icon`,
        mobileButtons.length === 7 &&
          activeMobileButtons.length === 1 &&
          activeMobBtn.includes('flex-col items-center justify-center') &&
          !activeMobBtn.includes('sr-only') &&
          activeMobBtn.includes(expectedTitle.replace(/&/g, '&amp;')) &&
          inactiveMobileButtons.every((btn) => btn.includes('class="sr-only"'))
      );
    }
  }

  // 3. Long name containment check
  const followupHtml = extractNavSection(renderHeaderMarkup('followup'), 'Operational Navigation');
  const activeFollowupBtn = extractButtons(followupHtml).find((b) => b.includes('aria-current="page"')) || '';
  assert(
    'Long module title uses shrink-0 + max-w constraint + truncate so neighboring icons never overlap',
    activeFollowupBtn.includes('shrink-0') &&
      activeFollowupBtn.includes('truncate') &&
      activeFollowupBtn.includes('max-w-')
  );

  // 4. Theme compliance check on Header.tsx
  const violations = ThemeComplianceScanner.scanFileContent('src/components/Header.tsx', headerSource);
  assert(
    `Header.tsx passes ThemeComplianceScanner with 0 violations (found ${violations.violations.length})`,
    violations.violations.length === 0
  );

  console.log(`=== [END] HEADER NAV TESTS: ${passed} PASSED, ${failed} FAILED ===`);
  if (failed > 0) {
    throw new Error(`${failed} Header Navigation tests failed!`);
  }
}

runHeaderNavigationTests();
