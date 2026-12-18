/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ITT Bus Excel sheet rows (pure helpers).
 *
 * The sheet shows Action Plan connections that move between Alpha (A) and
 * Charlie (C). The Action Plan gives the gates, the staff and the remarks.
 * The bus movement board gives the live state, the stamps, the note and the
 * round trip minutes. Nothing is invented: an empty cell stays empty.
 *
 * One row per connection: inbound flight + outbound flight + date. Two inbounds
 * that connect to the same outbound flight keep their own rows.
 */

import type { IttBusMovementRecord, IttMovementStatus } from '../services/ittMovementAttribution';

export type IttSheetRoute = 'Alpha → Charlie' | 'Charlie → Alpha' | '';

/** The operator log has 18 columns, including ROUTE at index 7. */
export const ITT_SHEET_COLUMN_COUNT = 18;

export interface IttSheetPlanRow {
  /** Shared connection identity: inbound flight, outbound flight and date. */
  connectionKey: string;
  inboundFlight: string;
  outboundFlight: string;
  operationalDate: string;
  destination: string;
  /** Inbound origin airport code, for example 'TAS'. */
  inboundOrigin?: string;
  /** Inbound arrival time (STA), for example '16:40'. */
  arrivalTime?: string;
  departureTime: string;
  /** Connection minutes from the Action Plan, when one exists. */
  connectionMinutes?: number;
  /** Connection time text from the Action Plan, for example '01:05'. */
  connTime?: string;
  arrGate: string;
  depGate: string;
  /** When the plan gate was last written, in ms. 0 means unknown. */
  depGateAtMs: number;
  /** Arrival area label, for example 'Alpha', 'Charlie', 'Golf'. */
  arrivalArea: string;
  /** Departure area letter, 'A' or 'C'. */
  departureArea: string;
  /** Passenger breakdown from the existing formatter, for example 'F1 J2 W3 Y10'. */
  paxInfo: string;
  staff: string;
  note: string;
  isCompleted: boolean;
}

export interface IttBusSheetRow {
  cells: string[];
  route: IttSheetRoute;
  sortKey: string;
}

export interface IttBusSheetParams {
  movements: IttBusMovementRecord[];
  plans: IttSheetPlanRow[];
  busNo: string;
}

/** Where the browser keeps the time of the last Clear. */
export const ITT_SHEET_CLEAR_STORAGE_KEY = 'ittBusSheetClearedAt';

type ClearMarkStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultClearMarkStorage(): ClearMarkStorage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The last Clear time in ms. 0 means the sheet was never cleared. */
export function readIttSheetClearMark(storage?: ClearMarkStorage | null): number {
  const store = storage === undefined ? defaultClearMarkStorage() : storage;
  if (!store) return 0;
  try {
    const value = Number(store.getItem(ITT_SHEET_CLEAR_STORAGE_KEY));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

/** Saves the Clear time, so a reload keeps the cleared sheet empty. */
export function writeIttSheetClearMark(atMs: number, storage?: ClearMarkStorage | null): void {
  const store = storage === undefined ? defaultClearMarkStorage() : storage;
  if (!store) return;
  try {
    const value = Number(atMs);
    if (Number.isFinite(value) && value > 0) {
      store.setItem(ITT_SHEET_CLEAR_STORAGE_KEY, String(value));
    } else {
      store.removeItem(ITT_SHEET_CLEAR_STORAGE_KEY);
    }
  } catch {
    // A blocked storage keeps the sheet cleared in memory only.
  }
}

/**
 * A movement stays off the sheet after Clear until an operator moves it again.
 * Rows cleared once must not come back on their own.
 */
export function isMovementAfterSheetClear(
  movement: { updatedAt?: number } | null | undefined,
  clearedAtMs?: number
): boolean {
  const clearedAt = Number(clearedAtMs);
  if (!Number.isFinite(clearedAt) || clearedAt <= 0) return true;
  const updatedAt = Number(movement?.updatedAt);
  return Number.isFinite(updatedAt) && updatedAt > clearedAt;
}

/** 'Alpha', 'A', 'CHARLIE' and similar map to 'A' or 'C'. Anything else maps to ''. */
function areaToken(value?: string): 'A' | 'C' | '' {
  const text = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (!text) return '';
  if (text === 'A' || text === 'ALPHA' || text.startsWith('ALPHA')) return 'A';
  if (text === 'C' || text === 'CHARLIE' || text.startsWith('CHARLIE')) return 'C';
  return '';
}

/**
 * The direction of the bus: where it arrives (the inbound area) to where it
 * departs (the outbound area). Only the two opposite Alpha/Charlie pairs count.
 */
export function resolveSheetRoute(arrivalArea?: string, departureArea?: string): IttSheetRoute {
  const from = areaToken(arrivalArea);
  const to = areaToken(departureArea);
  if (!from || !to || from === to) return '';
  return from === 'A' ? 'Alpha → Charlie' : 'Charlie → Alpha';
}

/** True when the row status cell says ARRIVED. */
export function isSheetRowCompleted(row: { cells?: string[] } | null | undefined): boolean {
  return String(row?.cells?.[14] || '').trim().toUpperCase() === 'ARRIVED';
}

/** The sheet shows WAITING until a bus exists, ON ROUTE after release, ARRIVED only on a confirmed arrival. */
export function planSheetStatus(status?: IttMovementStatus): 'WAITING' | 'ON ROUTE' | 'ARRIVED' {
  if (status === 'ARRIVED') return 'ARRIVED';
  if (status === 'RELEASED') return 'ON ROUTE';
  return 'WAITING';
}

/**
 * Shows the newer of two values. A tie or an unknown time shows the plan value,
 * because the Action Plan is the gate source of truth.
 */
export function pickNewerValue(
  planValue?: string,
  planAtMs?: number,
  movementValue?: string,
  movementAtMs?: number
): string {
  const plan = typeof planValue === 'string' ? planValue.trim() : '';
  const movement = typeof movementValue === 'string' ? movementValue.trim() : '';
  if (!movement) return plan;
  if (!plan) return movement;
  const planAt = Number.isFinite(planAtMs) ? Number(planAtMs) : 0;
  const movementAt = Number.isFinite(movementAtMs) ? Number(movementAtMs) : 0;
  if (planAt <= 0 || movementAt <= 0) return plan;
  return movementAt > planAt ? movement : plan;
}

/** Clock minutes for a Dubai HH:mm text, or null when it is not a time. */
function clockMinutes(value?: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec((value || '').trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

/** Dubai HH:mm from an ISO stamp. */
function dubaiClockFromIso(iso?: string): string {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(ms)) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dubai',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date(ms));
    const part = (type: string) => parts.find((p) => p.type === type)?.value || '';
    const hour = part('hour') === '24' ? '0' : part('hour');
    return `${hour}:${part('minute')}`;
  } catch {
    return '';
  }
}

/**
 * Minutes left until departure after the recorded AUTO ARRIVAL.
 * Uses the departure time (ETD/STD) minus the arrival clock time.
 */
export function remainingMinutesAfterArrival(
  departureTime?: string,
  arrivedAtIso?: string,
  arrivedAt?: string
): string {
  const dep = clockMinutes(departureTime);
  if (dep === null) return '';
  const arrivalText = dubaiClockFromIso(arrivedAtIso) || (arrivedAt || '').trim();
  const arr = clockMinutes(arrivalText);
  if (arr === null) return '';
  let left = dep - arr;
  if (left < 0) left += 24 * 60;
  return String(left);
}

/** Whole minutes between two ISO stamps. A missing or negative span is no RTT. */
function rttMinutes(releasedIso?: string, arrivedIso?: string): string {
  const start = releasedIso ? Date.parse(releasedIso) : Number.NaN;
  const end = arrivedIso ? Date.parse(arrivedIso) : Number.NaN;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return '';
  return String(Math.round((end - start) / 60000));
}

/** Dubai date and time, for example 13/12/2026 9:24. */
export function getDubaiSheetStamp(iso?: string, fallback?: string): string {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(ms)) return fallback || '';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dubai',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date(ms));
    const part = (type: string) => parts.find((p) => p.type === type)?.value || '';
    const hour = part('hour') === '24' ? '0' : part('hour');
    return `${part('day')}/${part('month')}/${part('year')} ${hour}:${part('minute')}`;
  } catch {
    return fallback || '';
  }
}

function areaLabel(value?: string): string {
  const token = areaToken(value);
  if (token === 'A') return 'Alpha';
  if (token === 'C') return 'Charlie';
  return '';
}

/** Shows the arrival and departure times in the STA/ETD cell. */
function staEtdText(arrival?: string, departure?: string): string {
  const arr = arrival && arrival !== '—' && arrival !== '--:--' ? arrival.trim() : '';
  const dep = departure && departure !== '--:--' ? departure.trim() : '';
  if (arr && dep) return `${arr} / ${dep}`;
  return arr || dep;
}

function dateToken(value?: string): string {
  const text = typeof value === 'string' ? value.trim() : '';
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
}

function departureMinutes(value?: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec((value || '').trim());
  if (!match) return Number.MAX_SAFE_INTEGER;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Connecting time in minutes between the arrival (STA) and the departure (ETD).
 * Uses the Action Plan connection minutes when present, then its HH:MM text,
 * then the two clock times.
 */
export function connectionMinutesValue(plan: IttSheetPlanRow): string {
  if (typeof plan.connectionMinutes === 'number' && Number.isFinite(plan.connectionMinutes) && plan.connectionMinutes >= 0) {
    return String(Math.round(plan.connectionMinutes));
  }
  const conn = /^(\d{1,2}):(\d{2})$/.exec((plan.connTime || '').trim());
  if (conn) return String(Number(conn[1]) * 60 + Number(conn[2]));
  const arr = /^(\d{1,2}):(\d{2})$/.exec((plan.arrivalTime || '').trim());
  const dep = /^(\d{1,2}):(\d{2})$/.exec((plan.departureTime || '').trim());
  if (!arr || !dep) return '';
  const arrMinutes = Number(arr[1]) * 60 + Number(arr[2]);
  const depMinutes = Number(dep[1]) * 60 + Number(dep[2]);
  let diff = depMinutes - arrMinutes;
  if (diff < 0) diff += 24 * 60;
  return String(diff);
}

/**
 * Builds the sheet rows: every eligible Action Plan connection plus every
 * movement that no plan holds. A movement with no date joins a plan only when
 * that flight has exactly one unmatched plan candidate; otherwise it stays
 * unmatched and the plan row shows WAITING with no stamps.
 */
export function buildIttBusSheetRows(params: IttBusSheetParams): IttBusSheetRow[] {
  const busNo = (params.busNo || '').trim();
  const movements = Array.isArray(params.movements) ? params.movements : [];
  const plans = Array.isArray(params.plans) ? params.plans : [];

  const eligiblePlans: IttSheetPlanRow[] = [];
  const seenConnections = new Set<string>();
  for (const plan of plans) {
    if (!plan || plan.isCompleted) continue;
    if (!resolveSheetRoute(plan.arrivalArea, plan.departureArea)) continue;
    if (!plan.connectionKey || seenConnections.has(plan.connectionKey)) continue;
    seenConnections.add(plan.connectionKey);
    eligiblePlans.push(plan);
  }

  const datedMovements = movements.filter((m) => dateToken(m.operationalDate) !== '');
  const undatedMovements = movements.filter((m) => dateToken(m.operationalDate) === '');
  const usedMovementKeys = new Set<string>();
  const rows: IttBusSheetRow[] = [];

  const plansPerOutbound = new Map<string, number>();
  for (const plan of eligiblePlans) {
    const flight = (plan.outboundFlight || '').trim().toUpperCase();
    plansPerOutbound.set(flight, (plansPerOutbound.get(flight) || 0) + 1);
  }

  for (const plan of eligiblePlans) {
    const flight = (plan.outboundFlight || '').trim().toUpperCase();
    const date = dateToken(plan.operationalDate);
    let movement = datedMovements.find(
      (m) =>
        m.outboundFlight.trim().toUpperCase() === flight &&
        dateToken(m.operationalDate) === date &&
        !usedMovementKeys.has(m.flightKey)
    );
    if (!movement && date) {
      const candidates = undatedMovements.filter(
        (m) => m.outboundFlight.trim().toUpperCase() === flight && !usedMovementKeys.has(m.flightKey)
      );
      const hasDatedMovement = datedMovements.some(
        (m) => m.outboundFlight.trim().toUpperCase() === flight
      );
      if (!hasDatedMovement && candidates.length === 1 && (plansPerOutbound.get(flight) || 0) === 1) {
        movement = candidates[0];
      }
    }
    if (movement) usedMovementKeys.add(movement.flightKey);

    const route = resolveSheetRoute(plan.arrivalArea, plan.departureArea);
    const originCode = (plan.inboundOrigin || '').trim().toUpperCase();
    const destinationCode = (plan.destination || movement?.destination || '').trim().toUpperCase();
    const destinationCity =
      originCode && destinationCode
        ? `${originCode}-${destinationCode}`
        : destinationCode || originCode;
    const depGate = pickNewerValue(plan.depGate, plan.depGateAtMs, movement?.gate, movement?.updatedAt);
    const escort = (movement?.escortedBy || '').trim();
    const note = (plan.note || '').trim();
    const arrivalLocation = areaLabel(plan.arrivalArea);

    rows.push({
      route,
      sortKey: `${departureMinutes(plan.departureTime)}|${plan.outboundFlight}`,
      cells: [
        busNo,
        getDubaiSheetStamp(movement?.releasedAtIso, movement?.releasedAt),
        destinationCity,
        plan.inboundFlight
          ? `${plan.inboundFlight}+${plan.outboundFlight}`
          : plan.outboundFlight || '',
        connectionMinutesValue(plan),
        plan.arrGate || '',
        depGate,
        route,
        plan.paxInfo || '',
        staEtdText(plan.arrivalTime, plan.departureTime),
        escort,
        note,
        arrivalLocation,
        staEtdText(plan.arrivalTime, plan.departureTime),
        planSheetStatus(movement?.movementStatus),
        rttMinutes(movement?.releasedAtIso, movement?.arrivedAtIso),
        getDubaiSheetStamp(movement?.arrivedAtIso, movement?.arrivedAt),
        remainingMinutesAfterArrival(plan.departureTime, movement?.arrivedAtIso, movement?.arrivedAt),
      ],
    });
  }

  for (const movement of movements) {
    if (usedMovementKeys.has(movement.flightKey)) continue;
    const route = resolveSheetRoute(movement.routeFrom, movement.routeTo);
    if (!route) continue;
    rows.push({
      route,
      sortKey: `${departureMinutes(movement.departureTime)}|${movement.outboundFlight}`,
      cells: [
        busNo,
        getDubaiSheetStamp(movement.releasedAtIso, movement.releasedAt),
        movement.destination || '',
        movement.outboundFlight || '',
        '',
        '',
        movement.gate || '',
        route,
        movement.totalPax > 0 ? String(movement.totalPax) : '',
        staEtdText('', movement.departureTime),
        (movement.escortedBy || '').trim(),
        '',
        areaLabel(movement.routeFrom),
        movement.departureTime && movement.departureTime !== '--:--' ? movement.departureTime : '',
        planSheetStatus(movement.movementStatus),
        rttMinutes(movement.releasedAtIso, movement.arrivedAtIso),
        getDubaiSheetStamp(movement.arrivedAtIso, movement.arrivedAt),
        remainingMinutesAfterArrival(movement.departureTime, movement.arrivedAtIso, movement.arrivedAt),
      ],
    });
  }

  rows.sort((a, b) => {
    const [aMinutes, aFlight] = a.sortKey.split('|');
    const [bMinutes, bFlight] = b.sortKey.split('|');
    const diff = Number(aMinutes) - Number(bMinutes);
    if (diff !== 0) return diff;
    return aFlight.localeCompare(bFlight);
  });

  return rows;
}
