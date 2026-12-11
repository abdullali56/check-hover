/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Regression Tests: Master Operational Record Flight Selection
 * Verifies that Departures Live Feed is the single source of truth across:
 * - Paging Placard (DestinationLookupService.lookupFlightDetails)
 * - Show History (getFlightPlacardHistory & validateShowHistoryAgainstMasterRecord)
 * - Flight Investigation (DestinationLookupService.investigateFlightRecords)
 * - Flight History, Connection Records, Future ITT, Future Escort Timeline (ECCOperationsService)
 * - Diagnostics & Audit Logs (GateSynchronizationService & validateCrossModuleFlightConsistency)
 */

// Polyfill browser globals before dynamic module imports
const memoryStorage = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (memoryStorage.has(k) ? memoryStorage.get(k)! : null),
  setItem: (k: string, v: string) => {
    memoryStorage.set(k, String(v));
  },
  removeItem: (k: string) => {
    memoryStorage.delete(k);
  },
  clear: () => {
    memoryStorage.clear();
  },
};
(globalThis as any).window = globalThis;

import type { DxbRawFlight } from '../types/flight';

async function runMasterRecordTests() {
  console.log('=== [START] FLIGHT SELECTION MASTER RECORD TESTS ===');

  const {
    selectMasterDepartureRecord,
    resolveMasterFlightOperationalDetails,
    isVisibleMasterDepartureStatus,
  } = await import('../utils/flightUtils');
  const {
    setDisplayedDepartureFlights,
    setGlobalLiveFlights,
    setActivePlacardState,
  } = await import('../utils/liveFlightsStore');
  const { DestinationLookupService } = await import('../services/DestinationLookupService');
  const { GateSynchronizationService } = await import('../services/GateSynchronizationService');
  const { ECCOperationsService } = await import('../services/eccOperationsService');
  const {
    getFlightPlacardHistory,
    validateShowHistoryAgainstMasterRecord,
  } = await import('../utils/placardHistoryUtils');
  const { validateCrossModuleFlightConsistency } = await import('../utils/flightMasterValidation');
  const { WorkspaceSettingsService } = await import('../services/WorkspaceSettingsService');

  let passed = 0;
  let failed = 0;

  const assert = (desc: string, condition: boolean, details?: string) => {
    if (condition) {
      console.log(`  ✓ PASS: ${desc}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${desc}${details ? ` (${details})` : ''}`);
      failed++;
    }
  };

  const nowMs = Date.now();
  // DXB FIS timestamps represent Asia/Dubai (+04:00) wall-clock time
  const isoAtOffsetMinutes = (mins: number) =>
    new Date(nowMs + mins * 60_000 + 4 * 3600_000).toISOString();

  // Conflicting EK302 records:
  // 1) Closer timestamp (-3m overdue / earlier operational turn) at Gate A18, Stand B04
  // 2) Farther future shift record (+300m) at Gate B21
  // 3) Departures Live Feed Master Record (+95m -> Departs in 1h 35m) at Gate C23, Stand F13
  const staleCloserEk302: DxbRawFlight = {
    aodbUniqueField: 'STALE-EK302-A18',
    flightNumber: '302',
    airlineCode_iata: 'EK',
    airlineName: 'Emirates',
    arrivalDepartureFlag: 'D',
    aircraftTerminal: '3',
    destination_iata: 'PVG',
    destinationName: 'SHANGHAI',
    scheduledoffblockTime: isoAtOffsetMinutes(-3),
    gateNumber: 'A18',
    aircraftParkingPosition: 'B04',
    flightRemarksCode: 'DEP',
    flightStatus: 'Airborne',
  };

  const masterVisibleEk302: DxbRawFlight = {
    aodbUniqueField: 'MASTER-EK302-C23',
    flightNumber: '302',
    airlineCode_iata: 'EK',
    airlineName: 'Emirates',
    arrivalDepartureFlag: 'D',
    aircraftTerminal: '3',
    destination_iata: 'PVG',
    destinationName: 'SHANGHAI',
    scheduledoffblockTime: isoAtOffsetMinutes(95), // 1h 35m -> "Departs in 1h 35m"
    gateNumber: 'C23',
    aircraftParkingPosition: 'F13',
    flightRemarksCode: 'SCH',
    flightStatus: 'Scheduled',
  };

  const laterEk302: DxbRawFlight = {
    aodbUniqueField: 'LATER-EK302-B21',
    flightNumber: '302',
    airlineCode_iata: 'EK',
    airlineName: 'Emirates',
    arrivalDepartureFlag: 'D',
    aircraftTerminal: '3',
    destination_iata: 'PVG',
    destinationName: 'SHANGHAI',
    scheduledoffblockTime: isoAtOffsetMinutes(320),
    gateNumber: 'B21',
    aircraftParkingPosition: 'D08',
    flightRemarksCode: 'SCH',
    flightStatus: 'Scheduled',
  };

  // Additional flights for Final Call, Boarding, Gate Open status priority checks
  const boardingEk414: DxbRawFlight = {
    aodbUniqueField: 'MASTER-EK414-A09',
    flightNumber: '414',
    airlineCode_iata: 'EK',
    airlineName: 'Emirates',
    arrivalDepartureFlag: 'D',
    aircraftTerminal: '3',
    destination_iata: 'SYD',
    destinationName: 'SYDNEY',
    scheduledoffblockTime: isoAtOffsetMinutes(25),
    gateNumber: 'A09',
    aircraftParkingPosition: 'A12',
    flightRemarksCode: 'BRD',
    flightStatus: 'Boarding',
  };

  const finalCallEk585: DxbRawFlight = {
    aodbUniqueField: 'MASTER-EK585-B15',
    flightNumber: '585',
    airlineCode_iata: 'EK',
    airlineName: 'Emirates',
    arrivalDepartureFlag: 'D',
    aircraftTerminal: '3',
    destination_iata: 'DAC',
    destinationName: 'DHAKA',
    scheduledoffblockTime: isoAtOffsetMinutes(15),
    gateNumber: 'B15',
    aircraftParkingPosition: 'B22',
    flightRemarksCode: 'FIN',
    flightStatus: 'Final Call',
  };

  const gateOpenEk600: DxbRawFlight = {
    aodbUniqueField: 'MASTER-EK600-C08',
    flightNumber: '600',
    airlineCode_iata: 'EK',
    airlineName: 'Emirates',
    arrivalDepartureFlag: 'D',
    aircraftTerminal: '3',
    destination_iata: 'KHI',
    destinationName: 'KARACHI',
    scheduledoffblockTime: isoAtOffsetMinutes(45),
    gateNumber: 'C08',
    aircraftParkingPosition: 'E05',
    flightRemarksCode: 'GOP',
    flightStatus: 'Gate Open',
  };

  const allFlights: DxbRawFlight[] = [
    staleCloserEk302,
    laterEk302,
    masterVisibleEk302,
    boardingEk414,
    finalCallEk585,
    gateOpenEk600,
  ];

  // Register Departures Live Feed displayed flights & global live flights
  setGlobalLiveFlights(allFlights);
  setDisplayedDepartureFlights([masterVisibleEk302, boardingEk414, finalCallEk585, gateOpenEk600]);
  GateSynchronizationService.clearFlightRecordMismatchLogs();

  // 1. Master Status Qualification
  assert('Departs in 1h 35m qualifies as Master Departure Status', isVisibleMasterDepartureStatus(masterVisibleEk302));
  assert('Boarding qualifies as Master Departure Status', isVisibleMasterDepartureStatus(boardingEk414));
  assert('Final Call qualifies as Master Departure Status', isVisibleMasterDepartureStatus(finalCallEk585));
  assert('Gate Open qualifies as Master Departure Status', isVisibleMasterDepartureStatus(gateOpenEk600));
  assert('Completed/Departed stale record does not qualify as Master Departure Status', !isVisibleMasterDepartureStatus(staleCloserEk302));

  // 2. selectMasterDepartureRecord prioritizes exact Departures Live Feed Master Record
  const selectedEk302 = selectMasterDepartureRecord(allFlights, 'EK302', [masterVisibleEk302], 'EK');
  assert(
    'selectMasterDepartureRecord picks MASTER-EK302-C23 instead of closer-timestamp A18',
    selectedEk302?.aodbUniqueField === 'MASTER-EK302-C23' && selectedEk302?.gateNumber === 'C23',
    `got ${selectedEk302?.aodbUniqueField} / ${selectedEk302?.gateNumber}`
  );

  const resolvedDetails = selectedEk302 ? resolveMasterFlightOperationalDetails(selectedEk302) : null;
  assert(
    'resolveMasterFlightOperationalDetails returns Gate C23, Stand F13, MASTER-EK302-C23',
    resolvedDetails?.recordId === 'MASTER-EK302-C23' &&
      resolvedDetails?.gate === 'C23' &&
      resolvedDetails?.stand === 'F13' &&
      resolvedDetails?.countdownText.includes('Departs in')
  );

  // 3. Paging Placard lookupFlightDetails
  const lookup = DestinationLookupService.lookupFlightDetails('EK302', allFlights);
  assert(
    'DestinationLookupService.lookupFlightDetails returns Gate C23, Stand F13, MASTER-EK302-C23',
    lookup?.recordId === 'MASTER-EK302-C23' && lookup?.gate === 'C23' && lookup?.stand === 'F13',
    `got ${lookup?.recordId} / ${lookup?.gate} / ${lookup?.stand}`
  );

  // 4. Investigation records exclude proximityMinutes and mark Master Record C23
  const invRecords = DestinationLookupService.investigateFlightRecords('EK302', allFlights);
  const masterInv = invRecords.find((r) => r.isMasterRecord);
  assert(
    'investigateFlightRecords identifies MASTER-EK302-C23 (Gate C23) with no proximityMinutes',
    Boolean(masterInv) &&
      masterInv.recordId === 'MASTER-EK302-C23' &&
      masterInv.finalGate === 'C23' &&
      masterInv.stand === 'F13' &&
      !('proximityMinutes' in masterInv)
  );

  // 5. Saved Placard & Active Placard State synced to Master C23
  WorkspaceSettingsService.addSavedArrangement(
    [
      {
        airlineCode: 'EK',
        flightNumber: '302',
        destinationCode: 'PVG',
        fullDestination: 'SHANGHAI',
        gate: 'C23',
        stand: 'F13',
        recordId: 'MASTER-EK302-C23',
        passengerInfo: 'y10',
      },
    ],
    'CONNECTIONS',
    'EK184',
    'Test Synced EK302 Arrangement'
  );

  setActivePlacardState({
    inboundFlight: 'EK184',
    placardType: 'CONNECTIONS',
    remarks: '',
    flights: [
      {
        airlineCode: 'EK',
        flightNumber: '302',
        destinationCode: 'PVG',
        fullDestination: 'SHANGHAI',
        gate: 'C23',
        stand: 'F13',
        recordId: 'MASTER-EK302-C23',
        passengerInfo: 'y10',
      },
    ],
  });

  const placardHistory = getFlightPlacardHistory('EK302', allFlights);
  assert(
    'Show History (getFlightPlacardHistory) binds MASTER-EK302-C23 & Gate C23',
    placardHistory.length > 0 &&
      placardHistory[0].masterRecordId === 'MASTER-EK302-C23' &&
      placardHistory[0].masterGate === 'C23' &&
      placardHistory[0].entry.gate === 'C23'
  );

  // 6. ECC Action Plan, Connection Records, Flight History, Future ITT, Future Escort Timeline
  ECCOperationsService.importActionPlan([
    {
      inboundFlight: 'EK0184',
      origin: 'MAN',
      sta: '05:00',
      etaAta: '04:55',
      inboundStand: 'A05',
      inboundGate: 'A05',
      outboundFlight: 'EK0302',
      std: '08:00',
      etdCtd: '08:00',
      outboundStand: 'F13',
      outboundGate: 'C23',
      destination: 'PVG',
      destinationName: 'SHANGHAI',
      paxCount: 12,
      connTime: '00:45',
      connectionMinutes: 45,
      isIttEligible: true,
      remarks: 'VALID SYNCED',
      status: 'VALID',
      date: '2026-11-12',
    },
  ], [], true);

  const connections = ECCOperationsService.getConnectionRecords(allFlights);
  const ek302Conn = connections.find((c) => c.outboundFlight === 'EK0302');
  assert(
    'Connection Records bind MASTER-EK302-C23, Gate C23, Stand F13',
    ek302Conn?.matchedDepartureRecordId === 'MASTER-EK302-C23' &&
      ek302Conn?.matchedDepartureGate === 'C23' &&
      ek302Conn?.matchedDepartureStand === 'F13'
  );

  const historyAnalysis = ECCOperationsService.analyzeFlightHistory('EK302', undefined, allFlights);
  assert(
    'Flight History binds Master Record ID MASTER-EK302-C23, Gate C23, Stand F13',
    historyAnalysis.masterRecordId === 'MASTER-EK302-C23' &&
      historyAnalysis.masterGate === 'C23' &&
      historyAnalysis.masterStand === 'F13'
  );
  assert(
    'Future ITT uses Master Gate C23 & Stand F13',
    Boolean(historyAnalysis.futureIttRecords?.length) &&
      historyAnalysis.futureIttRecords![0].gate === 'C23' &&
      historyAnalysis.futureIttRecords![0].stand === 'F13' &&
      historyAnalysis.futureIttRecords![0].recordId === 'MASTER-EK302-C23',
    JSON.stringify(historyAnalysis.futureIttRecords)
  );
  assert(
    'Future Escort Timeline uses Gate C23 & Stand F13 (no hardcoded A14/B22)',
    historyAnalysis.escortTimeline.some(
      (e) => `${e.milestone} ${e.notes || ''}`.includes('C23') && `${e.milestone} ${e.notes || ''}`.includes('F13')
    ) &&
      !historyAnalysis.escortTimeline.some(
        (e) => `${e.milestone} ${e.notes || ''}`.includes('A14') || `${e.milestone} ${e.notes || ''}`.includes('B22')
      )
  );

  // 7. Cross-module PASS validation
  const passReport = validateCrossModuleFlightConsistency('EK302', allFlights);
  assert(
    'Cross-Module Validation EK302 returns PASS across all 8 modules',
    passReport.status === 'PASS' &&
      passReport.checks.length === 8 &&
      passReport.checks.every((c) => c.passed && c.gate === 'C23'),
    JSON.stringify(passReport.checks)
  );

  // 8. Mismatch Detection & Audit Log Verification
  GateSynchronizationService.clearFlightRecordMismatchLogs();
  setActivePlacardState({
    inboundFlight: 'EK184',
    placardType: 'CONNECTIONS',
    remarks: '',
    flights: [
      {
        airlineCode: 'EK',
        flightNumber: '302',
        destinationCode: 'PVG',
        fullDestination: 'SHANGHAI',
        gate: 'A18', // Conflicting stale gate
        stand: 'B04',
        recordId: 'STALE-EK302-A18',
        passengerInfo: 'y10',
      },
    ],
  });

  const mismatchReport = validateCrossModuleFlightConsistency('EK302', allFlights);
  const auditLogs = GateSynchronizationService.getFlightRecordMismatchLogs();
  const placardAuditLog = auditLogs.find((l) => l.module === 'Paging Placard');
  assert(
    'Mismatch detection flags MISMATCH and creates Flight Record Mismatch audit log',
    mismatchReport.status === 'MISMATCH' &&
      Boolean(placardAuditLog) &&
      placardAuditLog!.type === 'Flight Record Mismatch' &&
      placardAuditLog!.recordId === 'STALE-EK302-A18' &&
      placardAuditLog!.gate === 'A18' &&
      placardAuditLog!.expectedGate === 'C23' &&
      placardAuditLog!.source.length > 0
  );

  // Validate Show History mismatch logger directly
  WorkspaceSettingsService.addSavedArrangement(
    [
      {
        airlineCode: 'EK',
        flightNumber: '302',
        destinationCode: 'PVG',
        fullDestination: 'SHANGHAI',
        gate: 'A18',
        passengerInfo: 'y5',
      },
    ],
    'CONNECTIONS',
    'EK184',
    'Mismatched Arrangement'
  );
  const showHistValidation = validateShowHistoryAgainstMasterRecord('EK302', allFlights);
  const updatedLogs = GateSynchronizationService.getFlightRecordMismatchLogs();
  assert(
    'validateShowHistoryAgainstMasterRecord logs Flight Record Mismatch for A18 vs C23',
    showHistValidation.status === 'MISMATCH' &&
      updatedLogs.some((l) => l.module === 'Show History' && l.gate === 'A18' && l.expectedGate === 'C23')
  );

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) {
    process.exit(1);
  }
  process.exit(0);
}

runMasterRecordTests().catch((err) => {
  console.error('Test runner crashed:', err);
  process.exit(1);
});
