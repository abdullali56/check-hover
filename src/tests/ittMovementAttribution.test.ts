/**
 * ITT Bus movement attribution tests.
 * Run: npx tsx src/tests/ittMovementAttribution.test.ts
 */
import {
  applyMovementAttribution,
  checkMovementTransition,
  groupMovementsByFlight,
  gstHmFromIso,
  isFlightOnBoard,
  isValidRoute,
  movementIdentityKey,
  normalizeOperationalDate,
  validateEscortName,
  type IttBusMovementRecord,
} from '../services/ittMovementAttribution';
import { IttBusMovementStore } from '../utils/ittBusMovementStore';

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
  check(name, JSON.stringify(actual) === JSON.stringify(expected), `got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`);
}

function baseRecord(overrides: Partial<IttBusMovementRecord> = {}): IttBusMovementRecord {
  return {
    flightKey: 'EK123|A12',
    outboundFlight: 'EK123',
    gate: 'A12',
    area: 'A',
    destination: 'LHR',
    departureTime: '22:30',
    totalPax: 42,
    operationalDate: '2026-12-13',
    movementStatus: 'WAITING',
    releasedAt: '',
    arrivedAt: '',
    routeFrom: 'A',
    routeTo: 'C',
    updatedBy: '',
    updatedAt: 0,
    revision: 0,
    ...overrides,
  };
}

console.log('\n[1] Route helpers');
check('A -> C valid', isValidRoute('A', 'C'));
check('C -> A valid', isValidRoute('C', 'A'));
check('A -> A invalid', !isValidRoute('A', 'A'));
check('C -> C invalid', !isValidRoute('C', 'C'));
check('empty route invalid', !isValidRoute('', 'C'));

console.log('\n[2] Transitions');
equal('WAITING release', checkMovementTransition('WAITING', 'RELEASED'), 'release');
equal('WAITING arrive rejected', checkMovementTransition('WAITING', 'ARRIVED'), 'invalid');
equal('RELEASED arrive', checkMovementTransition('RELEASED', 'ARRIVED'), 'arrive');
equal('RELEASED release is metadata', checkMovementTransition('RELEASED', 'RELEASED'), 'metadata');
equal('ARRIVED release rejected', checkMovementTransition('ARRIVED', 'RELEASED'), 'invalid');
equal('ARRIVED arrive is metadata', checkMovementTransition('ARRIVED', 'ARRIVED'), 'metadata');

console.log('\n[3] Attribution: operator A releases, operator B arrives');
const released = applyMovementAttribution(
  baseRecord({ movementStatus: 'WAITING' }),
  { movementStatus: 'RELEASED' },
  'OPERATOR A',
  '2026-12-13T16:55:00.000Z'
);
equal('releasedBy A', released.releasedBy, 'OPERATOR A');
equal('arrivedBy empty', released.arrivedBy, '');
equal('releasedAt GST', released.releasedAt, '20:55');
equal('releasedAtIso set', released.releasedAtIso, '2026-12-13T16:55:00.000Z');

const arrived = applyMovementAttribution(
  baseRecord({
    movementStatus: 'RELEASED',
    releasedAt: '20:55',
    releasedAtIso: '2026-12-13T16:55:00.000Z',
    releasedBy: 'OPERATOR A',
    revision: 1,
  }),
  { movementStatus: 'ARRIVED', escortedBy: 'ESCORT-1' },
  'OPERATOR B',
  '2026-12-13T17:10:00.000Z'
);
equal('releasedBy stays A', arrived.releasedBy, 'OPERATOR A');
equal('arrivedBy B', arrived.arrivedBy, 'OPERATOR B');
equal('escortedBy typed', arrived.escortedBy, 'ESCORT-1');
equal('updatedBy B', arrived.updatedBy, 'OPERATOR B');
equal('arrivedAt GST', arrived.arrivedAt, '21:10');

console.log('\n[4] Escort correction does not touch history');
const corrected = applyMovementAttribution(
  baseRecord({
    movementStatus: 'ARRIVED',
    releasedAt: '20:55',
    arrivedAt: '21:10',
    releasedAtIso: '2026-12-13T16:55:00.000Z',
    arrivedAtIso: '2026-12-13T17:10:00.000Z',
    releasedBy: 'OPERATOR A',
    arrivedBy: 'OPERATOR B',
    escortedBy: 'ESCORT-1',
    revision: 2,
  }),
  { movementStatus: 'ARRIVED', escortedBy: 'ESCORT-2' },
  'OPERATOR C',
  '2026-12-13T17:20:00.000Z'
);
equal('releasedBy kept', corrected.releasedBy, 'OPERATOR A');
equal('arrivedBy kept', corrected.arrivedBy, 'OPERATOR B');
equal('escort updated', corrected.escortedBy, 'ESCORT-2');
equal('arrivedAtIso kept', corrected.arrivedAtIso, '2026-12-13T17:10:00.000Z');
equal('updatedBy C', corrected.updatedBy, 'OPERATOR C');

const keptOnEmpty = applyMovementAttribution(
  baseRecord({ movementStatus: 'ARRIVED', escortedBy: 'ESCORT-1', arrivedBy: 'B' }),
  { movementStatus: 'ARRIVED', escortedBy: '' },
  'OPERATOR C',
  '2026-12-13T17:20:00.000Z'
);
equal('empty input keeps escort', keptOnEmpty.escortedBy, 'ESCORT-1');

const cleared = applyMovementAttribution(
  baseRecord({ movementStatus: 'ARRIVED', escortedBy: 'ESCORT-1', arrivedBy: 'B' }),
  { movementStatus: 'ARRIVED', clearEscort: true },
  'OPERATOR C',
  '2026-12-13T17:20:00.000Z'
);
equal('clear escort', cleared.escortedBy, '');

console.log('\n[5] Repeated transitions keep the first names');
const repeatRelease = applyMovementAttribution(
  baseRecord({ movementStatus: 'RELEASED', releasedBy: 'OPERATOR A', releasedAtIso: '2026-12-13T16:55:00.000Z' }),
  { movementStatus: 'RELEASED' },
  'OPERATOR B',
  '2026-12-13T17:30:00.000Z'
);
equal('repeat release keeps A', repeatRelease.releasedBy, 'OPERATOR A');
equal('repeat release keeps time', repeatRelease.releasedAtIso, '2026-12-13T16:55:00.000Z');

const repeatArrive = applyMovementAttribution(
  baseRecord({ movementStatus: 'ARRIVED', arrivedBy: 'OPERATOR B', arrivedAtIso: '2026-12-13T17:10:00.000Z' }),
  { movementStatus: 'ARRIVED' },
  'OPERATOR C',
  '2026-12-13T17:40:00.000Z'
);
equal('repeat arrival keeps B', repeatArrive.arrivedBy, 'OPERATOR B');
equal('repeat arrival keeps time', repeatArrive.arrivedAtIso, '2026-12-13T17:10:00.000Z');

console.log('\n[6] Legacy record has no invented ISO or names');
const legacy = applyMovementAttribution(
  baseRecord({ movementStatus: 'RELEASED', releasedAt: '19:56', releasedAtIso: undefined, releasedBy: undefined }),
  { movementStatus: 'ARRIVED' },
  'OPERATOR B',
  '2026-12-13T17:10:00.000Z'
);
equal('legacy release ISO stays empty', legacy.releasedAtIso, '');
equal('legacy release HH:mm kept', legacy.releasedAt, '19:56');
equal('legacy releasedBy stays empty', legacy.releasedBy, '');
equal('arrival ISO set', legacy.arrivedAtIso, '2026-12-13T17:10:00.000Z');

console.log('\n[7] Midnight crossing');
const lateRelease = applyMovementAttribution(
  baseRecord({ movementStatus: 'WAITING' }),
  { movementStatus: 'RELEASED' },
  'OPERATOR A',
  '2026-12-13T19:55:00.000Z'
);
const afterMidnight = applyMovementAttribution(
  baseRecord({
    movementStatus: 'RELEASED',
    releasedAt: lateRelease.releasedAt,
    releasedAtIso: lateRelease.releasedAtIso,
    releasedBy: lateRelease.releasedBy,
  }),
  { movementStatus: 'ARRIVED' },
  'OPERATOR B',
  '2026-12-13T20:12:00.000Z'
);
equal('late release GST', lateRelease.releasedAt, '23:55');
equal('after midnight GST', afterMidnight.arrivedAt, '00:12');
const minutes = Math.round(
  (Date.parse(afterMidnight.arrivedAtIso) - Date.parse(lateRelease.releasedAtIso)) / 60000
);
equal('duration 17 minutes', minutes, 17);

console.log('\n[8] Escort validation');
check('41 characters rejected', !validateEscortName('X'.repeat(41)).ok);
check('40 characters allowed', validateEscortName('X'.repeat(40)).ok);
check('control character rejected', !validateEscortName('A\u0007B').ok);
equal('trimmed', (validateEscortName('  ESC-1 ') as { ok: true; value?: string }).value, 'ESC-1');

console.log('\n[9] Operational date from the report');
equal('13DEC -> ISO date', normalizeOperationalDate('13DEC', '2026-12-13T08:00:00.000Z'), '2026-12-13');
equal('already ISO', normalizeOperationalDate('2026-12-14', '2026-12-13T08:00:00.000Z'), '2026-12-14');
equal('empty stays empty', normalizeOperationalDate('', '2026-12-13T08:00:00.000Z'), '');
equal('junk stays empty', normalizeOperationalDate('not a date', '2026-12-13T08:00:00.000Z'), '');

console.log('\n[10] Store revisions and snapshots');
const older = { ...baseRecord({ revision: 1, updatedBy: 'A' }) };
const newer = { ...baseRecord({ revision: 2, updatedBy: 'B' }) };
IttBusMovementStore.applySnapshot([older], 5);
IttBusMovementStore.applyUpdate([newer]);
equal('newer revision wins', IttBusMovementStore.getSnapshot()[0].revision, 2);
IttBusMovementStore.applyUpdate([older]);
equal('older revision ignored', IttBusMovementStore.getSnapshot()[0].revision, 2);
const acceptedOld = IttBusMovementStore.applySnapshot([older], 4);
check('older snapshot rejected', acceptedOld === false);
equal('snapshot data kept', IttBusMovementStore.getSnapshot()[0].revision, 2);
const acceptedNew = IttBusMovementStore.applySnapshot([], 6);
check('newer empty snapshot accepted', acceptedNew === true);
equal('rows removed by newer snapshot', IttBusMovementStore.getSnapshot().length, 0);

console.log('\n[11] GST helper');
equal('ISO to GST', gstHmFromIso('2026-12-13T19:55:00.000Z'), '23:55');
equal('bad ISO gives empty', gstHmFromIso('nonsense'), '');

console.log('\n[12] Monitor grouping: one row per flight');
const changedGate = groupMovementsByFlight([
  baseRecord({
    flightKey: 'EK0532|A5',
    outboundFlight: 'EK0532',
    gate: 'A5',
    operationalDate: '',
    movementStatus: 'ARRIVED',
    arrivedAt: '08:39',
    arrivedAtIso: '2026-12-13T04:39:05.060Z',
    updatedAt: 100,
    revision: 1,
  }),
  baseRecord({
    flightKey: 'EK0532|A01/A5',
    outboundFlight: 'EK0532',
    gate: 'A01/A5',
    operationalDate: '2026-12-12',
    movementStatus: 'RELEASED',
    releasedAt: '08:48',
    releasedAtIso: '2026-12-13T04:48:20.048Z',
    updatedAt: 200,
    revision: 1,
  }),
]);
equal('one row for a changed gate', changedGate.length, 1);
equal('newest gate wins', changedGate[0].movement.gate, 'A01/A5');
equal('newest status wins', changedGate[0].movement.movementStatus, 'RELEASED');
equal('earlier arrival kept for the note', changedGate[0].hiddenArrivedAt, '08:39');
equal('hidden record kept', changedGate[0].hiddenRecords.length, 1);
equal('hidden record gate', changedGate[0].hiddenRecords[0].gate, 'A5');
check('a reopened row is not marked as an earlier date', changedGate[0].isEarlierDate === false);

const twoDates = groupMovementsByFlight([
  baseRecord({ outboundFlight: 'EK0532', gate: 'A5', operationalDate: '2026-12-12', updatedAt: 200 }),
  baseRecord({ outboundFlight: 'EK0532', gate: 'A5', operationalDate: '2026-12-13', updatedAt: 100 }),
]);
equal('different known dates stay apart', twoDates.length, 2);
equal('newest date first', twoDates[0].movement.operationalDate, '2026-12-12');
check('older date marked', twoDates[1].isEarlierDate === true);

const sameStamp = groupMovementsByFlight([
  baseRecord({ outboundFlight: 'EK0532', gate: 'A5', operationalDate: '2026-12-12', updatedAt: 500, revision: 2 }),
  baseRecord({ outboundFlight: 'EK0532', gate: 'A01/A5', operationalDate: '2026-12-12', updatedAt: 500, revision: 2 }),
]);
equal('equal timestamps give one row', sameStamp.length, 1);
equal('input order decides on equal timestamps', sameStamp[0].movement.gate, 'A5');

const noDate = groupMovementsByFlight([
  baseRecord({ outboundFlight: 'EK0767', gate: 'A3', operationalDate: '', updatedAt: 10 }),
]);
equal('a missing date is never invented', noDate[0].movement.operationalDate || '', '');
check(
  'missing date identity ends with ?',
  movementIdentityKey('EK0767', noDate[0].movement.operationalDate).endsWith('|?')
);

console.log('\n[13] Waiting for release matches by flight, not gate');
equal('identity uses the date', movementIdentityKey('EK0532', '2026-12-12'), 'EK0532|2026-12-12');
const boardRecords = [changedGate[0].movement];
check('released flight is not waiting', isFlightOnBoard('EK0532', '2026-12-12', boardRecords));
check(
  'a parsed gate change still matches',
  isFlightOnBoard('EK0532', '2026-12-12', [
    baseRecord({ outboundFlight: 'EK0532', gate: 'A5', operationalDate: '2026-12-12' }),
  ])
);
check(
  'an undated movement matches a dated card',
  isFlightOnBoard('EK0532', '2026-12-12', [
    baseRecord({ outboundFlight: 'EK0532', gate: 'A5', operationalDate: '' }),
  ])
);
check('another flight is still waiting', !isFlightOnBoard('EK0542', '2026-12-12', boardRecords));
check(
  'another date is still waiting',
  !isFlightOnBoard('EK0532', '2026-12-13', [
    baseRecord({ outboundFlight: 'EK0532', gate: 'A5', operationalDate: '2026-12-12' }),
  ])
);

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
