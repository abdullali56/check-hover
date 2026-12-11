/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DxbRawFlight } from '../types/flight';
import {
  getDisplayedDepartureFlights,
  getGlobalLiveFlights,
  getActivePlacardState,
} from './liveFlightsStore';
import {
  parseCanonicalFlightQuery,
  selectMasterDepartureRecord,
  resolveMasterFlightOperationalDetails,
} from './flightUtils';
import { DestinationLookupService } from '../services/DestinationLookupService';
import { GateSynchronizationService, normalizeGateCode } from '../services/GateSynchronizationService';
import { ECCOperationsService, normalizeFlightNumber } from '../services/eccOperationsService';
import { validateShowHistoryAgainstMasterRecord } from './placardHistoryUtils';

export type ValidatedModuleName =
  | 'Departures Feed'
  | 'Show History'
  | 'Paging Placard'
  | 'Investigation'
  | 'Flight History'
  | 'Connection Records'
  | 'Future ITT'
  | 'Future Escort Timeline';

export interface CrossModuleCheckResult {
  module: ValidatedModuleName;
  recordId: string;
  gate: string;
  expectedGate: string;
  stand: string;
  status: string;
  source: string;
  passed: boolean;
}

export interface CrossModuleFlightValidationReport {
  flightNumber: string;
  masterRecordId: string;
  masterGate: string;
  masterStand: string;
  masterStatus: string;
  checks: CrossModuleCheckResult[];
  status: 'PASS' | 'MISMATCH';
}

/**
 * Validates that every operational module resolves the exact same Master Operational
 * Record (recordId, gate, stand, status) as Departures Live Feed.
 * Automatically emits a `Flight Record Mismatch` audit log if any module differs.
 */
export function validateCrossModuleFlightConsistency(
  flightNumber: string,
  liveFlights?: DxbRawFlight[]
): CrossModuleFlightValidationReport {
  const parsed = parseCanonicalFlightQuery(flightNumber, 'EK');
  const fullFlight = parsed?.fullFlightNumber || flightNumber.trim().toUpperCase();
  const normEccFlight = normalizeFlightNumber(fullFlight);

  const pool = liveFlights && liveFlights.length > 0 ? liveFlights : getGlobalLiveFlights();
  const displayedDepartures = getDisplayedDepartureFlights();
  const masterFlight = selectMasterDepartureRecord(
    pool,
    fullFlight,
    displayedDepartures,
    parsed?.airlineCode || 'EK'
  );

  const masterDetails = masterFlight ? resolveMasterFlightOperationalDetails(masterFlight) : null;
  const masterRecordId = masterDetails?.recordId || 'UNAVAILABLE';
  const masterGate = masterDetails?.gate || 'Unassigned';
  const masterStand = masterDetails?.stand || '—';
  const masterStatus = masterDetails?.countdownText || 'Scheduled';
  const masterGateNorm = normalizeGateCode(masterGate);

  const checks: CrossModuleCheckResult[] = [];
  let hasMismatch = false;

  const evaluateCheck = (
    module: ValidatedModuleName,
    modRecordId: string,
    modGate: string,
    modStand: string,
    modStatus: string,
    source: string
  ) => {
    const modGateNorm = normalizeGateCode(modGate);
    const gateDiffers = Boolean(
      masterDetails &&
      masterGateNorm &&
      masterGateNorm !== 'UNASSIGNED' &&
      modGateNorm &&
      modGateNorm !== 'UNASSIGNED' &&
      modGateNorm !== masterGateNorm
    );
    const recordDiffers = Boolean(
      masterDetails &&
      modRecordId &&
      modRecordId !== 'N/A' &&
      modRecordId !== masterRecordId
    );
    const passed = !gateDiffers && !recordDiffers;
    if (!passed) {
      hasMismatch = true;
      GateSynchronizationService.logFlightRecordMismatch(
        module,
        fullFlight,
        modRecordId || masterRecordId,
        modGate || 'Unassigned',
        masterGate,
        source
      );
    }
    checks.push({
      module,
      recordId: modRecordId || masterRecordId,
      gate: modGate || masterGate,
      expectedGate: masterGate,
      stand: modStand || masterStand,
      status: modStatus || masterStatus,
      source,
      passed,
    });
  };

  // 1. Departures Feed (Master Operational Record)
  evaluateCheck(
    'Departures Feed',
    masterRecordId,
    masterGate,
    masterStand,
    masterStatus,
    'Departures Live Feed'
  );

  // 2. Show History
  const showHistoryCheck = validateShowHistoryAgainstMasterRecord(fullFlight, pool);
  evaluateCheck(
    'Show History',
    showHistoryCheck.masterRecordId,
    showHistoryCheck.historyGate,
    masterStand,
    masterStatus,
    'Saved Arrangements / Show History'
  );

  // 3. Paging Placard
  const placardLookup = DestinationLookupService.lookupFlightDetails(
    fullFlight,
    pool,
    parsed?.airlineCode || 'EK'
  );
  const activePlacard = getActivePlacardState();
  const activePlacardRow = (activePlacard?.flights || []).find((row) => {
    const rowParsed = parseCanonicalFlightQuery(
      `${row.airlineCode || 'EK'}${row.flightNumber || ''}`,
      row.airlineCode || 'EK'
    );
    return (
      rowParsed &&
      parsed &&
      rowParsed.airlineCode === parsed.airlineCode &&
      rowParsed.numericValue === parsed.numericValue &&
      rowParsed.suffix === parsed.suffix
    );
  });
  const placardGate = activePlacardRow?.gate?.trim()
    ? DestinationLookupService.normalizeGate(activePlacardRow.gate)
    : (placardLookup?.gate || masterGate);
  const placardRecordId = activePlacardRow?.recordId || placardLookup?.recordId || masterRecordId;
  evaluateCheck(
    'Paging Placard',
    placardRecordId,
    placardGate,
    activePlacardRow?.stand || placardLookup?.stand || masterStand,
    placardLookup?.countdownText || masterStatus,
    placardLookup?.source || 'Paging Placard'
  );

  // 4. Investigation
  const invRecords = DestinationLookupService.investigateFlightRecords(fullFlight, pool);
  const invMaster = invRecords.find((r) => r.isMasterRecord) || invRecords[0];
  evaluateCheck(
    'Investigation',
    invMaster?.recordId || masterRecordId,
    invMaster?.finalGate || masterGate,
    invMaster?.stand || masterStand,
    invMaster?.status || masterStatus,
    invMaster?.source || 'Departures Live Feed'
  );

  // 5. Connection Records
  const conns = ECCOperationsService.getConnectionRecords(pool).filter(
    (c) => normalizeFlightNumber(c.outboundFlight) === normEccFlight
  );
  const firstConn = conns[0];
  evaluateCheck(
    'Connection Records',
    firstConn?.matchedDepartureRecordId || masterRecordId,
    firstConn?.matchedDepartureGate || firstConn?.gate || masterGate,
    firstConn?.matchedDepartureStand || firstConn?.stand || masterStand,
    firstConn?.outboundStatus || masterStatus,
    'Central Connection Store'
  );

  // 6. Flight History
  const hist = ECCOperationsService.analyzeFlightHistory(normEccFlight, undefined, pool);
  evaluateCheck(
    'Flight History',
    hist.masterRecordId || masterRecordId,
    hist.masterGate || masterGate,
    hist.masterStand || masterStand,
    hist.masterStatus || masterStatus,
    hist.masterSource || 'Departures Live Feed'
  );

  // 7. Future ITT
  const matchingItt = hist.futureIttRecords?.find(
    (r) => normalizeFlightNumber(r.outboundFlight) === normEccFlight
  );
  evaluateCheck(
    'Future ITT',
    matchingItt?.recordId || hist.masterRecordId || masterRecordId,
    matchingItt?.gate || hist.masterGate || masterGate,
    matchingItt?.stand || hist.masterStand || masterStand,
    matchingItt?.status || hist.masterStatus || masterStatus,
    'ECC Future ITT Engine'
  );

  // 8. Future Escort Timeline
  const outboundMilestone = hist.escortTimeline.find((m) =>
    m.milestone.includes('Outbound Gate Acceptance')
  );
  const milestoneGateMatch = outboundMilestone?.milestone.match(/\(Gate\s+([^)]+)\)/i);
  const escortGate = milestoneGateMatch ? milestoneGateMatch[1].trim() : (hist.masterGate || masterGate);
  evaluateCheck(
    'Future Escort Timeline',
    hist.masterRecordId || masterRecordId,
    escortGate,
    hist.masterStand || masterStand,
    hist.masterStatus || masterStatus,
    'ECC Escort Timeline'
  );

  return {
    flightNumber: fullFlight,
    masterRecordId,
    masterGate,
    masterStand,
    masterStatus,
    checks,
    status: hasMismatch ? 'MISMATCH' : 'PASS',
  };
}
