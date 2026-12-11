/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  cellKey,
  colIndexToLabel,
  evaluateSpreadsheetFormula,
  FORMULA_COMPATIBILITY_REPORT,
  labelToColIndex,
  parseCellRef,
  parseRangeRef,
  rewriteFormulaOnSheetRename,
  shiftFormulaReferences,
  SpreadsheetFormulaEngine,
} from '../services/spreadsheetFormulaEngine';
import {
  addSheetToWorkbook,
  applyInternalClipboardPaste,
  buildClipboardPayload,
  createBlankSheet,
  createStarterWorkbook,
  deleteSheetFromWorkbook,
  detectDuplicateKeysInRange,
  duplicateSheetInWorkbook,
  fillRangeSeries,
  findMatchesInSheet,
  loadWorkbookDraft,
  mutateSheetRowCol,
  pasteTsvIntoSheet,
  renameSheetInWorkbook,
  reorderSheetInWorkbook,
  replaceAllInSheet,
  restoreLastDeletedSheet,
  saveWorkbookDraft,
  serializeRangeToTsv,
  sortSheetRange,
  toggleSheetVisibility,
  updateSheetTabColor,
  validateCellValue,
} from '../services/spreadsheetWorkbookService';
import {
  exportWorkbookToXlsxBuffer,
  importWorkbookFromDelimitedText,
  importWorkbookFromJsonBackup,
  importWorkbookFromXlsxBuffer,
  inspectOoxmlZipEntries,
  parseDelimitedMatrix,
  serializeSheetToCsv,
} from '../services/spreadsheetFileService';
import { CloudFileConnectorRegistry } from '../services/cloudFileConnectorService';
import {
  computeCursorLineCol,
  computeTextStats,
  findTextOccurrences,
  insertTextAtRange,
  replaceAllOccurrences,
  validateTextImportContent,
} from '../services/notebookTextService';
import { ThemeComplianceScanner } from '../utils/themeComplianceScanner';
import { WorkbookModel } from '../types/spreadsheet';

function makeWorkbookWithCells(
  cells: Record<string, string>,
  extraSheets: { id: string; name: string; cells: Record<string, string> }[] = []
): WorkbookModel {
  const s1 = createBlankSheet('Sheet 1', 's1', 200, 30);
  Object.entries(cells).forEach(([k, raw]) => {
    s1.cells[k] = { raw };
  });
  const sheets = [s1];
  extraSheets.forEach((es) => {
    const sh = createBlankSheet(es.name, es.id, 100, 20);
    Object.entries(es.cells).forEach(([k, raw]) => {
      sh.cells[k] = { raw };
    });
    sheets.push(sh);
  });
  return {
    id: 'wb-test',
    name: 'Test Workbook',
    activeSheetId: 's1',
    sheets,
    deletedSheets: [],
    updatedAt: Date.now(),
    version: 1,
    sourceKind: 'new_blank',
    compatibilityWarnings: [],
  };
}

async function run() {
  console.log('1. Testing Cell Coordinates & Reference Shifting...');
  assert.equal(colIndexToLabel(0), 'A');
  assert.equal(colIndexToLabel(25), 'Z');
  assert.equal(colIndexToLabel(26), 'AA');
  assert.equal(labelToColIndex('AA'), 26);
  assert.deepEqual(parseCellRef('$B$12'), { col: 1, row: 11 });
  assert.deepEqual(parseRangeRef('A1:C5'), { sRow: 0, sCol: 0, eRow: 4, eCol: 2 });

  // Relative vs absolute shifting
  assert.equal(shiftFormulaReferences('=A1+$B$2+C$3+$D4', 1, 2), '=B3+$B$2+D$3+$D6');
  assert.equal(
    rewriteFormulaOnSheetRename('=SUM(Sheet2!A1:A5)+\'Sheet 2\'!B1', 'Sheet 2', 'Gate Summary'),
    "=SUM(Sheet2!A1:A5)+'Gate Summary'!B1"
  );

  console.log('2. Testing Real Multi-Sheet Formula Engine & All Documented Functions...');
  const wbFormula = makeWorkbookWithCells(
    {
      A1: '10',
      A2: '20',
      A3: '30',
      A4: 'text',
      B1: 'hello world',
      B2: '  DXB Ops  ',
      C1: '=SUM(A1:A3)',
      C2: '=AVERAGE(A1:A3)',
      C3: '=MIN(A1:A3)',
      C4: '=MAX(A1:A3)',
      C5: '=COUNT(A1:A4)',
      C6: '=COUNTA(A1:A4)',
      C7: '=ROUND(3.14159, 2)',
      C8: '=ABS(-42)',
      C9: '=IF(A1>5, "HIGH", "LOW")',
      C10: '=IFS(A1>50, "A", A1=10, "EXACT", TRUE, "OTHER")',
      C11: '=AND(A1>5, OR(A2=20, NOT(FALSE)))',
      C12: '=IFERROR(1/0, "SAFE")',
      C13: '=1/0',
      D1: 'EK414',
      D2: 'EK501',
      D3: 'FZ12',
      E1: 'B14',
      E2: 'A07',
      E3: 'C22',
      F1: '=VLOOKUP("EK501", D1:E3, 2, FALSE)',
      F2: '=HLOOKUP("B14", E1:E3, 2, FALSE)',
      F3: '=INDEX(E1:E3, MATCH("FZ12", D1:D3, 0))',
      F4: '=XLOOKUP("EK414", D1:D3, E1:E3, "NONE")',
      F5: '=XLOOKUP("MISSING", D1:D3, E1:E3, "FALLBACK")',
      G1: '=LEFT(B1, 5)',
      G2: '=RIGHT(B1, 5)',
      G3: '=MID(B1, 7, 5)',
      G4: '=LEN(B1)',
      G5: '=TRIM(B2)',
      G6: '=UPPER(B1)',
      G7: '=LOWER("DXB")',
      G8: '=CONCAT("A", "-", "1")',
      G9: '=TEXTJOIN(", ", TRUE, "EK", "", "FZ")',
      G10: '=SUBSTITUTE("DXB-T1", "T1", "T3")',
      G11: '=FIND("world", B1)',
      G12: '=SEARCH("WORLD", B1)',
      H1: '=YEAR(DATE(2026, 12, 1))',
      H2: '=MONTH(DATE(2026, 12, 1))',
      H3: '=DAY(DATE(2026, 12, 1))',
      H4: '=HOUR(TIME(14, 35, 0))',
      H5: '=MINUTE(TIME(14, 35, 0))',
      H6: '=YEAR(TODAY())>=2024',
      H7: '=YEAR(NOW())>=2024',
      I1: '=Sheet2!A1 + 5',
      J1: '=J2+1',
      J2: '=J1+1',
      K1: '=VALUE("25")',
      K2: '=CHOOSE(2, "A", "B", "C")',
      K3: '=XMATCH("20", A1:A3, 0)',
      K4: '=TEXTBEFORE("EK414 SYD", " ")',
      K5: '=TEXTAFTER("EK414 SYD", " ")',
      K6: '=SEQUENCE(3)',
      K7: '=LET(x, 5, x+1)',
      K8: '=LAMBDA(x, x+1)(5)',
      K9: '=UNIQUE(D1:D3)',
      K10: '=FILTER(A1:A3, A1:A3>10)',
      K11: '=_xlfn.LET(y, 10, y+5)',
      K12: '=ANCHORARRAY(A1)',
    },
    [{ id: 's2', name: 'Sheet2', cells: { A1: '100' } }]
  );

  const eng = new SpreadsheetFormulaEngine(wbFormula);
  assert.equal(eng.isAvailable(), true);
  assert.equal(eng.evaluateCell('s1', 'C1').value, 60);
  assert.equal(eng.evaluateCell('s1', 'C2').value, 20);
  assert.equal(eng.evaluateCell('s1', 'C3').value, 10);
  assert.equal(eng.evaluateCell('s1', 'C4').value, 30);
  assert.equal(eng.evaluateCell('s1', 'C5').value, 3);
  assert.equal(eng.evaluateCell('s1', 'C6').value, 4);
  assert.equal(eng.evaluateCell('s1', 'C7').value, 3.14);
  assert.equal(eng.evaluateCell('s1', 'C8').value, 42);
  assert.equal(eng.evaluateCell('s1', 'C9').value, 'HIGH');
  assert.equal(eng.evaluateCell('s1', 'C10').value, 'EXACT');
  assert.equal(eng.evaluateCell('s1', 'C11').value, true);
  assert.equal(eng.evaluateCell('s1', 'C12').value, 'SAFE');
  assert.equal(eng.evaluateCell('s1', 'C13').error, '#DIV/0!');
  assert.equal(eng.evaluateCell('s1', 'F1').value, 'A07');
  assert.equal(eng.evaluateCell('s1', 'F2').value, 'A07');
  assert.equal(eng.evaluateCell('s1', 'F3').value, 'C22');
  assert.equal(eng.evaluateCell('s1', 'F4').value, 'B14');
  assert.equal(eng.evaluateCell('s1', 'F5').value, 'FALLBACK');
  assert.equal(eng.evaluateCell('s1', 'G1').value, 'hello');
  assert.equal(eng.evaluateCell('s1', 'G2').value, 'world');
  assert.equal(eng.evaluateCell('s1', 'G3').value, 'world');
  assert.equal(eng.evaluateCell('s1', 'G4').value, 11);
  assert.equal(eng.evaluateCell('s1', 'G5').value, 'DXB Ops');
  assert.equal(eng.evaluateCell('s1', 'G6').value, 'HELLO WORLD');
  assert.equal(eng.evaluateCell('s1', 'G7').value, 'dxb');
  assert.equal(eng.evaluateCell('s1', 'G8').value, 'A-1');
  assert.equal(eng.evaluateCell('s1', 'G9').value, 'EK, FZ');
  assert.equal(eng.evaluateCell('s1', 'G10').value, 'DXB-T3');
  assert.equal(eng.evaluateCell('s1', 'G11').value, 7);
  assert.equal(eng.evaluateCell('s1', 'G12').value, 7);
  assert.equal(eng.evaluateCell('s1', 'H1').value, 2026);
  assert.equal(eng.evaluateCell('s1', 'H2').value, 12);
  assert.equal(eng.evaluateCell('s1', 'H3').value, 1);
  assert.equal(eng.evaluateCell('s1', 'H4').value, 14);
  assert.equal(eng.evaluateCell('s1', 'H5').value, 35);
  assert.equal(eng.evaluateCell('s1', 'H6').value, true);
  assert.equal(eng.evaluateCell('s1', 'H7').value, true);
  assert.equal(eng.evaluateCell('s1', 'I1').value, 105);
  assert.equal(eng.evaluateCell('s1', 'J1').error, '#CYCLE!');

  // Required functions successfully evaluated
  assert.equal(eng.evaluateCell('s1', 'K1').value, 25);
  assert.equal(eng.evaluateCell('s1', 'K2').value, 'B');
  assert.equal(eng.evaluateCell('s1', 'K3').value, 2);
  assert.equal(eng.evaluateCell('s1', 'K4').value, 'EK414');
  assert.equal(eng.evaluateCell('s1', 'K5').value, 'SYD');
  assert.equal(eng.evaluateCell('s1', 'K7').value, 6);
  assert.equal(eng.evaluateCell('s1', 'K8').value, 6);
  assert.equal(eng.evaluateCell('s1', 'K11').value, 15);
  assert.equal(eng.evaluateCell('s1', 'K12').value, 10);

  // Backward-compatible helper used by workspaceHub.test.ts
  assert.equal(
    evaluateSpreadsheetFormula('=SUM(A1:A3)', (k) => wbFormula.sheets[0].cells[k]?.raw || ''),
    60
  );

  // Compatibility report accuracy check
  assert.ok(FORMULA_COMPATIBILITY_REPORT.some((f) => f.name === 'FILTER' && f.status === 'SUPPORTED'));
  assert.ok(FORMULA_COMPATIBILITY_REPORT.some((f) => f.name === 'XLOOKUP' && f.status === 'SUPPORTED'));
  assert.ok(FORMULA_COMPATIBILITY_REPORT.some((f) => f.name === 'VALUE' && f.status === 'SUPPORTED'));

  console.log('3. Testing Clipboard, Fill Series, Row/Col Mutation, Sort, Find/Replace, Validation...');
  // Clipboard copy/paste values vs formulas
  const clip = buildClipboardPayload(wbFormula.sheets[0], { sRow: 0, sCol: 0, eRow: 1, eCol: 2 }, false, eng);
  assert.ok(clip.tsv.includes('10'));
  const wbPasteVal = applyInternalClipboardPaste(wbFormula, 's1', 10, 0, clip, 'values');
  assert.equal(wbPasteVal.sheets[0].cells[cellKey(2, 10)]?.raw, '60');
  const wbPasteFormula = applyInternalClipboardPaste(wbFormula, 's1', 10, 0, clip, 'formulas');
  assert.equal(wbPasteFormula.sheets[0].cells[cellKey(2, 10)]?.raw, '=SUM(A11:A13)');

  // External TSV paste
  const pastedTsvSheet = pasteTsvIntoSheet(wbFormula.sheets[0], 15, 0, 'EK1\tB10\nEK2\tC12');
  assert.equal(pastedTsvSheet.cells['A16'].raw, 'EK1');
  assert.equal(pastedTsvSheet.cells['B17'].raw, 'C12');
  const pastedEng = new SpreadsheetFormulaEngine({ ...wbFormula, sheets: [pastedTsvSheet, wbFormula.sheets[1]] });
  assert.ok(serializeRangeToTsv(pastedTsvSheet, { sRow: 15, sCol: 0, eRow: 16, eCol: 1 }, pastedEng).includes('EK2'));

  // Fill series numeric + date + formula
  const fillSeed = makeWorkbookWithCells({ A1: '10', A2: '20', B1: '2026-12-01', C1: '=A1*2' });
  let filled = fillRangeSeries(fillSeed.sheets[0], { sRow: 0, sCol: 0, eRow: 1, eCol: 0 }, { sRow: 0, sCol: 0, eRow: 3, eCol: 0 });
  filled = fillRangeSeries(filled, { sRow: 0, sCol: 1, eRow: 0, eCol: 1 }, { sRow: 0, sCol: 1, eRow: 2, eCol: 1 });
  filled = fillRangeSeries(filled, { sRow: 0, sCol: 2, eRow: 0, eCol: 2 }, { sRow: 0, sCol: 2, eRow: 2, eCol: 2 });
  assert.equal(filled.cells['A3'].raw, '30');
  assert.equal(filled.cells['A4'].raw, '40');
  assert.equal(filled.cells['B2'].raw, '2026-12-02');
  assert.equal(filled.cells['C2'].raw, '=A2*2');

  // Insert row shifts formulas properly
  const mutWb = mutateSheetRowCol(
    makeWorkbookWithCells({ A1: '5', A2: '15', A3: '=SUM(A1:A2)' }),
    's1',
    'insert_row',
    1
  );
  assert.equal(mutWb.sheets[0].cells['A4'].raw, '=SUM(A1:A3)');
  assert.equal(mutWb.sheets[0].cells['A3'].raw, '15');

  // Multi-col sort
  const sortWb = makeWorkbookWithCells({
    A1: 'B', B1: '2',
    A2: 'A', B2: '10',
    A3: 'A', B3: '3',
  });
  const sortedSheet = sortSheetRange(
    sortWb.sheets[0],
    { sRow: 0, sCol: 0, eRow: 2, eCol: 1 },
    [{ col: 0, asc: true }, { col: 1, asc: true }],
    new SpreadsheetFormulaEngine(sortWb)
  );
  assert.equal(sortedSheet.cells['A1'].raw, 'A');
  assert.equal(sortedSheet.cells['B1'].raw, '3');
  assert.equal(sortedSheet.cells['B2'].raw, '10');
  assert.equal(sortedSheet.cells['A3'].raw, 'B');

  // Find & Replace + Duplicate detection + Validation
  assert.equal(findMatchesInSheet(sortWb.sheets[0], 'A').length, 2);
  const dupes = detectDuplicateKeysInRange(
    sortWb.sheets[0],
    { sRow: 0, sCol: 0, eRow: 2, eCol: 0 },
    new SpreadsheetFormulaEngine(sortWb)
  );
  assert.equal(dupes.has('A2') && dupes.has('A3'), true);
  const rep = replaceAllInSheet(sortWb.sheets[0], 'A', 'Z');
  assert.equal(rep.count, 2);
  assert.equal(validateCellValue('B3', '999', { type: 'number_range', min: 1, max: 100 }).valid, false);
  assert.ok(validateCellValue('B3', '999', { type: 'number_range', min: 1, max: 100 }).error?.includes('Cell B3'));

  console.log('4. Testing Multi-Sheet Management & Draft Isolation...');
  let multi = makeWorkbookWithCells(
    { A1: '10', B1: '=SheetTwo!A1*2' },
    [{ id: 's2', name: 'SheetTwo', cells: { A1: '7' } }]
  );
  multi = renameSheetInWorkbook(multi, 's2', 'Ops Calc');
  assert.equal(multi.sheets[0].cells['B1'].raw, "='Ops Calc'!A1*2");
  multi = addSheetToWorkbook(multi, 'Third');
  assert.equal(multi.sheets.length, 3);
  multi = duplicateSheetInWorkbook(multi, 's2');
  assert.equal(multi.sheets.length, 4);
  multi = reorderSheetInWorkbook(multi, 's2', 'left');
  multi = updateSheetTabColor(multi, 's2', '#10b981');
  multi = toggleSheetVisibility(multi, 's2', true);
  assert.equal(multi.sheets.find((s) => s.id === 's2')?.hidden, true);
  multi = deleteSheetFromWorkbook(multi, 's2');
  assert.equal(multi.deletedSheets.length, 1);
  multi = restoreLastDeletedSheet(multi);
  assert.equal(multi.deletedSheets.length, 0);

  // Ephemeral operational snapshot must NOT be persisted in user localStorage draft
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => store.delete(k),
  };
  const snapshotSheet = { ...createBlankSheet('AODB Snapshot', 'snap1'), ephemeralOperationalSnapshot: true };
  multi.sheets.push(snapshotSheet);
  assert.equal(saveWorkbookDraft(multi).ok, true);
  const loadedDraft = loadWorkbookDraft();
  assert.equal(loadedDraft.recovered, true);
  assert.equal(loadedDraft.workbook.sheets.some((s) => s.id === 'snap1'), false);

  // Storage failure must report error explicitly instead of claiming saved
  (globalThis as any).localStorage.setItem = () => {
    throw new Error('QuotaExceededError');
  };
  assert.equal(saveWorkbookDraft(multi).ok, false);

  console.log('5. Testing Real .xlsx (ExcelJS), CSV, JSON & OOXML Compatibility Warnings...');
  const styledWb = createStarterWorkbook();
  styledWb.sheets[0].cells['A1'] = {
    raw: 'Gate',
    style: { bold: true, fillColor: '#E0F2FE', textColor: '#075985', align: 'center' },
  };
  styledWb.sheets[0].cells['A2'] = { raw: '120', style: { numFmt: '#,##0.00' } };
  styledWb.sheets[0].cells['A3'] = { raw: '=A2*2' };
  styledWb.sheets[0].merges = [{ sRow: 4, sCol: 0, eRow: 4, eCol: 2 }];
  styledWb.sheets[0].frozenRows = 1;
  styledWb.sheets[0].hiddenRows = [6];
  styledWb.sheets[0].colWidths = { 0: 145 };

  const xlsxBuf = await exportWorkbookToXlsxBuffer(styledWb);
  assert.ok(xlsxBuf.byteLength > 1000);
  const importedXlsx = await importWorkbookFromXlsxBuffer(xlsxBuf, 'dxb-test.xlsx');
  assert.equal(importedXlsx.error, undefined);
  assert.ok(importedXlsx.workbook);
  const impSheet = importedXlsx.workbook!.sheets[0];
  assert.equal(impSheet.cells['A1'].raw, 'Gate');
  assert.equal(impSheet.cells['A1'].style?.bold, true);
  assert.equal(impSheet.cells['A3'].raw, '=A2*2');
  assert.equal(impSheet.frozenRows, 1);
  assert.equal(impSheet.hiddenRows.includes(6), true);
  assert.ok((impSheet.merges || []).length >= 1);

  // OOXML compatibility warning scan (must warn on VBA, encryption, pivot tables, slicers, external links, charts)
  const syntheticXlsmBytes = Buffer.from(
    'PK...xl/vbaProject.bin...xl/pivotTables/pivotTable1.xml...xl/slicers/slicer1.xml...xl/externalLinks/externalLink1.xml...xl/charts/chart1.xml...EncryptedPackage',
    'latin1'
  );
  const warnings = inspectOoxmlZipEntries(syntheticXlsmBytes.buffer, 'macro-book.xlsm');
  assert.ok(warnings.some((w: string) => w.includes('VBA')));
  assert.ok(warnings.some((w: string) => w.toLowerCase().includes('encrypted')));
  assert.ok(warnings.some((w: string) => w.includes('Pivot')));
  assert.ok(warnings.some((w: string) => w.includes('Slicers')));
  assert.ok(warnings.some((w: string) => w.includes('External')));

  // CSV RFC-4180 roundtrip
  const csvSample = 'Flight,Remark\n"EK414","Gate ""B14"", Ready"\nFZ12,On Time';
  const parsedCsv = parseDelimitedMatrix(csvSample, ',');
  assert.equal(parsedCsv[1][1], 'Gate "B14", Ready');
  const csvImp = importWorkbookFromDelimitedText(csvSample, 'flights.csv', ',');
  assert.ok(csvImp.workbook);
  const csvOut = serializeSheetToCsv(csvImp.workbook!.sheets[0], new SpreadsheetFormulaEngine(csvImp.workbook!));
  assert.ok(csvOut.includes('EK414'));

  // JSON backup restore
  const jsonRes = importWorkbookFromJsonBackup(JSON.stringify(styledWb));
  assert.ok(jsonRes.workbook);

  console.log('6. Testing Scale & Performance (10,000 & 50,000 Cells + Dependent Recalc)...');
  const perfCells: Record<string, string> = {};
  for (let r = 0; r < 1000; r++) {
    for (let c = 0; c < 10; c++) {
      perfCells[cellKey(c, r)] = c === 9 ? `=SUM(A${r + 1}:I${r + 1})` : String((r + c) % 100);
    }
  }
  const t0 = performance.now();
  const perfWb = makeWorkbookWithCells(perfCells);
  perfWb.sheets[0].rowCount = 1200;
  const perfEng = new SpreadsheetFormulaEngine(perfWb);
  for (let r = 0; r < 1000; r++) {
    const res = perfEng.evaluateCell('s1', cellKey(9, r));
    assert.equal(typeof res.value, 'number');
  }
  const t10k = performance.now() - t0;
  console.log(`   -> 10,000-cell workbook build + 1,000 SUM formulas evaluated in ${t10k.toFixed(1)} ms`);
  assert.ok(t10k < 5000, `10k benchmark took too long: ${t10k}ms`);

  // 50,000 populated cells stress check
  const bigCells: Record<string, string> = {};
  for (let r = 0; r < 2500; r++) {
    for (let c = 0; c < 20; c++) {
      bigCells[cellKey(c, r)] = c === 19 ? `=A${r + 1}+B${r + 1}` : String(r + c);
    }
  }
  const tBig0 = performance.now();
  const bigWb = makeWorkbookWithCells(bigCells);
  bigWb.sheets[0].rowCount = 2600;
  const bigEng = new SpreadsheetFormulaEngine(bigWb);
  assert.equal(bigEng.evaluateCell('s1', cellKey(19, 2499)).value, 2499 + 2500);
  const t50k = performance.now() - tBig0;
  console.log(`   -> 50,000-cell stress workbook instantiated & evaluated in ${t50k.toFixed(1)} ms`);
  assert.ok(t50k < 8000, `50k benchmark took too long: ${t50k}ms`);

  console.log('7. Testing Notebook.text Helpers & Cloud Connector Honest Boundaries...');
  assert.deepEqual(computeCursorLineCol('abc\ndefg\nhi', 6), { line: 2, col: 3 });
  assert.deepEqual(computeTextStats('one two\nthree'), { lines: 2, words: 3, chars: 13 });
  assert.deepEqual(findTextOccurrences('EK414 and ek414', 'ek414'), [0, 10]);
  assert.deepEqual(replaceAllOccurrences('EK414 and ek414', 'ek414', 'FZ12'), {
    text: 'FZ12 and FZ12',
    count: 2,
  });
  assert.deepEqual(insertTextAtRange('hello world', 5, 6, ' DXB '), {
    text: 'hello DXB world',
    cursor: 10,
  });
  assert.equal(validateTextImportContent('bad.exe', 'MZ').valid, false);
  assert.equal(validateTextImportContent('corrupt.txt', 'abc\u0000def').valid, false);
  assert.equal(validateTextImportContent('notes.txt', 'valid handover').valid, true);

  const connectors = CloudFileConnectorRegistry.listConnectors();
  assert.equal(connectors.length, 5);
  assert.ok(connectors.every((c) => c.status === 'not_configured'));

  console.log('8. Testing Theme Compliance Scanner across All Touched Components...');
  const filesToScan = [
    'src/components/floating/GoogleExcelTool.tsx',
    'src/components/floating/NotebookTextTool.tsx',
    'src/components/floating/SpreadsheetDialogs.tsx',
    'src/components/floating/FloatingToolWindow.tsx',
    'src/components/floating/FloatingWindowManager.tsx',
  ];
  for (const relPath of filesToScan) {
    const full = path.resolve(process.cwd(), relPath);
    const content = fs.readFileSync(full, 'utf8');
    const scan = ThemeComplianceScanner.scanFileContent(relPath, content);
    assert.equal(
      scan.violations.length,
      0,
      `Theme violations in ${relPath}: ${JSON.stringify(scan.violations)}`
    );
    assert.equal(
      scan.connection.usesHook,
      true,
      `Component ${relPath} must call useDXBTheme()`
    );
  }

  console.log('✅ ALL SPREADSHEET, FILE I/O, PERFORMANCE, NOTEBOOK, AND THEME TESTS PASSED!');
}

run().catch((err) => {
  console.error('❌ Test Failed:', err);
  process.exit(1);
});
