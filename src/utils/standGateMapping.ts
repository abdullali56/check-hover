/**
 * Stand and Gate Mapping Rules & Airport Area Resolver
 * Powered by dynamic StandGateStore for real-time operator customisation.
 * Fully bidirectional: resolves both Stand and Gate from either identifier.
 */

import { ArrivalArea, DepartureConcourse } from '../types/flight';
import { StandGateStore } from './standGateStore';

export type { ArrivalArea, DepartureConcourse };

export interface StandGateMappingResult {
  stand?: string;
  gate?: string;
  mappedGate?: string;
  mappedStand?: string;
  arrivalArea?: ArrivalArea;
  departureConcourse?: DepartureConcourse;
  isRemote?: boolean;
  hasMapping: boolean;
  mappingMessage?: string;
}

export const NOT_AVAILABLE_MSG = 'Gate/Stand Mapping Not Available.';

/**
 * Standardize stand/gate identifier while strictly preserving letter suffixes.
 * e.g. "Stand A09" -> "A09", "a6b" -> "A6B", "B 12" -> "B12", "Gate D08" -> "D08"
 */
export function normalizeIdentifier(val?: string): string {
  if (!val || typeof val !== 'string') return '';
  return val.trim().replace(/^(?:(?:gate|stand)\s*)+/i, '').replace(/\s+/g, '').toUpperCase();
}

/**
 * Generate possible exact aliases for numerical zero padding (e.g. "A1" <-> "A01", "D01" <-> "D1")
 * Supports MARS (Multiple Aircraft Ramp System) centerline positions (L=Left, R=Right, C=Centerline).
 */
export function getNormalizationKeys(raw: string): string[] {
  const norm = normalizeIdentifier(raw);
  if (!norm) return [];
  const keys = new Set<string>([norm]);

  // Match: Prefix Letters + Number + Optional Suffix (e.g. "A01", "A1", "C02", "TB20", "B21L", "B21R")
  const m = norm.match(/^([A-Z]+)(\d+)([A-Z]*)$/);
  if (m) {
    const prefix = m[1];
    const numStr = m[2];
    const suffix = m[3];
    const num = parseInt(numStr, 10);

    // Form with no leading zero (e.g. A1, D1)
    keys.add(`${prefix}${num}${suffix}`);
    // Form with 2-digit zero pad (e.g. A01, D01)
    const padded2 = num < 10 ? `0${num}` : `${num}`;
    keys.add(`${prefix}${padded2}${suffix}`);

    // If there is any suffix (L, R, C, A, B), also include the base stand without suffix
    if (suffix) {
      keys.add(`${prefix}${num}`);
      keys.add(`${prefix}${padded2}`);
    } else {
      // If base stand (e.g. B21), also include MARS centerline positions for matching
      keys.add(`${prefix}${num}L`);
      keys.add(`${prefix}${num}R`);
      keys.add(`${prefix}${num}C`);
      keys.add(`${prefix}${padded2}L`);
      keys.add(`${prefix}${padded2}R`);
      keys.add(`${prefix}${padded2}C`);
    }
  }

  return Array.from(keys);
}

/**
 * Returns all stands associated with a given gate (supporting MARS stands, e.g. Gate B20 -> B21, B21L, B21R).
 */
export function getGateAssociatedStands(gateRaw: string): string[] {
  const normGate = normalizeIdentifier(gateRaw);
  if (!normGate) return [];
  const state = StandGateStore.getState();
  const gateKeys = new Set(getNormalizationKeys(normGate));
  const stands = new Set<string>();

  state.arrivalMappings.forEach((m) => {
    const keys = getNormalizationKeys(m.gate);
    if (keys.some((k) => gateKeys.has(k))) {
      stands.add(m.stand);
    }
  });

  return Array.from(stands);
}

/**
 * Helper to determine Departure Concourse (A, B, C) strictly from Gate (never stand).
 * Concourses A, B, C at DXB Terminal 3 are gate concourses.
 */
export function deriveConcourse(gate?: string, _stand?: string): DepartureConcourse | undefined {
  const normGate = gate ? normalizeIdentifier(gate) : '';
  if (!normGate) return undefined;

  // 1. If gate starts with A -> Concourse A; B -> Concourse B; C -> Concourse C; D -> Concourse D; F -> Terminal 2
  if (normGate.startsWith('A')) return 'A';
  if (normGate.startsWith('B')) return 'B';
  if (normGate.startsWith('C')) return 'C';
  if (normGate.startsWith('D')) return 'D';
  if (normGate.startsWith('F')) return 'Terminal 2';

  return undefined;
}

let cachedLastUpdated = -1;
let cachedRemoteArrivalStandsSet = new Set<string>();
let cachedRemoteDepartureGatesSet = new Set<string>();
let cachedStandMap = new Map<string, { stand: string; gate: string; area: ArrivalArea }>();
let cachedGateMap = new Map<string, { stand: string; gate: string; area: ArrivalArea }>();

function getMemoizedMappingStructures() {
  const state = StandGateStore.getState();
  if (state.lastUpdated !== cachedLastUpdated) {
    cachedLastUpdated = state.lastUpdated;

    cachedRemoteArrivalStandsSet = new Set<string>();
    state.remoteArrivalStands.forEach((s) => {
      getNormalizationKeys(s).forEach((k) => cachedRemoteArrivalStandsSet.add(k));
    });

    cachedRemoteDepartureGatesSet = new Set<string>();
    state.remoteDepartureGates.forEach((g) => {
      cachedRemoteDepartureGatesSet.add(normalizeIdentifier(g));
      getNormalizationKeys(g).forEach((k) => cachedRemoteDepartureGatesSet.add(k));
    });

    cachedStandMap = new Map<string, { stand: string; gate: string; area: ArrivalArea }>();
    cachedGateMap = new Map<string, { stand: string; gate: string; area: ArrivalArea }>();

    state.arrivalMappings.forEach((p) => {
      const entry = { stand: p.stand, gate: p.gate, area: p.area };
      getNormalizationKeys(p.stand).forEach((k) => {
        if (!cachedStandMap.has(k)) cachedStandMap.set(k, entry);
      });
      getNormalizationKeys(p.gate).forEach((k) => {
        if (!cachedGateMap.has(k)) cachedGateMap.set(k, entry);
      });
    });
  }

  return {
    remoteStandsSet: cachedRemoteArrivalStandsSet,
    remoteGatesSet: cachedRemoteDepartureGatesSet,
    standMap: cachedStandMap,
    gateMap: cachedGateMap,
  };
}

/**
 * Arrival Area for Terminal 1 / Terminal 2 by gate letter (used when terminal is empty).
 * Gate D = Concourse D (Terminal 1). Gate F = Concourse F (Terminal 2).
 */
function arrivalAreaFromGateLetter(gateRaw?: string): ArrivalArea | undefined {
  const normGate = gateRaw ? normalizeIdentifier(gateRaw) : '';
  if (!normGate) return undefined;
  if (normGate.startsWith('D')) return 'Concourse D';
  if (normGate.startsWith('F')) return 'Concourse F';
  return undefined;
}

/**
 * Arrival Area by terminal.
 * Terminal 1 = Concourse D. Terminal 2 = Concourse F.
 */
export function arrivalAreaFromTerminal(terminalRaw?: string | null): ArrivalArea | undefined {
  const clean = String(terminalRaw || '').trim().toUpperCase().replace(/^(?:TERMINAL|T-?)\s*/i, '').trim();
  if (clean === '1') return 'Concourse D';
  if (clean === '2') return 'Concourse F';
  return undefined;
}

/**
 * Resolve Arrival Stand, Gate, and Arrival Area dynamically from StandGateStore.
 * Fully bidirectional: checks both Stand and Gate lists for either input.
 * Strictly preserves the real-time stand number and MARS sub-letter suffixes ('L', 'R', 'C').
 */
export function resolveArrivalMapping(
  standRaw?: string,
  gateRaw?: string,
  terminalRaw?: string | null
): StandGateMappingResult {
  const normStand = standRaw ? normalizeIdentifier(standRaw) : '';
  const normGate = gateRaw ? normalizeIdentifier(gateRaw) : '';

  // Terminal wins first. Terminal 1 = Concourse D. Terminal 2 = Concourse F.
  // This also holds before any gate or stand is assigned, and for remote stands.
  const terminalArea = arrivalAreaFromTerminal(terminalRaw);
  if (terminalArea) {
    return {
      stand: normStand || undefined,
      gate: normGate || undefined,
      mappedGate: normGate || undefined,
      arrivalArea: terminalArea,
      isRemote: false,
      hasMapping: true,
    };
  }

  const standKeys = normStand ? getNormalizationKeys(normStand) : [];
  const gateKeys = normGate ? getNormalizationKeys(normGate) : [];

  const { remoteStandsSet, standMap, gateMap } = getMemoizedMappingStructures();

  // 1. Check Remote Arrival Stands (e.g. G01-G22, C24-C64, E01-E45, TB20-TB33)
  if (normStand) {
    if (normStand === 'REMOTE') {
      return {
        stand: 'Remote',
        gate: normGate || 'Remote',
        mappedGate: normGate || 'Remote',
        arrivalArea: 'Remote',
        isRemote: true,
        hasMapping: true,
      };
    }
    for (const k of standKeys) {
      if (remoteStandsSet.has(k)) {
        return {
          stand: normStand,
          gate: normGate || 'Remote',
          mappedGate: normGate || 'Remote',
          arrivalArea: 'Remote',
          isRemote: true,
          hasMapping: true,
        };
      }
    }
  }

  // If gate is provided and in remote stands
  if (normGate) {
    for (const k of gateKeys) {
      if (remoteStandsSet.has(k)) {
        return {
          stand: normStand || k,
          gate: normGate,
          mappedGate: 'Remote',
          arrivalArea: 'Remote',
          isRemote: true,
          hasMapping: true,
        };
      }
    }
  }

  // Terminal 1 / Terminal 2 gates by gate letter win over the stand map.
  // Gate D = Concourse D (Terminal 1). Gate F = Concourse F (Terminal 2). Stand D01 etc. never triggers this.
  const concourseAreaEarly = arrivalAreaFromGateLetter(normGate);
  if (concourseAreaEarly) {
    return {
      stand: normStand || undefined,
      gate: normGate || undefined,
      mappedGate: normGate || undefined,
      arrivalArea: concourseAreaEarly,
      isRemote: false,
      hasMapping: true,
    };
  }

  // Priority 1: If standRaw is provided, match by stand keys (exact first, then base stand)
  if (normStand) {
    // Check exact first
    for (const k of standKeys) {
      const match = standMap.get(k);
      if (match) {
        return {
          stand: normStand, // Strictly preserve flight's exact stand (e.g. B21L, B21R, B18L)
          gate: normGate || match.gate,
          mappedStand: normStand,
          mappedGate: match.gate,
          arrivalArea: match.area,
          isRemote: false,
          hasMapping: true,
        };
      }
    }
  }

  // Priority 2: If gateRaw is provided, match by gate keys
  if (normGate) {
    for (const k of gateKeys) {
      const match = gateMap.get(k);
      if (match) {
        return {
          stand: normStand || match.stand,
          gate: normGate,
          mappedStand: match.stand,
          mappedGate: match.gate,
          arrivalArea: match.area,
          isRemote: false,
          hasMapping: true,
        };
      }
    }
  }

  // Unmapped fallback
  return {
    stand: normStand || undefined,
    gate: normGate || undefined,
    hasMapping: false,
    mappingMessage: NOT_AVAILABLE_MSG,
  };
}

/**
 * Resolve Departure Gate, Stand, and Concourse dynamically from StandGateStore.
 * Fully bidirectional: checks both Gate and Stand lists.
 * For Departure flights display only: A, B, C
 * Remote Departure Gates -> Stand = Remote
 */
export function resolveDepartureMapping(
  gateRaw?: string,
  standRaw?: string
): StandGateMappingResult {
  const normGate = gateRaw ? normalizeIdentifier(gateRaw) : '';
  const normStand = standRaw ? normalizeIdentifier(standRaw) : '';

  const gateKeys = normGate ? getNormalizationKeys(normGate) : [];
  const standKeys = normStand ? getNormalizationKeys(normStand) : [];

  // Departure Concourse is strictly derived from GATE, never from stand!
  let departureConcourse = normGate ? deriveConcourse(normGate) : undefined;

  const { remoteStandsSet, remoteGatesSet, standMap, gateMap } = getMemoizedMappingStructures();

  // 1. Check Remote Departure Gates (e.g. A6, A19, B31, C12, C15)
  if (normGate) {
    if (normGate === 'REMOTE') {
      return {
        gate: 'Remote',
        stand: normStand || 'Remote',
        mappedStand: normStand || 'Remote',
        departureConcourse,
        isRemote: true,
        hasMapping: true,
      };
    }

    for (const k of gateKeys) {
      if (remoteGatesSet.has(k)) {
        return {
          gate: normGate || k,
          stand: normStand || 'Remote',
          mappedStand: normStand || 'Remote',
          departureConcourse,
          isRemote: true,
          hasMapping: true,
        };
      }
    }
  }

  // 2. Check Remote Stands if assigned (e.g. C40, G19) - PRESERVE exact stand number!
  if (normStand) {
    for (const k of standKeys) {
      if (remoteStandsSet.has(k)) {
        return {
          gate: normGate || undefined,
          stand: normStand, // NEVER replace normStand with string 'Remote'!
          mappedStand: normStand,
          departureConcourse,
          isRemote: true,
          hasMapping: true,
        };
      }
    }
  }

  // If gate is known, resolve stand
  if (normGate) {
    for (const k of gateKeys) {
      const match = gateMap.get(k);
      if (match) {
        return {
          gate: normGate,
          stand: normStand || match.stand,
          mappedGate: match.gate,
          mappedStand: match.stand,
          departureConcourse,
          isRemote: false,
          hasMapping: true,
        };
      }
    }

    return {
      gate: normGate,
      stand: normStand || undefined,
      departureConcourse,
      hasMapping: true,
    };
  }

  // If gate is not known but stand is known (e.g. aircraft on Stand B21L), resolve mapped gate & concourse
  if (normStand) {
    for (const k of standKeys) {
      const match = standMap.get(k);
      if (match) {
        const resolvedConcourse = departureConcourse || deriveConcourse(match.gate);
        return {
          gate: match.gate,
          stand: normStand,
          mappedGate: match.gate,
          mappedStand: normStand,
          departureConcourse: resolvedConcourse,
          isRemote: false,
          hasMapping: true,
        };
      }
    }
  }

  // If neither matches
  return {
    gate: undefined,
    stand: normStand || undefined,
    departureConcourse: undefined,
    hasMapping: false,
    mappingMessage: NOT_AVAILABLE_MSG,
  };
}

export function cleanGateOrStand(str?: string): string {
  if (!str || typeof str !== 'string') return '';
  return str.trim().replace(/^(?:(?:gate|stand)\s*)+/i, '').trim();
}

export interface FlightGateStandResolution {
  displayGate: string;
  displayStand: string;
  isUnassigned: boolean;
  isMapped: boolean;
  area: string;
  areaClassification: string;
  filterClassification: string;
  sourceUsed: string;
  arrivalStand: string;
  mappedGate: string;
  remoteArrivalMatch: boolean;
  gateNumber: string;
}

export function resolveFlightGateAndStandDisplay(flight: {
  flightNumber?: string;
  aircraftParkingPosition?: string;
  gateNumber?: string;
  aircraftTerminal?: string;
  arrivalDepartureFlag?: string;
  aviation?: string;
}): FlightGateStandResolution {
  const isArrival = flight.arrivalDepartureFlag === 'A' || flight.aviation === 'arrival';
  const arrivalStand = cleanGateOrStand(flight.aircraftParkingPosition);
  const feedGate = cleanGateOrStand(flight.gateNumber);
  const isUnassignedFeedGate = !feedGate || ['unassigned', 'none', 'tbd', 'n/a', '-', '', '0', 'null', 'undefined'].includes(feedGate.toLowerCase());

  const mapping = resolveArrivalMapping(arrivalStand, feedGate, flight.aircraftTerminal);
  const mappedGate = mapping.mappedGate ? cleanGateOrStand(mapping.mappedGate) : (mapping.gate && mapping.gate !== 'Remote' ? cleanGateOrStand(mapping.gate) : '');
  const remoteArrivalMatch = Boolean(mapping.isRemote || (arrivalStand && resolveArrivalMapping(arrivalStand).isRemote));

  let displayGate = 'Gate Unassigned';
  let displayStand = arrivalStand ? `Stand ${arrivalStand}` : 'Stand —';
  let isUnassigned = true;
  let sourceUsed = 'Unassigned';

  if (isArrival) {
    if (remoteArrivalMatch) {
      displayGate = 'Remote Gate';
      displayStand = arrivalStand ? `Stand ${arrivalStand}` : 'Stand Remote';
      isUnassigned = false;
      sourceUsed = '4. Remote Gate Mapping';
    } else if (mapping.hasMapping && mappedGate && mappedGate.toLowerCase() !== 'remote') {
      displayGate = mappedGate.toLowerCase().startsWith('gate') ? mappedGate : `Gate ${mappedGate}`;
      displayStand = mapping.stand ? `Stand ${mapping.stand}` : (arrivalStand ? `Stand ${arrivalStand}` : 'Stand —');
      isUnassigned = false;
      sourceUsed = '3. Stand <-> Gate Mapping';
    } else if (!isUnassignedFeedGate) {
      displayGate = feedGate.toLowerCase().startsWith('gate') ? feedGate : `Gate ${feedGate}`;
      displayStand = arrivalStand ? `Stand ${arrivalStand}` : 'Stand —';
      isUnassigned = false;
      sourceUsed = '5. Feed Gate';
    } else if (arrivalStand) {
      displayGate = 'Gate Unassigned';
      displayStand = `Stand ${arrivalStand}`;
      isUnassigned = true;
      sourceUsed = 'Stand Only (Unassigned Gate)';
    }
  } else {
    // Departure
    if (!isUnassignedFeedGate) {
      displayGate = feedGate.toLowerCase().startsWith('gate') ? feedGate : `Gate ${feedGate}`;
      isUnassigned = false;
      sourceUsed = '5. Feed Gate (Departure)';
    } else if (mapping.hasMapping && mapping.gate) {
      displayGate = mapping.gate.toLowerCase().startsWith('gate') ? mapping.gate : `Gate ${mapping.gate}`;
      isUnassigned = false;
      sourceUsed = '3. Stand <-> Gate Mapping (Departure)';
    }
  }

  // Terminal 1 / 2 flights are in Concourse D / F, never Remote, in Action Plan / ITT detail.
  const terminalArea = arrivalAreaFromTerminal(flight.aircraftTerminal);
  let isMapped = !isUnassigned;
  let areaClassification = mapping.arrivalArea || 'Unmapped';
  let filterClassification = areaClassification;

  if (terminalArea) {
    isMapped = true;
    areaClassification = terminalArea;
    filterClassification = terminalArea;
  } else if (remoteArrivalMatch || displayGate === 'Remote Gate' || mappedGate.toLowerCase() === 'remote') {
    isMapped = true;
    isUnassigned = false;
    areaClassification = 'Remote';
    filterClassification = 'Remote';
  } else if (!isUnassigned && mapping.arrivalArea) {
    isMapped = true;
    areaClassification = mapping.arrivalArea;
    filterClassification = mapping.arrivalArea;
  }

  const result: FlightGateStandResolution = {
    displayGate,
    displayStand,
    isUnassigned,
    isMapped,
    area: areaClassification,
    areaClassification,
    filterClassification,
    sourceUsed,
    arrivalStand,
    mappedGate: mappedGate || mapping.gate || '',
    remoteArrivalMatch,
    gateNumber: feedGate,
  };

  return result;
}

