/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Regression Tests: Gate Synchronization + Departure Countdown Consistency
 * Uses synthetic fixtures only (never production flight feed data).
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

const SNAPSHOT_NOW_MS = Date.parse('2026-12-19T06:07:00+04:00');

const makeEk624Today = (): DxbRawFlight => ({
  aodbUniqueField: 'TEST-EK624-20261219',
  flightNumber: 'EK 624',
  airlineCode_iata: 'EK',
  airlineName: 'Emirates',
  arrivalDepartureFlag: 'D',
  aircraftTerminal: '3',
  destination_iata: 'LHE',
  destinationName: 'Lahore',
  gateNumber: 'A21',
  aircraftParkingPosition: 'A09',
  flightStatus: 'Gate Open',
  scheduledoffblockTime: '2026-12-19T07:05:00Z',
  estimatedOffBlockTime: '2026-12-19T07:55:00Z',
});

const makeEk624Yesterday = (): DxbRawFlight => ({
  aodbUniqueField: 'TEST-EK624-20261218',
  flightNumber: 'EK 624',
  airlineCode_iata: 'EK',
  airlineName: 'Emirates',
  arrivalDepartureFlag: 'D',
  aircraftTerminal: '3',
  destination_iata: 'LHE',
  destinationName: 'Lahore',
  gateNumber: 'A14',
  aircraftParkingPosition: 'D07',
  flightStatus: 'Departed',
  scheduledoffblockTime: '2026-12-18T07:05:00Z',
  estimatedOffBlockTime: '2026-12-18T07:30:00Z',
  actualOffBlockTime: '2026-12-18T07:31:04Z',
});

const makeEk624Tomorrow = (): DxbRawFlight => ({
  aodbUniqueField: 'TEST-EK624-20261220',
  flightNumber: 'EK 624',
  airlineCode_iata: 'EK',
  airlineName: 'Emirates',
  arrivalDepartureFlag: 'D',
  aircraftTerminal: '3',
  destination_iata: 'LHE',
  destinationName: 'Lahore',
  gateNumber: 'B99',
  aircraftParkingPosition: 'B12',
  flightStatus: 'Scheduled',
  scheduledoffblockTime: '2026-12-20T07:05:00Z',
  estimatedOffBlockTime: '2026-12-20T07:55:00Z',
});

async function runTests() {
  console.log('=== [START] GATE SYNCHRONIZATION & COUNTDOWN CONSISTENCY TESTS ===');

  const { getFlightCountdown, resolveMasterFlightOperationalDetails, selectMasterDepartureRecord, parseDxbFlightDateTime } =
    await import('../utils/flightUtils');
  const {
    setGlobalLiveFlights,
    setDisplayedDepartureFlights,
    setActivePlacardState,
    getActivePlacardState,
  } = await import('../utils/liveFlightsStore');
  const { GateSynchronizationService, parseFeedTimestampToDxb } = await import('../services/GateSynchronizationService');
  const { DestinationLookupService } = await import('../services/DestinationLookupService');
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { PlacardPreview } = await import('../components/placard/PlacardPreview');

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

  const today = makeEk624Today();
  const yesterday = makeEk624Yesterday();
  const tomorrow = makeEk624Tomorrow();

  setGlobalLiveFlights([today, yesterday, tomorrow]);
  setDisplayedDepartureFlights([today]);

  // ---------------------------------------------------------------------------
  // 1. GATE CONSISTENCY
  // ---------------------------------------------------------------------------
  console.log('\n[1] Gate consistency');
  const liveGate = GateSynchronizationService.getLiveGateForFlight('EK624', 'EK', [today, yesterday, tomorrow]);
  assert('EK624 authoritative live gate is A21', liveGate === 'A21', `got ${liveGate}`);

  const departureDetails = resolveMasterFlightOperationalDetails(today, SNAPSHOT_NOW_MS);
  assert('Departures Live Feed resolves EK624 gate A21', departureDetails.gate === 'A21', `got ${departureDetails.gate}`);

  const lookup = DestinationLookupService.lookupFlightDetails('EK624', [today, yesterday, tomorrow], 'EK');
  assert(
    'Paging Placard lookup resolves EK624 gate A21 and record TEST-EK624-20261219',
    lookup?.gate === 'A21' && lookup?.recordId === 'TEST-EK624-20261219',
    `got ${lookup?.gate} / ${lookup?.recordId}`
  );

  // Automatic Paging Placard row with a stale gate must sync to A21
  setActivePlacardState({
    inboundFlight: 'EK0184',
    placardType: 'CONNECTIONS',
    remarks: '',
    flights: [
      {
        airlineCode: 'EK',
        flightNumber: '624',
        destinationCode: 'LHE',
        fullDestination: 'LAHORE',
        gate: 'C12',
        passengerInfo: '',
        recordId: 'TEST-EK624-20261219',
        isManualGateOverride: false,
      },
    ],
  });
  let syncResult = GateSynchronizationService.synchronizeAllPlacardGates([today, yesterday, tomorrow]);
  assert('Automatic Paging Placard updates stale gate to A21', getActivePlacardState().flights[0].gate === 'A21', `got ${getActivePlacardState().flights[0].gate}`);
  assert('Automatic gate sync reports updatedCount 1', syncResult.updatedCount === 1 && syncResult.lockedCount === 0);

  // Auto Placard (uses the same authoritative gate) also shows A21
  assert(
    'Auto Placard gate source equals A21',
    DestinationLookupService.normalizeGate(today.gateNumber || '') === 'A21'
  );

  // Preview + print preview consume synced state -> A21
  try {
    const previewHtml = renderToStaticMarkup(
      React.createElement(PlacardPreview, {
        mode: 'GRID_TABLE',
        state: getActivePlacardState(),
        isPrintVersion: true,
        liveFlights: [today, yesterday, tomorrow],
      })
    );
    assert('Print preview output contains A21', previewHtml.includes('A21'), 'A21 not found in print markup');
  } catch (err: any) {
    assert('Print preview renders without error', false, String(err?.message || err));
  }

  // Authorized gate change propagates to subscribed automatic consumers without refresh
  let notified = 0;
  const unsubscribe = GateSynchronizationService.subscribe(() => {
    notified++;
  });
  const updatedToday = { ...today, gateNumber: 'A22' };
  setGlobalLiveFlights([updatedToday, yesterday, tomorrow]);
  assert(
    'Authorized gate update propagates to automatic consumer (A21 -> A22)',
    getActivePlacardState().flights[0].gate === 'A22' && notified > 0,
    `gate=${getActivePlacardState().flights[0].gate} notified=${notified}`
  );
  unsubscribe();

  // Manual override is preserved and flagged, not silently destroyed
  setGlobalLiveFlights([today, yesterday, tomorrow]);
  setActivePlacardState({
    inboundFlight: 'EK0184',
    placardType: 'CONNECTIONS',
    remarks: '',
    flights: [
      {
        airlineCode: 'EK',
        flightNumber: '624',
        destinationCode: 'LHE',
        fullDestination: 'LAHORE',
        gate: 'B12',
        passengerInfo: '',
        recordId: 'TEST-EK624-20261219',
        isManualGateOverride: true,
      },
    ],
  });
  syncResult = GateSynchronizationService.synchronizeAllPlacardGates([today, yesterday, tomorrow]);
  const manualRow = getActivePlacardState().flights[0];
  assert('Manual placard override B12 is not overwritten', manualRow.gate === 'B12', `got ${manualRow.gate}`);
  assert('Manual override conflict is flagged with live gate A21', manualRow.liveGateConflict === 'A21', `got ${manualRow.liveGateConflict}`);
  assert('Manual override increments lockedCount', syncResult.lockedCount === 1 && syncResult.updatedCount === 0);

  // Missing gate remains unassigned
  const noGateFlight: DxbRawFlight = {
    ...makeEk624Today(),
    aodbUniqueField: 'TEST-EK625-NOGATE',
    flightNumber: 'EK 625',
    gateNumber: undefined,
    aircraftParkingPosition: undefined,
    flightStatus: 'Scheduled',
  };
  assert(
    'Missing gate returns unassigned (undefined)',
    GateSynchronizationService.getLiveGateForFlight('EK625', 'EK', [noGateFlight]) === undefined
  );
  setActivePlacardState({
    inboundFlight: 'EK0184',
    placardType: 'CONNECTIONS',
    remarks: '',
    flights: [
      {
        airlineCode: 'EK',
        flightNumber: '625',
        destinationCode: 'LHE',
        fullDestination: 'LAHORE',
        gate: '',
        passengerInfo: '',
        recordId: 'TEST-EK625-NOGATE',
        isManualGateOverride: false,
      },
    ],
  });
  GateSynchronizationService.synchronizeAllPlacardGates([noGateFlight]);
  assert('Missing gate placard row stays unassigned', getActivePlacardState().flights[0].gate === '', `got "${getActivePlacardState().flights[0].gate}"`);

  // Exact gate suffixes remain intact
  const suffixFlight = { ...today, aodbUniqueField: 'TEST-EK626-SUFFIX', flightNumber: 'EK 626', gateNumber: 'A21B' };
  assert(
    'Gate suffix is preserved exactly (A21B)',
    GateSynchronizationService.getLiveGateForFlight('EK626', 'EK', [suffixFlight]) === 'A21B'
  );

  // ---------------------------------------------------------------------------
  // 2. COUNTDOWN CONSISTENCY
  // ---------------------------------------------------------------------------
  console.log('\n[2] Countdown consistency');

  const snapshotCd = getFlightCountdown(today, SNAPSHOT_NOW_MS);
  assert('Incident snapshot reproduces Departs in 1h 48m', snapshotCd.rawLabel === 'Departs in 1h 48m', `got ${snapshotCd.rawLabel}`);
  assert('Snapshot remaining minutes equals 108', snapshotCd.minutes === 108, `got ${snapshotCd.minutes}`);

  const investigation = DestinationLookupService.investigateFlightRecords('EK624', [today, yesterday, tomorrow], SNAPSHOT_NOW_MS);
  const masterInvestigation = investigation.find((r: any) => r.isMasterRecord);
  assert(
    'Flight Record Investigation shows Departs in 1h 48m for the snapshot',
    Boolean(masterInvestigation) && String(masterInvestigation.status).includes('Departs in 1h 48m'),
    `got ${masterInvestigation?.status}`
  );

  // UTC and GST calculations give the same remaining duration
  const etdUtcMs = Date.parse('2026-12-19T07:55:00+04:00');
  const remainingUtc = Math.round((etdUtcMs - SNAPSHOT_NOW_MS) / 60000);
  const etdParsedViaDxb = parseDxbFlightDateTime(today.estimatedOffBlockTime)!.getTime();
  const remainingGst = Math.round((etdParsedViaDxb - SNAPSHOT_NOW_MS) / 60000);
  assert('UTC and GST remaining durations match (108m)', remainingUtc === 108 && remainingGst === 108, `utc=${remainingUtc} gst=${remainingGst}`);

  // Midnight rollover
  const midnightFlight: DxbRawFlight = {
    ...today,
    aodbUniqueField: 'TEST-EK627-MIDNIGHT',
    flightNumber: 'EK 627',
    scheduledoffblockTime: '2026-12-20T00:30:00Z',
    estimatedOffBlockTime: undefined,
    flightStatus: 'Scheduled',
  };
  const beforeMidnight = Date.parse('2026-12-19T23:50:00+04:00');
  const midnightCd = getFlightCountdown(midnightFlight, beforeMidnight);
  assert('Midnight rollover gives 40m', midnightCd.rawLabel === 'Departs in 40m', `got ${midnightCd.rawLabel}`);

  // Historical flights are not mistaken for tomorrow's flights
  const mixedSelection = selectMasterDepartureRecord(
    [yesterday, tomorrow],
    'EK624',
    [],
    'EK',
    Date.parse('2026-12-19T12:00:00+04:00')
  );
  assert(
    'Selection keeps latest historical record, never tomorrow future flight',
    mixedSelection?.aodbUniqueField === 'TEST-EK624-20261218',
    `got ${mixedSelection?.aodbUniqueField}`
  );

  // Today's passed flight is preferred over tomorrow's scheduled flight
  const todayPast: DxbRawFlight = { ...yesterday, aodbUniqueField: 'TEST-EK624-TODAY-PAST', scheduledoffblockTime: '2026-12-19T01:00:00Z', estimatedOffBlockTime: '2026-12-19T01:00:00Z', actualOffBlockTime: '2026-12-19T01:05:00Z' };
  const todaySelected = selectMasterDepartureRecord(
    [todayPast, tomorrow],
    'EK624',
    [],
    'EK',
    Date.parse('2026-12-19T12:00:00+04:00')
  );
  assert(
    'Passed today record is selected over tomorrow record',
    todaySelected?.aodbUniqueField === 'TEST-EK624-TODAY-PAST',
    `got ${todaySelected?.aodbUniqueField}`
  );

  // ETD change updates the countdown
  const etdChanged: DxbRawFlight = { ...today, estimatedOffBlockTime: '2026-12-19T09:00:00Z' };
  const changedCd = getFlightCountdown(etdChanged, SNAPSHOT_NOW_MS);
  assert('ETD change updates countdown to 2h 53m', changedCd.rawLabel === 'Departs in 2h 53m', `got ${changedCd.rawLabel}`);

  // Confirmed departed flight never shows a future departure countdown
  const departedFutureEtd: DxbRawFlight = {
    ...today,
    aodbUniqueField: 'TEST-EK628-DEPARTED',
    flightNumber: 'EK 628',
    flightStatus: 'Departed',
    actualOffBlockTime: undefined,
    actualTakeOffTime: undefined,
    estimatedOffBlockTime: '2026-12-19T20:00:00Z',
  };
  const departedCd = getFlightCountdown(departedFutureEtd, SNAPSHOT_NOW_MS);
  assert(
    'Confirmed departed flight shows Departed, not a future countdown',
    departedCd.rawLabel === 'Departed' && !departedCd.text.includes('Departs in') && !departedCd.text.includes('ago'),
    `got ${departedCd.rawLabel}`
  );

  // Invalid timestamps produce unavailable state
  const invalidTimeFlight: DxbRawFlight = {
    ...today,
    aodbUniqueField: 'TEST-EK629-INVALID',
    flightNumber: 'EK 629',
    scheduledoffblockTime: 'not-a-timestamp',
    estimatedOffBlockTime: undefined,
    actualOffBlockTime: undefined,
    flightStatus: 'Scheduled',
  };
  const invalidCd = getFlightCountdown(invalidTimeFlight, SNAPSHOT_NOW_MS);
  assert(
    'Invalid timestamp produces unavailable state (—)',
    invalidCd.rawLabel === '—' && !invalidCd.text.includes('Departs in'),
    `got ${invalidCd.rawLabel}`
  );

  // Countdown decreases correctly as time passes
  const laterCd = getFlightCountdown(today, SNAPSHOT_NOW_MS + 10 * 60_000);
  assert('Countdown decreases by 10 minutes as time passes', laterCd.minutes === snapshotCd.minutes - 10, `${snapshotCd.minutes} -> ${laterCd.minutes}`);

  // ---------------------------------------------------------------------------
  // 3. CROSS-MODULE VALIDATION
  // ---------------------------------------------------------------------------
  console.log('\n[3] Cross-module validation');
  setGlobalLiveFlights([today, yesterday, tomorrow]);
  setDisplayedDepartureFlights([today]);
  const inv = DestinationLookupService.investigateFlightRecords('EK624', [today, yesterday, tomorrow], SNAPSHOT_NOW_MS);
  const invMaster: any = inv.find((r: any) => r.isMasterRecord);
  const lookupMod = DestinationLookupService.lookupFlightDetails('EK624', [today, yesterday, tomorrow], 'EK');
  const detailsMod = resolveMasterFlightOperationalDetails(today, SNAPSHOT_NOW_MS);
  const liveGateMod = GateSynchronizationService.getLiveGateForFlight('EK624', 'EK', [today, yesterday, tomorrow]);
  const dxbFromFeed = parseFeedTimestampToDxb(detailsMod.scheduledTime).feedDxb;
  assert(
    'All modules use the same record identity TEST-EK624-20261219',
    invMaster?.recordId === 'TEST-EK624-20261219' && lookupMod?.recordId === 'TEST-EK624-20261219' && detailsMod.recordId === 'TEST-EK624-20261219',
    `inv=${invMaster?.recordId} lookup=${lookupMod?.recordId} details=${detailsMod.recordId}`
  );
  assert(
    'All modules use the same gate A21',
    invMaster?.finalGate === 'A21' && lookupMod?.gate === 'A21' && detailsMod.gate === 'A21' && liveGateMod === 'A21',
    `inv=${invMaster?.finalGate} lookup=${lookupMod?.gate} details=${detailsMod.gate} live=${liveGateMod}`
  );
  assert(
    'All modules use the same operational date 2026-12-19',
    String(invMaster?.dxbTime).startsWith('2026-12-19') && String(lookupMod?.feedDxbTimestamp).startsWith('2026-12-19') && dxbFromFeed.startsWith('2026-12-19'),
    `inv=${invMaster?.dxbTime} lookup=${lookupMod?.feedDxbTimestamp} details=${dxbFromFeed}`
  );
  assert(
    'All modules use the same departure timestamp 07:55 GST (ETD)',
    detailsMod.scheduledTime === '2026-12-19T07:55:00Z' &&
      lookupMod?.etd === '07:55' &&
      String(invMaster?.dxbTime).includes('07:55:00'),
    `details=${detailsMod.scheduledTime} lookupEtd=${lookupMod?.etd} invDxb=${invMaster?.dxbTime}`
  );

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
  process.exit(0);
}

runTests().catch((err) => {
  console.error('Test runner crashed:', err);
  process.exit(1);
});
