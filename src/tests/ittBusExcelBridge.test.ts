/**
 * ITT Bus to Excel bridge tests.
 * Run: npx tsx src/tests/ittBusExcelBridge.test.ts
 */
import {
  consumePendingIttBusSheet,
  ITT_BUS_EXCEL_SHEET_NAME,
  publishIttBusSheet,
  subscribeIttBusSheet,
  type IttBusExcelSheet,
} from '../utils/ittBusExcelBridge';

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

function sheet(rows: string[][]): IttBusExcelSheet {
  return { columns: ['A', 'B'], rows, sentAt: Date.now() };
}

console.log('\n[1] The sheet name is ITT BUS');
equal('sheet name', ITT_BUS_EXCEL_SHEET_NAME, 'ITT BUS');

console.log('\n[2] An open Excel tool receives the sheet');
{
  const seen: IttBusExcelSheet[] = [];
  const stop = subscribeIttBusSheet((payload) => seen.push(payload));
  publishIttBusSheet(sheet([['1', '2']]));
  equal('one delivery', seen.length, 1);
  equal('row kept', seen[0].rows, [['1', '2']]);
  stop();
  publishIttBusSheet(sheet([['3', '4']]));
  equal('no delivery after unsubscribe', seen.length, 1);
}

console.log('\n[3] The pending sheet is read once');
{
  publishIttBusSheet(sheet([['5', '6']]));
  const first = consumePendingIttBusSheet();
  const second = consumePendingIttBusSheet();
  equal('first read gets the sheet', first?.rows, [['5', '6']]);
  equal('second read gets nothing', second, null);
}

console.log('\n[4] A new send replaces the pending sheet');
{
  consumePendingIttBusSheet();
  publishIttBusSheet(sheet([['old']]));
  publishIttBusSheet(sheet([['new']]));
  equal('newest wins', consumePendingIttBusSheet()?.rows, [['new']]);
}

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
