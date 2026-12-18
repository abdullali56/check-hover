/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Shared ITT Bus trip store. Server is source of truth.
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { IttBusTrip } from './ittBusTrips';

let trips: IttBusTrip[] = [];
let collectionVersion = 0;
let connected = false;
type SyncStatus = 'connected' | 'reconciling' | 'disconnected' | 'error';
let syncStatus: SyncStatus = 'disconnected';
const listeners = new Set<() => void>();

function emit() { listeners.forEach((l) => l()); }

function normalize(list: unknown): IttBusTrip[] {
  if (!Array.isArray(list)) return [];
  return list.filter((t): t is IttBusTrip => Boolean(t && typeof t === 'object' && typeof (t as IttBusTrip).tripId === 'string'));
}

function sortTrips(list: IttBusTrip[]): IttBusTrip[] {
  return [...list].sort((a, b) => {
    const ta = Date.parse(a.releaseTimestamp || a.createdAt || '') || 0;
    const tb = Date.parse(b.releaseTimestamp || b.createdAt || '') || 0;
    if (tb !== ta) return tb - ta;
    return (b.recordVersion || 0) - (a.recordVersion || 0);
  });
}

export const IttBusTripStore = {
  getSnapshot(): IttBusTrip[] { return trips; },
  getCollectionVersion(): number { return collectionVersion; },
  isConnected(): boolean { return connected; },
  getSyncStatus(): SyncStatus { return syncStatus; },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  setConnected(next: boolean) {
    connected = next;
    syncStatus = next ? 'connected' : 'disconnected';
    emit();
  },
  applySnapshot(list: unknown, version?: number): boolean {
    const nextVersion = Number(version);
    if (Number.isFinite(nextVersion) && nextVersion > 0) {
      if (nextVersion < collectionVersion) return false;
      collectionVersion = nextVersion;
    }
    trips = sortTrips(normalize(list));
    emit();
    return true;
  },
  applyUpdate(list: unknown): void {
    const incoming = normalize(list);
    if (incoming.length === 0) return;
    const byId = new Map(trips.map((t) => [t.tripId, t]));
    let changed = false;
    incoming.forEach((t) => {
      const prev = byId.get(t.tripId);
      if (prev && (prev.recordVersion || 0) >= (t.recordVersion || 0)) return;
      byId.set(t.tripId, t);
      changed = true;
    });
    if (!changed) return;
    trips = sortTrips(Array.from(byId.values()));
    emit();
  },
  async refreshFromServer(): Promise<void> {
    if (connected) { syncStatus = 'reconciling'; emit(); }
    try {
      const res = await fetch('/api/itt-bus/trips', { headers: { 'Cache-Control': 'no-store' } });
      if (!res.ok) { if (connected) { syncStatus = 'error'; emit(); } return; }
      const payload = await res.json();
      if (Array.isArray(payload?.trips)) {
        IttBusTripStore.applySnapshot(payload.trips, payload?.collectionVersion ?? payload?.snapshotVersion);
      }
      if (connected) { syncStatus = 'connected'; emit(); }
    } catch {
      if (connected) { syncStatus = 'error'; emit(); }
    }
  },
};

export function useIttBusTrips(): IttBusTrip[] {
  const subscribe = useCallback((cb: () => void) => IttBusTripStore.subscribe(cb), []);
  const getSnapshot = useCallback(() => IttBusTripStore.getSnapshot(), []);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useIttBusTripsConnected(): boolean {
  const subscribe = useCallback((cb: () => void) => IttBusTripStore.subscribe(cb), []);
  const getSnapshot = useCallback(() => IttBusTripStore.isConnected(), []);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useIttBusTripsSyncStatus(): string {
  const subscribe = useCallback((cb: () => void) => IttBusTripStore.subscribe(cb), []);
  const getSnapshot = useCallback(() => IttBusTripStore.getSyncStatus(), []);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export interface ReleaseTripInput {
  busNumber: string;
  fromArea: string;
  toArea: string;
  inboundFlight?: string;
  outboundFlight?: string;
  destination?: string;
  gate?: string;
  passengerCount?: number;
  operationalDate?: string;
  linkedConnectionIds?: string[];
  force?: boolean;
  idempotencyKey: string;
}

export interface ReleaseTripResult {
  ok: boolean;
  trip?: IttBusTrip;
  activeTrip?: IttBusTrip;
  busActive?: boolean;
  conflict?: boolean;
  error?: string;
  unconfirmed?: boolean;
}

export interface ArriveTripResult {
  ok: boolean;
  trip?: IttBusTrip;
  alreadyArrived?: boolean;
  conflict?: boolean;
  error?: string;
  unconfirmed?: boolean;
}

export async function releaseTrip(operatorId: string, input: ReleaseTripInput): Promise<ReleaseTripResult> {
  try {
    const res = await fetch('/api/itt-bus/trips/release', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-operator-id': operatorId },
      body: JSON.stringify(input),
    });
    const payload = await res.json().catch(() => ({}));
    if (res.status === 409 && payload?.code === 'BUS_ACTIVE') {
      return { ok: false, busActive: true, activeTrip: payload?.activeTrip, error: payload?.error };
    }
    if (res.status === 409) {
      await IttBusTripStore.refreshFromServer();
      return { ok: false, conflict: true, error: payload?.error || 'Trip changed. Reload and try again.' };
    }
    if (res.status === 202) {
      if (payload?.trip) IttBusTripStore.applyUpdate([payload.trip]);
      return { ok: true, unconfirmed: true, trip: payload?.trip };
    }
    if (!res.ok) {
      return { ok: false, error: payload?.error || 'Could not release bus.' };
    }
    if (Array.isArray(payload?.trips)) {
      IttBusTripStore.applySnapshot(payload.trips, payload?.collectionVersion ?? payload?.snapshotVersion);
    } else if (payload?.trip) {
      IttBusTripStore.applyUpdate([payload.trip]);
    }
    return { ok: true, trip: payload?.trip };
  } catch {
    return { ok: false, error: 'Could not release bus. Check the connection and try again.' };
  }
}

export async function arriveTrip(operatorId: string, tripId: string, idempotencyKey?: string, recordVersion?: number): Promise<ArriveTripResult> {
  try {
    const res = await fetch(`/api/itt-bus/trips/${encodeURIComponent(tripId)}/arrive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-operator-id': operatorId },
      body: JSON.stringify({ idempotencyKey, recordVersion }),
    });
    const payload = await res.json().catch(() => ({}));
    if (payload?.code === 'ALREADY_ARRIVED') {
      return { ok: false, alreadyArrived: true, trip: payload?.trip, error: payload?.error };
    }
    if (res.status === 409) {
      await IttBusTripStore.refreshFromServer();
      return { ok: false, conflict: true, error: payload?.error || 'Trip changed. Reload and try again.' };
    }
    if (res.status === 202) {
      if (payload?.trip) IttBusTripStore.applyUpdate([payload.trip]);
      return { ok: true, unconfirmed: true, trip: payload?.trip };
    }
    if (!res.ok) {
      return { ok: false, error: payload?.error || 'Could not mark arrived.' };
    }
    if (Array.isArray(payload?.trips)) {
      IttBusTripStore.applySnapshot(payload.trips, payload?.collectionVersion ?? payload?.snapshotVersion);
    } else if (payload?.trip) {
      IttBusTripStore.applyUpdate([payload.trip]);
    }
    return { ok: true, trip: payload?.trip };
  } catch {
    return { ok: false, error: 'Could not mark arrived. Check the connection and try again.' };
  }
}