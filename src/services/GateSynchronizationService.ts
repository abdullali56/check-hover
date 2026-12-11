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
} from '../utils/liveFlightsStore';
import {
  selectMasterDepartureRecord,
  resolveMasterFlightOperationalDetails,
} from '../utils/flightUtils';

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

  let date: Date;
  if (typeof raw === 'number') {
    date = new Date(raw);
  } else if (raw instanceof Date) {
    date = raw;
  } else {
    const rawStr = String(raw).trim();
    if (rawStr.endsWith('Z') || rawStr.includes('+') || (rawStr.includes('-') && rawStr.includes('T') && rawStr.lastIndexOf('-') > 10)) {
      date = new Date(rawStr);
    } else if (rawStr.includes('T')) {
      date = new Date(rawStr + 'Z');
    } else {
      date = new Date(rawStr);
    }
  }

  if (isNaN(date.getTime())) {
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

  public static clearGateSyncLogs(): void {}

  public static subscribe(_listener: () => void): () => void {
    return () => {};
  }

  public static getLiveGateForFlight(
    _flightNumberInput?: string,
    _airlineCodeInput = 'EK',
    _liveFlights?: DxbRawFlight[]
  ): string | undefined {
    return undefined;
  }

  public static synchronizeAllPlacardGates(_liveFlights?: DxbRawFlight[]): {
    updatedCount: number;
    lockedCount: number;
    syncedCount: number;
    staleCount: number;
  } {
    return { updatedCount: 0, lockedCount: 0, syncedCount: 0, staleCount: 0 };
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
