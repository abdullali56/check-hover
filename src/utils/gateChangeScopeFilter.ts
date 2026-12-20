import { AirlineFilter, TerminalFilter, ShiftType } from '../types/flight';
import { getShiftWindow } from './flightUtils';

export interface GateMonitorScopedEvent {
  flightNumber: string;
  terminal?: string;
  origin?: string;
  destination?: string;
  operationalDate?: string;
  scheduledTime?: string;
}

export function normalizeAirlineFilter(filter: AirlineFilter | string | string[] | undefined | null): string {
  const raw = Array.isArray(filter) ? filter[0] : filter;
  const value = String(raw || 'ALL').trim().toUpperCase();
  return value || 'ALL';
}

export function normalizeTerminalFilter(filter: TerminalFilter | string | string[] | undefined | null): 'ALL' | '1' | '2' | '3' | 'DWC' {
  const raw = Array.isArray(filter) ? filter[0] : filter;
  const clean = String(raw || 'ALL').trim().toUpperCase().replace(/^(?:TERMINAL|T-?)\s*/i, '').trim();
  if (clean.includes('DWC') || clean.includes('OMDW') || clean.includes('MAKTOUM')) return 'DWC';
  if (clean === '1') return '1';
  if (clean === '2') return '2';
  if (clean === '3') return '3';
  return 'ALL';
}

export function eventAirlineCode(event: GateMonitorScopedEvent): string {
  const flight = String(event.flightNumber || '').toUpperCase().replace(/\s+/g, '');
  const match = flight.match(/^([A-Z]{2,3}|[A-Z]\d|\d[A-Z])/);
  return match ? match[1] : '';
}

export function eventMatchesAirlineScope(event: GateMonitorScopedEvent, airlineFilter: AirlineFilter | string | string[] | undefined | null): boolean {
  const filter = normalizeAirlineFilter(airlineFilter);
  if (filter === 'ALL') return true;
  const flight = String(event.flightNumber || '').toUpperCase().replace(/\s+/g, '');
  const code = eventAirlineCode(event);
  const isEK = code === 'EK' || flight.startsWith('EK');
  const isFZ = code === 'FZ' || flight.startsWith('FZ');
  if (filter === 'EK_FZ') return isEK || isFZ;
  if (filter === 'EK') return isEK;
  if (filter === 'FZ') return isFZ;
  if (filter === 'OTHERS') return !isEK && !isFZ;
  return true;
}

export function eventMatchesTerminalScope(event: GateMonitorScopedEvent, terminalFilter: TerminalFilter | string | string[] | undefined | null): boolean {
  const target = normalizeTerminalFilter(terminalFilter);
  if (target === 'ALL') return true;
  const rawTerminal = String(event.terminal || '').trim().toUpperCase().replace(/^(?:TERMINAL|T-?)\s*/i, '');
  const origin = String(event.origin || '').toUpperCase();
  const destination = String(event.destination || '').toUpperCase();
  const isDwc = rawTerminal === 'DWC' || origin.includes('DWC') || origin.includes('OMDW') || destination.includes('DWC') || destination.includes('OMDW');
  if (target === 'DWC') return isDwc;
  if (isDwc) return false;
  return rawTerminal === target;
}

const TERMINAL_FLIGHT_STATUS_PATTERNS: RegExp[] = [
  /departed/i,
  /airborne/i,
  /en[\s-]?route/i,
  /in[\s-]?flight/i,
  /landed/i,
  /\barrived\b/i,
  /cancel/i,
  /divert/i,
  /on[\s-]?block/i,
  /gate[\s-]?closed/i,
  /\b(?:ata|atd)\b/i,
];

/** True when a flight status means the flight already departed, arrived, or was cancelled/diverted. */
export function isTerminalFlightStatus(status?: string | null): boolean {
  const raw = String(status || '').trim();
  if (!raw) return false;
  return TERMINAL_FLIGHT_STATUS_PATTERNS.some((pattern) => pattern.test(raw));
}

export function normalizeShiftFilterValue(shiftFilter: ShiftType | string | string[] | undefined | null): string {
  const raw = Array.isArray(shiftFilter) ? shiftFilter[0] : shiftFilter;
  const value = String(raw || 'CURRENT').trim().toUpperCase();
  if (value === 'MORNING' || value === 'NIGHT' || value === 'ALL') return value;
  return 'CURRENT';
}

/**
 * Match an event to the same DXB shift window used by the live flight feed.
 * CURRENT auto-detects the active shift (Morning 05:00-17:00, Night 17:00-05:00).
 */
export function eventMatchesShiftScope(
  event: GateMonitorScopedEvent,
  shiftFilter: ShiftType | string | string[] | undefined | null,
  referenceNowMs: number = Date.now()
): boolean {
  const shift = normalizeShiftFilterValue(shiftFilter);
  if (shift === 'ALL') return true;
  const scheduledRaw = String(event.scheduledTime || '').trim();
  if (!scheduledRaw) return false;
  const scheduledMs = Date.parse(scheduledRaw);
  if (!Number.isFinite(scheduledMs)) return false;
  const window = getShiftWindow(shift as ShiftType, referenceNowMs);
  return scheduledMs >= window.startMs && scheduledMs < window.endMs;
}

export function describeShiftScope(shiftFilter: ShiftType | string | string[] | undefined | null, referenceNowMs: number = Date.now()): string {
  const shift = normalizeShiftFilterValue(shiftFilter);
  if (shift === 'ALL') return 'All Shifts';
  const window = getShiftWindow(shift as ShiftType, referenceNowMs);
  return `${window.type === 'MORNING' ? 'Morning Shift' : 'Night Shift'} (${window.label})`;
}

export interface GateMonitorAlertEvent extends GateMonitorScopedEvent {
  detectedAt: string;
  previousGate: string;
  newGate: string;
  flightStatus?: string;
}

/**
 * Active alert rule: genuine gate change (not stand-only), flight is not terminal,
 * and the flight is inside the active operational window.
 */
export function isActiveGateChangeAlert(event: GateMonitorAlertEvent, nowMs: number = Date.now()): boolean {
  if ((event.previousGate || '') === (event.newGate || '')) return false;
  if (isTerminalFlightStatus(event.flightStatus)) return false;
  const oneHourMs = 60 * 60 * 1000;
  const fourHoursMs = 4 * 60 * 60 * 1000;
  const scheduledRaw = String(event.scheduledTime || '').trim();
  const scheduledMs = scheduledRaw ? Date.parse(scheduledRaw) : NaN;
  if (Number.isFinite(scheduledMs)) {
    return scheduledMs >= nowMs - oneHourMs && scheduledMs <= nowMs + fourHoursMs;
  }
  const detectedMs = Date.parse(event.detectedAt);
  return Number.isFinite(detectedMs) && detectedMs >= nowMs - fourHoursMs && detectedMs <= nowMs + fourHoursMs;
}

export interface GateAlertCandidate extends GateMonitorAlertEvent {
  eventId: string;
  identityKey?: string;
  flightNumber: string;
  operation: string;
  operationalDate: string;
}

export interface ConsolidatedGateAlert<T extends GateAlertCandidate> {
  key: string;
  originalGate: string;
  latestGate: string;
  changeCount: number;
  firstDetectedAt: string;
  lastDetectedAt: string;
  events: T[];
  latestEvent: T;
}

/** Group active gate-change events for the same flight into one notification. */
export function consolidateActiveGateAlerts<T extends GateAlertCandidate>(events: T[]): ConsolidatedGateAlert<T>[] {
  const groups = new Map<string, T[]>();
  for (const event of events) {
    if (!isActiveGateChangeAlert(event)) continue;
    const key = event.identityKey || `${event.flightNumber}|${event.operationalDate}|${event.operation}`;
    const list = groups.get(key);
    if (list) list.push(event);
    else groups.set(key, [event]);
  }
  const result: ConsolidatedGateAlert<T>[] = [];
  for (const [key, list] of groups) {
    list.sort((a, b) => (Date.parse(a.detectedAt) || 0) - (Date.parse(b.detectedAt) || 0));
    const first = list[0];
    const last = list[list.length - 1];
    result.push({
      key,
      originalGate: first.previousGate || 'Unassigned',
      latestGate: last.newGate || 'Unassigned',
      changeCount: list.length,
      firstDetectedAt: first.detectedAt,
      lastDetectedAt: last.detectedAt,
      events: list,
      latestEvent: last,
    });
  }
  return result.sort((a, b) => (Date.parse(b.lastDetectedAt) || 0) - (Date.parse(a.lastDetectedAt) || 0));
}

export function eventMatchesGateMonitorScope(
  event: GateMonitorScopedEvent,
  airlineFilter: AirlineFilter | string | string[] | undefined | null,
  terminalFilter: TerminalFilter | string | string[] | undefined | null,
  shiftFilter: ShiftType | string | string[] | undefined | null = 'ALL',
  referenceNowMs: number = Date.now()
): boolean {
  return (
    eventMatchesAirlineScope(event, airlineFilter) &&
    eventMatchesTerminalScope(event, terminalFilter) &&
    eventMatchesShiftScope(event, shiftFilter, referenceNowMs)
  );
}

export function describeGateMonitorScope(
  airlineFilter: AirlineFilter | string | string[] | undefined | null,
  terminalFilter: TerminalFilter | string | string[] | undefined | null
): string {
  const airline = normalizeAirlineFilter(airlineFilter);
  const terminal = normalizeTerminalFilter(terminalFilter);
  const airlineLabel = airline === 'EK_FZ' ? 'EK + FZ' : airline === 'EK' ? 'Emirates (EK)' : airline === 'FZ' ? 'flydubai (FZ)' : airline === 'OTHERS' ? 'Global Carriers' : 'All Airlines';
  const terminalLabel = terminal === 'ALL' ? 'All Terminals' : terminal === 'DWC' ? 'DWC Airport' : `Terminal ${terminal}`;
  return `${airlineLabel} · ${terminalLabel}`;
}
