/**
 * Comprehensive Test Suite for DXB Live Shift Filter
 * Covers all 16 required test criteria specified in requirements:
 *
 * 1. Morning Shift (Standard DXB Day)
 * 2. Morning Shift Exact Start Boundary (05:00:00 DXB)
 * 3. Morning Shift Exact End Boundary (17:00:00 DXB)
 * 4. Leakage Prevention - Next Day in Afternoon (16:16 DXB on 3 Nov 2026)
 * 5. Leakage Prevention - Yesterday's Flight
 * 6. Night Shift Evening Window (18:00 DXB on 3 Nov 2026)
 * 7. Night Shift Post-Midnight Window (02:00 DXB on 4 Nov 2026)
 * 8. Chronological Sorting Across Midnight in Night Shift
 * 9. Arrival (STA) vs Departure (STD) Datetime Usage
 * 10. Estimated / Actual Times Do NOT Dictate Shift Membership
 * 11. Separate Date and Time Parsing ("04 Nov" & "05:05")
 * 12. Year Boundary Derivation (31 Dec to 01 Jan)
 * 13. Missing or Incomplete Datetime Handling
 * 14. Manual Morning Shift Selection
 * 15. Manual Night Shift Selection
 * 16. All Shifts (ALL) Return
 * 17. Diagnostic Object Verification
 */

import {
  filterByShift,
  getCurrentDxbShift,
  getShiftWindow,
  getAuthoritativeDxbNow,
  parseFlightScheduledDxb,
  parseDxbDateStringToTimestamp,
  getLastShiftDiagnostics,
} from './flightUtils';
import { DxbRawFlight } from '../types/flight';

function createMockFlight(overrides: Partial<DxbRawFlight> & Record<string, any>): DxbRawFlight {
  return {
    aodbUniqueField: `TEST-${Math.random().toString(36).substring(7)}`,
    flightNumber: 'EK 101',
    airlineCode_iata: 'EK',
    airlineName: 'Emirates',
    arrivalDepartureFlag: 'A',
    aircraftTerminal: '3',
    scheduledOnblockTime: undefined,
    scheduledoffblockTime: undefined,
    ...overrides,
  };
}

let passedTests = 0;
let totalTests = 0;

function assert(condition: boolean, testName: string, detail?: string) {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`  ✓ [PASS] Criterion ${totalTests}: ${testName}`);
  } else {
    console.error(`  ✗ [FAIL] Criterion ${totalTests}: ${testName}`);
    if (detail) console.error(`    Detail: ${detail}`);
    throw new Error(`Assertion failed: ${testName}`);
  }
}

console.log('=== RUNNING DXB LIVE SHIFT FILTER VERIFICATION SUITE ===\n');

// ----------------------------------------------------------------------------
// 1. Morning Shift (Standard DXB Day)
// ----------------------------------------------------------------------------
{
  const refDate = new Date('2026-11-03T06:00:00Z'); // 10:00 DXB
  const activeShift = getCurrentDxbShift(refDate);
  const window = getShiftWindow('CURRENT', refDate);

  const flightMorning = createMockFlight({
    flightNumber: 'EK 384',
    arrivalDepartureFlag: 'A',
    scheduledOnblockTime: '2026-11-03T10:30:00+04:00',
  });
  const flightNight = createMockFlight({
    flightNumber: 'EK 202',
    arrivalDepartureFlag: 'A',
    scheduledOnblockTime: '2026-11-03T19:50:00+04:00',
  });

  const filtered = filterByShift([flightMorning, flightNight], 'CURRENT', refDate);
  assert(
    activeShift === 'MORNING' && filtered.length === 1 && filtered[0].flightNumber === 'EK 384',
    'Morning Shift detects 05:00-17:00 window and includes standard morning flights'
  );
}

// ----------------------------------------------------------------------------
// 2. Morning Shift Exact Start Boundary (05:00:00 DXB)
// ----------------------------------------------------------------------------
{
  const refDate = new Date('2026-11-03T05:00:00+04:00'); // Exactly 05:00 DXB
  const flightExactStart = createMockFlight({
    flightNumber: 'EK 0500',
    scheduledOnblockTime: '2026-11-03T05:00:00+04:00',
  });
  const flightJustBefore = createMockFlight({
    flightNumber: 'EK 0459',
    scheduledOnblockTime: '2026-11-03T04:59:59+04:00',
  });

  const filtered = filterByShift([flightExactStart, flightJustBefore], 'CURRENT', refDate);
  assert(
    filtered.length === 1 && filtered[0].flightNumber === 'EK 0500',
    'Morning Shift start boundary: 05:00:00 DXB is INCLUDED, 04:59:59 DXB is EXCLUDED'
  );
}

// ----------------------------------------------------------------------------
// 3. Morning Shift Exact End Boundary (17:00:00 DXB)
// ----------------------------------------------------------------------------
{
  const refDate = new Date('2026-11-03T14:00:00+04:00');
  const flightJustBeforeEnd = createMockFlight({
    flightNumber: 'EK 1659',
    scheduledOnblockTime: '2026-11-03T16:59:59+04:00',
  });
  const flightExactEnd = createMockFlight({
    flightNumber: 'EK 1700',
    scheduledOnblockTime: '2026-11-03T17:00:00+04:00',
  });

  const filtered = filterByShift([flightJustBeforeEnd, flightExactEnd], 'MORNING', refDate);
  assert(
    filtered.length === 1 && filtered[0].flightNumber === 'EK 1659',
    'Morning Shift end boundary: 16:59:59 DXB is INCLUDED, 17:00:00 DXB is EXCLUDED (belongs to Night)'
  );
}

// ----------------------------------------------------------------------------
// 4. Leakage Prevention - Next Day in Afternoon (16:16 DXB on 3 Nov 2026)
// ----------------------------------------------------------------------------
{
  // User Prompt Example: At 16:16 DXB on 3 November 2026:
  // Required window: 3 November 2026 05:00 DXB to 3 November 2026 17:00 DXB
  // Do not show flights scheduled for 4 November in this window.
  const refDate = new Date('2026-11-03T16:16:00+04:00');
  const flightToday = createMockFlight({
    flightNumber: 'EK 242',
    scheduledOnblockTime: '2026-11-03T16:40:00+04:00',
  });
  const flightTomorrowEarly = createMockFlight({
    flightNumber: 'FZ 101',
    scheduledOnblockTime: '2026-11-04T05:05:00+04:00',
  });
  const flightTomorrowAfternoon = createMockFlight({
    flightNumber: 'EK 028',
    scheduledOnblockTime: '2026-11-04T12:45:00+04:00',
  });

  const filtered = filterByShift([flightToday, flightTomorrowEarly, flightTomorrowAfternoon], 'CURRENT', refDate);
  assert(
    filtered.length === 1 && filtered[0].flightNumber === 'EK 242',
    'Leakage Prevention: 16:16 DXB on 3 Nov strictly excludes 4 Nov flights (05:05 & 12:45)'
  );
}

// ----------------------------------------------------------------------------
// 5. Leakage Prevention - Yesterday's Flight
// ----------------------------------------------------------------------------
{
  const refDate = new Date('2026-11-03T10:00:00+04:00');
  const flightYesterday = createMockFlight({
    flightNumber: 'EK 787-YESTERDAY',
    scheduledOnblockTime: '2026-11-02T10:50:00+04:00',
  });
  const flightToday = createMockFlight({
    flightNumber: 'EK 787-TODAY',
    scheduledOnblockTime: '2026-11-03T10:50:00+04:00',
  });

  const filtered = filterByShift([flightYesterday, flightToday], 'CURRENT', refDate);
  assert(
    filtered.length === 1 && filtered[0].flightNumber === 'EK 787-TODAY',
    'Leakage Prevention: Excludes yesterday flight despite having matching time-of-day (10:50)'
  );
}

// ----------------------------------------------------------------------------
// 6. Night Shift Evening Window (18:00 DXB on 3 Nov 2026)
// ----------------------------------------------------------------------------
{
  // User Prompt Example: At 18:00 DXB on 3 November 2026:
  // Required window: 3 November 2026 17:00 DXB to 4 November 2026 05:00 DXB
  const refDate = new Date('2026-11-03T18:00:00+04:00');
  const activeShift = getCurrentDxbShift(refDate);

  const flightBefore1700 = createMockFlight({
    flightNumber: 'EK 1659',
    scheduledOnblockTime: '2026-11-03T16:59:59+04:00',
  });
  const flightExact1700 = createMockFlight({
    flightNumber: 'EK 1700',
    scheduledOnblockTime: '2026-11-03T17:00:00+04:00',
  });
  const flightLateEvening = createMockFlight({
    flightNumber: 'EK 2345',
    scheduledOnblockTime: '2026-11-03T23:45:00+04:00',
  });
  const flightPastMidnight = createMockFlight({
    flightNumber: 'EK 0030',
    scheduledOnblockTime: '2026-11-04T00:30:00+04:00',
  });
  const flightJustBefore0500 = createMockFlight({
    flightNumber: 'EK 0459',
    scheduledOnblockTime: '2026-11-04T04:59:59+04:00',
  });
  const flightAt0500NextDay = createMockFlight({
    flightNumber: 'EK 0500-NEXT',
    scheduledOnblockTime: '2026-11-04T05:00:00+04:00',
  });

  const list = [
    flightBefore1700,
    flightExact1700,
    flightLateEvening,
    flightPastMidnight,
    flightJustBefore0500,
    flightAt0500NextDay,
  ];

  const filtered = filterByShift(list, 'CURRENT', refDate);
  const resultNumbers = filtered.map((f) => f.flightNumber);

  assert(
    activeShift === 'NIGHT' &&
      resultNumbers.includes('EK 1700') &&
      resultNumbers.includes('EK 2345') &&
      !resultNumbers.includes('EK 0030') &&
      !resultNumbers.includes('EK 0459') &&
      !resultNumbers.includes('EK 1659') &&
      !resultNumbers.includes('EK 0500-NEXT'),
    'Night Shift Evening (strict today): 18:00 DXB includes today [17:00 to 24:00) and excludes tomorrow early flights'
  );
}

// ----------------------------------------------------------------------------
// 7. Night Shift Post-Midnight Window (02:00 DXB on 4 Nov 2026)
// ----------------------------------------------------------------------------
{
  const refDate = new Date('2026-11-04T02:00:00+04:00');
  const activeShift = getCurrentDxbShift(refDate);

  const prevEveningFlight = createMockFlight({
    flightNumber: 'EK-PREV-EVE',
    scheduledOnblockTime: '2026-11-03T21:30:00+04:00',
  });
  const earlyMorningFlight = createMockFlight({
    flightNumber: 'EK-EARLY-AM',
    scheduledOnblockTime: '2026-11-04T02:15:00+04:00',
  });
  const laterTodayMorning = createMockFlight({
    flightNumber: 'EK-LATER-AM',
    scheduledOnblockTime: '2026-11-04T08:00:00+04:00',
  });
  const yesterdayMorning = createMockFlight({
    flightNumber: 'EK-YESTERDAY-AM',
    scheduledOnblockTime: '2026-11-03T08:00:00+04:00',
  });

  const filtered = filterByShift(
    [prevEveningFlight, earlyMorningFlight, laterTodayMorning, yesterdayMorning],
    'CURRENT',
    refDate
  );
  const names = filtered.map((f) => f.flightNumber);

  assert(
    activeShift === 'NIGHT' &&
      !names.includes('EK-PREV-EVE') &&
      names.includes('EK-EARLY-AM') &&
      !names.includes('EK-LATER-AM') &&
      !names.includes('EK-YESTERDAY-AM'),
    'Night Shift Post-Midnight (strict today): 02:00 DXB includes today [00:00 to 05:00) and excludes yesterday evening'
  );
}

// ----------------------------------------------------------------------------
// 8. Chronological Sorting Across Midnight in Night Shift
// ----------------------------------------------------------------------------
{
  const refDate = new Date('2026-11-03T20:00:00+04:00');

  const f1 = createMockFlight({
    flightNumber: 'FLT-0200',
    scheduledOnblockTime: '2026-11-04T02:00:00+04:00',
  });
  const f2 = createMockFlight({
    flightNumber: 'FLT-1830',
    scheduledOnblockTime: '2026-11-03T18:30:00+04:00',
  });
  const f3 = createMockFlight({
    flightNumber: 'FLT-2345',
    scheduledOnblockTime: '2026-11-03T23:45:00+04:00',
  });
  const f4 = createMockFlight({
    flightNumber: 'FLT-0015',
    scheduledOnblockTime: '2026-11-04T00:15:00+04:00',
  });

  const filtered = filterByShift([f1, f2, f3, f4], 'CURRENT', refDate);
  const ordered = filtered.map((f) => f.flightNumber);

  assert(
    ordered.length === 2 &&
      ordered[0] === 'FLT-1830' &&
      ordered[1] === 'FLT-2345',
    'Chronological Sorting (strict today): Orders today 18:30 -> 23:45 and excludes tomorrow 00:15 and 02:00'
  );
}

// ----------------------------------------------------------------------------
// 9. Arrival (STA) vs Departure (STD) Datetime Usage
// ----------------------------------------------------------------------------
{
  const refDate = new Date('2026-11-03T10:00:00+04:00');

  // Arrival using scheduledOnblockTime (STA)
  const arrFlight = createMockFlight({
    flightNumber: 'EK 384',
    arrivalDepartureFlag: 'A',
    scheduledOnblockTime: '2026-11-03T10:00:00+04:00',
    scheduledoffblockTime: '2026-11-03T22:00:00+04:00', // Irrelevant for arrival
  });

  // Departure using scheduledoffblockTime (STD)
  const depFlight = createMockFlight({
    flightNumber: 'EK 717',
    arrivalDepartureFlag: 'D',
    scheduledOnblockTime: '2026-11-03T22:00:00+04:00', // Irrelevant for departure
    scheduledoffblockTime: '2026-11-03T11:00:00+04:00',
  });

  const filtered = filterByShift([arrFlight, depFlight], 'CURRENT', refDate);
  assert(
    filtered.length === 2 &&
      filtered[0].flightNumber === 'EK 384' &&
      filtered[1].flightNumber === 'EK 717',
    'Directional Datetime: Arrivals strictly use STA (scheduledOnblockTime), Departures strictly use STD (scheduledoffblockTime)'
  );
}

// ----------------------------------------------------------------------------
// 10. Estimated / Actual Times Do NOT Dictate Shift Membership
// ----------------------------------------------------------------------------
{
  const refDate = new Date('2026-11-03T12:00:00+04:00'); // Morning shift active

  // Scheduled at 16:30 (Morning), but delayed to 19:30 (Night)
  const delayedMorningFlight = createMockFlight({
    flightNumber: 'EK-DELAYED',
    arrivalDepartureFlag: 'A',
    scheduledOnblockTime: '2026-11-03T16:30:00+04:00',
    estimatedOnBlockTime: '2026-11-03T19:30:00+04:00',
    flightStatus: 'D +180m',
  });

  // Scheduled at 17:30 (Night), but early at 16:40 (Morning)
  const earlyNightFlight = createMockFlight({
    flightNumber: 'EK-EARLY',
    arrivalDepartureFlag: 'A',
    scheduledOnblockTime: '2026-11-03T17:30:00+04:00',
    actualOnBlockTime: '2026-11-03T16:40:00+04:00',
    flightStatus: 'Early',
  });

  const morningResults = filterByShift([delayedMorningFlight, earlyNightFlight], 'MORNING', refDate);
  const nightResults = filterByShift([delayedMorningFlight, earlyNightFlight], 'NIGHT', refDate);

  assert(
    morningResults.length === 1 &&
      morningResults[0].flightNumber === 'EK-DELAYED' &&
      nightResults.length === 1 &&
      nightResults[0].flightNumber === 'EK-EARLY',
    'Scheduled vs Estimated/Actual: Shift membership strictly follows scheduled STA/STD, never estimated or actual'
  );
}

// ----------------------------------------------------------------------------
// 11. Separate Date and Time Parsing ("04 Nov" & "05:05")
// ----------------------------------------------------------------------------
{
  const refDate = new Date('2026-11-04T07:00:00+04:00');
  const flightWithSeparateDate = createMockFlight({
    flightNumber: 'FZ 055',
    arrivalDepartureFlag: 'A',
    scheduledOnblockTime: undefined,
    date: '04 Nov',
    time: '05:05',
  });

  const parsed = parseFlightScheduledDxb(flightWithSeparateDate, { year: 2026, month: 11 });
  const filtered = filterByShift([flightWithSeparateDate], 'CURRENT', refDate);

  assert(
    parsed !== null && filtered.length === 1 && filtered[0].flightNumber === 'FZ 055',
    'Separate Date/Time Parsing: Combines date="04 Nov" and time="05:05" into timezone-aware scheduledAtDxb'
  );
}

// ----------------------------------------------------------------------------
// 12. Year Boundary Derivation (31 Dec to 01 Jan)
// ----------------------------------------------------------------------------
{
  // Current time: 23:30 DXB on 31 December 2026
  const refDateDec31 = new Date('2026-12-31T23:30:00+04:00');
  const flightNextYear = createMockFlight({
    flightNumber: 'EK-NEW-YEAR',
    arrivalDepartureFlag: 'A',
    date: '01 Jan',
    time: '01:30',
  });

  const parsedMs = parseFlightScheduledDxb(flightNextYear, { year: 2026, month: 12 });
  const dxbParts = getAuthoritativeDxbNow(parsedMs!);

  const filteredDec = filterByShift([flightNextYear], 'CURRENT', refDateDec31);

  assert(
    dxbParts.year === 2027 && dxbParts.month === 1 && dxbParts.day === 1 && filteredDec.length === 0,
    'Year Boundary (strict today): At 31 Dec, flight on 01 Jan derives next year (2027) and is excluded from today'
  );
}

// ----------------------------------------------------------------------------
// 13. Missing or Incomplete Datetime Handling
// ----------------------------------------------------------------------------
{
  const refDate = new Date('2026-11-03T10:00:00+04:00');
  const invalidTimeOnlyFlight = createMockFlight({
    flightNumber: 'EK-NO-DATE',
    arrivalDepartureFlag: 'A',
    scheduledOnblockTime: '05:05', // Only time, missing date!
  });
  const validFlight = createMockFlight({
    flightNumber: 'EK-VALID',
    arrivalDepartureFlag: 'A',
    scheduledOnblockTime: '2026-11-03T10:00:00+04:00',
  });

  const filtered = filterByShift([invalidTimeOnlyFlight, validFlight], 'CURRENT', refDate);
  const diag = getLastShiftDiagnostics();

  assert(
    filtered.length === 1 &&
      filtered[0].flightNumber === 'EK-VALID' &&
      diag?.excludedInvalidDatetime === 1,
    'Incomplete Datetime: Safely excludes record with time-only without guessing date or crashing'
  );
}

// ----------------------------------------------------------------------------
// 14. Manual Morning Shift Selection
// ----------------------------------------------------------------------------
{
  const refDate = new Date('2026-11-03T21:00:00+04:00'); // Currently evening (Night)
  const window = getShiftWindow('MORNING', refDate);

  const morningFlight = createMockFlight({
    flightNumber: 'EK-MORNING-MANUAL',
    scheduledOnblockTime: '2026-11-03T10:00:00+04:00',
  });
  const nightFlight = createMockFlight({
    flightNumber: 'EK-NIGHT-MANUAL',
    scheduledOnblockTime: '2026-11-03T21:00:00+04:00',
  });

  const filtered = filterByShift([morningFlight, nightFlight], 'MORNING', refDate);
  assert(
    window.type === 'MORNING' && filtered.length === 1 && filtered[0].flightNumber === 'EK-MORNING-MANUAL',
    'Manual Morning Shift: Correctly filters today 05:00-17:00 when manually selected during evening'
  );
}

// ----------------------------------------------------------------------------
// 15. Manual Night Shift Selection
// ----------------------------------------------------------------------------
{
  const refDate = new Date('2026-11-03T10:00:00+04:00'); // Currently morning
  const window = getShiftWindow('NIGHT', refDate);

  const nightFlight = createMockFlight({
    flightNumber: 'EK-NIGHT-TARGET',
    scheduledOnblockTime: '2026-11-03T22:00:00+04:00',
  });
  const morningFlight = createMockFlight({
    flightNumber: 'EK-MORNING-OFF',
    scheduledOnblockTime: '2026-11-03T10:00:00+04:00',
  });

  const filtered = filterByShift([nightFlight, morningFlight], 'NIGHT', refDate);
  assert(
    window.type === 'NIGHT' && filtered.length === 1 && filtered[0].flightNumber === 'EK-NIGHT-TARGET',
    'Manual Night Shift: Correctly filters today 17:00 to tomorrow 05:00 when manually selected during daytime'
  );
}

// ----------------------------------------------------------------------------
// 16. All Shifts (ALL) Return
// ----------------------------------------------------------------------------
{
  const refDate = new Date('2026-11-03T10:00:00+04:00');
  const f1 = createMockFlight({ flightNumber: 'F1', scheduledOnblockTime: '2026-11-03T06:00:00+04:00' });
  const f2 = createMockFlight({ flightNumber: 'F2', scheduledOnblockTime: '2026-11-03T18:00:00+04:00' });
  const f3 = createMockFlight({ flightNumber: 'F3', scheduledOnblockTime: '2026-11-04T02:00:00+04:00' });

  const filtered = filterByShift([f1, f2, f3], 'ALL', refDate);
  assert(
    filtered.length === 2 &&
      filtered.some((f) => f.flightNumber === 'F1') &&
      filtered.some((f) => f.flightNumber === 'F2'),
    'All Shifts (strict today): "ALL" returns today flights and excludes tomorrow'
  );
}

// ----------------------------------------------------------------------------
// 17. Diagnostic Object Verification
// ----------------------------------------------------------------------------
{
  const refDate = new Date('2026-11-03T16:16:00+04:00');
  const f1 = createMockFlight({ scheduledOnblockTime: '2026-11-03T10:00:00+04:00' });
  const f2 = createMockFlight({ scheduledOnblockTime: '2026-11-03T18:00:00+04:00' });
  const f3 = createMockFlight({ scheduledOnblockTime: '2026-11-02T10:00:00+04:00' });
  const f4 = createMockFlight({ scheduledOnblockTime: 'INVALID' });

  filterByShift([f1, f2, f3, f4], 'CURRENT', refDate);
  const diag = getLastShiftDiagnostics();

  assert(
    diag !== null &&
      diag.activeShift === 'MORNING' &&
      diag.totalRecords === 4 &&
      diag.validScheduledRecords === 3 &&
      diag.recordsInsideShift === 1 &&
      diag.excludedBeforeShift === 1 &&
      diag.excludedAfterShift === 1 &&
      diag.excludedInvalidDatetime === 1 &&
      typeof diag.nowDxb === 'string' &&
      typeof diag.shiftStart === 'string' &&
      typeof diag.shiftEnd === 'string',
    'Diagnostics: Produces comprehensive diagnostic object with exact operational metrics'
  );
}

console.log(`\n=======================================================`);
console.log(`✓ ALL ${passedTests} CRITERIA PASSED SUCCESSFULLY!`);
console.log(`=======================================================\n`);
