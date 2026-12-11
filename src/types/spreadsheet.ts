/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type CellValueType =
  | 'empty'
  | 'string'
  | 'number'
  | 'boolean'
  | 'date'
  | 'formula'
  | 'error';

export type NumberFormatCategory =
  | 'general'
  | 'number'
  | 'currency'
  | 'percent'
  | 'date'
  | 'time'
  | 'datetime'
  | 'text';

export type BorderEdgeStyle = 'thin' | 'medium';

export interface CellBorders {
  top?: BorderEdgeStyle;
  right?: BorderEdgeStyle;
  bottom?: BorderEdgeStyle;
  left?: BorderEdgeStyle;
  color?: string;
}

export interface CellStyle {
  fontFamily?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  textColor?: string;
  fillColor?: string;
  tint?: 'none' | 'amber' | 'emerald' | 'sky' | 'rose';
  align?: 'left' | 'center' | 'right';
  vAlign?: 'top' | 'middle' | 'bottom';
  wrapText?: boolean;
  borders?: CellBorders;
  numFmt?: string;
  formatCategory?: NumberFormatCategory;
  decimals?: number;
}

export interface CellValidationRule {
  type: 'list' | 'number_range' | 'text_length';
  items?: string[];
  min?: number;
  max?: number;
  allowBlank?: boolean;
  message?: string;
}

export interface CellData {
  raw: string;
  style?: CellStyle;
  comment?: string;
  validation?: CellValidationRule;
}

export interface CellCoord {
  row: number;
  col: number;
}

export interface CellRange {
  sRow: number;
  sCol: number;
  eRow: number;
  eCol: number;
}

export interface ConditionalFormatRule {
  id: string;
  range: CellRange;
  type: 'gt' | 'lt' | 'eq' | 'contains' | 'duplicates';
  value?: string;
  fillColor: string;
  textColor: string;
  bold?: boolean;
}

export interface ColumnFilterRule {
  col: number;
  allowedValues: string[];
}

export interface SheetChartSpec {
  id: string;
  title: string;
  type: 'bar' | 'line';
  range: CellRange;
}

export interface SheetModel {
  id: string;
  name: string;
  tabColor?: string;
  hidden?: boolean;
  protected?: boolean;
  rowCount: number;
  colCount: number;
  cells: Record<string, CellData>;
  colWidths: Record<number, number>;
  rowHeights: Record<number, number>;
  hiddenRows: number[];
  hiddenCols: number[];
  frozenRows: number;
  frozenCols: number;
  merges: CellRange[];
  conditionalFormats: ConditionalFormatRule[];
  filtersEnabled?: boolean;
  activeFilters: ColumnFilterRule[];
  charts?: SheetChartSpec[];
  ephemeralOperationalSnapshot?: boolean;
}

export interface WorkbookModel {
  id: string;
  name: string;
  activeSheetId: string;
  sheets: SheetModel[];
  deletedSheets: SheetModel[];
  updatedAt: number;
  version: number;
  sourceKind: 'user_draft' | 'imported_file' | 'new_blank';
  compatibilityWarnings: string[];
}

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'save_failed';

export interface SelectionState {
  active: CellCoord;
  anchor: CellCoord;
  focus: CellCoord;
  extraRanges: CellRange[];
  mode: 'cell' | 'row' | 'col' | 'all';
}

export interface SpreadsheetClipboardPayload {
  sourceSheetId: string;
  sourceRange: CellRange;
  isCut: boolean;
  cells: {
    dRow: number;
    dCol: number;
    raw: string;
    display: string;
    style?: CellStyle;
    comment?: string;
    validation?: CellValidationRule;
  }[];
  tsv: string;
}

export interface FormulaSupportEntry {
  name: string;
  category: 'CORE' | 'LOGICAL' | 'LOOKUP' | 'TEXT' | 'DATE_TIME' | 'DYNAMIC_ARRAY' | 'ARRAY_SHAPING' | 'SCALAR' | 'ADVANCED';
  status: 'SUPPORTED' | 'PARTIALLY_SUPPORTED' | 'UNSUPPORTED';
  notes: string;
}

export interface CellEvaluationResult {
  value: string | number | boolean | null | any[][];
  display: string;
  error?: string;
  type: CellValueType;
  isSpillAnchor?: boolean;
  isSpillChild?: boolean;
  spillAnchor?: string;
  spillRange?: CellRange;
  spillArray?: any[][];
  spillErrorReason?: string;
}

export interface FileImportResult {
  workbook?: WorkbookModel;
  error?: string;
  warnings: string[];
}
