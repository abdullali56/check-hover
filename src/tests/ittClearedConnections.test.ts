/**
 * Cleared ITT Bus connections tests.
 * Run: npx tsx src/tests/ittClearedConnections.test.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  appendIttClearedConnections,
  clearIttClearedConnections,
  clearedCellsIdentity,
  clearedConnectionStatus,
  clearedPlanIdentity,
  groupClearedConnections,
  ITT_CLEARED_LIST_STORAGE_KEY,
  normalizeClearedConnections,
  readIttClearedConnections,
  removeIttClearedConnection,
} from '../utils/ittClearedConnections';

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

function memoryStorage() {
  const memory = new Map<string, string>();
  return {
    memory,
    storage: {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => void memory.set(key, value),
      removeItem: (key: string) => void memory.delete(key),
    },
  };
}

function cells(overrides: Partial<Record<number, string>> = {}): string[] {
  const row = ['432', '08:48', 'MAA', 'EK0542', 'A', 'C12', 'A22', 'Charlie → Alpha', 'Y6', '21:00', 'MANZOOR', '', '', '', 'ON ROUTE', '', '', ''];
  for (const [index, value] of Object.entries(overrides)) row[Number(index)] = value as string;
  return row;
}

console.log('\n[1] Status comes from the sheet status cell');
equal('on route', clearedConnectionStatus({ id: 'a', clearedAt: 1, cells: cells({ 14: 'ON ROUTE' }) }), 'ON ROUTE');
equal('arrived', clearedConnectionStatus({ id: 'a', clearedAt: 1, cells: cells({ 14: 'ARRIVED' }) }), 'ARRIVED');
equal('waiting', clearedConnectionStatus({ id: 'a', clearedAt: 1, cells: cells({ 14: 'WAITING' }) }), 'WAITING');
equal('unknown is waiting', clearedConnectionStatus({ id: 'a', clearedAt: 1, cells: cells({ 14: '' }) }), 'WAITING');

console.log('\n[2] Groups split pending and completed');
{
  const list = [
    { id: '1', clearedAt: 3, cells: cells({ 14: 'WAITING' }) },
    { id: '2', clearedAt: 2, cells: cells({ 14: 'ON ROUTE' }) },
    { id: '3', clearedAt: 1, cells: cells({ 14: 'ARRIVED' }) },
  ];
  const groups = groupClearedConnections(list);
  equal('pending keeps waiting and on route', groups.pending.map((e) => e.id), ['1', '2']);
  equal('completed keeps arrived', groups.completed.map((e) => e.id), ['3']);
}

console.log('\n[3] Clear adds the rows and saves them');
{
  const { memory, storage } = memoryStorage();
  equal('no list at first', readIttClearedConnections(storage).length, 0);
  const next = appendIttClearedConnections(
    [{ cells: cells({ 14: 'ON ROUTE' }) }, { cells: cells({ 14: 'ARRIVED', 3: 'EK0414' }) }],
    5000,
    storage
  );
  equal('two rows added', next.length, 2);
  equal('newest first', next.map((e) => e.clearedAt), [5000, 5000]);
  check('saved under the list key', memory.has(ITT_CLEARED_LIST_STORAGE_KEY));
  equal('read back after a reload', readIttClearedConnections(storage).length, 2);
  equal('the status cells are kept', readIttClearedConnections(storage).map((e) => e.cells[14]), ['ON ROUTE', 'ARRIVED']);
}

console.log('\n[4] A second clear keeps the older rows');
{
  const { storage } = memoryStorage();
  appendIttClearedConnections([{ cells: cells() }], 1000, storage);
  const next = appendIttClearedConnections([{ cells: cells({ 3: 'EK0999' }) }], 2000, storage);
  equal('both clears stay', next.length, 2);
  equal('the newer clear is first', next[0].clearedAt, 2000);

  const again = appendIttClearedConnections([{ cells: cells() }], 3000, storage);
  equal('the same row is not added twice', again.length, 2);
  equal('the same row gets the newer clear time', again[0].clearedAt, 3000);
}

console.log('\n[4b] A cleared plan row has the same identity as its sheet row');
{
  const rowCells = cells();
  equal(
    'plan identity matches the cells',
    clearedPlanIdentity({ inboundFlight: 'EK0724', outboundFlight: 'EK0542', depGate: 'A22', departureTime: '21:00' }),
    clearedCellsIdentity(cells({ 3: 'EK0724+EK0542' }))
  );
  equal(
    'no inbound uses the outbound flight',
    clearedPlanIdentity({ outboundFlight: 'EK0542', depGate: 'a22', departureTime: '21:00' }),
    clearedCellsIdentity(rowCells)
  );
}

console.log('\n[5] Remove one row and clear the list');
{
  const { storage } = memoryStorage();
  const added = appendIttClearedConnections([{ cells: cells() }, { cells: cells({ 3: 'EK0414' }) }], 1000, storage);
  const afterRemove = removeIttClearedConnection(added[0].id, storage);
  equal('one row removed', afterRemove.length, 1);
  equal('the other row stays', afterRemove[0].cells[3], 'EK0414');
  clearIttClearedConnections(storage);
  equal('the list is empty', readIttClearedConnections(storage).length, 0);
}

console.log('\n[6] A broken list shows nothing');
{
  equal('not an array', normalizeClearedConnections('nope').length, 0);
  equal('an entry without cells is dropped', normalizeClearedConnections([{ id: 'x', clearedAt: 1, cells: [] }]).length, 0);
  equal('an entry without an id is dropped', normalizeClearedConnections([{ clearedAt: 1, cells: ['a'] }]).length, 0);
  equal('a good entry is kept', normalizeClearedConnections([{ id: 'x', clearedAt: 1, cells: ['a'] }]).length, 1);
}

console.log('\n[7] The tool keeps the list after Clear and clears the board on the server');
{
  // Converter component removed; keep the server-side checks below.
  const server = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  check('the server has a clear endpoint', server.includes("app.post('/api/itt-bus/movements/clear'"));
  check('a clear is audited', server.includes("action: 'CLEARED' as const"));
}

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
