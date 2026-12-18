/**
 * ITT Bus Excel sheet rows tests.
 * Run: npx tsx src/tests/ittBusSheetRows.test.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import type { IttBusMovementRecord } from '../services/ittMovementAttribution';
import { IttTeamsMessageFormatter } from '../services/ittConnectionCalculationService';
import {
  buildIttBusSheetRows,
  getDubaiSheetStamp,
  isMovementAfterSheetClear,
  ITT_SHEET_COLUMN_COUNT,
  pickNewerValue,
  planSheetStatus,
  readIttSheetClearMark,
  resolveSheetRoute,
  writeIttSheetClearMark,
  type IttSheetPlanRow,
} from '../utils/ittBusSheetRows';

let passed = 0;
let failed = 0;

function check(name: string, condition: boolean, detail?: string) {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failed += 1;
    console.error(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function equal(name: string, actual: unknown, expected: unknown) {
  check(
    name,
    JSON.stringify(actual) === JSON.stringify(expected),
    `got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`
  );
}

function movement(overrides: Partial<IttBusMovementRecord> = {}): IttBusMovementRecord {
  return {
    flightKey: 'EK0542|A08/A22',
    outboundFlight: 'EK0542',
    gate: 'A08/A22',
    area: 'A',
    destination: 'MAA',
    departureTime: '21:00',
    totalPax: 6,
    operationalDate: '2026-12-12',
    movementStatus: 'RELEASED',
    releasedAt: '08:48',
    arrivedAt: '',
    releasedAtIso: '2026-12-13T04:48:18.253Z',
    arrivedAtIso: '',
    routeFrom: 'C',
    routeTo: 'A',
    releasedBy: 'MANZOOR',
    arrivedBy: '',
    escortedBy: '',
    updatedBy: 'MANZOOR',
    updatedAt: 1797137298253,
    revision: 1,
    ...overrides,
  };
}

function plan(overrides: Partial<IttSheetPlanRow> = {}): IttSheetPlanRow {
  return {
    connectionKey: 'EK0724|EK0542|2026-12-12',
    inboundFlight: 'EK0724',
    outboundFlight: 'EK0542',
    operationalDate: '2026-12-12',
    destination: 'MAA',
    departureTime: '21:00',
    arrGate: 'C12',
    depGate: 'A22',
    depGateAtMs: 0,
    arrivalArea: 'Charlie',
    departureArea: 'A',
    paxInfo: 'Y6',
    staff: 'MANZOOR',
    note: 'RUSH',
    isCompleted: false,
    ...overrides,
  };
}

console.log('\n[1] Direction from arrival area to departure area');
equal('Alpha arrival, Charlie departure', resolveSheetRoute('Alpha', 'Charlie'), 'Alpha → Charlie');
equal('letter form A to C', resolveSheetRoute('A', 'C'), 'Alpha → Charlie');
equal('Charlie arrival, Alpha departure', resolveSheetRoute('Charlie', 'A'), 'Charlie → Alpha');
equal('same area is no route', resolveSheetRoute('Alpha', 'A'), '');
equal('unknown area is no route', resolveSheetRoute('', 'A'), '');

console.log('\n[2] A plan that arrives Golf makes no row');
{
  const rows = buildIttBusSheetRows({
    movements: [],
    plans: [plan({ arrivalArea: 'Golf' })],
    busNo: '432',
  });
  equal('Golf to Alpha is left out', rows.length, 0);
}

console.log('\n[3] Two inbounds for one outbound flight keep their own rows');
{
  const rows = buildIttBusSheetRows({
    movements: [],
    plans: [
      plan({ connectionKey: 'EK0070|EK0414|2026-12-12', inboundFlight: 'EK0070', outboundFlight: 'EK0414', arrGate: 'C11' }),
      plan({ connectionKey: 'EK0808|EK0414|2026-12-12', inboundFlight: 'EK0808', outboundFlight: 'EK0414', arrGate: 'C14' }),
    ],
    busNo: '432',
  });
  equal('two rows', rows.length, 2);
  equal('BY FLT keeps both inbounds', rows.map((r) => r.cells[3]), ['EK0070+EK0414', 'EK0808+EK0414']);
  equal('ARR GATE stays apart', rows.map((r) => r.cells[5]), ['C11', 'C14']);
}

console.log('\n[4] One flight on two dates keeps two rows');
{
  const rows = buildIttBusSheetRows({
    movements: [],
    plans: [
      plan({ connectionKey: 'A', operationalDate: '2026-12-12' }),
      plan({ connectionKey: 'B', operationalDate: '2026-12-13' }),
    ],
    busNo: '432',
  });
  equal('two rows for two dates', rows.length, 2);
}

console.log('\n[5] A movement with no date joins only when the match is unique');
{
  const dated = buildIttBusSheetRows({
    movements: [movement({ operationalDate: '' })],
    plans: [plan()],
    busNo: '432',
  });
  equal('one plan candidate joins', dated.length, 1);
  equal('status is ON ROUTE', dated[0].cells[14], 'ON ROUTE');
  check('release time is shown', dated[0].cells[1].includes('13/12/2026'));

  const ambiguous = buildIttBusSheetRows({
    movements: [movement({ operationalDate: '' })],
    plans: [plan({ connectionKey: 'A', inboundFlight: 'EK0070' }), plan({ connectionKey: 'B', inboundFlight: 'EK0808' })],
    busNo: '432',
  });
  equal('two plan candidates stay unmatched', ambiguous.slice(0, 2).map((r) => r.cells[14]), ['WAITING', 'WAITING']);
  equal('no stamp on the plan rows', ambiguous.slice(0, 2).map((r) => r.cells[1]), ['', '']);
  equal('the unmatched bus keeps its own row', ambiguous[2]?.cells[14], 'ON ROUTE');
}

console.log('\n[6] A plan with no bus shows WAITING and its gates');
{
  const rows = buildIttBusSheetRows({ movements: [], plans: [plan()], busNo: '432' });
  equal('one row', rows.length, 1);
  equal('status', rows[0].cells[14], 'WAITING');
  equal('ARR GATE from the plan', rows[0].cells[5], 'C12');
  equal('DEP GATE from the plan', rows[0].cells[6], 'A22');
  equal('T (LOC) is the arrival location', rows[0].cells[12], 'Charlie');
  equal('note from the plan', rows[0].cells[11], 'RUSH');
  equal('no release stamp', rows[0].cells[1], '');
  equal('no arrival stamp', rows[0].cells[16], '');
}

console.log('\n[7] Status text never says ARRIVED too early');
equal('no movement is WAITING', planSheetStatus(undefined), 'WAITING');
equal('released is ON ROUTE', planSheetStatus('RELEASED'), 'ON ROUTE');
equal('arrived is ARRIVED', planSheetStatus('ARRIVED'), 'ARRIVED');
{
  const rows = buildIttBusSheetRows({ movements: [movement()], plans: [plan()], busNo: '432' });
  equal('released row says ON ROUTE', rows[0].cells[14], 'ON ROUTE');
}

console.log('\n[8] Arrival earlier than release gives no RTT');
{
  const rows = buildIttBusSheetRows({
    movements: [
      movement({
        movementStatus: 'ARRIVED',
        releasedAtIso: '2026-12-13T05:00:00.000Z',
        arrivedAtIso: '2026-12-13T04:30:00.000Z',
        arrivedAt: '08:30',
      }),
    ],
    plans: [plan()],
    busNo: '432',
  });
  equal('no RTT', rows[0].cells[15], '');
}

console.log('\n[9] RTT across midnight');
{
  const rows = buildIttBusSheetRows({
    movements: [
      movement({
        movementStatus: 'ARRIVED',
        releasedAtIso: '2026-12-12T19:55:00.000Z',
        arrivedAtIso: '2026-12-12T20:15:00.000Z',
        arrivedAt: '00:15',
      }),
    ],
    plans: [plan()],
    busNo: '432',
  });
  equal('20 minutes', rows[0].cells[15], '20');
  equal('arrival stamp is Dubai time', rows[0].cells[16], getDubaiSheetStamp('2026-12-12T20:15:00.000Z'));
}

console.log('\n[10] Passenger breakdown keeps every cabin');
{
  const text = IttTeamsMessageFormatter.formatPassengerBreakdown({
    firstClass: 1,
    businessClass: 2,
    premiumEconomy: 3,
    economyClass: 10,
    infantCount: 0,
    childCount: 0,
  } as never);
  equal('four cabins', text, 'F1 J2 W3 Y10');
  const rows = buildIttBusSheetRows({
    movements: [],
    plans: [plan({ paxInfo: text })],
    busNo: '432',
  });
  equal('PAX INFO cell', rows[0].cells[8], 'F1 J2 W3 Y10');
}

console.log('\n[11] The newer gate wins');
equal('newer movement gate', pickNewerValue('A22', 100, 'A08', 200), 'A08');
equal('newer plan gate', pickNewerValue('A22', 300, 'A08', 200), 'A22');
equal('tie keeps the plan gate', pickNewerValue('A22', 200, 'A08', 200), 'A22');
equal('unknown plan time keeps the plan gate', pickNewerValue('A22', 0, 'A08', 200), 'A22');
equal('no movement gate keeps the plan gate', pickNewerValue('A22', 100, '', 200), 'A22');

console.log('\n[12] A departed plan makes no row');
{
  const rows = buildIttBusSheetRows({
    movements: [],
    plans: [plan({ isCompleted: true })],
    busNo: '432',
  });
  equal('departed plan dropped', rows.length, 0);
}

console.log('\n[13] Rows sort by departure time, --:-- last');
{
  const rows = buildIttBusSheetRows({
    movements: [],
    plans: [
      plan({ connectionKey: 'late', inboundFlight: '', outboundFlight: 'EK0300', departureTime: '--:--' }),
      plan({ connectionKey: 'third', inboundFlight: '', outboundFlight: 'EK0200', departureTime: '22:00' }),
      plan({ connectionKey: 'first', inboundFlight: '', outboundFlight: 'EK0100', departureTime: '20:00' }),
    ],
    busNo: '432',
  });
  equal('order', rows.map((r) => r.cells[3]), ['EK0100', 'EK0200', 'EK0300']);
}

console.log('\n[14] Header and cell counts match');
{
  const rows = buildIttBusSheetRows({
    movements: [movement()],
    plans: [plan(), plan({ connectionKey: 'no-movement', outboundFlight: 'EK0999' })],
    busNo: '432',
  });
  check('18 columns are declared', ITT_SHEET_COLUMN_COUNT === 18);
  check('every row has 18 cells', rows.every((r) => r.cells.length === ITT_SHEET_COLUMN_COUNT));
  // Header constants are defined in the ITT_SHEET_COLUMNS array (kept in the tool, now removed); column count still verified above.
}

console.log('\n[15] A cleared sheet stays empty');
{
  const memory = new Map<string, string>();
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => void memory.set(key, value),
    removeItem: (key: string) => void memory.delete(key),
  };
  equal('no clear mark at first', readIttSheetClearMark(storage), 0);
  writeIttSheetClearMark(1000, storage);
  equal('clear mark is saved', readIttSheetClearMark(storage), 1000);
  writeIttSheetClearMark(0, storage);
  equal('clear mark can be removed', readIttSheetClearMark(storage), 0);

  check('an older movement stays off the sheet', isMovementAfterSheetClear({ updatedAt: 900 }, 1000) === false);
  check('a newer movement shows again', isMovementAfterSheetClear({ updatedAt: 1100 }, 1000) === true);
  check('no clear mark keeps every movement', isMovementAfterSheetClear({ updatedAt: 900 }, 0) === true);
  check('a movement with no stamp stays off the sheet', isMovementAfterSheetClear({}, 1000) === false);

  // Restore-button check skipped: the converter component was removed.
}

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
