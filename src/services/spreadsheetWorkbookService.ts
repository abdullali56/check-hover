/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  CellData,
  CellRange,
  CellStyle,
  CellValidationRule,
  ColumnFilterRule,
  ConditionalFormatRule,
  SheetModel,
  SpreadsheetClipboardPayload,
  WorkbookModel,
} from '../types/spreadsheet';
import {
  cellKey,
  parseCellRef,
  rewriteFormulaOnSheetRename,
  shiftFormulaForRowColMutation,
  shiftFormulaReferences,
  SpreadsheetFormulaEngine,
} from './spreadsheetFormulaEngine';

export const WORKBOOK_STORAGE_KEY = 'dxb_ops_spreadsheet_workbook_v2';
export const DEFAULT_ROWS = 100;
export const DEFAULT_COLS = 26;
export const DEFAULT_COL_WIDTH = 112;
export const DEFAULT_ROW_HEIGHT = 28;

export function createBlankSheet(
  name: string,
  id?: string,
  rowCount = DEFAULT_ROWS,
  colCount = DEFAULT_COLS
): SheetModel {
  return {
    id: id || `sheet-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    rowCount,
    colCount,
    cells: {},
    colWidths: {},
    rowHeights: {},
    hiddenRows: [],
    hiddenCols: [],
    frozenRows: 0,
    frozenCols: 0,
    merges: [],
    conditionalFormats: [],
    filtersEnabled: false,
    activeFilters: [],
    charts: [],
  };
}

export function createStarterWorkbook(): WorkbookModel {
  const starterCells: Record<string, CellData> = {
    A1: { raw: 'Item', style: { bold: true, fillColor: '#FEF3C7', textColor: '#92400E', align: 'center' } },
    B1: { raw: 'Unit', style: { bold: true, fillColor: '#FEF3C7', textColor: '#92400E', align: 'center' } },
    C1: { raw: 'Count', style: { bold: true, fillColor: '#FEF3C7', textColor: '#92400E', align: 'center' } },
    D1: { raw: 'Target', style: { bold: true, fillColor: '#FEF3C7', textColor: '#92400E', align: 'center' } },
    E1: { raw: 'Variance', style: { bold: true, fillColor: '#FEF3C7', textColor: '#92400E', align: 'center' } },
    F1: { raw: 'Status', style: { bold: true, fillColor: '#FEF3C7', textColor: '#92400E', align: 'center' } },
    A2: { raw: 'Wave Alpha' },
    B2: { raw: 'Concourse A' },
    C2: { raw: '42', style: { align: 'right' } },
    D2: { raw: '40', style: { align: 'right' } },
    E2: { raw: '=C2-D2', style: { align: 'right' } },
    F2: { raw: '=IF(E2>=0,"ON TARGET","BELOW")' },
    A3: { raw: 'Wave Bravo' },
    B3: { raw: 'Concourse B' },
    C3: { raw: '19', style: { align: 'right' } },
    D3: { raw: '25', style: { align: 'right' } },
    E3: { raw: '=C3-D3', style: { align: 'right' } },
    F3: { raw: '=IF(E3>=0,"ON TARGET","BELOW")' },
    A4: { raw: 'Wave Charlie' },
    B4: { raw: 'Concourse C' },
    C4: { raw: '28', style: { align: 'right' } },
    D4: { raw: '28', style: { align: 'right' } },
    E4: { raw: '=C4-D4', style: { align: 'right' } },
    F4: { raw: '=IF(E4>=0,"ON TARGET","BELOW")' },
    B6: { raw: 'TOTAL', style: { bold: true, fillColor: '#D1FAE5', textColor: '#065F46', align: 'right' } },
    C6: { raw: '=SUM(C2:C4)', style: { bold: true, fillColor: '#D1FAE5', textColor: '#065F46', align: 'right' } },
    D6: { raw: '=SUM(D2:D4)', style: { bold: true, fillColor: '#D1FAE5', textColor: '#065F46', align: 'right' } },
    E6: { raw: '=C6-D6', style: { bold: true, fillColor: '#D1FAE5', textColor: '#065F46', align: 'right' } },
  };

  const sheet1: SheetModel = {
    ...createBlankSheet('Sheet 1', 'sheet-1', DEFAULT_ROWS, DEFAULT_COLS),
    cells: starterCells,
    frozenRows: 1,
    colWidths: { 0: 140, 1: 130, 5: 130 },
  };

  const sheet2: SheetModel = createBlankSheet('Summary', 'sheet-2', DEFAULT_ROWS, DEFAULT_COLS);
  sheet2.cells = {
    A1: { raw: 'Metric', style: { bold: true, fillColor: '#E0F2FE', textColor: '#075985' } },
    B1: { raw: 'Value', style: { bold: true, fillColor: '#E0F2FE', textColor: '#075985' } },
    A2: { raw: 'Total Count' },
    B2: { raw: "='Sheet 1'!C6" },
    A3: { raw: 'Average Count' },
    B3: { raw: "=ROUND(AVERAGE('Sheet 1'!C2:C4),2)" },
  };

  return {
    id: `wb-${Date.now()}`,
    name: 'DXB OPS Workbook',
    activeSheetId: 'sheet-1',
    sheets: [sheet1, sheet2],
    deletedSheets: [],
    updatedAt: Date.now(),
    version: 1,
    sourceKind: 'new_blank',
    compatibilityWarnings: [],
  };
}

export function normalizeRange(range: CellRange): CellRange {
  return {
    sRow: Math.min(range.sRow, range.eRow),
    sCol: Math.min(range.sCol, range.eCol),
    eRow: Math.max(range.sRow, range.eRow),
    eCol: Math.max(range.sCol, range.eCol),
  };
}

export function isCellInRange(row: number, col: number, range: CellRange): boolean {
  const n = normalizeRange(range);
  return row >= n.sRow && row <= n.eRow && col >= n.sCol && col <= n.eCol;
}

export function isCellInAnyRange(row: number, col: number, ranges: CellRange[]): boolean {
  return ranges.some((r) => isCellInRange(row, col, r));
}

/**
 * Validate a cell input against an optional CellValidationRule.
 */
export function validateCellValue(
  key: string,
  raw: string,
  validation?: CellValidationRule
): { valid: boolean; error?: string } {
  if (!validation) return { valid: true };
  if (raw === '' && validation.allowBlank !== false) return { valid: true };

  if (validation.type === 'list' && validation.items) {
    const ok = validation.items.some((item) => item === raw);
    if (!ok) {
      return {
        valid: false,
        error:
          validation.message ||
          `Cell ${key}: Value "${raw}" must match list [${validation.items.join(', ')}].`,
      };
    }
  } else if (validation.type === 'number_range') {
    const num = Number(raw);
    if (!Number.isFinite(num)) {
      return {
        valid: false,
        error: validation.message || `Cell ${key}: Expected a numeric value.`,
      };
    }
    if (validation.min !== undefined && num < validation.min) {
      return {
        valid: false,
        error: validation.message || `Cell ${key}: Value ${num} is below minimum ${validation.min}.`,
      };
    }
    if (validation.max !== undefined && num > validation.max) {
      return {
        valid: false,
        error: validation.message || `Cell ${key}: Value ${num} exceeds maximum ${validation.max}.`,
      };
    }
  } else if (validation.type === 'text_length') {
    const len = raw.length;
    if (validation.min !== undefined && len < validation.min) {
      return {
        valid: false,
        error: validation.message || `Cell ${key}: Minimum length is ${validation.min}.`,
      };
    }
    if (validation.max !== undefined && len > validation.max) {
      return {
        valid: false,
        error: validation.message || `Cell ${key}: Maximum length is ${validation.max}.`,
      };
    }
  }
  return { valid: true };
}

/**
 * Parse TSV string (compatible with Excel and Google Sheets clipboard format, respecting quotes).
 */
export function parseTsvMatrix(tsv: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentVal = '';
  let inQuotes = false;

  const clean = tsv.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        currentVal += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentVal += ch;
      }
    } else if (ch === '"' && currentVal === '') {
      inQuotes = true;
    } else if (ch === '\t') {
      currentRow.push(currentVal);
      currentVal = '';
    } else if (ch === '\n') {
      currentRow.push(currentVal);
      rows.push(currentRow);
      currentRow = [];
      currentVal = '';
    } else {
      currentVal += ch;
    }
  }
  if (currentVal !== '' || currentRow.length > 0) {
    currentRow.push(currentVal);
    rows.push(currentRow);
  }
  // Remove trailing empty newline row
  if (rows.length > 1 && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') {
    rows.pop();
  }
  return rows;
}

/**
 * Serialize a range into Excel/Google Sheets compatible tab-separated text.
 */
export function serializeRangeToTsv(
  sheet: SheetModel,
  range: CellRange,
  engine: SpreadsheetFormulaEngine
): string {
  const n = normalizeRange(range);
  const lines: string[] = [];
  for (let r = n.sRow; r <= n.eRow; r++) {
    const cols: string[] = [];
    for (let c = n.sCol; c <= n.eCol; c++) {
      const k = cellKey(c, r);
      const val = engine.evaluateCell(sheet.id, k).display;
      if (val.includes('\t') || val.includes('\n') || val.includes('"')) {
        cols.push(`"${val.replace(/"/g, '""')}"`);
      } else {
        cols.push(val);
      }
    }
    lines.push(cols.join('\t'));
  }
  return lines.join('\n');
}

export function buildClipboardPayload(
  sheet: SheetModel,
  range: CellRange,
  isCut: boolean,
  engine: SpreadsheetFormulaEngine
): SpreadsheetClipboardPayload {
  const n = normalizeRange(range);
  const cells: SpreadsheetClipboardPayload['cells'] = [];
  for (let r = n.sRow; r <= n.eRow; r++) {
    for (let c = n.sCol; c <= n.eCol; c++) {
      const k = cellKey(c, r);
      const cell = sheet.cells[k];
      const evalRes = engine.evaluateCell(sheet.id, k);
      if (cell || evalRes.display !== '') {
        cells.push({
          dRow: r - n.sRow,
          dCol: c - n.sCol,
          raw: cell?.raw ?? '',
          display: evalRes.display,
          style: cell?.style ? { ...cell.style } : undefined,
          comment: cell?.comment,
          validation: cell?.validation,
        });
      }
    }
  }
  return {
    sourceSheetId: sheet.id,
    sourceRange: n,
    isCut,
    cells,
    tsv: serializeRangeToTsv(sheet, n, engine),
  };
}

export function applyInternalClipboardPaste(
  workbook: WorkbookModel,
  targetSheetId: string,
  targetRow: number,
  targetCol: number,
  payload: SpreadsheetClipboardPayload,
  mode: 'all' | 'values' | 'formulas' | 'format'
): WorkbookModel {
  const sHeight = payload.sourceRange.eRow - payload.sourceRange.sRow + 1;
  const sWidth = payload.sourceRange.eCol - payload.sourceRange.sCol + 1;

  return {
    ...workbook,
    updatedAt: Date.now(),
    sheets: workbook.sheets.map((sheet) => {
      let nextCells = { ...sheet.cells };
      let changed = false;

      // If Cut, clear source cells first when on source sheet
      if (payload.isCut && sheet.id === payload.sourceSheetId && mode !== 'format') {
        for (let r = payload.sourceRange.sRow; r <= payload.sourceRange.eRow; r++) {
          for (let c = payload.sourceRange.sCol; c <= payload.sourceRange.eCol; c++) {
            const k = cellKey(c, r);
            if (nextCells[k]) {
              const { raw: _r, ...rest } = nextCells[k];
              if (rest.style || rest.comment || rest.validation) {
                nextCells[k] = { raw: '', ...rest };
              } else {
                delete nextCells[k];
              }
              changed = true;
            }
          }
        }
      }

      if (sheet.id === targetSheetId) {
        changed = true;
        // Map empty cells inside payload rectangle cleanly when pasting 'all' or 'values'
        const payloadMap = new Map<string, (typeof payload.cells)[0]>();
        payload.cells.forEach((item) => payloadMap.set(`${item.dRow}:${item.dCol}`, item));

        const dRowOffset = targetRow - payload.sourceRange.sRow;
        const dColOffset = targetCol - payload.sourceRange.sCol;

        for (let dr = 0; dr < sHeight; dr++) {
          for (let dc = 0; dc < sWidth; dc++) {
            const destR = targetRow + dr;
            const destC = targetCol + dc;
            if (destR >= sheet.rowCount || destC >= sheet.colCount) continue;
            const destKey = cellKey(destC, destR);
            const item = payloadMap.get(`${dr}:${dc}`);
            const existing = nextCells[destKey] || { raw: '' };

            if (!item) {
              if (mode === 'all' || mode === 'values' || mode === 'formulas') {
                if (existing.style || existing.comment || existing.validation) {
                  nextCells[destKey] = { ...existing, raw: '' };
                } else {
                  delete nextCells[destKey];
                }
              }
              continue;
            }

            if (mode === 'format') {
              nextCells[destKey] = {
                ...existing,
                style: item.style ? { ...item.style } : undefined,
              };
            } else if (mode === 'values') {
              nextCells[destKey] = {
                ...existing,
                raw: item.display,
              };
            } else if (mode === 'formulas') {
              const nextRaw =
                item.raw.startsWith('=') && !payload.isCut
                  ? shiftFormulaReferences(item.raw, dColOffset, dRowOffset)
                  : item.raw;
              nextCells[destKey] = {
                ...existing,
                raw: nextRaw,
              };
            } else {
              const nextRaw =
                item.raw.startsWith('=') && !payload.isCut
                  ? shiftFormulaReferences(item.raw, dColOffset, dRowOffset)
                  : item.raw;
              nextCells[destKey] = {
                raw: nextRaw,
                style: item.style ? { ...item.style } : existing.style,
                comment: item.comment ?? existing.comment,
                validation: item.validation ?? existing.validation,
              };
            }
          }
        }
      }

      if (!changed) return sheet;
      return {
        ...sheet,
        rowCount: Math.max(sheet.rowCount, targetRow + sHeight),
        colCount: Math.max(sheet.colCount, targetCol + sWidth),
        cells: nextCells,
      };
    }),
  };
}

export function pasteTsvIntoSheet(
  sheet: SheetModel,
  startRow: number,
  startCol: number,
  tsv: string
): SheetModel {
  const matrix = parseTsvMatrix(tsv);
  if (matrix.length === 0) return sheet;
  const nextCells = { ...sheet.cells };
  let maxRow = sheet.rowCount;
  let maxCol = sheet.colCount;

  matrix.forEach((rowVals, dr) => {
    const r = startRow + dr;
    if (r + 1 > maxRow) maxRow = r + 1;
    rowVals.forEach((val, dc) => {
      const c = startCol + dc;
      if (c + 1 > maxCol) maxCol = Math.min(100, c + 1);
      const k = cellKey(c, r);
      const existing = nextCells[k] || { raw: '' };
      if (val === '') {
        if (existing.style) nextCells[k] = { ...existing, raw: '' };
        else delete nextCells[k];
      } else {
        nextCells[k] = { ...existing, raw: val };
      }
    });
  });

  return {
    ...sheet,
    rowCount: maxRow,
    colCount: maxCol,
    cells: nextCells,
  };
}

/**
 * Fill Down / Fill Right / Drag Fill Handle with smart series detection
 * (numeric arithmetic progression, ISO date progression, formula reference shifting).
 */
export function fillRangeSeries(
  sheet: SheetModel,
  sourceRange: CellRange,
  targetRange: CellRange
): SheetModel {
  const src = normalizeRange(sourceRange);
  const dst = normalizeRange(targetRange);
  const nextCells = { ...sheet.cells };

  const isVerticalFill = dst.eRow > src.eRow || dst.sRow < src.sRow;
  const isHorizontalFill = !isVerticalFill && (dst.eCol > src.eCol || dst.sCol < src.sCol);

  const isoDateRegex = /^(\d{4})-(\d{2})-(\d{2})$/;
  const parseIsoDate = (s: string): Date | null => {
    const m = s.trim().match(isoDateRegex);
    if (!m) return null;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return Number.isNaN(d.getTime()) ? null : d;
  };
  const formatIsoDate = (d: Date): string => d.toISOString().slice(0, 10);

  if (isVerticalFill) {
    const srcLen = src.eRow - src.sRow + 1;
    for (let c = src.sCol; c <= src.eCol; c++) {
      const srcEntries: (CellData | undefined)[] = [];
      for (let r = src.sRow; r <= src.eRow; r++) {
        srcEntries.push(sheet.cells[cellKey(c, r)]);
      }

      // Check numeric series (>= 2 numbers with constant step, or 1 number -> copy unless increment)
      const nums = srcEntries.map((e) =>
        e && e.raw !== '' && !e.raw.startsWith('=') && Number.isFinite(Number(e.raw))
          ? Number(e.raw)
          : null
      );
      const allNums = nums.every((n) => n !== null) as boolean;
      const dates = srcEntries.map((e) => (e ? parseIsoDate(e.raw) : null));
      const allDates = dates.every((d) => d !== null) as boolean;

      let numStep = 0;
      if (allNums && nums.length >= 2) {
        numStep = (nums[1] as number) - (nums[0] as number);
      }
      let dateStepDays = 1;
      if (allDates && dates.length >= 2) {
        dateStepDays = Math.round(
          ((dates[1] as Date).getTime() - (dates[0] as Date).getTime()) / 86400000
        );
      }

      for (let r = dst.sRow; r <= dst.eRow; r++) {
        if (r >= src.sRow && r <= src.eRow) continue;
        const offsetFromSrcStart = r - src.sRow;
        const srcIdx = ((offsetFromSrcStart % srcLen) + srcLen) % srcLen;
        const baseCell = srcEntries[srcIdx];
        const destK = cellKey(c, r);

        if (!baseCell || baseCell.raw === '') {
          delete nextCells[destK];
          continue;
        }

        if (baseCell.raw.startsWith('=')) {
          const dRow = r - (src.sRow + srcIdx);
          nextCells[destK] = {
            ...baseCell,
            raw: shiftFormulaReferences(baseCell.raw, 0, dRow),
            style: baseCell.style ? { ...baseCell.style } : undefined,
          };
        } else if (allNums && srcLen >= 2) {
          const lastNum = nums[srcLen - 1] as number;
          const stepDist = r >= src.eRow ? r - src.eRow : r - src.sRow;
          const val = r >= src.eRow ? lastNum + stepDist * numStep : (nums[0] as number) + stepDist * numStep;
          nextCells[destK] = {
            ...baseCell,
            raw: String(Number.isInteger(val) ? val : Number(val.toFixed(6))),
            style: baseCell.style ? { ...baseCell.style } : undefined,
          };
        } else if (allDates) {
          const anchorDate = r >= src.eRow ? (dates[srcLen - 1] as Date) : (dates[0] as Date);
          const stepDist = r >= src.eRow ? r - src.eRow : r - src.sRow;
          const nextD = new Date(anchorDate.getTime() + stepDist * dateStepDays * 86400000);
          nextCells[destK] = {
            ...baseCell,
            raw: formatIsoDate(nextD),
            style: baseCell.style ? { ...baseCell.style } : undefined,
          };
        } else {
          nextCells[destK] = {
            ...baseCell,
            style: baseCell.style ? { ...baseCell.style } : undefined,
          };
        }
      }
    }
  } else if (isHorizontalFill) {
    const srcLen = src.eCol - src.sCol + 1;
    for (let r = src.sRow; r <= src.eRow; r++) {
      const srcEntries: (CellData | undefined)[] = [];
      for (let c = src.sCol; c <= src.eCol; c++) {
        srcEntries.push(sheet.cells[cellKey(c, r)]);
      }
      const nums = srcEntries.map((e) =>
        e && e.raw !== '' && !e.raw.startsWith('=') && Number.isFinite(Number(e.raw))
          ? Number(e.raw)
          : null
      );
      const allNums = nums.every((n) => n !== null);
      const numStep = allNums && nums.length >= 2 ? (nums[1] as number) - (nums[0] as number) : 0;

      for (let c = dst.sCol; c <= dst.eCol; c++) {
        if (c >= src.sCol && c <= src.eCol) continue;
        const offset = c - src.sCol;
        const srcIdx = ((offset % srcLen) + srcLen) % srcLen;
        const baseCell = srcEntries[srcIdx];
        const destK = cellKey(c, r);
        if (!baseCell || baseCell.raw === '') {
          delete nextCells[destK];
          continue;
        }
        if (baseCell.raw.startsWith('=')) {
          const dCol = c - (src.sCol + srcIdx);
          nextCells[destK] = {
            ...baseCell,
            raw: shiftFormulaReferences(baseCell.raw, dCol, 0),
            style: baseCell.style ? { ...baseCell.style } : undefined,
          };
        } else if (allNums && srcLen >= 2) {
          const lastNum = nums[srcLen - 1] as number;
          const stepDist = c >= src.eCol ? c - src.eCol : c - src.sCol;
          const val = c >= src.eCol ? lastNum + stepDist * numStep : (nums[0] as number) + stepDist * numStep;
          nextCells[destK] = {
            ...baseCell,
            raw: String(Number.isInteger(val) ? val : Number(val.toFixed(6))),
            style: baseCell.style ? { ...baseCell.style } : undefined,
          };
        } else {
          nextCells[destK] = {
            ...baseCell,
            style: baseCell.style ? { ...baseCell.style } : undefined,
          };
        }
      }
    }
  }

  return { ...sheet, cells: nextCells };
}

/**
 * Insert or delete a row/col across the entire workbook (reindexing cells, widths/heights, hidden lists, merges, and shifting formulas).
 */
export function mutateSheetRowCol(
  workbook: WorkbookModel,
  targetSheetId: string,
  kind: 'insert_row' | 'delete_row' | 'insert_col' | 'delete_col',
  atIndex: number
): WorkbookModel {
  const targetSheet = workbook.sheets.find((s) => s.id === targetSheetId);
  if (!targetSheet) return workbook;
  if (kind === 'delete_row' && targetSheet.rowCount <= 1) return workbook;
  if (kind === 'delete_col' && targetSheet.colCount <= 1) return workbook;

  return {
    ...workbook,
    updatedAt: Date.now(),
    sheets: workbook.sheets.map((sheet) => {
      const nextCells: Record<string, CellData> = {};

      Object.entries(sheet.cells).forEach(([k, cell]) => {
        const parsed = parseCellRef(k);
        if (!parsed) return;
        let nextCol = parsed.col;
        let nextRow = parsed.row;
        let drop = false;

        if (sheet.id === targetSheetId) {
          if (kind === 'insert_row' && parsed.row >= atIndex) nextRow++;
          else if (kind === 'delete_row') {
            if (parsed.row === atIndex) drop = true;
            else if (parsed.row > atIndex) nextRow--;
          } else if (kind === 'insert_col' && parsed.col >= atIndex) nextCol++;
          else if (kind === 'delete_col') {
            if (parsed.col === atIndex) drop = true;
            else if (parsed.col > atIndex) nextCol--;
          }
        }

        if (drop) return;

        const nextRaw = cell.raw.startsWith('=')
          ? shiftFormulaForRowColMutation(cell.raw, sheet.name, targetSheet.name, kind, atIndex)
          : cell.raw;

        nextCells[cellKey(nextCol, nextRow)] = { ...cell, raw: nextRaw };
      });

      if (sheet.id !== targetSheetId) {
        return { ...sheet, cells: nextCells };
      }

      const shiftIndexMap = (map: Record<number, number>, isRow: boolean): Record<number, number> => {
        const out: Record<number, number> = {};
        Object.entries(map).forEach(([idxStr, size]) => {
          const idx = Number(idxStr);
          if ((isRow && kind === 'insert_row') || (!isRow && kind === 'insert_col')) {
            out[idx >= atIndex ? idx + 1 : idx] = size;
          } else if ((isRow && kind === 'delete_row') || (!isRow && kind === 'delete_col')) {
            if (idx === atIndex) return;
            out[idx > atIndex ? idx - 1 : idx] = size;
          } else {
            out[idx] = size;
          }
        });
        return out;
      };

      const shiftIndexList = (list: number[], isRow: boolean): number[] => {
        return list
          .map((idx) => {
            if ((isRow && kind === 'insert_row') || (!isRow && kind === 'insert_col')) {
              return idx >= atIndex ? idx + 1 : idx;
            }
            if ((isRow && kind === 'delete_row') || (!isRow && kind === 'delete_col')) {
              if (idx === atIndex) return -1;
              return idx > atIndex ? idx - 1 : idx;
            }
            return idx;
          })
          .filter((idx) => idx >= 0);
      };

      const nextMerges = sheet.merges
        .map((m) => {
          const n = normalizeRange(m);
          if (kind === 'insert_row') {
            return {
              ...n,
              sRow: n.sRow >= atIndex ? n.sRow + 1 : n.sRow,
              eRow: n.eRow >= atIndex ? n.eRow + 1 : n.eRow,
            };
          }
          if (kind === 'delete_row') {
            if (n.sRow === atIndex && n.eRow === atIndex) return null;
            return {
              ...n,
              sRow: n.sRow > atIndex ? n.sRow - 1 : n.sRow,
              eRow: n.eRow >= atIndex ? Math.max(n.sRow, n.eRow - 1) : n.eRow,
            };
          }
          if (kind === 'insert_col') {
            return {
              ...n,
              sCol: n.sCol >= atIndex ? n.sCol + 1 : n.sCol,
              eCol: n.eCol >= atIndex ? n.eCol + 1 : n.eCol,
            };
          }
          if (n.sCol === atIndex && n.eCol === atIndex) return null;
          return {
            ...n,
            sCol: n.sCol > atIndex ? n.sCol - 1 : n.sCol,
            eCol: n.eCol >= atIndex ? Math.max(n.sCol, n.eCol - 1) : n.eCol,
          };
        })
        .filter((m): m is CellRange => m !== null);

      return {
        ...sheet,
        rowCount:
          kind === 'insert_row'
            ? sheet.rowCount + 1
            : kind === 'delete_row'
            ? sheet.rowCount - 1
            : sheet.rowCount,
        colCount:
          kind === 'insert_col'
            ? sheet.colCount + 1
            : kind === 'delete_col'
            ? sheet.colCount - 1
            : sheet.colCount,
        cells: nextCells,
        rowHeights: shiftIndexMap(sheet.rowHeights, true),
        colWidths: shiftIndexMap(sheet.colWidths, false),
        hiddenRows: shiftIndexList(sheet.hiddenRows, true),
        hiddenCols: shiftIndexList(sheet.hiddenCols, false),
        merges: nextMerges,
      };
    }),
  };
}

/**
 * Sort rows within a range using one or more column criteria.
 */
export function sortSheetRange(
  sheet: SheetModel,
  range: CellRange,
  specs: { col: number; asc: boolean }[],
  engine: SpreadsheetFormulaEngine
): SheetModel {
  const n = normalizeRange(range);
  if (n.eRow <= n.sRow || specs.length === 0) return sheet;

  const rowObjects: { originalRow: number; cells: Record<number, CellData | undefined>; sortKeys: (string | number)[] }[] = [];
  for (let r = n.sRow; r <= n.eRow; r++) {
    const rowCells: Record<number, CellData | undefined> = {};
    for (let c = n.sCol; c <= n.eCol; c++) {
      rowCells[c] = sheet.cells[cellKey(c, r)];
    }
    const sortKeys = specs.map((sp) => {
      const res = engine.evaluateCell(sheet.id, cellKey(sp.col, r));
      if (typeof res.value === 'number') return res.value;
      return String(res.display ?? '').toLowerCase();
    });
    rowObjects.push({ originalRow: r, cells: rowCells, sortKeys });
  }

  rowObjects.sort((a, b) => {
    for (let i = 0; i < specs.length; i++) {
      const av = a.sortKeys[i];
      const bv = b.sortKeys[i];
      const dir = specs[i].asc ? 1 : -1;
      if (av === '' && bv !== '') return 1; // blanks last
      if (bv === '' && av !== '') return -1;
      if (typeof av === 'number' && typeof bv === 'number') {
        if (av !== bv) return (av - bv) * dir;
      } else {
        const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true });
        if (cmp !== 0) return cmp * dir;
      }
    }
    return a.originalRow - b.originalRow;
  });

  const nextCells = { ...sheet.cells };
  rowObjects.forEach((rowObj, idx) => {
    const destRow = n.sRow + idx;
    const dRow = destRow - rowObj.originalRow;
    for (let c = n.sCol; c <= n.eCol; c++) {
      const k = cellKey(c, destRow);
      const cell = rowObj.cells[c];
      if (!cell) {
        delete nextCells[k];
      } else {
        const nextRaw = cell.raw.startsWith('=')
          ? shiftFormulaReferences(cell.raw, 0, dRow)
          : cell.raw;
        nextCells[k] = { ...cell, raw: nextRaw };
      }
    }
  });

  return { ...sheet, cells: nextCells };
}

/**
 * Find matches and optionally replace all across active sheet or workbook.
 */
export function findMatchesInSheet(
  sheet: SheetModel,
  query: string,
  matchCase = false
): { key: string; row: number; col: number; raw: string }[] {
  if (!query) return [];
  const q = matchCase ? query : query.toLowerCase();
  const matches: { key: string; row: number; col: number; raw: string }[] = [];

  Object.entries(sheet.cells).forEach(([key, cell]) => {
    if (!cell?.raw) return;
    const hay = matchCase ? cell.raw : cell.raw.toLowerCase();
    if (hay.includes(q)) {
      const parsed = parseCellRef(key);
      if (parsed) {
        matches.push({ key, row: parsed.row, col: parsed.col, raw: cell.raw });
      }
    }
  });

  matches.sort((a, b) => (a.row !== b.row ? a.row - b.row : a.col - b.col));
  return matches;
}

export function replaceAllInSheet(
  sheet: SheetModel,
  findText: string,
  replaceText: string,
  matchCase = false
): { sheet: SheetModel; count: number } {
  if (!findText) return { sheet, count: 0 };
  let count = 0;
  const nextCells = { ...sheet.cells };
  const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(escaped, matchCase ? 'g' : 'gi');

  Object.entries(sheet.cells).forEach(([key, cell]) => {
    if (!cell?.raw) return;
    if (regex.test(cell.raw)) {
      regex.lastIndex = 0;
      const updated = cell.raw.replace(regex, () => {
        count++;
        return replaceText;
      });
      nextCells[key] = { ...cell, raw: updated };
    }
  });

  if (count === 0) return { sheet, count: 0 };
  return { sheet: { ...sheet, cells: nextCells }, count };
}

/**
 * Detect duplicate display values in a range (returns keys that appear >= 2 times).
 */
export function detectDuplicateKeysInRange(
  sheet: SheetModel,
  range: CellRange,
  engine: SpreadsheetFormulaEngine
): Set<string> {
  const n = normalizeRange(range);
  const buckets = new Map<string, string[]>();
  for (let r = n.sRow; r <= n.eRow; r++) {
    for (let c = n.sCol; c <= n.eCol; c++) {
      const k = cellKey(c, r);
      const val = engine.evaluateCell(sheet.id, k).display.trim();
      if (!val) continue;
      const list = buckets.get(val) || [];
      list.push(k);
      buckets.set(val, list);
    }
  }
  const dupes = new Set<string>();
  buckets.forEach((keys) => {
    if (keys.length > 1) {
      keys.forEach((k) => dupes.add(k));
    }
  });
  return dupes;
}

/**
 * Sheet management operations on WorkbookModel.
 */
export function addSheetToWorkbook(workbook: WorkbookModel, name?: string): WorkbookModel {
  const existingNames = new Set(workbook.sheets.map((s) => s.name.toLowerCase()));
  let idx = workbook.sheets.length + 1;
  let candidate = name?.trim() || `Sheet ${idx}`;
  while (existingNames.has(candidate.toLowerCase())) {
    idx++;
    candidate = `Sheet ${idx}`;
  }
  const newSheet = createBlankSheet(candidate);
  return {
    ...workbook,
    activeSheetId: newSheet.id,
    sheets: [...workbook.sheets, newSheet],
    updatedAt: Date.now(),
  };
}

export function renameSheetInWorkbook(
  workbook: WorkbookModel,
  sheetId: string,
  newNameRaw: string
): WorkbookModel {
  const newName = newNameRaw.trim();
  if (!newName) return workbook;
  const target = workbook.sheets.find((s) => s.id === sheetId);
  if (!target || target.name === newName) return workbook;
  if (workbook.sheets.some((s) => s.id !== sheetId && s.name.toLowerCase() === newName.toLowerCase())) {
    return workbook;
  }

  const oldName = target.name;
  return {
    ...workbook,
    updatedAt: Date.now(),
    sheets: workbook.sheets.map((sheet) => {
      const nextCells: Record<string, CellData> = {};
      Object.entries(sheet.cells).forEach(([k, cell]) => {
        nextCells[k] = cell.raw.startsWith('=')
          ? { ...cell, raw: rewriteFormulaOnSheetRename(cell.raw, oldName, newName) }
          : cell;
      });
      return {
        ...sheet,
        name: sheet.id === sheetId ? newName : sheet.name,
        cells: nextCells,
      };
    }),
  };
}

export function duplicateSheetInWorkbook(workbook: WorkbookModel, sheetId: string): WorkbookModel {
  const src = workbook.sheets.find((s) => s.id === sheetId);
  if (!src) return workbook;
  const existing = new Set(workbook.sheets.map((s) => s.name.toLowerCase()));
  let copyName = `${src.name} (Copy)`;
  let counter = 2;
  while (existing.has(copyName.toLowerCase())) {
    copyName = `${src.name} (Copy ${counter++})`;
  }
  const cloned: SheetModel = {
    ...JSON.parse(JSON.stringify(src)),
    id: `sheet-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: copyName,
    ephemeralOperationalSnapshot: src.ephemeralOperationalSnapshot,
  };
  const idx = workbook.sheets.findIndex((s) => s.id === sheetId);
  const nextSheets = [...workbook.sheets];
  nextSheets.splice(idx + 1, 0, cloned);
  return {
    ...workbook,
    activeSheetId: cloned.id,
    sheets: nextSheets,
    updatedAt: Date.now(),
  };
}

export function deleteSheetFromWorkbook(workbook: WorkbookModel, sheetId: string): WorkbookModel {
  const visibleSheets = workbook.sheets.filter((s) => !s.hidden);
  const target = workbook.sheets.find((s) => s.id === sheetId);
  if (!target || workbook.sheets.length <= 1) return workbook;
  if (!target.hidden && visibleSheets.length <= 1) return workbook;

  const remaining = workbook.sheets.filter((s) => s.id !== sheetId);
  const nextActive =
    workbook.activeSheetId === sheetId
      ? (remaining.find((s) => !s.hidden) || remaining[0]).id
      : workbook.activeSheetId;

  return {
    ...workbook,
    activeSheetId: nextActive,
    sheets: remaining,
    deletedSheets: [target, ...(workbook.deletedSheets || [])].slice(0, 10),
    updatedAt: Date.now(),
  };
}

export function restoreLastDeletedSheet(workbook: WorkbookModel): WorkbookModel {
  if (!workbook.deletedSheets || workbook.deletedSheets.length === 0) return workbook;
  const [restored, ...restDeleted] = workbook.deletedSheets;
  const existingNames = new Set(workbook.sheets.map((s) => s.name.toLowerCase()));
  let name = restored.name;
  let counter = 2;
  while (existingNames.has(name.toLowerCase())) {
    name = `${restored.name} (${counter++})`;
  }
  const sheetToRestore = { ...restored, name, hidden: false };
  return {
    ...workbook,
    activeSheetId: sheetToRestore.id,
    sheets: [...workbook.sheets, sheetToRestore],
    deletedSheets: restDeleted,
    updatedAt: Date.now(),
  };
}

export function reorderSheetInWorkbook(
  workbook: WorkbookModel,
  sheetId: string,
  direction: 'left' | 'right'
): WorkbookModel {
  const idx = workbook.sheets.findIndex((s) => s.id === sheetId);
  if (idx === -1) return workbook;
  const targetIdx = direction === 'left' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= workbook.sheets.length) return workbook;
  const next = [...workbook.sheets];
  const [item] = next.splice(idx, 1);
  next.splice(targetIdx, 0, item);
  return { ...workbook, sheets: next, updatedAt: Date.now() };
}

export function toggleSheetVisibility(
  workbook: WorkbookModel,
  sheetId: string,
  hidden: boolean
): WorkbookModel {
  if (hidden) {
    const visible = workbook.sheets.filter((s) => !s.hidden);
    if (visible.length <= 1) return workbook;
  }
  const nextSheets = workbook.sheets.map((s) => (s.id === sheetId ? { ...s, hidden } : s));
  let nextActive = workbook.activeSheetId;
  if (hidden && nextActive === sheetId) {
    const firstVis = nextSheets.find((s) => !s.hidden);
    if (firstVis) nextActive = firstVis.id;
  } else if (!hidden) {
    nextActive = sheetId;
  }
  return { ...workbook, activeSheetId: nextActive, sheets: nextSheets, updatedAt: Date.now() };
}

export function updateSheetTabColor(
  workbook: WorkbookModel,
  sheetId: string,
  tabColor?: string
): WorkbookModel {
  return {
    ...workbook,
    sheets: workbook.sheets.map((s) => (s.id === sheetId ? { ...s, tabColor } : s)),
    updatedAt: Date.now(),
  };
}

/**
 * Evaluate conditional formatting overrides for a given cell.
 */
export function evaluateConditionalFormatStyle(
  sheet: SheetModel,
  row: number,
  col: number,
  evalValue: string | number | boolean | null,
  evalDisplay: string,
  duplicateKeys: Set<string>
): Partial<CellStyle> | null {
  if (!sheet.conditionalFormats || sheet.conditionalFormats.length === 0) return null;
  const k = cellKey(col, row);
  for (const rule of sheet.conditionalFormats) {
    if (!isCellInRange(row, col, rule.range)) continue;
    let matched = false;
    if (rule.type === 'duplicates') {
      matched = duplicateKeys.has(k);
    } else if (rule.type === 'gt') {
      const target = Number(rule.value);
      matched = typeof evalValue === 'number' && Number.isFinite(target) && evalValue > target;
    } else if (rule.type === 'lt') {
      const target = Number(rule.value);
      matched = typeof evalValue === 'number' && Number.isFinite(target) && evalValue < target;
    } else if (rule.type === 'eq') {
      matched = evalDisplay.toLowerCase() === String(rule.value ?? '').toLowerCase();
    } else if (rule.type === 'contains') {
      const needle = String(rule.value ?? '').toLowerCase();
      matched = needle !== '' && evalDisplay.toLowerCase().includes(needle);
    }
    if (matched) {
      return {
        fillColor: rule.fillColor,
        textColor: rule.textColor,
        bold: rule.bold,
      };
    }
  }
  return null;
}

/**
 * Auto-fit column width based on rendered cell contents.
 */
export function computeAutoFitColWidth(
  sheet: SheetModel,
  col: number,
  engine: SpreadsheetFormulaEngine
): number {
  let maxLen = 4;
  Object.entries(sheet.cells).forEach(([k]) => {
    const parsed = parseCellRef(k);
    if (!parsed || parsed.col !== col) return;
    const display = engine.evaluateCell(sheet.id, k).display;
    const longestLine = display.split('\n').reduce((m, l) => Math.max(m, l.length), 0);
    if (longestLine > maxLen) maxLen = longestLine;
  });
  return Math.max(68, Math.min(360, maxLen * 8 + 24));
}

/**
 * Persistence helpers strictly separating USER WORKBOOK STATE from ephemeral operational snapshots.
 */
export function serializeWorkbookForDraftStorage(workbook: WorkbookModel): WorkbookModel {
  const userSheets = workbook.sheets.filter((s) => !s.ephemeralOperationalSnapshot);
  const safeSheets = userSheets.length > 0 ? userSheets : [createBlankSheet('Sheet 1', 'sheet-1')];
  const safeActiveId = safeSheets.some((s) => s.id === workbook.activeSheetId)
    ? workbook.activeSheetId
    : safeSheets[0].id;
  return {
    ...workbook,
    activeSheetId: safeActiveId,
    sheets: safeSheets,
    deletedSheets: [],
  };
}

export function saveWorkbookDraft(workbook: WorkbookModel): { ok: boolean; error?: string } {
  if (typeof localStorage === 'undefined') {
    return { ok: false, error: 'Storage unavailable in this environment' };
  }
  try {
    const payload = serializeWorkbookForDraftStorage(workbook);
    localStorage.setItem(WORKBOOK_STORAGE_KEY, JSON.stringify(payload));
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Save Failed' };
  }
}

export function loadWorkbookDraft(): { workbook: WorkbookModel; recovered: boolean } {
  if (typeof localStorage === 'undefined') {
    return { workbook: createStarterWorkbook(), recovered: false };
  }
  try {
    const raw = localStorage.getItem(WORKBOOK_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.sheets) && parsed.sheets.length > 0) {
        return {
          workbook: {
            deletedSheets: [],
            compatibilityWarnings: [],
            sourceKind: 'user_draft',
            ...parsed,
          },
          recovered: true,
        };
      }
    }
  } catch {
    // ignore corrupt JSON and fall back cleanly
  }
  return { workbook: createStarterWorkbook(), recovered: false };
}
