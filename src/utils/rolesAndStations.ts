import { useEffect, useState } from 'react';

export const DEFAULT_OPERATIONAL_ROLES = [
  'SUPERVISOR',
  'AGENT',
  'GATE SUPERVISOR',
  'TCC',
  'MANAGER',
  'ASO',
  'TCC SUPERVISOR',
  'TCC ASO',
  'GATE ASO',
];

export const DEFAULT_DUTY_STATIONS = [
  'Terminal 3 Concourse A',
  'Terminal 3 Concourse B',
  'Terminal 3 Concourse C',
  'ALPHA',
  'GOLF',
  'H1',
  'JULIET',
  'QUEBEC SOUTH',
  'QUEBEC NORTH',
  'REMOTE',
];

const ROLES_STORAGE_KEY = 'dxb_aocc_roles_list_v2';
const STATIONS_STORAGE_KEY = 'dxb_aocc_stations_list_v2';
const UPDATE_EVENT = 'dxb_directories_updated';

function notifyChange() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(UPDATE_EVENT));
  }
}

let inFlightDirectoriesSync: Promise<void> | null = null;
let lastDirectoriesSyncAt = 0;

// Fetch directories from server API on boot and cache locally
export async function fetchAndSyncDirectories(force = false) {
  if (!force && inFlightDirectoriesSync) {
    return inFlightDirectoriesSync;
  }
  if (!force && Date.now() - lastDirectoriesSyncAt < 5000) {
    return;
  }

  inFlightDirectoriesSync = (async () => {
    try {
      const res = await fetch('/api/directories');
      const data = await res.json();
      if (data.success) {
        lastDirectoriesSyncAt = Date.now();
        updateLocalDirectories(data.roles, data.stations);
      }
    } catch {
      // ignore
    } finally {
      inFlightDirectoriesSync = null;
    }
  })();

  return inFlightDirectoriesSync;
}

export function getAvailableRoles(): string[] {
  try {
    const saved = localStorage.getItem(ROLES_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  return DEFAULT_OPERATIONAL_ROLES;
}

export function saveAvailableRoles(roles: string[], syncToServer = true) {
  try {
    const cleaned = Array.from(new Set(roles.map((r) => r.trim()).filter(Boolean)));
    localStorage.setItem(ROLES_STORAGE_KEY, JSON.stringify(cleaned));
    notifyChange();

    if (syncToServer) {
      // Persist to server for all users & published app
      fetch('/api/directories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roles: cleaned, stations: getAvailableStations() }),
      }).catch(() => {});
    }
  } catch {
    // ignore
  }
}

export function getAvailableStations(): string[] {
  try {
    const saved = localStorage.getItem(STATIONS_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  return DEFAULT_DUTY_STATIONS;
}

export function saveAvailableStations(stations: string[], syncToServer = true) {
  try {
    const cleaned = Array.from(new Set(stations.map((s) => s.trim()).filter(Boolean)));
    localStorage.setItem(STATIONS_STORAGE_KEY, JSON.stringify(cleaned));
    notifyChange();

    if (syncToServer) {
      // Persist to server for all users & published app
      fetch('/api/directories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roles: getAvailableRoles(), stations: cleaned }),
      }).catch(() => {});
    }
  } catch {
    // ignore
  }
}

export function updateLocalDirectories(roles?: string[], stations?: string[]) {
  try {
    let changed = false;
    if (Array.isArray(roles) && roles.length > 0) {
      const cleaned = Array.from(new Set(roles.map((r) => String(r).trim()).filter(Boolean)));
      const serialized = JSON.stringify(cleaned);
      if (localStorage.getItem(ROLES_STORAGE_KEY) !== serialized) {
        localStorage.setItem(ROLES_STORAGE_KEY, serialized);
        changed = true;
      }
    }
    if (Array.isArray(stations) && stations.length > 0) {
      const cleaned = Array.from(new Set(stations.map((s) => String(s).trim()).filter(Boolean)));
      const serialized = JSON.stringify(cleaned);
      if (localStorage.getItem(STATIONS_STORAGE_KEY) !== serialized) {
        localStorage.setItem(STATIONS_STORAGE_KEY, serialized);
        changed = true;
      }
    }
    if (changed) {
      notifyChange();
    }
  } catch {
    // ignore
  }
}

// React Hook for dynamic re-rendering when roles/stations change
export function useAvailableDirectories() {
  const [roles, setRoles] = useState<string[]>(getAvailableRoles);
  const [stations, setStations] = useState<string[]>(getAvailableStations);

  useEffect(() => {
    // Sync with server on initial mount
    fetchAndSyncDirectories();

    const handleUpdate = () => {
      setRoles(getAvailableRoles());
      setStations(getAvailableStations());
    };

    window.addEventListener(UPDATE_EVENT, handleUpdate);
    return () => window.removeEventListener(UPDATE_EVENT, handleUpdate);
  }, []);

  return {
    roles,
    stations,
    saveRoles: saveAvailableRoles,
    saveStations: saveAvailableStations,
  };
}
