/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface DXBThemeTokens {
  name: 'dxb-light' | 'dxb-dark';
  background: string;
  bg: string;
  surface: string;
  card: string;
  cardSecondary: string;
  panel: string;
  border: string;
  text: string;
  textSecondary: string;
  secondaryText: string;
  accent: string;
  hover: string;
  selected: string;
  headerBg: string;
  badgeBg: string;
  inputBg: string;
  input: string;
  toolbar: string;
  table: string;
  modal: string;
  overlay: string;
  onAccent: string;
  onWarning: string;
}

export const lightDXBThemeTokens: DXBThemeTokens = {
  name: 'dxb-light',
  background: '#FFFFFF',
  bg: '#FFFFFF',
  surface: '#FFFFFF',
  card: '#FFFFFF',
  cardSecondary: '#F8FAFC',
  panel: '#FFFFFF',
  border: '#E2E8F0',
  text: '#0F172A',
  textSecondary: '#475569',
  secondaryText: '#475569',
  accent: '#2563EB',
  hover: '#EFF6FF',
  selected: '#DBEAFE',
  headerBg: '#FFFFFF',
  badgeBg: '#F1F5F9',
  inputBg: '#FFFFFF',
  input: '#FFFFFF',
  toolbar: '#F8FAFC',
  table: '#FFFFFF',
  modal: '#FFFFFF',
  overlay: 'rgba(15, 23, 42, 0.35)',
  onAccent: '#FFFFFF',
  onWarning: '#0F172A',
};

export const darkDXBThemeTokens: DXBThemeTokens = {
  name: 'dxb-dark',
  background: '#0F172A',
  bg: '#0F172A',
  surface: '#1E293B',
  card: '#1E293B',
  cardSecondary: '#0F172A',
  panel: '#0F172A',
  border: '#334155',
  text: '#FFFFFF',
  textSecondary: '#94A3B8',
  secondaryText: '#94A3B8',
  accent: '#F5A300',
  hover: '#334155',
  selected: '#475569',
  headerBg: '#0F172A',
  badgeBg: '#334155',
  inputBg: '#0F172A',
  input: '#0F172A',
  toolbar: '#0F172A',
  table: '#1E293B',
  modal: '#0F172A',
  overlay: 'rgba(0, 0, 0, 0.78)',
  onAccent: '#FFFFFF',
  onWarning: '#050B17',
};

export const themeTokens = {
  background: 'var(--theme-background)',
  bg: 'var(--theme-bg)',
  surface: 'var(--theme-surface)',
  card: 'var(--theme-card)',
  cardSecondary: 'var(--theme-card-secondary)',
  panel: 'var(--theme-panel)',
  border: 'var(--theme-border)',
  text: 'var(--theme-text)',
  textSecondary: 'var(--theme-text-secondary)',
  secondaryText: 'var(--theme-secondary-text)',
  hover: 'var(--theme-hover)',
  selected: 'var(--theme-selected)',
  headerBg: 'var(--theme-header-bg)',
  badgeBg: 'var(--theme-badge-bg)',
  input: 'var(--theme-input)',
  toolbar: 'var(--theme-toolbar)',
  table: 'var(--theme-table)',
  modal: 'var(--theme-modal)',
  accent: 'var(--theme-accent)',
  overlay: 'var(--theme-overlay)',
  onAccent: 'var(--theme-on-accent)',
  onWarning: 'var(--theme-on-warning)',
};

export const themeVariableMap: Record<keyof Omit<DXBThemeTokens, 'name'>, string> = {
  background: '--theme-background',
  bg: '--theme-bg',
  surface: '--theme-surface',
  card: '--theme-card',
  cardSecondary: '--theme-card-secondary',
  panel: '--theme-panel',
  border: '--theme-border',
  text: '--theme-text',
  textSecondary: '--theme-text-secondary',
  secondaryText: '--theme-secondary-text',
  accent: '--theme-accent',
  hover: '--theme-hover',
  selected: '--theme-selected',
  headerBg: '--theme-header-bg',
  badgeBg: '--theme-badge-bg',
  inputBg: '--theme-input-bg',
  input: '--theme-input',
  toolbar: '--theme-toolbar',
  table: '--theme-table',
  modal: '--theme-modal',
  overlay: '--theme-overlay',
  onAccent: '--theme-on-accent',
  onWarning: '--theme-on-warning',
};
