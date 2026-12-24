/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Strict TODAY-only Dubai calendar tests for Current Shift filtering and Global Flight Search.
 */

import fs from 'fs';
import path from 'path';
import { DxbRawFlight, ShiftType } from '../types/flight';
import {
  filterByShift,
  filterFlightsToDxbToday,
  getCurrentDxbShift,
  getDxbCalendarDayWindow,
  getFlightDxbShiftType,
  getFlightScheduledDxbMs,
  isFlightOutsideSelectedShift,
  isFlightScheduledOnDxbToday,
  searchFlights,
} from '../utils/flightUtils';

let passed = 0;
let failed = 0;

function assert(condition: boolean, name: string, detail = '') {
  if (condition) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.error(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function flight(overrides: Partial<DxbRawFlight> & Record<string, any>): DxbRawFlight {
  return {
    aodbUniqueField: `TEST-${Math.random().toString(36).slice(2)}`,
    flightNumber: 'EK 500',
    airlineCode_iata: 'EK',
    airlineName: 'Emirates',
    arrivalDepartureFlag: 'D',
    aircraftTerminal: '3',
    gateNumber: 'B15',
    aircraftParkingPosition: 'B20',
    flightStatus: 'Estimated',
    destination_iata: 'DXB',
    destinationName: 'Dubai',
    origin_iata: 'DXB',
    originName: 'Dubai',
    ...overrides,
  };
}

const REF_1000 = new Date('2026-12-21T10:00:00+04:00');
const REF_0200 = new Date('2026-12-21T02:00:00+04:00');
const REF_1900 = new Date('2026-12-21T19:00:00+04:00');

console.log('\n=== STRICT DUBAI TODAY: SHIFT FILTERING & GLOBAL SEARCH ===\n');

// 1. Calendar-day window boundaries
{
  const window = getDxbCalendarDayWindow(REF_1000);
  assert(
    window.dateKey === '2026-12-21' &&
      window.startMs === Date.parse('2026-12-21T00:00:00+04:00') &&
      window.endMs === Date.parse('2026-12-22T00:00:00+04:00'),
    'Today window is 00:00:00 GST today to before 00:00:00 GST tomorrow',
    JSON.stringify(window)
  );
  assert(
    !isFlightScheduledOnDxbToday(flight({ scheduledoffblockTime: '2026-12-20T23:59:59+04:00' }), REF_1000) &&
      isFlightScheduledOnDxbToday(flight({ scheduledoffblockTime: '2026-12-21T00:00:00+04:00' }), REF_1000) &&
      isFlightScheduledOnDxbToday(flight({ scheduledoffblockTime: '2026-12-21T23:59:59+04:00' }), REF_1000) &&
      !isFlightScheduledOnDxbToday(flight({ scheduledoffblockTime: '2026-12-22T00:00:00+04:00' }), REF_1000),
    'Calendar-day check includes today 00:00..23:59:59 and excludes yesterday/tomorrow edges'
  );
}

// 2. Morning Shift strict today
{
  const morning = flight({ flightNumber: 'EK 500', scheduledoffblockTime: '2026-12-21T10:30:00+04:00' });
  const night = flight({ flightNumber: 'EK 501', scheduledoffblockTime: '2026-12-21T19:30:00+04:00' });
  const yesterday = flight({ flightNumber: 'EK 502', scheduledoffblockTime: '2026-12-20T19:00:00+04:00' });
  const tomorrow = flight({ flightNumber: 'EK 503', scheduledoffblockTime: '2026-12-22T06:00:00+04:00' });
  const result = filterByShift([morning, night, yesterday, tomorrow], 'CURRENT', REF_1000);
  assert(
    getCurrentDxbShift(REF_1000) === 'MORNING' &&
      result.length === 1 &&
      result[0].flightNumber === 'EK 500',
    'At 10:00 GST Morning Shift shows only today 05:00-17:00 flights'
  );
}

// 3. Manual Night Shift strict today (evening and post-midnight)
{
  const todayEarly = flight({ flightNumber: 'EK 0200', scheduledoffblockTime: '2026-12-21T02:00:00+04:00' });
  const todayLate = flight({ flightNumber: 'EK 2300', scheduledoffblockTime: '2026-12-21T23:00:00+04:00' });
  const yesterdayEvening = flight({ flightNumber: 'EK 2100-Y', scheduledoffblockTime: '2026-12-20T21:00:00+04:00' });
  const tomorrowEarly = flight({ flightNumber: 'EK 0100-T', scheduledoffblockTime: '2026-12-22T01:00:00+04:00' });

  const postMidnight = filterByShift([todayEarly, todayLate, yesterdayEvening, tomorrowEarly], 'CURRENT', REF_0200);
  assert(
    getCurrentDxbShift(REF_0200) === 'NIGHT' &&
      postMidnight.length === 1 &&
      postMidnight[0].flightNumber === 'EK 0200',
    'At 02:00 GST Night Shift shows only today 00:00 to before 05:00, not yesterday evening'
  );

  const evening = filterByShift([todayEarly, todayLate, yesterdayEvening, tomorrowEarly], 'CURRENT', REF_1900);
  assert(
    getCurrentDxbShift(REF_1900) === 'NIGHT' &&
      evening.length === 1 &&
      evening[0].flightNumber === 'EK 2300',
    'At 19:00 GST Night Shift shows only today 17:00 to midnight, not tomorrow early'
  );

  const manualNight = filterByShift(
    [
      flight({ flightNumber: 'EK 1659', scheduledoffblockTime: '2026-12-21T16:59:00+04:00' }),
      flight({ flightNumber: 'EK 1700', scheduledoffblockTime: '2026-12-21T17:00:00+04:00' }),
      flight({ flightNumber: 'EK 2359', scheduledoffblockTime: '2026-12-21T23:59:00+04:00' }),
      flight({ flightNumber: 'EK 0000-NEXT', scheduledoffblockTime: '2026-12-22T00:00:00+04:00' }),
      flight({ flightNumber: 'EK 0459-NEXT', scheduledoffblockTime: '2026-12-22T04:59:00+04:00' }),
    ],
    'NIGHT',
    REF_1000
  );
  const nums = manualNight.map((f) => f.flightNumber);
  assert(
    nums.length === 2 && nums.includes('EK 1700') && nums.includes('EK 2359') && !nums.includes('EK 0000-NEXT') && !nums.includes('EK 0459-NEXT'),
    'Manual Night at 10:00 GST shows today 17:00-23:59 and excludes tomorrow 00:00-04:59',
    nums.join(',')
  );
}

// 4. All Shifts strict today
{
  const result = filterByShift(
    [
      flight({ flightNumber: 'EK 0000', scheduledoffblockTime: '2026-12-21T00:00:00+04:00' }),
      flight({ flightNumber: 'EK 1200', scheduledoffblockTime: '2026-12-21T12:00:00+04:00' }),
      flight({ flightNumber: 'EK 2359', scheduledoffblockTime: '2026-12-21T23:59:00+04:00' }),
      flight({ flightNumber: 'EK 2359-Y', scheduledoffblockTime: '2026-12-20T23:59:00+04:00' }),
      flight({ flightNumber: 'EK 0000-T', scheduledoffblockTime: '2026-12-22T00:00:00+04:00' }),
    ],
    'ALL',
    REF_1000
  );
  assert(
    result.length === 3 && result.every((f) => isFlightScheduledOnDxbToday(f, REF_1000)),
    'All Shifts still enforces the mandatory TODAY-only restriction'
  );
}

// 5. Boundary times: 00:00, 04:59, 05:00, 16:59, 17:00, 23:59
{
  const at = (hhmm: string) => new Date(`2026-12-21T${hhmm}:00+04:00`);
  const cases: Array<{ label: string; time: string; shift: 'MORNING' | 'NIGHT'; included: string[] }> = [
    { label: '00:00', time: '00:00', shift: 'NIGHT', included: ['00:00', '04:59'] },
    { label: '04:59', time: '04:59', shift: 'NIGHT', included: ['00:00', '04:59'] },
    { label: '05:00', time: '05:00', shift: 'MORNING', included: ['05:00', '16:59'] },
    { label: '16:59', time: '16:59', shift: 'MORNING', included: ['05:00', '16:59'] },
    { label: '17:00', time: '17:00', shift: 'NIGHT', included: ['17:00', '23:59'] },
    { label: '23:59', time: '23:59', shift: 'NIGHT', included: ['17:00', '23:59'] },
  ];
  const allTimes = ['00:00', '04:59', '05:00', '16:59', '17:00', '23:59'];
  let allOk = true;
  const failures: string[] = [];
  for (const c of cases) {
    const ref = at(c.time);
    const fixtures = [
      flight({ flightNumber: 'YESTERDAY-2359', scheduledoffblockTime: '2026-12-20T23:59:00+04:00' }),
      ...allTimes.map((t) => flight({ flightNumber: `TODAY-${t}`, scheduledoffblockTime: `2026-12-21T${t}:00+04:00` })),
      flight({ flightNumber: 'TOMORROW-0000', scheduledoffblockTime: '2026-12-22T00:00:00+04:00' }),
      flight({ flightNumber: 'TOMORROW-0459', scheduledoffblockTime: '2026-12-22T04:59:00+04:00' }),
    ];
    const result = filterByShift(fixtures, 'CURRENT', ref).map((f) => f.flightNumber);
    const expected = c.included.map((t) => `TODAY-${t}`);
    const ok =
      getCurrentDxbShift(ref) === c.shift &&
      result.length === expected.length &&
      expected.every((n) => result.includes(n));
    if (!ok) {
      allOk = false;
      failures.push(`${c.label}: expected ${expected.join(',')} got ${result.join(',')}`);
    }
  }
  assert(allOk, 'Boundary times 00:00, 04:59, 05:00, 16:59, 17:00, 23:59 switch and filter correctly', failures.join(' | '));
}

// 6. Automatic shift switching at 05:00 and 17:00
{
  assert(
    getCurrentDxbShift(new Date('2026-12-21T04:59:59+04:00')) === 'NIGHT' &&
      getCurrentDxbShift(new Date('2026-12-21T05:00:00+04:00')) === 'MORNING' &&
      getCurrentDxbShift(new Date('2026-12-21T16:59:59+04:00')) === 'MORNING' &&
      getCurrentDxbShift(new Date('2026-12-21T17:00:00+04:00')) === 'NIGHT',
    'Auto shift switches at 05:00 GST (Night→Morning) and 17:00 GST (Morning→Night)'
  );
}

// 7. Search dataset: strict today, ignores all display filters, deduplicates
{
  const todayNight = flight({
    aodbUniqueField: 'A1',
    flightNumber: 'EK 500',
    airlineName: 'Emirates',
    aircraftTerminal: '3',
    gateNumber: 'B15',
    aircraftParkingPosition: 'B20',
    destination_iata: 'BKK',
    destinationName: 'Bangkok',
    scheduledoffblockTime: '2026-12-21T19:30:00+04:00',
    estimatedOffBlockTime: '2026-12-21T19:45:00+04:00',
    flightStatus: 'Delayed',
  });
  const todayCompleted = flight({
    aodbUniqueField: 'A2',
    flightNumber: 'EK 201',
    arrivalDepartureFlag: 'A',
    aircraftTerminal: '3',
    gateNumber: 'B06',
    aircraftParkingPosition: 'B14',
    origin_iata: 'JFK',
    originName: 'New York',
    scheduledOnblockTime: '2026-12-21T08:00:00+04:00',
    actualOnBlockTime: '2026-12-21T08:05:00+04:00',
    flightStatus: 'Arrived',
  });
  const todayOtherAirlineT2 = flight({
    aodbUniqueField: 'A3',
    flightNumber: 'FZ 500',
    airlineCode_iata: 'FZ',
    airlineName: 'flydubai',
    aircraftTerminal: '2',
    gateNumber: 'F9',
    aircraftParkingPosition: 'E12',
    destination_iata: 'TBS',
    destinationName: 'Tbilisi',
    scheduledoffblockTime: '2026-12-21T12:00:00+04:00',
  });
  const todaySeparateDateTime = flight({
    aodbUniqueField: 'A4',
    flightNumber: 'EK 600',
    scheduledoffblockTime: undefined,
    date: '21 Dec',
    time: '23:55',
    destination_iata: 'LHR',
    destinationName: 'London',
  });
  const yesterday = flight({
    aodbUniqueField: 'Y1',
    flightNumber: 'EK 500',
    scheduledoffblockTime: '2026-12-20T22:00:00+04:00',
  });
  const tomorrow = flight({
    aodbUniqueField: 'T1',
    flightNumber: 'EK 500',
    scheduledoffblockTime: '2026-12-22T01:00:00+04:00',
  });
  const duplicate = { ...todayCompleted };
  const withinPrev24h = flight({
    aodbUniqueField: 'P24',
    flightNumber: 'EK 500',
    scheduledoffblockTime: '2026-12-20T20:00:00+04:00',
  });
  const withinNext24h = flight({
    aodbUniqueField: 'N24',
    flightNumber: 'EK 500',
    scheduledoffblockTime: '2026-12-22T08:00:00+04:00',
  });

  const dataset = [
    todayNight,
    todayCompleted,
    duplicate,
    todayOtherAirlineT2,
    todaySeparateDateTime,
    yesterday,
    tomorrow,
    withinPrev24h,
    withinNext24h,
  ];

  const ek500 = searchFlights(dataset, 'EK500', REF_1000.getTime());
  assert(
    ek500.length === 1 && ek500[0] === todayNight,
    'Search EK500 finds today night flight and excludes yesterday, tomorrow and ±24h records'
  );
  assert(
    searchFlights(dataset, 'EK 501', REF_1000.getTime()).length === 0,
    'Unknown flight returns no results (Flight Not Found)'
  );
  const ek201 = searchFlights(dataset, 'EK 201', REF_1000.getTime());
  assert(
    ek201.length === 1 && ek201[0] === todayCompleted,
    'Completed today flight is found and duplicate record is prevented'
  );
  const fz500 = searchFlights(dataset, 'FZ500', REF_1000.getTime());
  assert(
    fz500.length === 1 && fz500[0] === todayOtherAirlineT2,
    'Search finds today flight from another airline and another terminal (T2)'
  );
  const ekOnly = searchFlights(dataset, 'EK', REF_1000.getTime());
  assert(
    ekOnly.length === 3 && ekOnly.every((f) => !f.flightNumber.startsWith('FZ')),
    'EK and FZ remain separate in flight-number search'
  );
  const separate = searchFlights(dataset, 'EK600', REF_1000.getTime());
  assert(
    separate.length === 1 && separate[0] === todaySeparateDateTime,
    'Search parses today flight with separate date and time fields'
  );
  assert(
    filterFlightsToDxbToday(dataset, REF_1000).every((f) => f.aodbUniqueField !== 'Y1' && f.aodbUniqueField !== 'T1' && f.aodbUniqueField !== 'P24' && f.aodbUniqueField !== 'N24'),
    'Today dataset excludes yesterday, tomorrow, and previous/next 24-hour records'
  );

  // Live update: gate change is reflected by re-running search on updated authorized feed
  const updatedFeed = dataset.map((f) => (f.aodbUniqueField === 'A1' ? { ...f, gateNumber: 'B24' } : f));
  const afterGateUpdate = searchFlights(updatedFeed, 'EK500', REF_1000.getTime());
  assert(
    afterGateUpdate.length === 1 && afterGateUpdate[0].gateNumber === 'B24',
    'Search results reflect live authorized feed gate update (B15 → B24) without changing query'
  );

  // Outside selected shift indicator
  assert(
    isFlightOutsideSelectedShift(todayNight, 'MORNING', REF_1000) &&
      isFlightOutsideSelectedShift(todayNight, 'CURRENT', REF_1000) &&
      !isFlightOutsideSelectedShift(todayNight, 'NIGHT', REF_1000) &&
      !isFlightOutsideSelectedShift(todayNight, 'ALL', REF_1000),
    'Outside Current Shift indicator is true only when today flight shift differs from selected/live shift'
  );
  assert(
    getFlightDxbShiftType(todayNight, REF_1000) === 'NIGHT' &&
      getFlightDxbShiftType(todayCompleted, REF_1000) === 'MORNING',
    'Search result shift classification uses today STA/STD Dubai local time'
  );
  assert(
    todayNight.arrivalDepartureFlag === 'D' &&
      todayCompleted.arrivalDepartureFlag === 'A' &&
      todayOtherAirlineT2.aircraftTerminal === '2',
    'Search fixtures cover Arrival/Departure, other terminal, other airline and completed flight'
  );
  assert(
    getFlightScheduledDxbMs(todayNight, REF_1000) !== null,
    'Scheduled timestamp is available for operational date display'
  );
}

// 8. Midnight GST date switch removes yesterday from active search results
{
  const beforeMidnight = new Date('2026-12-21T23:59:00+04:00');
  const atMidnight = new Date('2026-12-22T00:00:00+04:00');
  const day21 = flight({ aodbUniqueField: 'D21', flightNumber: 'EK 500', scheduledoffblockTime: '2026-12-21T23:00:00+04:00' });
  const day22 = flight({ aodbUniqueField: 'D22', flightNumber: 'EK 500', scheduledoffblockTime: '2026-12-22T00:30:00+04:00' });

  const pre = searchFlights([day21, day22], 'EK500', beforeMidnight.getTime());
  const post = searchFlights([day21, day22], 'EK500', atMidnight.getTime());
  assert(
    pre.length === 1 && pre[0].aodbUniqueField === 'D21' &&
      post.length === 1 && post[0].aodbUniqueField === 'D22' &&
      getDxbCalendarDayWindow(beforeMidnight).dateKey === '2026-12-21' &&
      getDxbCalendarDayWindow(atMidnight).dateKey === '2026-12-22',
    'At midnight GST search switches to the new Dubai date and removes yesterday records'
  );
}

// 9. Existing search bar and feed UI stay in place while search bypasses local panel filters
{
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8').replace(/\r\n/g, '\n');
  const arrivalsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ArrivalsPanel.tsx'), 'utf-8').replace(/\r\n/g, '\n');
  const departuresSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/DeparturesPanel.tsx'), 'utf-8').replace(/\r\n/g, '\n');
  const componentExists = fs.existsSync(path.resolve(process.cwd(), 'src/components/GlobalFlightSearchResults.tsx'));
  assert(
    !componentExists &&
      !appSrc.includes('GlobalFlightSearchResults') &&
      appSrc.includes('if (isSearching) {\n      return sortFlightsByCountdown(searchResults);\n    }') &&
      appSrc.includes('isGlobalSearchActive={isSearching}'),
    'App keeps the existing search bar and feed panels and feeds today-only search results into them'
  );
  assert(
    arrivalsSrc.includes('isGlobalSearchActive') &&
      departuresSrc.includes('isGlobalSearchActive') &&
      arrivalsSrc.includes('OUTSIDE CURRENT SHIFT') &&
      departuresSrc.includes('OUTSIDE CURRENT SHIFT') &&
      arrivalsSrc.includes('if (isGlobalSearchActive) return activeFlights;') &&
      departuresSrc.includes('if (isGlobalSearchActive) return activeFlights;'),
    'Existing feed panels show search results without local area, concourse, status, or completion restrictions'
  );
  const filterBarSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/FilterBar.tsx'), 'utf-8').replace(/\r\n/g, '\n');
  assert(
    !filterBarSrc.includes('setTimeout') &&
      filterBarSrc.includes('onKeyDown={handleSearchKeyDown}') &&
      filterBarSrc.includes('role="listbox"') &&
      filterBarSrc.includes('onClick={() => commitSearch(') &&
      filterBarSrc.includes("setLocalQuery('')") &&
      appSrc.includes('Clear Search') &&
      appSrc.includes('suggestionFlights={searchSuggestionFlights}'),
    'Typing shows today-only suggestions without running search; Enter or click commits and clears the input'
  );
}

console.log(`\n=== RESULT: ${passed} passed, ${failed} failed ===\n`);
if (failed > 0) process.exit(1);
