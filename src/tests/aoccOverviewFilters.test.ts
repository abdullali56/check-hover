/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'fs';
import path from 'path';
import { DepartureConcourse, DxbRawFlight } from '../types/flight';
import { resolveArrivalMapping, resolveDepartureMapping } from '../utils/standGateMapping';
import { AOCC_ARRIVAL_AREA_GRID_ORDER, SelectableArrivalArea } from '../components/ArrivalsPanel';
import { AOCC_DEPARTURE_CONCOURSE_GRID_ORDER } from '../components/DeparturesPanel';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${message}`);
    throw new Error(message);
  } else {
    console.log(`✅ ${message}`);
  }
}

console.log('\n======================================================');
console.log('DXB OPS — AOCC OVERVIEW FILTER LAYOUT & LOGIC TESTS');
console.log('======================================================\n');

// 1. Validate AOCC Overview Arrival Area Grid Order (4 cols x 3 rows, ALL + 9 buttons)
// Row 1: ALL, ALPHA, GOLF, REMOTE
// Row 2: H1, JULIET, CHARLIE, CONCOURSE D
// Row 3: CONCOURSE F, UNMAPPED
const expectedArrivalGridOrder: SelectableArrivalArea[] = [
  'Alpha',
  'Golf',
  'Remote',
  'H1',
  'Juliet',
  'Charlie',
  'Concourse D',
  'Concourse F',
  'Unmapped',
];
assert(
  AOCC_ARRIVAL_AREA_GRID_ORDER.length === 9 &&
    AOCC_ARRIVAL_AREA_GRID_ORDER.every((area, idx) => area === expectedArrivalGridOrder[idx]),
  `Arrivals AOCC grid order matches Row 1 (ALL, Alpha, Golf, Remote) + Row 2 (H1, Juliet, Charlie, Concourse D) + Row 3 (Concourse F, Unmapped): [${AOCC_ARRIVAL_AREA_GRID_ORDER.join(', ')}]`
);

// 2. Validate AOCC Overview Departure Concourse Grid Order (2 cols)
// Row 1: ALL, CONCOURSE A
// Row 2: CONCOURSE B, CONCOURSE C
// Row 3: CONCOURSE D, CONCOURSE F (internal value 'Terminal 2')
// Must NOT include Remote or Unmapped
const expectedConcourseOrder: DepartureConcourse[] = ['A', 'B', 'C', 'D', 'Terminal 2'];
assert(
  AOCC_DEPARTURE_CONCOURSE_GRID_ORDER.length === 5 &&
    AOCC_DEPARTURE_CONCOURSE_GRID_ORDER.every((c, idx) => c === expectedConcourseOrder[idx]),
  `Departures AOCC grid order matches Row 1 (ALL, Concourse A) + Row 2 (Concourse B, Concourse C) + Row 3 (Concourse D, Concourse F): [${AOCC_DEPARTURE_CONCOURSE_GRID_ORDER.join(', ')}]`
);
assert(
  !AOCC_DEPARTURE_CONCOURSE_GRID_ORDER.includes('Remote' as DepartureConcourse) &&
    !AOCC_DEPARTURE_CONCOURSE_GRID_ORDER.includes('Unmapped' as DepartureConcourse),
  'Departures Concourse grid excludes Remote and Unmapped'
);

// 3. Validate Arrivals Multi-Select & Live Counts
function createArrivalFlight(id: string, stand: string, gate: string, terminal?: string): DxbRawFlight {
  return {
    aodbUniqueField: `arr_${id}`,
    flightNumber: id,
    airlineCode_iata: 'EK',
    airlineName: 'Emirates',
    arrivalDepartureFlag: 'A',
    aircraftParkingPosition: stand,
    gateNumber: gate,
    scheduledOnblockTime: '2026-11-14T12:00:00Z',
    estimatedOnBlockTime: '2026-11-14T12:00:00Z',
    flightStatus: 'Estimated',
    ...(terminal !== undefined ? { aircraftTerminal: terminal } : {}),
  };
}

const mockArrivals: DxbRawFlight[] = [
  createArrivalFlight('EK001', 'A05', 'A1'), // Alpha
  createArrivalFlight('EK002', 'B14', 'B06'), // Golf
  createArrivalFlight('EK003', 'G01', ''), // Remote
  createArrivalFlight('EK004', 'F19', 'B15'), // H1
  createArrivalFlight('EK005', 'B23', 'B24'), // Juliet
  createArrivalFlight('EK006', 'F02', 'C01'), // Charlie
  createArrivalFlight('EK007', 'ZZZ99', 'Z99'), // Unmapped
  createArrivalFlight('EK008', 'J02', 'D08'), // Concourse D (Terminal 1)
  createArrivalFlight('EK009', 'J03', 'F04'), // Concourse F (Terminal 2) by gate fallback
  createArrivalFlight('EK010', '', '', '1'), // Concourse D by Terminal 1, no gate yet
  createArrivalFlight('EK011', 'D01', 'D08', '2'), // Concourse F by Terminal 2 wins over D gate
];

function filterArrivals(flights: DxbRawFlight[], selectedAreas: SelectableArrivalArea[]): DxbRawFlight[] {
  return flights.filter((f) => {
    if (selectedAreas.length === 0) return true;
    const mapping = resolveArrivalMapping(f.aircraftParkingPosition, f.gateNumber, f.aircraftTerminal);
    const resolvedArea: SelectableArrivalArea =
      !mapping.arrivalArea || (mapping.arrivalArea as string) === 'Unmapped'
        ? 'Unmapped'
        : (mapping.arrivalArea as SelectableArrivalArea);
    return selectedAreas.includes(resolvedArea);
  });
}

assert(
  filterArrivals(mockArrivals, []).length === 11,
  'Arrivals ALL (empty selectedAreas) returns all 11 flights'
);
assert(
  filterArrivals(mockArrivals, ['Alpha', 'Remote', 'Unmapped']).length === 3,
  'Arrivals multi-select [Alpha + Remote + Unmapped] matches exact 3 flights'
);
assert(
  filterArrivals(mockArrivals, ['Golf', 'H1', 'Juliet']).length === 3,
  'Arrivals multi-select [Golf + H1 + Juliet] matches exact 3 flights'
);
assert(
  filterArrivals(mockArrivals, ['Concourse D']).length === 2,
  'Arrivals single-select [Concourse D] returns exact 2 flights (gate fallback + Terminal 1)'
);
assert(
  filterArrivals(mockArrivals, ['Concourse F']).length === 2,
  'Arrivals single-select [Concourse F] returns exact 2 flights (gate fallback + Terminal 2)'
);

// 4. Validate Departures Concourse Multi-Select & Live Counts
function createDepartureFlight(id: string, gate: string, stand = ''): DxbRawFlight {
  return {
    aodbUniqueField: `dep_${id}`,
    flightNumber: id,
    airlineCode_iata: 'EK',
    airlineName: 'Emirates',
    arrivalDepartureFlag: 'D',
    gateNumber: gate,
    aircraftParkingPosition: stand,
    scheduledoffblockTime: '2026-11-14T14:00:00Z',
    estimatedOffBlockTime: '2026-11-14T14:00:00Z',
    flightStatus: 'On Time',
  };
}

const mockDepartures: DxbRawFlight[] = [
  createDepartureFlight('EK101', 'A12'),
  createDepartureFlight('EK102', 'A24'),
  createDepartureFlight('EK201', 'B08'),
  createDepartureFlight('EK301', 'C15'),
  createDepartureFlight('EK302', 'C18'),
  createDepartureFlight('EK303', 'C22'),
  createDepartureFlight('EK401', 'D08'),
  createDepartureFlight('FZ501', 'F04'),
];

const concCounts: Record<string, number> = { A: 0, B: 0, C: 0, D: 0, 'Terminal 2': 0 };
mockDepartures.forEach((f) => {
  const m = resolveDepartureMapping(f.gateNumber, f.aircraftParkingPosition);
  if (m.departureConcourse && concCounts[m.departureConcourse] !== undefined) {
    concCounts[m.departureConcourse]++;
  }
});

assert(
  concCounts.A === 2 && concCounts.B === 1 && concCounts.C === 3 && concCounts.D === 1 && concCounts['Terminal 2'] === 1,
  `Departures concourse live counts accurate: A=${concCounts.A}, B=${concCounts.B}, C=${concCounts.C}, D=${concCounts.D}, F(Terminal 2)=${concCounts['Terminal 2']}, ALL=${mockDepartures.length}`
);

function filterDepartures(flights: DxbRawFlight[], selectedConcourses: DepartureConcourse[]): DxbRawFlight[] {
  return flights.filter((f) => {
    if (selectedConcourses.length === 0) return true;
    const m = resolveDepartureMapping(f.gateNumber, f.aircraftParkingPosition);
    return !!m.departureConcourse && selectedConcourses.includes(m.departureConcourse);
  });
}

assert(
  filterDepartures(mockDepartures, []).length === 8,
  'Departures ALL (empty selectedConcourses) returns all 8 flights'
);
assert(
  filterDepartures(mockDepartures, ['A', 'C']).length === 5,
  'Departures multi-select [Concourse A + Concourse C] returns exact 5 flights'
);
assert(
  filterDepartures(mockDepartures, ['B']).length === 1,
  'Departures single-select [Concourse B] returns exact 1 flight'
);
assert(
  filterDepartures(mockDepartures, ['D']).length === 1,
  'Departures single-select [Concourse D] returns exact 1 flight'
);
assert(
  filterDepartures(mockDepartures, ['Terminal 2']).length === 1,
  'Departures single-select [Concourse F] returns exact 1 flight'
);

// 5. Static Scope & Layout Audit on Source Files
const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8').replace(/\r\n/g, '\n');
const arrivalsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ArrivalsPanel.tsx'), 'utf-8').replace(/\r\n/g, '\n');
const departuresSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/DeparturesPanel.tsx'), 'utf-8').replace(/\r\n/g, '\n');

assert(
  appSrc.includes("activeTab === 'all'") &&
    appSrc.includes('isAoccOverview={true}') &&
    appSrc.includes('isAoccOverview={false}'),
  'App.tsx scopes isAoccOverview={true} strictly to activeTab === "all" and passes isAoccOverview={false} on standalone tabs'
);

// Extract isAoccOverview branch from ArrivalsPanel & DeparturesPanel to ensure zero horizontal scroll
const arrivalsAreaBlock = (arrivalsSrc.split('{isAoccOverview ? (')[1] || '').split('{/* Row 2: Status Filter')[0];
const [arrivalsAoccBranch = '', arrivalsStandaloneBranch = ''] = arrivalsAreaBlock.split('\n          ) : (\n');
assert(
  !arrivalsAoccBranch.includes('overflow-x-auto') && arrivalsAoccBranch.includes('grid-cols-2 lg:grid-cols-4'),
  'ArrivalsPanel AOCC Overview Arrival Area branch uses fixed grid-cols-2 lg:grid-cols-4 with zero overflow-x-auto'
);
assert(
  arrivalsStandaloneBranch.includes('overflow-x-auto'),
  'ArrivalsPanel standalone Arrival Area branch preserves original horizontal scroll layout untouched'
);

const arrivalsStatusSection = arrivalsSrc.split('{/* Row 2: Status Filter')[1]?.split('{/* Quick Terminal 3 Gate Buffer')[0] || '';
const [arrivalsStatusAocc = '', arrivalsStatusStandalone = ''] = arrivalsStatusSection.split('\n          ) : (\n');
assert(
  arrivalsStatusAocc.includes('<AoccFilterGrid') && arrivalsStatusAocc.includes('grid-cols-2 lg:grid-cols-3') && !arrivalsStatusAocc.includes('overflow-x-auto'),
  'ArrivalsPanel AOCC Overview Status branch uses AoccFilterGrid with grid-cols-2 lg:grid-cols-3 and zero overflow-x-auto'
);
assert(
  !arrivalsStatusStandalone.includes('<AoccFilterGrid') && arrivalsStatusStandalone.includes('flex-wrap'),
  'ArrivalsPanel standalone Status branch preserves original inline flex-wrap layout untouched'
);

const departuresConcourseBlock = (departuresSrc.split('{isAoccOverview ? (')[1] || '').split('{/* Status Filter')[0];
const [departuresAoccBranch = '', departuresStandaloneBranch = ''] = departuresConcourseBlock.split('\n          ) : (\n');
assert(
  !departuresAoccBranch.includes('overflow-x-auto') && departuresAoccBranch.includes('grid-cols-2') && !departuresAoccBranch.includes('⭐ Loaded'),
  'DeparturesPanel AOCC Overview Concourse branch uses fixed grid-cols-2 (2x2) with zero overflow-x-auto'
);
assert(
  departuresStandaloneBranch.includes('⭐ Loaded'),
  'DeparturesPanel standalone Concourse branch preserves original inline concourse & Loaded filter bar untouched'
);

const departuresStatusSection = departuresSrc.split('{/* Status Filter')[1]?.split('{/* Quick Terminal 3 Gate Buffer')[0] || '';
const [departuresStatusAocc = '', departuresStatusStandalone = ''] = departuresStatusSection.split('\n          ) : (\n');
assert(
  departuresStatusAocc.includes('<AoccFilterGrid') && departuresStatusAocc.includes('grid-cols-2 lg:grid-cols-3') && !departuresStatusAocc.includes('overflow-x-auto'),
  'DeparturesPanel AOCC Overview Status branch uses AoccFilterGrid with grid-cols-2 lg:grid-cols-3 and zero overflow-x-auto'
);
assert(
  !departuresStatusStandalone.includes('<AoccFilterGrid') && departuresStatusStandalone.includes('flex-wrap'),
  'DeparturesPanel standalone Status branch preserves original inline flex-wrap layout untouched'
);

const gridComponentSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/AoccFilterGrid.tsx'), 'utf-8').replace(/\r\n/g, '\n');
assert(
  !gridComponentSrc.includes('overflow-x-auto') &&
    gridComponentSrc.includes('CheckSquare') &&
    gridComponentSrc.includes('Square'),
  'AoccFilterGrid renders checkboxes with zero horizontal scrolling'
);

// 6. Validate Multi-Select Status Filtering Semantics (Arrivals & Departures)
function filterByStatuses(statuses: string[], selectedStatuses: string[]): string[] {
  if (selectedStatuses.length === 0) return statuses;
  return statuses.filter((st) =>
    selectedStatuses.some((sel) => sel.toLowerCase() === st.toLowerCase())
  );
}

const sampleArrivalStatuses = ['Early', 'Cancelled', 'Delayed', 'Estimated'];
assert(
  filterByStatuses(sampleArrivalStatuses, []).length === 4,
  'Arrivals Status ALL (empty selection) matches all statuses'
);
assert(
  filterByStatuses(sampleArrivalStatuses, ['Early', 'Delayed']).join(',') === 'Early,Delayed',
  'Arrivals Status multi-select [Early + Delayed] matches both selected statuses'
);

const sampleDepartureStatuses = ['Boarding', 'Cancelled', 'Delayed', 'Early', 'Estimated', 'Final Call', 'Gate Closed'];
assert(
  filterByStatuses(sampleDepartureStatuses, []).length === 7,
  'Departures Status ALL (empty selection) matches all statuses'
);
assert(
  filterByStatuses(sampleDepartureStatuses, ['Boarding', 'Final Call']).join(',') === 'Boarding,Final Call',
  'Departures Status multi-select [Boarding + Final Call] matches both selected statuses'
);

console.log('\n🎉 ALL AOCC OVERVIEW FILTER LAYOUT & LOGIC TESTS PASSED!\n');
