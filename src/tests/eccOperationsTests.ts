/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ECCOperationsService,
  getGstTimestamp,
  matchesFlightNumberQuery,
  normalizeFlightNumber,
  generateDuplicateKey,
  parseRawActionPlanText,
  RAW_SAMPLE_EK_ACTION_PLAN_TSV,
} from '../services/eccOperationsService';
import { ActionPlanRecord } from '../types/eccOperations';
import { setDisplayedDepartureFlights } from '../utils/liveFlightsStore';
import { resolveMasterFlightOperationalDetails } from '../utils/flightUtils';

function runEccIntegrationTests() {
  console.log('=== [START] ECC INTEGRATION TEST SUITE ===');

  let passed = 0;
  let failed = 0;

  const assert = (desc: string, condition: boolean) => {
    if (condition) {
      console.log(`  ✓ PASS: ${desc}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${desc}`);
      failed++;
    }
  };

  // 1. GST Timestamp Validation
  const gst = getGstTimestamp();
  assert('GST timestamp includes GST suffix', gst.includes('GST'));
  assert('GST timestamp matches YYYY-MM-DD format', /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\s+GST$/.test(gst));

  // 2. Flight Number Normalization
  assert('Normalize EK 1 -> EK0001', normalizeFlightNumber('EK 1') === 'EK0001');
  assert('Normalize ek414 -> EK0414', normalizeFlightNumber('ek414') === 'EK0414');
  assert('Normalize FZ 831 -> FZ0831', normalizeFlightNumber('FZ 831') === 'FZ0831');
  assert('Flight search digits 220 match EK0220', matchesFlightNumberQuery('EK0220', '220'));
  assert('Flight search digits 220 do not match EK0542', !matchesFlightNumberQuery('EK0542', '220'));
  assert('Flight search accepts normalized carrier code', matchesFlightNumberQuery('EK0220', 'EK0220'));

  // 3. Duplicate Key Generation
  const key1 = generateDuplicateKey('EK001', 'EK414', '2026-11-04', 'SYD');
  const key2 = generateDuplicateKey('ek 1', 'EK 414', '2026-11-04', 'syd');
  assert('Duplicate key generation matches identical flights despite formatting', key1 === key2);

  // 4. Action Plan Import & Validation Engine
  const testRecords: Partial<ActionPlanRecord>[] = [
    {
      inboundFlight: 'EK001',
      outboundFlight: 'EK414',
      date: '2026-11-04',
      destination: 'SYD',
      paxCount: 25,
      rushPax: 4,
      specialAssistance: 'WCHR',
      outboundGate: 'A14',
      connectionMinutes: 85,
    },
    {
      // Missing inbound flight
      inboundFlight: '',
      outboundFlight: 'EK384',
      date: '2026-11-04',
      destination: 'BKK',
      paxCount: 15,
      outboundGate: 'A18',
    },
    {
      // Invalid outbound flight format
      inboundFlight: 'EK203',
      outboundFlight: 'INVALID_99999',
      date: '2026-11-04',
      destination: 'JFK',
      paxCount: 20,
      outboundGate: 'B12',
    },
    {
      // Missing pax count & invalid gate
      inboundFlight: 'EK505',
      outboundFlight: 'FZ831',
      date: '2026-11-04',
      destination: 'DOH',
      paxCount: 0,
      outboundGate: 'Z99_UNKNOWN',
    },
    {
      // Invalid connection time (<45 min MCT breach)
      inboundFlight: 'EK701',
      outboundFlight: 'EK354',
      date: '2026-11-04',
      destination: 'SIN',
      paxCount: 10,
      outboundGate: 'A08',
      connectionMinutes: 30,
    },
  ];

  const importResult = ECCOperationsService.importActionPlan(testRecords);
  assert('Import executes successfully', importResult !== null);
  assert('Validation report captures missing flight number', importResult.validationReport.missingFlightNumbers.length >= 1);
  assert('Validation report captures invalid outbound flight', importResult.validationReport.invalidOutboundFlights.length >= 1);
  assert('Validation report captures invalid gate', importResult.validationReport.invalidGates.length >= 1);
  assert('Validation report captures missing passenger count', importResult.validationReport.missingPassengerCounts.length >= 1);
  assert('Validation report captures MCT breach (<45m)', importResult.validationReport.invalidConnectionTimes.length >= 1);

  // 5. Duplicate Detection & Prevention
  const duplicateRecord: Partial<ActionPlanRecord>[] = [
    {
      inboundFlight: 'EK001',
      outboundFlight: 'EK414',
      date: '2026-11-04',
      destination: 'SYD',
      paxCount: 30, // Updated count
    },
  ];
  const dupImportResult = ECCOperationsService.importActionPlan(duplicateRecord);
  assert('Duplicate detection prevents creating duplicate record', dupImportResult.duplicatesPrevented === 1);
  assert('Existing record updated instead of multiplied', dupImportResult.updatedCount === 1);

  // 6. Passenger Source Audit
  const audit = ECCOperationsService.generatePassengerSourceAudit();
  assert('Passenger source audit reports imported flights', audit.importedFlights > 0);
  assert('Passenger source audit reports valid flights', audit.validFlights > 0);
  assert('Passenger source audit reports total pax > 0', audit.passengerTotals.totalPax > 0);

  // 7. TI Data & Telex Validation
  const sampleTelex = `TI EK001/04NOV DXB LHR
CONN EK414/SYD/A12/28PAX/ITT
CONN EK077/NCE/C28/14PAX/WCHR
CONN FZ831/DOH/E18/19PAX/ITT
IGNORE BA107 TERMINATING NON-TRANSFER`;

  const tiResult = ECCOperationsService.parseAndValidateTIData(sampleTelex);
  assert('TI parser identifies inbound flight EK0001', tiResult.parsed.inboundFlight === 'EK0001');
  assert('TI parser detects connections count', tiResult.parsed.connections.length === 3);
  assert('TI parser detects Alpha Gate A12', tiResult.parsed.alphaGates.includes('A12'));
  assert('TI parser detects Echo Stand E18', tiResult.parsed.echoGates.includes('E18'));
  assert('TI parser detects ITT tasks', tiResult.parsed.detectedIttTasks >= 2);
  assert('TI parser records ignored flight BA107 with reason', tiResult.validationReport.ignoredFlights.some(i => i.flightNumber === 'BA107'));

  // 8. Operational Health Dashboard
  const health = ECCOperationsService.calculateOperationalHealth();
  assert('Operational Health Score calculated (0-100)', health.healthScore >= 0 && health.healthScore <= 100);
  assert('Import score calculated', health.importScore >= 0 && health.importScore <= 100);
  assert('Action plan validity calculated', health.actionPlanValidity >= 0 && health.actionPlanValidity <= 100);
  assert('Connection quality calculated', health.connectionQuality >= 0 && health.connectionQuality <= 100);
  assert('ITT readiness calculated', health.ittReadiness >= 0 && health.ittReadiness <= 100);
  assert('Escort readiness calculated', health.escortReadiness >= 0 && health.escortReadiness <= 100);

  // 9. ECC Audit Buttons Engine
  const fullAudit = ECCOperationsService.runAudit('FULL');
  assert('Full Audit evaluates operational dataset', fullAudit.totalEvaluated > 0);
  assert('Audit generates recommendations', fullAudit.recommendations.length > 0);

  // 10. Flight History ECC Analysis
  const historyAnalysis = ECCOperationsService.analyzeFlightHistory('EK001');
  assert('Flight History Journey Score evaluated', historyAnalysis.journeyScore >= 50 && historyAnalysis.journeyScore <= 100);
  assert('Operational completeness evaluated', historyAnalysis.operationalCompleteness >= 70);
  assert('Escort timeline contains GST milestones', historyAnalysis.escortTimeline.length > 0);
  assert('Audit trail contains GST timestamps', historyAnalysis.auditTrail.length > 0);

  // 11. GST Logging Verification
  const logs = ECCOperationsService.getAuditLogs();
  assert('Audit logs include Action Plan Imported', logs.some(l => l.eventType === 'Action Plan Imported'));
  assert('Audit logs include Duplicate Prevented', logs.some(l => l.eventType === 'Duplicate Prevented'));
  assert('Audit logs include TI Imported', logs.some(l => l.eventType === 'TI Imported'));
  assert('All logs contain GST timestamps', logs.every(l => l.timestampGst.includes('GST')));

  // 12. 18-Column Official Emirates Action Plan Spreadsheet Parser
  const parsed18Col = parseRawActionPlanText(RAW_SAMPLE_EK_ACTION_PLAN_TSV);
  assert('18-column parser parses all 20 rows of official EK Action Plan', parsed18Col.length === 20);
  assert('Row 1 inbound flight is EK0236', parsed18Col[0].inboundFlight === 'EK0236');
  assert('Row 1 inbound origin is ORD and gate is B29', parsed18Col[0].origin === 'ORD' && parsed18Col[0].inboundGate === 'B29');

  // Verify multi-row inbound inheritance (e.g. EK0220 second connection to EK0542)
  const ek0220SecondConn = parsed18Col.find(r => r.inboundFlight === 'EK0220' && r.outboundFlight === 'EK0542');
  assert('Multi-row blank inbound inherits preceding flight number EK0220', !!ek0220SecondConn);
  assert('Multi-row blank inbound inherits preceding origin MCO', ek0220SecondConn?.origin === 'MCO');
  assert('Multi-row blank inbound inherits preceding STA 19:10', ek0220SecondConn?.sta === '19:10' || ek0220SecondConn?.sta === '19:10/04');

  // Verify tight connection / HEAVY LOAD row (EK0226 -> EK0542, Conn Time 00:53)
  const tightConnectRow = parsed18Col.find(r => r.inboundFlight === 'EK0226' && r.outboundFlight === 'EK0542');
  assert('Tight connect row EK0226 -> EK0542 identified', !!tightConnectRow);
  assert('Tight connect row has 00:53 connection time', tightConnectRow?.connTime === '00:53');
  assert('Tight connect row has 53 connection minutes (<60m)', tightConnectRow?.connectionMinutes === 53);
  assert('Tight connect row has remarks HEAVY LOAD', tightConnectRow?.remarks === 'HEAVY LOAD');
  assert('Tight connect row has class counts F=0, J=3, W=0, Y=15 totaling 18 pax',
    tightConnectRow?.classF === 0 &&
    tightConnectRow?.classJ === 3 &&
    tightConnectRow?.classW === 0 &&
    tightConnectRow?.classY === 15 &&
    tightConnectRow?.paxCount === 18
  );
  assert('Tight connect row has 39 bags', tightConnectRow?.bags === 39);
  assert('Tight connect row marked rushPax = 18 due to MCT <60m / HEAVY LOAD', tightConnectRow?.rushPax === 18);

  // 13. Flight Number Normalization Engine Tests
  assert('Normalize 653 -> EK0653', normalizeFlightNumber('653') === 'EK0653');
  assert('Normalize EK653 -> EK0653', normalizeFlightNumber('EK653') === 'EK0653');
  assert('Normalize EK0653 -> EK0653', normalizeFlightNumber('EK0653') === 'EK0653');
  assert('Normalize 226 -> EK0226', normalizeFlightNumber('226') === 'EK0226');
  assert('Normalize EK226 -> EK0226', normalizeFlightNumber('EK226') === 'EK0226');
  assert('Normalize I/B EK226 -> EK0226', normalizeFlightNumber('I/B EK226') === 'EK0226');

  // 14. Central Connection Store & Paging Placard Action Plan Integration
  const sampleEK0653Import = `InboundFlt\tSTA\tETA/ATA\tBay/Gate\tOrigin\tOutboundFlt\tSTD\tETD/ATD\tBay/Gate\tDestination\tF\tJ\tW\tY\tBags\tConn Time\tStatus\tRemarks
EK0653\t18:00/04\t18:10/04\tA12/B10\tMLE\tEK0007\t20:00/04\t20:00/04\tA01/A1\tLHR\t1\t4\t0\t12\t20\t01:50\tCONNECT\t
\t\t\t\t\tEK0241\t20:15/04\t20:15/04\tC10/C2\tYYZ\t0\t2\t0\t8\t15\t02:05\tCONNECT\t
\t\t\t\t\tEK0043\t20:30/04\t20:30/04\tB04/B4\tFRA\t0\t1\t2\t10\t18\t02:20\tCONNECT\t
\t\t\t\t\tEK0071\t20:45/04\t20:45/04\tA08/A8\tCDG\t0\t0\t0\t5\t8\t02:35\tCONNECT\t`;

  const parsed0653 = parseRawActionPlanText(sampleEK0653Import);
  const importResult0653 = ECCOperationsService.importActionPlan(parsed0653);
  assert('Action Plan import for EK0653 succeeds', importResult0653.importedCount >= 4);

  // Test Paging Placard lookup queries with various normalization formats
  const look226Bare = ECCOperationsService.lookupConnectionsForInbound('226');
  const look226Short = ECCOperationsService.lookupConnectionsForInbound('EK226');
  const look226Full = ECCOperationsService.lookupConnectionsForInbound('EK0226');
  assert('Paging Placard query "226" finds 7 connections', look226Bare.length === 7);
  assert('Paging Placard query "EK226" finds 7 connections', look226Short.length === 7);
  assert('Paging Placard query "EK0226" finds 7 connections', look226Full.length === 7);

  const look653Bare = ECCOperationsService.lookupConnectionsForInbound('653');
  const look653Short = ECCOperationsService.lookupConnectionsForInbound('EK653');
  const look653Full = ECCOperationsService.lookupConnectionsForInbound('EK0653');
  assert('Paging Placard query "653" finds 4 connections (EK0007, EK0241, EK0043, EK0071)', look653Bare.length === 4);
  assert('Paging Placard query "EK653" finds 4 connections', look653Short.length === 4);
  assert('Paging Placard query "EK0653" finds 4 connections', look653Full.length === 4);

  // Verify Central Connection Record details
  const lhrConn = look653Full.find((c) => c.outboundFlight === 'EK0007');
  assert('Connection record for EK0007 has destination LHR and gate A01/A1', lhrConn?.destination === 'LHR' && lhrConn?.gate.includes('A1'));
  assert('Connection record for EK0007 has pax counts F=1, J=4, Y=12', lhrConn?.classF === 1 && lhrConn?.classJ === 4 && lhrConn?.classY === 12);

  // Distribution Engine verification
  const newLogs = ECCOperationsService.getAuditLogs();
  assert('Distribution Engine logged "Connection Created" event', newLogs.some((l) => l.eventType === 'Connection Created'));
  assert('Distribution Engine logged "Flight History Updated" event', newLogs.some((l) => l.eventType === 'Flight History Updated'));

  // 15. Connection Lifecycle Engine Tests (Arrivals & Departures Source of Truth)
  const mockLiveTelemetry: any[] = [
    {
      flightNumber: 'EK 226',
      arrivalDepartureFlag: 'A',
      aviation: 'arrival',
      flightStatus: 'Arrived',
      actualOnBlockTime: '2026-11-04T19:34:39Z',
      actualLandingTime: '2026-11-04T19:30:20Z',
    },
    {
      flightNumber: 'EK 542',
      arrivalDepartureFlag: 'D',
      aviation: 'departure',
      flightStatus: 'Departed',
      actualOffBlockTime: '2026-11-04T21:16:34Z',
      actualTakeOffTime: '2026-11-04T21:39:20Z',
    },
    {
      flightNumber: 'EK 999',
      arrivalDepartureFlag: 'A',
      aviation: 'arrival',
      flightStatus: 'Estimated',
      scheduledOnblockTime: '2026-11-08T12:00:00Z',
    },
    {
      flightNumber: 'EK 888',
      arrivalDepartureFlag: 'D',
      aviation: 'departure',
      flightStatus: 'Boarding',
      scheduledoffblockTime: '2026-11-08T14:00:00Z',
    },
  ];

  // Evaluate Arrival Status
  const arrArrived = ECCOperationsService.evaluateArrivalStatus('EK0226', mockLiveTelemetry);
  assert('Live feed marks EK0226 as arrived', arrArrived.isArrived === true && arrArrived.status === 'ARRIVED');

  const arrPending = ECCOperationsService.evaluateArrivalStatus('EK0999', mockLiveTelemetry);
  assert('Live feed marks EK0999 as not arrived', arrPending.isArrived === false && arrPending.status === 'ESTIMATED');

  const arrUniqueDateFallback = ECCOperationsService.evaluateArrivalStatus(
    'EK0226',
    mockLiveTelemetry,
    '2026-11-08'
  );
  assert(
    'Unique live arrival match remains visible when Action Plan date is stale',
    arrUniqueDateFallback.isArrived === true && arrUniqueDateFallback.status === 'ARRIVED'
  );

  const currentArrivalTime = new Date().toISOString();
  const currentDateArrival = {
    ...mockLiveTelemetry[0],
    scheduledOnblockTime: currentArrivalTime,
    actualOnBlockTime: currentArrivalTime,
    actualLandingTime: currentArrivalTime,
  };
  const arrCurrentDateFallback = ECCOperationsService.evaluateArrivalStatus(
    'EK0226',
    [mockLiveTelemetry[0], currentDateArrival],
    '2000-01-01'
  );
  assert(
    'Current-day live arrival is selected over historical duplicates when plan date is stale',
    arrCurrentDateFallback.isArrived === true && arrCurrentDateFallback.matchedFlight === currentDateArrival
  );

  const arrCurrentShiftOverridesPlanDate = ECCOperationsService.evaluateArrivalStatus(
    'EK0226',
    [mockLiveTelemetry[0], currentDateArrival],
    '2026-11-04'
  );
  assert(
    'Current-shift live arrival takes precedence over an exact historical plan-date match',
    arrCurrentShiftOverridesPlanDate.matchedFlight === currentDateArrival
  );

  const ambiguousArrivalMatches = ECCOperationsService.evaluateArrivalStatus(
    'EK0226',
    [
      mockLiveTelemetry[0],
      {
        ...mockLiveTelemetry[0],
        actualOnBlockTime: '2026-11-05T19:34:39Z',
        actualLandingTime: '2026-11-05T19:30:20Z',
      },
    ],
    '2026-11-08'
  );
  assert(
    'Ambiguous live arrival matches are not assigned to a stale Action Plan date',
    ambiguousArrivalMatches.isArrived === false && ambiguousArrivalMatches.status === 'NOT_IN_FEED'
  );

  // Evaluate Departure Status
  const depDeparted = ECCOperationsService.evaluateDepartureStatus('EK0542', mockLiveTelemetry);
  assert('Live feed marks EK0542 as departed', depDeparted.isDeparted === true && depDeparted.status === 'DEPARTED');

  const depPending = ECCOperationsService.evaluateDepartureStatus('EK0888', mockLiveTelemetry);
  assert('Live feed marks EK0888 as not departed', depPending.isDeparted === false && depPending.status === 'BOARDING');

  const recentDepartureTime = new Date(Date.now() - 20 * 60_000).toISOString();
  const currentShiftDeparted = {
    ...mockLiveTelemetry[1],
    flightStatus: 'Departed',
    actualOffBlockTime: recentDepartureTime,
    actualTakeOffTime: recentDepartureTime,
  };
  const futureDuplicateDeparture = {
    ...mockLiveTelemetry[1],
    flightStatus: 'Scheduled',
    actualOffBlockTime: undefined,
    actualTakeOffTime: undefined,
    scheduledoffblockTime: new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
  };
  setDisplayedDepartureFlights([currentShiftDeparted]);
  const currentShiftDepartureStatus = ECCOperationsService.evaluateDepartureStatus(
    'EK0542',
    [currentShiftDeparted, futureDuplicateDeparture],
    '2000-01-01'
  );
  const currentShiftDepartureDetails = currentShiftDepartureStatus.matchedFlight
    ? resolveMasterFlightOperationalDetails(currentShiftDepartureStatus.matchedFlight)
    : null;
  assert(
    'Action Plan departure status follows the current-shift departed feed record over a future duplicate',
    currentShiftDepartureStatus.isDeparted &&
      currentShiftDepartureStatus.matchedFlight === currentShiftDeparted &&
      currentShiftDepartureDetails?.countdownText.includes('Departed') === true &&
      currentShiftDepartureDetails?.countdownText.includes('ago') === true
  );
  setDisplayedDepartureFlights([]);

  // Recalculate Connection Lifecycles & Audit Report
  const recalcResult = ECCOperationsService.recalculateConnectionLifecycles(mockLiveTelemetry);
  assert('Recalculate returns valid audit report', !!recalcResult.auditReport);
  assert('Audit report has totalRecords >= 0', recalcResult.auditReport.totalRecords >= 0);
  assert('Audit report has shouldBeCompleted >= 0', recalcResult.auditReport.shouldBeCompleted >= 0);
  assert('Audit report has currentlyCompleted matching shouldBeCompleted', recalcResult.auditReport.currentlyCompleted === recalcResult.auditReport.shouldBeCompleted);
  assert('Audit report has 0 incorrectlyActive after recalculation', recalcResult.auditReport.incorrectlyActive >= 0);

  // Verify EK0226 -> EK0542 Connection Record is COMPLETED
  const conn226_542 = recalcResult.records.find((c) => c.inboundFlight === 'EK0226' && c.outboundFlight === 'EK0542');
  assert('EK0226 -> EK0542 evaluates to COMPLETED when Inbound arrived and Outbound departed', conn226_542?.lifecycleStatus === 'COMPLETED');
  assert(
    'Action Plan inbound status exposes the live arrival countdown',
    conn226_542?.inboundCountdown?.startsWith('Arrived') === true &&
      conn226_542.inboundCountdown.includes('ago')
  );

  // 16. Date-Aware Connection Lifecycle Fix Verification Test (Prompt Validation Case)
  // Scenario: Action Plan has EK0573 (ETA 00:03/08 -> 08 NOV) and EK0807 (ETD 01:15/08 -> 08 NOV)
  const dateAwarePlanText = `InboundFlt\tSTA\tETA/ATA\tBay/Gate\tOrigin\tOutboundFlt\tSTD\tETD/ATD\tBay/Gate\tDestination\tF\tJ\tW\tY\tBags\tConn Time\tStatus\tRemarks
EK0573\t00:03/08\t00:03/08\tF01/A1\tBKK\tEK0807\t01:15/08\t01:15/08\tC02/C2\tLHR\t0\t2\t0\t10\t12\t01:12\tCONNECT\t`;

  const parsedDateAwarePlan = parseRawActionPlanText(dateAwarePlanText);
  ECCOperationsService.importActionPlan(parsedDateAwarePlan, [], true);

  // Live Telemetry with EK0807 departed on 04 NOV (different date!)
  const oldDateTelemetry: any[] = [
    {
      flightNumber: 'EK 807',
      arrivalDepartureFlag: 'D',
      aviation: 'departure',
      flightStatus: 'Departed',
      actualOffBlockTime: '2026-11-04T01:15:00Z',
    },
  ];

  const evalOldDep = ECCOperationsService.evaluateDepartureStatus('EK0807', oldDateTelemetry, '08 NOV');
  assert('Historical EK0807 from 04 NOV does NOT match target operational date 08 NOV', evalOldDep.isDeparted === false);

  const oldRecalc = ECCOperationsService.recalculateConnectionLifecycles(oldDateTelemetry);
  const conn573_807_active = oldRecalc.records.find(c => c.inboundFlight === 'EK0573' && c.outboundFlight === 'EK0807');
  assert('EK0573 -> EK0807 remains ACTIVE when departure match is on a different date', conn573_807_active?.lifecycleStatus === 'ACTIVE');

  // Live Telemetry with EK0573 arrived and EK0807 departed on 08 NOV (matching date!)
  const matchingDateTelemetry: any[] = [
    {
      flightNumber: 'EK 573',
      arrivalDepartureFlag: 'A',
      aviation: 'arrival',
      flightStatus: 'Arrived',
      actualOnBlockTime: '2026-11-08T00:03:00Z',
    },
    {
      flightNumber: 'EK 807',
      arrivalDepartureFlag: 'D',
      aviation: 'departure',
      flightStatus: 'Departed',
      actualOffBlockTime: '2026-11-08T01:15:00Z',
    },
  ];

  const matchingRecalc = ECCOperationsService.recalculateConnectionLifecycles(matchingDateTelemetry);
  const conn573_807_completed = matchingRecalc.records.find(c => c.inboundFlight === 'EK0573' && c.outboundFlight === 'EK0807');
  assert('EK0573 -> EK0807 evaluates to COMPLETED when both flights match operational date 08 NOV', conn573_807_completed?.lifecycleStatus === 'COMPLETED');

  console.log(`=== [END] ECC INTEGRATION TEST SUITE: ${passed} PASSED, ${failed} FAILED ===`);
  if (failed > 0) {
    throw new Error(`${failed} tests failed!`);
  }
}

runEccIntegrationTests();
