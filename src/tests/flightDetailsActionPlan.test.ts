/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { DxbRawFlight } from '../types/flight';
import { ECCOperationsService } from '../services/eccOperationsService';
import { FlightRoutingService } from '../services/FlightRoutingService';
import { ThemeComplianceScanner } from '../utils/themeComplianceScanner';
import {
  buildConnectionTeamsMessage,
  buildPlacardArrangementFromActionPlan,
  resolveActionPlanLegDate,
  resolveCanonicalFlightIdentity,
  resolveDxbTimestampMs,
  resolveInboundTimingPresentation,
  resolveOutboundPresentation,
  sanitizeActionPlanDisplayText,
  selectFlightActionPlanRecords,
} from '../utils/flightActionPlanSelector';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let passed = 0;
let failed = 0;

function assert(condition: unknown, message: string): void {
  if (condition) {
    console.log(`  ✓ ${message}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${message}`);
    failed++;
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual === expected) {
    console.log(`  ✓ ${message}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${message} (expected=${JSON.stringify(expected)}, actual=${JSON.stringify(actual)})`);
    failed++;
  }
}

function makeFlight(overrides: Partial<DxbRawFlight>): DxbRawFlight {
  return {
    aodbUniqueField: `AODB_${Math.random().toString(36).slice(2, 8)}`,
    flightNumber: 'EK502',
    airlineCode_iata: 'EK',
    airlineName: 'Emirates',
    arrivalDepartureFlag: 'A',
    aviation: 'arrival',
    aircraftTerminal: '3',
    origin_iata: 'LHR',
    originName: 'London Heathrow',
    destination_iata: 'DXB',
    destinationName: 'Dubai International',
    flightStatus: 'On Time',
    ...overrides,
  };
}

function resetStores(): void {
  ECCOperationsService.resetSyncForTesting();
  ECCOperationsService.clearActionPlans();
}

async function runTests(): Promise<void> {
  console.log('\n=======================================================');
  console.log('  FLIGHT DETAILS ACTION PLAN TAB VERIFICATION SUITE');
  console.log('=======================================================\n');

  // ------------------------------------------------------------------
  // 1. Canonical Flight Identity & Carrier Preservation
  // ------------------------------------------------------------------
  console.log('[1] Flight Normalization & Carrier Preservation');
  const idEkSpace = resolveCanonicalFlightIdentity('ek 502');
  const idEkPadded = resolveCanonicalFlightIdentity('EK0502');
  const idFz = resolveCanonicalFlightIdentity('FZ 123', 'FZ');
  const idEk123 = resolveCanonicalFlightIdentity('EK 123', 'EK');
  assertEqual(idEkSpace?.normalizedFlight, 'EK0502', 'EK 502 normalizes to EK0502');
  assertEqual(idEkPadded?.normalizedFlight, 'EK0502', 'EK0502 matches canonical EK0502');
  assertEqual(idFz?.normalizedFlight, 'FZ0123', 'FZ 123 preserves FZ carrier code');
  assert(
    idFz?.normalizedFlight !== idEk123?.normalizedFlight,
    'FZ123 stays strictly separate from EK123'
  );

  // ------------------------------------------------------------------
  // 2. Operational Date & Midnight / Month Boundary Resolution
  // ------------------------------------------------------------------
  console.log('\n[2] Midnight & Month-Boundary Operational Date Handling');
  const rolloverDec = resolveActionPlanLegDate('00:10/01', undefined, '2026-11-30', '2026-11-30');
  assertEqual(rolloverDec.isoDate, '2026-12-01', 'Nov 30 + /01 rolls cleanly forward to 2026-12-01');

  const rolloverPrevMonth = resolveActionPlanLegDate('23:50/30', undefined, '2026-12-01', '2026-12-01');
  assertEqual(rolloverPrevMonth.isoDate, '2026-11-30', 'Dec 01 + /30 rolls cleanly back to 2026-11-30');

  const midnightEtaMs = resolveDxbTimestampMs('2026-11-30', '00:10/01');
  const expectedMidnightEtaMs = Date.UTC(2026, 11, 1, 0 - 4, 10, 0);
  assertEqual(midnightEtaMs, expectedMidnightEtaMs, 'Midnight-crossing ETA/DD resolves exact DXB (+04:00) epoch ms');

  // ------------------------------------------------------------------
  // 3. Inbound Countdown, Precedence, ATA Transition & Anti-Negative Rules
  // ------------------------------------------------------------------
  console.log('\n[3] Inbound Timing Presentation & Strict Inbound Isolation');
  const nowActive = Date.UTC(2026, 10, 28, 10, 0, 0); // 14:00 GST (Nov 28)

  // ETA preferred over STA
  const activeInboundWithEta = resolveInboundTimingPresentation(
    {
      inboundFlight: 'EK502',
      inboundOrigin: 'BOM',
      inboundSta: '14:15/28',
      inboundEtaAta: '14:24/28',
      operationalDateIso: '2026-11-28',
      operationalDateLabel: '28 NOV',
      liveArrivalFlight: makeFlight({
        flightNumber: 'EK0502',
        origin_iata: 'BOM',
        originName: 'Mumbai',
        scheduledOnblockTime: '2026-11-28T14:15:00+04:00',
        estimatedOnBlockTime: '2026-11-28T14:24:00+04:00',
        gateNumber: 'B14',
        aircraftParkingPosition: 'B14',
      }),
    },
    nowActive
  );
  assertEqual(activeInboundWithEta.timingSource, 'ETA', 'Active inbound prefers ETA over STA');
  assertEqual(activeInboundWithEta.countdownLabel, 'Arrives in 24m', 'Active inbound displays "Arrives in 24m"');
  assert(!activeInboundWithEta.countdownLabel.includes('Departs in'), 'Inbound never displays "Departs in"');

  // STA used when ETA unavailable
  const activeInboundStaOnly = resolveInboundTimingPresentation(
    {
      inboundFlight: 'EK502',
      inboundOrigin: 'BOM',
      inboundSta: '15:12/28',
      operationalDateIso: '2026-11-28',
      operationalDateLabel: '28 NOV',
      liveArrivalFlight: makeFlight({
        flightNumber: 'EK0502',
        scheduledOnblockTime: '2026-11-28T15:12:00+04:00',
      }),
    },
    nowActive
  );
  assertEqual(activeInboundStaOnly.timingSource, 'STA', 'Active inbound falls back to STA when ETA unavailable');
  assertEqual(activeInboundStaOnly.countdownLabel, 'Arrives in 1h 12m', 'Formats >60m duration cleanly');

  // Past-ETA without ATA must NEVER produce negative countdown
  const nowPastEta = Date.UTC(2026, 10, 28, 10, 50, 0); // 14:50 GST
  const overdueNoAta = resolveInboundTimingPresentation(
    {
      inboundFlight: 'EK502',
      inboundOrigin: 'BOM',
      inboundSta: '14:15/28',
      inboundEtaAta: '14:26/28',
      operationalDateIso: '2026-11-28',
      operationalDateLabel: '28 NOV',
      liveArrivalFlight: makeFlight({
        flightNumber: 'EK0502',
        scheduledOnblockTime: '2026-11-28T14:15:00+04:00',
        estimatedOnBlockTime: '2026-11-28T14:26:00+04:00',
        flightStatus: 'Delayed',
      }),
    },
    nowPastEta
  );
  assert(
    !overdueNoAta.countdownLabel.includes('-'),
    `Overdue unconfirmed arrival never shows negative countdown (got "${overdueNoAta.countdownLabel}")`
  );

  // Arrived with ATA -> ARRIVED HH:mm + Arrived Xm ago
  const nowAfterAta = Date.UTC(2026, 10, 28, 11, 0, 0); // 15:00 GST
  const arrivedWithAta = resolveInboundTimingPresentation(
    {
      inboundFlight: 'EK502',
      inboundOrigin: 'BOM',
      inboundSta: '14:20/28',
      inboundEtaAta: '14:34/28',
      operationalDateIso: '2026-11-28',
      operationalDateLabel: '28 NOV',
      liveArrivalFlight: makeFlight({
        flightNumber: 'EK0502',
        scheduledOnblockTime: '2026-11-28T14:20:00+04:00',
        estimatedOnBlockTime: '2026-11-28T14:34:00+04:00',
        actualOnBlockTime: '2026-11-28T14:36:00+04:00',
        flightStatus: 'Arrived',
        gateNumber: 'B20',
        aircraftParkingPosition: 'B20',
      }),
    },
    nowAfterAta
  );
  assertEqual(arrivedWithAta.timingSource, 'ATA', 'ATA overrides ETA and STA after arrival');
  assertEqual(arrivedWithAta.primaryHeadline, 'ARRIVED 14:36', 'Shows ARRIVED HH:mm headline');
  assertEqual(arrivedWithAta.countdownLabel, 'Arrived 24m ago', 'Shows Arrived 24m ago elapsed time');

  // Arrived across midnight (ATA 23:55 Nov 28, now 00:15 Nov 29 GST)
  const nowAfterMidnight = Date.UTC(2026, 10, 28, 20, 15, 0); // 00:15 Nov 29 GST
  const arrivedAcrossMidnight = resolveInboundTimingPresentation(
    {
      inboundFlight: 'EK722',
      inboundOrigin: 'NBO',
      inboundSta: '23:45/28',
      operationalDateIso: '2026-11-28',
      operationalDateLabel: '28 NOV',
      liveArrivalFlight: makeFlight({
        flightNumber: 'EK0722',
        scheduledOnblockTime: '2026-11-28T23:45:00+04:00',
        actualOnBlockTime: '2026-11-28T23:55:00+04:00',
        flightStatus: 'Arrived',
      }),
    },
    nowAfterMidnight
  );
  assertEqual(arrivedAcrossMidnight.countdownLabel, 'Arrived 20m ago', 'Midnight-crossing ATA elapsed time stays exact');

  // Retained / stale server-verified ATA (> 2 hours old)
  const nowMuchLater = Date.UTC(2026, 10, 28, 13, 36, 0); // 17:36 GST (3h after 14:36)
  const staleServerAta = resolveInboundTimingPresentation(
    {
      inboundFlight: 'EK502',
      operationalDateIso: '2026-11-28',
      operationalDateLabel: '28 NOV',
      liveArrivalFlight: makeFlight({
        flightNumber: 'EK0502',
        actualOnBlockTime: '2026-11-28T14:36:00+04:00',
        flightStatus: 'Arrived',
      }),
    },
    nowMuchLater
  );
  assertEqual(staleServerAta.primaryHeadline, 'ARRIVED 14:36', 'Retained server-verified ATA stays visible');
  assertEqual(staleServerAta.countdownLabel, 'Arrived 3h ago', 'Retained server-verified ATA formats elapsed hours accurately');

  // Arrived without ATA -> never fabricate ATA
  const arrivedWithoutAta = resolveInboundTimingPresentation(
    {
      inboundFlight: 'EK502',
      operationalDateIso: '2026-11-28',
      operationalDateLabel: '28 NOV',
      liveArrivalFlight: makeFlight({
        flightNumber: 'EK0502',
        scheduledOnblockTime: '2026-11-28T14:20:00+04:00',
        flightStatus: 'Arrived',
        actualOnBlockTime: undefined,
        actualLandingTime: undefined,
      }),
    },
    nowAfterAta
  );
  assertEqual(arrivedWithoutAta.primaryHeadline, 'ARRIVED', 'Arrived without ATA shows ARRIVED');
  assertEqual(arrivedWithoutAta.countdownLabel, 'Actual Arrival Time Not Available', 'Arrived without ATA shows unavailable notice');
  assertEqual(arrivedWithoutAta.ataDisplay, null, 'Never fabricates ATA when missing');

  // ------------------------------------------------------------------
  // 4. Outbound Independence & Centralized Services (Routing, Destination, Gate)
  // ------------------------------------------------------------------
  console.log('\n[4] Outbound Independence & Centralized Service Integration');
  const outboundNoGate = resolveOutboundPresentation(
    {
      outboundFlight: 'EK384',
      destinationCode: 'BKK',
      outboundStd: '15:40/28',
      outboundEtdCtd: '15:42/28',
      operationalDateIso: '2026-11-28',
      operationalDateLabel: '28 NOV',
      liveDepartureFlight: makeFlight({
        flightNumber: 'EK0384',
        arrivalDepartureFlag: 'D',
        aviation: 'departure',
        origin_iata: 'DXB',
        destination_iata: 'BKK',
        destinationName: 'Bangkok',
        scheduledoffblockTime: '2026-11-28T15:40:00+04:00',
        estimatedOffBlockTime: '2026-11-28T15:42:00+04:00',
        gateNumber: '',
        aircraftParkingPosition: '',
        flightStatus: 'Gate Open',
      }),
    },
    nowAfterAta // 15:00 GST -> Departs in 42m
  );
  assertEqual(outboundNoGate.countdownLabel, 'Departs in 42m', 'Outbound countdown uses independent ETD (Departs in 42m)');
  assertEqual(outboundNoGate.gateDisplay, 'GATE NOT ASSIGNED', 'Unassigned gate reports GATE NOT ASSIGNED explicitly');
  assert(
    outboundNoGate.fullDestinationDisplay.toUpperCase().includes('BANGKOK'),
    `DestinationLookupService resolves full city name (got "${outboundNoGate.fullDestinationDisplay}")`
  );

  // Missing outbound / missing routing
  const missingOutbound = resolveOutboundPresentation(
    {
      outboundFlight: 'EK999',
      destinationCode: '',
      outboundStd: '17:00/28',
      operationalDateIso: '2026-11-28',
      operationalDateLabel: '28 NOV',
      liveDepartureFlight: null,
    },
    nowAfterAta
  );
  assertEqual(missingOutbound.primaryHeadline, 'LIVE OUTBOUND FLIGHT NOT FOUND', 'Missing live outbound reports explicit warning');
  assertEqual(missingOutbound.routingCode, 'ROUTING NOT AVAILABLE', 'Missing routing reports ROUTING NOT AVAILABLE');

  // ------------------------------------------------------------------
  // 5. End-to-End Selection, Grouping, Cross-Day Isolation & Live ATA Transition
  // ------------------------------------------------------------------
  console.log('\n[5] Action Plan Selector Matching, Cross-Day Isolation & ATA Transition');
  resetStores();

  const inboundArrivalPre = makeFlight({
    aodbUniqueField: 'ARR_EK502_NOV28',
    flightNumber: 'EK0502',
    airlineCode_iata: 'EK',
    arrivalDepartureFlag: 'A',
    aviation: 'arrival',
    origin_iata: 'BOM',
    originName: 'Mumbai',
    scheduledOnblockTime: '2026-11-28T14:20:00+04:00',
    estimatedOnBlockTime: '2026-11-28T14:34:00+04:00',
    gateNumber: 'B18',
    aircraftParkingPosition: 'B18',
    flightStatus: 'Estimated',
  });

  const outboundDep1 = makeFlight({
    aodbUniqueField: 'DEP_EK384_NOV28',
    flightNumber: 'EK0384',
    airlineCode_iata: 'EK',
    arrivalDepartureFlag: 'D',
    aviation: 'departure',
    origin_iata: 'DXB',
    destination_iata: 'BKK',
    destinationName: 'Bangkok',
    scheduledoffblockTime: '2026-11-28T15:42:00+04:00',
    estimatedOffBlockTime: '2026-11-28T15:42:00+04:00',
    gateNumber: 'A12',
    aircraftParkingPosition: 'A12',
    flightStatus: 'Boarding',
  });

  const outboundDep2 = makeFlight({
    aodbUniqueField: 'DEP_FZ123_NOV28',
    flightNumber: 'FZ0123',
    airlineCode_iata: 'FZ',
    airlineName: 'flydubai',
    arrivalDepartureFlag: 'D',
    aviation: 'departure',
    aircraftTerminal: '2',
    origin_iata: 'DXB',
    destination_iata: 'DOH',
    destinationName: 'Doha',
    scheduledoffblockTime: '2026-11-28T16:10:00+04:00',
    estimatedOffBlockTime: '2026-11-28T16:10:00+04:00',
    gateNumber: 'F4',
    aircraftParkingPosition: 'E10',
    flightStatus: 'Scheduled',
  });

  // Next-day flight with SAME flight number EK0502 on Nov 29 — must stay strictly separate!
  const inboundArrivalNextDay = makeFlight({
    aodbUniqueField: 'ARR_EK502_NOV29',
    flightNumber: 'EK0502',
    airlineCode_iata: 'EK',
    arrivalDepartureFlag: 'A',
    aviation: 'arrival',
    origin_iata: 'BOM',
    scheduledOnblockTime: '2026-11-29T14:20:00+04:00',
    flightStatus: 'Scheduled',
  });

  ECCOperationsService.importActionPlan([
    {
      id: 'ap-nov28-bkk',
      inboundFlight: 'EK502',
      origin: 'BOM',
      sta: '14:20/28',
      etaAta: '14:34/28',
      outboundFlight: 'EK384',
      destination: 'BKK',
      std: '15:42/28',
      etdCtd: '15:42/28',
      outboundGate: 'A12',
      classJ: 2,
      classY: 6,
      paxCount: 8,
      bags: 10,
      connTime: '01:08',
      connectionMinutes: 68,
      statusText: 'RUSH',
      date: '2026-11-28',
      isIttEligible: true,
      isEscortEligible: true,
      remarks: 'Contact +971501234567 PNR ABC123 John Doe VIP group',
    },
    {
      id: 'ap-nov28-doh',
      inboundFlight: 'EK0502',
      origin: 'BOM',
      sta: '14:20/28',
      etaAta: '14:34/28',
      outboundFlight: 'FZ123',
      destination: 'DOH',
      std: '16:10/28',
      etdCtd: '16:10/28',
      outboundGate: 'F4',
      classY: 5,
      paxCount: 5,
      bags: 4,
      connTime: '01:36',
      connectionMinutes: 96,
      statusText: 'CONNECT',
      date: '2026-11-28',
      isIttEligible: true,
      isEscortEligible: false,
    },
    // Same inbound on NEXT day (Nov 29) — must NOT blend into Nov 28
    {
      id: 'ap-nov29-sin',
      inboundFlight: 'EK502',
      origin: 'BOM',
      sta: '14:20/29',
      outboundFlight: 'EK354',
      destination: 'SIN',
      std: '16:00/29',
      outboundGate: 'B08',
      paxCount: 12,
      date: '2026-11-29',
    },
    // Different carrier outbound EK123 on Nov 28 — must NOT match FZ123
    {
      id: 'ap-nov28-ek123',
      inboundFlight: 'EK701',
      outboundFlight: 'EK123',
      destination: 'DXB',
      std: '16:10/28',
      paxCount: 4,
      date: '2026-11-28',
    },
  ]);

  const poolPre = [inboundArrivalPre, outboundDep1, outboundDep2, inboundArrivalNextDay];
  const nowPreAta = Date.UTC(2026, 10, 28, 10, 10, 0); // 14:10 GST

  const resInboundPre = selectFlightActionPlanRecords(inboundArrivalPre, poolPre, nowPreAta);
  assertEqual(resInboundPre.matchCount, 2, 'Nov 28 inbound EK502 matches 2 Nov 28 connections only (excludes Nov 29)');
  assert(resInboundPre.groupedInbound !== null, 'Grouped inbound summary generated for multiple connections');
  assertEqual(
    resInboundPre.primaryRecords[0].inbound.countdownLabel,
    'Arrives in 24m',
    'Pre-ATA inbound shows Arrives in 24m'
  );
  assertEqual(
    resInboundPre.primaryRecords[0].outbound.countdownLabel,
    'Departs in 1h 32m',
    'Pre-ATA outbound shows independent Departs in 1h 32m'
  );

  // Now simulate live ATA arrival update for EK502 while outbound EK384 stays untouched
  const inboundArrivalPost: DxbRawFlight = {
    ...inboundArrivalPre,
    actualOnBlockTime: '2026-11-28T14:36:00+04:00',
    flightStatus: 'Arrived',
  };
  const poolPost = [inboundArrivalPost, outboundDep1, outboundDep2, inboundArrivalNextDay];
  const nowPostAta = Date.UTC(2026, 10, 28, 11, 0, 0); // 15:00 GST

  const resInboundPost = selectFlightActionPlanRecords(inboundArrivalPost, poolPost, nowPostAta);
  assertEqual(resInboundPost.matchCount, 2, 'Post-ATA keeps same 2 connection records visible without duplicating');
  assertEqual(resInboundPost.primaryRecords[0].inbound.primaryHeadline, 'ARRIVED 14:36', 'Post-ATA transitions inbound to ARRIVED 14:36');
  assertEqual(resInboundPost.primaryRecords[0].inbound.countdownLabel, 'Arrived 24m ago', 'Post-ATA shows Arrived 24m ago');
  assertEqual(
    resInboundPost.primaryRecords[0].outbound.countdownLabel,
    'Departs in 42m',
    'Outbound countdown remains strictly independent after inbound arrival (Departs in 42m)'
  );
  assertEqual(resInboundPost.primaryRecords[0].outbound.gateDisplay, 'A12', 'Outbound gate preserved after inbound ATA');

  // Verify next-day flight sees ONLY next-day record
  const resNextDay = selectFlightActionPlanRecords(inboundArrivalNextDay, poolPost, nowPostAta);
  assertEqual(resNextDay.matchCount, 1, 'Nov 29 EK502 matches strictly Nov 29 record');
  assertEqual(resNextDay.primaryRecords[0].outbound.displayFlight, 'EK 354', 'Nov 29 record points to EK354 only');

  // Verify outbound selection shows only its own outbound connection, never siblings to other destinations
  const resOutboundFz = selectFlightActionPlanRecords(outboundDep2, poolPost, nowPostAta);
  assertEqual(resOutboundFz.selectionRole, 'OUTBOUND', 'FZ123 selection resolves OUTBOUND role');
  assertEqual(resOutboundFz.matchCount, 1, 'FZ123 primary matchCount excludes EK123 and counts 1 primary connection');
  assertEqual(resOutboundFz.primaryRecords[0].outbound.displayFlight, 'FZ 123', 'Primary outbound preserves FZ 123');
  assertEqual(resOutboundFz.sharedInboundSiblings.length, 0, 'Outbound FZ123 excludes sibling outbound EK384 to another destination');
  assertEqual(resOutboundFz.allDisplayedRecords.length, 1, 'Outbound FZ123 displays only its own connection record');
  assertEqual(resOutboundFz.allDisplayedRecords[0].outbound.displayFlight, 'FZ 123', 'Displayed connection is FZ 123 only');

  // Empty state check for unmatched flight
  const unmatchedFlight = makeFlight({ flightNumber: 'EK987', arrivalDepartureFlag: 'A' });
  const resEmpty = selectFlightActionPlanRecords(unmatchedFlight, poolPost, nowPostAta);
  assertEqual(resEmpty.matchCount, 0, 'Unmatched flight yields matchCount=0 for empty state');
  assertEqual(resEmpty.allDisplayedRecords.length, 0, 'Unmatched flight produces zero fabricated records');

  // Missing live feed lookup failure does not hide valid Action Plan record
  const resNoFeed = selectFlightActionPlanRecords(
    makeFlight({
      aodbUniqueField: 'SYNTHETIC_OUTBOUND_ONLY',
      flightNumber: 'EK0384',
      arrivalDepartureFlag: 'D',
      aviation: 'departure',
      scheduledoffblockTime: '2026-11-28T15:42:00+04:00',
    }),
    [], // Live flights temporarily empty
    nowPostAta
  );
  assertEqual(resNoFeed.matchCount, 1, 'Action Plan record remains visible even when live flight feed lookup fails');
  assertEqual(resNoFeed.primaryRecords[0].inbound.primaryHeadline, 'LIVE INBOUND FLIGHT NOT FOUND', 'Shows explicit live inbound unavailable state');

  // ------------------------------------------------------------------
  // 5b. Departure Action Plan Isolation: One Outbound <- Multiple Inbounds
  // ------------------------------------------------------------------
  console.log('\n[5b] Departure Action Plan Isolation');
  resetStores();
  ECCOperationsService.importActionPlan([
    {
      id: 'ap-ek0040-ek0510',
      inboundFlight: 'EK0040',
      origin: 'LHR',
      sta: '06:00/28',
      outboundFlight: 'EK0510',
      destination: 'DEL',
      std: '16:00/28',
      date: '2026-11-28',
      paxCount: 10,
      classY: 10,
    },
    {
      id: 'ap-ek0040-ek0414',
      inboundFlight: 'EK0040',
      origin: 'LHR',
      sta: '06:00/28',
      outboundFlight: 'EK0414',
      destination: 'SYD',
      std: '16:30/28',
      date: '2026-11-28',
      paxCount: 20,
      classY: 20,
    },
    {
      id: 'ap-ek0040-ek0582',
      inboundFlight: 'EK0040',
      origin: 'LHR',
      sta: '06:00/28',
      outboundFlight: 'EK0582',
      destination: 'DAC',
      std: '17:00/28',
      date: '2026-11-28',
      paxCount: 5,
      classY: 5,
    },
    {
      id: 'ap-ek0120-ek0510',
      inboundFlight: 'EK0120',
      origin: 'BOM',
      sta: '07:00/28',
      outboundFlight: 'EK0510',
      destination: 'DEL',
      std: '16:00/28',
      date: '2026-11-28',
      paxCount: 20,
      classY: 20,
    },
    {
      id: 'ap-ek0180-ek0510',
      inboundFlight: 'EK0180',
      origin: 'KHI',
      sta: '08:00/28',
      outboundFlight: 'EK0510',
      destination: 'DEL',
      std: '16:00/28',
      date: '2026-11-28',
      paxCount: 30,
      classY: 30,
    },
    {
      id: 'ap-ek0200-ek0510-nextday',
      inboundFlight: 'EK0200',
      origin: 'DOH',
      sta: '06:00/29',
      outboundFlight: 'EK0510',
      destination: 'DEL',
      std: '16:00/29',
      date: '2026-11-29',
      paxCount: 99,
      classY: 99,
    },
  ]);
  const depPool = [
    makeFlight({
      flightNumber: 'EK0510',
      arrivalDepartureFlag: 'D',
      aviation: 'departure',
      scheduledoffblockTime: '2026-11-28T16:00:00+04:00',
      destination_iata: 'DEL',
    }),
    makeFlight({
      flightNumber: 'EK0414',
      arrivalDepartureFlag: 'D',
      aviation: 'departure',
      scheduledoffblockTime: '2026-11-28T16:30:00+04:00',
      destination_iata: 'SYD',
    }),
    makeFlight({
      flightNumber: 'EK0582',
      arrivalDepartureFlag: 'D',
      aviation: 'departure',
      scheduledoffblockTime: '2026-11-28T17:00:00+04:00',
      destination_iata: 'DAC',
    }),
  ];
  const depNow = Date.UTC(2026, 10, 28, 8, 0, 0); // 12:00 GST
  const resDel = selectFlightActionPlanRecords(depPool[0], depPool, depNow);
  assertEqual(resDel.selectionRole, 'OUTBOUND', 'EK0510 selection resolves OUTBOUND role');
  assertEqual(resDel.matchCount, 3, 'EK0510 shows all three inbound connections (EK0040, EK0120, EK0180) for Nov 28');
  assert(
    resDel.allDisplayedRecords.every((r) => r.outbound.displayFlight === 'EK 510'),
    'EK0510 shows only EK0510 outbound records'
  );
  assert(
    resDel.allDisplayedRecords.every((r) => r.connectionRecord.destination !== 'SYD' && r.connectionRecord.destination !== 'DAC'),
    'EK0510 excludes EK0414/SYD and EK0582/DAC'
  );
  assertEqual(
    resDel.allDisplayedRecords.reduce((sum, r) => sum + r.connection.totalPax, 0),
    60,
    'EK0510 passenger total uses only the three matching records (10+20+30)'
  );

  const resSyd = selectFlightActionPlanRecords(depPool[1], depPool, depNow);
  assertEqual(resSyd.allDisplayedRecords.length, 1, 'EK0414 shows one connection record');
  assertEqual(resSyd.allDisplayedRecords[0].inbound.displayFlight, 'EK 40', 'EK0414 connection is from EK0040');
  assertEqual(resSyd.allDisplayedRecords[0].connectionRecord.destination, 'SYD', 'EK0414 keeps SYD destination');
  assertEqual(resSyd.allDisplayedRecords[0].connection.totalPax, 20, 'EK0414 passenger total is 20');

  const resDac = selectFlightActionPlanRecords(depPool[2], depPool, depNow);
  assertEqual(resDac.allDisplayedRecords.length, 1, 'EK0582 shows one connection record');
  assertEqual(resDac.allDisplayedRecords[0].connectionRecord.destination, 'DAC', 'EK0582 keeps DAC destination');
  assertEqual(resDac.allDisplayedRecords[0].connection.totalPax, 5, 'EK0582 passenger total is 5');

  // Switching between departure flights repeatedly must not leak previous results
  const resDelAgain = selectFlightActionPlanRecords(depPool[0], depPool, depNow);
  assertEqual(resDelAgain.allDisplayedRecords.length, 3, 'Repeated switch back to EK0510 restores its own 3 records');
  assertEqual(
    resDelAgain.allDisplayedRecords.reduce((sum, r) => sum + r.connection.totalPax, 0),
    60,
    'EK0510 passenger total stays 60 after switching flights'
  );

  const resUnmatchedDep = selectFlightActionPlanRecords(
    makeFlight({
      flightNumber: 'EK0999',
      arrivalDepartureFlag: 'D',
      aviation: 'departure',
      scheduledoffblockTime: '2026-11-28T18:00:00+04:00',
    }),
    depPool,
    depNow
  );
  assertEqual(resUnmatchedDep.allDisplayedRecords.length, 0, 'Departure with no Action Plan records shows empty result');

  // Arrivals behavior preserved: EK0040 shows its three outbound connections
  const arrivalEk0040 = makeFlight({
    flightNumber: 'EK0040',
    arrivalDepartureFlag: 'A',
    aviation: 'arrival',
    scheduledOnblockTime: '2026-11-28T06:00:00+04:00',
  });
  const resInbound40 = selectFlightActionPlanRecords(arrivalEk0040, [...depPool, arrivalEk0040], depNow);
  assertEqual(resInbound40.allDisplayedRecords.length, 3, 'Arrival EK0040 still shows its three outbound connections');

  // ------------------------------------------------------------------
  // 6. Privacy / PII Redaction & Paging Placard / Teams Integration
  // ------------------------------------------------------------------
  console.log('\n[6] PII Redaction, Placard & Teams Formatters');
  const redacted = sanitizeActionPlanDisplayText('Contact +971501234567 email test@example.com PNR XYZ789');
  assert(!redacted.includes('test@example.com'), 'Email address redacted from operational remarks');
  assert(!redacted.includes('+971501234567'), 'Phone number redacted from operational remarks');
  assert(!redacted.includes('XYZ789'), 'PNR redacted from operational remarks');

  const placardArr = buildPlacardArrangementFromActionPlan(resInboundPost.primaryRecords);
  assert(placardArr !== null && placardArr.flights.length === 2, 'Grouped placard arrangement contains all matched outbounds');
  assertEqual(placardArr?.flights[0].airlineCode, 'EK', 'Placard row 1 retains EK carrier');
  assertEqual(placardArr?.flights[1].airlineCode, 'FZ', 'Placard row 2 preserves FZ carrier (never rewritten to EK)');

  const teamsMsg = buildConnectionTeamsMessage(resInboundPost.primaryRecords[0]);
  assert(teamsMsg.includes('EK 502') && teamsMsg.includes('384'), 'Teams formatter includes inbound & outbound flight numbers');
  assert(!teamsMsg.includes('test@example.com') && !teamsMsg.includes('+971501234567'), 'Teams message never contains PII');

  // ------------------------------------------------------------------
  // 7. Theme Compliance, Architecture, Zero Duplication & Zero Hardcoding Audit
  // ------------------------------------------------------------------
  console.log('\n[7] Compliance, Architecture & Anti-Hardcoding Audit');
  const rootDir = path.resolve(__dirname, '../..');
  const filesToAudit = [
    'src/utils/flightActionPlanSelector.ts',
    'src/components/flight-details/FlightActionPlanTab.tsx',
    'src/components/flight-details/ActionPlanConnectionDetailView.tsx',
    'src/components/flight-details/InboundArrivalTimingBlock.tsx',
    'src/components/operations/ActionPlanConnectionDetailModal.tsx',
    'src/components/FlightDetailsModal.tsx',
  ];

  for (const relPath of filesToAudit) {
    const absPath = path.resolve(rootDir, relPath);
    const content = fs.readFileSync(absPath, 'utf-8');
    const scan = ThemeComplianceScanner.scanFileContent(relPath, content);
    assertEqual(scan.violations.length, 0, `${relPath} has 0 ThemeComplianceScanner hardcoded color violations`);
    assert(!/EK\s*0?216/i.test(content), `${relPath} contains zero EK216-specific production conditionals`);
    if (relPath.endsWith('.tsx')) {
      assert(scan.connection.usesHook, `${relPath} connects to useDXBTheme()`);
    }
  }

  const modalContent = fs.readFileSync(path.resolve(rootDir, 'src/components/FlightDetailsModal.tsx'), 'utf-8');
  const overviewIdx = modalContent.indexOf('Flight Overview');
  const historyIdx = modalContent.indexOf('Flight History (');
  const actionPlanIdx = modalContent.indexOf('Action Plan (');
  assert(
    overviewIdx > 0 && historyIdx > overviewIdx && actionPlanIdx > historyIdx,
    'FlightDetailsModal tabs follow exact order: Flight Overview, Flight History, Action Plan'
  );
  assert(modalContent.includes('NEW') && modalContent.includes('print:hidden'), 'NEW badge is marked print:hidden');

  const tabContent = fs.readFileSync(
    path.resolve(rootDir, 'src/components/flight-details/FlightActionPlanTab.tsx'),
    'utf-8'
  );
  const detailViewContent = fs.readFileSync(
    path.resolve(rootDir, 'src/components/flight-details/ActionPlanConnectionDetailView.tsx'),
    'utf-8'
  );
  assert(tabContent.includes('MobileFontScaleControl'), 'Action Plan tab reuses MobileFontScaleControl');
  assert(
    tabContent.includes('aria-expanded') || detailViewContent.includes('aria-expanded'),
    'Expand/collapse exposes aria-expanded'
  );
  assert(
    (tabContent.match(/setInterval\(/g) || []).length === 1,
    'Exactly one shared setInterval ticker exists (no per-card timer duplication)'
  );

  // Clean up test store pollution
  resetStores();
  void FlightRoutingService; // verified imported & active

  console.log(`\n=======================================================`);
  console.log(`  SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('=======================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal test suite error:', err);
  process.exit(1);
});
