/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FlightRoutingService, FlightRouting } from '../services/FlightRoutingService';
import { DestinationLookupService } from '../services/DestinationLookupService';

import { IttTeamsMessageFormatter } from '../services/ittConnectionCalculationService';

export function runFlightRoutingTests() {
  console.log('[Test] Running Centralized Flight Routing Manager & Normalization Tests...');

  // 1. Flight Number Normalization
  const n1 = FlightRoutingService.normalizeFlightKey('652');
  assert(n1.canonicalFlightKey === 'EK0652', '652 normalizes to EK0652');

  const n2 = FlightRoutingService.normalizeFlightKey('EK652');
  assert(n2.canonicalFlightKey === 'EK0652', 'EK652 normalizes to EK0652');

  const n3 = FlightRoutingService.normalizeFlightKey('EK0652');
  assert(n3.canonicalFlightKey === 'EK0652', 'EK0652 normalizes to EK0652');

  const n4 = FlightRoutingService.normalizeFlightKey('EK 652');
  assert(n4.canonicalFlightKey === 'EK0652', 'EK 652 normalizes to EK0652');

  const n5 = FlightRoutingService.normalizeFlightKey('ek652');
  assert(n5.canonicalFlightKey === 'EK0652', 'ek652 normalizes to EK0652');

  const n6 = FlightRoutingService.normalizeFlightKey('ek 0652');
  assert(n6.canonicalFlightKey === 'EK0652', 'ek 0652 normalizes to EK0652');

  // FZ normalization check (must not convert FZ to EK)
  const fz1 = FlightRoutingService.normalizeFlightKey('FZ550', 'FZ');
  assert(fz1.canonicalFlightKey === 'FZ0550', 'FZ550 normalizes to FZ0550');
  assert(fz1.airlineCode === 'FZ', 'FZ airline code is preserved');

  const fz2 = FlightRoutingService.normalizeFlightKey('fz 550', 'FZ');
  assert(fz2.canonicalFlightKey === 'FZ0550', 'fz 550 normalizes to FZ0550');

  // 2. EK652 Routing & Multi-Sector
  const resolvedEK652 = FlightRoutingService.resolveRouting('EK652');
  assert(resolvedEK652.canonicalRouting === 'CMB/MLE', 'EK652 returns CMB/MLE');
  assert(resolvedEK652.destinationSectors[0] === 'CMB', 'Sector 1 is CMB');
  assert(resolvedEK652.destinationSectors[1] === 'MLE', 'Sector 2 is MLE');
  assert(resolvedEK652.fullDestinationDisplay.includes('COLOMBO'), 'Full destination includes COLOMBO');
  assert(resolvedEK652.fullDestinationDisplay.includes('MALE'), 'Full destination includes MALE');
  assert(resolvedEK652.fullDestinationNames[0] === 'COLOMBO', 'First destination name is COLOMBO');
  assert(resolvedEK652.fullDestinationNames[1] === 'MALE', 'Second destination name is MALE');
  assert(resolvedEK652.routingSchemaVersion === 'schema-v3', 'Routing schema is schema-v3');
  assert(Boolean(resolvedEK652.cacheKey), 'Resolved routing has cacheKey');

  // 3. Multi-sector verification across configured flights
  const expectedRoutes: Record<string, { routing: string; sectors: string[]; names: string[] }> = {
    EK652: { routing: 'CMB/MLE', sectors: ['CMB', 'MLE'], names: ['COLOMBO', 'MALE'] },
    EK338: { routing: 'CEB/CRK', sectors: ['CEB', 'CRK'], names: ['CEBU', 'CLARK'] },
    EK348: { routing: 'SIN/PNH', sectors: ['SIN', 'PNH'], names: ['SINGAPORE', 'PHNOM PENH'] },
    EK384: { routing: 'BKK/HKG', sectors: ['BKK', 'HKG'], names: ['BANGKOK', 'HONG KONG'] },
    EK412: { routing: 'SYD/CHC', sectors: ['SYD', 'CHC'], names: ['SYDNEY', 'CHRISTCHURCH'] },
    EK414: { routing: 'SYD/CHC', sectors: ['SYD', 'CHC'], names: ['SYDNEY', 'CHRISTCHURCH'] },
    EK787: { routing: 'ACC/ABJ', sectors: ['ACC', 'ABJ'], names: ['ACCRA', 'ABIDJAN'] },
    EK797: { routing: 'CKY/DSS', sectors: ['CKY', 'DSS'], names: ['CONAKRY', 'DAKAR'] },
    EK255: { routing: 'BCN/MEX', sectors: ['BCN', 'MEX'], names: ['BARCELONA', 'MEXICO CITY'] },
  };

  for (const [flightKey, expected] of Object.entries(expectedRoutes)) {
    const res = FlightRoutingService.resolveRouting(flightKey);
    assert(res.canonicalRouting === expected.routing, `${flightKey} resolves canonical routing ${expected.routing}`);
    assert(res.destinationSectors.length === expected.sectors.length, `${flightKey} has ${expected.sectors.length} sectors`);
    assert(res.destinationSectors[0] === expected.sectors[0], `${flightKey} sector 0 is ${expected.sectors[0]}`);
    assert(res.destinationSectors[1] === expected.sectors[1], `${flightKey} sector 1 is ${expected.sectors[1]}`);
    assert(res.fullDestinationNames[0] === expected.names[0], `${flightKey} city 0 is ${expected.names[0]}`);
    assert(res.fullDestinationNames[1] === expected.names[1], `${flightKey} city 1 is ${expected.names[1]}`);
    assert(!res.canonicalRouting.includes(`${expected.sectors[0]}/${expected.sectors[0]}`), `${flightKey} never duplicates sector 0`);
  }

  for (const variant of ['414', 'EK414', 'EK0414', 'ek 414']) {
    const res = FlightRoutingService.resolveRouting(variant, undefined, 'SYD');
    assert(res.canonicalFlightKey === 'EK0414', `Variant "${variant}" resolves as EK0414`);
    assert(res.canonicalRouting === 'SYD/CHC', `Variant "${variant}" returns SYD/CHC overriding live SYD`);
    assert(res.fullDestinationDisplay === 'SYDNEY, CHRISTCHURCH', `Variant "${variant}" returns SYDNEY, CHRISTCHURCH`);
  }
  const ittDest414 = IttTeamsMessageFormatter.resolveDisplayDestination({
    recordId: 'itt-414',
    sourceRowStart: 1,
    sourceRowEnd: 1,
    inboundFlight: 'EK0001',
    outboundFlight: 'EK0414',
    destination: 'SYD',
    departureToken: '1005',
    gate: 'B14',
    gateArea: 'B',
    serviceCode: 'J',
    isIncompleteGate: false,
    departureTime: '10:05',
    firstClass: 0,
    businessClass: 0,
    classCAlias: 0,
    premiumEconomy: 0,
    economyClass: 10,
    infantCount: 0,
    childCount: 0,
    seatedPassengerTotal: 10,
    totalPassengerCount: 10,
    baggageCount: 0,
    status: 'OK',
    remarks: '',
    isValid: true,
    validationErrors: [],
    rawLines: [],
  });
  assert(ittDest414 === 'SYD/CHC', 'ITT Teams formatter resolves EK0414 destination as SYD/CHC');

  // 4. Multi-user WebSocket event handling and automatic cache invalidation
  const testRecord: FlightRouting = {
    id: 'rout-EK0999',
    airlineCode: 'EK',
    flightNumber: '999',
    canonicalFlightKey: 'EK0999',
    routingType: 'Multi-Sector',
    destinationSectors: ['DXB', 'KHI'],
    canonicalRouting: 'DXB/KHI',
    active: true,
    source: 'Manual Control Settings Routing',
    createdAt: new Date().toISOString(),
    createdBy: 'Test Client A',
    updatedAt: new Date().toISOString(),
    updatedBy: 'Test Client A',
    version: 1,
  };

  // Simulate incoming WebSocket broadcast from Client A
  FlightRoutingService.handleRoutingWebSocketEvent({
    eventId: 'evt-test-101',
    eventType: 'routing:created',
    canonicalFlightKey: 'EK0999',
    affectedCanonicalFlightKeys: ['EK0999'],
    routingVersion: 'data-v99',
    routingSchemaVersion: 'schema-v3',
    updatedAt: new Date().toISOString(),
    updatedRecord: testRecord,
  });

  assert(FlightRoutingService.getRoutingDataVersion() === 'data-v99', 'WebSocket event updates client routingDataVersion');
  const resolvedEK999 = FlightRoutingService.resolveRouting('EK999');
  assert(resolvedEK999.canonicalRouting === 'DXB/KHI', 'Resolved EK999 matches broadcasted record');
  assert(resolvedEK999.routingDataVersion === 'data-v99', 'Resolved EK999 has new data version');

  // Verify duplicate eventId is ignored safely
  FlightRoutingService.handleRoutingWebSocketEvent({
    eventId: 'evt-test-101', // duplicate
    eventType: 'routing:created',
    canonicalFlightKey: 'EK0999',
    affectedCanonicalFlightKeys: ['EK0999'],
    routingVersion: 'data-v100-ignored',
    routingSchemaVersion: 'schema-v3',
    updatedAt: new Date().toISOString(),
    updatedRecord: testRecord,
  });
  assert(FlightRoutingService.getRoutingDataVersion() === 'data-v99', 'Duplicate eventId was ignored');

  // Clean up test record
  FlightRoutingService.handleRoutingWebSocketEvent({
    eventId: 'evt-test-102',
    eventType: 'routing:deleted',
    canonicalFlightKey: 'EK0999',
    affectedCanonicalFlightKeys: ['EK0999'],
    routingVersion: 'data-v101',
    routingSchemaVersion: 'schema-v3',
    updatedAt: new Date().toISOString(),
    updatedRecord: testRecord,
  });
  assert(FlightRoutingService.getRoutings().find((r) => r.id === 'rout-EK0999') === undefined, 'Test record deleted via WebSocket event');

  console.log('[Test] ALL FLIGHT ROUTING MANAGER TESTS PASSED SUCCESSFULY!');
}

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`  ✓ ${message}`);
}

// Execute tests if run directly
if (typeof process !== 'undefined' && process.argv[1]?.includes('flightRoutingManager')) {
  runFlightRoutingTests();
}
