/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ITT Bus movement attribution (pure helpers).
 *
 * One movement has three separate roles:
 * - releasedBy: operator who released the bus (first WAITING -> RELEASED)
 * - arrivedBy: operator who recorded the arrival (first RELEASED -> ARRIVED)
 * - escortedBy: staff member typed by an operator, never copied from arrivedBy
 *
 * Saved attribution, saved times and a locked route are never overwritten.
 * Legacy rows keep their HH:mm values; no ISO time or name is invented.
 */

export type IttMovementStatus = 'WAITING' | 'RELEASED' | 'ARRIVED';
export type IttBusRouteArea = 'A' | 'C';

export interface IttBusMovementRecord {
  flightKey: string;
  outboundFlight: string;
  gate: string;
  area: IttBusRouteArea;
  destination: string;
  departureTime: string;
  totalPax: number;
  operationalDate?: string;
  movementStatus: IttMovementStatus;
  releasedAt: string;
  arrivedAt: string;
  releasedAtIso?: string;
  arrivedAtIso?: string;
  routeFrom: IttBusRouteArea | '';
  routeTo: IttBusRouteArea | '';
  releasedBy?: string;
  arrivedBy?: string;
  escortedBy?: string;
  updatedBy: string;
  updatedAt: number;
  revision?: number;
}

export interface IttMovementAttributionInput {
  movementStatus: IttMovementStatus;
  escortedBy?: string;
  clearEscort?: boolean;
}

export interface IttMovementAttribution {
  releasedBy: string;
  arrivedBy: string;
  escortedBy: string;
  releasedAtIso: string;
  arrivedAtIso: string;
  releasedAt: string;
  arrivedAt: string;
  updatedBy: string;
  updatedAt: number;
}

export const ITT_ESCORT_MAX_LENGTH = 40;

/** True for a valid two-way route: both sides A or C, and the sides differ. */
export function isValidRoute(
  from: unknown,
  to: unknown
): from is IttBusRouteArea {
  const f = typeof from === 'string' ? from.trim().toUpperCase() : '';
  const t = typeof to === 'string' ? to.trim().toUpperCase() : '';
  if (f !== 'A' && f !== 'C') return false;
  if (t !== 'A' && t !== 'C') return false;
  return f !== t;
}

export function normalizeRouteArea(value: unknown): IttBusRouteArea | '' {
  const v = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (v === 'A' || v === 'ALPHA') return 'A';
  if (v === 'C' || v === 'ECHO') return 'C';
  return '';
}

/** Gulf Standard Time (UTC+4) HH:mm for an ISO timestamp. Empty when not an ISO date. */
export function gstHmFromIso(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dubai',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '00';
    return `${getPart('hour')}:${getPart('minute')}`;
  } catch {
    return '';
  }
}

/** Gulf Standard Time (UTC+4) YYYY-MM-DD for an ISO timestamp. */
export function gstDateFromIso(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dubai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '';
    return `${getPart('year')}-${getPart('month')}-${getPart('day')}`;
  } catch {
    return '';
  }
}

const MONTHS: Record<string, string> = {
  JAN: '01',
  FEB: '02',
  MAR: '03',
  APR: '04',
  MAY: '05',
  JUN: '06',
  JUL: '07',
  AUG: '08',
  SEP: '09',
  OCT: '10',
  NOV: '11',
  DEC: '12',
};

/**
 * Normalises a report date such as `13DEC` or `2026-12-13` to a GST `YYYY-MM-DD`.
 * The year is taken from `referenceIso` (server time), never from a browser press.
 * A date more than 6 months ahead belongs to the previous year.
 */
export function normalizeOperationalDate(raw: unknown, referenceIso: string): string {
  const value = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (!value) return '';
  const isoMatch = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  const match = value.match(/^(\d{1,2})([A-Z]{3})$/);
  if (!match) return '';
  const day = String(Number(match[1])).padStart(2, '0');
  const month = MONTHS[match[2]];
  if (!month || Number(day) < 1 || Number(day) > 31) return '';
  const referenceDate = gstDateFromIso(referenceIso);
  const year = Number((referenceDate || '1970-01-01').slice(0, 4));
  const candidate = `${year}-${month}-${day}`;
  if (!referenceDate) return candidate;
  const diffDays = (Date.parse(candidate) - Date.parse(referenceDate)) / 86400000;
  if (diffDays > 183) return `${year - 1}-${month}-${day}`;
  return candidate;
}

export function validateEscortName(raw: unknown): { ok: true; value?: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: undefined };
  if (typeof raw !== 'string') return { ok: false, error: 'Escort name must be text.' };
  const value = raw.trim();
  if (!value) return { ok: true, value: '' };
  if (value.length > ITT_ESCORT_MAX_LENGTH) {
    return { ok: false, error: `Escort name must be ${ITT_ESCORT_MAX_LENGTH} characters or fewer.` };
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    return { ok: false, error: 'Escort name has invalid characters.' };
  }
  return { ok: true, value };
}

/**
 * Applies the first-transition rules. Saved names and times win.
 * The caller validates the transition and the route before it calls this.
 */
export function applyMovementAttribution(
  existing: IttBusMovementRecord | undefined,
  input: IttMovementAttributionInput,
  operatorName: string,
  serverNowIso: string
): IttMovementAttribution {
  const previousStatus: IttMovementStatus = existing?.movementStatus || 'WAITING';
  const firstRelease = input.movementStatus === 'RELEASED' && previousStatus === 'WAITING';
  const firstArrival = input.movementStatus === 'ARRIVED' && previousStatus === 'RELEASED';

  // No backfill: a legacy timestamp without an ISO value keeps the ISO field empty.
  const releasedAtIso = existing?.releasedAtIso || (firstRelease ? serverNowIso : '');
  const arrivedAtIso = existing?.arrivedAtIso || (firstArrival ? serverNowIso : '');

  const releasedBy = existing?.releasedBy || (firstRelease ? operatorName : '');
  const arrivedBy = existing?.arrivedBy || (firstArrival ? operatorName : '');

  let escortedBy = existing?.escortedBy || '';
  if (input.clearEscort) {
    escortedBy = '';
  } else if (typeof input.escortedBy === 'string' && input.escortedBy.trim()) {
    escortedBy = input.escortedBy.trim();
  }

  return {
    releasedBy,
    arrivedBy,
    escortedBy,
    releasedAtIso,
    arrivedAtIso,
    releasedAt: releasedAtIso ? gstHmFromIso(releasedAtIso) : existing?.releasedAt || '',
    arrivedAt: arrivedAtIso ? gstHmFromIso(arrivedAtIso) : existing?.arrivedAt || '',
    updatedBy: operatorName,
    updatedAt: Date.now(),
  };
}

/**
 * One identity for a flight on the Monitor board: flight number plus operational date.
 * The gate is never part of it, so a gate change cannot create a second row.
 * A missing date gives `|?` and is never filled with today's date.
 */
export function movementIdentityKey(outboundFlight: string, operationalDate?: string): string {
  const flight = typeof outboundFlight === 'string' ? outboundFlight.trim().toUpperCase() : '';
  const date = typeof operationalDate === 'string' ? operationalDate.trim() : '';
  return `${flight}|${date || '?'}`;
}

export interface GroupedMovement {
  movement: IttBusMovementRecord;
  hiddenRecords: IttBusMovementRecord[];
  hiddenArrivedAt: string;
  /** True when another later record of the same flight has a different date. */
  isEarlierDate: boolean;
}

/**
 * Monitor presentation only. One row per flight, newest write first.
 * A record with an empty date folds into the kept row of the same flight.
 * A record with a different known date keeps its own row, marked as an earlier date.
 * History is not removed: hidden records travel with the kept row.
 */
export function groupMovementsByFlight(records: IttBusMovementRecord[]): GroupedMovement[] {
  const sorted = records.slice().sort((a, b) => {
    const byTime = (b.updatedAt || 0) - (a.updatedAt || 0);
    if (byTime !== 0) return byTime;
    return (b.revision || 0) - (a.revision || 0);
  });

  const groups: GroupedMovement[] = [];
  const byFlight = new Map<string, GroupedMovement[]>();

  for (const record of sorted) {
    const flight = typeof record.outboundFlight === 'string' ? record.outboundFlight.trim().toUpperCase() : '';
    const date = typeof record.operationalDate === 'string' ? record.operationalDate.trim() : '';
    const kept = byFlight.get(flight) || [];
    const sameDate = date ? kept.find((g) => (g.movement.operationalDate || '').trim() === date) : undefined;

    if (sameDate) {
      sameDate.hiddenRecords.push(record);
      if (record.movementStatus === 'ARRIVED' && record.arrivedAt) sameDate.hiddenArrivedAt = record.arrivedAt;
      continue;
    }

    // An undated record joins the kept rows of its flight instead of making a new row.
    if (!date && kept.length > 0) {
      const head = kept[0];
      head.hiddenRecords.push(record);
      if (record.movementStatus === 'ARRIVED' && record.arrivedAt && !head.hiddenArrivedAt) {
        head.hiddenArrivedAt = record.arrivedAt;
      }
      continue;
    }

    const group: GroupedMovement = {
      movement: record,
      hiddenRecords: [],
      hiddenArrivedAt: record.movementStatus === 'ARRIVED' ? record.arrivedAt || '' : '',
      // A dated row is an earlier date when a newer kept row of the flight exists.
      isEarlierDate: Boolean(date) && kept.some((g) => (g.movement.operationalDate || '').trim() !== date),
    };
    groups.push(group);
    kept.push(group);
    byFlight.set(flight, kept);
  }

  return groups;
}

/** True when the flight is already on the board, matched by flight and date, never by gate. */
export function isFlightOnBoard(
  outboundFlight: string,
  operationalDate: string | undefined,
  records: IttBusMovementRecord[]
): boolean {
  const flight = typeof outboundFlight === 'string' ? outboundFlight.trim().toUpperCase() : '';
  const date = typeof operationalDate === 'string' ? operationalDate.trim() : '';
  return records.some((record) => {
    const recordFlight = typeof record.outboundFlight === 'string' ? record.outboundFlight.trim().toUpperCase() : '';
    if (recordFlight !== flight) return false;
    if (!date) return true;
    const recordDate = typeof record.operationalDate === 'string' ? record.operationalDate.trim() : '';
    if (!recordDate) return true;
    return recordDate === date;
  });
}

export type IttMovementTransition = 'release' | 'arrive' | 'metadata' | 'invalid';

/** WAITING -> RELEASED -> ARRIVED only. A repeated status is metadata only. */
export function checkMovementTransition(
  previousStatus: IttMovementStatus | undefined,
  requestedStatus: IttMovementStatus
): IttMovementTransition {
  const previous = previousStatus || 'WAITING';
  if (previous === 'ARRIVED' && requestedStatus === 'RELEASED') return 'invalid';
  if (previous === 'RELEASED' && requestedStatus === 'ARRIVED') return 'arrive';
  if (previous === 'WAITING' && requestedStatus === 'RELEASED') return 'release';
  if (previous === 'ARRIVED' && requestedStatus === 'ARRIVED') return 'metadata';
  if (previous === 'RELEASED' && requestedStatus === 'RELEASED') return 'metadata';
  return 'invalid';
}
