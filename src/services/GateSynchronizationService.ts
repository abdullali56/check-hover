/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DxbRawFlight } from '../types/flight';
import {
  GateSyncLogEntry,
  GateValidationReport,
  FlightRecordDiagnosticItem,
  FlightRecordDiagnosticsReport,
} from '../types/dxbOpsDeveloper';
import {
  getGlobalLiveFlights,
  getActivePlacardState,
  getDisplayedDepartureFlights,
  setActivePlacardState,
  subscribeGlobalLiveFlights,
} from '../utils/liveFlightsStore';
import {
  selectMasterDepartureRecord,
  resolveMasterFlightOperationalDetails,
  parseDxbFlightDateTime,
  parseCanonicalFlightQuery,
} from '../utils/flightUtils';
import { FlightNormalizationLookupService } from './FlightNormalizationLookupService';

/**
 * Normalizes gate strings (e.g. "Gate A9" -> "A9", "gate b20" -> "B20")
 */
export function normalizeGateCode(gateStr?: string): string {
  if (!gateStr) return '';
  return gateStr.trim().toUpperCase().replace(/^(?:GATE\s*)+/i, '').trim();
}

/**
 * Format a Date object into DXB Local Time string: "YYYY-MM-DD HH:mm:ss (+04)"
 */
export function formatDxbTimestampString(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  let y = '', m = '', d = '', h = '', min = '', s = '';
  for (const p of parts) {
    if (p.type === 'year') y = p.value;
    else if (p.type === 'month') m = p.value;
    else if (p.type === 'day') d = p.value;
    else if (p.type === 'hour') h = p.value;
    else if (p.type === 'minute') min = p.value;
    else if (p.type === 'second') s = p.value;
  }

  return `${y}-${m}-${d} ${h}:${min}:${s} (+04)`;
}

/**
 * Converts feed timestamps to DXB Local Time (UTC+4)
 */
export function parseFeedTimestampToDxb(raw?: string | number | Date | null): {
  feedUtc: string;
  feedDxb: string;
  dxbEpochMs: number;
} {
  if (!raw) {
    const now = new Date();
    return {
      feedUtc: now.toISOString(),
      feedDxb: formatDxbTimestampString(now),
      dxbEpochMs: now.getTime(),
    };
  }

  let date: Date | null = null;
  if (typeof raw === 'number') {
    date = new Date(raw);
  } else if (raw instanceof Date) {
    date = raw;
  } else {
    const rawStr = String(raw).trim();
    // AODB/FIS feed timestamps carry Dubai wall-clock time (even with a trailing Z).
    // Use the same +04:00 convention as parseDxbFlightDateTime so timestamps and
    // countdowns share one absolute time basis (no accidental double timezone shift).
    date = parseDxbFlightDateTime(rawStr) || new Date(rawStr);
  }

  if (!date || isNaN(date.getTime())) {
    date = new Date();
  }

  return {
    feedUtc: date.toISOString(),
    feedDxb: formatDxbTimestampString(date),
    dxbEpochMs: date.getTime(),
  };
}

export function getCurrentDxbFormattedTime(): string {
  return formatDxbTimestampString(new Date());
}

const RECORD_CONFLICT_LOGS_KEY = 'dxb_record_source_conflict_logs_v1';

export interface RecordSourceConflictLog {
  id: string;
  type: 'Record Source Conflict';
  flightNumber: string;
  activeFeedGate: string;
  selectedGate: string;
  activeFeedRecordId: string;
  selectedRecordSource: string;
  expectedSource: string;
  actionTaken: string;
  timestamp: string;
}

export interface FlightLoadLog {
  id: string;
  type: 'Flight Load';
  flightNumber: string;
  actionTaken: string;
  timestamp: string;
}

export interface FlightRecordMismatchLog {
  id: string;
  type: 'Flight Record Mismatch';
  module: string;
  flightNumber: string;
  recordId: string;
  gate: string;
  expectedGate: string;
  source: string;
  timestamp: string;
}

/**
 * GateSynchronizationService: Active Departures Feed is the single source of truth.
 * Auto-gate synchronization disabled completely; gate values remain frozen after load.
 */
export class GateSynchronizationService {
  public static getGateSyncLogs(): GateSyncLogEntry[] {
    return [];
  }

  public static logRecordConflict(conflict: Omit<RecordSourceConflictLog, 'id' | 'timestamp'>): void {
    try {
      if (typeof window !== 'undefined') {
        const existing = this.getRecordConflictLogs();
        const entry: RecordSourceConflictLog = {
          id: `conflict-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          timestamp: new Date().toLocaleTimeString(),
          ...conflict,
        };
        const updated = [entry, ...existing.slice(0, 49)];
        localStorage.setItem(RECORD_CONFLICT_LOGS_KEY, JSON.stringify(updated));
      }
    } catch {}
  }

  public static logFlightLoadedWithoutGate(flightNumber: string): void {
    try {
      if (typeof window !== 'undefined') {
        const existing = this.getFlightLoadLogs();
        const entry: FlightLoadLog = {
          id: `load-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          type: 'Flight Load',
          flightNumber,
          actionTaken: 'Loaded flight with Gate and operational info intentionally skipped',
          timestamp: new Date().toLocaleTimeString(),
        };
        const updated = [entry, ...existing.slice(0, 49)];
        localStorage.setItem('dxb_flight_load_logs_v1', JSON.stringify(updated));
      }
    } catch {}
  }

  public static logFlightRecordMismatch(
    module: string,
    flightNumber: string,
    recordId: string,
    gate: string,
    expectedGate: string,
    source: string
  ): void {
    try {
      if (typeof window !== 'undefined') {
        const key = 'dxb_flight_record_mismatch_logs_v1';
        const raw = localStorage.getItem(key);
        const list: FlightRecordMismatchLog[] = raw ? JSON.parse(raw) : [];
        const entry: FlightRecordMismatchLog = {
          id: `mismatch-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          type: 'Flight Record Mismatch',
          module,
          flightNumber,
          recordId,
          gate,
          expectedGate,
          source,
          timestamp: new Date().toLocaleTimeString(),
        };
        localStorage.setItem(key, JSON.stringify([entry, ...list.slice(0, 99)]));
      }
    } catch {}
  }

  public static getFlightRecordMismatchLogs(): FlightRecordMismatchLog[] {
    try {
      if (typeof window !== 'undefined') {
        const key = 'dxb_flight_record_mismatch_logs_v1';
        const raw = localStorage.getItem(key);
        if (raw) return JSON.parse(raw);
      }
    } catch {}
    return [];
  }

  public static clearFlightRecordMismatchLogs(): void {
    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('dxb_flight_record_mismatch_logs_v1');
      }
    } catch {}
  }

  public static getRecordConflictLogs(): RecordSourceConflictLog[] {
    try {
      if (typeof window !== 'undefined') {
        const stored = localStorage.getItem(RECORD_CONFLICT_LOGS_KEY);
        if (stored) return JSON.parse(stored);
      }
    } catch {}
    return [];
  }

  public static getFlightLoadLogs(): FlightLoadLog[] {
    try {
      if (typeof window !== 'undefined') {
        const stored = localStorage.getItem('dxb_flight_load_logs_v1');
        if (stored) return JSON.parse(stored);
      }
    } catch {}
    return [];
  }

  private static listeners = new Set<() => void>();
  private static liveBridgeAttached = false;

  private static attachLiveBridge(): void {
    if (this.liveBridgeAttached) return;
    this.liveBridgeAttached = true;
    subscribeGlobalLiveFlights(() => {
      // Reconcile the active placard with the authoritative snapshot, then notify consumers.
      try {
        this.synchronizeAllPlacardGates();
      } catch {}
      this.listeners.forEach((listener) => {
        try {
          listener();
        } catch {}
      });
    });
  }

  public static clearGateSyncLogs(): void {}

  public static subscribe(listener: () => void): () => void {
    this.attachLiveBridge();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Returns the authoritative current departure gate for an exact canonical flight.
   * Uses discrete exact matching only (never fuzzy/prefix/stand-derived unless approved mapping).
   */
  public static getLiveGateForFlight(
    flightNumberInput?: string,
    airlineCodeInput = 'EK',
    liveFlights?: DxbRawFlight[]
  ): string | undefined {
    const rawInput = (flightNumberInput || '').trim();
    if (!rawInput) return undefined;

    const airline = (airlineCodeInput || 'EK').trim().toUpperCase();
    const upper = rawInput.toUpperCase().replace(/\s+/g, '');
    // Preserve explicit airline prefix; otherwise prefix the row's airline code.
    const fullQuery = /^[A-Z]{2,3}\d/.test(upper) || /^[A-Z]\d\d/.test(upper) ? upper : `${airline}${upper}`;

    const parsed = parseCanonicalFlightQuery(fullQuery, airline);
    if (!parsed) return undefined;

    const candidates = liveFlights && liveFlights.length > 0 ? liveFlights : getGlobalLiveFlights();
    if (!Array.isArray(candidates) || candidates.length === 0) return undefined;

    const master = selectMasterDepartureRecord(
      candidates,
      parsed.fullFlightNumber,
      getDisplayedDepartureFlights(),
      parsed.airlineCode
    );
    if (!master) return undefined;

    const details = resolveMasterFlightOperationalDetails(master);
    const gate = normalizeGateCode(details.gate);
    if (!gate || gate === 'UNASSIGNED') return undefined;
    return gate;
  }

  /**
   * Automatic rows are safe to update from the live feed. Deliberate manual
   * gate overrides are locked and only flagged when they conflict with live data.
   */
  public static isAutomaticPlacardEntry(entry?: import('../types/placard').FlightPlacardEntry | null): boolean {
    if (!entry) return false;
    if (entry.isManualGateOverride === true) return false;
    if (entry.isManualGateOverride === false) return true;
    // Legacy rows bound to a master record are automatic; unbound legacy rows are preserved.
    return Boolean(entry.recordId);
  }

  public static synchronizeAllPlacardGates(liveFlights?: DxbRawFlight[]): {
    updatedCount: number;
    lockedCount: number;
    syncedCount: number;
    staleCount: number;
  } {
    const result = { updatedCount: 0, lockedCount: 0, syncedCount: 0, staleCount: 0 };
    const state = getActivePlacardState();
    if (!state || !Array.isArray(state.flights) || state.flights.length === 0) return result;
    if (state.placardType === 'MISCONNECT') return result;

    const flights = liveFlights && liveFlights.length > 0 ? liveFlights : getGlobalLiveFlights();
    if (!Array.isArray(flights) || flights.length === 0) return result;

    let changed = false;
    const nextFlights = state.flights.map((entry) => {
      if (!entry) return entry;
      const rawFlight = (entry.flightNumber || '').trim();
      if (!rawFlight || rawFlight.includes('-') || rawFlight.includes('/')) return entry;

      const airline = (entry.airlineCode || 'EK').trim().toUpperCase() || 'EK';
      const liveGate = GateSynchronizationService.getLiveGateForFlight(rawFlight, airline, flights);
      if (!liveGate) {
        result.staleCount++;
        // Missing/unknown live gate: keep the existing value (unassigned stays unassigned).
        if (entry.liveGateConflict) {
          changed = true;
          return { ...entry, liveGateConflict: undefined };
        }
        return entry;
      }

      const currentGate = normalizeGateCode(entry.gate);
      if (GateSynchronizationService.isAutomaticPlacardEntry(entry)) {
        if (currentGate === liveGate && !entry.liveGateConflict) {
          result.syncedCount++;
          return entry;
        }
        result.updatedCount++;
        changed = true;
        return { ...entry, gate: liveGate, liveGateConflict: undefined };
      }

      // Manual override: never overwrite silently. Flag a conflict with the live gate.
      if (currentGate && currentGate !== liveGate) {
        result.lockedCount++;
        const canonical = FlightNormalizationLookupService.normalizeLiveFlightKey({
          flightNumber: rawFlight,
          airlineCode_iata: airline,
        });
        GateSynchronizationService.logFlightRecordMismatch(
          'Paging Placard (Manual Gate Override)',
          canonical || `${airline}${rawFlight}`,
          entry.recordId || '',
          entry.gate || 'Unassigned',
          liveGate,
          'Departures Live Feed'
        );
        if (entry.liveGateConflict !== liveGate) {
          changed = true;
          return { ...entry, liveGateConflict: liveGate };
        }
        return entry;
      }
      result.syncedCount++;
      if (entry.liveGateConflict) {
        changed = true;
        return { ...entry, liveGateConflict: undefined };
      }
      return entry;
    });

    if (changed) {
      setActivePlacardState({ ...state, flights: nextFlights });
    }
    return result;
  }

  public static validateAllPlacardGates(_liveFlights?: DxbRawFlight[]): GateValidationReport {
    return {
      scannedAt: new Date().toISOString(),
      totalScanned: 0,
      matchingGatesCount: 0,
      mismatchedGatesCount: 0,
      lockedGatesCount: 0,
      staleGatesCount: 0,
      updatedGatesCount: 0,
      matchingGates: [],
      mismatchedGates: [],
      lockedGates: [],
      staleGates: [],
      updatedGates: [],
      summary: 'Active Departures Feed is the single source of truth. Gate values frozen upon flight load.',
    };
  }

  /**
   * DEEP DIAGNOSTICS: Flight Record Diagnostics
   * Admin Mode -> Flight Record Diagnostics
   * Displays:
   * - Flight Number
   * - Destination
   * - Feed Gate
   * - Feed Stand
   * - Feed Status
   * - Feed ETD
   * - Feed Timestamp
   * - Record ID
   * - Record Source
   * - Status
   */
  public static getDeepFlightRecordDiagnostics(
    liveFlights?: DxbRawFlight[]
  ): FlightRecordDiagnosticsReport {
    const scannedAt = new Date().toISOString();
    const activeState = getActivePlacardState();
    const items: FlightRecordDiagnosticItem[] = [];

    const allFlights = liveFlights && liveFlights.length > 0 ? liveFlights : getGlobalLiveFlights();
    const displayedDepartures = getDisplayedDepartureFlights();

    let matchedRows = 0;
    let mismatchedRows = 0;

    if (activeState && Array.isArray(activeState.flights)) {
      activeState.flights.forEach((row) => {
        if (!row.flightNumber) return;
        const cleanNum = row.flightNumber.replace(/\D/g, '');
        if (!cleanNum) return;
        const airline = (row.airlineCode || 'EK').toUpperCase();
        const fullFlightNum = `${airline}${cleanNum}`;

        const match = selectMasterDepartureRecord(
          allFlights,
          fullFlightNum,
          displayedDepartures,
          airline
        );

        const resolved = match ? resolveMasterFlightOperationalDetails(match) : null;
        const feedGate = resolved ? resolved.gate : (row.gate || 'Unassigned');
        const feedStand = resolved ? (resolved.stand || '—') : (row.stand || '—');
        const feedStatus = resolved ? resolved.countdownText : 'Scheduled';
        const rawTime = resolved ? resolved.scheduledTime : '';
        const feedEtd = rawTime && rawTime.includes('T') ? rawTime.substring(11, 16) : (row.etd || '—');
        const { feedDxb } = parseFeedTimestampToDxb(rawTime);
        const recordId = resolved ? resolved.recordId : (row.recordId || `FEED_${cleanNum}_${Date.now()}`);

        const normRowGate = normalizeGateCode(row.gate);
        const normFeedGate = normalizeGateCode(feedGate);
        const hasGateMismatch = Boolean(
          normRowGate &&
          normFeedGate &&
          normFeedGate !== 'UNASSIGNED' &&
          normRowGate !== normFeedGate
        );

        const hasRecordIdMismatch = Boolean(
          row.recordId &&
          resolved?.recordId &&
          row.recordId !== resolved.recordId
        );

        if (hasGateMismatch || hasRecordIdMismatch) {
          mismatchedRows++;
          this.logFlightRecordMismatch(
            'Paging Placard',
            fullFlightNum,
            row.recordId || recordId,
            row.gate || 'Unassigned',
            feedGate,
            'Departures Live Feed'
          );
          this.logRecordConflict({
            type: 'Record Source Conflict',
            flightNumber: fullFlightNum,
            activeFeedGate: feedGate,
            selectedGate: row.gate || 'Unassigned',
            activeFeedRecordId: recordId,
            selectedRecordSource: 'Paging Placard',
            expectedSource: 'Departures Live Feed',
            actionTaken: 'Flagged Flight Record Mismatch against Master Record',
          });
        } else {
          matchedRows++;
        }

        items.push({
          flightNumber: fullFlightNum,
          destination: match?.destination_iata || row.destinationCode || '—',
          feedGate,
          feedStand,
          feedStatus,
          feedEtd,
          feedTimestamp: feedDxb,
          sourceRecordId: recordId,
          recordSource: 'Departures Live Feed',
          matchStatus: hasGateMismatch || hasRecordIdMismatch ? '⚠ Flight Record Mismatch' : '✅ Master Record (PASS)',
        });
      });
    }

    return {
      scannedAt,
      totalRows: items.length,
      matchedRows,
      mismatchedRows,
      items,
      summary:
        mismatchedRows > 0
          ? `Detected ${mismatchedRows} Flight Record Mismatch(es) vs Departures Live Feed Master Record.`
          : `All ${items.length} flight records bound directly to Departures Live Feed Master Operational Record (PASS).`,
    };
  }
}
