/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import ExcelJS from 'exceljs';
import {
  CellBorders,
  CellData,
  CellRange,
  CellStyle,
  FileImportResult,
  SheetModel,
  WorkbookModel,
} from '../types/spreadsheet';
import {
  cellKey,
  parseCellRef,
  parseRangeRef,
  SpreadsheetFormulaEngine,
} from './spreadsheetFormulaEngine';
import { DEFAULT_COLS, DEFAULT_ROWS } from './spreadsheetWorkbookService';

function argbToHex(argb?: string): string | undefined {
  if (!argb) return undefined;
  const clean = argb.trim().toUpperCase();
  if (clean.length === 8) return `#${clean.slice(2)}`;
  if (clean.length === 6) return `#${clean}`;
  return undefined;
}

function hexToArgb(hex?: string): string | undefined {
  if (!hex) return undefined;
  const clean = hex.replace('#', '').trim().toUpperCase();
  if (clean.length === 6) return `FF${clean}`;
  if (clean.length === 8) return clean;
  return undefined;
}

/**
 * Scan OOXML ZIP central directory/header names inside an ArrayBuffer for unsupported features.
 */
export function inspectOoxmlZipEntries(buffer: ArrayBuffer, fileName: string): string[] {
  const warnings: string[] = [];
  const lowerName = fileName.toLowerCase();
  if (lowerName.endsWith('.xlsm')) {
    warnings.push(
      'Macro-enabled workbook (.xlsm): VBA macros are disabled and will never execute in the browser.'
    );
  }
  try {
    const bytes = new Uint8Array(buffer);
    // Decode printable ASCII spans from zip directory metadata
    const decoder = new TextDecoder('latin1');
    const text = decoder.decode(bytes);
    if (text.includes('EncryptedPackage') || text.includes('EncryptionInfo')) {
      warnings.push('Workbook appears password-protected or encrypted.');
    }
    if (text.includes('vbaProject.bin') && !lowerName.endsWith('.xlsm')) {
      warnings.push('Workbook contains VBA macros (vbaProject.bin), which are stripped and never executed.');
    }
    if (text.includes('xl/pivotTables/')) {
      warnings.push('Pivot tables detected: cached cell values are imported, but interactive pivot definitions are not supported.');
    }
    if (text.includes('xl/slicers/')) {
      warnings.push('Slicers detected: slicers are not supported and will not be imported.');
    }
    if (text.includes('xl/externalLinks/') || text.includes('xl/connections.xml')) {
      warnings.push('External data connections or Power Query links detected: live external refresh is not supported.');
    }
    if (text.includes('xl/charts/')) {
      warnings.push('Embedded Excel charts detected: cell data imports cleanly, but native Excel chart objects are not reconstructed.');
    }
  } catch {
    // ignore metadata scan errors
  }
  return warnings;
}

/**
 * RFC-4180 compliant delimited text parser (CSV or TSV).
 */
export function parseDelimitedMatrix(text: string, delimiter: ',' | '\t'): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"' && currentField === '') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }
  if (currentField !== '' || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }
  if (rows.length > 1 && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') {
    rows.pop();
  }
  return rows;
}

export function serializeSheetToCsv(sheet: SheetModel, engine: SpreadsheetFormulaEngine): string {
  let maxRow = 0;
  let maxCol = 0;
  Object.keys(sheet.cells).forEach((k) => {
    const p = parseCellRef(k);
    if (p) {
      if (p.row > maxRow) maxRow = p.row;
      if (p.col > maxCol) maxCol = p.col;
    }
  });

  const lines: string[] = [];
  for (let r = 0; r <= maxRow; r++) {
    const cols: string[] = [];
    for (let c = 0; c <= maxCol; c++) {
      const val = engine.evaluateCell(sheet.id, cellKey(c, r)).display;
      const escaped =
        val.includes(',') || val.includes('"') || val.includes('\n')
          ? `"${val.replace(/"/g, '""')}"`
          : val;
      cols.push(escaped);
    }
    lines.push(cols.join(','));
  }
  return lines.join('\n');
}

export async function exportWorkbookToXlsxBuffer(
  workbook: WorkbookModel
): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'DXB OPS Spreadsheet';
  wb.modified = new Date();

  const engine = new SpreadsheetFormulaEngine(workbook);

  workbook.sheets.forEach((sheet) => {
    const ws = wb.addWorksheet(sheet.name, {
      state: sheet.hidden ? 'hidden' : 'visible',
      properties: sheet.tabColor ? { tabColor: { argb: hexToArgb(sheet.tabColor) } } : undefined,
      views:
        sheet.frozenRows > 0 || sheet.frozenCols > 0
          ? [
              {
                state: 'frozen',
                xSplit: sheet.frozenCols,
                ySplit: sheet.frozenRows,
              },
            ]
          : undefined,
    });

    // Column widths & hidden columns
    const maxColIdx = Math.max(
      sheet.colCount - 1,
      ...Object.keys(sheet.colWidths).map(Number),
      ...(sheet.hiddenCols || [])
    );
    for (let c = 0; c <= maxColIdx; c++) {
      const colObj = ws.getColumn(c + 1);
      if (sheet.colWidths[c]) {
        colObj.width = Math.max(5, Math.round(sheet.colWidths[c] / 7.5));
      }
      if (sheet.hiddenCols?.includes(c)) {
        colObj.hidden = true;
      }
    }

    // Cells & Styles
    Object.entries(sheet.cells).forEach(([k, cellData]) => {
      const coord = parseCellRef(k);
      if (!coord) return;
      const xlCell = ws.getCell(coord.row + 1, coord.col + 1);

      if (cellData.raw.startsWith('=')) {
        const evalRes = engine.evaluateCell(sheet.id, k);
        xlCell.value = {
          formula: cellData.raw.slice(1),
          result: evalRes.error ? undefined : (evalRes.value as any),
        };
      } else if (cellData.raw !== '') {
        const trimmed = cellData.raw.trim();
        if (trimmed.toUpperCase() === 'TRUE') xlCell.value = true;
        else if (trimmed.toUpperCase() === 'FALSE') xlCell.value = false;
        else if (/^-?\d+(\.\d+)?$/.test(trimmed)) xlCell.value = Number(trimmed);
        else xlCell.value = cellData.raw;
      }

      const st = cellData.style;
      if (st) {
        if (st.bold || st.italic || st.underline || st.fontSize || st.fontFamily || st.textColor) {
          xlCell.font = {
            name: st.fontFamily || 'Calibri',
            size: st.fontSize || 11,
            bold: Boolean(st.bold),
            italic: Boolean(st.italic),
            underline: Boolean(st.underline),
            color: st.textColor ? { argb: hexToArgb(st.textColor) } : undefined,
          };
        }
        const fillHex =
          st.fillColor ||
          (st.tint === 'amber'
            ? '#FEF3C7'
            : st.tint === 'emerald'
            ? '#D1FAE5'
            : st.tint === 'sky'
            ? '#E0F2FE'
            : st.tint === 'rose'
            ? '#FFE4E6'
            : undefined);
        if (fillHex) {
          xlCell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: hexToArgb(fillHex) },
          };
        }
        if (st.align || st.vAlign || st.wrapText) {
          xlCell.alignment = {
            horizontal: st.align,
            vertical: st.vAlign,
            wrapText: st.wrapText,
          };
        }
        if (st.numFmt) {
          xlCell.numFmt = st.numFmt;
        }
        if (st.borders) {
          const borderColor = hexToArgb(st.borders.color || '#94A3B8');
          xlCell.border = {
            top: st.borders.top ? { style: st.borders.top, color: { argb: borderColor } } : undefined,
            right: st.borders.right ? { style: st.borders.right, color: { argb: borderColor } } : undefined,
            bottom: st.borders.bottom ? { style: st.borders.bottom, color: { argb: borderColor } } : undefined,
            left: st.borders.left ? { style: st.borders.left, color: { argb: borderColor } } : undefined,
          };
        }
      }

      if (cellData.comment) {
        xlCell.note = cellData.comment;
      }
    });

    // Row heights & hidden rows (applied after cells so empty hidden rows are committed into sheet XML)
    Object.entries(sheet.rowHeights).forEach(([rStr, h]) => {
      const rowObj = ws.getRow(Number(rStr) + 1);
      rowObj.height = Math.round(h * 0.75);
      if (rowObj.cellCount === 0) rowObj.getCell(1).value = null;
    });
    sheet.hiddenRows?.forEach((r) => {
      const rowObj = ws.getRow(r + 1);
      rowObj.hidden = true;
      if (rowObj.cellCount === 0) rowObj.getCell(1).value = null;
    });

    // Merges
    sheet.merges?.forEach((m) => {
      try {
        ws.mergeCells(m.sRow + 1, m.sCol + 1, m.eRow + 1, m.eCol + 1);
      } catch {
        // ignore invalid duplicate merges
      }
    });
  });

  const buffer = await wb.xlsx.writeBuffer();
  return buffer as ArrayBuffer;
}

export async function importWorkbookFromXlsxBuffer(
  buffer: ArrayBuffer,
  fileName: string
): Promise<FileImportResult> {
  const warnings = inspectOoxmlZipEntries(buffer, fileName);
  if (warnings.some((w) => w.includes('encrypted'))) {
    return {
      error: 'Workbook Import Failed: Protected or encrypted workbooks cannot be opened.',
      warnings,
    };
  }

  try {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);

    if (!wb.worksheets || wb.worksheets.length === 0) {
      return { error: 'Workbook Import Failed: No readable worksheets found in file.', warnings };
    }

    const unsupportedFns = new Set<string>();
    const sheets: SheetModel[] = wb.worksheets.map((ws, idx) => {
      const cells: Record<string, CellData> = {};
      const colWidths: Record<number, number> = {};
      const rowHeights: Record<number, number> = {};
      const hiddenRows: number[] = [];
      const hiddenCols: number[] = [];
      let maxRow = DEFAULT_ROWS;
      let maxCol = DEFAULT_COLS;

      ws.columns?.forEach((col, cIdx) => {
        if (col.width) colWidths[cIdx] = Math.max(56, Math.round(col.width * 7.5));
        if (col.hidden) hiddenCols.push(cIdx);
        if (cIdx + 1 > maxCol) maxCol = cIdx + 1;
      });

      ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
        const rIdx = rowNumber - 1;
        if (rowNumber + 10 > maxRow) maxRow = rowNumber + 10;
        if (row.height) rowHeights[rIdx] = Math.max(22, Math.round(row.height / 0.75));
        if (row.hidden) hiddenRows.push(rIdx);

        row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
          const cIdx = colNumber - 1;
          if (colNumber + 4 > maxCol) maxCol = colNumber + 4;
          const k = cellKey(cIdx, rIdx);

          let raw = '';
          const v = cell.value as any;
          if (v !== null && v !== undefined) {
            if (typeof v === 'object' && v.formula) {
              raw = `=${v.formula}`;
            } else if (typeof v === 'object' && v.sharedFormula && v.result !== undefined) {
              raw = String(v.result);
            } else if (typeof v === 'object' && v.richText && Array.isArray(v.richText)) {
              raw = v.richText.map((rt: any) => rt.text || '').join('');
            } else if (typeof v === 'object' && v.text) {
              raw = String(v.text);
            } else if (v instanceof Date) {
              raw = v.toISOString().slice(0, 10);
            } else {
              raw = String(v);
            }
          }

          const style: CellStyle = {};
          if (cell.font) {
            if (cell.font.name) style.fontFamily = cell.font.name;
            if (cell.font.size) style.fontSize = cell.font.size;
            if (cell.font.bold) style.bold = true;
            if (cell.font.italic) style.italic = true;
            if (cell.font.underline) style.underline = true;
            const textHex = argbToHex(cell.font.color?.argb);
            if (textHex) style.textColor = textHex;
          }
          if (cell.fill && cell.fill.type === 'pattern') {
            const fgHex = argbToHex((cell.fill as any).fgColor?.argb);
            if (fgHex) style.fillColor = fgHex;
          }
          if (cell.alignment) {
            if (
              cell.alignment.horizontal === 'left' ||
              cell.alignment.horizontal === 'center' ||
              cell.alignment.horizontal === 'right'
            ) {
              style.align = cell.alignment.horizontal;
            }
            if (
              cell.alignment.vertical === 'top' ||
              cell.alignment.vertical === 'middle' ||
              cell.alignment.vertical === 'bottom'
            ) {
              style.vAlign = cell.alignment.vertical;
            }
            if (cell.alignment.wrapText) style.wrapText = true;
          }
          if (cell.numFmt && cell.numFmt !== 'General') {
            style.numFmt = cell.numFmt;
          }
          if (cell.border) {
            const b: CellBorders = {};
            if (cell.border.top?.style) b.top = cell.border.top.style === 'medium' ? 'medium' : 'thin';
            if (cell.border.right?.style) b.right = cell.border.right.style === 'medium' ? 'medium' : 'thin';
            if (cell.border.bottom?.style) b.bottom = cell.border.bottom.style === 'medium' ? 'medium' : 'thin';
            if (cell.border.left?.style) b.left = cell.border.left.style === 'medium' ? 'medium' : 'thin';
            if (b.top || b.right || b.bottom || b.left) style.borders = b;
          }

          let comment: string | undefined;
          if (typeof cell.note === 'string') {
            comment = cell.note;
          } else if (cell.note && Array.isArray((cell.note as any).texts)) {
            comment = (cell.note as any).texts.map((t: any) => t.text || '').join('');
          }

          cells[k] = {
            raw,
            style: Object.keys(style).length > 0 ? style : undefined,
            comment,
          };
        });
      });

      const merges: CellRange[] = [];
      const modelMerges: string[] = (ws.model as any)?.merges || [];
      modelMerges.forEach((mStr) => {
        const parsed = parseRangeRef(mStr);
        if (parsed) merges.push(parsed);
      });

      let frozenRows = 0;
      let frozenCols = 0;
      const view = ws.views?.[0] as any;
      if (view && view.state === 'frozen') {
        frozenCols = Number(view.xSplit || 0);
        frozenRows = Number(view.ySplit || 0);
      }

      return {
        id: `sheet-imp-${Date.now()}-${idx}`,
        name: ws.name || `Sheet ${idx + 1}`,
        tabColor: argbToHex((ws.properties?.tabColor as any)?.argb),
        hidden: ws.state === 'hidden' || ws.state === 'veryHidden',
        rowCount: maxRow,
        colCount: Math.min(100, maxCol),
        cells,
        colWidths,
        rowHeights,
        hiddenRows,
        hiddenCols,
        frozenRows,
        frozenCols,
        merges,
        conditionalFormats: [],
        activeFilters: [],
      };
    });

    const workbook: WorkbookModel = {
      id: `wb-${Date.now()}`,
      name: fileName.replace(/\.(xlsx|xlsm|xls)$/i, ''),
      activeSheetId: (sheets.find((s) => !s.hidden) || sheets[0]).id,
      sheets,
      deletedSheets: [],
      updatedAt: Date.now(),
      version: 1,
      sourceKind: 'imported_file',
      compatibilityWarnings: [],
    };

    // Scan formulas for unsupported functions
    const engine = new SpreadsheetFormulaEngine(workbook);
    sheets.forEach((sh) => {
      Object.values(sh.cells).forEach((cell) => {
        if (cell.raw.startsWith('=')) {
          engine.getUnsupportedFunctionsInFormula(cell.raw).forEach((fn) => unsupportedFns.add(fn));
        }
      });
    });
    if (unsupportedFns.size > 0) {
      warnings.push(
        `Unsupported Excel function(s) found: ${Array.from(unsupportedFns).join(', ')}. These cells will display #NAME?.`
      );
    }

    workbook.compatibilityWarnings = warnings;
    return { workbook, warnings };
  } catch (err: any) {
    return {
      error: `Workbook Import Failed: ${err?.message || 'Unable to parse .xlsx archive.'}`,
      warnings,
    };
  }
}

export function importWorkbookFromDelimitedText(
  text: string,
  fileName: string,
  delimiter: ',' | '\t'
): FileImportResult {
  const matrix = parseDelimitedMatrix(text, delimiter);
  if (matrix.length === 0) {
    return { error: 'Workbook Import Failed: File contains no readable rows.', warnings: [] };
  }

  const cells: Record<string, CellData> = {};
  let maxCol = DEFAULT_COLS;
  matrix.forEach((rowVals, r) => {
    if (rowVals.length + 2 > maxCol) maxCol = Math.min(100, rowVals.length + 2);
    rowVals.forEach((val, c) => {
      if (val !== '') {
        cells[cellKey(c, r)] = { raw: val };
      }
    });
  });

  const sheet: SheetModel = {
    id: `sheet-${Date.now()}`,
    name: fileName.replace(/\.(csv|tsv|txt)$/i, '').slice(0, 31) || 'Imported Sheet',
    rowCount: Math.max(DEFAULT_ROWS, matrix.length + 20),
    colCount: maxCol,
    cells,
    colWidths: {},
    rowHeights: {},
    hiddenRows: [],
    hiddenCols: [],
    frozenRows: 0,
    frozenCols: 0,
    merges: [],
    conditionalFormats: [],
    activeFilters: [],
  };

  return {
    workbook: {
      id: `wb-${Date.now()}`,
      name: sheet.name,
      activeSheetId: sheet.id,
      sheets: [sheet],
      deletedSheets: [],
      updatedAt: Date.now(),
      version: 1,
      sourceKind: 'imported_file',
      compatibilityWarnings: [],
    },
    warnings: [],
  };
}

export function importWorkbookFromJsonBackup(jsonText: string): FileImportResult {
  try {
    const parsed = JSON.parse(jsonText);
    if (!parsed || !Array.isArray(parsed.sheets) || parsed.sheets.length === 0) {
      return { error: 'Workbook Import Failed: Invalid DXB workbook JSON structure.', warnings: [] };
    }
    return {
      workbook: {
        deletedSheets: [],
        compatibilityWarnings: [],
        sourceKind: 'imported_file',
        ...parsed,
        updatedAt: Date.now(),
      },
      warnings: [],
    };
  } catch (err: any) {
    return {
      error: `Workbook Import Failed: ${err?.message || 'Malformed JSON backup.'}`,
      warnings: [],
    };
  }
}
