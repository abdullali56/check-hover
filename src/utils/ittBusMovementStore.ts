/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Shared ITT Bus movement store (Released -> Arrived, A <-> C).
 * Server is the source of truth. This store receives WebSocket updates
 * (from useChatSocket) and REST fetches, then notifies the tool.
 *
 * Updates are revision-aware: an older revision never replaces a newer one.
 * A snapshot is accepted only when its server snapshotVersion is not older.
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type {
  IttBusMovementRecord,
  IttBusRouteArea,
  IttMovementStatus,
} from '../services/ittMovementAttribution';

export type { IttBusRouteArea, IttMovementStatus };
export type IttBusMovement = IttBusMovementRecord;

export function ittMovementKey(outboundFlight: string, gate: string): string {
  return `${(outboundFlight || '').trim().toUpperCase().replace(/\s+/g, '')}|${(gate || '').trim().toUpperCase().replace(/\s+/g, '')}`;
}

/** Same flight and gate on two dates are two movements, so the date joins the identity. */
export function ittMovementIdentity(movement: { flightKey: string; operationalDate?: string }): string {
  return `${movement.flightKey}|${(movement.operationalDate || '').trim()}`;
}

export function ittMovementRevision(movement: { revision?: number }): number {
  const value = Number(movement.revision);
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

let movements: IttBusMovement[] = [];
let snapshotVersion = 0;
let connected = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function normalize(list: unknown): IttBusMovement[] {
  if (!Array.isArray(list)) return [];
  return list.filter(
    (m): m is IttBusMovement =>
      Boolean(m && typeof m === 'object' && typeof (m as IttBusMovement).flightKey === 'string')
  );
}

function sortMovements(list: IttBusMovement[]): IttBusMovement[] {
  return [...list].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export const IttBusMovementStore = {
  getSnapshot(): IttBusMovement[] {
    return movements;
  },
  getSnapshotVersion(): number {
    return snapshotVersion;
  },
  isConnected(): boolean {
    return connected;
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  setConnected(next: boolean) {
    if (connected === next) return;
    connected = next;
    emit();
  },
  applySnapshot(list: unknown, version?: number): boolean {
    const nextVersion = Number(version);
    if (Number.isFinite(nextVersion) && nextVersion > 0) {
      if (nextVersion < snapshotVersion) return false;
      snapshotVersion = nextVersion;
    }
    movements = sortMovements(normalize(list));
    emit();
    return true;
  },
  applyUpdate(list: unknown): void {
    const incoming = normalize(list);
    if (incoming.length === 0) return;
    const byIdentity = new Map(movements.map((m) => [ittMovementIdentity(m), m]));
    let changed = false;
    incoming.forEach((m) => {
      const id = ittMovementIdentity(m);
      const previous = byIdentity.get(id);
      if (previous && ittMovementRevision(previous) >= ittMovementRevision(m)) return;
      byIdentity.set(id, m);
      changed = true;
    });
    if (!changed) return;
    movements = sortMovements(Array.from(byIdentity.values()));
    emit();
  },
  async refreshFromServer(): Promise<void> {
    try {
      const res = await fetch('/api/itt-bus/movements', { headers: { 'Cache-Control': 'no-store' } });
      if (!res.ok) return;
      const payload = await res.json();
      if (Array.isArray(payload?.movements)) {
        IttBusMovementStore.applySnapshot(payload.movements, payload?.snapshotVersion);
      }
    } catch {
      // Socket updates will fill the store when available.
    }
  },
};

export function useIttBusMovements(): IttBusMovement[] {
  const subscribe = useCallback((cb: () => void) => IttBusMovementStore.subscribe(cb), []);
  const getSnapshot = useCallback(() => IttBusMovementStore.getSnapshot(), []);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useIttBusConnected(): boolean {
  const subscribe = useCallback((cb: () => void) => IttBusMovementStore.subscribe(cb), []);
  const getSnapshot = useCallback(() => IttBusMovementStore.isConnected(), []);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export interface SaveIttMovementInput {
  outboundFlight: string;
  gate: string;
  area: IttBusRouteArea;
  destination?: string;
  departureTime?: string;
  totalPax?: number;
  operationalDate?: string;
  movementStatus: IttMovementStatus;
  routeFrom?: IttBusRouteArea | '';
  routeTo?: IttBusRouteArea | '';
  escortedBy?: string;
  clearEscort?: boolean;
  expectedRevision: number;
}

export interface SaveIttMovementResult {
  ok: boolean;
  /** Server saved the change but could not confirm the read-back (HTTP 202). */
  unconfirmed?: boolean;
  /** The saved record moved on. The tool reloads the latest records. */
  conflict?: boolean;
  message?: string;
  error?: string;
}

export type IttBusClearScope = 'all' | 'completed';

export interface ClearIttBusMovementsResult {
  ok: boolean;
  /** How many board rows the server deleted. */
  cleared?: number;
  error?: string;
}

/** Deletes board rows on the server, so a cleared row cannot come back. */
export async function clearIttBusMovements(
  operatorId: string,
  scope: IttBusClearScope = 'all'
): Promise<ClearIttBusMovementsResult> {
  try {
    const res = await fetch('/api/itt-bus/movements/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-operator-id': operatorId },
      body: JSON.stringify({ scope }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: payload?.error || 'Could not clear the board. Nothing changed.' };
    }
    if (Array.isArray(payload?.movements)) {
      IttBusMovementStore.applySnapshot(payload.movements, payload?.snapshotVersion);
    }
    const cleared = Number(payload?.cleared);
    return { ok: true, cleared: Number.isFinite(cleared) && cleared >= 0 ? cleared : 0 };
  } catch {
    return { ok: false, error: 'Could not clear the board. Check the connection and try again.' };
  }
}

export async function saveIttBusMovement(
  operatorId: string,
  input: SaveIttMovementInput
): Promise<SaveIttMovementResult> {
  try {
    const res = await fetch('/api/itt-bus/movements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-operator-id': operatorId },
      body: JSON.stringify(input),
    });
    const payload = await res.json().catch(() => ({}));

    if (res.status === 202) {
      if (payload?.movement) IttBusMovementStore.applyUpdate([payload.movement]);
      return { ok: true, unconfirmed: true, message: payload?.message || 'Saved. Refresh to confirm.' };
    }

    if (res.status === 409) {
      await IttBusMovementStore.refreshFromServer();
      return { ok: false, conflict: true, error: payload?.error || 'This flight changed. Reload and try again.' };
    }

    if (!res.ok) {
      return { ok: false, error: payload?.error || 'Could not save movement.' };
    }

    if (Array.isArray(payload?.movements)) {
      IttBusMovementStore.applySnapshot(payload.movements, payload?.snapshotVersion);
    } else if (payload?.movement) {
      IttBusMovementStore.applyUpdate([payload.movement]);
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Could not save movement. Check the connection and try again.' };
  }
}
