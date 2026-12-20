/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type PlacardMode =
  | 'GRID_TABLE'
  | 'PASSENGER_NAME'
  | 'AUTO_PLACARD';

export type PlacardType =
  | 'CONNECTIONS'
  | 'CONNECTION'
  | 'RUSH CONNECTIONS'
  | 'RUSH CONNECTION'
  | 'INTERCEPT'
  | 'INTERCEPT RUSH'
  | 'MISCONNECT';

export interface FlightPlacardEntry {
  airlineCode: string; // Default 'EK', also 'FZ'
  flightNumber: string; // e.g. '318' or 'EK318'
  destinationCode: string; // e.g. 'NRT' or 'BKK/HKG'
  fullDestination: string; // Auto-populated from authorized destination reference
  gate: string; // e.g. 'A03', 'B12'
  passengerInfo: string; // e.g. 'PAX: Y20', 'J5'
  remarks?: string; // e.g. 'RUSH', 'MISCONNECTED'
  pageAssignment?: number; // Manual page assignment 1 to 5 (e.g., 1 for P1, 2 for P2)
  leftFlightNumber?: string; // e.g. 'EK0414' for misconnect left sector
  rightFlightNumber?: string; // e.g. 'EK0570' for misconnect right sector
  destScale?: number; // Optional standalone scale for this specific destination
  recordId?: string; // Show History Master Record ID (e.g., AODB unique field)
  etd?: string;
  showEtd?: boolean;
  stand?: string;
  feedUtcTimestamp?: string;
  feedDxbTimestamp?: string;
  sourceConcourse?: string; // Auto Placard source concourse (e.g. 'A', 'B', 'C')
  isManualDestinationOverride?: boolean; // True when operator manually edited Destination Name locally
  isManualGateOverride?: boolean; // True when operator manually typed/edited the gate (never auto-overwritten)
  liveGateConflict?: string; // Authoritative live gate when it differs from a manual gate override
}

/**
 * Returns the effective page assignment number (1 to 5) for a flight entry.
 * Default Rules:
 * - First 4 destinations (index 0..3) = P1 (page 1)
 * - Destination 5+ (index 4+) = P2 (page 2)
 * - Can be overridden manually to 1..5.
 */
export function getEffectivePageAssignment(entry?: FlightPlacardEntry | null, index: number = 0): number {
  if (entry && typeof entry.pageAssignment === 'number' && entry.pageAssignment >= 1 && entry.pageAssignment <= 5) {
    return entry.pageAssignment;
  }
  return Math.min(5, Math.floor(index / 4) + 1);
}

export interface PassengerDetailEntry {
  id: string;
  name: string;
  title?: string; // MR, MRS, MS, DR, VIP, CIP, SHEIKH, HRH, CAPT
  flightNumber?: string; // e.g. EK302 or 302
  destinationCode?: string; // e.g. PVG
  seatNumber?: string; // e.g. 02A, 14K
  cabinClass?: 'F' | 'J' | 'W' | 'Y'; // First, Business, Premium Economy, Economy
  ssr?: string; // VIP, CIP, WCHR, UM, RUSH, MEDA, TRANSIT
  pnr?: string; // 6-character PNR or booking reference
  remarks?: string;
}

export interface PlacardFormState {
  inboundFlight: string; // e.g. 'EK256'
  placardType: PlacardType;
  headerTitle?: string; // Center header title (middle)
  remarks: string; // Remarks below Emirates logo
  flights: FlightPlacardEntry[];
  // Transient passenger name strictly kept in local state (never saved, never logged)
  passengerName?: string;
  passengerTitle?: string;
  notes?: string;
  autoPairDestinations?: boolean;
  passengers?: PassengerDetailEntry[];
}

export interface ToolDefinition {
  id: string;
  title: string;
  iconName: string;
  defaultWidth: number;
  defaultHeight: number;
  minWidth: number;
  minHeight: number;
  enabled: boolean;
  allowDuplicate: boolean;
  description?: string;
}

export interface FloatingWindowState {
  id: string;
  toolId: string;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  isMinimized: boolean;
  isMaximized: boolean;
  isPinned: boolean;
  zIndex: number;
  prevBounds?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

export interface FloatingWorkspaceSettings {
  toolOrder: string[];
  enabledTools: Record<string, boolean>;
  hideFromTopHeader: boolean;
  hideFromMobileView: boolean;
  placardCompactMode?: boolean;
  autoSyncExcel?: boolean;
  autoGateSyncEnabled?: boolean; // Default false (OFF). Controls whether background auto-gate sync is active.
}

export interface PlacardStylingSettings {
  // Font Sizing
  fontScale: number; // 50 to 200 (percentage)
  destFontScale?: number; // 50 to 200 (percentage) separate scale for dest codes
  flightFontScale?: number; // 100 to 200 (percentage) separate scale for FLT & Gate size
  flightFontSize: 'sm' | 'md' | 'lg' | 'xl' | 'jumbo';
  destFontSize: 'sm' | 'md' | 'lg' | 'xl' | 'jumbo';
  headerFontSize: 'sm' | 'md' | 'lg';
  fontWeight: 'bold' | 'extrabold' | 'black';

  // Placard Name & Title Customization (Admin Mode)
  adminHeaderMode?: boolean;
  customHeaderTitle?: string;
  customSubHeaderTitle?: string;

  // Admin Mode Custom Column Widths (px)
  colWidthDestCode?: number;
  colWidthFlightNum?: number;
  colWidthGate?: number;
  colWidthPaxInfo?: number;

  // Admin Mode Pax Info Badge Positioning & Offsets
  paxBadgeOffsetX?: number;
  paxBadgeOffsetY?: number;
  paxBadgeBgColor?: 'black' | 'gold' | 'cyan' | 'emerald' | 'amber';

  // Positioning & Rearrangement
  layoutOrientation: 'portrait' | 'landscape';
  splitLayout: 'left-right' | 'right-left' | 'top-bottom';
  splitRatio: '40-60' | '50-50' | '60-40';
  contentAlignment: 'center' | 'left';
  contentSpacing: 'compact' | 'normal' | 'spacious';
  paxBadgePosition: 'top-right' | 'inline' | 'below' | 'below-left';
  sheetPadding: 'compact' | 'standard' | 'wide';

  // Element Toggles
  showHeader: boolean;
  showInbound: boolean;
  showRemarks: boolean;
  showFooter: boolean;
  showEmiratesLogo: boolean;

  // Pagination Setting
  flightsPerPage: number;

  // Auto-Adjusting Layouts Engine
  autoAdjustLayout: boolean;
  autoAdjustProfile?: 'auto' | '1-dest' | '2-dest' | '3-dest' | '4-dest' | '5-dest';
  autoCenterSingleDest: boolean;
  autoScaleFontSize: boolean;
  fontMaxDefaultsLayout?: number; // Last flight-count layout (1-4) whose FLT/DEST max defaults were applied or manually adjusted

  // Duplex Printing & Machine Alignment
  printNotesOnBack?: boolean;
  rotateFrontPage180?: boolean; // Default false
  rotateBackPage180?: boolean; // Rotates back page (Notes sheet) 180° for physical printing output
  userExplicitlyEnabled180?: boolean;
}

export const DEFAULT_PLACARD_STYLING: PlacardStylingSettings = {
  fontScale: 155,
  destFontScale: 100,
  flightFontScale: 100,
  flightFontSize: 'md',
  destFontSize: 'md',
  headerFontSize: 'md',
  fontWeight: 'black',
  adminHeaderMode: false,
  customHeaderTitle: '',
  customSubHeaderTitle: '',
  colWidthDestCode: 112,
  colWidthFlightNum: 135,
  colWidthGate: 80,
  colWidthPaxInfo: 192,
  paxBadgeOffsetX: 0,
  paxBadgeOffsetY: 0,
  paxBadgeBgColor: 'black',
  layoutOrientation: 'portrait',
  splitLayout: 'left-right',
  splitRatio: '50-50',
  contentAlignment: 'left',
  contentSpacing: 'compact',
  paxBadgePosition: 'top-right',
  sheetPadding: 'compact',
  showHeader: true,
  showInbound: true,
  showRemarks: true,
  showFooter: true,
  showEmiratesLogo: true,
  flightsPerPage: 4,
  autoAdjustLayout: true,
  autoAdjustProfile: 'auto',
  autoCenterSingleDest: true,
  autoScaleFontSize: true,
  printNotesOnBack: true,
  rotateFrontPage180: false,
  rotateBackPage180: true,
};

// Mandatory default maximum font scaling values per flight-count layout.
// Single source of truth for both the Blueprint designer and Paging Placard.
export interface PlacardFontMaxDefaults {
  flightFontScale: number;
  destFontScale: number;
}

export const PLACARD_FLIGHT_COUNT_FONT_MAX_DEFAULTS: Record<number, PlacardFontMaxDefaults> = {
  1: { flightFontScale: 190, destFontScale: 90 },
  2: { flightFontScale: 190, destFontScale: 105 },
  3: { flightFontScale: 165, destFontScale: 110 },
  4: { flightFontScale: 175, destFontScale: 80 },
};

export function getPlacardFontMaxDefaults(flightCount: number): PlacardFontMaxDefaults | null {
  const key = Math.trunc(Number(flightCount));
  if (!Number.isFinite(key) || key < 1 || key > 4) return null;
  return PLACARD_FLIGHT_COUNT_FONT_MAX_DEFAULTS[key] || null;
}

export function getPlacardLayoutFlightCount(flights: FlightPlacardEntry[] | undefined): number {
  const rows = Array.isArray(flights) ? flights : [];
  const valid = rows.filter((f) =>
    Boolean(
      f &&
        (f.destinationCode?.trim() ||
          f.flightNumber?.trim() ||
          f.fullDestination?.trim() ||
          f.isManualDestinationOverride ||
          f.gate?.trim() ||
          f.passengerInfo?.trim())
    )
  );
  return valid.length > 0 ? valid.length : rows.length;
}

// Applies the flight-count layout's default FLT/DEST maximums when the layout
// changes. Returns null when the count is unchanged or outside 1-4, so manual
// adjustments on the same layout are never overwritten.
export function createDefaultPlacardStylingForFlightCount(
  flightCount: number,
  base: PlacardStylingSettings = DEFAULT_PLACARD_STYLING
): PlacardStylingSettings {
  const defaults = getPlacardFontMaxDefaults(flightCount);
  return {
    ...base,
    ...(defaults || {}),
    ...(defaults ? { fontMaxDefaultsLayout: flightCount } : {}),
  };
}

export function resolvePlacardLayoutFontMaxUpdate(
  settings: PlacardStylingSettings,
  flightCount: number
): PlacardStylingSettings | null {
  if (!Number.isFinite(flightCount) || flightCount <= 0) return null;
  if (settings.fontMaxDefaultsLayout === flightCount) return null;
  const defaults = getPlacardFontMaxDefaults(flightCount);
  return {
    ...settings,
    ...(defaults || {}),
    fontMaxDefaultsLayout: flightCount,
  };
}

export interface SavedArrangement {
  id: string;
  name: string;
  flights: FlightPlacardEntry[];
  placardType: PlacardType;
  inboundFlight?: string;
  remarks?: string;
  stylingSettings?: PlacardStylingSettings;
  updatedAt: number;
}
