/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { WorkspaceSettingsService } from '../services/WorkspaceSettingsService';
import { GateSynchronizationService, normalizeGateCode } from '../services/GateSynchronizationService';
import { getDisplayedDepartureFlights, getGlobalLiveFlights } from './liveFlightsStore';
import {
  parseCanonicalFlightQuery,
  selectMasterDepartureRecord,
  resolveMasterFlightOperationalDetails,
} from './flightUtils';
import { FlightPlacardEntry, SavedArrangement } from '../types/placard';
import { DxbRawFlight } from '../types/flight';

export interface FlightPlacardHistoryItem {
  arrangementId: string;
  arrangementName: string;
  updatedAt: number;
  entry: FlightPlacardEntry;
  arrangement: SavedArrangement;
  masterRecordId?: string;
  masterGate?: string;
  masterStand?: string;
  masterStatus?: string;
  hasGateMismatch?: boolean;
}

let cachedArrangementsRef: SavedArrangement[] | null = null;
let cachedArrangementFlightIndex = new Map<
  string,
  Array<{ arrangement: SavedArrangement; entry: FlightPlacardEntry }>
>();

function getIndexedSavedArrangements(arrangements: SavedArrangement[]) {
  if (cachedArrangementsRef === arrangements) {
    return cachedArrangementFlightIndex;
  }
  const index = new Map<string, Array<{ arrangement: SavedArrangement; entry: FlightPlacardEntry }>>();
  for (const arr of arrangements) {
    for (const fEntry of arr.flights || []) {
      const fallbackAirline = fEntry.airlineCode || 'EK';
      const rawEntryFlight = `${fallbackAirline}${fEntry.flightNumber || ''}`;
      const parsedEntry = parseCanonicalFlightQuery(rawEntryFlight, fallbackAirline);
      if (!parsedEntry) continue;
      const key = `${parsedEntry.airlineCode}|${parsedEntry.numericValue}|${parsedEntry.suffix}`;
      let list = index.get(key);
      if (!list) {
        list = [];
        index.set(key, list);
      }
      list.push({ arrangement: arr, entry: fEntry });
    }
  }
  cachedArrangementsRef = arrangements;
  cachedArrangementFlightIndex = index;
  return index;
}

export function getFlightPlacardHistory(
  flightNumber?: string,
  liveFlights?: DxbRawFlight[]
): FlightPlacardHistoryItem[] {
  const parsedTarget = parseCanonicalFlightQuery(flightNumber, 'EK');
  if (!parsedTarget) return [];

  const arrangements = WorkspaceSettingsService.loadSavedArrangements();
  if (arrangements.length === 0) return [];

  const index = getIndexedSavedArrangements(arrangements);
  const targetKey = `${parsedTarget.airlineCode}|${parsedTarget.numericValue}|${parsedTarget.suffix}`;
  const matches = index.get(targetKey);
  if (!matches || matches.length === 0) return [];

  const candidatePool = liveFlights && liveFlights.length > 0 ? liveFlights : getGlobalLiveFlights();
  const masterFlight = selectMasterDepartureRecord(
    candidatePool,
    parsedTarget.fullFlightNumber,
    getDisplayedDepartureFlights(),
    parsedTarget.airlineCode
  );
  const masterDetails = masterFlight ? resolveMasterFlightOperationalDetails(masterFlight) : null;

  const results: FlightPlacardHistoryItem[] = [];

  for (const { arrangement: arr, entry: fEntry } of matches) {
    const entryGateNorm = normalizeGateCode(fEntry.gate);
    const masterGateNorm = masterDetails ? normalizeGateCode(masterDetails.gate) : '';
    const hasMismatch = Boolean(
      masterDetails &&
      masterGateNorm &&
      masterGateNorm !== 'UNASSIGNED' &&
      entryGateNorm &&
      entryGateNorm !== masterGateNorm
    );

    const syncedEntry: FlightPlacardEntry = masterDetails
      ? {
          ...fEntry,
          recordId: masterDetails.recordId,
          gate: masterDetails.gate,
          stand: masterDetails.stand || fEntry.stand,
        }
      : fEntry;

    results.push({
      arrangementId: arr.id,
      arrangementName: arr.name,
      updatedAt: arr.updatedAt,
      entry: syncedEntry,
      arrangement: arr,
      masterRecordId: masterDetails?.recordId,
      masterGate: masterDetails?.gate,
      masterStand: masterDetails?.stand,
      masterStatus: masterDetails?.countdownText,
      hasGateMismatch: hasMismatch,
    });
  }
  return results;
}

export function validateShowHistoryAgainstMasterRecord(
  flightNumber: string,
  liveFlights?: DxbRawFlight[]
): {
  flightNumber: string;
  masterRecordId: string;
  masterGate: string;
  historyGate: string;
  status: 'PASS' | 'MISMATCH';
} {
  const parsedTarget = parseCanonicalFlightQuery(flightNumber, 'EK');
  const candidatePool = liveFlights && liveFlights.length > 0 ? liveFlights : getGlobalLiveFlights();
  const masterFlight = parsedTarget
    ? selectMasterDepartureRecord(
        candidatePool,
        parsedTarget.fullFlightNumber,
        getDisplayedDepartureFlights(),
        parsedTarget.airlineCode
      )
    : null;
  const masterDetails = masterFlight ? resolveMasterFlightOperationalDetails(masterFlight) : null;
  const masterGate = masterDetails?.gate || 'Unassigned';
  const masterRecordId = masterDetails?.recordId || 'N/A';

  if (!parsedTarget || !masterDetails) {
    return {
      flightNumber: parsedTarget?.fullFlightNumber || flightNumber,
      masterRecordId,
      masterGate,
      historyGate: masterGate,
      status: 'PASS',
    };
  }

  const arrangements = WorkspaceSettingsService.loadSavedArrangements();
  let mismatchFound = false;
  let mismatchedGate = masterGate;

  for (const arr of arrangements) {
    for (const fEntry of (arr.flights || [])) {
      const rawEntryFlight = `${fEntry.airlineCode || parsedTarget.airlineCode}${fEntry.flightNumber || ''}`;
      const parsedEntry = parseCanonicalFlightQuery(rawEntryFlight, fEntry.airlineCode || parsedTarget.airlineCode);
      if (
        parsedEntry &&
        parsedEntry.airlineCode === parsedTarget.airlineCode &&
        parsedEntry.numericValue === parsedTarget.numericValue &&
        parsedEntry.suffix === parsedTarget.suffix
      ) {
        const entryGateNorm = normalizeGateCode(fEntry.gate);
        const masterGateNorm = normalizeGateCode(masterDetails.gate);
        if (entryGateNorm && masterGateNorm && masterGateNorm !== 'UNASSIGNED' && entryGateNorm !== masterGateNorm) {
          mismatchFound = true;
          mismatchedGate = fEntry.gate || 'Unassigned';
          GateSynchronizationService.logFlightRecordMismatch(
            'Show History',
            parsedTarget.fullFlightNumber,
            fEntry.recordId || masterRecordId,
            mismatchedGate,
            masterGate,
            'Saved Arrangements / Show History'
          );
        }
      }
    }
  }

  return {
    flightNumber: parsedTarget.fullFlightNumber,
    masterRecordId,
    masterGate,
    historyGate: mismatchFound ? mismatchedGate : masterGate,
    status: mismatchFound ? 'MISMATCH' : 'PASS',
  };
}

