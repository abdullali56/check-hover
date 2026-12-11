import { useEffect, useState } from 'react';
import { ArrivalArea, DepartureConcourse } from '../types/flight';
import { normalizeIdentifier } from './standGateMapping';
import {
  sortRemoteStandsAlphabetically,
  validateRemoteStandFormat,
  normalizeRemoteStandInput,
  RemoteStandAuditEntry,
} from './remoteStandUtils';

export interface StandGateMappingItem {
  id: string;
  stand: string;
  gate: string;
  area: ArrivalArea;
  isCustom?: boolean;
}

import {
  type AppTheme,
  type AppFontFamily,
  type AppDensity,
  type AppAccentColor,
  type DxbThemeConfig,
  DXB_OPS_THEMES,
  DXB_THEME_IDS,
} from './userPreferencesStore';
export type { AppTheme, AppFontFamily, AppDensity, AppAccentColor, DxbThemeConfig };
export { DXB_OPS_THEMES, DXB_THEME_IDS };

import { BannerMode } from '../types/chat';
export type { BannerMode };
export type CountdownFormat = 'relative' | 'compact' | 'minutes' | 'atc-timer';

import { AirlineFilter, ShiftType, TerminalFilter } from '../types/flight';

export interface OperationalSettings {
  defaultAirline: AirlineFilter;
  defaultShift: ShiftType;
  defaultTerminal?: TerminalFilter;
  refreshIntervalSeconds: number;
  mctDelayThresholdMinutes: number;
  autoHideCompleted: boolean;
  autoHideThresholdMinutes?: number;
  // Shared UX / Non-Theme Defaults
  accentColor?: AppAccentColor;
  fontFamily?: AppFontFamily;
  density?: AppDensity;
  // Live Feed Broadcast Banner
  showFeedBanner?: boolean;
  bannerMode?: BannerMode;
  bannerText?: string;
  bannerMarquee?: boolean;
  bannerDurationMinutes?: number; // Add this
  // Arrival & Departure Countdown Settings
  countdownFormat?: CountdownFormat;
  highlightImminentArrivals?: boolean;
  imminentThresholdMinutes?: number;
  flashUrgentCountdown?: boolean;
  // Component & Module Registry Toggles
  showArrivalsPanel?: boolean;
  showDeparturesPanel?: boolean;
  showConnectionAlertsModule: boolean;
  showGateStatusModule?: boolean;
  showQuickMapButtons?: boolean;
  showDutyShiftClocks?: boolean;
  showAodbAutoSync?: boolean;
  showBaggageBeltField: boolean;
  showCodesharesField: boolean;
  showStandGateColumn: boolean;
  showAodbMasterId: boolean;
  showCounters?: boolean;
  soundAlertsEnabled?: boolean;
  // AOCC Overview Auto Placard Toggle
  showAutoPlacardInAocc?: boolean;
  // T3 Gate Conflict Indicator Settings
  showGateConflictIndicator?: boolean;
  gateConflictWindowMinutes?: number;
  gateConflictTerminalOnly?: '3' | 'ALL';
}

export interface StandGateState {
  arrivalMappings: StandGateMappingItem[];
  remoteArrivalStands: string[];
  remoteDepartureGates: string[];
  remoteStandAuditLog: RemoteStandAuditEntry[];
  version: number;
  operationalSettings: OperationalSettings;
  lastUpdated: number;
}

export type { RemoteStandAuditEntry };

const STORAGE_KEY = 'dxb_operational_settings_v2';

// Default Official DXB Mappings (Swapped: Stand = Aircraft Parking Position, Gate = Passenger Terminal Boarding Gate)
export const DEFAULT_ARRIVAL_MAPPINGS: StandGateMappingItem[] = [
  // ALPHA (Arrival Area = Alpha)
  { id: 'alpha-a1', stand: 'A05', gate: 'A1', area: 'Alpha' },
  { id: 'alpha-a2', stand: 'A04', gate: 'A2', area: 'Alpha' },
  { id: 'alpha-a3', stand: 'A03', gate: 'A3', area: 'Alpha' },
  { id: 'alpha-a4', stand: 'A02', gate: 'A4', area: 'Alpha' },
  { id: 'alpha-a5', stand: 'A01', gate: 'A5', area: 'Alpha' },
  { id: 'alpha-a8', stand: 'D01', gate: 'A8', area: 'Alpha' },
  { id: 'alpha-a9', stand: 'D02', gate: 'A9', area: 'Alpha' },
  { id: 'alpha-a10', stand: 'D03', gate: 'A10', area: 'Alpha' },
  { id: 'alpha-a11', stand: 'D04', gate: 'A11', area: 'Alpha' },
  { id: 'alpha-a12', stand: 'D05', gate: 'A12', area: 'Alpha' },
  { id: 'alpha-a13', stand: 'D06', gate: 'A13', area: 'Alpha' },
  { id: 'alpha-a14', stand: 'D07', gate: 'A14', area: 'Alpha' },
  { id: 'alpha-a15', stand: 'D08', gate: 'A15', area: 'Alpha' },
  { id: 'alpha-a16', stand: 'D09', gate: 'A16', area: 'Alpha' },
  { id: 'alpha-a17', stand: 'D10', gate: 'A17', area: 'Alpha' },
  { id: 'alpha-a20', stand: 'A10', gate: 'A20', area: 'Alpha' },
  { id: 'alpha-a21', stand: 'A09', gate: 'A21', area: 'Alpha' },
  { id: 'alpha-a22', stand: 'A08', gate: 'A22', area: 'Alpha' },
  { id: 'alpha-a23', stand: 'A07', gate: 'A23', area: 'Alpha' },
  { id: 'alpha-a24', stand: 'A06', gate: 'A24', area: 'Alpha' },

  // GOLF (Arrival Area = Golf)
  { id: 'golf-b6', stand: 'B14', gate: 'B06', area: 'Golf' },
  { id: 'golf-b8', stand: 'B15', gate: 'B08', area: 'Golf' },
  { id: 'golf-b9', stand: 'F16', gate: 'B09', area: 'Golf' },
  { id: 'golf-b10', stand: 'B16', gate: 'B10', area: 'Golf' },
  { id: 'golf-b11', stand: 'F17', gate: 'B11', area: 'Golf' },
  { id: 'golf-b12', stand: 'B17', gate: 'B12', area: 'Golf' },
  { id: 'golf-b13', stand: 'F18', gate: 'B13', area: 'Golf' },
  { id: 'golf-b14', stand: 'B18', gate: 'B14', area: 'Golf' },
  { id: 'golf-b14-b18l', stand: 'B18L', gate: 'B14', area: 'Golf' },
  { id: 'golf-b14-b18r', stand: 'B18R', gate: 'B14', area: 'Golf' },

  // H1 (Arrival Area = H1)
  { id: 'h1-b15', stand: 'F19', gate: 'B15', area: 'H1' },
  { id: 'h1-b17', stand: 'F20', gate: 'B17', area: 'H1' },
  { id: 'h1-b18', stand: 'B20', gate: 'B18', area: 'H1' },
  { id: 'h1-b18-b20l', stand: 'B20L', gate: 'B18', area: 'H1' },
  { id: 'h1-b18-b20r', stand: 'B20R', gate: 'B18', area: 'H1' },
  { id: 'h1-b19', stand: 'F21', gate: 'B19', area: 'H1' },
  { id: 'h1-b20', stand: 'B21', gate: 'B20', area: 'H1' },
  { id: 'h1-b20-b21l', stand: 'B21L', gate: 'B20', area: 'H1' },
  { id: 'h1-b20-b21r', stand: 'B21R', gate: 'B20', area: 'H1' },
  { id: 'h1-b21', stand: 'F22', gate: 'B21', area: 'H1' },
  { id: 'h1-b22', stand: 'B22', gate: 'B22', area: 'H1' },
  { id: 'h1-b22-b22l', stand: 'B22L', gate: 'B22', area: 'H1' },
  { id: 'h1-b22-b22r', stand: 'B22R', gate: 'B22', area: 'H1' },
  { id: 'h1-b23', stand: 'F23', gate: 'B23', area: 'H1' },

  // JULIET (Arrival Area = Juliet)
  { id: 'juliet-b23-b24', stand: 'B23', gate: 'B24', area: 'Juliet' },
  { id: 'juliet-b24-b23l', stand: 'B23L', gate: 'B24', area: 'Juliet' },
  { id: 'juliet-b24-b23r', stand: 'B23R', gate: 'B24', area: 'Juliet' },
  { id: 'juliet-b24-b26', stand: 'B24', gate: 'B26', area: 'Juliet' },
  { id: 'juliet-b24l-b26', stand: 'B24L', gate: 'B26', area: 'Juliet' },
  { id: 'juliet-b24r-b26', stand: 'B24R', gate: 'B26', area: 'Juliet' },
  { id: 'juliet-b25', stand: 'F24', gate: 'B25', area: 'Juliet' },
  { id: 'juliet-b26-b32', stand: 'B26', gate: 'B32', area: 'Juliet' },
  { id: 'juliet-b26r-b32', stand: 'B26R', gate: 'B32', area: 'Juliet' },
  { id: 'juliet-b27', stand: 'F25', gate: 'B27', area: 'Juliet' },
  { id: 'juliet-b28', stand: 'B25', gate: 'B28', area: 'Juliet' },
  { id: 'juliet-b28-b25l', stand: 'B25L', gate: 'B28', area: 'Juliet' },
  { id: 'juliet-b28-b25r', stand: 'B25R', gate: 'B28', area: 'Juliet' },
  { id: 'juliet-b29', stand: 'F26', gate: 'B29', area: 'Juliet' },
  { id: 'juliet-b30', stand: 'F27', gate: 'B30', area: 'Juliet' },
  { id: 'juliet-b31', stand: 'B27', gate: 'B31', area: 'Juliet' },
  { id: 'juliet-b31-b27l', stand: 'B27L', gate: 'B31', area: 'Juliet' },
  { id: 'juliet-b31-b27r', stand: 'B27R', gate: 'B31', area: 'Juliet' },

  // CHARLIE (Arrival Area = Charlie)
  { id: 'charlie-c1', stand: 'F02', gate: 'C01', area: 'Charlie' },
  { id: 'charlie-c2', stand: 'B01', gate: 'C02', area: 'Charlie' },
  { id: 'charlie-c3', stand: 'F03', gate: 'C03', area: 'Charlie' },
  { id: 'charlie-c4', stand: 'B02', gate: 'C04', area: 'Charlie' },
  { id: 'charlie-c5', stand: 'F04', gate: 'C05', area: 'Charlie' },
  { id: 'charlie-c6', stand: 'B03', gate: 'C06', area: 'Charlie' },
  { id: 'charlie-c7', stand: 'F05', gate: 'C07', area: 'Charlie' },
  { id: 'charlie-c8', stand: 'B04', gate: 'C08', area: 'Charlie' },
  { id: 'charlie-c9', stand: 'F06', gate: 'C09', area: 'Charlie' },
  { id: 'charlie-c10', stand: 'B05', gate: 'C10', area: 'Charlie' },
  { id: 'charlie-c11', stand: 'F07', gate: 'C11', area: 'Charlie' },
  { id: 'charlie-c12', stand: 'B06', gate: 'C12', area: 'Charlie' },
  { id: 'charlie-c13', stand: 'F08', gate: 'C13', area: 'Charlie' },
  { id: 'charlie-c14', stand: 'B08', gate: 'C14', area: 'Charlie' },
  { id: 'charlie-c16', stand: 'B09', gate: 'C16', area: 'Charlie' },
  { id: 'charlie-c17', stand: 'F09', gate: 'C17', area: 'Charlie' },
  { id: 'charlie-c18', stand: 'B10', gate: 'C18', area: 'Charlie' },
  { id: 'charlie-c19', stand: 'F10', gate: 'C19', area: 'Charlie' },
  { id: 'charlie-c20', stand: 'B11', gate: 'C20', area: 'Charlie' },
  { id: 'charlie-c21', stand: 'F12', gate: 'C21', area: 'Charlie' },
  { id: 'charlie-c22', stand: 'B12', gate: 'C22', area: 'Charlie' },
  { id: 'charlie-c23', stand: 'F13', gate: 'C23', area: 'Charlie' },
];

export const DEFAULT_REMOTE_ARRIVAL_STANDS: string[] = sortRemoteStandsAlphabetically([
  'C18', 'C19', 'C20', 'C22', 'C23', 'C24', 'C25', 'C26', 'C27', 'C28', 'C29', 'C30', 'C31', 'C32', 'C33',
  'C34', 'C35', 'C36', 'C37', 'C38', 'C39', 'C40', 'C41', 'C42', 'C43',
  'C44', 'C45', 'C46', 'C47', 'C48', 'C49', 'C50', 'C51', 'C52', 'C53',
  'C54', 'C55', 'C56', 'C57', 'C58', 'C59', 'C60', 'C61', 'C62', 'C63', 'C64',
  'E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E07', 'E08', 'E09', 'E10',
  'E11', 'E12', 'E13', 'E14', 'E15', 'E16', 'E20', 'E23', 'E24', 'E25', 'E26', 'E29', 'E33', 'E44', 'E45',
  'G01', 'G02', 'G03', 'G04', 'G05', 'G06', 'G07', 'G08', 'G09', 'G10',
  'G11', 'G12', 'G13', 'G14', 'G15', 'G16', 'G17', 'G18', 'G19', 'G20', 'G21', 'G22',
  'Q01', 'Q02', 'Q03', 'Q04', 'Q05', 'Q06', 'Q07', 'Q08', 'Q09', 'Q10',
  'S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07', 'S08', 'S09', 'S10',
  'S11', 'S12', 'S13', 'S14', 'S15', 'S16', 'S17', 'S18', 'S19', 'S20',
  'TB20', 'TB21', 'TB22', 'TB23', 'TB24', 'TB25', 'TB26', 'TB27', 'TB28', 'TB29', 'TB30', 'TB33',
]);

export const DEFAULT_REMOTE_DEPARTURE_GATES: string[] = [
  'A6', 'A6A', 'A6B', 'A7', 'A18', 'A19', 'A19A',
  'B01', 'B02', 'B03', 'B04', 'B31A',
  'C12A', 'C15', 'C15A'
];

export const DEFAULT_OPERATIONAL_SETTINGS: OperationalSettings = {
  defaultAirline: 'EK_FZ',
  defaultShift: 'CURRENT',
  defaultTerminal: 'ALL',
  refreshIntervalSeconds: 60,
  mctDelayThresholdMinutes: 60,
  autoHideCompleted: true,
  autoHideThresholdMinutes: 10,
  // UX Defaults (Theme is strictly per-user in UserPreferencesStore, never shared here)
  accentColor: 'amber',
  fontFamily: 'jakarta',
  density: 'comfortable',
  // Live Feed Broadcast Banner
  showFeedBanner: true,
  bannerMode: 'INFO',
  bannerText: 'DXB AOCC OPERATIONAL ADVISORY: All runways & concourses operating under normal schedule. AODB live telemetry active.',
  bannerMarquee: false,
  bannerDurationMinutes: 15,
  // Arrival & Departure Countdown Settings
  countdownFormat: 'relative',
  highlightImminentArrivals: true,
  imminentThresholdMinutes: 30,
  flashUrgentCountdown: true,
  // Component & Module Registry Toggles
  showArrivalsPanel: true,
  showDeparturesPanel: true,
  showConnectionAlertsModule: true,
  showGateStatusModule: true,
  showQuickMapButtons: true,
  showDutyShiftClocks: true,
  showAodbAutoSync: true,
  showBaggageBeltField: true,
  showCodesharesField: true,
  showStandGateColumn: true,
  showAodbMasterId: true,
  showCounters: true,
  soundAlertsEnabled: true,
  showAutoPlacardInAocc: false,
  // T3 Gate Conflict Indicator Defaults
  showGateConflictIndicator: true,
  gateConflictWindowMinutes: 30,
  gateConflictTerminalOnly: '3',
};

/**
 * Sanitizes and deduplicates arrival mappings to prevent duplicate keys and stand collisions.
 * Guarantees that every item has a unique stand and a unique ID.
 */
export function sanitizeArrivalMappings(rawList: any[]): StandGateMappingItem[] {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return [...DEFAULT_ARRIVAL_MAPPINGS];
  }

  // 1. Normalize and migrate known legacy/misconfigured mappings
  const migrated: StandGateMappingItem[] = [];
  rawList.forEach((m: any) => {
    if (!m || typeof m !== 'object') return;
    const stand = normalizeIdentifier(m.stand);
    const gate = normalizeIdentifier(m.gate);
    const area = (m.area as ArrivalArea) || 'Alpha';

    // Delete non-existent arrival stands: B28, B28L, B28R, B26L
    if (['B28', 'B28L', 'B28R', 'B26L'].includes(stand)) {
      return;
    }

    // Ensure stand B26 and B26R map to departure gate B32
    if (stand === 'B26' || stand === 'B26R') {
      migrated.push({
        id: `juliet-${stand.toLowerCase()}-b32`,
        stand,
        gate: 'B32',
        area: 'Juliet',
        isCustom: Boolean(m.isCustom),
      });
      return;
    }

    // Ensure stand B24 maps to departure gate B26
    if (stand === 'B24' && (gate === 'B24' || !gate)) {
      migrated.push({
        id: 'juliet-b24-b26',
        stand: 'B24',
        gate: 'B26',
        area: 'Juliet',
        isCustom: Boolean(m.isCustom),
      });
      return;
    }

    if (stand === 'B23' && gate === 'B23') {
      migrated.push({
        id: 'juliet-b23-b24',
        stand: 'B23',
        gate: 'B24',
        area: 'Juliet',
        isCustom: Boolean(m.isCustom),
      });
      return;
    }

    migrated.push({
      id: m.id || `${String(area).toLowerCase()}-${(stand || 'std').toLowerCase()}-${(gate || 'gt').toLowerCase()}`,
      stand: stand || m.stand,
      gate: gate || m.gate,
      area,
      isCustom: Boolean(m.isCustom),
    });
  });

  // 2. Deduplicate by stand: each aircraft parking position must appear at most once
  const standMap = new Map<string, StandGateMappingItem>();
  migrated.forEach((item) => {
    const normStand = normalizeIdentifier(item.stand);
    if (!normStand) return;
    if (!standMap.has(normStand)) {
      standMap.set(normStand, item);
    }
  });

  // 3. Ensure newly supported MARS multi-stands & default presets are included
  DEFAULT_ARRIVAL_MAPPINGS.forEach((def) => {
    const normStand = normalizeIdentifier(def.stand);
    if (!standMap.has(normStand)) {
      standMap.set(normStand, def);
    }
  });

  // 4. Guarantee strictly unique IDs across the entire list
  const seenIds = new Set<string>();
  const sanitizedList: StandGateMappingItem[] = [];

  standMap.forEach((item) => {
    let finalId = item.id;
    if (!finalId || seenIds.has(finalId)) {
      const baseId = item.id || `${item.area.toLowerCase()}-${normalizeIdentifier(item.stand).toLowerCase()}-${normalizeIdentifier(item.gate).toLowerCase()}`;
      finalId = baseId;
      let counter = 1;
      while (seenIds.has(finalId)) {
        finalId = `${baseId}-${counter}`;
        counter++;
      }
    }
    seenIds.add(finalId);
    sanitizedList.push({
      ...item,
      id: finalId,
    });
  });

  return sanitizedList;
}

function stripSharedThemeFromSettings<T extends Record<string, any>>(settings: T): Omit<T, 'theme'> {
  if (!settings || typeof settings !== 'object') return settings;
  const { theme: _strippedTheme, ...rest } = settings;
  return rest;
}

function getInitialState(): StandGateState {
  if (typeof window === 'undefined') {
    return {
      arrivalMappings: DEFAULT_ARRIVAL_MAPPINGS,
      remoteArrivalStands: DEFAULT_REMOTE_ARRIVAL_STANDS,
      remoteDepartureGates: DEFAULT_REMOTE_DEPARTURE_GATES,
      remoteStandAuditLog: [],
      version: 0,
      operationalSettings: DEFAULT_OPERATIONAL_SETTINGS,
      lastUpdated: Date.now(),
    };
  }

  try {
    // Purge legacy global theme key so shared theme persistence never leaks across users
    try {
      localStorage.removeItem('dxb_selected_theme');
    } catch {}

    const rawV2 = localStorage.getItem(STORAGE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2);
      if (parsed && Array.isArray(parsed.arrivalMappings)) {
        const sanitizedParsed = stripSharedThemeFromSettings(parsed.operationalSettings || {});
        const loadedSettings: OperationalSettings = {
          ...DEFAULT_OPERATIONAL_SETTINGS,
          ...sanitizedParsed,
        };

        const sanitizedMappings = sanitizeArrivalMappings(parsed.arrivalMappings);
        const sortedStands = Array.isArray(parsed.remoteArrivalStands)
          ? sortRemoteStandsAlphabetically(parsed.remoteArrivalStands)
          : DEFAULT_REMOTE_ARRIVAL_STANDS;

        const loadedState: StandGateState = {
          arrivalMappings: sanitizedMappings,
          remoteArrivalStands: sortedStands,
          remoteDepartureGates: parsed.remoteDepartureGates || DEFAULT_REMOTE_DEPARTURE_GATES,
          remoteStandAuditLog: Array.isArray(parsed.remoteStandAuditLog) ? parsed.remoteStandAuditLog : [],
          version: typeof parsed.version === 'number' ? parsed.version : 0,
          operationalSettings: loadedSettings,
          lastUpdated: parsed.lastUpdated || Date.now(),
        };

        // Ensure migrated/sanitized settings without theme are persisted
        if (sanitizedMappings.length !== parsed.arrivalMappings.length || parsed.operationalSettings?.theme !== undefined) {
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(loadedState));
          } catch {}
        }

        return loadedState;
      }
    }

    // Auto-migrate from v1: if v1 exists, swap stand and gate to migrate to v2
    const rawV1 = localStorage.getItem('dxb_operational_settings_v1');
    if (rawV1) {
      const parsedV1 = JSON.parse(rawV1);
      if (parsedV1 && Array.isArray(parsedV1.arrivalMappings)) {
        // Swap stand and gate
        const migratedMappings: StandGateMappingItem[] = parsedV1.arrivalMappings.map((m: any) => ({
          ...m,
          stand: m.gate,
          gate: m.stand,
        }));
        const migratedState: StandGateState = {
          arrivalMappings: sanitizeArrivalMappings(migratedMappings),
          remoteArrivalStands: Array.isArray(parsedV1.remoteArrivalStands)
            ? sortRemoteStandsAlphabetically(parsedV1.remoteArrivalStands)
            : DEFAULT_REMOTE_ARRIVAL_STANDS,
          remoteDepartureGates: parsedV1.remoteDepartureGates || DEFAULT_REMOTE_DEPARTURE_GATES,
          remoteStandAuditLog: [],
          version: 0,
          operationalSettings: {
            ...DEFAULT_OPERATIONAL_SETTINGS,
            ...stripSharedThemeFromSettings(parsedV1.operationalSettings || {}),
          },
          lastUpdated: Date.now(),
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(migratedState));
        return migratedState;
      }
    }
  } catch (e) {
    console.error('Failed to parse DXB operational settings from localStorage', e);
  }

  return {
    arrivalMappings: DEFAULT_ARRIVAL_MAPPINGS,
    remoteArrivalStands: DEFAULT_REMOTE_ARRIVAL_STANDS,
    remoteDepartureGates: DEFAULT_REMOTE_DEPARTURE_GATES,
    remoteStandAuditLog: [],
    version: 0,
    operationalSettings: DEFAULT_OPERATIONAL_SETTINGS,
    lastUpdated: Date.now(),
  };
}

let currentState: StandGateState = getInitialState();
const listeners = new Set<() => void>();

function notifyListeners() {
  currentState = { ...currentState, lastUpdated: Date.now() };
  listeners.forEach((listener) => listener());
}

/**
 * Persist state strictly to browser localStorage cache ONLY (never POSTs back to server).
 * Prevents boot-time and WebSocket-echo overwrite loops!
 */
function saveLocalCacheOnly(state: StandGateState) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.error('Failed to save DXB operational settings cache to localStorage', e);
  }
}

/**
 * Push full stand/gate mappings intentionally edited by the user to the shared server store.
 */
function syncMappingsToServer(state: StandGateState, performedBy?: string) {
  if (typeof window === 'undefined') return;
  saveLocalCacheOnly(state);
  fetch('/api/stand-gate-mappings', {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      arrivalMappings: state.arrivalMappings,
      remoteArrivalStands: sortRemoteStandsAlphabetically(state.remoteArrivalStands),
      remoteDepartureGates: state.remoteDepartureGates,
      baseVersion: state.version,
      performedBy,
    }),
  })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data && data.success) {
        StandGateStore.applyServerMappings(data);
      }
    })
    .catch(() => {});
}

export async function refreshStandGateMappingsFromServer(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const res = await fetch('/api/stand-gate-mappings', {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.success) {
      StandGateStore.applyServerMappings(data);
    }
  } catch {
    // Ignore transient offline boot errors; WebSocket init will sync when reconnected
  }
}

if (typeof window !== 'undefined') {
  refreshStandGateMappingsFromServer();
}

export interface RemoteStandMutationResult {
  success: boolean;
  stand?: string;
  error?: string;
  remoteArrivalStands: string[];
  auditEntry?: RemoteStandAuditEntry;
}

export const StandGateStore = {
  getState: (): StandGateState => currentState,

  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  applyServerMappings: (payload: {
    arrivalMappings?: any[];
    remoteArrivalStands?: string[];
    remoteDepartureGates?: string[];
    remoteStandAuditLog?: RemoteStandAuditEntry[];
    version?: number;
  }) => {
    if (!payload) return;
    // Ignore stale lower-version server frames if we already hold a newer version
    if (
      typeof payload.version === 'number' &&
      Number.isFinite(payload.version) &&
      currentState.version > 0 &&
      payload.version < currentState.version
    ) {
      return;
    }

    let hasChanges = false;
    const nextState: StandGateState = { ...currentState };

    if (Array.isArray(payload.arrivalMappings) && payload.arrivalMappings.length > 0) {
      nextState.arrivalMappings = sanitizeArrivalMappings(payload.arrivalMappings);
      hasChanges = true;
    }
    if (Array.isArray(payload.remoteArrivalStands)) {
      const sorted = sortRemoteStandsAlphabetically(payload.remoteArrivalStands);
      if (JSON.stringify(sorted) !== JSON.stringify(currentState.remoteArrivalStands)) {
        hasChanges = true;
      }
      nextState.remoteArrivalStands = sorted;
    }
    if (Array.isArray(payload.remoteDepartureGates)) {
      nextState.remoteDepartureGates = payload.remoteDepartureGates;
      hasChanges = true;
    }
    if (Array.isArray(payload.remoteStandAuditLog)) {
      if (JSON.stringify(payload.remoteStandAuditLog) !== JSON.stringify(currentState.remoteStandAuditLog)) {
        hasChanges = true;
      }
      nextState.remoteStandAuditLog = payload.remoteStandAuditLog;
    }
    if (typeof payload.version === 'number' && Number.isFinite(payload.version)) {
      if (payload.version !== currentState.version) {
        hasChanges = true;
      }
      nextState.version = payload.version;
    }

    if (hasChanges) {
      currentState = { ...nextState, lastUpdated: Date.now() };
      // CRITICAL: Only update local cache on server sync — NEVER POST back to server!
      saveLocalCacheOnly(currentState);
      notifyListeners();
    }
  },

  // Add or update mapping
  upsertMapping: (standRaw: string, gateRaw: string, area: ArrivalArea, isCustom = true) => {
    const stand = normalizeIdentifier(standRaw);
    const gate = normalizeIdentifier(gateRaw);
    if (!stand || !gate) return;

    const existingIndex = currentState.arrivalMappings.findIndex(
      (m) => normalizeIdentifier(m.stand) === stand
    );

    let updatedMappings: StandGateMappingItem[];
    if (existingIndex >= 0) {
      updatedMappings = [...currentState.arrivalMappings];
      updatedMappings[existingIndex] = {
        ...updatedMappings[existingIndex],
        stand,
        gate,
        area,
        isCustom,
      };
    } else {
      updatedMappings = [
        ...currentState.arrivalMappings,
        {
          id: `custom-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          stand,
          gate,
          area,
          isCustom,
        },
      ];
    }

    currentState = {
      ...currentState,
      arrivalMappings: updatedMappings,
      lastUpdated: Date.now(),
    };
    syncMappingsToServer(currentState);
    notifyListeners();
  },

  addOrUpdateArrivalMapping: (
    itemOrStand:
      | StandGateMappingItem
      | { stand: string; gate: string; area: ArrivalArea; id?: string; isCustom?: boolean }
      | string,
    gateRaw?: string,
    areaRaw?: ArrivalArea,
    isCustom = true
  ) => {
    if (typeof itemOrStand === 'object' && itemOrStand !== null) {
      StandGateStore.upsertMapping(
        itemOrStand.stand,
        itemOrStand.gate,
        itemOrStand.area,
        itemOrStand.isCustom ?? true
      );
    } else if (typeof itemOrStand === 'string') {
      StandGateStore.upsertMapping(itemOrStand, gateRaw || '', areaRaw || 'Alpha', isCustom);
    }
  },

  // Delete mapping by ID or by Stand identifier
  deleteMapping: (idOrStand: string) => {
    if (!idOrStand) return;
    const norm = normalizeIdentifier(idOrStand);
    currentState = {
      ...currentState,
      arrivalMappings: currentState.arrivalMappings.filter((m) => {
        if (m.id === idOrStand) return false;
        if (norm && (normalizeIdentifier(m.stand) === norm || normalizeIdentifier(m.id) === norm)) return false;
        if (m.stand && m.stand.toUpperCase() === idOrStand.trim().toUpperCase()) return false;
        return true;
      }),
      lastUpdated: Date.now(),
    };
    syncMappingsToServer(currentState);
    notifyListeners();
  },

  deleteArrivalMapping: (idOrStand: string) => {
    StandGateStore.deleteMapping(idOrStand);
  },

  // Swap all stand and gate numbers across all mappings
  swapAllMappings: () => {
    currentState = {
      ...currentState,
      arrivalMappings: currentState.arrivalMappings.map((m) => ({
        ...m,
        stand: m.gate,
        gate: m.stand,
      })),
      lastUpdated: Date.now(),
    };
    syncMappingsToServer(currentState);
    notifyListeners();
  },

  // Remote Arrival Stands: Validated, Deduplicated, Alphabetically Sorted A-Z, Persisted on Server & Audited
  addRemoteArrivalStand: async (
    standRaw: string,
    performedBy?: string
  ): Promise<RemoteStandMutationResult> => {
    const validation = validateRemoteStandFormat(standRaw);
    if (!validation.valid) {
      return {
        success: false,
        error: validation.error,
        remoteArrivalStands: currentState.remoteArrivalStands,
      };
    }

    const norm = validation.normalized;
    const exists = currentState.remoteArrivalStands.some(
      (s) => normalizeRemoteStandInput(s) === norm || normalizeIdentifier(s) === norm
    );
    if (exists) {
      return {
        success: false,
        stand: norm,
        error: `Stand ${norm} already exists in Remote Arrival Stands.`,
        remoteArrivalStands: currentState.remoteArrivalStands,
      };
    }

    const previousStands = [...currentState.remoteArrivalStands];
    const sortedNext = sortRemoteStandsAlphabetically([...previousStands, norm]);
    currentState = {
      ...currentState,
      remoteArrivalStands: sortedNext,
      lastUpdated: Date.now(),
    };
    saveLocalCacheOnly(currentState);
    notifyListeners();

    if (typeof window === 'undefined' || typeof fetch === 'undefined') {
      return { success: true, stand: norm, remoteArrivalStands: sortedNext };
    }

    try {
      const res = await fetch('/api/remote-arrival-stands', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stand: norm, performedBy }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        StandGateStore.applyServerMappings(data);
        return {
          success: true,
          stand: norm,
          remoteArrivalStands: currentState.remoteArrivalStands,
          auditEntry: data.auditEntry,
        };
      }
      // Reconcile with authoritative server list or revert optimistic change
      if (data && Array.isArray(data.remoteArrivalStands)) {
        StandGateStore.applyServerMappings(data);
      } else {
        currentState = {
          ...currentState,
          remoteArrivalStands: previousStands,
          lastUpdated: Date.now(),
        };
        saveLocalCacheOnly(currentState);
        notifyListeners();
      }
      return {
        success: false,
        stand: norm,
        error: data?.error || `Failed to persist stand ${norm} on server.`,
        remoteArrivalStands: currentState.remoteArrivalStands,
      };
    } catch {
      currentState = {
        ...currentState,
        remoteArrivalStands: previousStands,
        lastUpdated: Date.now(),
      };
      saveLocalCacheOnly(currentState);
      notifyListeners();
      return {
        success: false,
        stand: norm,
        error: `Unable to reach shared server configuration while saving stand ${norm}.`,
        remoteArrivalStands: currentState.remoteArrivalStands,
      };
    }
  },

  removeRemoteArrivalStand: async (
    standRaw: string,
    performedBy?: string
  ): Promise<RemoteStandMutationResult> => {
    const norm = normalizeRemoteStandInput(standRaw);
    if (!norm) {
      return {
        success: false,
        error: 'Stand identifier is required.',
        remoteArrivalStands: currentState.remoteArrivalStands,
      };
    }

    const previousStands = [...currentState.remoteArrivalStands];
    const filteredSorted = sortRemoteStandsAlphabetically(
      previousStands.filter((s) => normalizeRemoteStandInput(s) !== norm)
    );
    currentState = {
      ...currentState,
      remoteArrivalStands: filteredSorted,
      lastUpdated: Date.now(),
    };
    saveLocalCacheOnly(currentState);
    notifyListeners();

    if (typeof window === 'undefined' || typeof fetch === 'undefined') {
      return { success: true, stand: norm, remoteArrivalStands: filteredSorted };
    }

    try {
      const res = await fetch(`/api/remote-arrival-stands/${encodeURIComponent(norm)}`, {
        method: 'DELETE',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ performedBy }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        StandGateStore.applyServerMappings(data);
        return {
          success: true,
          stand: norm,
          remoteArrivalStands: currentState.remoteArrivalStands,
          auditEntry: data.auditEntry,
        };
      }
      if (data && Array.isArray(data.remoteArrivalStands)) {
        StandGateStore.applyServerMappings(data);
      } else {
        currentState = {
          ...currentState,
          remoteArrivalStands: previousStands,
          lastUpdated: Date.now(),
        };
        saveLocalCacheOnly(currentState);
        notifyListeners();
      }
      return {
        success: false,
        stand: norm,
        error: data?.error || `Failed to remove stand ${norm} on server.`,
        remoteArrivalStands: currentState.remoteArrivalStands,
      };
    } catch {
      currentState = {
        ...currentState,
        remoteArrivalStands: previousStands,
        lastUpdated: Date.now(),
      };
      saveLocalCacheOnly(currentState);
      notifyListeners();
      return {
        success: false,
        stand: norm,
        error: `Unable to reach shared server configuration while removing stand ${norm}.`,
        remoteArrivalStands: currentState.remoteArrivalStands,
      };
    }
  },

  // Remote Gates
  addRemoteDepartureGate: (gateRaw: string) => {
    const norm = normalizeIdentifier(gateRaw);
    if (!norm) return;
    const exists = currentState.remoteDepartureGates.some(
      (g) => normalizeIdentifier(g) === norm || g.toUpperCase() === norm
    );
    if (exists) return;
    currentState = {
      ...currentState,
      remoteDepartureGates: [...currentState.remoteDepartureGates, norm],
      lastUpdated: Date.now(),
    };
    syncMappingsToServer(currentState);
    notifyListeners();
  },

  removeRemoteDepartureGate: (gateRaw: string) => {
    const norm = normalizeIdentifier(gateRaw);
    currentState = {
      ...currentState,
      remoteDepartureGates: currentState.remoteDepartureGates.filter(
        (g) => normalizeIdentifier(g) !== norm && g.toUpperCase() !== norm
      ),
      lastUpdated: Date.now(),
    };
    syncMappingsToServer(currentState);
    notifyListeners();
  },

  // Operational settings (Theme is NEVER stored or synced here)
  updateOperationalSettings: (settings: Partial<OperationalSettings>, skipSync = false) => {
    const sanitizedSettings = stripSharedThemeFromSettings(settings as Record<string, any>);
    const nextOperationalSettings = stripSharedThemeFromSettings({
      ...currentState.operationalSettings,
      ...sanitizedSettings,
    }) as OperationalSettings;

    currentState = {
      ...currentState,
      operationalSettings: nextOperationalSettings,
      lastUpdated: Date.now(),
    };
    // Only cache locally; NEVER blindly overwrite shared remoteArrivalStands when updating operational settings!
    saveLocalCacheOnly(currentState);
    notifyListeners();

    if (!skipSync && typeof window !== 'undefined') {
      // Persist shared operational settings (without theme) to server API
      fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operationalSettings: nextOperationalSettings }),
      }).catch(() => {});
    }
  },

  // Reset to system defaults
  resetToDefaults: () => {
    currentState = {
      arrivalMappings: DEFAULT_ARRIVAL_MAPPINGS,
      remoteArrivalStands: sortRemoteStandsAlphabetically(DEFAULT_REMOTE_ARRIVAL_STANDS),
      remoteDepartureGates: DEFAULT_REMOTE_DEPARTURE_GATES,
      remoteStandAuditLog: currentState.remoteStandAuditLog || [],
      version: currentState.version || 0,
      operationalSettings: DEFAULT_OPERATIONAL_SETTINGS,
      lastUpdated: Date.now(),
    };
    syncMappingsToServer(currentState, 'Admin Reset');
    notifyListeners();
  },

  resetToOfficialDefaults: () => {
    StandGateStore.resetToDefaults();
  },

  // Import / Export
  exportJson: (): string => {
    return JSON.stringify(currentState, null, 2);
  },

  exportToJson: (): string => {
    return StandGateStore.exportJson();
  },

  importJson: (jsonStr: string): boolean => {
    try {
      const parsed = JSON.parse(jsonStr);
      if (!parsed || !Array.isArray(parsed.arrivalMappings)) {
        return false;
      }
      currentState = {
        arrivalMappings: sanitizeArrivalMappings(parsed.arrivalMappings),
        remoteArrivalStands: Array.isArray(parsed.remoteArrivalStands)
          ? sortRemoteStandsAlphabetically(parsed.remoteArrivalStands)
          : DEFAULT_REMOTE_ARRIVAL_STANDS,
        remoteDepartureGates: parsed.remoteDepartureGates || DEFAULT_REMOTE_DEPARTURE_GATES,
        remoteStandAuditLog: Array.isArray(parsed.remoteStandAuditLog)
          ? parsed.remoteStandAuditLog
          : currentState.remoteStandAuditLog || [],
        version: currentState.version || 0,
        operationalSettings: {
          ...DEFAULT_OPERATIONAL_SETTINGS,
          ...stripSharedThemeFromSettings(parsed.operationalSettings || {}),
        },
        lastUpdated: Date.now(),
      };
      syncMappingsToServer(currentState, 'JSON Config Import');
      notifyListeners();
      return true;
    } catch {
      return false;
    }
  },

  importFromJson: (jsonStr: string): boolean => {
    return StandGateStore.importJson(jsonStr);
  },

  // Authoritative AOCC broadcast sync helper
  applyServerAoccBroadcast: (broadcast: { text: string; mode?: BannerMode; marquee?: boolean; active?: boolean }) => {
    if (!broadcast || !broadcast.text) return;
    const current = StandGateStore.getState().operationalSettings;
    const isDifferent =
      current.bannerText !== broadcast.text ||
      (broadcast.mode && current.bannerMode !== broadcast.mode) ||
      (broadcast.marquee !== undefined && current.bannerMarquee !== broadcast.marquee) ||
      (broadcast.active !== undefined && current.showFeedBanner !== broadcast.active);

    if (isDifferent) {
      StandGateStore.updateOperationalSettings(
        {
          bannerText: broadcast.text,
          bannerMode: broadcast.mode || current.bannerMode || 'INFO',
          bannerMarquee: broadcast.marquee !== undefined ? broadcast.marquee : current.bannerMarquee,
          showFeedBanner: broadcast.active !== undefined ? broadcast.active : true,
        },
        true
      );
    }
  },
};

export function useStandGateStore(): StandGateState {
  const [state, setState] = useState<StandGateState>(StandGateStore.getState());

  useEffect(() => {
    const unsubscribe = StandGateStore.subscribe(() => {
      setState(StandGateStore.getState());
    });
    return unsubscribe;
  }, []);

  return state;
}

// Fetch settings and DXB AOCC Broadcast from server API on boot and poll every 60 seconds
export async function fetchAndSyncSettings() {
  try {
    const res = await fetch('/api/aocc/broadcast');
    if (res.ok) {
      const data = await res.json();
      if (data.success && data.broadcast) {
        StandGateStore.applyServerAoccBroadcast(data.broadcast);
      }
    }
  } catch {
    // fallback to settings endpoint
    try {
      const res = await fetch('/api/settings');
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.aoccBroadcast) {
          StandGateStore.applyServerAoccBroadcast(data.aoccBroadcast);
        } else if (data.success && data.operationalSettings) {
          const serverSettings = stripSharedThemeFromSettings(data.operationalSettings);
          const current = StandGateStore.getState().operationalSettings;
          const isDifferent = JSON.stringify(current) !== JSON.stringify({ ...current, ...serverSettings });
          if (isDifferent) {
            StandGateStore.updateOperationalSettings(serverSettings, true);
          }
        }
      }
    } catch {
      // ignore transient network errors
    }
  }
}

if (typeof window !== 'undefined') {
  setTimeout(() => {
    fetchAndSyncSettings();
  }, 1000);
  setInterval(() => {
    fetchAndSyncSettings();
  }, 60000); // 60 seconds sync across all devices
}
