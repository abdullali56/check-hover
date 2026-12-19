/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect } from 'react';
import { DxbRawFlight } from '../types/flight';
import { SavedArrangement } from '../types/placard';

import { generateOperationalDxbFlights } from '../data/dxbScheduleFallback';

import { flightFeedCache } from './flightFeedCache';
import { FlightNormalizationLookupService } from '../services/FlightNormalizationLookupService';
import { FlightRoutingService } from '../services/FlightRoutingService';

function getInitialFlights(): DxbRawFlight[] {
  return flightFeedCache.getSnapshot();
}

let globalFlights: DxbRawFlight[] = getInitialFlights();
let displayedDepartureFlights: DxbRawFlight[] = [];
const listeners = new Set<(flights: DxbRawFlight[]) => void>();

export function setDisplayedDepartureFlights(flights: DxbRawFlight[]): void {
  displayedDepartureFlights = Array.isArray(flights) ? flights : [];
}

export function getDisplayedDepartureFlights(): DxbRawFlight[] {
  return displayedDepartureFlights;
}

export function setGlobalLiveFlights(flights: DxbRawFlight[]): void {
  if (!Array.isArray(flights)) return;
  const existingMap = new Map<string, DxbRawFlight>();
  globalFlights.forEach((f) => {
    const key = (f.aodbUniqueField || f.flightNumber || '').replace(/\s+/g, '').toUpperCase();
    if (key) existingMap.set(key, f);
  });

  const preservedFlights = flights.map((f) => {
    const key = (f.aodbUniqueField || f.flightNumber || '').replace(/\s+/g, '').toUpperCase();
    const existing = key ? existingMap.get(key) : undefined;
    if (existing) {
      const hasExistingStand = Boolean(existing.aircraftParkingPosition && existing.aircraftParkingPosition !== '—' && existing.aircraftParkingPosition.trim() !== '');
      const hasExistingGate = Boolean(existing.gateNumber && existing.gateNumber !== '—' && existing.gateNumber.trim() !== '');
      const hasNewStand = Boolean(f.aircraftParkingPosition && f.aircraftParkingPosition !== '—' && f.aircraftParkingPosition.trim() !== '');
      const hasNewGate = Boolean(f.gateNumber && f.gateNumber !== '—' && f.gateNumber.trim() !== '');

      return {
        ...f,
        aircraftParkingPosition: hasNewStand ? f.aircraftParkingPosition : (hasExistingStand ? existing.aircraftParkingPosition : f.aircraftParkingPosition),
        gateNumber: hasNewGate ? f.gateNumber : (hasExistingGate ? existing.gateNumber : f.gateNumber),
      };
    }
    return f;
  });

  const { updated, flights: cached } = flightFeedCache.updateSnapshot(preservedFlights);
  if (!updated && globalFlights.length > 0) {
    return; // Content hash is identical - skip notifying listeners and prevent React tree re-renders
  }
  globalFlights = cached;
  listeners.forEach((listener) => listener(globalFlights));
}

export function getGlobalLiveFlights(): DxbRawFlight[] {
  return globalFlights;
}

/** Subscribe to authoritative live-flight updates (reuses the single existing store). */
export function subscribeGlobalLiveFlights(listener: (flights: DxbRawFlight[]) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function updateGlobalFlightStandGate(
  flightNumber: string,
  stand?: string,
  gate?: string
): void {
  if (!flightNumber) return;
  const targetClean = flightNumber.replace(/\s+/g, '').toUpperCase();
  const updated = globalFlights.map((f) => {
    const fNum = (f.flightNumber || '').replace(/\s+/g, '').toUpperCase();
    if (fNum === targetClean) {
      return {
        ...f,
        aircraftParkingPosition: stand !== undefined && stand !== '' ? stand : f.aircraftParkingPosition,
        gateNumber: gate !== undefined && gate !== '' ? gate : f.gateNumber,
      };
    }
    return f;
  });
  setGlobalLiveFlights(updated);
}

export type ConnectionStatus = 'Live' | 'Syncing' | 'Disconnected' | 'Stale Data';

let globalConnectionStatus: ConnectionStatus = 'Live';
const connectionListeners = new Set<(status: ConnectionStatus) => void>();

export function setConnectionStatus(status: ConnectionStatus): void {
  if (globalConnectionStatus === status) return;
  globalConnectionStatus = status;
  connectionListeners.forEach((l) => l(status));
}

export function getConnectionStatus(): ConnectionStatus {
  return globalConnectionStatus;
}

export function useConnectionStatus(): ConnectionStatus {
  const [status, setStatus] = useState<ConnectionStatus>(globalConnectionStatus);

  useEffect(() => {
    connectionListeners.add(setStatus);
    return () => {
      connectionListeners.delete(setStatus);
    };
  }, []);

  return status;
}

/**
 * AUTO RECOVERY ENGINE
 * If live feed resumes after disconnection or stale data:
 * - Refresh arrivals & departures
 * - Refresh gate data
 * - Refresh placard mappings
 * without requiring page reload.
 */
export function triggerAutoRecovery(freshFlights: DxbRawFlight[]): {
  refreshedArrivals: number;
  refreshedDepartures: number;
  updatedPlacardRows: number;
} {
  if (!Array.isArray(freshFlights) || freshFlights.length === 0) {
    return { refreshedArrivals: 0, refreshedDepartures: 0, updatedPlacardRows: 0 };
  }

  // Force update global live flights; subscribed automatic consumers reconcile with this snapshot.
  setGlobalLiveFlights(freshFlights);

  const arrivals = freshFlights.filter((f) => f.arrivalDepartureFlag === 'A');
  const departures = freshFlights.filter((f) => f.arrivalDepartureFlag === 'D');

  setConnectionStatus('Live');

  return {
    refreshedArrivals: arrivals.length,
    refreshedDepartures: departures.length,
    updatedPlacardRows: 0,
  };
}

export function useGlobalLiveFlights(): DxbRawFlight[] {
  const [flights, setFlights] = useState<DxbRawFlight[]>(globalFlights);

  useEffect(() => {
    listeners.add(setFlights);
    // Catch up if the authoritative snapshot changed before this listener attached.
    if (globalFlights !== flights) {
      setFlights(globalFlights);
    }
    return () => {
      listeners.delete(setFlights);
    };
  }, []);

  return flights;
}

let placardPrefill: DxbRawFlight | null = null;
const placardListeners = new Set<(flight: DxbRawFlight | null) => void>();

export function setPlacardPrefillFlight(flight: DxbRawFlight | null): void {
  placardPrefill = flight;
  placardListeners.forEach((listener) => listener(flight));
}

export function usePlacardPrefillFlight(): [DxbRawFlight | null, (f: DxbRawFlight | null) => void] {
  const [flight, setFlight] = useState<DxbRawFlight | null>(placardPrefill);

  useEffect(() => {
    placardListeners.add(setFlight);
    return () => {
      placardListeners.delete(setFlight);
    };
  }, []);

  return [flight, setPlacardPrefillFlight];
}

let placardArrangementPrefill: SavedArrangement | null = null;
const arrangementListeners = new Set<(arr: SavedArrangement | null) => void>();

export function setPlacardPrefillArrangement(arr: SavedArrangement | null): void {
  placardArrangementPrefill = arr;
  arrangementListeners.forEach((listener) => listener(arr));
}

export function usePlacardPrefillArrangement(): [SavedArrangement | null, (arr: SavedArrangement | null) => void] {
  const [arr, setArr] = useState<SavedArrangement | null>(placardArrangementPrefill);

  useEffect(() => {
    arrangementListeners.add(setArr);
    return () => {
      arrangementListeners.delete(setArr);
    };
  }, []);

  return [arr, setPlacardPrefillArrangement];
}

// ----------------------------------------------------
// ACTIVE PLACARD FORM STATE SYNC
// ----------------------------------------------------
let activePlacardState: import('../types/placard').PlacardFormState = (() => {
  try {
    const stored = localStorage.getItem('dxb_placard_active_state_v1');
    if (stored) {
      const parsed = JSON.parse(stored);
      if (parsed && Array.isArray(parsed.flights)) {
        return {
          inboundFlight: parsed.inboundFlight || 'EK0184',
          placardType: parsed.placardType || 'CONNECTIONS',
          remarks: parsed.remarks || '',
          notes: parsed.notes || '',
          headerTitle: parsed.headerTitle || '',
          flights: parsed.flights.map((f: any) => {
            if (!f || typeof f.flightNumber !== 'string') return f;
            const air = (f.airlineCode || 'EK').toUpperCase();
            const rawFlt = f.flightNumber.trim().toUpperCase();
            if (rawFlt.length >= 3 && rawFlt.startsWith(air) && /^\d{1,4}$/.test(rawFlt.slice(air.length))) {
              return {
                ...f,
                airlineCode: air,
                flightNumber: FlightNormalizationLookupService.formatDisplayNumericDigits(rawFlt.slice(air.length), air),
              };
            }
            return f;
          }),
          passengerName: parsed.passengerName || '',
          passengerTitle: parsed.passengerTitle || '',
        };
      }
    }
  } catch (e) {
    // Fallback
  }
  return {
    inboundFlight: 'EK0184',
    placardType: 'CONNECTIONS',
    remarks: '',
    flights: [
      { airlineCode: 'EK', flightNumber: '302', destinationCode: 'PVG', fullDestination: 'SHANGHAI', gate: 'C13', passengerInfo: '' },
      { airlineCode: 'EK', flightNumber: '538', destinationCode: 'AMD', fullDestination: 'AHMEDABAD', gate: 'b20', passengerInfo: 'y1' },
      { airlineCode: 'EK', flightNumber: '717', destinationCode: 'NBO', fullDestination: 'NAIROBI', gate: 'c20', passengerInfo: 'y13' },
      { airlineCode: 'EK', flightNumber: '414', destinationCode: 'SYD/CHC', fullDestination: 'SYDNEY, CHRISTCHURCH', gate: 'a20', passengerInfo: 'y18' },
    ],
    passengerName: '',
    passengerTitle: '',
  };
})();

const placardStateListeners = new Set<(state: import('../types/placard').PlacardFormState) => void>();

export function setActivePlacardState(state: import('../types/placard').PlacardFormState): void {
  activePlacardState = state;
  try {
    localStorage.setItem('dxb_placard_active_state_v1', JSON.stringify({
      inboundFlight: state.inboundFlight || '',
      placardType: state.placardType || 'CONNECTIONS',
      remarks: state.remarks || '',
      notes: state.notes || '',
      headerTitle: state.headerTitle || '',
      flights: Array.isArray(state.flights) ? state.flights : [],
      currentMode: 'GRID_TABLE',
    }));
  } catch (e) {
    console.warn('Failed to save active placard state', e);
  }
  placardStateListeners.forEach((listener) => listener(state));
}

export function getActivePlacardState(): import('../types/placard').PlacardFormState {
  return activePlacardState;
}

export function useActivePlacardState(): [
  import('../types/placard').PlacardFormState,
  (s: import('../types/placard').PlacardFormState) => void
] {
  const [state, setState] = useState<import('../types/placard').PlacardFormState>(activePlacardState);

  useEffect(() => {
    placardStateListeners.add(setState);
    return () => {
      placardStateListeners.delete(setState);
    };
  }, []);

  return [state, setActivePlacardState];
}

// ----------------------------------------------------
// AUTO-ADJUSTING LAYOUT OVERRIDE STORE
// (Transmits layout changes without modifying flight rows)
// ----------------------------------------------------
let placardLayoutOverride: import('../types/placard').PlacardStylingSettings | null = null;
const layoutListeners = new Set<(styling: import('../types/placard').PlacardStylingSettings | null) => void>();

export function setPlacardLayoutOverride(styling: import('../types/placard').PlacardStylingSettings | null): void {
  if (JSON.stringify(placardLayoutOverride) === JSON.stringify(styling)) return;
  placardLayoutOverride = styling;
  layoutListeners.forEach((listener) => listener(styling));
}

export function usePlacardLayoutOverride(): [
  import('../types/placard').PlacardStylingSettings | null,
  (s: import('../types/placard').PlacardStylingSettings | null) => void
] {
  const [styling, setStyling] = useState<import('../types/placard').PlacardStylingSettings | null>(placardLayoutOverride);

  useEffect(() => {
    layoutListeners.add(setStyling);
    return () => {
      layoutListeners.delete(setStyling);
    };
  }, []);

  return [styling, setPlacardLayoutOverride];
}

// ----------------------------------------------------
// PLACARD ACTIVE FLIGHTS SYNC
// (Exposes active user flights to designer preview without modifying them)
// ----------------------------------------------------
let activePlacardFlights: import('../types/placard').FlightPlacardEntry[] = [];
const activeFlightsListeners = new Set<(flts: import('../types/placard').FlightPlacardEntry[]) => void>();

export function setPlacardActiveFlights(flights: import('../types/placard').FlightPlacardEntry[]): void {
  if (JSON.stringify(activePlacardFlights) === JSON.stringify(flights)) return;
  activePlacardFlights = flights;
  activeFlightsListeners.forEach((listener) => listener(flights));
}

export function getPlacardActiveFlights(): import('../types/placard').FlightPlacardEntry[] {
  return activePlacardFlights;
}

export function usePlacardActiveFlights(): import('../types/placard').FlightPlacardEntry[] {
  const [flights, setFlights] = useState<import('../types/placard').FlightPlacardEntry[]>(activePlacardFlights);

  useEffect(() => {
    activeFlightsListeners.add(setFlights);
    return () => {
      activeFlightsListeners.delete(setFlights);
    };
  }, []);

  return flights;
}

// ----------------------------------------------------
// GLOBAL PLACARD PRINT TARGET PAYLOAD
// (Ensures any print from any panel or modal prints correctly without white screen)
// ----------------------------------------------------
export interface PlacardPrintPayload {
  mode?: import('../types/placard').PlacardMode;
  state: import('../types/placard').PlacardFormState;
  settings?: import('../types/placard').PlacardStylingSettings;
}

let activePrintPayload: PlacardPrintPayload | null = null;
const printListeners = new Set<(payload: PlacardPrintPayload | null) => void>();

export function setPlacardPrintPayload(p: PlacardPrintPayload | null): void {
  if (JSON.stringify(activePrintPayload) === JSON.stringify(p)) return;
  activePrintPayload = p;
  printListeners.forEach((l) => l(p));
}

export function usePlacardPrintPayload(): PlacardPrintPayload | null {
  const [payload, setPayload] = useState<PlacardPrintPayload | null>(activePrintPayload);

  useEffect(() => {
    printListeners.add(setPayload);
    return () => {
      printListeners.delete(setPayload);
    };
  }, []);

  return payload;
}

// ----------------------------------------------------
// GLOBAL STYLING SYNC
// (Instantly broadcasts font scale, compact spacing, etc. across all modals)
// ----------------------------------------------------
let globalStylingBroadcast: import('../types/placard').PlacardStylingSettings | null = null;
const stylingBroadcastListeners = new Set<(s: import('../types/placard').PlacardStylingSettings) => void>();

export function broadcastPlacardStylingChanged(s: import('../types/placard').PlacardStylingSettings): void {
  if (JSON.stringify(globalStylingBroadcast) === JSON.stringify(s)) return;
  globalStylingBroadcast = s;
  stylingBroadcastListeners.forEach((l) => l(s));
}

export function useGlobalPlacardStylingSync(
  fallback: import('../types/placard').PlacardStylingSettings
): [import('../types/placard').PlacardStylingSettings, (s: import('../types/placard').PlacardStylingSettings) => void] {
  const [styling, setStyling] = useState<import('../types/placard').PlacardStylingSettings>(
    globalStylingBroadcast || fallback
  );

  useEffect(() => {
    const handler = (newS: import('../types/placard').PlacardStylingSettings) => {
      setStyling(newS);
    };
    stylingBroadcastListeners.add(handler);
    return () => {
      stylingBroadcastListeners.delete(handler);
    };
  }, []);

  const update = (newS: import('../types/placard').PlacardStylingSettings) => {
    broadcastPlacardStylingChanged(newS);
  };

  return [styling, update];
}

// ----------------------------------------------------
// PLACARD QUICK-BUILDER SELECTION STORE
// (Synchronizes selected Inbound arrival & Outbound departures)
// ----------------------------------------------------
let selectedInboundFlight: DxbRawFlight | null = null;
let selectedDepartureFlights: DxbRawFlight[] = [];

const inboundSelectionListeners = new Set<(f: DxbRawFlight | null) => void>();
const departureSelectionListeners = new Set<(fs: DxbRawFlight[]) => void>();

export function setSelectedInboundFlight(flight: DxbRawFlight | null): void {
  selectedInboundFlight = flight;
  inboundSelectionListeners.forEach((l) => l(flight));
}

export function getSelectedInboundFlight(): DxbRawFlight | null {
  return selectedInboundFlight;
}

export function setSelectedDepartureFlights(flights: DxbRawFlight[]): void {
  selectedDepartureFlights = flights;
  departureSelectionListeners.forEach((l) => l(flights));
}

export function getSelectedDepartureFlights(): DxbRawFlight[] {
  return selectedDepartureFlights;
}

export function toggleSelectedDepartureFlight(flight: DxbRawFlight): void {
  const flightKey = flight.aodbUniqueField || flight.flightNumber;
  const exists = selectedDepartureFlights.some(
    (f) => (f.aodbUniqueField || f.flightNumber) === flightKey
  );
  if (exists) {
    setSelectedDepartureFlights(
      selectedDepartureFlights.filter((f) => (f.aodbUniqueField || f.flightNumber) !== flightKey)
    );
  } else {
    setSelectedDepartureFlights([...selectedDepartureFlights, flight]);
  }
}

export function clearPlacardSelection(): void {
  setSelectedInboundFlight(null);
  setSelectedDepartureFlights([]);
}

export function usePlacardBuilderSelection(): {
  selectedInbound: DxbRawFlight | null;
  setSelectedInbound: (f: DxbRawFlight | null) => void;
  selectedDepartures: DxbRawFlight[];
  toggleDeparture: (f: DxbRawFlight) => void;
  setSelectedDepartures: (fs: DxbRawFlight[]) => void;
  clearSelection: () => void;
} {
  const [inbound, setInbound] = useState<DxbRawFlight | null>(selectedInboundFlight);
  const [departures, setDepartures] = useState<DxbRawFlight[]>(selectedDepartureFlights);

  useEffect(() => {
    inboundSelectionListeners.add(setInbound);
    departureSelectionListeners.add(setDepartures);
    return () => {
      inboundSelectionListeners.delete(setInbound);
      departureSelectionListeners.delete(setDepartures);
    };
  }, []);

  return {
    selectedInbound: inbound,
    setSelectedInbound: setSelectedInboundFlight,
    selectedDepartures: departures,
    toggleDeparture: toggleSelectedDepartureFlight,
    setSelectedDepartures: setSelectedDepartureFlights,
    clearSelection: clearPlacardSelection,
  };
}

/**
 * Builds a valid SavedArrangement from selected inbound & departures
 */
export function buildArrangementFromSelection(
  inbound: DxbRawFlight | null,
  departures: DxbRawFlight[]
): import('../types/placard').SavedArrangement {
  const inboundNum = inbound
    ? FlightNormalizationLookupService.normalizeLiveFlightKey(inbound) || (inbound.flightNumber || '').replace(/\s+/g, '').toUpperCase()
    : '';

  const flights: import('../types/placard').FlightPlacardEntry[] = departures.map((dep) => {
    const rawNum = (dep.flightNumber || '').replace(/\s+/g, '').toUpperCase();
    const canonical = FlightNormalizationLookupService.normalizeLiveFlightKey(dep);
    const airline = (dep.airlineCode_iata || (canonical ? canonical.slice(0, 2) : (rawNum.startsWith('FZ') ? 'FZ' : 'EK'))).toUpperCase();
    const fullFlt = canonical || (rawNum.startsWith(airline) ? rawNum : `${airline}${rawNum}`);
    const numericPart = fullFlt.startsWith(airline) ? fullFlt.slice(airline.length) : fullFlt.replace(/^[A-Z]+/i, '');
    const flightNum = FlightNormalizationLookupService.formatDisplayNumericDigits(numericPart, airline);
    const resolvedRouting = FlightRoutingService.resolveFlightRecord(dep);
    const rawDestCode = (dep.destination_iata || '').trim().toUpperCase();
    const destCode =
      resolvedRouting.canonicalRouting && resolvedRouting.canonicalRouting !== '____'
        ? resolvedRouting.canonicalRouting
        : rawDestCode;

    let fullDest =
      resolvedRouting.fullDestinationDisplay && resolvedRouting.fullDestinationDisplay !== 'Destination Not Available'
        ? resolvedRouting.fullDestinationDisplay
        : dep.destinationName || '';
    if (!resolvedRouting.destinationSectors?.length && fullDest.includes(',')) {
      fullDest = fullDest.split(',')[0].trim();
    }
    if (!fullDest) {
      fullDest = destCode;
    }

    const gate = (dep.gateNumber || '').trim().toUpperCase().replace(/^(?:gate\s*)+/i, '');

    return {
      airlineCode: airline,
      flightNumber: flightNum,
      destinationCode: destCode,
      fullDestination: fullDest,
      gate: gate,
      passengerInfo: '',
      remarks: (dep.flightStatus || '').toLowerCase().includes('delayed') ? 'DELAYED' : '',
    };
  });

  return {
    id: `auto-builder-${Date.now()}`,
    name: inboundNum
      ? `I/B ${inboundNum} (${departures.length} Connections)`
      : `Placard (${departures.length} Flights)`,
    inboundFlight: inboundNum,
    placardType: 'CONNECTIONS',
    remarks: inbound ? `ARR FROM ${inbound.origin_iata || inbound.originName || 'DXB'}` : '',
    flights:
      flights.length > 0
        ? flights
        : [
            {
              airlineCode: 'EK',
              flightNumber: '318',
              destinationCode: 'NRT',
              fullDestination: 'TOKYO',
              gate: 'B14',
              passengerInfo: '',
            },
          ],
    updatedAt: Date.now(),
  };
}
