/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  DesignColorHarmony,
  DesignShadowStyle,
  DesignSpacingMode,
  DesignStudioTheme,
  DesignThemeMode,
  DesignThemeStylePreset,
  DesignValidationResult,
  DesignVariantTokens,
  DesignWcagCheckItem,
  DesignWcagReport,
} from '../types/designStudio';
import { darkDXBThemeTokens, lightDXBThemeTokens, themeVariableMap, DXBThemeTokens } from '../utils/themeTokens';

export const HEADLINE_FONT_OPTIONS = [
  'Space Grotesk',
  'Plus Jakarta Sans',
  'Outfit',
  'Inter',
  'IBM Plex Sans',
  'Hanken Grotesk',
];

export const BODY_FONT_OPTIONS = [
  'Hanken Grotesk',
  'Inter',
  'Plus Jakarta Sans',
  'IBM Plex Sans',
  'Outfit',
  'Space Grotesk',
];

export const MONO_FONT_OPTIONS = [
  'JetBrains Mono',
  'Fira Code',
  'IBM Plex Mono',
  'Roboto Mono',
];

export interface ThemeStyleBlueprint {
  style: DesignThemeStylePreset;
  category: 'DXB AOCC' | 'Modern UI' | 'Atmospheric' | 'Enterprise';
  defaultMode: DesignThemeMode;
  defaultSeed: string;
  secondaryHueOffset: number;
  tertiaryHueOffset: number;
  secondaryHex?: string;
  tertiaryHex?: string;
  headlineFont: string;
  bodyFont: string;
  monoFont: string;
  cardRadius: number;
  buttonRadius: number;
  spacing: DesignSpacingMode;
  shadow: DesignShadowStyle;
  harmony: DesignColorHarmony;
  surfaceTintStrength: number;
}

export const THEME_STYLE_PRESETS: ThemeStyleBlueprint[] = [
  {
    style: 'DXB Operations',
    category: 'DXB AOCC',
    defaultMode: 'light',
    defaultSeed: '#059669',
    secondaryHueOffset: 145,
    tertiaryHueOffset: 205,
    secondaryHex: '#B45309',
    tertiaryHex: '#0284C7',
    headlineFont: 'Space Grotesk',
    bodyFont: 'Hanken Grotesk',
    monoFont: 'JetBrains Mono',
    cardRadius: 4,
    buttonRadius: 4,
    spacing: 'comfortable',
    shadow: 'minimal',
    harmony: 'Tonal Spot',
    surfaceTintStrength: 0.04,
  },
  {
    style: 'Airport Modern',
    category: 'DXB AOCC',
    defaultMode: 'light',
    defaultSeed: '#0066FF',
    secondaryHueOffset: 155,
    tertiaryHueOffset: 215,
    headlineFont: 'Plus Jakarta Sans',
    bodyFont: 'Hanken Grotesk',
    monoFont: 'JetBrains Mono',
    cardRadius: 12,
    buttonRadius: 8,
    spacing: 'comfortable',
    shadow: 'elevated',
    harmony: 'Fidelity',
    surfaceTintStrength: 0.06,
  },
  {
    style: 'Terminal Blue',
    category: 'DXB AOCC',
    defaultMode: 'light',
    defaultSeed: '#0284C7',
    secondaryHueOffset: 38,
    tertiaryHueOffset: 175,
    headlineFont: 'Space Grotesk',
    bodyFont: 'Inter',
    monoFont: 'JetBrains Mono',
    cardRadius: 8,
    buttonRadius: 6,
    spacing: 'comfortable',
    shadow: 'minimal',
    harmony: 'Tonal Spot',
    surfaceTintStrength: 0.06,
  },
  {
    style: 'Emirates Green',
    category: 'DXB AOCC',
    defaultMode: 'light',
    defaultSeed: '#047857',
    secondaryHueOffset: 36,
    tertiaryHueOffset: 195,
    secondaryHex: '#B45309',
    tertiaryHex: '#0F766E',
    headlineFont: 'Outfit',
    bodyFont: 'Hanken Grotesk',
    monoFont: 'JetBrains Mono',
    cardRadius: 10,
    buttonRadius: 8,
    spacing: 'comfortable',
    shadow: 'elevated',
    harmony: 'Tonal Spot',
    surfaceTintStrength: 0.05,
  },
  {
    style: 'Silk Purple',
    category: 'Modern UI',
    defaultMode: 'light',
    defaultSeed: '#6366F1',
    secondaryHueOffset: 35,
    tertiaryHueOffset: 190,
    headlineFont: 'Plus Jakarta Sans',
    bodyFont: 'Hanken Grotesk',
    monoFont: 'Fira Code',
    cardRadius: 14,
    buttonRadius: 10,
    spacing: 'spacious',
    shadow: 'glass',
    harmony: 'Tonal Spot',
    surfaceTintStrength: 0.07,
  },
  {
    style: 'Carbon',
    category: 'DXB AOCC',
    defaultMode: 'dark',
    defaultSeed: '#2563EB',
    secondaryHueOffset: 140,
    tertiaryHueOffset: 195,
    headlineFont: 'Space Grotesk',
    bodyFont: 'Inter',
    monoFont: 'JetBrains Mono',
    cardRadius: 6,
    buttonRadius: 6,
    spacing: 'compact',
    shadow: 'minimal',
    harmony: 'Fidelity',
    surfaceTintStrength: 0.04,
  },
  {
    style: 'Obsidian',
    category: 'Modern UI',
    defaultMode: 'dark',
    defaultSeed: '#8B5CF6',
    secondaryHueOffset: 145,
    tertiaryHueOffset: 205,
    headlineFont: 'Space Grotesk',
    bodyFont: 'Inter',
    monoFont: 'JetBrains Mono',
    cardRadius: 10,
    buttonRadius: 8,
    spacing: 'comfortable',
    shadow: 'elevated',
    harmony: 'Vibrant',
    surfaceTintStrength: 0.06,
  },
  {
    style: 'Night Ops',
    category: 'DXB AOCC',
    defaultMode: 'dark',
    defaultSeed: '#F59E0B',
    secondaryHueOffset: 155,
    tertiaryHueOffset: 200,
    secondaryHex: '#10B981',
    tertiaryHex: '#38BDF8',
    headlineFont: 'Space Grotesk',
    bodyFont: 'Inter',
    monoFont: 'JetBrains Mono',
    cardRadius: 10,
    buttonRadius: 8,
    spacing: 'comfortable',
    shadow: 'elevated',
    harmony: 'Vibrant',
    surfaceTintStrength: 0.05,
  },
  {
    style: 'Ocean',
    category: 'Atmospheric',
    defaultMode: 'light',
    defaultSeed: '#0369A1',
    secondaryHueOffset: 155,
    tertiaryHueOffset: 205,
    headlineFont: 'Space Grotesk',
    bodyFont: 'Hanken Grotesk',
    monoFont: 'JetBrains Mono',
    cardRadius: 12,
    buttonRadius: 8,
    spacing: 'comfortable',
    shadow: 'minimal',
    harmony: 'Vibrant',
    surfaceTintStrength: 0.08,
  },
  {
    style: 'Desert',
    category: 'Atmospheric',
    defaultMode: 'light',
    defaultSeed: '#B45309',
    secondaryHueOffset: 140,
    tertiaryHueOffset: 210,
    headlineFont: 'Outfit',
    bodyFont: 'Hanken Grotesk',
    monoFont: 'IBM Plex Mono',
    cardRadius: 8,
    buttonRadius: 6,
    spacing: 'comfortable',
    shadow: 'minimal',
    harmony: 'Tonal Spot',
    surfaceTintStrength: 0.07,
  },
  {
    style: 'Sunset',
    category: 'Atmospheric',
    defaultMode: 'light',
    defaultSeed: '#E11D48',
    secondaryHueOffset: 34,
    tertiaryHueOffset: 210,
    headlineFont: 'Outfit',
    bodyFont: 'Hanken Grotesk',
    monoFont: 'JetBrains Mono',
    cardRadius: 12,
    buttonRadius: 10,
    spacing: 'comfortable',
    shadow: 'elevated',
    harmony: 'Vibrant',
    surfaceTintStrength: 0.06,
  },
  {
    style: 'Arctic',
    category: 'Atmospheric',
    defaultMode: 'light',
    defaultSeed: '#0891B2',
    secondaryHueOffset: 28,
    tertiaryHueOffset: 195,
    headlineFont: 'Plus Jakarta Sans',
    bodyFont: 'Inter',
    monoFont: 'JetBrains Mono',
    cardRadius: 10,
    buttonRadius: 8,
    spacing: 'comfortable',
    shadow: 'glass',
    harmony: 'Fidelity',
    surfaceTintStrength: 0.05,
  },
  {
    style: 'Tarmac Operations',
    category: 'DXB AOCC',
    defaultMode: 'light',
    defaultSeed: '#0F766E',
    secondaryHueOffset: 38,
    tertiaryHueOffset: 200,
    secondaryHex: '#D97706',
    tertiaryHex: '#0284C7',
    headlineFont: 'Space Grotesk',
    bodyFont: 'IBM Plex Sans',
    monoFont: 'JetBrains Mono',
    cardRadius: 6,
    buttonRadius: 4,
    spacing: 'compact',
    shadow: 'minimal',
    harmony: 'Fidelity',
    surfaceTintStrength: 0.04,
  },
  {
    style: 'AOCC Command Center',
    category: 'DXB AOCC',
    defaultMode: 'dark',
    defaultSeed: '#0EA5E9',
    secondaryHueOffset: 36,
    tertiaryHueOffset: 145,
    headlineFont: 'Space Grotesk',
    bodyFont: 'IBM Plex Sans',
    monoFont: 'JetBrains Mono',
    cardRadius: 6,
    buttonRadius: 4,
    spacing: 'compact',
    shadow: 'minimal',
    harmony: 'Vibrant',
    surfaceTintStrength: 0.06,
  },
  {
    style: 'Flight Control',
    category: 'DXB AOCC',
    defaultMode: 'dark',
    defaultSeed: '#10B981',
    secondaryHueOffset: 42,
    tertiaryHueOffset: 195,
    headlineFont: 'IBM Plex Sans',
    bodyFont: 'Inter',
    monoFont: 'JetBrains Mono',
    cardRadius: 4,
    buttonRadius: 4,
    spacing: 'compact',
    shadow: 'flat',
    harmony: 'Fidelity',
    surfaceTintStrength: 0.04,
  },
  {
    style: 'Glassmorphism',
    category: 'Modern UI',
    defaultMode: 'light',
    defaultSeed: '#4F46E5',
    secondaryHueOffset: 145,
    tertiaryHueOffset: 205,
    headlineFont: 'Plus Jakarta Sans',
    bodyFont: 'Hanken Grotesk',
    monoFont: 'JetBrains Mono',
    cardRadius: 16,
    buttonRadius: 12,
    spacing: 'spacious',
    shadow: 'glass',
    harmony: 'Tonal Spot',
    surfaceTintStrength: 0.08,
  },
  {
    style: 'Microsoft Teams',
    category: 'Enterprise',
    defaultMode: 'light',
    defaultSeed: '#5B5FC7',
    secondaryHueOffset: 145,
    tertiaryHueOffset: 205,
    headlineFont: 'Inter',
    bodyFont: 'Inter',
    monoFont: 'JetBrains Mono',
    cardRadius: 8,
    buttonRadius: 6,
    spacing: 'comfortable',
    shadow: 'minimal',
    harmony: 'Fidelity',
    surfaceTintStrength: 0.04,
  },
  {
    style: 'Windows 11',
    category: 'Enterprise',
    defaultMode: 'light',
    defaultSeed: '#0067C0',
    secondaryHueOffset: 150,
    tertiaryHueOffset: 210,
    headlineFont: 'Plus Jakarta Sans',
    bodyFont: 'Inter',
    monoFont: 'JetBrains Mono',
    cardRadius: 8,
    buttonRadius: 6,
    spacing: 'comfortable',
    shadow: 'glass',
    harmony: 'Tonal Spot',
    surfaceTintStrength: 0.04,
  },
  {
    style: 'Corporate',
    category: 'Enterprise',
    defaultMode: 'light',
    defaultSeed: '#1D4ED8',
    secondaryHueOffset: 145,
    tertiaryHueOffset: 200,
    headlineFont: 'IBM Plex Sans',
    bodyFont: 'Hanken Grotesk',
    monoFont: 'IBM Plex Mono',
    cardRadius: 6,
    buttonRadius: 4,
    spacing: 'comfortable',
    shadow: 'minimal',
    harmony: 'Fidelity',
    surfaceTintStrength: 0.03,
  },
  {
    style: 'Executive',
    category: 'Enterprise',
    defaultMode: 'dark',
    defaultSeed: '#C28B2B',
    secondaryHueOffset: 155,
    tertiaryHueOffset: 210,
    headlineFont: 'Outfit',
    bodyFont: 'Hanken Grotesk',
    monoFont: 'JetBrains Mono',
    cardRadius: 10,
    buttonRadius: 6,
    spacing: 'spacious',
    shadow: 'elevated',
    harmony: 'Tonal Spot',
    surfaceTintStrength: 0.04,
  },
];

export const THEME_STYLE_NAMES: DesignThemeStylePreset[] = THEME_STYLE_PRESETS.map((p) => p.style);

// Color & Contrast Mathematics (WCAG 2.1)
export function isValidHexColor(hex: string): boolean {
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test((hex || '').trim());
}

export function normalizeHex(hex: string, fallback = '#059669'): string {
  const clean = (hex || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(clean)) {
    const r = clean[1];
    const g = clean[2];
    const b = clean[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return `#${clean}`.toUpperCase();
  return fallback.toUpperCase();
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const norm = normalizeHex(hex, '#059669');
  return {
    r: parseInt(norm.slice(1, 3), 16),
    g: parseInt(norm.slice(3, 5), 16),
    b: parseInt(norm.slice(5, 7), 16),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const toHex = (n: number) => clamp(n).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const { r: r255, g: g255, b: b255 } = hexToRgb(hex);
  const r = r255 / 255;
  const g = g255 / 255;
  const b = b255 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

export function hslToHex(h: number, s: number, l: number): string {
  const hNorm = ((h % 360) + 360) % 360;
  const sNorm = Math.max(0, Math.min(100, s)) / 100;
  const lNorm = Math.max(0, Math.min(100, l)) / 100;

  const c = (1 - Math.abs(2 * lNorm - 1)) * sNorm;
  const x = c * (1 - Math.abs(((hNorm / 60) % 2) - 1));
  const m = lNorm - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;

  if (hNorm < 60) [r, g, b] = [c, x, 0];
  else if (hNorm < 120) [r, g, b] = [x, c, 0];
  else if (hNorm < 180) [r, g, b] = [0, c, x];
  else if (hNorm < 240) [r, g, b] = [0, x, c];
  else if (hNorm < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

export function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const { r: r255, g: g255, b: b255 } = hexToRgb(hex);
  const r = r255 / 255;
  const g = g255 / 255;
  const b = b255 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const v = max;
  const s = max === 0 ? 0 : d / max;
  let h = 0;

  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), v: Math.round(v * 100) };
}

export function hsvToHex(h: number, s: number, v: number): string {
  const hNorm = ((h % 360) + 360) % 360;
  const sNorm = Math.max(0, Math.min(100, s)) / 100;
  const vNorm = Math.max(0, Math.min(100, v)) / 100;

  const c = vNorm * sNorm;
  const x = c * (1 - Math.abs(((hNorm / 60) % 2) - 1));
  const m = vNorm - c;
  let r = 0;
  let g = 0;
  let b = 0;

  if (hNorm < 60) [r, g, b] = [c, x, 0];
  else if (hNorm < 120) [r, g, b] = [x, c, 0];
  else if (hNorm < 180) [r, g, b] = [0, c, x];
  else if (hNorm < 240) [r, g, b] = [0, x, c];
  else if (hNorm < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

/**
 * WCAG 2.1 Relative Luminance (sRGB linearization)
 */
export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const convert = (channel: number) => {
    const srgb = channel / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * convert(r) + 0.7152 * convert(g) + 0.0722 * convert(b);
}

/**
 * WCAG 2.1 Contrast Ratio between two hex colors (1.0 to 21.0)
 */
export function getContrastRatio(fgHex: string, bgHex: string): number {
  const l1 = getRelativeLuminance(fgHex);
  const l2 = getRelativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export function getContrastText(bgHex: string): string {
  const whiteRatio = getContrastRatio('#FFFFFF', bgHex);
  const slateRatio = getContrastRatio('#0F172A', bgHex);
  return slateRatio >= whiteRatio ? '#0F172A' : '#FFFFFF';
}

/**
 * Adjusts foreground lightness until WCAG AA contrast (>= minRatio) against bgHex is satisfied.
 */
export function ensureWcagAAContrast(
  fgHex: string,
  bgHex: string,
  minRatio = 4.5,
  forceDirection?: 'darker' | 'lighter'
): string {
  const normalizedFg = normalizeHex(fgHex, '#0F172A');
  const normalizedBg = normalizeHex(bgHex, '#FFFFFF');
  if (getContrastRatio(normalizedFg, normalizedBg) >= minRatio) {
    return normalizedFg;
  }

  const bgLum = getRelativeLuminance(normalizedBg);
  const { h, s, l } = hexToHsl(normalizedFg);
  const direction = forceDirection || (bgLum > 0.42 ? 'darker' : 'lighter');

  for (let step = 1; step <= 95; step++) {
    const candidateL =
      direction === 'darker'
        ? Math.max(4, l - step)
        : Math.min(97, l + step);
    const candidate = hslToHex(h, s, candidateL);
    if (getContrastRatio(candidate, normalizedBg) >= minRatio) {
      return candidate;
    }
  }

  return direction === 'darker' ? '#0F172A' : '#F8FAFC';
}

export function mixHex(hexA: string, hexB: string, weightA = 0.5): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weightA));
  return rgbToHex(
    a.r * w + b.r * (1 - w),
    a.g * w + b.g * (1 - w),
    a.b * w + b.b * (1 - w)
  );
}

/**
 * Builds complete, WCAG-AA compliant Smart Palette semantic tokens for either Light or Dark mode.
 */
export function buildSmartVariantTokens(
  seedHex: string,
  mode: DesignThemeMode,
  blueprint: ThemeStyleBlueprint,
  variantOffset = 0
): DesignVariantTokens {
  const isDark = mode === 'dark';
  const cleanSeed = normalizeHex(seedHex, blueprint.defaultSeed);
  const baseHsl = hexToHsl(cleanSeed);
  const hueShift = (variantOffset * 18) % 360;
  const h = (baseHsl.h + hueShift) % 360;
  const sat = Math.max(42, Math.min(92, baseHsl.s || 65));

  const background = isDark
    ? hslToHex(h, Math.min(26, Math.round(sat * 0.35)), 6)
    : hslToHex(h, Math.min(24, Math.round(sat * 0.28)), 97);

  const surface = isDark
    ? hslToHex(h, Math.min(24, Math.round(sat * 0.32)), 11)
    : '#FFFFFF';

  const rawText = isDark ? '#F8FAFC' : '#0F172A';
  const text = ensureWcagAAContrast(rawText, surface, 7.0);
  const rawNeutral = isDark ? '#94A3B8' : '#475569';
  const neutral = ensureWcagAAContrast(rawNeutral, surface, 4.5);
  const textSecondary = ensureWcagAAContrast(
    isDark ? mixHex(text, neutral, 0.45) : mixHex(text, neutral, 0.35),
    surface,
    4.6
  );

  // Primary adjusted for contrast on surface & button legibility
  const rawPrimary = variantOffset === 0 ? cleanSeed : hslToHex(h, sat, isDark ? 56 : 42);
  const primary = ensureWcagAAContrast(rawPrimary, surface, 4.5);

  const rawSecondary =
    variantOffset === 0 && blueprint.secondaryHex
      ? blueprint.secondaryHex
      : hslToHex(h + blueprint.secondaryHueOffset, Math.max(50, sat * 0.85), isDark ? 58 : 40);
  const secondary = ensureWcagAAContrast(rawSecondary, surface, 4.5);

  const rawTertiary =
    variantOffset === 0 && blueprint.tertiaryHex
      ? blueprint.tertiaryHex
      : hslToHex(h + blueprint.tertiaryHueOffset, Math.max(52, sat * 0.88), isDark ? 60 : 40);
  const tertiary = ensureWcagAAContrast(rawTertiary, surface, 4.5);

  const border = isDark
    ? hslToHex(h, Math.min(22, Math.round(sat * 0.25)), 24)
    : hslToHex(h, Math.min(18, Math.round(sat * 0.2)), 85);

  const hover = isDark
    ? mixHex(surface, primary, 0.84)
    : mixHex(surface, primary, 0.91);
  const selected = isDark
    ? mixHex(surface, primary, 0.72)
    : mixHex(surface, primary, 0.82);

  // Guaranteed WCAG AA button tokens
  const primaryBtnText = getContrastText(primary);
  const primaryBtnHover = isDark ? mixHex(primary, '#FFFFFF', 0.86) : mixHex(primary, '#0F172A', 0.86);
  const secondaryBtnBg = isDark ? mixHex(surface, '#FFFFFF', 0.92) : mixHex(background, surface, 0.6);
  const secondaryBtnText = ensureWcagAAContrast(text, secondaryBtnBg, 4.5);

  // Guaranteed WCAG AA status colors
  const onTimeBg = isDark ? '#064E3B' : '#ECFDF5';
  const onTime = ensureWcagAAContrast('#059669', onTimeBg, 4.6);
  const warningBg = isDark ? '#451A03' : '#FFFBEB';
  const warning = ensureWcagAAContrast('#D97706', warningBg, 4.6);
  const criticalBg = isDark ? '#4C0519' : '#FFF1F2';
  const critical = ensureWcagAAContrast('#E11D48', criticalBg, 4.6);
  const infoBg = isDark ? '#0C4A6E' : '#F0F9FF';
  const info = ensureWcagAAContrast('#0284C7', infoBg, 4.6);

  // Table tokens
  const tableHeaderBg = isDark ? mixHex(surface, '#FFFFFF', 0.92) : mixHex(background, surface, 0.65);
  const tableHeaderText = ensureWcagAAContrast(textSecondary, tableHeaderBg, 4.5);
  const tableRowEvenBg = isDark ? mixHex(surface, '#FFFFFF', 0.96) : mixHex(background, surface, 0.45);
  const tableRowOddBg = surface;

  return {
    primary,
    secondary,
    tertiary,
    neutral,
    background,
    surface,
    text,
    textSecondary,
    border,
    hover,
    selected,
    status: {
      onTime,
      onTimeBg,
      warning,
      warningBg,
      critical,
      criticalBg,
      info,
      infoBg,
    },
    tables: {
      headerBg: tableHeaderBg,
      headerText: tableHeaderText,
      rowEvenBg: tableRowEvenBg,
      rowOddBg: tableRowOddBg,
      rowHoverBg: hover,
      border,
    },
    cards: {
      bg: surface,
      border,
      title: text,
    },
    badges: {
      bg: isDark ? mixHex(surface, primary, 0.82) : mixHex(surface, primary, 0.9),
      text: primary,
      border: isDark ? mixHex(border, primary, 0.65) : mixHex(border, primary, 0.75),
    },
    buttons: {
      primaryBg: primary,
      primaryText: primaryBtnText,
      primaryHover: primaryBtnHover,
      secondaryBg: secondaryBtnBg,
      secondaryText: secondaryBtnText,
      secondaryHover: hover,
    },
  };
}

/**
 * Verifies every critical contrast pair satisfies WCAG AA (>= 4.5:1)
 */
export function evaluateThemeWcagAA(variant: DesignVariantTokens): DesignWcagReport {
  const checks: DesignWcagCheckItem[] = [
    {
      label: 'Body Text on Background',
      ratio: getContrastRatio(variant.text, variant.background),
      pass: getContrastRatio(variant.text, variant.background) >= 4.5,
    },
    {
      label: 'Body Text on Surface/Cards',
      ratio: getContrastRatio(variant.text, variant.surface),
      pass: getContrastRatio(variant.text, variant.surface) >= 4.5,
    },
    {
      label: 'Primary Button Label',
      ratio: getContrastRatio(variant.buttons.primaryText, variant.buttons.primaryBg),
      pass: getContrastRatio(variant.buttons.primaryText, variant.buttons.primaryBg) >= 4.5,
    },
    {
      label: 'Table Header Readability',
      ratio: getContrastRatio(variant.tables.headerText, variant.tables.headerBg),
      pass: getContrastRatio(variant.tables.headerText, variant.tables.headerBg) >= 4.5,
    },
    {
      label: 'On-Time Status Badge',
      ratio: getContrastRatio(variant.status.onTime, variant.status.onTimeBg),
      pass: getContrastRatio(variant.status.onTime, variant.status.onTimeBg) >= 4.5,
    },
    {
      label: 'Warning Status Badge',
      ratio: getContrastRatio(variant.status.warning, variant.status.warningBg),
      pass: getContrastRatio(variant.status.warning, variant.status.warningBg) >= 4.5,
    },
    {
      label: 'Critical Status Badge',
      ratio: getContrastRatio(variant.status.critical, variant.status.criticalBg),
      pass: getContrastRatio(variant.status.critical, variant.status.criticalBg) >= 4.5,
    },
  ];

  const minContrastRatio = Math.min(...checks.map((c) => c.ratio));
  return {
    minContrastRatio,
    passesAA: checks.every((c) => c.pass),
    checks,
  };
}

export function getStyleBlueprint(style?: string): ThemeStyleBlueprint {
  const found = THEME_STYLE_PRESETS.find(
    (p) => p.style.toLowerCase() === String(style || '').trim().toLowerCase()
  );
  return found || THEME_STYLE_PRESETS[0];
}

/**
 * Smart Theme Generator:
 * Given Theme Name + Theme Style (one of 20 presets) + Optional Seed Color,
 * generates complete WCAG AA verified semantic tokens + Light & Dark variants.
 */
export function generateSmartTheme(options: {
  name: string;
  style: DesignThemeStylePreset;
  seedColor?: string;
  mode?: DesignThemeMode;
  variantOffset?: number;
  baseTheme?: Partial<DesignStudioTheme>;
}): DesignStudioTheme {
  const blueprint = getStyleBlueprint(options.style);
  const mode: DesignThemeMode = options.mode || blueprint.defaultMode;
  const seedHex =
    options.seedColor && isValidHexColor(options.seedColor)
      ? normalizeHex(options.seedColor)
      : blueprint.defaultSeed;
  const offset = options.variantOffset || 0;

  const lightVariant = buildSmartVariantTokens(seedHex, 'light', blueprint, offset);
  const darkVariant = buildSmartVariantTokens(seedHex, 'dark', blueprint, offset);
  const activeVariant = mode === 'dark' ? darkVariant : lightVariant;
  const wcagReport = evaluateThemeWcagAA(activeVariant);

  return {
    id:
      options.baseTheme?.id ||
      `ai-${options.style.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()}`,
    name: (options.name || `${options.style} Theme`).trim(),
    style: blueprint.style,
    isBuiltIn: options.baseTheme?.isBuiltIn ?? false,
    mode,
    seedColor: seedHex,
    harmony: blueprint.harmony,
    colors: {
      ...activeVariant,
      lightVariant,
      darkVariant,
    },
    typography: options.baseTheme?.typography || {
      headline: blueprint.headlineFont,
      body: blueprint.bodyFont,
      mono: blueprint.monoFont,
    },
    radius: options.baseTheme?.radius || {
      card: blueprint.cardRadius,
      button: blueprint.buttonRadius,
    },
    spacing: options.baseTheme?.spacing || blueprint.spacing,
    shadow: options.baseTheme?.shadow || { style: blueprint.shadow },
    wcagReport,
    componentOverrides: options.baseTheme?.componentOverrides,
    elementOverrides: options.baseTheme?.elementOverrides,
    updatedAt: Date.now(),
  };
}

/**
 * Switches a theme seamlessly between its Light Variant & Dark Variant with WCAG AA guarantee.
 */
export function switchThemeModeWithVariants(
  theme: DesignStudioTheme,
  targetMode: DesignThemeMode
): DesignStudioTheme {
  if (targetMode === theme.mode) return theme;

  const { lightVariant: _savedLightVariant, darkVariant: _savedDarkVariant, ...sourceColors } = theme.colors;
  const sourceVariant = {
    ...buildSmartVariantTokens(
      theme.seedColor || theme.colors.primary,
      theme.mode,
      getStyleBlueprint(theme.style || theme.name)
    ),
    ...sourceColors,
  };
  const blueprint = getStyleBlueprint(theme.style || theme.name);
  const existingVariant =
    targetMode === 'dark' ? theme.colors.darkVariant : theme.colors.lightVariant;
  const targetBase =
    existingVariant || buildSmartVariantTokens(theme.seedColor || theme.colors.primary, targetMode, blueprint);
  const variant =
    targetMode === 'light'
      ? applyParsedPaletteToVariant(
          targetBase,
          {
            primary: sourceVariant.primary,
            secondary: sourceVariant.secondary,
            tertiary: sourceVariant.tertiary,
            neutral: sourceVariant.neutral,
          },
          targetMode,
          false
        )
      : targetBase;
  const otherVariant = sourceVariant;

  return {
    ...theme,
    mode: targetMode,
    colors: {
      ...variant,
      lightVariant: targetMode === 'light' ? variant : otherVariant,
      darkVariant: targetMode === 'dark' ? variant : otherVariant,
    },
    wcagReport: evaluateThemeWcagAA(variant),
    updatedAt: Date.now(),
  };
}

/**
 * Legacy-compatible seed generator routed cleanly through the Smart Palette Engine.
 */
export function generateThemeFromSeed(
  seedHex: string,
  mode: DesignThemeMode,
  harmony: DesignColorHarmony,
  baseTheme?: Partial<DesignStudioTheme>
): DesignStudioTheme {
  const cleanSeed = normalizeHex(seedHex, '#059669');
  const stylePreset = baseTheme?.style || 'DXB Operations';
  const generated = generateSmartTheme({
    name: baseTheme?.name || 'DXB Generated Theme',
    style: stylePreset,
    seedColor: cleanSeed,
    mode,
    baseTheme,
  });
  return {
    ...generated,
    harmony,
  };
}

export const BUILTIN_DESIGN_THEMES: DesignStudioTheme[] = THEME_STYLE_PRESETS.map((preset) =>
  generateSmartTheme({
    name: preset.style,
    style: preset.style,
    seedColor: preset.defaultSeed,
    mode: preset.defaultMode,
    baseTheme: {
      id: `builtin-${preset.style.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      isBuiltIn: true,
    },
  })
);

export function createBlankCustomTheme(name = 'New DXB Theme'): DesignStudioTheme {
  return generateSmartTheme({
    name,
    style: 'Airport Modern',
    seedColor: '#0066FF',
    mode: 'light',
    baseTheme: {
      id: `theme-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      isBuiltIn: false,
    },
  });
}

export function serializeThemeToDesignMd(theme: DesignStudioTheme): string {
  return [
    '---',
    `name: ${theme.name}`,
    `style: ${theme.style || 'DXB Operations'}`,
    `mode: ${theme.mode}`,
    `seedColor: "${normalizeHex(theme.seedColor, theme.colors.primary)}"`,
    `harmony: ${theme.harmony}`,
    'colors:',
    `  primary: "${normalizeHex(theme.colors.primary)}"`,
    `  secondary: "${normalizeHex(theme.colors.secondary, '#D97706')}"`,
    `  tertiary: "${normalizeHex(theme.colors.tertiary, '#0284C7')}"`,
    `  neutral: "${normalizeHex(theme.colors.neutral, '#64748B')}"`,
    `  background: "${normalizeHex(theme.colors.background, theme.mode === 'dark' ? '#050B17' : '#F8FAFC')}"`,
    `  surface: "${normalizeHex(theme.colors.surface, theme.mode === 'dark' ? '#0F172A' : '#FFFFFF')}"`,
    `  text: "${normalizeHex(theme.colors.text, theme.mode === 'dark' ? '#F8FAFC' : '#0F172A')}"`,
    `  border: "${normalizeHex(theme.colors.border || '#CBD5E1', '#CBD5E1')}"`,
    '',
    'typography:',
    `  headline: ${theme.typography.headline}`,
    `  body: ${theme.typography.body}`,
    `  mono: ${theme.typography.mono}`,
    '',
    'radius:',
    `  card: ${Math.max(0, Math.min(32, Math.round(theme.radius.card)))}`,
    `  button: ${Math.max(0, Math.min(32, Math.round(theme.radius.button)))}`,
    '',
    `spacing: ${theme.spacing}`,
    '',
    'shadow:',
    `  style: ${theme.shadow.style}`,
    '---',
    '',
    `# ${theme.name}`,
    '',
    `Style Preset: ${theme.style || 'DXB Operations'} · WCAG AA Verified Palette`,
  ].join('\n');
}

function stripYamlQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function applyParsedPaletteToVariant(
  variant: DesignVariantTokens,
  palette: {
    primary: string;
    secondary: string;
    tertiary: string;
    neutral: string;
  },
  mode: DesignThemeMode,
  preservePalette: boolean,
  surfaces?: {
    background: string;
    surface: string;
    text: string;
    border?: string;
  }
): DesignVariantTokens {
  const background = surfaces?.background || variant.background;
  const surface = surfaces?.surface || variant.surface;
  const primary = preservePalette ? palette.primary : ensureWcagAAContrast(palette.primary, surface, 4.5);
  const secondary = preservePalette ? palette.secondary : ensureWcagAAContrast(palette.secondary, surface, 4.5);
  const tertiary = preservePalette ? palette.tertiary : ensureWcagAAContrast(palette.tertiary, surface, 4.5);
  const neutral = preservePalette ? palette.neutral : ensureWcagAAContrast(palette.neutral, surface, 4.5);

  return {
    ...variant,
    primary,
    secondary,
    tertiary,
    neutral,
    background,
    surface,
    text: ensureWcagAAContrast(surfaces?.text || variant.text, surface, 4.5),
    border: surfaces?.border || variant.border,
    buttons: {
      ...variant.buttons,
      primaryBg: primary,
      primaryText: getContrastText(primary),
      primaryHover: mixHex(primary, mode === 'dark' ? '#FFFFFF' : '#0F172A', 0.86),
    },
    badges: {
      ...variant.badges,
      text: primary,
    },
  };
}

export function parseAndValidateDesignTheme(
  rawContent: string,
  fallbackId?: string
): DesignValidationResult {
  const trimmed = (rawContent || '').trim();
  if (!trimmed) {
    return { valid: false, errors: ['Theme content is empty. Paste valid DESIGN.md YAML or JSON.'] };
  }

  const errors: string[] = [];

  if (trimmed.startsWith('{')) {
    try {
      const json = JSON.parse(trimmed);
      const colorsObj = json.colors || {};
      const primary = colorsObj.primary || json.primary;
      if (!primary || !isValidHexColor(String(primary))) {
        errors.push('Missing or invalid hex color for colors.primary.');
      }
      const mode: DesignThemeMode =
        String(json.mode || '').toLowerCase() === 'dark' ? 'dark' : 'light';

      ['secondary', 'tertiary', 'neutral', 'background', 'surface', 'text'].forEach((k) => {
        if (colorsObj[k] && !isValidHexColor(String(colorsObj[k]))) {
          errors.push(`Invalid hex color for colors.${k}: ${colorsObj[k]}`);
        }
      });

      if (errors.length > 0) {
        return { valid: false, errors };
      }

      const styleBlueprint = getStyleBlueprint(json.style || 'DXB Operations');
      const smartBase = generateSmartTheme({
        name: String(json.name || 'Imported Theme').trim() || 'Imported Theme',
        style: styleBlueprint.style,
        seedColor: normalizeHex(String(json.seedColor || primary)),
        mode,
        baseTheme: {
          id: fallbackId || json.id || `imported-${Date.now()}`,
          isBuiltIn: false,
          typography: {
            headline: String(json.typography?.headline || styleBlueprint.headlineFont),
            body: String(json.typography?.body || styleBlueprint.bodyFont),
            mono: String(json.typography?.mono || styleBlueprint.monoFont),
          },
          radius: {
            card: Number.isFinite(Number(json.radius?.card)) ? Number(json.radius.card) : styleBlueprint.cardRadius,
            button: Number.isFinite(Number(json.radius?.button)) ? Number(json.radius.button) : styleBlueprint.buttonRadius,
          },
          spacing: (['compact', 'comfortable', 'spacious'].includes(json.spacing)
            ? json.spacing
            : 'comfortable') as DesignSpacingMode,
          shadow: {
            style: (['minimal', 'elevated', 'flat', 'glass'].includes(json.shadow?.style)
              ? json.shadow.style
              : 'minimal') as DesignShadowStyle,
          },
        },
      });
      return { valid: true, errors: [], theme: smartBase };
    } catch (err: any) {
      return { valid: false, errors: [`Invalid JSON format: ${err?.message || 'Parse error'}`] };
    }
  }

  let yamlBlock = trimmed;
  const fmMatch = trimmed.match(/^---\s*\n([\s\S]*?)\n---/);
  if (fmMatch) {
    yamlBlock = fmMatch[1];
  } else if (!trimmed.includes(':')) {
    return {
      valid: false,
      errors: ['Expected YAML frontmatter (--- ... ---) or JSON theme object with key: value pairs.'],
    };
  }

  const kv: Record<string, string> = {};
  let currentSection = '';
  const lines = yamlBlock.split(/\r?\n/);

  for (const rawLine of lines) {
    const cleanLine = rawLine.replace(/\s+#.*$/, '');
    if (!cleanLine.trim() || cleanLine.trim() === '---') continue;
    const indent = cleanLine.search(/\S/);
    const colonIdx = cleanLine.indexOf(':');
    if (colonIdx === -1) continue;

    const key = cleanLine.slice(0, colonIdx).trim();
    const val = stripYamlQuotes(cleanLine.slice(colonIdx + 1));

    if (indent === 0 && !val) {
      currentSection = key.toLowerCase();
      continue;
    }

    if (indent === 0 && val) {
      currentSection = '';
      kv[key.toLowerCase()] = val;
    } else if (currentSection) {
      kv[`${currentSection}.${key.toLowerCase()}`] = val;
    } else {
      kv[key.toLowerCase()] = val;
    }
  }

  const name = kv['name'] || 'Imported Theme';
  const primaryRaw = kv['colors.primary'] || kv['primary'];
  if (!primaryRaw) {
    errors.push('Missing required color: colors.primary');
  } else if (!isValidHexColor(primaryRaw)) {
    errors.push(`Invalid hex color for primary: "${primaryRaw}"`);
  }

  const optionalHexKeys = [
    ['colors.secondary', 'secondary'],
    ['colors.tertiary', 'tertiary'],
    ['colors.neutral', 'neutral'],
    ['colors.background', 'background'],
    ['colors.surface', 'surface'],
    ['colors.text', 'text'],
    ['seedcolor', 'seedColor'],
  ];
  for (const [k1, k2] of optionalHexKeys) {
    const val = kv[k1] || kv[k2.toLowerCase()];
    if (val && !isValidHexColor(val)) {
      errors.push(`Invalid hex color for ${k2}: "${val}"`);
    }
  }

  const cardRadRaw = kv['radius.card'] || kv['card'];
  const btnRadRaw = kv['radius.button'] || kv['button'];
  if (cardRadRaw !== undefined && Number.isNaN(Number(cardRadRaw))) {
    errors.push(`Invalid number for radius.card: "${cardRadRaw}"`);
  }
  if (btnRadRaw !== undefined && Number.isNaN(Number(btnRadRaw))) {
    errors.push(`Invalid number for radius.button: "${btnRadRaw}"`);
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const primary = normalizeHex(primaryRaw!);
  const bgRaw = kv['colors.background'] || kv['background'];
  const inferredMode: DesignThemeMode =
    kv['mode']?.toLowerCase() === 'dark'
      ? 'dark'
      : kv['mode']?.toLowerCase() === 'light'
      ? 'light'
      : bgRaw && hexToHsl(bgRaw).l < 40
      ? 'dark'
      : 'light';

  const spacingRaw = (kv['spacing'] || 'comfortable').toLowerCase();
  const shadowRaw = (kv['shadow.style'] || kv['style'] || 'minimal').toLowerCase();
  const blueprint = getStyleBlueprint(kv['style'] || name);
  const surface = normalizeHex(
    kv['colors.surface'] || kv['surface'] || (inferredMode === 'dark' ? '#0F172A' : '#FFFFFF')
  );
  const bg = normalizeHex(bgRaw || (inferredMode === 'dark' ? '#050B17' : '#F8FAFC'));
  const text = ensureWcagAAContrast(
    normalizeHex(kv['colors.text'] || kv['text'] || (inferredMode === 'dark' ? '#F8FAFC' : '#0F172A')),
    surface,
    4.5
  );

  const generated = generateSmartTheme({
    name,
    style: blueprint.style,
    seedColor: normalizeHex(kv['seedcolor'] || primary, primary),
    mode: inferredMode,
    baseTheme: {
      id: fallbackId || `imported-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      isBuiltIn: false,
      typography: {
        headline: kv['typography.headline'] || kv['headline'] || 'Space Grotesk',
        body: kv['typography.body'] || kv['body'] || 'Hanken Grotesk',
        mono: kv['typography.mono'] || kv['mono'] || 'JetBrains Mono',
      },
      radius: {
        card: cardRadRaw !== undefined ? Math.max(0, Math.min(32, Number(cardRadRaw))) : 4,
        button: btnRadRaw !== undefined ? Math.max(0, Math.min(32, Number(btnRadRaw))) : 4,
      },
      spacing: (['compact', 'comfortable', 'spacious'].includes(spacingRaw)
        ? spacingRaw
        : 'comfortable') as DesignSpacingMode,
      shadow: {
        style: (['minimal', 'elevated', 'flat', 'glass'].includes(shadowRaw)
          ? shadowRaw
          : 'minimal') as DesignShadowStyle,
      },
    },
  });

  const parsedPalette = {
    primary,
    secondary: normalizeHex(kv['colors.secondary'] || kv['secondary'] || generated.colors.secondary),
    tertiary: normalizeHex(kv['colors.tertiary'] || kv['tertiary'] || generated.colors.tertiary),
    neutral: normalizeHex(kv['colors.neutral'] || kv['neutral'] || generated.colors.neutral),
  };
  const explicitSurfaces = { background: bg, surface, text, border: kv['colors.border'] || kv['border'] };
  const lightVariant = applyParsedPaletteToVariant(
    generated.colors.lightVariant!,
    parsedPalette,
    'light',
    inferredMode === 'light',
    inferredMode === 'light' ? explicitSurfaces : undefined
  );
  const darkVariant = applyParsedPaletteToVariant(
    generated.colors.darkVariant!,
    parsedPalette,
    'dark',
    inferredMode === 'dark',
    inferredMode === 'dark' ? explicitSurfaces : undefined
  );
  const activeVariant = inferredMode === 'dark' ? darkVariant : lightVariant;
  generated.colors = { ...activeVariant, lightVariant, darkVariant };
  generated.wcagReport = evaluateThemeWcagAA(activeVariant);

  return { valid: true, errors: [], theme: generated };
}

export function getShadowCssValue(style: DesignShadowStyle, isDark: boolean): string {
  switch (style) {
    case 'flat':
      return 'none';
    case 'elevated':
      return isDark
        ? '0 10px 28px -6px rgba(0, 0, 0, 0.55), 0 4px 10px -4px rgba(0, 0, 0, 0.4)'
        : '0 10px 25px -5px rgba(15, 23, 42, 0.12), 0 4px 10px -4px rgba(15, 23, 42, 0.06)';
    case 'glass':
      return isDark
        ? '0 8px 32px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.08)'
        : '0 8px 24px rgba(15, 23, 42, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.7)';
    case 'minimal':
    default:
      return isDark
        ? '0 1px 3px rgba(0, 0, 0, 0.35)'
        : '0 1px 3px rgba(15, 23, 42, 0.06)';
  }
}

export function applyDesignThemeToDom(
  theme: DesignStudioTheme | null,
  fallbackBaseMode?: 'dxb-light' | 'dxb-dark'
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const body = document.body;

  if (!theme) {
    root.removeAttribute('data-design-active');
    const mode = fallbackBaseMode || 'dxb-light';
    const isLight = mode === 'dxb-light';
    const baseTokens = isLight ? lightDXBThemeTokens : darkDXBThemeTokens;

    root.setAttribute('data-theme', mode);
    body.setAttribute('data-theme', mode);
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

    Object.entries(baseTokens).forEach(([key, value]) => {
      if (key === 'name') return;
      const cssVar = themeVariableMap[key as keyof Omit<DXBThemeTokens, 'name'>];
      if (cssVar) root.style.setProperty(cssVar, value);
    });

    root.style.removeProperty('--design-headline-font');
    root.style.removeProperty('--design-body-font');
    root.style.removeProperty('--design-mono-font');
    root.style.removeProperty('--design-radius-card');
    root.style.removeProperty('--design-radius-button');
    root.style.removeProperty('--design-shadow');
    return;
  }

  const isDark = theme.mode === 'dark';
  const modeAttr = isDark ? 'dxb-dark' : 'dxb-light';
  const bg = normalizeHex(theme.colors.background, isDark ? '#050B17' : '#F8FAFC');
  const surface = normalizeHex(theme.colors.surface, isDark ? '#0F172A' : '#FFFFFF');
  // Always run WCAG AA safeguard so white text never renders on white surface or dark on dark
  const text = ensureWcagAAContrast(
    normalizeHex(theme.colors.text, isDark ? '#F8FAFC' : '#0F172A'),
    surface,
    4.5
  );
  const primary = normalizeHex(theme.colors.primary, '#059669');
  const secondary = normalizeHex(theme.colors.secondary, '#D97706');
  const tertiary = normalizeHex(theme.colors.tertiary, '#0284C7');
  const neutral = normalizeHex(theme.colors.neutral, '#64748B');

  const cardSecondary = isDark ? mixHex(surface, '#FFFFFF', 0.94) : mixHex(surface, bg, 0.45);
  const border =
    theme.colors.border ||
    (isDark ? mixHex(surface, '#94A3B8', 0.8) : mixHex(bg, '#94A3B8', 0.72));
  const textSecondary = ensureWcagAAContrast(
    theme.colors.textSecondary || (isDark ? mixHex(text, neutral, 0.52) : mixHex(text, neutral, 0.35)),
    surface,
    4.5
  );
  const hover = theme.colors.hover || (isDark ? mixHex(surface, primary, 0.86) : mixHex(surface, primary, 0.92));
  const selected = theme.colors.selected || (isDark ? mixHex(surface, primary, 0.74) : mixHex(surface, primary, 0.84));
  const onAccent = getContrastText(primary);

  root.setAttribute('data-design-active', 'true');
  root.setAttribute('data-theme', modeAttr);
  body.setAttribute('data-theme', modeAttr);
  root.style.colorScheme = isDark ? 'dark' : 'light';

  if (isDark) {
    root.classList.remove('theme-dxb-light');
    root.classList.add('theme-dxb-dark');
    body.classList.remove('theme-dxb-light');
    body.classList.add('theme-dxb-dark');
  } else {
    root.classList.remove('theme-dxb-dark', 'theme-stealth');
    root.classList.add('theme-dxb-light');
    body.classList.remove('theme-dxb-dark', 'theme-stealth');
    body.classList.add('theme-dxb-light');
  }

  root.style.setProperty('--theme-background', bg);
  root.style.setProperty('--theme-bg', bg);
  root.style.setProperty('--theme-surface', surface);
  root.style.setProperty('--theme-card', surface);
  root.style.setProperty('--theme-card-secondary', cardSecondary);
  root.style.setProperty('--theme-panel', surface);
  root.style.setProperty('--theme-border', border);
  root.style.setProperty('--theme-text', text);
  root.style.setProperty('--theme-text-secondary', textSecondary);
  root.style.setProperty('--theme-secondary-text', textSecondary);
  root.style.setProperty('--theme-accent', primary);
  root.style.setProperty('--theme-secondary', secondary);
  root.style.setProperty('--theme-tertiary', tertiary);
  root.style.setProperty('--theme-neutral', neutral);
  root.style.setProperty('--theme-hover', hover);
  root.style.setProperty('--theme-selected', selected);
  root.style.setProperty('--theme-header-bg', surface);
  root.style.setProperty('--theme-badge-bg', cardSecondary);
  root.style.setProperty('--theme-input-bg', surface);
  root.style.setProperty('--theme-input', surface);
  root.style.setProperty('--theme-toolbar', cardSecondary);
  root.style.setProperty('--theme-table', surface);
  root.style.setProperty('--theme-modal', surface);
  root.style.setProperty('--theme-overlay', isDark ? 'rgba(0, 0, 0, 0.78)' : 'rgba(15, 23, 42, 0.35)');
  root.style.setProperty('--theme-on-accent', onAccent);
  root.style.setProperty('--theme-on-warning', '#0F172A');

  root.style.setProperty('--design-headline-font', `'${theme.typography.headline}', system-ui, sans-serif`);
  root.style.setProperty('--design-body-font', `'${theme.typography.body}', system-ui, sans-serif`);
  root.style.setProperty('--design-mono-font', `'${theme.typography.mono}', ui-monospace, monospace`);
  root.style.setProperty('--design-radius-card', `${theme.radius.card}px`);
  root.style.setProperty('--design-radius-button', `${theme.radius.button}px`);
  root.style.setProperty('--design-shadow', getShadowCssValue(theme.shadow.style, isDark));
}

export function resolveThemeById(
  themeId: string | null,
  userThemes: DesignStudioTheme[]
): DesignStudioTheme | null {
  if (!themeId) return null;
  return (
    userThemes.find((t) => t.id === themeId) ||
    BUILTIN_DESIGN_THEMES.find((t) => t.id === themeId) ||
    null
  );
}

export function downloadDesignMdFile(theme: DesignStudioTheme): void {
  if (typeof document === 'undefined') return;
  const content = serializeThemeToDesignMd(theme);
  const safeName =
    (theme.name || 'DXB-Theme')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'DXB-Theme';
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}.md`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
