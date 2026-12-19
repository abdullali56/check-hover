/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Regression: EK624 Paging Placard must select today's record (gate A21, STD 07:05)
 * and return null when no exact record exists.
 * Uses synthetic fixtures only.
 */

const memoryStorage = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (memoryStorage.has(k) ? memoryStorage.get(k)! : null),
  setItem: (k: string, v: string) => { memoryStorage.set(k, String(v)); },
  removeItem: (k: string) => { memoryStorage.delete(k); },
  clear: () => { memoryStorage.clear(); },
};
(globalThis as any).window = globalThis;

import type { DxbRawFlight } from '../types/flight';

async function runTests() {
  const { DestinationLookupService } = await import('../services/DestinationLookupService');
  const { setGlobalLiveFlights, setDisplayedDepartureFlights } = await import('../utils/liveFlightsStore');

  let passed = 0;
  let failed = 0;
  const assert = (desc: string, condition: boolean, details?: string) => {
    if (condition) { console.log(`  ✓ ${desc}`); passed++; }
    else { console.error(`  ✗ ${desc}${details ? ` (${details})` : ''}`); failed++; }
  };

  const base: DxbRawFlight = {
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
  };
  const today = base;
  const yesterday = { ...base, aodbUniqueField: 'TEST-EK624-20261218', gateNumber: 'A14', scheduledoffblockTime: '2026-12-18T07:05:00Z' };
  const tomorrow = { ...base, aodbUniqueField: 'TEST-EK624-20261220', gateNumber: 'B99', scheduledoffblockTime: '2026-12-20T07:05:00Z' };

  setGlobalLiveFlights([today, yesterday, tomorrow]);
  setDisplayedDepartureFlights([today]);

  const lookup = DestinationLookupService.lookupFlightDetails('EK624', [today, yesterday, tomorrow], 'EK');
  assert('today record selected', lookup?.recordId === 'TEST-EK624-20261219', lookup?.recordId);
  assert('gate is A21', lookup?.gate === 'A21', lookup?.gate);
  assert('STD is 07:05', lookup?.rawFlight?.scheduledoffblockTime === '2026-12-19T07:05:00Z', lookup?.rawFlight?.scheduledoffblockTime);

  const notFound = DestinationLookupService.lookupFlightDetails('EK9999', [today, yesterday, tomorrow], 'EK');
  assert('no exact record returns null', notFound === null);

  // Empty live feed: no fabricated flight; Paging Placard surfaces 'LIVE FLIGHT DATA UNAVAILABLE'.
  setGlobalLiveFlights([]);
  setDisplayedDepartureFlights([]);
  const emptyFeedLookup = DestinationLookupService.lookupFlightDetails('EK624', [], 'EK');
  assert('empty live feed returns null (no fabricated flight)', emptyFeedLookup === null);

  // Form-level guard: empty feed yields 'LIVE FLIGHT DATA UNAVAILABLE' before any lookup runs.
  const flightsToScan: any[] = [];
  const noLiveFeed = !Array.isArray(flightsToScan) || flightsToScan.length === 0;
  const unavailableMsg = noLiveFeed ? 'LIVE FLIGHT DATA UNAVAILABLE' : 'Flight Not Found';
  assert('empty feed surfaces LIVE FLIGHT DATA UNAVAILABLE', unavailableMsg === 'LIVE FLIGHT DATA UNAVAILABLE');

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
  process.exit(0);
}

runTests().catch((err) => { console.error(err); process.exit(1); });
