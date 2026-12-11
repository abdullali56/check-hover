/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type DesignThemeMode = 'light' | 'dark';
export type DesignColorHarmony = 'Custom' | 'Tonal Spot' | 'Fidelity' | 'Vibrant';
export type DesignShadowStyle = 'minimal' | 'elevated' | 'flat' | 'glass';
export type DesignSpacingMode = 'compact' | 'comfortable' | 'spacious';
export type DesignComponentTarget = 'Card' | 'Button' | 'Table' | 'Panel' | 'Badge';

export type DesignThemeStylePreset =
  | 'DXB Operations'
  | 'Airport Modern'
  | 'Terminal Blue'
  | 'Emirates Green'
  | 'Silk Purple'
  | 'Carbon'
  | 'Obsidian'
  | 'Night Ops'
  | 'Ocean'
  | 'Desert'
  | 'Sunset'
  | 'Arctic'
  | 'Tarmac Operations'
  | 'AOCC Command Center'
  | 'Flight Control'
  | 'Glassmorphism'
  | 'Microsoft Teams'
  | 'Windows 11'
  | 'Corporate'
  | 'Executive';

export interface DesignStatusColors {
  onTime: string;
  onTimeBg: string;
  warning: string;
  warningBg: string;
  critical: string;
  criticalBg: string;
  info: string;
  infoBg: string;
}

export interface DesignTableColors {
  headerBg: string;
  headerText: string;
  rowEvenBg: string;
  rowOddBg: string;
  rowHoverBg: string;
  border: string;
}

export interface DesignCardColors {
  bg: string;
  border: string;
  title: string;
}

export interface DesignBadgeColors {
  bg: string;
  text: string;
  border: string;
}

export interface DesignButtonColors {
  primaryBg: string;
  primaryText: string;
  primaryHover: string;
  secondaryBg: string;
  secondaryText: string;
  secondaryHover: string;
}

export interface DesignVariantTokens {
  primary: string;
  secondary: string;
  tertiary: string;
  neutral: string;
  background: string;
  surface: string;
  text: string;
  textSecondary: string;
  border: string;
  hover: string;
  selected: string;
  status: DesignStatusColors;
  tables: DesignTableColors;
  cards: DesignCardColors;
  badges: DesignBadgeColors;
  buttons: DesignButtonColors;
}

export interface DesignWcagCheckItem {
  label: string;
  ratio: number;
  pass: boolean;
}

export interface DesignWcagReport {
  minContrastRatio: number;
  passesAA: boolean;
  checks: DesignWcagCheckItem[];
}

export interface DesignStudioColors {
  primary: string;
  secondary: string;
  tertiary: string;
  neutral: string;
  background: string;
  surface: string;
  text: string;
  textSecondary?: string;
  border?: string;
  hover?: string;
  selected?: string;
  status?: DesignStatusColors;
  tables?: DesignTableColors;
  cards?: DesignCardColors;
  badges?: DesignBadgeColors;
  buttons?: DesignButtonColors;
  lightVariant?: DesignVariantTokens;
  darkVariant?: DesignVariantTokens;
}

export interface DesignStudioTypography {
  headline: string;
  body: string;
  mono: string;
}

export interface DesignStudioRadius {
  card: number;
  button: number;
}

export interface DesignStudioShadow {
  style: DesignShadowStyle;
}

export interface DesignComponentOverride {
  background?: string;
  text?: string;
  border?: string;
  borderWidth?: number;
  radius?: number;
  padding?: string;
  margin?: string;
  shadow?: DesignShadowStyle;
  fontFamily?: string;
  width?: string;
  height?: string;
}

export interface DesignStudioTheme {
  id: string;
  name: string;
  style?: DesignThemeStylePreset;
  isBuiltIn?: boolean;
  mode: DesignThemeMode;
  seedColor: string;
  harmony: DesignColorHarmony;
  colors: DesignStudioColors;
  typography: DesignStudioTypography;
  radius: DesignStudioRadius;
  spacing: DesignSpacingMode;
  shadow: DesignStudioShadow;
  wcagReport?: DesignWcagReport;
  componentOverrides?: Partial<Record<DesignComponentTarget, DesignComponentOverride>>;
  elementOverrides?: Record<string, DesignComponentOverride>;
  updatedAt: number;
}

export interface DesignValidationResult {
  valid: boolean;
  errors: string[];
  theme?: DesignStudioTheme;
}

export interface SelectedDesignElementInfo {
  elementId: string;
  name: string;
  type: DesignComponentTarget;
  breadcrumb: string[];
  currentStyles: {
    background: string;
    text: string;
    borderColor: string;
    borderWidth: number;
    radius: number;
    padding: string;
    margin: string;
    shadow: string;
    fontFamily: string;
    width: string;
    height: string;
  };
}

export interface DesignLayerNode {
  id: string;
  name: string;
  type: DesignComponentTarget;
  breadcrumb: string[];
  children?: DesignLayerNode[];
}
