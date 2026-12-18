/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Arrival sync helpers for the Excel tool.
 * Filters live arrivals, finds the remote arrival state and reads the
 * first and last ITT Bus for each flight.
 */

import type { DxbRawFlight } from '../types/flight';
import type { IttBusTrip } from './ittBusTrips';
import { gstHmFromIso } from './ittBusTrips';
import { resolveArrivalMapping } from './standGateMapping';
import { FlightNormalizationLookupService } from '../services/FlightNormalizationLookupService';
import { filterByShift, getCurrentDxbShift } from './flightUtils';

export type SyncAirlineFilter = 'EK' | 'FZ' | 'BOTH';
export type SyncStatusFilter = 'ALL' | 'ARRIVED' | 'WILL_ARRIVE';
export type SyncShiftFilter = 'MORNING' | 'NIGHT';

export interface ArrivalSyncFilters {
  airline: SyncAirlineFilter;
  remoteOnly: boolean;
  status: SyncStatusFilter;
  shift: SyncShiftFilter;
}

export interface ArrivalBusRow {
  date: string;
  flightNo: string;
  airline: string;
  origin: string;
  sched: string;
  estOrAct: string;
  stand: string;
  gate: string;
  status: 'ARRIVED' | 'WILL ARRIVE';
  firstBus: string;
  lastBus: string;
  busCount: number;
  isRemote: boolean;
}

export interface ArrivalSyncSummary {
  total: number;
  arrived: number;
  willArrive: number;
  ekArrived: number;
  ekWillArrive: number;
  fzArrived: number;
  fzWillArrive: number;
}

export interface ArrivalSyncResult {
  rows: ArrivalBusRow[];
  summary: ArrivalSyncSummary;
}

export const DEFAULT_ARRIVAL_SYNC_FILTERS: ArrivalSyncFilters = {
  airline: 'BOTH',
  remoteOnly: true,
  status: 'ALL',
  shift: getCurrentDxbShift(),
};

function clockOf(value?: string): string {
  if (!value) return '';
  if (value.includes('T')) return value.substring(11, 16);
  return value;
}

/** Dubai YYYY-MM-DD from an ISO date text. */
export function gstDateFromIsoText(iso?: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return String(iso).slice(0, 10);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dubai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(ms));
    const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch {
    return String(iso).slice(0, 10);
  }
}

/** Dubai YYYY-MM-DD for now, or for now plus one day. */
export function gstDayOffset(days = 0): string {
  return gstDateFromIsoText(new Date(Date.now() + days * 86400000).toISOString());
}

function canonical(raw?: string | null): string {
  if (!raw) return '';
  // Live flights look like "EK 338"; ITT trips look like "EK338".
  // Remove spaces before the lookup so both forms give the same key.
  const compact = String(raw).replace(/\s+/g, '').toUpperCase();
  try {
    return FlightNormalizationLookupService.toCanonicalFlightKey(compact) || compact;
  } catch {
    return compact;
  }
}

function tripStamp(trip: IttBusTrip): string {
  const bus = String(trip.busNumber || '').trim();
  const hm = gstHmFromIso(trip.releaseTimestamp || trip.createdAt || '');
  if (bus && hm) return `${bus} ${hm}`;
  return bus || hm;
}

interface BusSummary {
  first: string;
  last: string;
  firstMs: number;
  lastMs: number;
  count: number;
}

function addBus(map: Map<string, BusSummary>, key: string, stamp: string, ms: number): void {
  const prev = map.get(key);
  if (!prev) {
    map.set(key, { first: stamp, last: stamp, firstMs: ms, lastMs: ms, count: 1 });
    return;
  }
  prev.count += 1;
  if (ms < prev.firstMs) {
    prev.first = stamp;
    prev.firstMs = ms;
  }
  if (ms > prev.lastMs) {
    prev.last = stamp;
    prev.lastMs = ms;
  }
}

/**
 * Collects the first and last bus trips for one flight number.
 * A trip with an operational date matches only that date.
 * A trip with no date matches the flight number on any date.
 */
export function collectBusDetails(trips: IttBusTrip[]): {
  dated: Map<string, BusSummary>;
  undated: Map<string, BusSummary>;
  byFlight: Map<string, BusSummary>;
} {
  const dated = new Map<string, BusSummary>();
  const undated = new Map<string, BusSummary>();
  const byFlight = new Map<string, BusSummary>();
  for (const trip of trips || []) {
    const key = canonical(trip.inboundFlight);
    if (!key) continue;
    const ms = Date.parse(trip.releaseTimestamp || trip.createdAt || '') || 0;
    const stamp = tripStamp(trip);
    if (!stamp) continue;
    const opDate = String(trip.operationalDate || '').trim();
    if (opDate) {
      addBus(dated, `${key}|${opDate}`, stamp, ms);
    } else {
      addBus(undated, key, stamp, ms);
    }
    addBus(byFlight, key, stamp, ms);
  }
  return { dated, undated, byFlight };
}

export function isRemoteArrivalFlight(flight: DxbRawFlight): boolean {
  const mapping = resolveArrivalMapping(
    flight.aircraftParkingPosition,
    flight.gateNumber,
    flight.aircraftTerminal
  );
  return Boolean(mapping.isRemote) || String(flight.aircraftParkingPosition || '').trim().toUpperCase() === 'REMOTE';
}

/** Filters live arrivals and attaches bus details to each row. */
export function buildArrivalSync(
  flights: DxbRawFlight[],
  trips: IttBusTrip[],
  filters: ArrivalSyncFilters
): ArrivalSyncResult {
  const busMaps = collectBusDetails(trips);
  const rowsByKey = new Map<string, ArrivalBusRow>();

  // One shift only: Morning 05:00-17:00 GST or Night 17:00-05:00 GST.
  const shiftFlights = filterByShift(flights || [], filters.shift);

  for (const f of shiftFlights) {
    if (!f || f.arrivalDepartureFlag !== 'A') continue;
    const airline = String(f.airlineCode_iata || '').trim().toUpperCase();
    if (filters.airline === 'EK' && airline !== 'EK') continue;
    if (filters.airline === 'FZ' && airline !== 'FZ') continue;
    if (filters.airline === 'BOTH' && airline !== 'EK' && airline !== 'FZ') continue;

    const remote = isRemoteArrivalFlight(f);
    if (filters.remoteOnly && !remote) continue;

    const status: 'ARRIVED' | 'WILL ARRIVE' = f.actualOnBlockTime ? 'ARRIVED' : 'WILL ARRIVE';
    if (filters.status === 'ARRIVED' && status !== 'ARRIVED') continue;
    if (filters.status === 'WILL_ARRIVE' && status !== 'WILL ARRIVE') continue;

    const date = gstDateFromIsoText(f.scheduledOnblockTime || f.estimatedOnBlockTime || f.actualOnBlockTime);

    const key = canonical(f.flightNumber);
    // One row per flight number and date. The live feed can hold the same flight
    // on more than one day, and it can send more than one update per day.
    const rowKey = `${key}|${date}`;
    const existing = rowsByKey.get(rowKey);
    if (existing) {
      // Prefer the record with real movement data.
      if (existing.status === 'ARRIVED' && status !== 'ARRIVED') continue;
      if (existing.status === status && existing.estOrAct === clockOf(f.actualOnBlockTime || f.estimatedOnBlockTime)) continue;
    }

    const busDated = busMaps.dated.get(`${key}|${date}`);
    const bus = busDated || busMaps.undated.get(key);
    rowsByKey.set(rowKey, {
      date,
      flightNo: f.flightNumber || '',
      airline,
      origin: f.origin_iata || '',
      sched: clockOf(f.scheduledOnblockTime),
      estOrAct: clockOf(f.actualOnBlockTime || f.estimatedOnBlockTime),
      stand: String(f.aircraftParkingPosition || '').trim(),
      gate: f.gateNumber || '',
      status,
      firstBus: bus?.first || '',
      lastBus: bus?.last || '',
      busCount: bus?.count || 0,
      isRemote: remote,
    });
  }

  const rows = Array.from(rowsByKey.values());
  rows.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    const ta = a.sched || '99:99';
    const tb = b.sched || '99:99';
    if (ta !== tb) return ta.localeCompare(tb);
    return a.flightNo.localeCompare(b.flightNo);
  });

  const summary: ArrivalSyncSummary = {
    total: rows.length,
    arrived: rows.filter((r) => r.status === 'ARRIVED').length,
    willArrive: rows.filter((r) => r.status === 'WILL ARRIVE').length,
    ekArrived: rows.filter((r) => r.airline === 'EK' && r.status === 'ARRIVED').length,
    ekWillArrive: rows.filter((r) => r.airline === 'EK' && r.status === 'WILL ARRIVE').length,
    fzArrived: rows.filter((r) => r.airline === 'FZ' && r.status === 'ARRIVED').length,
    fzWillArrive: rows.filter((r) => r.airline === 'FZ' && r.status === 'WILL ARRIVE').length,
  };

  return { rows, summary };
}
