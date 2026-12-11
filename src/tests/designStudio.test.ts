/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BUILTIN_DESIGN_THEMES,
  ensureWcagAAContrast,
  evaluateThemeWcagAA,
  generateSmartTheme,
  generateThemeFromSeed,
  getContrastRatio,
  parseAndValidateDesignTheme,
  serializeThemeToDesignMd,
  switchThemeModeWithVariants,
  THEME_STYLE_NAMES,
} from '../services/designStudioService';
import {
  buildAllOverridesCss,
  cssColorToHex,
  getTypeBadgePrefix,
} from '../services/designInspectorService';
import { executeGuardedStateUpdate } from '../utils/renderSafetyGuard';
import { UserPreferencesStore } from '../utils/userPreferencesStore';
import { StandGateStore } from '../utils/standGateStore';

export function runDesignStudioTestSuite() {
  console.log('\n=======================================================');
  console.log('  DXB OPS DESIGN.MD STUDIO UNIT TEST SUITE');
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

  UserPreferencesStore.clearAllForTesting();

  // 1. All 20 requested Theme Styles present
  const expectedStyles = [
    'DXB Operations',
    'Airport Modern',
    'Terminal Blue',
    'Emirates Green',
    'Silk Purple',
    'Carbon',
    'Obsidian',
    'Night Ops',
    'Ocean',
    'Desert',
    'Sunset',
    'Arctic',
    'Tarmac Operations',
    'AOCC Command Center',
    'Flight Control',
    'Glassmorphism',
    'Microsoft Teams',
    'Windows 11',
    'Corporate',
    'Executive',
  ];
  assert('Contains all 20 built-in theme presets', BUILTIN_DESIGN_THEMES.length === 20);
  expectedStyles.forEach((expectedName) => {
    assert(
      `Theme Styles includes "${expectedName}"`,
      THEME_STYLE_NAMES.includes(expectedName as any) &&
        BUILTIN_DESIGN_THEMES.some((t) => t.name === expectedName)
    );
  });

  // 2. AI Smart Theme Generator: Name + Style + Optional Seed Color
  const concourseB = generateSmartTheme({
    name: 'Concourse B',
    style: 'Airport Modern',
    seedColor: '#0066FF',
    mode: 'light',
  });
  assert('AI Generator assigns custom name "Concourse B"', concourseB.name === 'Concourse B');
  assert('AI Generator assigns style "Airport Modern"', concourseB.style === 'Airport Modern');
  assert(
    'AI Generator builds full semantic palette (status, tables, cards, badges, buttons, light & dark variants)',
    Boolean(
      concourseB.colors.primary &&
        concourseB.colors.secondary &&
        concourseB.colors.tertiary &&
        concourseB.colors.border &&
        concourseB.colors.hover &&
        concourseB.colors.status &&
        concourseB.colors.tables &&
        concourseB.colors.cards &&
        concourseB.colors.badges &&
        concourseB.colors.buttons &&
        concourseB.colors.lightVariant &&
        concourseB.colors.darkVariant
    )
  );
  assert(
    'AI Generator passes WCAG AA across all surface/text/button/status/table checks',
    Boolean(concourseB.wcagReport?.passesAA && (concourseB.wcagReport?.minContrastRatio ?? 0) >= 4.5)
  );

  // Switch seamlessly to Dark Variant
  const concourseBDark = switchThemeModeWithVariants(concourseB, 'dark');
  assert('Dark variant switches mode to dark', concourseBDark.mode === 'dark');
  assert(
    'Dark variant satisfies WCAG AA contrast >= 4.5:1',
    Boolean(concourseBDark.wcagReport?.passesAA && (concourseBDark.wcagReport?.minContrastRatio ?? 0) >= 4.5)
  );

  // Check ALL 20 built-in presets pass WCAG AA in both light and dark modes
  BUILTIN_DESIGN_THEMES.forEach((preset) => {
    const lightEval = preset.colors.lightVariant ? evaluateThemeWcagAA(preset.colors.lightVariant) : null;
    const darkEval = preset.colors.darkVariant ? evaluateThemeWcagAA(preset.colors.darkVariant) : null;
    assert(
      `Preset "${preset.name}" passes WCAG AA in both Light & Dark variants`,
      Boolean(lightEval?.passesAA && darkEval?.passesAA),
      `light=${lightEval?.minContrastRatio}, dark=${darkEval?.minContrastRatio}`
    );
  });

  // 3. Smart Palette safeguards against white-on-white & black-on-dark
  const fixedWhiteOnWhite = ensureWcagAAContrast('#FFFFFF', '#FFFFFF', 4.5);
  assert(
    'Never allows white text on white background',
    getContrastRatio(fixedWhiteOnWhite, '#FFFFFF') >= 4.5
  );
  const fixedBlackOnDark = ensureWcagAAContrast('#000000', '#050B17', 4.5);
  assert(
    'Never allows black text on dark background',
    getContrastRatio(fixedBlackOnDark, '#050B17') >= 4.5
  );

  // 4. Serialization & round-trip YAML DESIGN.md parsing
  const dxbOps = BUILTIN_DESIGN_THEMES[0];
  const mdText = serializeThemeToDesignMd(dxbOps);
  assert('Serialized DESIGN.md contains YAML frontmatter delimiters', mdText.startsWith('---'));
  assert('Serialized DESIGN.md includes seed #059669', mdText.includes('#059669'));
  assert('Serialized DESIGN.md includes Space Grotesk & Hanken Grotesk', mdText.includes('Space Grotesk') && mdText.includes('Hanken Grotesk'));

  const parsedMd = parseAndValidateDesignTheme(mdText);
  assert('Round-trip DESIGN.md parses cleanly', parsedMd.valid && Boolean(parsedMd.theme));
  assert('Round-trip preserves name', parsedMd.theme?.name === 'DXB Operations');
  assert('Round-trip preserves primary color', parsedMd.theme?.colors.primary === dxbOps.colors.primary);
  assert('Round-trip preserves seedColor #059669', parsedMd.theme?.seedColor === '#059669');
  assert('Round-trip preserves card radius', parsedMd.theme?.radius.card === 4);

  // 5. Flat / Prompt-style YAML parsing & validation
  const promptStyleMd = `---
name: DXB Operations
colors:
primary: "#059669"
secondary: "#D97706"
tertiary: "#0284C7"
background: "#F8FAFC"
surface: "#FFFFFF"
text: "#0F172A"

typography:
headline: Space Grotesk
body: Hanken Grotesk
mono: JetBrains Mono

radius:
card: 4
button: 4

shadow:
style: minimal
---`;
  const parsedFlat = parseAndValidateDesignTheme(promptStyleMd);
  assert('Prompt-style YAML parses validly', parsedFlat.valid && Boolean(parsedFlat.theme));
  assert('Prompt-style YAML parses secondary #D97706', parsedFlat.theme?.colors.secondary === '#D97706');
  assert('Prompt-style YAML parses shadow minimal', parsedFlat.theme?.shadow.style === 'minimal');

  const dxbTheme2Md = `---
name: DXB Theme 2
style: Airport Modern
mode: dark
seedColor: "#0066FF"
harmony: Fidelity
colors:
  primary: "#297EFF"
  secondary: "#E85F40"
  tertiary: "#CDEC46"
  neutral: "#94A3B8"
  background: "#0B0F13"
  surface: "#151B23"
  text: "#F8FAFC"
  border: "#303B4B"
typography:
  headline: Plus Jakarta Sans
  body: Hanken Grotesk
  mono: JetBrains Mono
radius:
  card: 21
  button: 21
spacing: comfortable
shadow:
  style: glass
---`;
  const parsedDxbTheme2 = parseAndValidateDesignTheme(dxbTheme2Md);
  assert('DXB Theme 2 DESIGN.md parses', parsedDxbTheme2.valid && Boolean(parsedDxbTheme2.theme));
  const dxbTheme2 = parsedDxbTheme2.theme;
  assert(
    'DXB Theme 2 preserves the supplied dark palette and design settings',
    Boolean(
      dxbTheme2 &&
        dxbTheme2.mode === 'dark' &&
        dxbTheme2.colors.background === '#0B0F13' &&
        dxbTheme2.colors.surface === '#151B23' &&
        dxbTheme2.colors.text === '#F8FAFC' &&
        dxbTheme2.colors.border === '#303B4B' &&
        dxbTheme2.radius.card === 21 &&
        dxbTheme2.radius.button === 21 &&
        dxbTheme2.shadow.style === 'glass' &&
        dxbTheme2.typography.headline === 'Plus Jakarta Sans'
    )
  );
  const dxbTheme2Light = dxbTheme2 ? switchThemeModeWithVariants(dxbTheme2, 'light') : null;
  assert(
    'DXB Theme 2 light variant uses light surfaces and readable text',
    Boolean(
      dxbTheme2Light &&
        dxbTheme2Light.mode === 'light' &&
        getContrastRatio(dxbTheme2Light.colors.text, dxbTheme2Light.colors.background) >= 4.5 &&
        getContrastRatio(dxbTheme2Light.colors.text, dxbTheme2Light.colors.surface) >= 4.5 &&
        dxbTheme2Light.colors.background !== '#0B0F13' &&
        dxbTheme2Light.colors.surface !== '#151B23'
    )
  );
  assert(
    'DXB Theme 2 light accents meet WCAG AA contrast',
    Boolean(
      dxbTheme2Light &&
        getContrastRatio(dxbTheme2Light.colors.primary, dxbTheme2Light.colors.surface) >= 4.5 &&
        getContrastRatio(dxbTheme2Light.colors.secondary, dxbTheme2Light.colors.surface) >= 4.5 &&
        getContrastRatio(dxbTheme2Light.colors.tertiary, dxbTheme2Light.colors.surface) >= 4.5
    )
  );
  const dxbTheme2DarkAgain = dxbTheme2Light ? switchThemeModeWithVariants(dxbTheme2Light, 'dark') : null;
  assert(
    'Switching DXB Theme 2 back to dark restores its supplied palette',
    Boolean(
      dxbTheme2DarkAgain &&
        dxbTheme2DarkAgain.colors.background === '#0B0F13' &&
        dxbTheme2DarkAgain.colors.surface === '#151B23' &&
        dxbTheme2DarkAgain.colors.primary === '#297EFF'
    )
  );

  // 6. JSON import parsing & invalid rejection
  const jsonTheme = JSON.stringify({
    name: 'JSON Cargo Theme',
    style: 'Carbon',
    mode: 'dark',
    colors: { primary: '#19CDCD', secondary: '#F5A300', tertiary: '#38BDF8' },
    typography: { headline: 'Outfit', body: 'Inter', mono: 'JetBrains Mono' },
    radius: { card: 8, button: 6 },
    shadow: { style: 'elevated' },
  });
  const parsedJson = parseAndValidateDesignTheme(jsonTheme);
  assert('Valid JSON theme imports cleanly', parsedJson.valid && parsedJson.theme?.name === 'JSON Cargo Theme');

  const invalidHex = parseAndValidateDesignTheme('---\nname: Bad\ncolors:\n  primary: "not-a-hex"\n---');
  assert('Invalid hex color rejected during validation', !invalidHex.valid && invalidHex.errors.length > 0);

  // 7. Legacy Seed generator compatibility & WCAG verification
  const generatedDark = generateThemeFromSeed('#19CDCD', 'dark', 'Vibrant', { name: 'Teal Ops' });
  assert('Seed generator respects dark mode', generatedDark.mode === 'dark');
  assert('Seed generator ensures WCAG AA primary contrast on dark surface', getContrastRatio(generatedDark.colors.primary, generatedDark.colors.surface) >= 4.5);

  // 8. Strict per-user theme storage isolation (userPreferences/{userId}/themes)
  UserPreferencesStore.setActiveUser('ops-user-1');
  assert(
    'Per-user storage path follows userPreferences/{userId}/themes',
    UserPreferencesStore.getUserThemesStoragePath('ops-user-1') === 'userPreferences/ops-user-1/themes'
  );

  UserPreferencesStore.saveUserDesignTheme(
    { ...generatedDark, id: 'custom-u1-theme', name: 'User 1 Private Theme' },
    'ops-user-1'
  );
  UserPreferencesStore.setActiveDesignThemeId('custom-u1-theme', 'ops-user-1');

  assert(
    'User 1 sees saved custom theme',
    UserPreferencesStore.getUserDesignThemes('ops-user-1').some((t) => t.id === 'custom-u1-theme')
  );
  assert(
    'User 2 does NOT see User 1 custom themes',
    UserPreferencesStore.getUserDesignThemes('ops-user-2').length === 0
  );
  assert(
    'User 2 activeDesignThemeId remains null (never affected globally)',
    UserPreferencesStore.getActiveDesignThemeId('ops-user-2') === null
  );
  assert(
    'StandGateStore shared operationalSettings remains completely free of theme state',
    !('theme' in (StandGateStore.getState().operationalSettings as any))
  );

  // 9. Design Mode Inspector Badges, Color Conversion & Targeted Element CSS Overrides
  assert('Card type badge renders 📦 Card Selected', getTypeBadgePrefix('Card') === '📦 Card Selected');
  assert('Button type badge renders 🔘 Button Selected', getTypeBadgePrefix('Button') === '🔘 Button Selected');
  assert('Table type badge renders 📊 Table Selected', getTypeBadgePrefix('Table') === '📊 Table Selected');
  assert('Badge type badge renders 🏷 Badge Selected', getTypeBadgePrefix('Badge') === '🏷 Badge Selected');
  assert('Panel type badge renders 📋 Panel Selected', getTypeBadgePrefix('Panel') === '📋 Panel Selected');
  assert('cssColorToHex converts rgb(5, 150, 105) to #059669', cssColorToHex('rgb(5, 150, 105)') === '#059669');

  const overrideCss = buildAllOverridesCss(
    {
      ...dxbOps,
      elementOverrides: {
        'arrivals-live-feed': {
          background: '#EFF6FF',
          border: '#2563EB',
          borderWidth: 2,
          radius: 16,
          padding: '16px',
          margin: '4px',
          width: '100%',
        },
      },
    },
    null,
    null
  );
  assert(
    'buildAllOverridesCss emits targeted [data-design-node-id="arrivals-live-feed"] rule',
    overrideCss.includes('[data-design-node-id="arrivals-live-feed"]') &&
      overrideCss.includes('#EFF6FF') &&
      overrideCss.includes('border-width: 2px')
  );

  // 10. Render Safety Validation Guard
  const warningsCaptured: string[] = [];
  const origWarn = console.warn;
  console.warn = (...args: any[]) => {
    warningsCaptured.push(args.map((a) => String(a)).join(' '));
  };
  let executedOutsideRender = false;
  const safeResult = executeGuardedStateUpdate({ current: false }, 'DesignMdStudio', 'safeClick', () => {
    executedOutsideRender = true;
  });
  const warningsAfterSafe = warningsCaptured.length;
  const blockedResult = executeGuardedStateUpdate({ current: true }, 'DesignMdStudio', 'badRenderCall', () => {});
  console.warn = origWarn;

  assert('Safe update outside render runs synchronously with zero warning', safeResult === true && executedOutsideRender && warningsAfterSafe === 0);
  assert(
    'Illegal update during render emits "Illegal render state update detected"',
    blockedResult === false && warningsCaptured.some((w) => w.includes('Illegal render state update detected'))
  );

  console.log('\n=======================================================');
  console.log(`  SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('=======================================================\n');

  if (failed > 0) {
    throw new Error(`Design Studio test suite failed with ${failed} failure(s).`);
  }
}

if (process.argv[1] && process.argv[1].endsWith('designStudio.test.ts')) {
  runDesignStudioTestSuite();
}
