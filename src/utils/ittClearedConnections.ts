/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Cleared ITT Bus connections (pure helpers).
 *
 * Clear sends the sheet rows to the Excel tool, then moves the same rows to
 * this list. The list keeps them after a reload, split into Pending (waiting
 * or on route) and Completed (arrived). An operator can remove one row or the
 * whole list; nothing comes back on its own.
 */

/** Where the browser keeps the cleared connections. */
export const ITT_CLEARED_LIST_STORAGE_KEY = 'ittBusClearedConnections';

/** The list keeps the newest rows only. */
export const ITT_CLEARED_LIST_LIMIT = 500;

export type IttClearedStatus = 'WAITING' | 'ON ROUTE' | 'ARRIVED';

/** One cleared connection: the sheet cells plus the Clear time. */
export interface IttClearedConnection {
  /** Stable key for Remove. */
  id: string;
  /** Time of the Clear that moved this row, in ms. */
  clearedAt: number;
  /** The 18 sheet cells, in the operator log order. */
  cells: string[];
}

export interface IttClearedGroups {
  pending: IttClearedConnection[];
  completed: IttClearedConnection[];
}

type ClearedStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultClearedStorage(): ClearedStorage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The status of one cleared row. It comes from the MANUAL BUS ARRIVED cell. */
export function clearedConnectionStatus(entry: IttClearedConnection): IttClearedStatus {
  const text = String(entry?.cells?.[14] || '').trim().toUpperCase();
  if (text === 'ARRIVED') return 'ARRIVED';
  if (text === 'ON ROUTE') return 'ON ROUTE';
  return 'WAITING';
}

function identityPart(value: unknown): string {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

/** Identity of a sheet row: BY FLT, DEP GATE and STA/ETD. */
export function clearedCellsIdentity(cells: string[]): string {
  return [identityPart(cells?.[3]), identityPart(cells?.[6]), identityPart(cells?.[9])].join('|');
}

/** The same identity for an Action Plan row, before it becomes sheet cells. */
export function clearedPlanIdentity(plan: {
  inboundFlight?: string;
  outboundFlight?: string;
  depGate?: string;
  arrivalTime?: string;
  departureTime?: string;
}): string {
  const flight = plan?.inboundFlight
    ? `${plan.inboundFlight}+${plan.outboundFlight}`
    : plan?.outboundFlight;
  const departure = plan?.departureTime && plan.departureTime !== '—' && plan.departureTime !== '--:--' ? plan.departureTime : '';
  const arrival = plan?.arrivalTime && plan.arrivalTime !== '—' && plan.arrivalTime !== '--:--' ? plan.arrivalTime : '';
  const time = departure || arrival;
  return [identityPart(flight), identityPart(plan?.depGate), identityPart(time)].join('|');
}

/** Pending holds waiting and on-route rows. Completed holds arrivals. */
export function groupClearedConnections(list: IttClearedConnection[]): IttClearedGroups {
  const pending: IttClearedConnection[] = [];
  const completed: IttClearedConnection[] = [];
  for (const entry of Array.isArray(list) ? list : []) {
    if (clearedConnectionStatus(entry) === 'ARRIVED') completed.push(entry);
    else pending.push(entry);
  }
  return { pending, completed };
}

/** Keeps only well-formed entries. A broken list shows nothing, not an error. */
export function normalizeClearedConnections(raw: unknown): IttClearedConnection[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: IttClearedConnection[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Partial<IttClearedConnection>;
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    const clearedAt = Number(entry.clearedAt);
    const cells = Array.isArray(entry.cells) ? entry.cells.map((cell) => String(cell ?? '')) : [];
    if (!id || !Number.isFinite(clearedAt) || clearedAt <= 0 || cells.length === 0) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    result.push({ id, clearedAt, cells });
  }
  return result.sort((a, b) => b.clearedAt - a.clearedAt).slice(0, ITT_CLEARED_LIST_LIMIT);
}

/** Reads the list. An empty or blocked storage gives an empty list. */
export function readIttClearedConnections(storage?: ClearedStorage | null): IttClearedConnection[] {
  const store = storage === undefined ? defaultClearedStorage() : storage;
  if (!store) return [];
  try {
    const raw = store.getItem(ITT_CLEARED_LIST_STORAGE_KEY);
    if (!raw) return [];
    return normalizeClearedConnections(JSON.parse(raw));
  } catch {
    return [];
  }
}

function writeIttClearedConnections(list: IttClearedConnection[], storage?: ClearedStorage | null): void {
  const store = storage === undefined ? defaultClearedStorage() : storage;
  if (!store) return;
  try {
    const safe = normalizeClearedConnections(list);
    if (safe.length === 0) store.removeItem(ITT_CLEARED_LIST_STORAGE_KEY);
    else store.setItem(ITT_CLEARED_LIST_STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // A blocked storage keeps the list in memory only.
  }
}

/**
 * Adds the cleared sheet rows to the list and saves it. The newest clear is
 * first. Two rows with the same cells in one clear keep one entry.
 */
export function appendIttClearedConnections(
  rows: Array<{ cells: string[] }>,
  atMs: number,
  storage?: ClearedStorage | null
): IttClearedConnection[] {
  const clearedAt = Number(atMs);
  const safeAt = Number.isFinite(clearedAt) && clearedAt > 0 ? clearedAt : Date.now();
  const existing = readIttClearedConnections(storage);
  const added: IttClearedConnection[] = [];
  const addedIdentities = new Set<string>();
  const usedIds = new Set(existing.map((entry) => entry.id));
  for (const row of Array.isArray(rows) ? rows : []) {
    const cells = Array.isArray(row?.cells) ? row.cells.map((cell) => String(cell ?? '')) : [];
    if (cells.length === 0) continue;
    const identity = clearedCellsIdentity(cells);
    if (addedIdentities.has(identity)) continue;
    addedIdentities.add(identity);
    let id = `${safeAt}-${cells.join('|')}`;
    let suffix = 1;
    while (usedIds.has(id)) {
      suffix += 1;
      id = `${safeAt}-${suffix}-${cells.join('|')}`;
    }
    usedIds.add(id);
    added.push({ id, clearedAt: safeAt, cells });
  }
  // A row cleared again moves to the top; it does not make a second entry.
  const kept = existing.filter((entry) => !addedIdentities.has(clearedCellsIdentity(entry.cells)));
  const next = normalizeClearedConnections([...added, ...kept]);
  writeIttClearedConnections(next, storage);
  return next;
}

/**
 * Updates matching cleared rows with fresh cells. New rows are added only when
 * addNew is true. Returns the same list reference when nothing changed.
 */
export function upsertIttClearedConnections(
  existing: IttClearedConnection[],
  rows: Array<{ cells: string[] }>,
  atMs: number,
  addNew: boolean,
  storage?: ClearedStorage | null
): IttClearedConnection[] {
  const current = Array.isArray(existing) ? existing : [];
  const clearedAt = Number(atMs);
  const safeAt = Number.isFinite(clearedAt) && clearedAt > 0 ? clearedAt : Date.now();
  const next = current.map((entry) => ({ ...entry, cells: [...entry.cells] }));
  const indexByIdentity = new Map<string, number>();
  next.forEach((entry, index) => indexByIdentity.set(clearedCellsIdentity(entry.cells), index));
  let changed = false;
  for (const row of Array.isArray(rows) ? rows : []) {
    const cells = Array.isArray(row?.cells) ? row.cells.map((cell) => String(cell ?? '')) : [];
    if (cells.length === 0) continue;
    const identity = clearedCellsIdentity(cells);
    const existingIndex = indexByIdentity.get(identity);
    if (existingIndex !== undefined) {
      if (JSON.stringify(next[existingIndex].cells) !== JSON.stringify(cells)) {
        next[existingIndex] = { ...next[existingIndex], cells };
        changed = true;
      }
      continue;
    }
    if (!addNew) continue;
    const entry: IttClearedConnection = {
      id: `${safeAt}-${cells.join('|')}`,
      clearedAt: safeAt,
      cells,
    };
    indexByIdentity.set(identity, next.length);
    next.push(entry);
    changed = true;
  }
  if (!changed) return current;
  const safe = normalizeClearedConnections(next);
  writeIttClearedConnections(safe, storage);
  return safe;
}

/** Removes one cleared row and saves the list. */
export function removeIttClearedConnection(
  id: string,
  storage?: ClearedStorage | null
): IttClearedConnection[] {
  const key = String(id || '').trim();
  const next = readIttClearedConnections(storage).filter((entry) => entry.id !== key);
  writeIttClearedConnections(next, storage);
  return next;
}

/** Removes the whole list and saves the empty result. */
export function clearIttClearedConnections(storage?: ClearedStorage | null): void {
  writeIttClearedConnections([], storage);
}
