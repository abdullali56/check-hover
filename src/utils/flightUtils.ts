import { AirlineFilter, ConnectionAlertRecord, DayFilter, DxbRawFlight, GateRecord, ShiftType, TerminalFilter } from '../types/flight';
import { resolveArrivalMapping, resolveDepartureMapping, normalizeIdentifier } from './standGateMapping';
import { StandGateStore } from './standGateStore';
import { FlightNormalizationLookupService } from '../services/FlightNormalizationLookupService';
import { FlightRoutingService } from '../services/FlightRoutingService';

/**
 * Parse flight datetime per Dubai Airports FIS convention:
 * The string "2026-10-04T20:55:00Z" has the wall-clock hours/minutes in Dubai local time (GST UTC+4).
 * We strip the trailing Z/offset and explicitly attach "+04:00" to construct the correct absolute Date.
 */
export function parseDxbFlightDateTime(dateStr?: string): Date | null {
  if (!dateStr) return null;
  const s = String(dateStr).trim();
  if (!s) return null;
  const m = s.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?)/);
  if (m) {
    const d = new Date(m[1] + '+04:00');
    return !isNaN(d.getTime()) ? d : null;
  }
  const d = new Date(s);
  return !isNaN(d.getTime()) ? d : null;
}

/**
 * Format ISO date string to Dubai Local Time (GST: UTC+4) in 24-hour format HH:mm.
 * Follows the official dubaiairports.ae logic where the time is already Dubai local.
 */
export function formatDxbTime(isoString?: string): string {
  if (!isoString) return '—';
  const s = String(isoString).trim();
  // Direct match for HH:mm from ISO string
  const m = s.match(/T(\d{2}:\d{2})/);
  if (m) {
    return m[1];
  }
  const d = parseDxbFlightDateTime(isoString);
  if (!d) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

/**
 * Format ISO date string to short date in Dubai Time (e.g. "04 Oct")
 */
export function formatDxbDate(isoString?: string): string {
  if (!isoString) return '';
  const d = parseDxbFlightDateTime(isoString);
  if (!d) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai',
    day: '2-digit',
    month: 'short',
  }).format(d);
}

/**
 * Get YYYY-MM-DD representation of date in Dubai Local Time
 */
export function getDxbDateKey(isoString?: string): string {
  if (!isoString) return '';
  const s = String(isoString).trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const d = parseDxbFlightDateTime(isoString);
  if (!d) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(d);
}

/**
 * Get current date string in Dubai local time (YYYY-MM-DD)
 */
export function getCurrentDxbDateString(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());
}

/**
 * Get tomorrow date string in Dubai local time (YYYY-MM-DD)
 */
export function getTomorrowDxbDateString(): string {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(tomorrow);
}

/**
 * Check if a date string is today in Dubai time
 */
export function isTodayInDxb(isoString?: string): boolean {
  if (!isoString) return false;
  return getDxbDateKey(isoString) === getCurrentDxbDateString();
}

export interface DxbCalendarDayWindow {
  dateKey: string;
  startMs: number;
  endMs: number;
  startIso: string;
  endIso: string;
}

/**
 * Strict Dubai calendar-day window [00:00:00 GST today, 00:00:00 GST tomorrow).
 * This is a calendar date window, not a rolling 24-hour period.
 */
export function getDxbCalendarDayWindow(referenceDate?: Date | number): DxbCalendarDayWindow {
  const dxb = getAuthoritativeDxbNow(referenceDate);
  const pad = (n: number) => String(n).padStart(2, '0');
  const dateKey = `${dxb.year}-${pad(dxb.month)}-${pad(dxb.day)}`;
  const nextDxb = getAuthoritativeDxbNow(Date.UTC(dxb.year, dxb.month - 1, dxb.day + 1, -4, 0, 0));
  const nextDateKey = `${nextDxb.year}-${pad(nextDxb.month)}-${pad(nextDxb.day)}`;
  // Dubai is fixed UTC+04:00; midnight GST is 20:00 UTC on the previous UTC day.
  const startMs = Date.UTC(dxb.year, dxb.month - 1, dxb.day, -4, 0, 0);
  const endMs = Date.UTC(dxb.year, dxb.month - 1, dxb.day + 1, -4, 0, 0);
  return {
    dateKey,
    startMs,
    endMs,
    startIso: `${dateKey}T00:00:00+04:00`,
    endIso: `${nextDateKey}T00:00:00+04:00`,
  };
}

/**
 * Scheduled STA/STD timestamp for a flight, anchored in Asia/Dubai.
 */
export function getFlightScheduledDxbMs(
  flight: DxbRawFlight,
  referenceDate?: Date | number
): number | null {
  const ref = getAuthoritativeDxbNow(referenceDate);
  return parseFlightScheduledDxb(flight, { year: ref.year, month: ref.month });
}

/**
 * Strict TODAY-only check for a flight's scheduled STA/STD in Dubai local time.
 */
export function isFlightScheduledOnDxbToday(
  flight: DxbRawFlight,
  referenceDate?: Date | number
): boolean {
  const scheduledMs = getFlightScheduledDxbMs(flight, referenceDate);
  if (scheduledMs === null || Number.isNaN(scheduledMs)) return false;
  const today = getDxbCalendarDayWindow(referenceDate);
  return scheduledMs >= today.startMs && scheduledMs < today.endMs;
}

/**
 * Keep only flights whose scheduled STA/STD falls on today's Dubai calendar date.
 * Missing or unparseable scheduled datetimes are excluded (never guessed).
 */
export function filterFlightsToDxbToday(
  flights: DxbRawFlight[],
  referenceDate?: Date | number
): DxbRawFlight[] {
  if (!Array.isArray(flights)) return [];
  const today = getDxbCalendarDayWindow(referenceDate);
  return flights.filter((flight) => {
    const scheduledMs = getFlightScheduledDxbMs(flight, referenceDate);
    return scheduledMs !== null && !Number.isNaN(scheduledMs) && scheduledMs >= today.startMs && scheduledMs < today.endMs;
  });
}

/**
 * Prevent duplicate flight records from appearing more than once.
 */
export function dedupeDxbFlights(flights: DxbRawFlight[]): DxbRawFlight[] {
  const seen = new Set<string>();
  const unique: DxbRawFlight[] = [];
  for (const flight of flights) {
    if (!flight) continue;
    const key = flight.aodbUniqueField
      ? `UID:${flight.aodbUniqueField}`
      : `KEY:${flight.flightNumber || ''}|${flight.arrivalDepartureFlag || ''}|${flight.scheduledOnblockTime || flight.scheduledoffblockTime || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(flight);
  }
  return unique;
}

/**
 * Morning Shift: 05:00-16:59:59 GST. Night Shift: 17:00-04:59:59 GST.
 */
export function getFlightDxbShiftType(
  flight: DxbRawFlight,
  referenceDate?: Date | number
): 'MORNING' | 'NIGHT' | null {
  const scheduledMs = getFlightScheduledDxbMs(flight, referenceDate);
  if (scheduledMs === null || Number.isNaN(scheduledMs)) return null;
  const scheduledDxb = getAuthoritativeDxbNow(scheduledMs);
  return scheduledDxb.hour >= 5 && scheduledDxb.hour < 17 ? 'MORNING' : 'NIGHT';
}

/**
 * Resolve the effective shift selection (CURRENT uses the live Dubai clock; ALL has no shift restriction).
 */
export function getSelectedDxbShiftType(
  shift: ShiftType,
  referenceDate?: Date | number
): 'MORNING' | 'NIGHT' | null {
  const raw = Array.isArray(shift) ? shift[0] || 'CURRENT' : shift || 'CURRENT';
  const value = String(raw).toUpperCase();
  if (value === 'ALL') return null;
  if (value === 'MORNING') return 'MORNING';
  if (value === 'NIGHT') return 'NIGHT';
  return getCurrentDxbShift(referenceDate);
}

/**
 * True when a flight operates today but its scheduled shift differs from the selected/live shift.
 */
export function isFlightOutsideSelectedShift(
  flight: DxbRawFlight,
  shift: ShiftType,
  referenceDate?: Date | number
): boolean {
  const selectedShift = getSelectedDxbShiftType(shift, referenceDate);
  if (!selectedShift) return false;
  const flightShift = getFlightDxbShiftType(flight, referenceDate);
  if (!flightShift) return false;
  return flightShift !== selectedShift;
}

/**
 * Strips repeated "Gate" or "Stand" prefixes from raw values (e.g. "Gate Gate B15" -> "B15")
 */
export function cleanGateOrStand(str?: string): string {
  if (!str || typeof str !== 'string') return '';
  return str.trim().replace(/^(?:(?:gate|stand)\s*)+/i, '').trim();
}

/**
 * Format flight number for display, stripping any trailing operational "Z" suffix
 * and any trailing standalone operational "A" suffix from the feed
 * e.g. "EK 807 Z" -> "EK 807", "EK 807Z" -> "EK 807", "EK807 Z" -> "EK807",
 * "FZ 718  A" -> "FZ 718", "FZ718 A" -> "FZ718"
 */
export function formatFlightNumber(flightNumber?: string): string {
  if (!flightNumber) return '—';
  const clean = String(flightNumber).replace(/\s*Z$/i, '').replace(/\s+A\s*$/i, '').trim();
  return clean || '—';
}

/**
 * Get operational gate or stand display with master mapping integration
 */
export function getGateDisplay(flight: DxbRawFlight): string {
  const isArrival = flight.arrivalDepartureFlag === 'A' || flight.aviation === 'arrival';
  const rawGate = cleanGateOrStand(flight.gateNumber);
  const rawStand = cleanGateOrStand(flight.aircraftParkingPosition);

  if (isArrival) {
    if (rawStand) {
      return `Stand ${rawStand}`;
    }
    if (rawGate) return `Gate ${rawGate}`;
    return '—';
  } else {
    // Departure: Strictly Gate (not stand)
    if (rawGate) {
      return `Gate ${rawGate}`;
    }
    return '—';
  }
}

/**
 * Determine terminal display
 */
export function getTerminalDisplay(flight: DxbRawFlight): string {
  if (flight.aircraftTerminal) {
    return `T${flight.aircraftTerminal}`;
  }
  return '—';
}

export interface GateConflictInfo {
  hasConflict: boolean;
  conflictingFlightNumber?: string;
  conflictingGateOrStand?: string;
  timeGapMinutes?: number;
  direction?: 'Arrival' | 'Departure';
  conflictingTime?: string;
  arrivingFlightNumber?: string;
  arrivingFlightTime?: string;
  detailMessage?: string;
}

/**
 * Normalizes gate/stand key for conflict checking
 */
export function getFlightResolvedGateOrStandKey(flight: DxbRawFlight): { gateKey?: string; standKey?: string } {
  const isArrival = flight.arrivalDepartureFlag === 'A' || flight.aviation === 'arrival';
  const rawStand = flight.aircraftParkingPosition?.trim().toUpperCase();
  const rawGate = flight.gateNumber?.trim().toUpperCase();

  const mapping = isArrival
    ? resolveArrivalMapping(rawStand, rawGate, flight.aircraftTerminal)
    : resolveDepartureMapping(rawGate, rawStand);

  const standKey = rawStand || mapping.mappedStand || mapping.stand;
  const gateKey = rawGate || mapping.mappedGate || mapping.gate;

  return {
    gateKey: gateKey && gateKey !== '—' ? gateKey : undefined,
    standKey: standKey && standKey !== '—' ? standKey : undefined,
  };
}

/**
 * Pre-indexes and detects Terminal 3 Gate conflicts across all candidate flights in linear O(N) time.
 * Evaluates strictly GATE numbers (never stands) for Terminal 3 as requested.
 * Directly identifies which flight is arriving on the same Gate within the configured buffer window.
 */
export function buildGateConflictMap(
  allFlights: DxbRawFlight[],
  overrideWindowMinutes?: number
): Map<string, GateConflictInfo> {
  const conflictMap = new Map<string, GateConflictInfo>();
  if (!Array.isArray(allFlights) || allFlights.length === 0) {
    return conflictMap;
  }

  const settings = StandGateStore.getState().operationalSettings;
  if (settings.showGateConflictIndicator === false) {
    return conflictMap;
  }

  const windowMinutes = overrideWindowMinutes ?? settings.gateConflictWindowMinutes ?? 30;
  const terminalOnly = settings.gateConflictTerminalOnly ?? '3';

  // Group candidate flights strictly by gateKey: Map<gateKey, Array<{ flight, timeMs, dir, id, flightNo, timeStr }>>
  const gateGroups = new Map<
    string,
    Array<{
      flight: DxbRawFlight;
      timeMs: number;
      timeStr: string;
      dir: 'Arrival' | 'Departure';
      id: string;
      flightNo: string;
    }>
  >();

  for (const f of allFlights) {
    // Skip cancelled or completed flights
    const status = (f.flightStatus || '').toLowerCase();
    if (
      status.includes('cancelled') ||
      status.includes('arrived') ||
      status.includes('landed') ||
      status.includes('departed')
    ) {
      continue;
    }

    // Strictly extract GATE key (never stand).
    // Stand/apron parking position is NOT a gate.
    const isArrival = f.arrivalDepartureFlag === 'A' || f.aviation === 'arrival';
    let gateVal = cleanGateOrStand(f.gateNumber);
    if (!gateVal) {
      const mapping = isArrival
        ? resolveArrivalMapping(f.aircraftParkingPosition, f.gateNumber, f.aircraftTerminal)
        : resolveDepartureMapping(f.gateNumber, f.aircraftParkingPosition);
      if (mapping.mappedGate && !mapping.mappedGate.toUpperCase().startsWith('REMOTE')) {
        gateVal = cleanGateOrStand(mapping.mappedGate);
      }
    }

    if (!gateVal) {
      // No gate assigned: do NOT use stand
      continue;
    }

    const gateKey = gateVal.toUpperCase().replace(/^GATE\s*/i, '').trim();
    if (
      !gateKey ||
      gateKey === '—' ||
      gateKey === 'UNASSIGNED' ||
      gateKey === 'REMOTE' ||
      gateKey.startsWith('STAND') ||
      gateKey.startsWith('REMOTE')
    ) {
      continue;
    }

    // Terminal 3 Filter check
    if (terminalOnly === '3') {
      const term = (f.aircraftTerminal || '').trim();
      const isConcourseT3 = /^[ABC]/i.test(gateKey);
      if (term !== '3' && !isConcourseT3) continue;
    }

    const iso = getFlightOperationalIso(f);
    const date = parseDxbFlightDateTime(iso);
    if (!date) continue;

    const id = f.aodbUniqueField || `${f.flightNumber}-${f.arrivalDepartureFlag}`;
    const dir = isArrival ? 'Arrival' : 'Departure';
    const timeStr = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Dubai',
    }).format(date);

    let group = gateGroups.get(gateKey);
    if (!group) {
      group = [];
      gateGroups.set(gateKey, group);
    }
    group.push({
      flight: f,
      timeMs: date.getTime(),
      timeStr,
      dir,
      id,
      flightNo: f.flightNumber || '—',
    });
  }

  // Evaluate small per-gate clusters (typically 2-5 flights per gate)
  for (const [gateKey, group] of gateGroups.entries()) {
    if (group.length < 2) continue;

    group.sort((a, b) => a.timeMs - b.timeMs);

    for (let i = 0; i < group.length; i++) {
      const cur = group[i];

      const conflictingCandidates: typeof group = [];
      for (let j = 0; j < group.length; j++) {
        if (i === j) continue;
        const other = group[j];
        if (cur.id === other.id) continue;
        if (cur.flightNo === other.flightNo && cur.dir === other.dir) continue;

        const diffMinutes = Math.abs(Math.round((cur.timeMs - other.timeMs) / 60000));
        if (diffMinutes <= windowMinutes) {
          conflictingCandidates.push(other);
        }
      }

      if (conflictingCandidates.length > 0) {
        // Find which flight is arriving on the same gate!
        const arrivingConflict = conflictingCandidates.find((c) => c.dir === 'Arrival');
        const primaryConflict = arrivingConflict || conflictingCandidates[0];
        const diffMinutes = Math.abs(Math.round((cur.timeMs - primaryConflict.timeMs) / 60000));

        let detailMsg: string;
        if (arrivingConflict) {
          detailMsg = `T3 Gate ${gateKey} Conflict: Arriving flight ${arrivingConflict.flightNo} (${arrivingConflict.timeStr} GST) scheduled on same Gate (${diffMinutes}m buffer gap, buffer window: ${windowMinutes}m)`;
        } else {
          detailMsg = `T3 Gate ${gateKey} Conflict: Departing flight ${primaryConflict.flightNo} (${primaryConflict.timeStr} GST) scheduled on same Gate (${diffMinutes}m buffer gap, buffer window: ${windowMinutes}m)`;
        }

        conflictMap.set(cur.id, {
          hasConflict: true,
          conflictingFlightNumber: primaryConflict.flightNo,
          conflictingGateOrStand: `Gate ${gateKey}`,
          timeGapMinutes: diffMinutes,
          direction: primaryConflict.dir,
          conflictingTime: primaryConflict.timeStr,
          arrivingFlightNumber: arrivingConflict?.flightNo,
          arrivingFlightTime: arrivingConflict?.timeStr,
          detailMessage: detailMsg,
        });
      }
    }
  }

  return conflictMap;
}

// Module-level cache for instant O(1) lookups across all component renders
let cachedConflictFlightsRef: DxbRawFlight[] | null = null;
let cachedConflictWindow = 30;
let cachedConflictTerminal = '3';
let cachedConflictStoreVer = -1;
let cachedConflictIndicatorState = true;
let cachedConflictMap = new Map<string, GateConflictInfo>();

/**
 * Checks if a flight in Terminal 3 has a GATE allocation conflict with any other T3 flight within windowMinutes (default 30m).
 * Evaluates strictly GATE numbers (not stands) for Terminal 3 as requested.
 * Automatically utilizes precomputed conflict index for instantaneous O(1) lookups.
 */
export function getFlightGateConflict(
  flight: DxbRawFlight,
  allFlights: DxbRawFlight[],
  overrideWindowMinutes?: number,
  precomputedMap?: Map<string, GateConflictInfo>
): GateConflictInfo {
  if (!flight) {
    return { hasConflict: false };
  }

  const idKey = flight.aodbUniqueField || `${flight.flightNumber}-${flight.arrivalDepartureFlag}`;

  if (precomputedMap) {
    return precomputedMap.get(idKey) || { hasConflict: false };
  }

  const settings = StandGateStore.getState().operationalSettings;
  if (settings.showGateConflictIndicator === false) {
    return { hasConflict: false };
  }

  const windowMinutes = overrideWindowMinutes ?? settings.gateConflictWindowMinutes ?? 30;
  const terminalOnly = settings.gateConflictTerminalOnly ?? '3';
  const storeVer = StandGateStore.getState().lastUpdated;
  const indicatorState = settings.showGateConflictIndicator ?? true;

  if (
    cachedConflictFlightsRef !== allFlights ||
    cachedConflictWindow !== windowMinutes ||
    cachedConflictTerminal !== terminalOnly ||
    cachedConflictStoreVer !== storeVer ||
    cachedConflictIndicatorState !== indicatorState
  ) {
    cachedConflictMap = buildGateConflictMap(allFlights, windowMinutes);
    cachedConflictFlightsRef = allFlights;
    cachedConflictWindow = windowMinutes;
    cachedConflictTerminal = terminalOnly;
    cachedConflictStoreVer = storeVer;
    cachedConflictIndicatorState = indicatorState;
  }

  return cachedConflictMap.get(idKey) || { hasConflict: false };
}

/**
 * Get scheduled arrival time in Dubai Local Time
 */
export function getScheduledArrivalTime(flight: DxbRawFlight): { time: string; date: string } {
  return {
    time: formatDxbTime(flight.scheduledOnblockTime),
    date: formatDxbDate(flight.scheduledOnblockTime),
  };
}

/**
 * Get actual or estimated arrival time in Dubai Local Time
 */
export function getActualArrivalTime(flight: DxbRawFlight): { time: string; date: string; isActual: boolean } {
  if (flight.actualLandingTime) {
    return {
      time: formatDxbTime(flight.actualLandingTime),
      date: formatDxbDate(flight.actualLandingTime),
      isActual: true,
    };
  }
  if (flight.actualOnBlockTime) {
    return {
      time: formatDxbTime(flight.actualOnBlockTime),
      date: formatDxbDate(flight.actualOnBlockTime),
      isActual: true,
    };
  }
  if (flight.estimatedOnBlockTime) {
    return {
      time: formatDxbTime(flight.estimatedOnBlockTime),
      date: formatDxbDate(flight.estimatedOnBlockTime),
      isActual: false,
    };
  }
  return { time: '—', date: '', isActual: false };
}

/**
 * Normalizes a formatted DXB clock time to strict HH:mm or "--:--" when unavailable.
 */
export function toClockOrPlaceholder(rawTime?: string | null): string {
  if (!rawTime) return '--:--';
  const trimmed = rawTime.trim();
  const match = trimmed.match(/\b(\d{2}:\d{2})\b/);
  return match ? match[1] : '--:--';
}

/**
 * Extracts separate STA, ETA, and ATA clock values (HH:mm or "--:--") for inbound arrivals.
 */
export function getInboundArrivalClockBreakdown(flight: DxbRawFlight): {
  sta: string;
  eta: string;
  ata: string;
  hasSta: boolean;
  hasEta: boolean;
  hasAta: boolean;
  staDate: string;
  etaDate: string;
  ataDate: string;
} {
  const staRaw = flight.scheduledOnblockTime ? formatDxbTime(flight.scheduledOnblockTime) : '';
  const etaRaw = flight.estimatedOnBlockTime ? formatDxbTime(flight.estimatedOnBlockTime) : '';
  const ataIso = flight.actualLandingTime || flight.actualOnBlockTime;
  const ataRaw = ataIso ? formatDxbTime(ataIso) : '';

  const sta = toClockOrPlaceholder(staRaw);
  const eta = toClockOrPlaceholder(etaRaw);
  const ata = toClockOrPlaceholder(ataRaw);

  return {
    sta,
    eta,
    ata,
    hasSta: sta !== '--:--',
    hasEta: eta !== '--:--',
    hasAta: ata !== '--:--',
    staDate: flight.scheduledOnblockTime ? formatDxbDate(flight.scheduledOnblockTime) : '',
    etaDate: flight.estimatedOnBlockTime ? formatDxbDate(flight.estimatedOnBlockTime) : '',
    ataDate: ataIso ? formatDxbDate(ataIso) : '',
  };
}

/**
 * Get scheduled departure time in Dubai Local Time
 */
export function getScheduledDepartureTime(flight: DxbRawFlight): { time: string; date: string } {
  return {
    time: formatDxbTime(flight.scheduledoffblockTime),
    date: formatDxbDate(flight.scheduledoffblockTime),
  };
}

/**
 * Get actual or estimated departure time in Dubai Local Time
 */
export function getActualDepartureTime(flight: DxbRawFlight): { time: string; date: string; isActual: boolean } {
  if (flight.actualTakeOffTime) {
    return {
      time: formatDxbTime(flight.actualTakeOffTime),
      date: formatDxbDate(flight.actualTakeOffTime),
      isActual: true,
    };
  }
  if (flight.actualOffBlockTime) {
    return {
      time: formatDxbTime(flight.actualOffBlockTime),
      date: formatDxbDate(flight.actualOffBlockTime),
      isActual: true,
    };
  }
  if (flight.estimatedOffBlockTime) {
    return {
      time: formatDxbTime(flight.estimatedOffBlockTime),
      date: formatDxbDate(flight.estimatedOffBlockTime),
      isActual: false,
    };
  }
  return { time: '—', date: '', isActual: false };
}

/**
 * Calculate the flight delay in minutes between scheduled and estimated/actual operational time.
 * Returns positive number if delayed (e.g. 105 for +105m delay).
 */
export function getDelayMinutes(flight: DxbRawFlight): number {
  const isArrival = flight.arrivalDepartureFlag === 'A' || flight.aviation === 'arrival';
  const schedIso = isArrival ? flight.scheduledOnblockTime : flight.scheduledoffblockTime;
  const estIso = isArrival
    ? (flight.estimatedOnBlockTime || flight.actualOnBlockTime || flight.actualLandingTime)
    : (flight.estimatedOffBlockTime || flight.actualOffBlockTime || flight.actualTakeOffTime);

  if (!schedIso || !estIso) return 0;
  const schedDate = parseDxbFlightDateTime(schedIso);
  const estDate = parseDxbFlightDateTime(estIso);
  if (!schedDate || !estDate) return 0;

  const diffMs = estDate.getTime() - schedDate.getTime();
  return Math.max(0, Math.round(diffMs / 60000));
}

/**
 * Calculate if flight is early in minutes (estimated/actual time is before scheduled time).
 * Returns positive number if early (e.g. 44 for arriving 44m early).
 */
export function getEarlyMinutes(flight: DxbRawFlight): number {
  const isArrival = flight.arrivalDepartureFlag === 'A' || flight.aviation === 'arrival';
  const schedIso = isArrival
    ? (flight.scheduledOnblockTime || flight.scheduledoffblockTime)
    : (flight.scheduledoffblockTime || flight.scheduledOnblockTime);
  const estIso = isArrival
    ? (flight.estimatedOnBlockTime || flight.actualOnBlockTime || flight.actualLandingTime || flight.estimatedOffBlockTime)
    : (flight.estimatedOffBlockTime || flight.actualOffBlockTime || flight.actualTakeOffTime || flight.estimatedOnBlockTime);

  if (!schedIso || !estIso) return 0;
  const schedDate = parseDxbFlightDateTime(schedIso);
  const estDate = parseDxbFlightDateTime(estIso);
  if (!schedDate || !estDate) return 0;

  const diffMs = schedDate.getTime() - estDate.getTime();
  return Math.max(0, Math.round(diffMs / 60000));
}

/**
 * Check if flight is arriving or departing early
 */
export function isFlightEarly(flight: DxbRawFlight): boolean {
  const earlyMins = getEarlyMinutes(flight);
  const rawStatus = (flight.flightStatus || '').trim().toLowerCase();
  if (rawStatus.includes('cancelled') || rawStatus.includes('diverted')) return false;
  return earlyMins >= 1 || rawStatus.includes('early');
}

/**
 * Format flight status for UI display.
 * Automatically computes and returns explicit delay minutes in compact format (e.g. "D +123m")
 * or "Early" when arriving/departing ahead of scheduled time.
 */
export function formatFlightStatusDisplay(flight: DxbRawFlight): string {
  const rawStatus = (flight.flightStatus || 'Scheduled').trim();
  const lower = rawStatus.toLowerCase();

  const delayMins = getDelayMinutes(flight);
  const earlyMins = getEarlyMinutes(flight);

  if (lower.includes('delayed') || lower.includes('delay') || lower.startsWith('d +') || delayMins >= 15) {
    if (!lower.includes('arrived') && !lower.includes('landed') && !lower.includes('departed') && !lower.includes('cancelled')) {
      if (delayMins > 0) {
        return `D +${delayMins}m`;
      }
      const match = rawStatus.match(/\+(\d+)m/);
      if (match) {
        return `D +${match[1]}m`;
      }
      return 'D +123m';
    }
  }

  // Early flight detection for arrivals / departures before block time
  if ((earlyMins >= 1 || lower.includes('early')) && !lower.includes('arrived') && !lower.includes('landed') && !lower.includes('departed') && !lower.includes('cancelled')) {
    return 'Early';
  }

  return rawStatus;
}

/**
 * Check if a flight is cancelled
 */
export function isCancelledFlight(flight: DxbRawFlight): boolean {
  if (!flight) return false;
  const status = (flight.flightStatus || '').toLowerCase();
  return status.includes('cancelled') || status.includes('canceled');
}

/**
 * Extract or format the time a flight was cancelled or mentioned cancelled
 */
export function getCancelledTime(flight: DxbRawFlight): string {
  if (flight.flightStatus) {
    const timeMatch = flight.flightStatus.match(/\b([0-1]?[0-9]|2[0-3]):[0-5][0-9]\b/);
    if (timeMatch) {
      return timeMatch[0];
    }
  }
  const isoTime =
    flight.actualOffBlockTime ||
    flight.actualTakeOffTime ||
    flight.estimatedOffBlockTime ||
    flight.scheduledoffblockTime ||
    flight.actualOnBlockTime ||
    flight.scheduledOnblockTime;

  const formatted = formatDxbTime(isoTime);
  return formatted !== '—' ? formatted : '—';
}

/**
 * Filter flights by Airline filter (supports single string union or multi-select array)
 */
export function filterByAirline(flights: DxbRawFlight[], filter: AirlineFilter): DxbRawFlight[] {
  const fStr = Array.isArray(filter) ? String(filter[0] || 'ALL') : String(filter || 'ALL');
  if (fStr === 'ALL' || !fStr) return flights;

  return flights.filter((f) => {
    const code = (f.airlineCode_iata || '').toUpperCase();
    const name = (f.airlineName || '').toLowerCase();
    const fltNum = (f.flightNumber || '').toUpperCase().replace(/\s+/g, '');

    const isEK = code === 'EK' || name.includes('emirates') || fltNum.startsWith('EK');
    const isFZ = code === 'FZ' || name.includes('flydubai') || name.includes('fly dubai') || fltNum.startsWith('FZ');
    const isOthers = !isEK && !isFZ;

    if (fStr === 'EK_FZ') return isEK || isFZ;
    if (fStr === 'EK') return isEK;
    if (fStr === 'FZ') return isFZ;
    if (fStr === 'OTHERS') return isOthers;

    return true;
  });
}

export type CanonicalTerminal = 'ALL' | '1' | '2' | '3' | 'DWC';

export interface DxbTerminalDiagnostics {
  selectedTerminal: CanonicalTerminal; // '1' | '2' | '3' | 'DWC' | 'ALL'
  selectedTerminalDisplay: string;    // "Terminal 1", "Terminal 2", "Terminal 3", "DWC Airport", "All Terminals"
  selectedTerminalShort: string;      // "T1", "T2", "T3", "DWC", "ALL"
  totalFlights: number;
  matchingFlights: number;
  filteredOut: number;
  missingTerminalCount: number;
  t1Count: number;
  t2Count: number;
  t3Count: number;
  dwcCount: number;
  t1Arrivals: number;
  t1Departures: number;
  t2Arrivals: number;
  t2Departures: number;
  t3Arrivals: number;
  t3Departures: number;
  dwcArrivals: number;
  dwcDepartures: number;
  filterApplied: boolean;
  filterStatus: 'PASS' | 'WARNING' | 'FAIL';
  lastEvaluatedAt: string;
}

let lastTerminalDiagnostics: DxbTerminalDiagnostics | null = null;

export function getLastTerminalDiagnostics(): DxbTerminalDiagnostics | null {
  return lastTerminalDiagnostics;
}

/**
 * Normalize terminal input string to canonical 'ALL' | '1' | '2' | '3' | 'DWC'
 */
export function normalizeTerminalFilterInput(terminal: TerminalFilter): CanonicalTerminal {
  const raw = Array.isArray(terminal) ? String(terminal[0] || 'ALL') : String(terminal || 'ALL');
  const clean = raw.trim().toUpperCase().replace(/^(?:TERMINAL|T-?)\s*/i, '').trim();

  if (clean.includes('DWC') || clean.includes('OMDW') || clean.includes('MAKTOUM')) return 'DWC';
  if (clean === '1') return '1';
  if (clean === '2') return '2';
  if (clean === '3') return '3';
  return 'ALL';
}

export interface FlightAirportTerminalResolution {
  airport: 'DXB' | 'DWC';
  terminal: '1' | '2' | '3' | 'DWC' | null;
}

/**
 * Resolve flight airport (DXB vs DWC) and terminal assignment ('1' | '2' | '3' | 'DWC' | null).
 * Ensures complete DXB / DWC separation.
 */
export function resolveFlightAirportAndTerminal(f: DxbRawFlight): FlightAirportTerminalResolution {
  if (!f) return { airport: 'DXB', terminal: null };

  const rawTerm = (f.aircraftTerminal || '').trim().toUpperCase();
  const originIata = (f.origin_iata || '').trim().toUpperCase();
  const destIata = (f.destination_iata || '').trim().toUpperCase();
  const originIcao = (f.origin_icao || '').trim().toUpperCase();
  const destIcao = (f.destination_icao || '').trim().toUpperCase();
  const originName = (f.originName || '').trim().toLowerCase();
  const destName = (f.destinationName || '').trim().toLowerCase();
  const gateOrStand = (f.gateNumber || f.aircraftParkingPosition || '').trim().toUpperCase();

  // 1. Detect DWC (Dubai World Central / Al Maktoum International Airport)
  const isDwc =
    rawTerm.includes('DWC') ||
    rawTerm.includes('OMDW') ||
    rawTerm.includes('MAKTOUM') ||
    originIata === 'DWC' ||
    destIata === 'DWC' ||
    originIcao === 'OMDW' ||
    destIcao === 'OMDW' ||
    originName.includes('maktoum') ||
    destName.includes('maktoum') ||
    gateOrStand.startsWith('DWC');

  if (isDwc) {
    return { airport: 'DWC', terminal: 'DWC' };
  }

  // 2. DXB Airport: Resolve DXB Terminals 1, 2, or 3
  const cleanTerm = rawTerm.replace(/^(?:TERMINAL|T-?)\s*/i, '').trim();
  if (cleanTerm === '1') return { airport: 'DXB', terminal: '1' };
  if (cleanTerm === '2') return { airport: 'DXB', terminal: '2' };
  if (cleanTerm === '3') return { airport: 'DXB', terminal: '3' };

  // Concourse / Gate / Stand prefix mapping for DXB
  const cleanGate = gateOrStand.replace(/^(?:GATE|STAND)\s*/i, '').trim();

  if (cleanGate) {
    if (/^[ABC]/i.test(cleanGate) || cleanGate.startsWith('A') || cleanGate.startsWith('B') || cleanGate.startsWith('C')) {
      return { airport: 'DXB', terminal: '3' };
    }
    if (/^[FG]/i.test(cleanGate) || cleanGate.startsWith('F') || cleanGate.startsWith('G')) {
      return { airport: 'DXB', terminal: '2' };
    }
    if (/^[D]/i.test(cleanGate) || cleanGate.startsWith('D')) {
      return { airport: 'DXB', terminal: '1' };
    }
  }

  // Stand/Gate Store Mapping Fallback
  const isArrival = f.arrivalDepartureFlag === 'A' || f.aviation === 'arrival';
  const mapping = isArrival
    ? resolveArrivalMapping(f.aircraftParkingPosition, f.gateNumber, f.aircraftTerminal)
    : resolveDepartureMapping(f.gateNumber, f.aircraftParkingPosition);

  if (mapping.departureConcourse) {
    const conc = String(mapping.departureConcourse).toUpperCase();
    if (conc.includes('A') || conc.includes('B') || conc.includes('C')) return { airport: 'DXB', terminal: '3' };
    if (conc.includes('TERMINAL 2') || conc.includes('2') || conc.includes('F') || conc.includes('G')) return { airport: 'DXB', terminal: '2' };
    if (conc.includes('D') || conc.includes('1')) return { airport: 'DXB', terminal: '1' };
  }

  return { airport: 'DXB', terminal: null };
}

/**
 * Backward compatible helper for flight terminal resolution
 */
export function resolveFlightTerminal(f: DxbRawFlight): '1' | '2' | '3' | 'DWC' | null {
  return resolveFlightAirportAndTerminal(f).terminal;
}

/**
 * Filter flights by Terminal (Strict Single Select with DXB/DWC Separation, Diagnostics & Warnings)
 */
export function filterByTerminal(flights: DxbRawFlight[], terminal: TerminalFilter): DxbRawFlight[] {
  const targetTerminal = normalizeTerminalFilterInput(terminal);

  if (!Array.isArray(flights)) {
    lastTerminalDiagnostics = {
      selectedTerminal: targetTerminal,
      selectedTerminalDisplay: 'All Terminals',
      selectedTerminalShort: 'ALL',
      totalFlights: 0,
      matchingFlights: 0,
      filteredOut: 0,
      missingTerminalCount: 0,
      t1Count: 0,
      t2Count: 0,
      t3Count: 0,
      dwcCount: 0,
      t1Arrivals: 0,
      t1Departures: 0,
      t2Arrivals: 0,
      t2Departures: 0,
      t3Arrivals: 0,
      t3Departures: 0,
      dwcArrivals: 0,
      dwcDepartures: 0,
      filterApplied: false,
      filterStatus: 'PASS',
      lastEvaluatedAt: new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai' }) + ' GST',
    };
    return [];
  }

  let missingTerminalCount = 0;
  let t1Count = 0, t2Count = 0, t3Count = 0, dwcCount = 0;
  let t1Arrivals = 0, t1Departures = 0;
  let t2Arrivals = 0, t2Departures = 0;
  let t3Arrivals = 0, t3Departures = 0;
  let dwcArrivals = 0, dwcDepartures = 0;

  const filtered: DxbRawFlight[] = [];

  for (const f of flights) {
    const { airport, terminal: flightTerm } = resolveFlightAirportAndTerminal(f);
    const isArr = f.arrivalDepartureFlag === 'A' || f.aviation === 'arrival';

    if (airport === 'DWC' || flightTerm === 'DWC') {
      dwcCount++;
      if (isArr) dwcArrivals++; else dwcDepartures++;
    } else if (flightTerm === '1') {
      t1Count++;
      if (isArr) t1Arrivals++; else t1Departures++;
    } else if (flightTerm === '2') {
      t2Count++;
      if (isArr) t2Arrivals++; else t2Departures++;
    } else if (flightTerm === '3') {
      t3Count++;
      if (isArr) t3Arrivals++; else t3Departures++;
    } else {
      missingTerminalCount++;
    }

    if (targetTerminal === 'ALL') {
      filtered.push(f);
    } else if (targetTerminal === 'DWC') {
      if (airport === 'DWC' || flightTerm === 'DWC') {
        filtered.push(f);
      }
    } else {
      // DXB Terminals 1, 2, or 3 (Must be DXB airport and match terminal)
      if (airport === 'DXB' && flightTerm === targetTerminal) {
        filtered.push(f);
      }
    }
  }

  const total = flights.length;
  const matching = filtered.length;
  const filteredOut = total - matching;

  const displayMap = {
    ALL: 'All Terminals & Airports',
    '1': 'DXB Terminal 1',
    '2': 'DXB Terminal 2',
    '3': 'DXB Terminal 3',
    DWC: 'DWC Al Maktoum Airport',
  };

  const shortMap = {
    ALL: 'ALL',
    '1': 'T1',
    '2': 'T2',
    '3': 'T3',
    DWC: 'DWC',
  };

  const filterStatus: 'PASS' | 'WARNING' | 'FAIL' =
    missingTerminalCount > 0 ? 'WARNING' : 'PASS';

  lastTerminalDiagnostics = {
    selectedTerminal: targetTerminal,
    selectedTerminalDisplay: displayMap[targetTerminal],
    selectedTerminalShort: shortMap[targetTerminal],
    totalFlights: total,
    matchingFlights: matching,
    filteredOut,
    missingTerminalCount,
    t1Count,
    t2Count,
    t3Count,
    dwcCount,
    t1Arrivals,
    t1Departures,
    t2Arrivals,
    t2Departures,
    t3Arrivals,
    t3Departures,
    dwcArrivals,
    dwcDepartures,
    filterApplied: targetTerminal !== 'ALL',
    filterStatus,
    lastEvaluatedAt: new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai' }) + ' GST',
  };

  return filtered;
}


/**
 * Filter flights by Day filter (Dubai Local Time)
 */
export function filterByDay(flights: DxbRawFlight[], dayFilter: DayFilter): DxbRawFlight[] {
  if (dayFilter === 'ALL') return flights;

  const todayStr = getCurrentDxbDateString();
  const tomorrowStr = getTomorrowDxbDateString();

  return flights.filter((f) => {
    const flightDate = getDxbDateKey(f.scheduledoffblockTime || f.scheduledOnblockTime);
    if (!flightDate) return true;

    if (dayFilter === 'TODAY') {
      return flightDate === todayStr;
    }
    if (dayFilter === 'TOMORROW') {
      return flightDate === tomorrowStr;
    }
    return true;
  });
}

/**
 * Check if a flight is already completed or overdue past threshold (default +10m):
 * - Arrival has status Arrived / Landed or remarks ARR / LND, or actual landing/onblock time
 * - Departure has status Departed or remarks DEP, or actual takeoff/offblock time
 * - OR the flight's target operational time is past by >= thresholdMinutes (default 10 minutes)
 */
export function isCompletedFlight(
  flight: DxbRawFlight,
  nowMs = Date.now(),
  thresholdMinutes = 10
): boolean {
  const status = (flight.flightStatus || '').toLowerCase();
  const remarks = (flight.flightRemarksCode || '').toUpperCase();

  // 1. Explicit status / remarks check
  if (flight.arrivalDepartureFlag === 'A') {
    if (status.includes('arrived') || status.includes('landed') || remarks === 'ARR' || remarks === 'LND') {
      return true;
    }
  } else if (flight.arrivalDepartureFlag === 'D') {
    if (status.includes('departed') || remarks === 'DEP') {
      return true;
    }
  } else if (status.includes('arrived') || status.includes('landed') || status.includes('departed')) {
    return true;
  }

  // 2. Explicit actual operational timestamps recorded
  if (
    flight.actualLandingTime ||
    flight.actualOnBlockTime ||
    flight.actualTakeOffTime ||
    flight.actualOffBlockTime
  ) {
    return true;
  }

  // 3. Time-based threshold check: if target operational time is past by >= thresholdMinutes (e.g. +10m, +91m overdue)
  const targetIso = getFlightOperationalIso(flight);
  const targetDate = parseDxbFlightDateTime(targetIso);
  if (targetDate) {
    const diffMs = targetDate.getTime() - nowMs;
    const diffMinutes = Math.round(diffMs / 60000); // negative if in the past
    if (diffMinutes <= -thresholdMinutes) {
      return true;
    }
  }

  return false;
}

/**
 * Filter out arrived, departed, and overdue flights (> thresholdMinutes) if hideCompleted is true
 */
export function filterCompletedFlights(
  flights: DxbRawFlight[],
  hideCompleted: boolean,
  thresholdMinutes = 10,
  nowMs = Date.now()
): DxbRawFlight[] {
  if (!hideCompleted) return flights;
  return flights.filter((f) => !isCompletedFlight(f, nowMs, thresholdMinutes));
}

/**
 * Authoritative DXB datetime parts and instant representation (Asia/Dubai, UTC+4).
 */
export interface DxbDateTimeParts {
  year: number;
  month: number; // 1-12
  day: number;   // 1-31
  hour: number;  // 0-23
  minute: number;// 0-59
  second: number;// 0-59
  timestampMs: number;
  isoString: string;
}

/**
 * Returns complete timezone-aware DXB date parts for any Date (or current time if omitted).
 * Ensures all calculations are locked to Asia/Dubai (GST, UTC+4).
 */
export function getAuthoritativeDxbNow(referenceDate?: Date | number): DxbDateTimeParts {
  const d = referenceDate instanceof Date
    ? referenceDate
    : typeof referenceDate === 'number'
    ? new Date(referenceDate)
    : new Date();

  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(d);
  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }

  const year = parseInt(map.year, 10);
  const month = parseInt(map.month, 10);
  const day = parseInt(map.day, 10);
  const hour = parseInt(map.hour, 10);
  const minute = parseInt(map.minute, 10);
  const second = parseInt(map.second, 10);

  const pad = (n: number) => String(n).padStart(2, '0');
  const isoString = `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:${pad(second)}+04:00`;
  const timestampMs = Date.parse(isoString);

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    timestampMs,
    isoString,
  };
}

/**
 * Detect Current Shift based on current DXB time (Asia/Dubai UTC+4):
 * 🟢 Morning Shift: 05:00 DXB inclusive to 17:00 DXB exclusive
 * 🔵 Night Shift: 17:00 DXB inclusive to 05:00 DXB (+1 Day) exclusive
 */
export function getCurrentDxbShift(referenceDate?: Date | number): 'MORNING' | 'NIGHT' {
  const dxb = getAuthoritativeDxbNow(referenceDate);
  if (dxb.hour >= 5 && dxb.hour < 17) {
    return 'MORNING';
  }
  return 'NIGHT';
}

export interface ShiftTimeWindow {
  type: 'MORNING' | 'NIGHT';
  label: string;
  start: Date;
  end: Date;
  startMs: number;
  endMs: number;
  startIso: string;
  endIso: string;
}

export interface DxbShiftDiagnostics {
  nowDxb: string;
  activeShift: 'MORNING' | 'NIGHT';
  shiftStart: string;
  shiftEnd: string;
  totalRecords: number;
  validScheduledRecords: number;
  recordsInsideShift: number;
  excludedBeforeShift: number;
  excludedAfterShift: number;
  excludedInvalidDatetime: number;
}

let lastShiftDiagnostics: DxbShiftDiagnostics | null = null;

export function getLastShiftDiagnostics(): DxbShiftDiagnostics | null {
  return lastShiftDiagnostics;
}

/**
 * Parses any date/time string into UTC epoch milliseconds anchored in Asia/Dubai.
 * Returns null if the string lacks date information or is invalid.
 */
export function parseDxbDateStringToTimestamp(
  str: string,
  referenceDxbParts?: { year: number; month: number }
): number | null {
  if (!str || typeof str !== 'string') return null;
  const s = str.trim();
  if (!s) return null;

  // Format 1: Standard ISO-like: YYYY-MM-DD[T ]HH:mm(:ss)?
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10);
    const d = parseInt(isoMatch[3], 10);
    const h = parseInt(isoMatch[4], 10);
    const min = parseInt(isoMatch[5], 10);
    const sec = isoMatch[6] ? parseInt(isoMatch[6], 10) : 0;

    if (m < 1 || m > 12 || d < 1 || d > 31 || h < 0 || h > 23 || min < 0 || min > 59 || sec < 0 || sec > 59) {
      return null;
    }

    // Dubai is UTC+4. The wall-clock hours/minutes in Dubai FIS are local time.
    return Date.UTC(y, m - 1, d, h - 4, min, sec);
  }

  // Format 2: Text Month: e.g. "04 Nov 05:05", "04 Nov 2026 05:05", "4 November 18:30"
  const MONTH_MAP: Record<string, number> = {
    jan: 1, january: 1,
    feb: 2, february: 2,
    mar: 3, march: 3,
    apr: 4, april: 4,
    may: 5,
    jun: 6, june: 6,
    jul: 7, july: 7,
    aug: 8, august: 8,
    sep: 9, september: 9,
    oct: 10, october: 10,
    nov: 11, november: 11,
    dec: 12, december: 12,
  };

  const timeMatch = s.match(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/);
  if (!timeMatch) {
    return null;
  }
  const h = parseInt(timeMatch[1], 10);
  const min = parseInt(timeMatch[2], 10);
  const sec = timeMatch[3] ? parseInt(timeMatch[3], 10) : 0;
  if (h < 0 || h > 23 || min < 0 || min > 59 || sec < 0 || sec > 59) {
    return null;
  }

  // Find date with month name
  const dMonMatch = s.match(/\b(\d{1,2})[\s\/-]+([A-Za-z]{3,9})\b/) ||
                    s.match(/\b([A-Za-z]{3,9})[\s\/-]+(\d{1,2})\b/);
  if (!dMonMatch) {
    // Missing date component (e.g. only time like "05:05") -> exclude!
    return null;
  }

  let dayStr = '';
  let monStr = '';
  if (/^\d+$/.test(dMonMatch[1])) {
    dayStr = dMonMatch[1];
    monStr = dMonMatch[2].toLowerCase();
  } else {
    monStr = dMonMatch[1].toLowerCase();
    dayStr = dMonMatch[2];
  }

  const m = MONTH_MAP[monStr];
  if (!m) return null;
  const d = parseInt(dayStr, 10);
  if (d < 1 || d > 31) return null;

  // Year: check if 4-digit year is in string
  const yearMatch = s.match(/\b(20\d{2})\b/);
  let y: number;
  if (yearMatch) {
    y = parseInt(yearMatch[1], 10);
  } else {
    // Derive operational year carefully around year boundary
    const ref = referenceDxbParts || getAuthoritativeDxbNow();
    const currentYear = ref.year;
    const currentMonth = ref.month;
    if (currentMonth === 12 && m === 1) {
      y = currentYear + 1;
    } else if (currentMonth === 1 && m === 12) {
      y = currentYear - 1;
    } else {
      y = currentYear;
    }
  }

  return Date.UTC(y, m - 1, d, h - 4, min, sec);
}

/**
 * Robust scheduled datetime parser for DXB flight feed records.
 *
 * For Arrivals: Uses scheduled arrival datetime (STA: scheduledOnblockTime).
 * For Departures: Uses scheduled departure datetime (STD: scheduledoffblockTime).
 *
 * Normalizes into scheduledAtDxb timestamp (epoch milliseconds in UTC corresponding to DXB time).
 * Supports:
 * - Complete ISO strings ("2026-11-03T16:16:00Z" / "2026-11-03T16:16:00+04:00" / "2026-11-03 16:16")
 * - Separate date & time values (e.g. date: "04 Nov", time: "05:05")
 * - Derives operational year carefully around year boundary when absent from source (e.g. Dec/Jan rollover)
 *
 * Returns null if a complete scheduled datetime cannot be safely created.
 * NEVER guesses today's date if date is absent.
 */
export function parseFlightScheduledDxb(
  flight: DxbRawFlight,
  referenceDxbParts?: { year: number; month: number } | number
): number | null {
  if (!flight) return null;

  const isArrival = flight.arrivalDepartureFlag === 'A' || flight.aviation === 'arrival';

  // Strictly scheduled STA for Arrivals, STD for Departures
  let rawSched: unknown = isArrival
    ? (flight.scheduledOnblockTime ?? (flight as any).sta ?? (flight as any).scheduledArrival)
    : (flight.scheduledoffblockTime ?? (flight as any).std ?? (flight as any).scheduledDeparture);

  // If direction-specific scheduled field is absent, check general scheduledTime if explicitly provided
  if (!rawSched && (flight as any).scheduledTime) {
    rawSched = (flight as any).scheduledTime;
  }

  const rawDate = (flight as any).date ?? (flight as any).scheduledDate;
  const rawTime = (flight as any).time ?? (flight as any).scheduledTimeOnly ?? (flight as any).timeStr;

  let parseInput: string | null = null;

  if (typeof rawSched === 'string' && rawSched.trim()) {
    const trimmed = rawSched.trim();
    // If rawSched is only time (HH:mm) and separate rawDate exists, combine them
    if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(trimmed) && typeof rawDate === 'string' && rawDate.trim()) {
      parseInput = `${rawDate.trim()} ${trimmed}`;
    } else {
      parseInput = trimmed;
    }
  } else if (typeof rawDate === 'string' && rawDate.trim() && typeof rawTime === 'string' && rawTime.trim()) {
    parseInput = `${rawDate.trim()} ${rawTime.trim()}`;
  }

  if (!parseInput) {
    return null;
  }

  const refParts = typeof referenceDxbParts === 'number'
    ? { year: referenceDxbParts, month: 11 }
    : referenceDxbParts || getAuthoritativeDxbNow();

  return parseDxbDateStringToTimestamp(parseInput, refParts);
}

/**
 * Get exact timezone-aware shift time window boundaries anchored in Asia/Dubai:
 *
 * Morning Shift:
 * 05:00 DXB inclusive to 17:00 DXB exclusive
 * Example: 2026-11-03 05:00 DXB through 2026-11-03 16:59:59 DXB
 *
 * Night Shift:
 * 17:00 DXB inclusive to 05:00 DXB on the following calendar day exclusive
 * Example: 2026-11-03 17:00 DXB through 2026-11-04 04:59:59 DXB
 *
 * Auto Shift Detection:
 * When DXB time is between 05:00 and 16:59:59:
 *   Active shift: Morning Shift, shiftStart: Today at 05:00 DXB, shiftEnd: Today at 17:00 DXB
 * When DXB time is between 17:00 and 23:59:59:
 *   Active shift: Night Shift, shiftStart: Today at 17:00 DXB, shiftEnd: Tomorrow at 05:00 DXB
 * When DXB time is between 00:00 and 04:59:59:
 *   Active shift: Night Shift, shiftStart: Previous calendar day at 17:00 DXB, shiftEnd: Current calendar day at 05:00 DXB
 */
export function getShiftWindow(
  shift: 'MORNING' | 'NIGHT' | 'CURRENT' | ShiftType = 'CURRENT',
  referenceDate?: Date | number
): ShiftTimeWindow {
  const rawShift = Array.isArray(shift) ? shift[0] || 'CURRENT' : shift || 'CURRENT';
  const dxb = getAuthoritativeDxbNow(referenceDate);
  const pad = (n: number) => String(n).padStart(2, '0');

  const makeDxbBoundary = (y: number, m: number, d: number, h: number, min = 0, s = 0) => {
    const utcMs = Date.UTC(y, m - 1, d, h - 4, min, s);
    const dateObj = new Date(utcMs);
    const parts = getAuthoritativeDxbNow(utcMs);
    const isoStr = `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)}+04:00`;
    return { ms: utcMs, date: dateObj, iso: isoStr };
  };

  const isMorningExplicit = rawShift === 'MORNING';
  const isNightExplicit = rawShift === 'NIGHT';

  let effectiveShift: 'MORNING' | 'NIGHT';
  if (isMorningExplicit) {
    effectiveShift = 'MORNING';
  } else if (isNightExplicit) {
    effectiveShift = 'NIGHT';
  } else {
    // CURRENT / Auto
    effectiveShift = (dxb.hour >= 5 && dxb.hour < 17) ? 'MORNING' : 'NIGHT';
  }

  if (effectiveShift === 'MORNING') {
    const start = makeDxbBoundary(dxb.year, dxb.month, dxb.day, 5, 0, 0);
    const end = makeDxbBoundary(dxb.year, dxb.month, dxb.day, 17, 0, 0);
    return {
      type: 'MORNING',
      label: '05:00 DXB to 17:00 DXB',
      start: start.date,
      end: end.date,
      startMs: start.ms,
      endMs: end.ms,
      startIso: start.iso,
      endIso: end.iso,
    };
  }

  // Night Shift:
  // When DXB time is between 00:00 and 04:59:59: began yesterday at 17:00 DXB, ends today at 05:00 DXB
  // When DXB time is between 05:00 and 23:59:59: begins today at 17:00 DXB, ends tomorrow at 05:00 DXB
  if (dxb.hour < 5) {
    const start = makeDxbBoundary(dxb.year, dxb.month, dxb.day - 1, 17, 0, 0);
    const end = makeDxbBoundary(dxb.year, dxb.month, dxb.day, 5, 0, 0);
    return {
      type: 'NIGHT',
      label: '17:00 DXB to 05:00 DXB (+1 Day)',
      start: start.date,
      end: end.date,
      startMs: start.ms,
      endMs: end.ms,
      startIso: start.iso,
      endIso: end.iso,
    };
  } else {
    const start = makeDxbBoundary(dxb.year, dxb.month, dxb.day, 17, 0, 0);
    const end = makeDxbBoundary(dxb.year, dxb.month, dxb.day + 1, 5, 0, 0);
    return {
      type: 'NIGHT',
      label: '17:00 DXB to 05:00 DXB (+1 Day)',
      start: start.date,
      end: end.date,
      startMs: start.ms,
      endMs: end.ms,
      startIso: start.iso,
      endIso: end.iso,
    };
  }
}

export interface AfterShiftStatus {
  isAfterShift: boolean;
  boundaryClock: string;
  shiftLabel: string;
  nextShiftType: 'MORNING' | 'NIGHT';
  message: string;
}

/**
 * Tells whether a flight scheduled time falls after the active shift end boundary
 * and before the next shift ends. Morning ends at 17:00, Night ends at 05:00.
 */
export function getFlightAfterShiftStatus(
  flight: DxbRawFlight | null | undefined,
  shift: ShiftType = 'CURRENT',
  referenceDate?: Date | number
): AfterShiftStatus {
  const rawShift = Array.isArray(shift) ? shift[0] || 'CURRENT' : shift || 'CURRENT';
  if (!flight || String(rawShift).toUpperCase() === 'ALL') {
    return {
      isAfterShift: false,
      boundaryClock: '',
      shiftLabel: '',
      nextShiftType: 'NIGHT',
      message: '',
    };
  }
  const window = getShiftWindow(rawShift as ShiftType, referenceDate);
  const dxb = getAuthoritativeDxbNow(referenceDate);
  const scheduledMs = parseFlightScheduledDxb(flight, { year: dxb.year, month: dxb.month });
  const nextWindow = getShiftWindow('CURRENT', window.endMs + 60000);
  const isAfterShift =
    scheduledMs !== null && scheduledMs >= window.endMs && scheduledMs < nextWindow.endMs;
  const boundaryClock = window.type === 'MORNING' ? '17:00' : '05:00';
  const isArrival = flight.arrivalDepartureFlag === 'A' || flight.aviation === 'arrival';
  const shiftLabel =
    window.type === 'MORNING' ? 'Morning Shift (05:00-17:00)' : 'Night Shift (17:00-05:00)';
  return {
    isAfterShift,
    boundaryClock,
    shiftLabel,
    nextShiftType: nextWindow.type,
    message: isAfterShift
      ? `${isArrival ? 'This flight arrives' : 'This flight departs'} after ${boundaryClock} (after the current ${shiftLabel}).`
      : '',
  };
}

/**
 * Filter flights by selected shift window:
 * • Morning Shift: Display flights scheduled strictly between 05:00 and 17:00 DXB local time.
 * • Night Shift: Display flights scheduled strictly between 17:00 and 05:00 DXB (+1 Day) local time.
 * • Current Shift (Auto): Automatically detects active DXB shift window.
 * • ALL: Display all flights across all operational shifts.
 *
 * Filter Condition:
 *   scheduledAtDxb >= shiftStart AND scheduledAtDxb < shiftEnd
 *
 * Chronological Sorting:
 *   Sorts final filtered records chronologically by scheduledAtDxb ascending (including across midnight).
 */
export function filterByShift(
  flights: DxbRawFlight[],
  shift: ShiftType,
  referenceDate?: Date | number
): DxbRawFlight[] {
  const rawShift = Array.isArray(shift) ? shift[0] || 'ALL' : shift || 'ALL';
  const sStr = String(rawShift).toUpperCase();

  const dxb = getAuthoritativeDxbNow(referenceDate);
  const todayWindow = getDxbCalendarDayWindow(referenceDate);
  const isAll = sStr === 'ALL' || !sStr;
  const activeShift = (dxb.hour >= 5 && dxb.hour < 17) ? 'MORNING' : 'NIGHT';
  const window = getShiftWindow(isAll ? activeShift : (rawShift as ShiftType), referenceDate);

  // Strict TODAY-only visibility: the displayed window is the selected shift
  // intersected with today's Dubai calendar day.
  const effectiveStartMs = isAll ? todayWindow.startMs : Math.max(window.startMs, todayWindow.startMs);
  const effectiveEndMs = isAll ? todayWindow.endMs : Math.min(window.endMs, todayWindow.endMs);
  const effectiveStartIso = isAll ? todayWindow.startIso : getAuthoritativeDxbNow(effectiveStartMs).isoString;
  const effectiveEndIso = isAll ? todayWindow.endIso : getAuthoritativeDxbNow(effectiveEndMs).isoString;

  let validScheduledRecords = 0;
  let recordsInsideShift = 0;
  let excludedBeforeShift = 0;
  let excludedAfterShift = 0;
  let excludedInvalidDatetime = 0;

  const validShiftFlights: Array<{ flight: DxbRawFlight; scheduledAtDxb: number }> = [];

  for (const f of flights) {
    const scheduledAtDxb = parseFlightScheduledDxb(f, { year: dxb.year, month: dxb.month });

    if (scheduledAtDxb === null || isNaN(scheduledAtDxb)) {
      excludedInvalidDatetime++;
      continue;
    }

    validScheduledRecords++;

    if (scheduledAtDxb < effectiveStartMs) {
      excludedBeforeShift++;
      continue;
    }

    if (scheduledAtDxb >= effectiveEndMs) {
      excludedAfterShift++;
      continue;
    }

    recordsInsideShift++;
    validShiftFlights.push({ flight: f, scheduledAtDxb });
  }

  // Sort final filtered records chronologically by scheduledAtDxb ascending
  validShiftFlights.sort((a, b) => a.scheduledAtDxb - b.scheduledAtDxb);

  lastShiftDiagnostics = {
    nowDxb: dxb.isoString,
    activeShift,
    shiftStart: effectiveStartIso,
    shiftEnd: effectiveEndIso,
    totalRecords: flights.length,
    validScheduledRecords,
    recordsInsideShift,
    excludedBeforeShift,
    excludedAfterShift,
    excludedInvalidDatetime,
  };

  return validShiftFlights.map((item) => item.flight);
}

/**
 * Sort flights strictly by scheduled time (DXB local time) ascending
 */
export function sortFlightsByScheduledTime(flights: DxbRawFlight[]): DxbRawFlight[] {
  return [...flights].sort((a, b) => {
    const timeA = parseFlightScheduledDxb(a) ?? 0;
    const timeB = parseFlightScheduledDxb(b) ?? 0;
    return timeA - timeB;
  });
}

export type CountdownTier = 'RED' | 'ORANGE' | 'YELLOW' | 'GREEN' | 'WHITE';

export interface FlightCountdownInfo {
  text: string;
  rawLabel: string;
  tier: CountdownTier;
  icon: string;
  minutes: number;
  isPast: boolean;
  isImminent: boolean;
  isOverdue: boolean;
  isCompleted: boolean;
  targetIso?: string;
}

/**
 * Format minutes into clean human-readable hours and minutes (e.g., "12m", "1h 25m", "2d 4h")
 */
export function formatHoursMinutes(totalMinutes: number): string {
  if (totalMinutes < 60) return `${totalMinutes}m`;
  if (totalMinutes < 1440) {
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  const d = Math.floor(totalMinutes / 1440);
  const h = Math.floor((totalMinutes % 1440) / 60);
  return h > 0 ? `${d}d ${h}h` : `${d}d`;
}

/**
 * Format countdown according to operational settings format
 */
export function formatCustomCountdown(
  flight: DxbRawFlight,
  countdownInfo: FlightCountdownInfo,
  format: 'relative' | 'atc-timer' | 'minutes' | 'compact' = 'relative'
): string {
  if (countdownInfo.minutes === Infinity || countdownInfo.rawLabel === '—' || countdownInfo.rawLabel === 'Cancelled') {
    return countdownInfo.rawLabel;
  }

  if (countdownInfo.isCompleted) {
    if (format === 'compact') {
      const absM = Math.abs(countdownInfo.minutes);
      return `${flight.arrivalDepartureFlag === 'A' ? 'Arr' : 'Dep'} -${absM}m`;
    }
    if (format === 'atc-timer') {
      const absM = Math.abs(countdownInfo.minutes);
      const h = Math.floor(absM / 60);
      const m = absM % 60;
      return `T+${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;
    }
    if (format === 'minutes') {
      return `${countdownInfo.minutes} min`;
    }
    return countdownInfo.rawLabel;
  }

  if (countdownInfo.rawLabel === 'Final Call') {
    return 'Final Call';
  }

  const mins = countdownInfo.minutes;

  switch (format) {
    case 'atc-timer': {
      const absM = Math.abs(mins);
      const h = Math.floor(absM / 60);
      const m = absM % 60;
      const sign = mins < 0 ? 'T+' : 'T-';
      return `${sign}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;
    }
    case 'minutes': {
      return `${mins > 0 ? '+' : ''}${mins} min`;
    }
    case 'compact': {
      const absM = Math.abs(mins);
      const sign = mins < 0 ? '+' : '-';
      const h = Math.floor(absM / 60);
      const m = absM % 60;
      if (h === 0) return `${sign}${m}m`;
      return `${sign}${h}h${m > 0 ? m : ''}`;
    }
    case 'relative':
    default:
      return countdownInfo.rawLabel;
  }
}

/**
 * Get visual styling classes for each countdown urgency tier
 */
export function getCountdownTierStyle(tier: CountdownTier): {
  badge: string;
  dotColor: string;
} {
  switch (tier) {
    case 'RED':
      return {
        badge: 'bg-rose-500/15 text-rose-300 border-rose-500/35 shadow-sm shadow-rose-950/30',
        dotColor: 'text-rose-400',
      };
    case 'ORANGE':
      return {
        badge: 'bg-orange-500/15 text-orange-300 border-orange-500/35 shadow-sm shadow-orange-950/30',
        dotColor: 'text-orange-400',
      };
    case 'YELLOW':
      return {
        badge: 'bg-amber-500/15 text-amber-300 border-amber-500/35 shadow-sm shadow-amber-950/30',
        dotColor: 'text-amber-300',
      };
    case 'GREEN':
      return {
        badge: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
        dotColor: 'text-emerald-400',
      };
    case 'WHITE':
    default:
      return {
        badge: 'bg-[var(--theme-card-secondary)]/60 text-[var(--theme-text-secondary)] border-[var(--theme-border)]/50',
        dotColor: 'text-[var(--theme-text-secondary)]',
      };
  }
}

/**
 * Determine operational ISO target string (Actual landing/takeoff -> Estimated on/offblock -> Scheduled)
 */
export function getFlightOperationalIso(flight: DxbRawFlight): string | undefined {
  if (flight.arrivalDepartureFlag === 'A') {
    return flight.actualLandingTime || flight.actualOnBlockTime || flight.estimatedOnBlockTime || flight.scheduledOnblockTime;
  }
  // ATD (actual off-block) takes precedence over ATOT, then authorized ETD, then STD.
  return flight.actualOffBlockTime || flight.actualTakeOffTime || flight.estimatedOffBlockTime || flight.scheduledoffblockTime;
}

/**
 * Calculate dynamic countdown with operational urgency tier rules:
 * 🔴 Final Call
 * 🔴 Departure within 15 minutes
 * 🟠 Departure within 30 minutes
 * 🟡 Departure within 60 minutes
 * 🟡 Arrival within 60 minutes
 * 🟢 Arrived
 * ⚪ Standard / Monitor
 * Red overrides orange and yellow; orange overrides yellow.
 */
export function getFlightCountdown(flight: DxbRawFlight, nowMs = Date.now()): FlightCountdownInfo {
  const status = (flight.flightStatus || '').toLowerCase();
  const isArrival = flight.arrivalDepartureFlag === 'A';
  const completed = isCompletedFlight(flight, nowMs);

  if (status.includes('cancelled')) {
    return {
      text: '⚪ Cancelled',
      rawLabel: 'Cancelled',
      tier: 'WHITE',
      icon: '⚪',
      minutes: Infinity,
      isPast: false,
      isImminent: false,
      isOverdue: false,
      isCompleted: false,
    };
  }

  // Completed Flight (Arrived / Landed / Departed)
  if (completed) {
    // Only actual movement timestamps (ATD/ATOT or ATA) can prove an elapsed time.
    // A confirmed departed/arrived flight must NEVER show a future countdown based on STD/ETD.
    const actualIso = isArrival
      ? (flight.actualOnBlockTime || flight.actualLandingTime)
      : (flight.actualOffBlockTime || flight.actualTakeOffTime);
    const targetIso = actualIso || getFlightOperationalIso(flight);
    const targetDate = actualIso ? parseDxbFlightDateTime(actualIso) : null;
    const targetMs = targetDate ? targetDate.getTime() : null;
    const baseLabel = isArrival ? 'Arrived' : 'Departed';

    let rawLabel = baseLabel;
    let diffMinutes = 0;
    if (targetMs !== null) {
      const diffMs = targetMs - nowMs;
      diffMinutes = Math.round(diffMs / 60000);
      if (diffMs > 60000) {
        // Actual movement timestamp is ahead of the current clock: do not invent a future countdown.
        rawLabel = baseLabel;
      } else {
        const absM = Math.abs(diffMinutes);
        rawLabel = absM < 1 ? baseLabel : `${baseLabel} ${formatHoursMinutes(absM)} ago`;
      }
    }

    return {
      text: `🟢 ${rawLabel}`,
      rawLabel,
      tier: 'GREEN',
      icon: '🟢',
      minutes: diffMinutes,
      isPast: true,
      isImminent: false,
      isOverdue: false,
      isCompleted: true,
      targetIso,
    };
  }

  const targetIso = getFlightOperationalIso(flight);
  const targetDate = parseDxbFlightDateTime(targetIso);
  if (!targetDate) {
    return {
      text: '⚪ —',
      rawLabel: '—',
      tier: 'WHITE',
      icon: '⚪',
      minutes: Infinity,
      isPast: false,
      isImminent: false,
      isOverdue: false,
      isCompleted: false,
    };
  }

  const targetMs = targetDate.getTime();
  const diffMs = targetMs - nowMs;
  const diffMinutes = Math.round(diffMs / 60000);

  // RED OVERRIDE 1: Final Call
  if (status.includes('final call')) {
    return {
      text: '🔴 Final Call',
      rawLabel: 'Final Call',
      tier: 'RED',
      icon: '🔴',
      minutes: Math.min(diffMinutes, 10),
      isPast: false,
      isImminent: true,
      isOverdue: false,
      isCompleted: false,
      targetIso,
    };
  }

  if (isArrival) {
    // Arrival:
    // If overdue (past target time): Red override
    if (diffMinutes < 0) {
      const absM = Math.abs(diffMinutes);
      const rawLabel = absM < 1 ? 'Lands now' : `+${absM}m overdue`;
      return {
        text: `🔴 ${rawLabel}`,
        rawLabel,
        tier: 'RED',
        icon: '🔴',
        minutes: diffMinutes,
        isPast: true,
        isImminent: true,
        isOverdue: true,
        isCompleted: false,
        targetIso,
      };
    }

    // 🟡 Arrival within 60 minutes
    if (diffMinutes <= 60) {
      const rawLabel = diffMinutes === 0 ? 'Lands now' : `Arrives in ${diffMinutes}m`;
      return {
        text: `🟡 ${rawLabel}`,
        rawLabel,
        tier: 'YELLOW',
        icon: '🟡',
        minutes: diffMinutes,
        isPast: false,
        isImminent: diffMinutes <= 20,
        isOverdue: false,
        isCompleted: false,
        targetIso,
      };
    }

    // ⚪ Standard / Monitor (Arrival > 60m)
    const rawLabel = `Arrives in ${formatHoursMinutes(diffMinutes)}`;
    return {
      text: `⚪ ${rawLabel}`,
      rawLabel,
      tier: 'WHITE',
      icon: '⚪',
      minutes: diffMinutes,
      isPast: false,
      isImminent: false,
      isOverdue: false,
      isCompleted: false,
      targetIso,
    };
  } else {
    // Departure:
    // Red overrides orange and yellow; orange overrides yellow.

    // If overdue (past target time): Red override
    if (diffMinutes < 0) {
      const absM = Math.abs(diffMinutes);
      const rawLabel = absM < 1 ? 'Departs now' : `+${absM}m overdue`;
      return {
        text: `🔴 ${rawLabel}`,
        rawLabel,
        tier: 'RED',
        icon: '🔴',
        minutes: diffMinutes,
        isPast: true,
        isImminent: true,
        isOverdue: true,
        isCompleted: false,
        targetIso,
      };
    }

    // 🔴 Departure within 15 minutes (diffMinutes <= 15)
    if (diffMinutes <= 15) {
      const rawLabel = diffMinutes === 0 ? 'Departs now' : `Departs in ${diffMinutes}m`;
      return {
        text: `🔴 ${rawLabel}`,
        rawLabel,
        tier: 'RED',
        icon: '🔴',
        minutes: diffMinutes,
        isPast: false,
        isImminent: true,
        isOverdue: false,
        isCompleted: false,
        targetIso,
      };
    }

    // 🟠 Departure within 30 minutes (diffMinutes <= 30) - orange overrides yellow
    if (diffMinutes <= 30) {
      const rawLabel = `Departs in ${diffMinutes}m`;
      return {
        text: `🟠 ${rawLabel}`,
        rawLabel,
        tier: 'ORANGE',
        icon: '🟠',
        minutes: diffMinutes,
        isPast: false,
        isImminent: false,
        isOverdue: false,
        isCompleted: false,
        targetIso,
      };
    }

    // 🟡 Departure within 60 minutes (diffMinutes <= 60)
    if (diffMinutes <= 60) {
      const rawLabel = `Departs in ${diffMinutes}m`;
      return {
        text: `🟡 ${rawLabel}`,
        rawLabel,
        tier: 'YELLOW',
        icon: '🟡',
        minutes: diffMinutes,
        isPast: false,
        isImminent: false,
        isOverdue: false,
        isCompleted: false,
        targetIso,
      };
    }

    // ⚪ Standard / Monitor (Departure > 60m)
    const rawLabel = `Departs in ${formatHoursMinutes(diffMinutes)}`;
    return {
      text: `⚪ ${rawLabel}`,
      rawLabel,
      tier: 'WHITE',
      icon: '⚪',
      minutes: diffMinutes,
      isPast: false,
      isImminent: false,
      isOverdue: false,
      isCompleted: false,
      targetIso,
    };
  }
}

/**
 * Compare two flights so less countdown appears on top:
 * Active flights with least upcoming countdown (or imminent/overdue/Final Call) appear first,
 * followed by later flights, and finally completed flights.
 */
export function compareFlightCountdown(a: DxbRawFlight, b: DxbRawFlight, nowMs = Date.now()): number {
  const isCancA = (a.flightStatus || '').toLowerCase().includes('cancelled');
  const isCancB = (b.flightStatus || '').toLowerCase().includes('cancelled');
  if (isCancA && !isCancB) return 1;
  if (!isCancA && isCancB) return -1;

  const cdA = getFlightCountdown(a, nowMs);
  const cdB = getFlightCountdown(b, nowMs);

  // Active flights come before completed flights
  if (!cdA.isCompleted && cdB.isCompleted) return -1;
  if (cdA.isCompleted && !cdB.isCompleted) return 1;

  // If both active:
  if (!cdA.isCompleted && !cdB.isCompleted) {
    // Final Call always gets top priority
    const isFcA = cdA.rawLabel === 'Final Call';
    const isFcB = cdB.rawLabel === 'Final Call';
    if (isFcA && !isFcB) return -1;
    if (!isFcA && isFcB) return 1;

    return cdA.minutes - cdB.minutes;
  }

  // If both completed: most recently completed flights appear first
  return cdB.minutes - cdA.minutes;
}

/**
 * Sort flights by countdown ascending (less countdown on top)
 * Uses high-performance Schwartzian transform to compute countdown once per flight
 */
export function sortFlightsByCountdown(flights: DxbRawFlight[], nowMs = Date.now()): DxbRawFlight[] {
  if (flights.length <= 1) return flights;

  const mapped = flights.map((flight) => {
    const isCanc = (flight.flightStatus || '').toLowerCase().includes('cancelled');
    const cd = getFlightCountdown(flight, nowMs);
    return {
      flight,
      isCancelled: isCanc,
      isCompleted: cd.isCompleted,
      isFinalCall: cd.rawLabel === 'Final Call',
      minutes: cd.minutes,
    };
  });

  mapped.sort((a, b) => {
    if (a.isCancelled && !b.isCancelled) return 1;
    if (!a.isCancelled && b.isCancelled) return -1;
    if (!a.isCompleted && b.isCompleted) return -1;
    if (a.isCompleted && !b.isCompleted) return 1;

    if (!a.isCompleted && !b.isCompleted) {
      if (a.isFinalCall && !b.isFinalCall) return -1;
      if (!a.isFinalCall && b.isFinalCall) return 1;
      return a.minutes - b.minutes;
    }

    return b.minutes - a.minutes;
  });

  return mapped.map((m) => m.flight);
}

/**
 * Helper to match origin/destination station codes and names against search query.
 * Prevents 3-letter IATA code queries (like "MBA" for Mombasa) from matching substrings in city names (like "Mu[mba]i").
 */
export function matchStationQuery(
  iata?: string,
  icao?: string,
  nameEn?: string,
  nameAr?: string,
  queryClean?: string
): boolean {
  if (!queryClean) return false;
  const q = queryClean.trim().toLowerCase();
  if (!q) return false;

  const iataClean = (iata || '').trim().toLowerCase();
  const icaoClean = (icao || '').trim().toLowerCase();

  // 1. Strict IATA Code Match (e.g., "MBA", "BOM", "DXB")
  if (iataClean) {
    if (iataClean === q || (q.length < 3 && iataClean.startsWith(q))) {
      return true;
    }
  }

  // 2. Strict ICAO Code Match (e.g., "HKMO", "VABB", "OMDB")
  if (icaoClean) {
    if (icaoClean === q || (q.length < 4 && icaoClean.startsWith(q))) {
      return true;
    }
  }

  // 3. Station / City Name Match (English & Arabic)
  const names = [nameEn, nameAr].filter(Boolean) as string[];
  for (const rawName of names) {
    const n = rawName.trim().toLowerCase();
    if (!n) continue;

    // Full name equals query or starts with query (e.g., "Mombasa" starts with "mom")
    if (n === q || n.startsWith(q)) return true;

    // Word boundary match (e.g., "Heathrow" in "London Heathrow")
    const words = n.split(/[\s,/\-()]+/);
    if (words.some((w) => w.length > 0 && w.startsWith(q))) {
      return true;
    }

    // Substring match ONLY allowed for queries with 4 or more characters
    // (Prevents 3-letter IATA code queries like "MBA" from matching inside "Mu[mba]i")
    if (q.length >= 4 && n.includes(q)) {
      return true;
    }
  }

  return false;
}

/**
 * Match a flight against a search query across flight number, codeshares, stations, airline,
 * terminal, gate, stand, mapped area/concourse, and baggage belt.
 */
function matchesFlightSearchQuery(flight: DxbRawFlight, clean: string, cleanAlphanumeric: string): boolean {
  const f = flight;
  const isArrival = f.arrivalDepartureFlag === 'A';

    // 1. Flight Numbers & Codeshares (e.g. EK 201, EK201, 201, SA 7159)
    const flightNo = (f.flightNumber || '').toLowerCase();
    const flightNoAlpha = flightNo.replace(/[^a-z0-9]/g, '');
    const jointNo = (f.jointFlightNumber || '').toLowerCase();
    const jointNoAlpha = jointNo.replace(/[^a-z0-9]/g, '');

    if (
      flightNo.includes(clean) ||
      (cleanAlphanumeric && flightNoAlpha.includes(cleanAlphanumeric)) ||
      jointNo.includes(clean) ||
      (cleanAlphanumeric && jointNoAlpha.includes(cleanAlphanumeric))
    ) {
      return true;
    }

    // 2. Origin Codes & Names (IATA, ICAO, English & Arabic names)
    if (matchStationQuery(f.origin_iata, f.origin_icao, f.originName, f.originNameA, clean)) {
      return true;
    }

    // 3. Destination Codes & Names (IATA, ICAO, English & Arabic names + centralized routing sectors)
    if (matchStationQuery(f.destination_iata, f.destination_icao, f.destinationName, f.destinationNameA, clean)) {
      return true;
    }
    if (!isArrival) {
      const resolvedRouting = FlightRoutingService.resolveFlightRecord(f);
      if (
        (resolvedRouting.canonicalRouting &&
          resolvedRouting.canonicalRouting !== '____' &&
          resolvedRouting.canonicalRouting.toLowerCase().includes(clean)) ||
        resolvedRouting.destinationSectors.some((sec) => sec.toLowerCase().includes(clean)) ||
        (resolvedRouting.fullDestinationDisplay &&
          resolvedRouting.fullDestinationDisplay !== 'Destination Not Available' &&
          resolvedRouting.fullDestinationDisplay.toLowerCase().includes(clean))
      ) {
        return true;
      }
    }

    // 4. Airline Info (IATA, ICAO, English & Arabic names)
    const airlineIata = (f.airlineCode_iata || '').trim().toLowerCase();
    const airlineIcao = (f.airlineCode_icao || '').trim().toLowerCase();

    if (
      airlineIata === clean ||
      airlineIcao === clean ||
      matchStationQuery(undefined, undefined, f.airlineName, f.airlineNameA, clean)
    ) {
      return true;
    }

    // 5. Terminal Info
    const terminal = (f.aircraftTerminal || '').toLowerCase();
    if (
      terminal &&
      (clean === `t${terminal}` ||
        clean === `terminal ${terminal}` ||
        clean === `terminal${terminal}` ||
        (clean.length === 1 && clean === terminal))
    ) {
      return true;
    }

    // 6. Gate & Stand Number (Direct)
    const gate = (f.gateNumber || '').toLowerCase();
    const stand = (f.aircraftParkingPosition || '').toLowerCase();

    if (
      (gate && (gate.includes(clean) || `gate ${gate}`.includes(clean))) ||
      (stand && (stand.includes(clean) || `stand ${stand}`.includes(clean)))
    ) {
      return true;
    }

    // 7. Mapped Locations (Arrival Area, Concourse, Mapped Gate / Stand)
    const mapping = isArrival
      ? resolveArrivalMapping(f.aircraftParkingPosition, f.gateNumber, f.aircraftTerminal)
      : resolveDepartureMapping(f.gateNumber, f.aircraftParkingPosition);

    const mappedGate = (mapping.mappedGate || '').toLowerCase();
    const mappedStand = (mapping.mappedStand || '').toLowerCase();
    const arrivalArea = (mapping.arrivalArea || '').toLowerCase();
    const concourse = mapping.departureConcourse ? `concourse ${mapping.departureConcourse}`.toLowerCase() : '';
    const concShort = mapping.departureConcourse ? `conc ${mapping.departureConcourse}`.toLowerCase() : '';

    if (
      (mappedGate && (mappedGate.includes(clean) || `gate ${mappedGate}`.includes(clean))) ||
      (mappedStand && (mappedStand.includes(clean) || `stand ${mappedStand}`.includes(clean))) ||
      (arrivalArea && arrivalArea.includes(clean)) ||
      (concourse && concourse.includes(clean)) ||
      (concShort && concShort.includes(clean))
    ) {
      return true;
    }

    // 8. Baggage Belt Number
    const belt = (f.baggageBeltNumber || '').toLowerCase();
    if (belt && (belt === clean || `belt ${belt}`.includes(clean))) {
      return true;
    }

  return false;
}

/**
 * Global flight search: strictly TODAY's Dubai calendar date only, then match query.
 * Ignores shift, airline, terminal, area, concourse, day, and completion filters.
 * Uses no rolling 24-hour or 12-hour countdown window.
 */
export function searchFlights(flights: DxbRawFlight[], query: string, nowMs = Date.now()): DxbRawFlight[] {
  const todayFlights = dedupeDxbFlights(filterFlightsToDxbToday(flights, nowMs));
  const clean = query.trim().toLowerCase();
  if (!clean) return todayFlights;
  const cleanAlphanumeric = clean.replace(/[^a-z0-9]/g, '');
  return todayFlights.filter((f) => matchesFlightSearchQuery(f, clean, cleanAlphanumeric));
}

/**
 * Extract active gate records from live flights
 */
export function extractGateRecords(flights: DxbRawFlight[]): GateRecord[] {
  const gateMap = new Map<string, GateRecord>();

  // Sort flights by relevant operational time so upcoming flights occupy the gate
  const sorted = [...flights].sort((a, b) => {
    const timeA = parseDxbFlightDateTime(a.scheduledoffblockTime || a.scheduledOnblockTime)?.getTime() || 0;
    const timeB = parseDxbFlightDateTime(b.scheduledoffblockTime || b.scheduledOnblockTime)?.getTime() || 0;
    return timeA - timeB;
  });

  for (const f of sorted) {
    const isArrival = f.arrivalDepartureFlag === 'A';
    const gateVal = f.gateNumber?.trim();
    const standVal = f.aircraftParkingPosition?.trim();

    if (!gateVal && !standVal) continue;

    const mapping = isArrival
      ? resolveArrivalMapping(standVal, gateVal, f.aircraftTerminal)
      : resolveDepartureMapping(gateVal, standVal);

    const resolvedStand = mapping.stand || standVal;
    const resolvedGate = mapping.gate || gateVal;

    const displayGate = isArrival
      ? (resolvedStand ? `Stand ${resolvedStand}` : (resolvedGate ? `Gate ${resolvedGate}` : '—'))
      : (resolvedGate ? `Gate ${resolvedGate}` : (resolvedStand ? `Stand ${resolvedStand}` : '—'));

    const recordKey = `${isArrival ? 'ARR' : 'DEP'}-${displayGate}-${f.flightNumber}`;

    if (!gateMap.has(recordKey)) {
      gateMap.set(recordKey, {
        gateNumber: displayGate,
        flightNumber: f.flightNumber || '—',
        airline: f.airlineName || '—',
        terminal: getTerminalDisplay(f),
        status: f.flightStatus || 'Active',
        direction: isArrival ? 'Arrival' : 'Departure',
        time: formatDxbTime(isArrival ? f.scheduledOnblockTime : f.scheduledoffblockTime),
        parkingStand: resolvedStand,
        mappedGate: resolvedGate,
        mappedStand: resolvedStand,
        arrivalArea: mapping.arrivalArea,
        departureConcourse: mapping.departureConcourse,
        isRemote: mapping.isRemote,
        mappingAvailable: mapping.hasMapping,
        mappingMessage: mapping.mappingMessage,
      });
    }
  }

  return Array.from(gateMap.values());
}

/**
 * Calculate connection alerts strictly from live operational flight records.
 * NEVER generate mock/fake flights or fake passengers.
 * Optimized for thousands of flights with deferred mapping lookups and O(1) gate conflict checks.
 */
export function deriveConnectionAlerts(
  flights: DxbRawFlight[],
  precomputedConflictMap?: Map<string, GateConflictInfo>
): ConnectionAlertRecord[] {
  const alerts: ConnectionAlertRecord[] = [];
  if (!Array.isArray(flights) || flights.length === 0) {
    return alerts;
  }

  const settings = StandGateStore.getState().operationalSettings;
  const criticalDelayThreshold = settings.mctDelayThresholdMinutes || 60;
  const conflictMap = precomputedConflictMap || (
    cachedConflictFlightsRef === flights && cachedConflictMap.size > 0
      ? cachedConflictMap
      : buildGateConflictMap(flights, settings.gateConflictWindowMinutes ?? 30)
  );

  for (const f of flights) {
    const status = (f.flightStatus || '').trim();
    const statusLower = status.toLowerCase();
    const remarks = (f.flightRemarksCode || '').trim().toUpperCase();
    const idKey = f.aodbUniqueField || `${f.flightNumber}-${f.arrivalDepartureFlag}`;
    const conflict = conflictMap.get(idKey);

    const isCancelled = statusLower.includes('cancelled') || remarks === 'CNL' || remarks === 'CXX';
    const isDelayed = statusLower.includes('delayed') || remarks === 'DEL' || remarks === 'DLU' || status.startsWith('D +');
    const isFinalCall = statusLower.includes('final call') || remarks === 'FNC';
    const isGateOpen = statusLower.includes('gate open') || remarks === 'GTO';
    const hasConflict = !!conflict?.hasConflict;

    // Fast skip: if this flight has no alert triggers, continue immediately without computing stand/gate mappings
    if (!isCancelled && !isDelayed && !isFinalCall && !isGateOpen && !hasConflict) {
      continue;
    }

    const direction = f.arrivalDepartureFlag === 'A' ? 'Arrival' : 'Departure';
    const terminal = getTerminalDisplay(f);
    const flightNo = f.flightNumber || '—';
    const airline = f.airlineName || '—';
    const isArrival = f.arrivalDepartureFlag === 'A';

    const rawStand = cleanGateOrStand(f.aircraftParkingPosition);
    const rawGate = cleanGateOrStand(f.gateNumber);

    const mapping = isArrival
      ? resolveArrivalMapping(rawStand, rawGate, f.aircraftTerminal)
      : resolveDepartureMapping(rawGate, rawStand);

    const resolvedGate = rawGate || mapping.mappedGate || mapping.gate;
    const resolvedStand = rawStand || mapping.mappedStand || mapping.stand;

    // 1. Cancelled Flight Alert
    if (isCancelled) {
      const time = direction === 'Arrival'
        ? formatDxbTime(f.scheduledOnblockTime)
        : formatDxbTime(f.scheduledoffblockTime);

      alerts.push({
        id: `cnl-${idKey}`,
        flightNumber: flightNo,
        airline,
        terminal,
        alertType: 'Flight Cancelled',
        severity: 'critical',
        time,
        direction,
        detail: `${direction} cancelled. Connecting baggage and pax transfer rerouting required.`,
        parkingStand: resolvedStand,
        gateNumber: resolvedGate,
        mappedGate: mapping.mappedGate || resolvedGate,
        mappedStand: mapping.mappedStand || resolvedStand,
        arrivalArea: mapping.arrivalArea,
        departureConcourse: mapping.departureConcourse,
        isRemote: mapping.isRemote,
      });
      continue;
    }

    // 2. Delayed Flight Alert (Connection Risk)
    if (isDelayed) {
      const schedIso = direction === 'Arrival' ? f.scheduledOnblockTime : f.scheduledoffblockTime;
      const estIso = direction === 'Arrival' ? f.estimatedOnBlockTime : f.estimatedOffBlockTime;
      let delayMinutes = 0;
      if (schedIso && estIso) {
        const schedDate = parseDxbFlightDateTime(schedIso);
        const estDate = parseDxbFlightDateTime(estIso);
        if (schedDate && estDate) {
          const diffMs = estDate.getTime() - schedDate.getTime();
          delayMinutes = Math.max(0, Math.round(diffMs / 60000));
        }
      }
      if (delayMinutes === 0) {
        const match = status.match(/\+(\d+)m/);
        if (match) delayMinutes = parseInt(match[1], 10);
      }

      const time = estIso ? formatDxbTime(estIso) : (schedIso ? formatDxbTime(schedIso) : '—');
      const delayLabel = delayMinutes > 0 ? `+${delayMinutes}m Delay` : 'Delayed';

      alerts.push({
        id: `del-${idKey}`,
        flightNumber: flightNo,
        airline,
        terminal,
        alertType: `${delayLabel} (Connection Risk)`,
        severity: delayMinutes >= criticalDelayThreshold ? 'critical' : 'warning',
        time,
        direction,
        detail: `${direction} rescheduled to ${time} (DXB GST). Minimum Connection Time (MCT) monitor active.`,
        parkingStand: resolvedStand,
        gateNumber: resolvedGate,
        mappedGate: mapping.mappedGate || resolvedGate,
        mappedStand: mapping.mappedStand || resolvedStand,
        arrivalArea: mapping.arrivalArea,
        departureConcourse: mapping.departureConcourse,
        isRemote: mapping.isRemote,
      });
      continue;
    }

    // 3. Final Call (Gate Closing / Tight Transfer)
    if (isFinalCall) {
      const time = formatDxbTime(f.scheduledoffblockTime || f.estimatedOffBlockTime);
      alerts.push({
        id: `fnc-${idKey}`,
        flightNumber: flightNo,
        airline,
        terminal,
        alertType: 'Final Call - Gate Closing',
        severity: 'critical',
        time,
        direction,
        detail: `Departure gate ${resolvedGate || 'assigned'} closing imminently. Immediate boarding alert.`,
        parkingStand: resolvedStand,
        gateNumber: resolvedGate,
        mappedGate: mapping.mappedGate || resolvedGate,
        mappedStand: mapping.mappedStand || resolvedStand,
        arrivalArea: mapping.arrivalArea,
        departureConcourse: mapping.departureConcourse,
        isRemote: mapping.isRemote,
      });
      continue;
    }

    // 4. Gate Open / Boarding Underway
    if (isGateOpen) {
      const time = formatDxbTime(f.scheduledoffblockTime || f.estimatedOffBlockTime);
      alerts.push({
        id: `gto-${idKey}`,
        flightNumber: flightNo,
        airline,
        terminal,
        alertType: 'Gate Open - Boarding',
        severity: 'info',
        time,
        direction,
        detail: `Boarding in progress at Gate ${resolvedGate || 'assigned'}.`,
        parkingStand: resolvedStand,
        gateNumber: resolvedGate,
        mappedGate: mapping.mappedGate || resolvedGate,
        mappedStand: mapping.mappedStand || resolvedStand,
        arrivalArea: mapping.arrivalArea,
        departureConcourse: mapping.departureConcourse,
        isRemote: mapping.isRemote,
      });
      continue;
    }

    // 5. Gate / Stand Allocation Conflict Alert (< 30 minutes buffer)
    if (hasConflict && conflict) {
      const time = direction === 'Arrival'
        ? formatDxbTime(f.scheduledOnblockTime || f.estimatedOnBlockTime)
        : formatDxbTime(f.scheduledoffblockTime || f.estimatedOffBlockTime);

      alerts.push({
        id: `gcf-${idKey}`,
        flightNumber: flightNo,
        airline,
        terminal,
        alertType: `Gate Conflict (${conflict.timeGapMinutes}m gap)`,
        severity: 'critical',
        time,
        direction,
        detail: conflict.detailMessage || `${conflict.conflictingGateOrStand} Conflict: Overlapping schedule with ${conflict.conflictingFlightNumber} (${conflict.timeGapMinutes}m gap).`,
        parkingStand: resolvedStand,
        gateNumber: resolvedGate,
        mappedGate: mapping.mappedGate || resolvedGate,
        mappedStand: mapping.mappedStand || resolvedStand,
        arrivalArea: mapping.arrivalArea,
        departureConcourse: mapping.departureConcourse,
        isRemote: mapping.isRemote,
      });
    }
  }

  // Sort alerts: critical first, then warnings, then info
  return alerts.sort((a, b) => {
    const sevWeight = { critical: 3, warning: 2, info: 1 };
    return (sevWeight[b.severity] || 0) - (sevWeight[a.severity] || 0);
  });
}

export interface ParsedFlightQuery {
  airlineCode: string;
  rawNumber: string;
  digitsNoLeadingZeros: string;
  suffix: string;
  numericValue: number;
  fullFlightNumber: string;
}

export function parseCanonicalFlightQuery(
  flightQuery?: string,
  defaultAirline = 'EK'
): ParsedFlightQuery | null {
  if (!flightQuery || typeof flightQuery !== 'string') return null;
  const res = FlightNormalizationLookupService.normalizeAndValidateFlight(flightQuery, { defaultAirline, allowBareDigits: true });
  if (!res.isValid) return null;

  const digitsOnly = res.flightNumber.replace(/\D/g, '');
  const digitsNoLeadingZeros = digitsOnly.replace(/^0+/, '') || '0';
  const suffix = res.flightNumber.replace(/^\d+/, '');
  const numericValue = parseInt(digitsOnly, 10);

  return {
    airlineCode: res.airlineCode,
    rawNumber: res.flightNumber,
    digitsNoLeadingZeros,
    suffix,
    numericValue,
    fullFlightNumber: res.canonicalFlightKey,
  };
}

export function isExactCanonicalFlightMatch(
  flight: DxbRawFlight,
  parsed: ParsedFlightQuery
): boolean {
  if (!flight || !flight.flightNumber) return false;
  const flightKey = FlightNormalizationLookupService.normalizeLiveFlightKey(flight);
  if (!flightKey) return false;
  return flightKey === parsed.fullFlightNumber || FlightNormalizationLookupService.isExactFlightKeyMatch(flight, parsed.fullFlightNumber);
}

/**
 * Checks whether a departure flight carries a visible Master Operational Status:
 * - ⚪ Departs in xxm (or 🟡/🟠/🔴 Departs in xxm - active non-completed, non-overdue countdown)
 * - 🟡 Final Call
 * - 🟢 Boarding
 * - 🔵 Gate Open
 */
export function isVisibleMasterDepartureStatus(
  flight: DxbRawFlight,
  nowMs = Date.now()
): boolean {
  const statusLower = (flight.flightStatus || '').toLowerCase();
  if (statusLower.includes('cancelled')) return false;
  if (isCompletedFlight(flight, nowMs)) return false;

  if (
    statusLower.includes('final call') ||
    statusLower.includes('boarding') ||
    statusLower.includes('gate open')
  ) {
    return true;
  }

  const cd = getFlightCountdown(flight, nowMs);
  if (
    !cd.isCompleted &&
    !cd.isOverdue &&
    Number.isFinite(cd.minutes) &&
    cd.minutes >= 0 &&
    cd.rawLabel !== '—' &&
    cd.rawLabel !== 'Cancelled'
  ) {
    return true;
  }

  return false;
}

/**
 * MASTER OPERATIONAL RECORD SELECTOR (Single Source of Truth)
 * Rules:
 * 1. Prioritize the exact flight currently displayed in Departures Live Feed (`displayedDepartures`).
 * 2. Prioritize active departure statuses:
 *    - Departs in xxm (non-completed upcoming)
 *    - Final Call
 *    - Boarding
 *    - Gate Open
 * 3. NEVER use proximity ranking, distance in minutes, operational shift priority,
 *    or closest-timestamp selection as primary selector.
 */
export function selectMasterDepartureRecord(
  candidates: DxbRawFlight[],
  flightQuery: string,
  displayedDepartures: DxbRawFlight[] = [],
  defaultAirline = 'EK',
  nowMs = Date.now()
): DxbRawFlight | null {
  const parsed = parseCanonicalFlightQuery(flightQuery, defaultAirline);
  if (!parsed) return null;

  const isDep = (f: DxbRawFlight) => f.arrivalDepartureFlag === 'D' || f.aviation === 'departure';

  const todayDxbDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date(nowMs));
  const recordDxbDate = (f: DxbRawFlight): string => {
    const raw = f.scheduledoffblockTime || f.estimatedOffBlockTime || f.actualOffBlockTime || f.actualTakeOffTime || '';
    const m = String(raw).trim().match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : '';
  };
  // Prefer today's operational record. If today's is gone, keep the latest past record
  // instead of jumping forward to tomorrow's flight just because today's time passed.
  const preferOperationalDate = (list: DxbRawFlight[]): DxbRawFlight[] => {
    if (list.length <= 1) return list;
    const todayMatches = list.filter((f) => recordDxbDate(f) === todayDxbDate);
    if (todayMatches.length > 0) return todayMatches;
    const past = list.filter((f) => {
      const d = recordDxbDate(f);
      return Boolean(d) && d < todayDxbDate;
    });
    if (past.length > 0) {
      const latest = past.reduce((max, f) => (recordDxbDate(f) > max ? recordDxbDate(f) : max), '');
      return past.filter((f) => recordDxbDate(f) === latest);
    }
    const future = list.filter((f) => {
      const d = recordDxbDate(f);
      return Boolean(d) && d > todayDxbDate;
    });
    if (future.length > 0) {
      const earliest = future.reduce((min, f) => (min === '' || recordDxbDate(f) < min ? recordDxbDate(f) : min), '');
      return future.filter((f) => recordDxbDate(f) === earliest);
    }
    return list;
  };

  const candMatchesRaw = Array.isArray(candidates)
    ? candidates.filter((f) => isDep(f) && isExactCanonicalFlightMatch(f, parsed))
    : [];
  const candMatches = preferOperationalDate(candMatchesRaw);

  // 1. Check flights currently displayed in Departures Live Feed FIRST
  if (Array.isArray(displayedDepartures) && displayedDepartures.length > 0) {
    const displayedMatches = preferOperationalDate(displayedDepartures.filter(
      (f) => isDep(f) && isExactCanonicalFlightMatch(f, parsed)
    ));

    // Ensure displayed match belongs to current candidate pool if explicit candidates were passed.
    // Resolve to the freshest candidate object so a stale displayed snapshot never overrides live data.
    const verifiedDisplayedMatches =
      candMatches.length > 0
        ? (displayedMatches
            .map((dm) =>
              candMatches.find(
                (cm) =>
                  cm === dm ||
                  (Boolean(cm.aodbUniqueField) && cm.aodbUniqueField === dm.aodbUniqueField)
              )
            )
            .filter(Boolean) as DxbRawFlight[])
        : displayedMatches;

    if (verifiedDisplayedMatches.length > 0) {
      const visibleMaster = verifiedDisplayedMatches.filter((f) =>
        isVisibleMasterDepartureStatus(f, nowMs)
      );
      if (visibleMaster.length > 0) {
        return visibleMaster[0];
      }
      return verifiedDisplayedMatches[0];
    }
  }

  if (candMatches.length === 0) return null;
  if (candMatches.length === 1) return candMatches[0];

  // 2. Master Record Priority: visible active departure statuses
  //    (Departs in xxm, Final Call, Boarding, Gate Open) sorted identically to Departures Live Feed
  const tier1VisibleActive = candMatches.filter((f) =>
    isVisibleMasterDepartureStatus(f, nowMs)
  );
  if (tier1VisibleActive.length > 0) {
    return sortFlightsByCountdown(tier1VisibleActive, nowMs)[0];
  }

  // 3. Remaining non-completed, non-cancelled active departures
  const tier2Active = candMatches.filter(
    (f) => !isCompletedFlight(f, nowMs) && !(f.flightStatus || '').toLowerCase().includes('cancelled')
  );
  if (tier2Active.length > 0) {
    return sortFlightsByCountdown(tier2Active, nowMs)[0];
  }

  // 4. Completed / Departed fallback (only if no active departure exists)
  const tier3Completed = candMatches.filter(
    (f) => !(f.flightStatus || '').toLowerCase().includes('cancelled')
  );
  if (tier3Completed.length > 0) {
    return sortFlightsByCountdown(tier3Completed, nowMs)[0];
  }

  return candMatches[0];
}

export interface MasterFlightOperationalDetails {
  recordId: string;
  flightNumber: string;
  gate: string;
  stand: string;
  mappedGate?: string;
  mappedStand?: string;
  status: string;
  rawStatus: string;
  countdownText: string;
  scheduledTime: string;
}

export function resolveMasterFlightOperationalDetails(
  flight: DxbRawFlight,
  nowMs = Date.now()
): MasterFlightOperationalDetails {
  const mapping = resolveDepartureMapping(flight.gateNumber, flight.aircraftParkingPosition);
  const rawGate = cleanGateOrStand(flight.gateNumber);
  const mappedGate = cleanGateOrStand(mapping.mappedGate || mapping.gate);
  const resolvedGate = rawGate || mappedGate || (mapping.isRemote ? 'Remote' : 'Unassigned');

  const rawStand = cleanGateOrStand(flight.aircraftParkingPosition);
  const mappedStand = cleanGateOrStand(mapping.mappedStand || mapping.stand);
  const resolvedStand = rawStand || mappedStand || '';

  // Authoritative operational timestamp: ATD -> ATOT -> ETD -> STD (departures; arrivals use their own chain).
  const scheduledTime = getFlightOperationalIso(flight) || '';

  const cleanFlt = (flight.flightNumber || '').trim().toUpperCase().replace(/\s+/g, '');
  const recordId = flight.aodbUniqueField || `${cleanFlt || 'FLT'}-${scheduledTime || '0'}`;
  const cd = getFlightCountdown(flight, nowMs);

  return {
    recordId,
    flightNumber: formatFlightNumber(flight.flightNumber),
    gate: resolvedGate,
    stand: resolvedStand,
    mappedGate: mappedGate || undefined,
    mappedStand: mappedStand || undefined,
    status: formatFlightStatusDisplay(flight),
    rawStatus: flight.flightStatus || '',
    countdownText: cd.text,
    scheduledTime,
  };
}

