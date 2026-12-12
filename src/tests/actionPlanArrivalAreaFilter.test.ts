/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ActionPlanRecord } from '../types/eccOperations';
import { DxbRawFlight } from '../types/flight';
import { ECCOperationsService } from '../services/eccOperationsService';
import {
  classifyArrivalAreaForGateOrStand,
  enrichActionPlanRecords,
  extractStrictCanonicalFlightKey,
  filterAndCountEnrichedActionPlans,
} from '../utils/actionPlanArrivalEnrichment';
import {
  OperationsFollowUpCenter,
  getArrivalAreaForGate,
} from '../components/operations/OperationsFollowUpCenter';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`  ✓ ${message}`);
}

function assertEqual<T>(actual: T, expected: T, message: string) {
  if (actual !== expected) {
    throw new Error(
      `Assertion Failed: ${message} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`
    );
  }
  console.log(`  ✓ ${message}`);
}

const TEST_DATE = '2026-12-09';

function makeActionPlan(overrides: Partial<ActionPlanRecord> = {}): ActionPlanRecord {
  return {
    id: overrides.id || 'AP-TEST-EK0867-1',
    inboundFlight: 'EK0867',
    sta: '14:15',
    etaAta: '14:12',
    inboundBayGate: '',
    origin: 'DOH',
    outboundFlight: 'EK0414',
    std: '16:30',
    etdCtd: '16:30',
    outboundBayGate: 'A05/A01',
    outboundStand: 'A05',
    outboundGate: 'A01',
    destination: 'SYD',
    destinationName: 'Sydney',
    classF: 1,
    classJ: 4,
    classW: 2,
    classY: 19,
    paxCount: 26,
    bags: 34,
    connTime: '02:15',
    connectionMinutes: 135,
    statusText: 'CONNECT',
    remarks: 'HEAVY LOAD',
    rushPax: 3,
    specialAssistance: 'WCHR',
    isIttEligible: true,
    isEscortEligible: true,
    status: 'VALID',
    source: 'ACTION_PLAN',
    date: TEST_DATE,
    inboundOperationalDate: TEST_DATE,
    createdAtGst: '2026-12-09 10:00:00 GST',
    updatedAtGst: '2026-12-09 10:00:00 GST',
    ...overrides,
  };
}

function makeLiveArrival(overrides: Partial<DxbRawFlight> = {}): DxbRawFlight {
  return {
    aodbUniqueField: 'AODB-ARR-EK0867-20261209',
    flightNumber: 'EK867',
    airlineCode_iata: 'EK',
    airlineName: 'Emirates',
    arrivalDepartureFlag: 'A',
    aviation: 'arrival',
    origin_iata: 'DOH',
    originName: 'Doha',
    flightStatus: 'LANDED',
    aircraftParkingPosition: 'F17',
    gateNumber: 'B11',
    scheduledOnblockTime: `${TEST_DATE}T14:15:00+04:00`,
    estimatedOnBlockTime: `${TEST_DATE}T14:10:00+04:00`,
    actualLandingTime: `${TEST_DATE}T14:08:00+04:00`,
    ...overrides,
  };
}

const DEFAULT_COL_FILTERS = {
  inboundFlight: '',
  origin: '',
  outboundFlight: '',
  destination: '',
  followUpBy: '',
};

async function runTests() {
  console.log('\n==============================================================');
  console.log('DXB OPS — ACTION PLAN LIVE-ARRIVAL & AREA FILTER REGRESSION SUITE');
  console.log('==============================================================');

  // ------------------------------------------------------------------
  // Test 1: Live Arrival in Golf Updates Action Plan
  // ------------------------------------------------------------------
  console.log('\n[Test 1] Live Arrival in Golf Updates Action Plan');
  {
    const plan = makeActionPlan({ inboundBayGate: '' });
    const liveArr = makeLiveArrival({
      flightNumber: 'EK867',
      flightStatus: 'LANDED',
      aircraftParkingPosition: 'F17',
      gateNumber: 'B11',
    });

    const enriched = enrichActionPlanRecords([plan], [liveArr]);
    assertEqual(enriched.length, 1, 'Produces exactly 1 enriched record without duplication');
    assertEqual(enriched[0].resolvedArrivalArea, 'Golf', 'Resolved arrival area is Golf');
    assertEqual(enriched[0].arrivalAreaKey, 'GOLF', 'Arrival area key is GOLF');
    assertEqual(enriched[0].effectiveGate, 'B11', 'Effective gate is live B11');
    assertEqual(enriched[0].effectiveStand, 'F17', 'Effective stand is live F17');
    assertEqual(enriched[0].effectiveBayGateDisplay, 'F17/B11', 'Effective bay/gate displays F17/B11');
    assertEqual(enriched[0].effectiveStatus, 'LANDED', 'Effective status displays LANDED');

    const allRes = filterAndCountEnrichedActionPlans(enriched, {
      lifecycleTab: 'ACTIVE',
      arrivalAreaFilter: 'ALL',
      connectionStatusFilter: 'ALL',
      ittFilter: false,
      escortFilter: false,
      searchQuery: '',
      columnFilters: DEFAULT_COL_FILTERS,
    });
    const golfRes = filterAndCountEnrichedActionPlans(enriched, {
      lifecycleTab: 'ACTIVE',
      arrivalAreaFilter: 'GOLF',
      connectionStatusFilter: 'ALL',
      ittFilter: false,
      escortFilter: false,
      searchQuery: '',
      columnFilters: DEFAULT_COL_FILTERS,
    });

    assertEqual(allRes.filteredItems.length, 1, 'Record appears under ALL');
    assertEqual(golfRes.filteredItems.length, 1, 'Same record appears under GOLF');
    assertEqual(golfRes.filteredItems[0].plan.id, plan.id, 'Same Action Plan record ID appears in GOLF');
  }

  // ------------------------------------------------------------------
  // Test 2: Stale Action Plan Gate Overridden by Live Feed & Pax Preserved
  // ------------------------------------------------------------------
  console.log('\n[Test 2] Stale Action Plan Gate Overridden by Live Feed Without Mutating Pax');
  {
    const planStaleBay17 = makeActionPlan({
      id: 'AP-STALE-1',
      inboundBayGate: 'Bay 17 / Gate 11',
      inboundStand: 'Bay 17',
      inboundGate: 'Gate 11',
      classF: 2,
      classJ: 6,
      classW: 3,
      classY: 14,
      paxCount: 25,
      bags: 40,
      connTime: '00:58',
      connectionMinutes: 58,
      remarks: 'VIP TRANSFER',
      hccAction: 'ESCORT TO A01',
      staffAssigned: 'KHAN',
    });
    const planStaleA11 = makeActionPlan({
      id: 'AP-STALE-2',
      inboundFlight: 'EK 867',
      inboundBayGate: 'D04/A11',
      inboundStand: 'D04',
      inboundGate: 'A11',
    });
    const liveArr = makeLiveArrival({
      flightNumber: 'EK0867',
      aircraftParkingPosition: 'F17',
      gateNumber: 'B11',
      flightStatus: 'ARRIVED',
    });

    const enriched = enrichActionPlanRecords([planStaleBay17, planStaleA11], [liveArr]);
    assertEqual(enriched[0].resolvedArrivalArea, 'Golf', 'Stale Bay 17 / Gate 11 overridden by live F17/B11 -> Golf');
    assertEqual(enriched[0].effectiveBayGateDisplay, 'F17/B11', 'Displays live F17/B11 instead of stale Bay 17 / Gate 11');
    assertEqual(enriched[1].resolvedArrivalArea, 'Golf', 'Stale D04/A11 (Alpha) overridden by live F17/B11 -> Golf');

    // Field-level ownership check: passenger and Action Plan workflow fields are untouched
    assertEqual(enriched[0].plan.classF, 2, 'Action Plan classF preserved');
    assertEqual(enriched[0].plan.classJ, 6, 'Action Plan classJ preserved');
    assertEqual(enriched[0].plan.classW, 3, 'Action Plan classW preserved');
    assertEqual(enriched[0].plan.classY, 14, 'Action Plan classY preserved');
    assertEqual(enriched[0].plan.paxCount, 25, 'Action Plan paxCount preserved');
    assertEqual(enriched[0].plan.bags, 40, 'Action Plan bags preserved');
    assertEqual(enriched[0].plan.connTime, '00:58', 'Action Plan connTime preserved');
    assertEqual(enriched[0].plan.remarks, 'VIP TRANSFER', 'Action Plan remarks preserved');
    assertEqual(enriched[0].plan.hccAction, 'ESCORT TO A01', 'Action Plan hccAction preserved');
    assertEqual(enriched[0].plan.staffAssigned, 'KHAN', 'Action Plan staffAssigned preserved');
  }

  // ------------------------------------------------------------------
  // Test 3: Reactive Live Gate Change Recalculates Area Without Duplication
  // ------------------------------------------------------------------
  console.log('\n[Test 3] Reactive Live Gate Change Recalculates Area (Golf -> H1)');
  {
    const plan = makeActionPlan({ id: 'AP-MOVE-1', inboundBayGate: 'F17/B11' });
    const liveGolf = makeLiveArrival({
      flightNumber: 'EK0867',
      aircraftParkingPosition: 'F17',
      gateNumber: 'B11',
    });
    const liveH1 = makeLiveArrival({
      flightNumber: 'EK0867',
      aircraftParkingPosition: 'F20',
      gateNumber: 'B17',
    });

    const step1 = enrichActionPlanRecords([plan], [liveGolf]);
    assertEqual(step1[0].resolvedArrivalArea, 'Golf', 'Initial state is Golf');

    const step2 = enrichActionPlanRecords([plan], [liveH1]);
    assertEqual(step2.length, 1, 'No duplicate Action Plan record created after live update');
    assertEqual(step2[0].plan.id, 'AP-MOVE-1', 'Record ID preserved across live gate move');
    assertEqual(step2[0].resolvedArrivalArea, 'H1', 'Recalculates immediately from Golf to H1');
    assertEqual(step2[0].arrivalAreaKey, 'H1', 'Area key updates immediately to H1');
    assertEqual(step2[0].effectiveBayGateDisplay, 'F20/B17', 'Displays updated live F20/B17');
  }

  // ------------------------------------------------------------------
  // Test 4: Arrived/Landed Flight Not Excluded
  // ------------------------------------------------------------------
  console.log('\n[Test 4] Arrived/Landed Flight Not Excluded (Hide Completed = false)');
  {
    const plan = makeActionPlan({ inboundBayGate: '' });
    const liveLanded = makeLiveArrival({
      flightStatus: 'LANDED',
      aircraftParkingPosition: 'B14',
      gateNumber: 'B06',
    });
    const enriched = enrichActionPlanRecords([plan], [liveLanded]);
    const res = filterAndCountEnrichedActionPlans(enriched, {
      lifecycleTab: 'ACTIVE',
      arrivalAreaFilter: 'GOLF',
      connectionStatusFilter: 'ALL',
      ittFilter: false,
      escortFilter: false,
      searchQuery: '',
      columnFilters: DEFAULT_COL_FILTERS,
      hideCompleted: false,
    });
    assertEqual(res.filteredItems.length, 1, 'LANDED flight remains visible under Golf filter when Hide Completed = false');
  }

  // ------------------------------------------------------------------
  // Test 5: Hide Completed Behavior Respected
  // ------------------------------------------------------------------
  console.log('\n[Test 5] Hide Completed Behavior Respected (ARRIVED)');
  {
    const planPendingDep = makeActionPlan({ id: 'AP-HC-1', inboundBayGate: '' });
    const planCompletedConn = makeActionPlan({
      id: 'AP-HC-2',
      outboundFlight: 'EK0416',
      inboundBayGate: '',
    });
    const liveArrived = makeLiveArrival({
      flightStatus: 'ARRIVED',
      aircraftParkingPosition: 'F17',
      gateNumber: 'B11',
    });
    const connMap = new Map();
    connMap.set('EK0867|EK0414|SYD', {
      id: 'CONN-1',
      inboundFlight: 'EK0867',
      outboundFlight: 'EK0414',
      destination: 'SYD',
      gate: 'A05/A01',
      classF: 1,
      classJ: 4,
      classW: 2,
      classY: 19,
      paxCount: 26,
      bags: 34,
      connTime: '02:15',
      statusText: 'CONNECT',
      remarks: '',
      isIttEligible: true,
      isEscortEligible: true,
      date: TEST_DATE,
      updatedAtGst: '2026-12-09 14:20:00 GST',
      lifecycleStatus: 'ACTIVE',
      isArrivalArrived: true,
      isDepartureDeparted: false,
    });
    connMap.set('EK0867|EK0416|SYD', {
      id: 'CONN-2',
      inboundFlight: 'EK0867',
      outboundFlight: 'EK0416',
      destination: 'SYD',
      gate: 'A05/A01',
      classF: 0,
      classJ: 0,
      classW: 0,
      classY: 5,
      paxCount: 5,
      bags: 6,
      connTime: '02:15',
      statusText: 'CONNECT',
      remarks: '',
      isIttEligible: true,
      isEscortEligible: false,
      date: TEST_DATE,
      updatedAtGst: '2026-12-09 14:20:00 GST',
      lifecycleStatus: 'COMPLETED',
      isArrivalArrived: true,
      isDepartureDeparted: true,
    });

    const enriched = enrichActionPlanRecords([planPendingDep, planCompletedConn], [liveArrived], connMap);
    assertEqual(enriched[0].resolvedArrivalArea, 'Golf', 'Active connection with ARRIVED inbound classified Golf');
    assertEqual(enriched[1].resolvedArrivalArea, 'Golf', 'Completed connection with ARRIVED inbound classified Golf');

    const withHideCompleted = filterAndCountEnrichedActionPlans(enriched, {
      lifecycleTab: 'ALL',
      arrivalAreaFilter: 'GOLF',
      connectionStatusFilter: 'ALL',
      ittFilter: false,
      escortFilter: false,
      searchQuery: '',
      columnFilters: DEFAULT_COL_FILTERS,
      hideCompleted: true,
    });
    assertEqual(withHideCompleted.filteredItems.length, 1, 'Completed connection hidden under Hide Completed=true while active ARRIVED connection stays visible');
    assertEqual(withHideCompleted.filteredItems[0].plan.id, 'AP-HC-1', 'Remaining visible row is the active connection');

    const completedTabAll = filterAndCountEnrichedActionPlans(enriched, {
      lifecycleTab: 'COMPLETED',
      arrivalAreaFilter: 'GOLF',
      connectionStatusFilter: 'ALL',
      ittFilter: false,
      escortFilter: false,
      searchQuery: '',
      columnFilters: DEFAULT_COL_FILTERS,
      hideCompleted: false,
    });
    assertEqual(completedTabAll.filteredItems.length, 1, 'Completed tab shows COMPLETED connection under Golf when Hide Completed=false');
  }

  // ------------------------------------------------------------------
  // Test 6: No Live Match + Unmapped Fallback & Feed Unavailable State
  // ------------------------------------------------------------------
  console.log('\n[Test 6] No Live Match + Unmapped Fallback & Feed Unavailable');
  {
    const planUnmapped = makeActionPlan({
      id: 'AP-NOMATCH-1',
      inboundFlight: 'EK0999',
      inboundBayGate: 'Bay 17 / Gate 11',
      inboundStand: 'Bay 17',
      inboundGate: 'Gate 11',
    });
    const unrelatedLive = makeLiveArrival({ flightNumber: 'EK0867' });

    const enrichedNoMatch = enrichActionPlanRecords([planUnmapped], [unrelatedLive]);
    assertEqual(enrichedNoMatch[0].liveMatchStatus, 'NO_MATCH', 'No live match detected cleanly');
    assertEqual(enrichedNoMatch[0].resolvedArrivalArea, 'Unmapped', 'Bare Bay 17 / Gate 11 classified as Unmapped (not Alpha or Golf)');
    assertEqual(enrichedNoMatch[0].effectiveStatusBadgeText, 'Live Arrival Match Not Available', 'Clearly shows Live Arrival Match Not Available');

    const allRes = filterAndCountEnrichedActionPlans(enrichedNoMatch, {
      lifecycleTab: 'ACTIVE',
      arrivalAreaFilter: 'ALL',
      connectionStatusFilter: 'ALL',
      ittFilter: false,
      escortFilter: false,
      searchQuery: '',
      columnFilters: DEFAULT_COL_FILTERS,
    });
    const golfRes = filterAndCountEnrichedActionPlans(enrichedNoMatch, {
      lifecycleTab: 'ACTIVE',
      arrivalAreaFilter: 'GOLF',
      connectionStatusFilter: 'ALL',
      ittFilter: false,
      escortFilter: false,
      searchQuery: '',
      columnFilters: DEFAULT_COL_FILTERS,
    });
    assertEqual(allRes.filteredItems.length, 1, 'Unmatched record stays visible under ALL');
    assertEqual(golfRes.filteredItems.length, 0, 'Unmatched record excluded from GOLF');
    assertEqual(allRes.arrivalAreaCounts.counts.UNMAPPED, 1, 'Unmapped filter badge count is 1');

    // Also test getArrivalAreaForGate('Bay 17 / Gate 11')
    assertEqual(getArrivalAreaForGate('Bay 17 / Gate 11'), 'UNMAPPED', 'getArrivalAreaForGate rejects bare Bay 17 / Gate 11 as UNMAPPED');
    assertEqual(getArrivalAreaForGate('B17/B12'), 'GOLF', 'getArrivalAreaForGate maps B17/B12 to GOLF');
    assertEqual(classifyArrivalAreaForGateOrStand('F17/B11'), 'GOLF', 'classifyArrivalAreaForGateOrStand maps F17/B11 to GOLF');

    // Feed unavailable check
    const enrichedUnavailable = enrichActionPlanRecords([planUnmapped], [], undefined, {
      feedUnavailable: true,
    });
    assertEqual(enrichedUnavailable[0].liveMatchStatus, 'FEED_UNAVAILABLE', 'Feed unavailable status reported');
    assertEqual(enrichedUnavailable[0].effectiveStatusBadgeText, 'Live Flight Data Unavailable', 'Shows Live Flight Data Unavailable');
  }

  // ------------------------------------------------------------------
  // Test 7: Departure Record Never Matched as Arrival
  // ------------------------------------------------------------------
  console.log('\n[Test 7] Departure Record Never Matched as Arrival');
  {
    const plan = makeActionPlan({
      id: 'AP-DEP-ONLY',
      inboundFlight: 'EK0867',
      inboundBayGate: '',
    });
    const departureRecord: DxbRawFlight = {
      aodbUniqueField: 'AODB-DEP-EK0867',
      flightNumber: 'EK867',
      airlineCode_iata: 'EK',
      airlineName: 'Emirates',
      arrivalDepartureFlag: 'D',
      aviation: 'departure',
      flightStatus: 'DEPARTED',
      aircraftParkingPosition: 'F17',
      gateNumber: 'B11',
      scheduledoffblockTime: `${TEST_DATE}T14:15:00+04:00`,
    };

    const enriched = enrichActionPlanRecords([plan], [departureRecord]);
    assertEqual(enriched[0].matchedLiveArrival, null, 'Departure record with B11 is NEVER matched as live arrival');
    assertEqual(enriched[0].liveMatchStatus, 'NO_MATCH', 'Status reports NO_MATCH');
    assertEqual(enriched[0].resolvedArrivalArea, 'Unmapped', 'Not classified as Golf via departure gate');
  }

  // ------------------------------------------------------------------
  // Test 8: Accurate Filter Badge Counts + OperationsFollowUpCenter SSR Output
  // ------------------------------------------------------------------
  console.log('\n[Test 8] Accurate Filter Badge Counts & Rendered Component Verification');
  {
    const plans: ActionPlanRecord[] = [
      makeActionPlan({ id: 'AP-C1', inboundFlight: 'EK0867', inboundBayGate: 'Bay 17 / Gate 11', isIttEligible: true }),
      makeActionPlan({ id: 'AP-C2', inboundFlight: 'EK 867', inboundBayGate: '', outboundFlight: 'EK0416', isIttEligible: false }),
      makeActionPlan({ id: 'AP-C3', inboundFlight: 'EK0500', inboundBayGate: '', outboundFlight: 'EK0542', isIttEligible: true }),
      makeActionPlan({ id: 'AP-C4', inboundFlight: 'EK0799', inboundBayGate: '', outboundFlight: 'EK0318', isIttEligible: true }),
      makeActionPlan({ id: 'AP-C5', inboundFlight: 'EK0999', inboundBayGate: 'Bay 17 / Gate 11', outboundFlight: 'EK0302', isIttEligible: true }),
    ];
    const liveFlights: DxbRawFlight[] = [
      makeLiveArrival({ aodbUniqueField: 'A1', flightNumber: 'EK867', aircraftParkingPosition: 'F17', gateNumber: 'B11', flightStatus: 'LANDED' }),
      makeLiveArrival({ aodbUniqueField: 'A2', flightNumber: 'EK500', aircraftParkingPosition: 'A05', gateNumber: 'A1', flightStatus: 'ESTIMATED' }),
      makeLiveArrival({ aodbUniqueField: 'A3', flightNumber: 'EK799', aircraftParkingPosition: 'G19', gateNumber: 'Remote', flightStatus: 'ARRIVED' }),
    ];

    const enriched = enrichActionPlanRecords(plans, liveFlights);

    const allFacet = filterAndCountEnrichedActionPlans(enriched, {
      lifecycleTab: 'ACTIVE',
      arrivalAreaFilter: 'ALL',
      connectionStatusFilter: 'ALL',
      ittFilter: false,
      escortFilter: false,
      searchQuery: '',
      columnFilters: DEFAULT_COL_FILTERS,
    });
    const golfFacet = filterAndCountEnrichedActionPlans(enriched, {
      lifecycleTab: 'ACTIVE',
      arrivalAreaFilter: 'GOLF',
      connectionStatusFilter: 'ALL',
      ittFilter: false,
      escortFilter: false,
      searchQuery: '',
      columnFilters: DEFAULT_COL_FILTERS,
    });

    assertEqual(allFacet.arrivalAreaCounts.counts.GOLF, 2, 'Golf badge count is 2');
    assertEqual(allFacet.arrivalAreaCounts.counts.GOLF, golfFacet.filteredItems.length, 'Golf badge count equals exact visible Golf rows');
    assertEqual(allFacet.arrivalAreaCounts.counts.ALPHA, 1, 'Alpha badge count is 1');
    assertEqual(allFacet.arrivalAreaCounts.counts.REMOTE, 1, 'Remote badge count is 1');
    assertEqual(allFacet.arrivalAreaCounts.counts.UNMAPPED, 1, 'Unmapped badge count is 1');
    assertEqual(allFacet.arrivalAreaCounts.scopedCount, 5, 'ALL badge count is 5');

    // Secondary filter (ITT Only) updates area badge counts accurately
    const ittGolfFacet = filterAndCountEnrichedActionPlans(enriched, {
      lifecycleTab: 'ACTIVE',
      arrivalAreaFilter: 'GOLF',
      connectionStatusFilter: 'ALL',
      ittFilter: true,
      escortFilter: false,
      searchQuery: '',
      columnFilters: DEFAULT_COL_FILTERS,
    });
    assertEqual(ittGolfFacet.arrivalAreaCounts.counts.GOLF, 1, 'With ITT Only active, Golf badge count drops from 2 to 1');
    assertEqual(ittGolfFacet.filteredItems.length, 1, 'With ITT Only + Golf, exactly 1 visible row matches');

    // UI Render check via React SSR
    ECCOperationsService.resetSyncForTesting();
    ECCOperationsService.applyServerSnapshot({
      actionPlanVersion: 'ap-v10',
      initialized: true,
      clearedByUser: false,
      actionPlans: [plans[0]],
    });
    const html = renderToStaticMarkup(
      React.createElement(OperationsFollowUpCenter, {
        liveFlights: [liveFlights[0]],
        onOpenPagingPlacard: () => {},
        initialSubTab: 'action_plan',
        standaloneActionPlan: true,
      })
    );
    assert(html.includes('F17/B11'), 'Rendered Action Plan HTML displays live F17/B11');
    assert(html.includes('LANDED'), 'Rendered Action Plan HTML displays live LANDED status');
    assert(html.includes('Golf'), 'Rendered Action Plan HTML displays Golf arrival area filter');
    assert(!html.includes('Bay 17 / Gate 11'), 'Stale raw Bay 17 / Gate 11 is replaced in rendered HTML');
    ECCOperationsService.resetSyncForTesting();
  }

  // ------------------------------------------------------------------
  // Test 9: Flight Normalization Without Carrier Confusion & Matching Priority
  // ------------------------------------------------------------------
  console.log('\n[Test 9] Flight Number Normalization, Date Validation & Priority Tiers');
  {
    const k1 = extractStrictCanonicalFlightKey('EK867');
    const k2 = extractStrictCanonicalFlightKey('EK0867');
    const k3 = extractStrictCanonicalFlightKey('EK 867');
    const kFz = extractStrictCanonicalFlightKey('FZ867');
    const kBare = extractStrictCanonicalFlightKey('867');

    assertEqual(k1?.canonicalKey, 'EK0867', 'EK867 normalizes to EK0867');
    assertEqual(k2?.canonicalKey, 'EK0867', 'EK0867 normalizes to EK0867');
    assertEqual(k3?.canonicalKey, 'EK0867', 'EK 867 normalizes to EK0867');
    assertEqual(kFz?.canonicalKey, 'FZ0867', 'FZ867 normalizes to FZ0867 (never converted to EK)');
    assertEqual(kBare, null, 'Bare 867 without airline code is NOT assumed to be EK');

    // Cross-carrier separation: Plan EK0867 must NOT match FZ867 arrival in Golf
    const ekPlan = makeActionPlan({ id: 'AP-CROSS-1', inboundFlight: 'EK0867', inboundBayGate: '' });
    const fzLive = makeLiveArrival({
      aodbUniqueField: 'AODB-FZ867',
      flightNumber: 'FZ867',
      airlineCode_iata: 'FZ',
      aircraftParkingPosition: 'F17',
      gateNumber: 'B11',
    });
    const crossRes = enrichActionPlanRecords([ekPlan], [fzLive]);
    assertEqual(crossRes[0].matchedLiveArrival, null, 'EK0867 never matches FZ867');

    // Operational date strictness: live arrival on 2026-12-08 must NOT match Action Plan 2026-12-09
    const wrongDateLive = makeLiveArrival({
      scheduledOnblockTime: '2026-12-08T14:15:00+04:00',
      estimatedOnBlockTime: '2026-12-08T14:10:00+04:00',
      actualLandingTime: '2026-12-08T14:08:00+04:00',
    });
    const wrongDateRes = enrichActionPlanRecords([ekPlan], [wrongDateLive]);
    assertEqual(wrongDateRes[0].matchedLiveArrival, null, 'Different operational date live arrival is not matched');

    // Priority 1 (sourceRecordId) & Priority 2 (aodbUniqueField)
    const srcPlan = makeActionPlan({
      id: 'AP-PRIO-1',
      sourceRecordId: 'AODB-ARR-SRC-77',
      inboundFlight: 'EK0777',
    });
    const aodbPlan = makeActionPlan({
      id: 'AP-PRIO-2',
      inboundFlight: 'EK0888',
      aodbUniqueField: 'AODB-ARR-UNIQ-88',
    } as any);
    const liveSrc = makeLiveArrival({
      aodbUniqueField: 'AODB-ARR-SRC-77',
      flightNumber: 'EK777',
      aircraftParkingPosition: 'B14',
      gateNumber: 'B06',
    });
    const liveAodb = makeLiveArrival({
      aodbUniqueField: 'AODB-ARR-UNIQ-88',
      flightNumber: 'EK888',
      aircraftParkingPosition: 'F18',
      gateNumber: 'B13',
    });

    const prioRes = enrichActionPlanRecords([srcPlan, aodbPlan], [liveSrc, liveAodb]);
    assertEqual(prioRes[0].matchTier, 'SOURCE_RECORD_ID', 'Priority 1 matches via shared sourceRecordId');
    assertEqual(prioRes[0].resolvedArrivalArea, 'Golf', 'Priority 1 record classified Golf');
    assertEqual(prioRes[1].matchTier, 'AODB_UNIQUE_FIELD', 'Priority 2 matches via aodbUniqueField');
    assertEqual(prioRes[1].resolvedArrivalArea, 'Golf', 'Priority 2 record classified Golf');
  }

  // ------------------------------------------------------------------
  // Test 10: Follow Up By Assignee Facet (Assigned / Not Assigned Pending / names)
  // ------------------------------------------------------------------
  console.log('\n[Test 10] Follow Up By Assignee Facet Counts & Pending Filter');
  {
    const enriched = enrichActionPlanRecords(
      [
        makeActionPlan({ id: 'AP-ASG-1', inboundFlight: 'EK0711', staffAssigned: 'KHAN' }),
        makeActionPlan({ id: 'AP-ASG-2', inboundFlight: 'EK0712', staffAssigned: 'khan ' }),
        makeActionPlan({ id: 'AP-ASG-3', inboundFlight: 'EK0713', staffAssigned: 'RAJ' }),
        makeActionPlan({ id: 'AP-ASG-4', inboundFlight: 'EK0714', staffAssigned: 'PENDING' }),
      ],
      []
    );
    const base = {
      lifecycleTab: 'ACTIVE' as const,
      arrivalAreaFilter: 'ALL' as const,
      connectionStatusFilter: 'ALL',
      ittFilter: false,
      escortFilter: false,
      searchQuery: '',
      columnFilters: DEFAULT_COL_FILTERS,
    };
    const all = filterAndCountEnrichedActionPlans(enriched, { ...base, assigneeFilter: 'ALL' });
    const pending = filterAndCountEnrichedActionPlans(enriched, { ...base, assigneeFilter: 'UNASSIGNED' });
    const khan = filterAndCountEnrichedActionPlans(enriched, { ...base, assigneeFilter: 'KHAN' });
    const anyAssigned = filterAndCountEnrichedActionPlans(enriched, { ...base, assigneeFilter: 'ASSIGNED' });

    const counts: Record<string, number> = {};
    all.assigneeOptions.options.forEach((option) => {
      counts[option.id] = option.count;
    });

    assertEqual(counts.KHAN, 2, 'KHAN count is 2 (name trimmed and upper-cased)');
    assertEqual(counts.RAJ, 1, 'RAJ count is 1');
    assertEqual(counts.UNASSIGNED, 1, 'PENDING value is counted as Not Assigned (Pending)');
    assertEqual(counts.ASSIGNED, 3, 'Assigned count is the sum of all names');
    assertEqual(pending.filteredItems.length, 1, 'Not Assigned (Pending) shows exactly the pending row');
    assertEqual(pending.filteredItems[0].plan.id, 'AP-ASG-4', 'Pending filter returns AP-ASG-4');
    assertEqual(khan.filteredItems.length, 2, 'Name filter shows only that person rows');
    assertEqual(anyAssigned.filteredItems.length, 3, 'Assigned filter shows all assigned rows');
    assertEqual(all.assigneeOptions.options[0].id, 'ASSIGNED', 'Assigned chip is listed first');
    assertEqual(
      all.assigneeOptions.options[1].id,
      'UNASSIGNED',
      'Not Assigned (Pending) chip is listed second'
    );
  }

  console.log('\n[Result] ALL 10 ACTION PLAN LIVE-ARRIVAL & AREA FILTER TESTS PASSED!\n');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
