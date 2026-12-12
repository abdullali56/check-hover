/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DxbRawFlight } from '../types/flight';
import { resolveArrivalMapping } from '../utils/standGateMapping';
import { UserPreferencesStore } from '../utils/userPreferencesStore';
import { ALL_SELECTABLE_ARRIVAL_AREAS, SelectableArrivalArea } from '../components/ArrivalsPanel';

// Test runner assertion helper
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${message}`);
    throw new Error(message);
  } else {
    console.log(`✅ ${message}`);
  }
}

// Generate realistic mock flight records across different apron areas
function createMockFlight(id: string, stand: string, gate: string, terminal?: string): DxbRawFlight {
  return {
    aodbUniqueField: `aodb_${id}`,
    flightNumber: id,
    airlineCode_iata: 'EK',
    airlineName: 'Emirates',
    arrivalDepartureFlag: 'A',
    aircraftParkingPosition: stand,
    gateNumber: gate,
    scheduledOnblockTime: '2026-11-13T12:00:00Z',
    estimatedOnBlockTime: '2026-11-13T12:00:00Z',
    flightStatus: 'Estimated',
    ...(terminal !== undefined ? { aircraftTerminal: terminal } : {}),
  };
}

const mockFlights: DxbRawFlight[] = [
  // Alpha area: 3 flights (DXB official stands A05, A04, A03)
  createMockFlight('EK101', 'A05', 'A1'),
  createMockFlight('EK102', 'A04', 'A2'),
  createMockFlight('EK103', 'A03', 'A3'),

  // Charlie area: 2 flights (DXB official stands F02, B01)
  createMockFlight('EK201', 'F02', 'C01'),
  createMockFlight('EK202', 'B01', 'C02'),

  // Golf area: 1 flight (DXB official stand B14)
  createMockFlight('EK401', 'B14', 'B06'),

  // H1 area: 1 flight (DXB official stand F19)
  createMockFlight('EK501', 'F19', 'B15'),

  // Juliet area: 1 flight (DXB official stand B23)
  createMockFlight('EK601', 'B23', 'B24'),

  // Remote area: 4 flights (DXB official remote stands G01, C24, E01, REMOTE)
  createMockFlight('EK301', 'G01', ''),
  createMockFlight('EK302', 'C24', ''),
  createMockFlight('EK303', 'E01', ''),
  createMockFlight('EK304', 'REMOTE', 'Remote'),

  // Concourse D (Terminal 1 gates Dxx): 1 flight
  createMockFlight('EK701', 'J02', 'D08'),

  // Concourse F (Terminal 2 gates Fxx): 1 flight
  createMockFlight('EK702', 'J03', 'F04'),

  // Terminal-first: Terminal 1 flight with no D gate still shows at Concourse D
  createMockFlight('EK703', '', '', '1'),
  // Terminal-first: Terminal 2 flight wins over stand/gate letters
  createMockFlight('EK704', 'D01', 'D08', '2'),
  // Terminal-first: Terminal 1 flight wins over F stand
  createMockFlight('EK705', 'F16', '', '1'),

  // Unmapped area: 2 flights
  createMockFlight('EK999', 'ZZ999', 'ZZ999'),
  createMockFlight('EK998', '', ''),
];

export function runMultiAreaFilterTests() {
  console.log('\n==================================================');
  console.log('🧪 RUNNING DXB OPS MULTI-AREA FILTER SYSTEM TESTS');
  console.log('==================================================\n');

  // Verify ALL_SELECTABLE_ARRIVAL_AREAS contains all required areas
  assert(
    ALL_SELECTABLE_ARRIVAL_AREAS.includes('Alpha') &&
    ALL_SELECTABLE_ARRIVAL_AREAS.includes('Golf') &&
    ALL_SELECTABLE_ARRIVAL_AREAS.includes('H1') &&
    ALL_SELECTABLE_ARRIVAL_AREAS.includes('Juliet') &&
    ALL_SELECTABLE_ARRIVAL_AREAS.includes('Charlie') &&
    ALL_SELECTABLE_ARRIVAL_AREAS.includes('Remote') &&
    ALL_SELECTABLE_ARRIVAL_AREAS.includes('Concourse D') &&
    ALL_SELECTABLE_ARRIVAL_AREAS.includes('Concourse F') &&
    ALL_SELECTABLE_ARRIVAL_AREAS.includes('Unmapped'),
    'ALL_SELECTABLE_ARRIVAL_AREAS includes all required areas: Alpha, Golf, H1, Juliet, Charlie, Remote, Concourse D, Concourse F, Unmapped'
  );

  // Compute area counts
  const areaCounts: Record<SelectableArrivalArea, number> = {
    Alpha: 0,
    Golf: 0,
    H1: 0,
    Juliet: 0,
    Charlie: 0,
    Remote: 0,
    'Concourse D': 0,
    'Concourse F': 0,
    Unmapped: 0,
  };

  mockFlights.forEach((f) => {
    const mapping = resolveArrivalMapping(f.aircraftParkingPosition, f.gateNumber, f.aircraftTerminal);
    const area = (mapping.arrivalArea || 'Unmapped') as SelectableArrivalArea;
    if (areaCounts[area] !== undefined) {
      areaCounts[area]++;
    } else {
      areaCounts.Unmapped++;
    }
  });

  console.log('Calculated Area Counts:', areaCounts);
  assert(areaCounts.Alpha === 3, 'Alpha area count is 3');
  assert(areaCounts.Charlie === 2, 'Charlie area count is 2');
  assert(areaCounts.Golf === 1, 'Golf area count is 1');
  assert(areaCounts.H1 === 1, 'H1 area count is 1');
  assert(areaCounts.Juliet === 1, 'Juliet area count is 1');
  assert(areaCounts.Remote === 4, 'Remote area count is 4');
  assert(areaCounts['Concourse D'] === 3, 'Concourse D area count is 3 (gate fallback + T1 terminal flights)');
  assert(areaCounts['Concourse F'] === 2, 'Concourse F area count is 2 (gate fallback + T2 terminal flight)');
  assert(areaCounts.Unmapped === 2, 'Unmapped area count is 2');

  // Filter helper matching ArrivalsPanel.tsx filteredFlights logic
  function filterByAreas(flights: DxbRawFlight[], selectedAreas: SelectableArrivalArea[]): DxbRawFlight[] {
    return flights.filter((f) => {
      if (selectedAreas.length > 0) {
        const mapping = resolveArrivalMapping(f.aircraftParkingPosition, f.gateNumber, f.aircraftTerminal);
        const area = (mapping.arrivalArea || 'Unmapped') as SelectableArrivalArea;
        return selectedAreas.includes(area);
      }
      return true;
    });
  }

  // 1. Initial State: ALL flights visible (empty selection)
  const allVisible = filterByAreas(mockFlights, []);
  assert(allVisible.length === mockFlights.length, `Empty selectedAreas returns ALL flights (${allVisible.length}/${mockFlights.length})`);

  // 2. Click Alpha -> Visible Flights: Alpha only
  const alphaOnly = filterByAreas(mockFlights, ['Alpha']);
  assert(alphaOnly.length === 3, `Selected [Alpha] -> 3 visible flights`);
  assert(alphaOnly.every(f => resolveArrivalMapping(f.aircraftParkingPosition, f.gateNumber, f.aircraftTerminal).arrivalArea === 'Alpha'), 'All visible flights belong to Alpha');

  // 3. Click Charlie -> Selected: Alpha + Charlie -> Visible: Alpha + Charlie
  const alphaPlusCharlie = filterByAreas(mockFlights, ['Alpha', 'Charlie']);
  assert(alphaPlusCharlie.length === 5, `Selected [Alpha + Charlie] -> 5 visible flights (3 Alpha + 2 Charlie)`);

  // 4. Click Remote -> Selected: Alpha + Charlie + Remote -> Visible: Alpha + Charlie + Remote
  const threeAreas = filterByAreas(mockFlights, ['Alpha', 'Charlie', 'Remote']);
  assert(threeAreas.length === 9, `Selected [Alpha + Charlie + Remote] -> 9 visible flights (3 + 2 + 4)`);

  // 5. Alpha + H1 + Juliet
  const alphaH1Juliet = filterByAreas(mockFlights, ['Alpha', 'H1', 'Juliet']);
  assert(alphaH1Juliet.length === 5, `Selected [Alpha + H1 + Juliet] -> 5 visible flights (3 + 1 + 1)`);

  // 6. Golf + Charlie + Remote
  const golfCharlieRemote = filterByAreas(mockFlights, ['Golf', 'Charlie', 'Remote']);
  assert(golfCharlieRemote.length === 7, `Selected [Golf + Charlie + Remote] -> 7 visible flights (1 + 2 + 4)`);

  // 7. Unmapped can be combined: Remote + Unmapped
  const remotePlusUnmapped = filterByAreas(mockFlights, ['Remote', 'Unmapped']);
  assert(remotePlusUnmapped.length === 6, `Selected [Remote + Unmapped] -> 6 visible flights (4 Remote + 2 Unmapped)`);
  assert(
    remotePlusUnmapped.every((f) => {
      const area = resolveArrivalMapping(f.aircraftParkingPosition, f.gateNumber, f.aircraftTerminal).arrivalArea || 'Unmapped';
      return area === 'Remote' || area === 'Unmapped';
    }),
    'Only Remote and Unmapped flights are visible'
  );

  // 8. Click ALL -> Clears custom selection and displays all flights
  const resetToAll = filterByAreas(mockFlights, []);
  assert(resetToAll.length === mockFlights.length, 'Clicking ALL resets to 100% of flights');

  // 9. Total Visible Count accurately tracks filtered items
  const combinations: SelectableArrivalArea[][] = [
    ['Alpha'],
    ['Alpha', 'Charlie'],
    ['Charlie', 'Remote'],
    ['Golf', 'H1', 'Juliet'],
    ['Remote', 'Unmapped'],
    [],
  ];
  for (const combo of combinations) {
    const res = filterByAreas(mockFlights, combo);
    const expected = combo.length === 0
      ? mockFlights.length
      : combo.reduce((sum, area) => sum + areaCounts[area], 0);
    assert(res.length === expected, `Total Visible for [${combo.join(', ') || 'ALL'}] is exactly ${res.length} (expected ${expected})`);
  }

  // 10. Test UserPreferencesStore per-user isolation & session persistence
  console.log('\n--- Testing User Session Persistence & Isolation ---');
  UserPreferencesStore.clearAllForTesting();

  // User A selects Alpha + Charlie
  UserPreferencesStore.setSelectedArrivalAreas(['Alpha', 'Charlie'], 'user_dispatcher_A');
  // User B selects Remote
  UserPreferencesStore.setSelectedArrivalAreas(['Remote'], 'user_operations_B');
  // User C selects ALL (empty array)
  UserPreferencesStore.setSelectedArrivalAreas([], 'user_supervisor_C');

  const prefsA = UserPreferencesStore.getSelectedArrivalAreas('user_dispatcher_A');
  const prefsB = UserPreferencesStore.getSelectedArrivalAreas('user_operations_B');
  const prefsC = UserPreferencesStore.getSelectedArrivalAreas('user_supervisor_C');

  assert(
    prefsA.length === 2 && prefsA.includes('Alpha') && prefsA.includes('Charlie'),
    `User A has [Alpha, Charlie] persisted independently`
  );
  assert(
    prefsB.length === 1 && prefsB.includes('Remote'),
    `User B has [Remote] persisted independently`
  );
  assert(
    prefsC.length === 0,
    `User C has [] (ALL) persisted independently`
  );

  // User A toggles Remote on -> Alpha + Charlie + Remote
  UserPreferencesStore.setSelectedArrivalAreas([...prefsA, 'Remote'], 'user_dispatcher_A');
  const updatedA = UserPreferencesStore.getSelectedArrivalAreas('user_dispatcher_A');
  const unchangedB = UserPreferencesStore.getSelectedArrivalAreas('user_operations_B');
  const unchangedC = UserPreferencesStore.getSelectedArrivalAreas('user_supervisor_C');

  assert(
    updatedA.length === 3 && updatedA.includes('Remote'),
    `User A updated to [Alpha, Charlie, Remote]`
  );
  assert(
    unchangedB.length === 1 && unchangedB[0] === 'Remote',
    `User B remains unchanged with [Remote]`
  );
  assert(
    unchangedC.length === 0,
    `User C remains unchanged with []`
  );

  console.log('\n==================================================');
  console.log('🎉 ALL DXB OPS MULTI-AREA FILTER TESTS PASSED');
  console.log('==================================================\n');
}

// Run immediately if executed via tsx
runMultiAreaFilterTests();
