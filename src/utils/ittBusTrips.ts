/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ITT Bus trip helpers: types, route labels, GST date/time helpers,
 * universal search haystack, filters, sorting, duration helpers.
 *
 * Bus number is NOT a primary key. Every release creates a new immutable Trip.
 */
export type IttTripStatus = 'In Transit' | 'Arrived';

export type IttBusRouteArea = 'A' | 'C';

export interface IttBusTripAuditEvent {
  id: string;
  action: 'RELEASED' | 'ARRIVED' | 'ESCORT_UPDATED' | 'ESCORT_CLEARED';
  operator: string;
  at: string;
  fromVersion: number;
  toVersion: number;
}

export interface IttBusTrip {
  internalId: string;
  tripId: string; // display ITT-###
  busNumber: string;
  fromArea: IttBusRouteArea;
  toArea: IttBusRouteArea;
  route: string; // "Alpha -> Charlie"
  operationalDate: string; // GST YYYY-MM-DD
  inboundFlight: string;
  outboundFlight: string;
  destination: string;
  gate: string;
  passengerCount: number;
  linkedConnectionIds: string[];
  dispatchPaxSnapshot: number;
  releaseTimestamp: string; // UTC ISO
  arrivalTimestamp: string; // UTC ISO
  releasedBy: string;
  receivedBy: string;
  status: IttTripStatus;
  migrationReviewStatus: 'OK' | 'REVIEW';
  createdAt: string; // UTC ISO
  updatedAt: string; // UTC ISO
  recordVersion: number;
  idempotencyKey?: string;
  idempotencyFingerprint?: string;
  auditEvents: IttBusTripAuditEvent[];
}

export const ITT_TRIP_ID_PREFIX = 'ITT-';

export function formatTripId(counter: number): string {
  const n = Math.max(1, Math.floor(counter));
  return `${ITT_TRIP_ID_PREFIX}${String(n).padStart(3, '0')}`;
}

export function parseTripCounter(tripId: string): number {
  const m = String(tripId || '').match(/^ITT-(\d+)$/i);
  if (!m) return 0;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : 0;
}

export function routeLabel(area: IttBusRouteArea | string): string {
  const v = String(area || '').trim().toUpperCase();
  if (v === 'A' || v === 'ALPHA') return 'Alpha';
  if (v === 'C' || v === 'CHARLIE') return 'Charlie';
  return v || '';
}

export function routeString(from: IttBusRouteArea | string, to: IttBusRouteArea | string): string {
  return `${routeLabel(from)} -> ${routeLabel(to)}`;
}

export function normalizeRouteArea(value: unknown): IttBusRouteArea | '' {
  const v = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (v === 'A' || v === 'ALPHA') return 'A';
  if (v === 'C' || v === 'CHARLIE' || v === 'ECHO') return 'C';
  return '';
}

export function gstHmFromIso(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(date);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
    return `${get('hour')}:${get('minute')}`;
  } catch {
    return '';
  }
}

export function gstDateFromIso(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch {
    return '';
  }
}

export function journeyDurationMinutes(releaseIso: string, arrivalIso: string): number | null {
  if (!releaseIso || !arrivalIso) return null;
  const a = Date.parse(releaseIso);
  const b = Date.parse(arrivalIso);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return Math.round((b - a) / 60000);
}

export function formatDuration(mins: number | null): string {
  if (mins === null || !Number.isFinite(mins)) return '-';
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function tripHaystack(t: IttBusTrip): string {
  const parts = [
    t.tripId, t.internalId, t.busNumber, t.inboundFlight, t.outboundFlight, t.destination,
    t.gate, t.fromArea, t.toArea, t.route, t.status, t.operationalDate,
    t.releasedBy, t.receivedBy, t.releaseTimestamp, t.arrivalTimestamp,
    t.migrationReviewStatus, String(t.passengerCount), String(t.dispatchPaxSnapshot),
    ...(t.linkedConnectionIds || []),
  ];
  return parts.map((p) => String(p || '').toLowerCase()).join(' ');
}

export type IttTripFilter = 'all' | 'intransit' | 'arrived' | 'alpha' | 'charlie' | 'date' | 'route';

export function filterTrips(trips: IttBusTrip[], filter: IttTripFilter, query: string, dateFilter?: string, routeFilter?: string): IttBusTrip[] {
  let list = Array.isArray(trips) ? [...trips] : [];
  const q = String(query || '').trim().toLowerCase();
  if (q) {
    list = list.filter((t) => tripHaystack(t).includes(q));
  }
  switch (filter) {
    case 'intransit':
      list = list.filter((t) => t.status === 'In Transit');
      break;
    case 'arrived':
      list = list.filter((t) => t.status === 'Arrived');
      break;
    case 'alpha':
      list = list.filter((t) => t.fromArea === 'A' || t.toArea === 'A');
      break;
    case 'charlie':
      list = list.filter((t) => t.fromArea === 'C' || t.toArea === 'C');
      break;
    case 'date':
      if (dateFilter) list = list.filter((t) => t.operationalDate === dateFilter || gstDateFromIso(t.releaseTimestamp) === dateFilter);
      break;
    case 'route':
      if (routeFilter) list = list.filter((t) => t.route === routeFilter || `${t.fromArea}->${t.toArea}` === routeFilter);
      break;
    default:
      break;
  }
  // newest release first
  list.sort((a, b) => {
    const ta = Date.parse(a.releaseTimestamp || a.createdAt || '') || 0;
    const tb = Date.parse(b.releaseTimestamp || b.createdAt || '') || 0;
    if (tb !== ta) return tb - ta;
    return (b.recordVersion || 0) - (a.recordVersion || 0);
  });
  return list;
}

export function activeTripsForBus(trips: IttBusTrip[], busNumber: string): IttBusTrip[] {
  const bn = String(busNumber || '').trim().toLowerCase();
  if (!bn) return [];
  return (trips || []).filter((t) => String(t.busNumber || '').trim().toLowerCase() === bn && t.status === 'In Transit');
}

export function hasActiveTrip(trips: IttBusTrip[], busNumber: string): boolean {
  return activeTripsForBus(trips, busNumber).length > 0;
}