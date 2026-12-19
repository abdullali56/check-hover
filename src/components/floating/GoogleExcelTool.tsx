/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
} from 'react';
import { useDXBTheme } from '../../utils/themeSystem';
import { getGlobalLiveFlights } from '../../utils/liveFlightsStore';
import { ECCOperationsService } from '../../services/eccOperationsService';
import { IttBusTripStore } from '../../utils/ittBusTripStore';
import {
  buildArrivalSync,
  DEFAULT_ARRIVAL_SYNC_FILTERS,
  type ArrivalSyncFilters,
  type SyncAirlineFilter,
  type SyncShiftFilter,
  type SyncStatusFilter,
} from '../../utils/arrivalBusSync';
import {
  CellCoord,
  CellData,
  CellRange,
  CellStyle,
  CellValidationRule,
  ConditionalFormatRule,
  SaveStatus,
  SelectionState,
  SheetModel,
  SpreadsheetClipboardPayload,
  WorkbookModel,
} from '../../types/spreadsheet';
import {
  cellKey,
  colIndexToLabel,
  parseCellRef,
  parseRangeRef,
  SpreadsheetFormulaEngine,
} from '../../services/spreadsheetFormulaEngine';
import {
  addSheetToWorkbook,
  applyInternalClipboardPaste,
  buildClipboardPayload,
  computeAutoFitColWidth,
  createBlankSheet,
  DEFAULT_COL_WIDTH,
  DEFAULT_COLS,
  DEFAULT_ROW_HEIGHT,
  DEFAULT_ROWS,
  deleteSheetFromWorkbook,
  detectDuplicateKeysInRange,
  duplicateSheetInWorkbook,
  evaluateConditionalFormatStyle,
  fillRangeSeries,
  findMatchesInSheet,
  isCellInAnyRange,
  isCellInRange,
  loadWorkbookDraft,
  mutateSheetRowCol,
  normalizeRange,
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
} from '../../services/spreadsheetWorkbookService';
import {
  consumePendingIttBusSheet,
  ITT_BUS_EXCEL_SHEET_NAME,
  subscribeIttBusSheet,
  type IttBusExcelSheet,
} from '../../utils/ittBusExcelBridge';
import {
  exportWorkbookToXlsxBuffer,
  importWorkbookFromDelimitedText,
  importWorkbookFromJsonBackup,
  importWorkbookFromXlsxBuffer,
  serializeSheetToCsv,
} from '../../services/spreadsheetFileService';
import {
  ChartViewerModal,
  CompatibilityReportModal,
  CompatibilityWarningsModal,
  ConditionalFormatModal,
  DataValidationModal,
  SortRangeModal,
} from './SpreadsheetDialogs';
import {
  FileSpreadsheet,
  Plus,
  Download,
  Upload,
  Bold,
  Italic,
  Underline,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Plane,
  ClipboardList,
  Check,
  X,
  Undo2,
  Redo2,
  Copy,
  Scissors,
  ClipboardPaste,
  Paintbrush,
  WrapText,
  Grid,
  Snowflake,
  ArrowUpDown,
  Filter,
  Search,
  Sparkles,
  BarChart3,
  ShieldCheck,
  HelpCircle,
  Save,
  FilePlus2,
  AlertTriangle,
  MessageSquarePlus,
  Merge,
  Split,
  Lock,
  Unlock,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  Eye,
  Trash2,
  Printer,
} from 'lucide-react';

// Re-export formula helpers cleanly so existing imports & workspaceHub.test.ts stay intact
export {
  colIndexToLabel,
  labelToColIndex,
  parseCellRef,
  cellKey,
  evaluateSpreadsheetFormula,
} from '../../services/spreadsheetFormulaEngine';

const TEXT_PALETTE = ['#334155', '#dc2626', '#d97706', '#059669', '#0284c7', '#7c3aed', '#ffffff'];
const FILL_PALETTE = ['#ffffff', '#fef3c7', '#d1fae5', '#e0f2fe', '#ffe4e6', '#ede9fe', '#f1f5f9'];
const TAB_COLORS = [undefined, '#10b981', '#f59e0b', '#0ea5e9', '#f43f5e', '#8b5cf6'];

interface GoogleExcelToolProps {
  onClose?: () => void;
  isFloatingWindow?: boolean;
  windowId?: string;
  registerUnsavedChecker?: (windowId: string, checker: () => boolean) => void;
  unregisterUnsavedChecker?: (windowId: string) => void;
}

export const GoogleExcelTool: React.FC<GoogleExcelToolProps> = ({
  windowId,
  registerUnsavedChecker,
  unregisterUnsavedChecker,
}) => {
  useDXBTheme();

  // Initial draft load (strictly separated from operational data)
  const initialDraft = useMemo(() => loadWorkbookDraft(), []);
  const [workbook, setWorkbook] = useState<WorkbookModel>(initialDraft.workbook);
  const [historyPast, setHistoryPast] = useState<WorkbookModel[]>([]);
  const [historyFuture, setHistoryFuture] = useState<WorkbookModel[]>([]);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [hasUnsavedDraft, setHasUnsavedDraft] = useState<boolean>(false);
  const [recoveredNotice, setRecoveredNotice] = useState<boolean>(initialDraft.recovered);

  // Transient UI state (NEVER persisted to workbook storage)
  const [selection, setSelection] = useState<SelectionState>({
    active: { row: 0, col: 0 },
    anchor: { row: 0, col: 0 },
    focus: { row: 0, col: 0 },
    extraRanges: [],
    mode: 'cell',
  });
  const [editingCell, setEditingCell] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<string>('');
  const [nameBoxText, setNameBoxText] = useState<string>('A1');
  const [clipboardPayload, setClipboardPayload] = useState<SpreadsheetClipboardPayload | null>(null);
  const [formatPainterStyle, setFormatPainterStyle] = useState<CellStyle | null>(null);

  // Interaction & drag refs
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const cellEditorRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isSelectingDragRef = useRef<boolean>(false);
  const isFillDraggingRef = useRef<boolean>(false);
  const [fillTargetRange, setFillTargetRange] = useState<CellRange | null>(null);

  // Virtualization scroll & viewport state
  const [scrollPos, setScrollPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 480,
  });

  // Menus, Modals & Error states
  const [statusBanner, setStatusBanner] = useState<{ type: 'info' | 'error' | 'warn'; text: string } | null>(null);
  const [showFileMenu, setShowFileMenu] = useState<boolean>(false);
  const [showFindBar, setShowFindBar] = useState<boolean>(false);
  const [findText, setFindText] = useState<string>('');
  const [replaceText, setReplaceText] = useState<string>('');
  const [findIndex, setFindIndex] = useState<number>(0);
  const [showCompatModal, setShowCompatModal] = useState<boolean>(false);
  const [showSortModal, setShowSortModal] = useState<boolean>(false);
  const [showCondFormatModal, setShowCondFormatModal] = useState<boolean>(false);
  const [showValidationModal, setShowValidationModal] = useState<boolean>(false);
  const [showChartModal, setShowChartModal] = useState<boolean>(false);
  const [showWarningsModal, setShowWarningsModal] = useState<boolean>(
    initialDraft.workbook.compatibilityWarnings?.length > 0
  );
  const [highlightDupesActive, setHighlightDupesActive] = useState<boolean>(false);
  const [saveAsModalOpen, setSaveAsModalOpen] = useState<boolean>(false);
  const [saveAsName, setSaveAsName] = useState<string>(initialDraft.workbook.name);
  const [commentModal, setCommentModal] = useState<{ key: string; text: string } | null>(null);
  const [filterPopoverCol, setFilterPopoverCol] = useState<number | null>(null);
  const [showSyncPopover, setShowSyncPopover] = useState<boolean>(false);
  const [syncPopoverPos, setSyncPopoverPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const syncBtnRef = useRef<HTMLButtonElement | null>(null);
  const [syncFilters, setSyncFilters] = useState<ArrivalSyncFilters>(DEFAULT_ARRIVAL_SYNC_FILTERS);

  // Context menus (cell + sheet tab)
  const [cellContextMenu, setCellContextMenu] = useState<{ x: number; y: number; row: number; col: number } | null>(null);
  const [ittDetailOpen, setIttDetailOpen] = useState<boolean>(false);
  const [ittSearch, setIttSearch] = useState<string>('');
  const [ittCopied, setIttCopied] = useState<string>('');
  const [sheetMenu, setSheetMenu] = useState<{ sheetId: string; x: number; y: number } | null>(null);
  const [renamingSheetId, setRenamingSheetId] = useState<string | null>(null);
  const [renameSheetDraft, setRenameSheetDraft] = useState<string>('');

  const notify = useCallback((text: string, type: 'info' | 'error' | 'warn' = 'info') => {
    setStatusBanner({ text, type });
  }, []);

  useEffect(() => {
    if (!statusBanner) return;
    const t = setTimeout(() => setStatusBanner(null), 4000);
    return () => clearTimeout(t);
  }, [statusBanner]);

  const activeSheet: SheetModel | undefined = useMemo(() => {
    return workbook.sheets.find((s) => s.id === workbook.activeSheetId) || workbook.sheets[0];
  }, [workbook]);

  // Formula Engine instance rebuilt cleanly when workbook sheets/cells change
  const formulaEngine = useMemo(() => new SpreadsheetFormulaEngine(workbook), [workbook]);

  // Recalculate grid viewport dimensions automatically on window or FloatingToolWindow resize/maximize/restore
  useEffect(() => {
    const el = gridContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateDims = () => {
      setViewportSize({
        width: el.clientWidth || 800,
        height: el.clientHeight || 420,
      });
    };
    updateDims();
    const ro = new ResizeObserver(updateDims);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Register unsaved changes checker with FloatingWindowManager
  useEffect(() => {
    if (!windowId || !registerUnsavedChecker) return;
    registerUnsavedChecker(windowId, () => hasUnsavedDraft || saveStatus === 'save_failed');
    return () => {
      unregisterUnsavedChecker?.(windowId);
    };
  }, [windowId, registerUnsavedChecker, unregisterUnsavedChecker, hasUnsavedDraft, saveStatus]);

  // Debounced autosave (persists USER WORKBOOK STATE only — never transient selection or ephemeral operational snapshots)
  const isFirstMountRef = useRef(true);
  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      return;
    }
    setSaveStatus('saving');
    setHasUnsavedDraft(true);
    const timer = setTimeout(() => {
      const res = saveWorkbookDraft(workbook);
      if (res.ok) {
        setSaveStatus('saved');
        setHasUnsavedDraft(false);
      } else {
        setSaveStatus('save_failed');
        notify(`Save Failed: ${res.error || 'Storage quota or permissions error'}`, 'error');
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [workbook, notify]);

  const applyWorkbookChange = useCallback(
    (updater: (prev: WorkbookModel) => WorkbookModel) => {
      setWorkbook((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        setHistoryPast((past) => [...past.slice(-79), prev]);
        setHistoryFuture([]);
        return { ...next, updatedAt: Date.now() };
      });
    },
    []
  );

  // ITT Bus sends its sheet when the operator clears the ITT Bus window.
  // The ITT BUS sheet is replaced on each send; other sheets stay as they are.
  const applyIttBusExcelSheet = useCallback(
    (payload: IttBusExcelSheet) => {
      const columns = Array.isArray(payload.columns) ? payload.columns : [];
      const rows = Array.isArray(payload.rows) ? payload.rows : [];
      if (columns.length === 0) return;
      const cells: Record<string, CellData> = {};
      columns.forEach((title, index) => {
        cells[cellKey(index, 0)] = { raw: title, style: { bold: true, tint: 'emerald', align: 'center' } };
      });
      rows.forEach((row, rowIndex) => {
        row.forEach((value, colIndex) => {
          if (value) cells[cellKey(colIndex, rowIndex + 1)] = { raw: value };
        });
      });
      const neededRows = Math.max(DEFAULT_ROWS, rows.length + 10);
      const neededCols = Math.max(DEFAULT_COLS, columns.length);
      applyWorkbookChange((wb) => {
        const existing = wb.sheets.find((sheet) => sheet.name === ITT_BUS_EXCEL_SHEET_NAME);
        if (existing) {
          return {
            ...wb,
            activeSheetId: existing.id,
            sheets: wb.sheets.map((sheet) =>
              sheet.id === existing.id
                ? {
                    ...sheet,
                    cells,
                    rowCount: Math.max(sheet.rowCount, neededRows),
                    colCount: Math.max(sheet.colCount, neededCols),
                  }
                : sheet
            ),
          };
        }
        const created = createBlankSheet(ITT_BUS_EXCEL_SHEET_NAME, 'sheet-itt-bus', neededRows, neededCols);
        return {
          ...wb,
          activeSheetId: created.id,
          sheets: [...wb.sheets, { ...created, cells, frozenRows: 1 }],
        };
      });
      notify(
        `ITT Bus: ${rows.length} row${rows.length === 1 ? '' : 's'} loaded into the ${ITT_BUS_EXCEL_SHEET_NAME} sheet.`
      );
    },
    [applyWorkbookChange, notify]
  );

  useEffect(() => {
    const pending = consumePendingIttBusSheet();
    if (pending) applyIttBusExcelSheet(pending);
    return subscribeIttBusSheet(applyIttBusExcelSheet);
  }, [applyIttBusExcelSheet]);

  const handleUndo = useCallback(() => {
    setHistoryPast((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      setWorkbook((cur) => {
        setHistoryFuture((fut) => [cur, ...fut.slice(0, 79)]);
        return previous;
      });
      return past.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setHistoryFuture((fut) => {
      if (fut.length === 0) return fut;
      const next = fut[0];
      setWorkbook((cur) => {
        setHistoryPast((past) => [...past.slice(-79), cur]);
        return next;
      });
      return fut.slice(1);
    });
  }, []);

  const activeRange: CellRange = useMemo(
    () =>
      normalizeRange({
        sRow: selection.anchor.row,
        sCol: selection.anchor.col,
        eRow: selection.focus.row,
        eCol: selection.focus.col,
      }),
    [selection.anchor, selection.focus]
  );

  // Sync Name Box display with selection
  useEffect(() => {
    if (
      activeRange.sRow === activeRange.eRow &&
      activeRange.sCol === activeRange.eCol
    ) {
      setNameBoxText(cellKey(activeRange.sCol, activeRange.sRow));
    } else {
      setNameBoxText(
        `${cellKey(activeRange.sCol, activeRange.sRow)}:${cellKey(activeRange.eCol, activeRange.eRow)}`
      );
    }
  }, [activeRange]);

  const activeCellKey = useMemo(
    () => cellKey(selection.active.col, selection.active.row),
    [selection.active]
  );

  const updateActiveSheet = useCallback(
    (updater: (sheet: SheetModel) => SheetModel) => {
      applyWorkbookChange((prev) => ({
        ...prev,
        sheets: prev.sheets.map((s) => (s.id === prev.activeSheetId ? updater(s) : s)),
      }));
    },
    [applyWorkbookChange]
  );

  const commitCellEdit = useCallback(
    (key: string, nextRaw: string): boolean => {
      if (!activeSheet) return false;
      if (activeSheet.protected) {
        notify(`Sheet "${activeSheet.name}" is protected and cannot be edited.`, 'warn');
        return false;
      }
      const existing = activeSheet.cells[key];
      const check = validateCellValue(key, nextRaw, existing?.validation);
      if (!check.valid) {
        notify(check.error || `Cell ${key}: Validation failed`, 'error');
        return false;
      }

      updateActiveSheet((sheet) => {
        const nextCells = { ...sheet.cells };
        const prevCell = nextCells[key];
        if (nextRaw === '') {
          if (prevCell?.style || prevCell?.comment || prevCell?.validation) {
            nextCells[key] = { ...prevCell, raw: '' };
          } else {
            delete nextCells[key];
          }
        } else {
          nextCells[key] = { ...(prevCell || { raw: '' }), raw: nextRaw };
        }
        return { ...sheet, cells: nextCells };
      });
      return true;
    },
    [activeSheet, notify, updateActiveSheet]
  );

  const startEditingCell = useCallback(
    (row: number, col: number, initialValue?: string) => {
      if (!activeSheet) return;
      if (activeSheet.protected) {
        notify(`Sheet "${activeSheet.name}" is protected.`, 'warn');
        return;
      }
      const k = cellKey(col, row);
      setSelection({
        active: { row, col },
        anchor: { row, col },
        focus: { row, col },
        extraRanges: [],
        mode: 'cell',
      });
      setEditingCell(k);
      setEditDraft(initialValue !== undefined ? initialValue : activeSheet.cells[k]?.raw ?? '');
      setTimeout(() => {
        const el = cellEditorRef.current;
        if (el) {
          el.focus();
          const len = el.value.length;
          el.setSelectionRange(len, len);
        }
      }, 0);
    },
    [activeSheet, notify]
  );

  // Visible row & column lists respecting hidden rows/cols AND column filters
  const { visibleRows, visibleCols, filteredOutRows } = useMemo(() => {
    if (!activeSheet) return { visibleRows: [] as number[], visibleCols: [] as number[], filteredOutRows: new Set<number>() };
    const hiddenRSet = new Set(activeSheet.hiddenRows || []);
    const hiddenCSet = new Set(activeSheet.hiddenCols || []);
    const filteredOut = new Set<number>();

    if (activeSheet.activeFilters && activeSheet.activeFilters.length > 0) {
      for (let r = 1; r < activeSheet.rowCount; r++) {
        for (const f of activeSheet.activeFilters) {
          const val = formulaEngine.evaluateCell(activeSheet.id, cellKey(f.col, r)).display;
          if (!f.allowedValues.includes(val)) {
            filteredOut.add(r);
            break;
          }
        }
      }
    }

    const ittQuery =
      activeSheet.name === ITT_BUS_EXCEL_SHEET_NAME ? ittSearch.trim().toLowerCase() : '';
    const vRows: number[] = [];
    for (let r = 0; r < activeSheet.rowCount; r++) {
      if (hiddenRSet.has(r) || filteredOut.has(r)) continue;
      if (ittQuery && r > 0) {
        let hit = false;
        for (let c = 0; c < activeSheet.colCount; c++) {
          const raw = String(activeSheet.cells[cellKey(c, r)]?.raw ?? '').toLowerCase();
          if (raw.includes(ittQuery)) {
            hit = true;
            break;
          }
        }
        if (!hit) continue;
      }
      vRows.push(r);
    }
    const vCols: number[] = [];
    for (let c = 0; c < activeSheet.colCount; c++) {
      if (!hiddenCSet.has(c)) vCols.push(c);
    }
    return { visibleRows: vRows, visibleCols: vCols, filteredOutRows: filteredOut };
  }, [activeSheet, formulaEngine, ittSearch]);

  // Duplicate highlighting across active range (if toggled) or conditional duplicate rules
  const duplicateKeys = useMemo(() => {
    if (!activeSheet) return new Set<string>();
    const hasDupeRule = activeSheet.conditionalFormats?.some((r) => r.type === 'duplicates');
    if (!highlightDupesActive && !hasDupeRule) return new Set<string>();
    const target = highlightDupesActive
      ? activeRange
      : activeSheet.conditionalFormats.find((r) => r.type === 'duplicates')?.range || activeRange;
    return detectDuplicateKeysInRange(activeSheet, target, formulaEngine);
  }, [activeSheet, highlightDupesActive, activeRange, formulaEngine]);

  // Virtualized slices & offsets
  const getColWidth = useCallback(
    (col: number) => activeSheet?.colWidths[col] || DEFAULT_COL_WIDTH,
    [activeSheet]
  );
  const getRowHeight = useCallback(
    (row: number) => activeSheet?.rowHeights[row] || DEFAULT_ROW_HEIGHT,
    [activeSheet]
  );

  const rowOffsets = useMemo(() => {
    const offsets: number[] = [];
    let acc = 0;
    visibleRows.forEach((r) => {
      offsets.push(acc);
      acc += getRowHeight(r);
    });
    return { offsets, totalHeight: acc };
  }, [visibleRows, getRowHeight]);

  const colOffsets = useMemo(() => {
    const offsets: number[] = [];
    let acc = 0;
    visibleCols.forEach((c) => {
      offsets.push(acc);
      acc += getColWidth(c);
    });
    return { offsets, totalWidth: acc };
  }, [visibleCols, getColWidth]);

  const frozenRowCount = Math.min(activeSheet?.frozenRows || 0, visibleRows.length);
  const frozenColCount = Math.min(activeSheet?.frozenCols || 0, visibleCols.length);

  const { startRowIdx, endRowIdx, topSpacer, bottomSpacer } = useMemo(() => {
    const bodyRowsStart = frozenRowCount;
    if (visibleRows.length <= bodyRowsStart) {
      return { startRowIdx: bodyRowsStart, endRowIdx: bodyRowsStart - 1, topSpacer: 0, bottomSpacer: 0 };
    }
    const frozenHeight = rowOffsets.offsets[bodyRowsStart] || 0;
    const viewTop = scrollPos.top + frozenHeight;
    const viewBottom = scrollPos.top + viewportSize.height;

    let s = bodyRowsStart;
    while (s < visibleRows.length - 1 && rowOffsets.offsets[s] + getRowHeight(visibleRows[s]) < viewTop) {
      s++;
    }
    s = Math.max(bodyRowsStart, s - 4);

    let e = s;
    while (e < visibleRows.length - 1 && rowOffsets.offsets[e] < viewBottom) {
      e++;
    }
    e = Math.min(visibleRows.length - 1, e + 6);

    const tSpacer = Math.max(0, (rowOffsets.offsets[s] || 0) - frozenHeight);
    const lastEnd = (rowOffsets.offsets[e] || 0) + getRowHeight(visibleRows[e]);
    const bSpacer = Math.max(0, rowOffsets.totalHeight - lastEnd);
    return { startRowIdx: s, endRowIdx: e, topSpacer: tSpacer, bottomSpacer: bSpacer };
  }, [visibleRows, frozenRowCount, rowOffsets, scrollPos.top, viewportSize.height, getRowHeight]);

  const { startColIdx, endColIdx, leftSpacer, rightSpacer } = useMemo(() => {
    const bodyColsStart = frozenColCount;
    if (visibleCols.length <= bodyColsStart) {
      return { startColIdx: bodyColsStart, endColIdx: bodyColsStart - 1, leftSpacer: 0, rightSpacer: 0 };
    }
    const frozenW = colOffsets.offsets[bodyColsStart] || 0;
    const viewLeft = scrollPos.left + frozenW;
    const viewRight = scrollPos.left + viewportSize.width;

    let s = bodyColsStart;
    while (s < visibleCols.length - 1 && colOffsets.offsets[s] + getColWidth(visibleCols[s]) < viewLeft) {
      s++;
    }
    s = Math.max(bodyColsStart, s - 2);

    let e = s;
    while (e < visibleCols.length - 1 && colOffsets.offsets[e] < viewRight) {
      e++;
    }
    e = Math.min(visibleCols.length - 1, e + 3);

    const lSpacer = Math.max(0, (colOffsets.offsets[s] || 0) - frozenW);
    const lastEnd = (colOffsets.offsets[e] || 0) + getColWidth(visibleCols[e]);
    const rSpacer = Math.max(0, colOffsets.totalWidth - lastEnd);
    return { startColIdx: s, endColIdx: e, leftSpacer: lSpacer, rightSpacer: rSpacer };
  }, [visibleCols, frozenColCount, colOffsets, scrollPos.left, viewportSize.width, getColWidth]);

  // Clipboard Actions (Ctrl+C, Ctrl+X, Ctrl+V, Paste Values/Formulas/Format)
  const handleCopyOrCut = useCallback(
    async (isCut: boolean) => {
      if (!activeSheet) return;
      const payload = buildClipboardPayload(activeSheet, activeRange, isCut, formulaEngine);
      setClipboardPayload(payload);
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(payload.tsv);
        }
        notify(isCut ? 'Cut selection to clipboard.' : 'Copied selection to clipboard.');
      } catch {
        notify('Copied within DXB OPS (Clipboard Permission Required for external apps).', 'warn');
      }
    },
    [activeSheet, activeRange, formulaEngine, notify]
  );

  const handlePaste = useCallback(
    async (mode: 'all' | 'values' | 'formulas' | 'format' = 'all') => {
      if (!activeSheet) return;
      if (activeSheet.protected) {
        notify(`Sheet "${activeSheet.name}" is protected.`, 'warn');
        return;
      }

      // Check external system clipboard first if user copied from Excel / Google Sheets
      let externalText = '';
      try {
        if (navigator.clipboard?.readText) {
          externalText = await navigator.clipboard.readText();
        }
      } catch {
        // Clipboard permission denied or unavailable in headless/iframe -> use internal payload
      }

      // Prefer internal rich payload if TSV matches external text (or external is empty)
      if (
        clipboardPayload &&
        (!externalText || externalText.trim() === clipboardPayload.tsv.trim())
      ) {
        applyWorkbookChange((wb) =>
          applyInternalClipboardPaste(
            wb,
            activeSheet.id,
            selection.active.row,
            selection.active.col,
            clipboardPayload,
            mode
          )
        );
        if (clipboardPayload.isCut) {
          setClipboardPayload(null);
        }
        notify('Pasted cells.');
        return;
      }

      if (externalText) {
        updateActiveSheet((sheet) =>
          pasteTsvIntoSheet(sheet, selection.active.row, selection.active.col, externalText)
        );
        notify('Pasted external tab-separated rows.');
        return;
      }

      if (clipboardPayload) {
        applyWorkbookChange((wb) =>
          applyInternalClipboardPaste(
            wb,
            activeSheet.id,
            selection.active.row,
            selection.active.col,
            clipboardPayload,
            mode
          )
        );
      } else {
        notify('Clipboard Permission Required or clipboard is empty.', 'warn');
      }
    },
    [activeSheet, applyWorkbookChange, clipboardPayload, notify, selection.active, updateActiveSheet]
  );

  // Style update helper across active selection (+ extraRanges)
  const applyStyleToSelection = useCallback(
    (patch: Partial<CellStyle> | ((cur: CellStyle) => CellStyle)) => {
      if (!activeSheet || activeSheet.protected) return;
      const ranges = [activeRange, ...selection.extraRanges];
      updateActiveSheet((sheet) => {
        const nextCells = { ...sheet.cells };
        ranges.forEach((rng) => {
          const n = normalizeRange(rng);
          // Safety limit for huge full-sheet selections: only style populated or bounded cells
          const cellArea = (n.eRow - n.sRow + 1) * (n.eCol - n.sCol + 1);
          if (cellArea > 5000) {
            Object.entries(nextCells).forEach(([k, cell]) => {
              const p = parseCellRef(k);
              if (p && isCellInRange(p.row, p.col, n)) {
                const curStyle = cell.style || {};
                const nextStyle = typeof patch === 'function' ? patch(curStyle) : { ...curStyle, ...patch };
                nextCells[k] = { ...cell, style: nextStyle };
              }
            });
            return;
          }
          for (let r = n.sRow; r <= n.eRow; r++) {
            for (let c = n.sCol; c <= n.eCol; c++) {
              const k = cellKey(c, r);
              const existing = nextCells[k] || { raw: '' };
              const curStyle = existing.style || {};
              const nextStyle = typeof patch === 'function' ? patch(curStyle) : { ...curStyle, ...patch };
              nextCells[k] = { ...existing, style: nextStyle };
            }
          }
        });
        return { ...sheet, cells: nextCells };
      });
    },
    [activeRange, activeSheet, selection.extraRanges, updateActiveSheet]
  );

  const clearSelectionContents = useCallback(() => {
    if (!activeSheet || activeSheet.protected) return;
    const ranges = [activeRange, ...selection.extraRanges];
    updateActiveSheet((sheet) => {
      const nextCells = { ...sheet.cells };
      Object.entries(nextCells).forEach(([k, cell]) => {
        const p = parseCellRef(k);
        if (p && isCellInAnyRange(p.row, p.col, ranges)) {
          if (cell.style || cell.comment || cell.validation) {
            nextCells[k] = { ...cell, raw: '' };
          } else {
            delete nextCells[k];
          }
        }
      });
      return { ...sheet, cells: nextCells };
    });
  }, [activeRange, activeSheet, selection.extraRanges, updateActiveSheet]);

  const clearSelectionFormatting = useCallback(() => {
    if (!activeSheet || activeSheet.protected) return;
    const ranges = [activeRange, ...selection.extraRanges];
    updateActiveSheet((sheet) => {
      const nextCells = { ...sheet.cells };
      Object.entries(nextCells).forEach(([k, cell]) => {
        const p = parseCellRef(k);
        if (p && isCellInAnyRange(p.row, p.col, ranges)) {
          if (cell.raw === '' && !cell.comment && !cell.validation) {
            delete nextCells[k];
          } else {
            const { style: _s, ...rest } = cell;
            nextCells[k] = { ...rest, raw: cell.raw };
          }
        }
      });
      return { ...sheet, cells: nextCells };
    });
  }, [activeRange, activeSheet, selection.extraRanges, updateActiveSheet]);

  const moveSelection = useCallback(
    (dCol: number, dRow: number, extendRange = false) => {
      if (!activeSheet) return;
      const base = extendRange ? selection.focus : selection.active;
      const nextR = Math.max(0, Math.min(activeSheet.rowCount - 1, base.row + dRow));
      const nextC = Math.max(0, Math.min(activeSheet.colCount - 1, base.col + dCol));
      if (extendRange) {
        setSelection((prev) => ({
          ...prev,
          focus: { row: nextR, col: nextC },
          mode: 'cell',
        }));
      } else {
        setSelection({
          active: { row: nextR, col: nextC },
          anchor: { row: nextR, col: nextC },
          focus: { row: nextR, col: nextC },
          extraRanges: [],
          mode: 'cell',
        });
      }
    },
    [activeSheet, selection.active, selection.focus]
  );

  // Column & row boundary resize (smooth 60fps drag + single undo snapshot on mouseup)
  const handleStartColResize = (col: number, startX: number) => {
    const initialW = getColWidth(col);
    const snapshotBefore = workbook;
    let changed = false;
    const onMove = (ev: MouseEvent) => {
      const nextW = Math.max(48, Math.min(480, initialW + (ev.clientX - startX)));
      if (nextW !== initialW) changed = true;
      setWorkbook((prev) => ({
        ...prev,
        updatedAt: Date.now(),
        sheets: prev.sheets.map((s) =>
          s.id === prev.activeSheetId
            ? { ...s, colWidths: { ...s.colWidths, [col]: nextW } }
            : s
        ),
      }));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (changed) {
        setHistoryPast((past) => [...past.slice(-79), snapshotBefore]);
        setHistoryFuture([]);
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleAutoFitCol = (col: number) => {
    if (!activeSheet) return;
    const width = computeAutoFitColWidth(activeSheet, col, formulaEngine);
    updateActiveSheet((sheet) => ({
      ...sheet,
      colWidths: { ...sheet.colWidths, [col]: width },
    }));
  };

  const handleStartRowResize = (row: number, startY: number) => {
    const initialH = getRowHeight(row);
    const snapshotBefore = workbook;
    let changed = false;
    const onMove = (ev: MouseEvent) => {
      const nextH = Math.max(20, Math.min(200, initialH + (ev.clientY - startY)));
      if (nextH !== initialH) changed = true;
      setWorkbook((prev) => ({
        ...prev,
        updatedAt: Date.now(),
        sheets: prev.sheets.map((s) =>
          s.id === prev.activeSheetId
            ? { ...s, rowHeights: { ...s.rowHeights, [row]: nextH } }
            : s
        ),
      }));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (changed) {
        setHistoryPast((past) => [...past.slice(-79), snapshotBefore]);
        setHistoryFuture([]);
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Global mouseup terminates drag selection or fill handle drag cleanly
  useEffect(() => {
    const onMouseUp = () => {
      if (isSelectingDragRef.current) {
        isSelectingDragRef.current = false;
      }
      if (isFillDraggingRef.current) {
        isFillDraggingRef.current = false;
        if (fillTargetRange && activeSheet) {
          updateActiveSheet((sheet) => fillRangeSeries(sheet, activeRange, fillTargetRange));
          setSelection((prev) => ({
            ...prev,
            anchor: { row: fillTargetRange.sRow, col: fillTargetRange.sCol },
            focus: { row: fillTargetRange.eRow, col: fillTargetRange.eCol },
          }));
        }
        setFillTargetRange(null);
      }
    };
    window.addEventListener('mouseup', onMouseUp);
    return () => window.removeEventListener('mouseup', onMouseUp);
  }, [activeRange, activeSheet, fillTargetRange, updateActiveSheet]);

  // Explicit File Import / Export handlers
  const handleDownloadXlsx = async () => {
    try {
      const buf = await exportWorkbookToXlsxBuffer(workbook);
      const blob = new Blob([buf], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${workbook.name.replace(/\s+/g, '_')}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      notify('Exported .xlsx workbook.');
    } catch (err: any) {
      notify(`Workbook Export Failed: ${err?.message || 'Unable to write .xlsx file'}`, 'error');
    }
  };

  const handleDownloadCsv = () => {
    if (!activeSheet) return;
    try {
      const csv = serializeSheetToCsv(activeSheet, formulaEngine);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeSheet.name.replace(/\s+/g, '_')}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      notify('Exported .csv sheet.');
    } catch (err: any) {
      notify(`Workbook Export Failed: ${err?.message || 'Unable to export CSV'}`, 'error');
    }
  };

  const handleDownloadJson = () => {
    try {
      const blob = new Blob([JSON.stringify(workbook, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${workbook.name.replace(/\s+/g, '_')}.dxb-sheet.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify('Exported JSON workbook backup.');
    } catch (err: any) {
      notify(`Workbook Export Failed: ${err?.message || 'JSON backup error'}`, 'error');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const lower = file.name.toLowerCase();

    try {
      if (lower.endsWith('.xlsx') || lower.endsWith('.xlsm')) {
        const buffer = await file.arrayBuffer();
        const res = await importWorkbookFromXlsxBuffer(buffer, file.name);
        if (res.error || !res.workbook) {
          notify(res.error || 'Workbook Import Failed', 'error');
          return;
        }
        setWorkbook(res.workbook);
        setHistoryPast([]);
        setHistoryFuture([]);
        setSelection({
          active: { row: 0, col: 0 },
          anchor: { row: 0, col: 0 },
          focus: { row: 0, col: 0 },
          extraRanges: [],
          mode: 'cell',
        });
        setRecoveredNotice(false);
        if (res.warnings.length > 0) setShowWarningsModal(true);
        notify(`Imported "${file.name}".`);
      } else if (lower.endsWith('.csv')) {
        const txt = await file.text();
        const res = importWorkbookFromDelimitedText(txt, file.name, ',');
        if (res.error || !res.workbook) {
          notify(res.error || 'Workbook Import Failed', 'error');
          return;
        }
        setWorkbook(res.workbook);
        setHistoryPast([]);
        setHistoryFuture([]);
        setRecoveredNotice(false);
        notify(`Imported CSV "${file.name}".`);
      } else if (lower.endsWith('.tsv') || lower.endsWith('.txt')) {
        const txt = await file.text();
        const res = importWorkbookFromDelimitedText(txt, file.name, '\t');
        if (res.error || !res.workbook) {
          notify(res.error || 'Workbook Import Failed', 'error');
          return;
        }
        setWorkbook(res.workbook);
        setHistoryPast([]);
        setHistoryFuture([]);
        setRecoveredNotice(false);
        notify(`Imported delimited text "${file.name}".`);
      } else if (lower.endsWith('.json')) {
        const txt = await file.text();
        const res = importWorkbookFromJsonBackup(txt);
        if (res.error || !res.workbook) {
          notify(res.error || 'Workbook Import Failed', 'error');
          return;
        }
        setWorkbook(res.workbook);
        setHistoryPast([]);
        setHistoryFuture([]);
        setRecoveredNotice(false);
        notify(`Restored JSON backup "${file.name}".`);
      } else {
        notify('File Format Not Supported. Supported: .xlsx, .xlsm, .csv, .tsv, .txt, .json', 'error');
      }
    } catch (err: any) {
      notify(`Workbook Import Failed: ${err?.message || 'Unexpected file read error'}`, 'error');
    }
  };

  // Explicit operational snapshot imports (kept ephemeral in session memory, excluded from localStorage)
  const handleSyncLiveFlightsSnapshot = async () => {
    // Read the full live feed from the server. The in-page store can hold a
    // smaller snapshot without actual arrival times, which made Arrived = 0.
    let flights = getGlobalLiveFlights();
    try {
      const res = await fetch('/api/live-flights', { headers: { 'Cache-Control': 'no-store' } });
      const data = await res.json();
      if (data?.success && Array.isArray(data?.flights) && data.flights.length > 0) {
        flights = data.flights;
      }
    } catch {
      // Keep the in-page store as a fallback when the server does not answer.
    }
    if (!flights || flights.length === 0) {
      notify('No live AODB flights loaded yet.', 'warn');
      return;
    }
    const trips = IttBusTripStore.getSnapshot();
    const { rows, summary } = buildArrivalSync(flights, trips, syncFilters);
    const airlineLabel = syncFilters.airline === 'BOTH' ? 'EK + FZ' : syncFilters.airline;
    const areaLabel = syncFilters.remoteOnly ? 'Remote arrivals only' : 'All arrivals';
    const statusLabel =
      syncFilters.status === 'ARRIVED'
        ? 'Arrived'
        : syncFilters.status === 'WILL_ARRIVE'
        ? 'Will arrive'
        : 'All statuses';
    const shiftLabel =
      syncFilters.shift === 'MORNING' ? 'Morning (05:00-17:00 GST)' : 'Night (17:00-05:00 GST)';
    const cells: Record<string, CellData> = {};

    cells[cellKey(0, 0)] = { raw: 'ARRIVAL BUS SYNC', style: { bold: true, tint: 'sky' } };
    cells[cellKey(1, 0)] = { raw: `Airline: ${airlineLabel}` };
    cells[cellKey(2, 0)] = { raw: `Area: ${areaLabel}` };
    cells[cellKey(3, 0)] = { raw: `Status: ${statusLabel}` };
    cells[cellKey(4, 0)] = { raw: `Shift: ${shiftLabel}` };

    const summaryCells: [string, string][] = [
      ['TOTAL', String(summary.total)],
      ['ARRIVED', String(summary.arrived)],
      ['WILL ARRIVE', String(summary.willArrive)],
      ['EK ARRIVED', String(summary.ekArrived)],
      ['EK WILL ARRIVE', String(summary.ekWillArrive)],
      ['FZ ARRIVED', String(summary.fzArrived)],
      ['FZ WILL ARRIVE', String(summary.fzWillArrive)],
    ];
    summaryCells.forEach(([label, value], i) => {
      cells[cellKey(i * 2, 1)] = { raw: label, style: { bold: true, tint: 'amber', align: 'center' } };
      cells[cellKey(i * 2 + 1, 1)] = { raw: value, style: { bold: true, align: 'center' } };
    });

    const headerRow = 3;
    const headers = [
      'DATE',
      'FLIGHT NO',
      'AIRLINE',
      'ORIGIN',
      'SCHED',
      'EST/ACT',
      'STAND',
      'GATE',
      'STATUS',
      'FIRST BUS',
      'LAST BUS',
      'BUSES',
    ];
    headers.forEach((h, c) => {
      cells[cellKey(c, headerRow)] = {
        raw: h,
        style: { bold: true, tint: 'sky', align: 'center' },
      };
    });

    rows.forEach((row, i) => {
      const r = headerRow + 1 + i;
      const vals = [
        row.date,
        row.flightNo,
        row.airline,
        row.origin,
        row.sched,
        row.estOrAct,
        row.stand,
        row.gate,
        row.status,
        row.firstBus,
        row.lastBus,
        row.busCount > 0 ? String(row.busCount) : '',
      ];
      vals.forEach((v, c) => {
        if (v) cells[cellKey(c, r)] = { raw: v };
      });
    });

    const newSheet: SheetModel = {
      ...createBlankSheet(`Arrivals Sync (${rows.length})`, `sheet-arrivals-${Date.now()}`, Math.max(DEFAULT_ROWS, headerRow + rows.length + 12), DEFAULT_COLS),
      cells,
      frozenRows: headerRow + 1,
      ephemeralOperationalSnapshot: true,
    };
    applyWorkbookChange((wb) => ({
      ...wb,
      activeSheetId: newSheet.id,
      sheets: [...wb.sheets, newSheet],
    }));
    setShowSyncPopover(false);
    notify(`Synced ${summary.total} arrivals (${summary.arrived} arrived, ${summary.willArrive} will arrive).`);
  };

  const handlePrintSheet = () => {
    if (!activeSheet) return;
    const cols = visibleCols;
    const rows = visibleRows.filter((r) =>
      cols.some((c) => String(formulaEngine.evaluateCell(activeSheet.id, cellKey(c, r)).display ?? '').trim() !== '')
    );
    const title = `${workbook.name} - ${activeSheet.name}`;
    const headHtml = cols
      .map((c) => `<th>${colIndexToLabel(c)}</th>`)
      .join('');
    const bodyHtml = rows
      .map((r) => {
        const tds = cols
          .map((c) => {
            const val = formulaEngine.evaluateCell(activeSheet.id, cellKey(c, r)).display;
            return `<td>${String(val ?? '')
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;')}</td>`;
          })
          .join('');
        return `<tr>${tds}</tr>`;
      })
      .join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"/><title>${title.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</title>
<style>
  @page { size: A4 landscape; margin: 10mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; margin: 0; padding: 12px; }
  h1 { font-size: 14px; margin: 0 0 8px; }
  table { border-collapse: collapse; width: 100%; font-size: 10px; }
  th, td { border: 1px solid #999; padding: 3px 5px; text-align: left; vertical-align: top; }
  th { background: #e5e7eb; font-weight: bold; }
  tr { page-break-inside: avoid; }
</style></head><body><h1>${title.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</h1>
<table><thead><tr><th></th>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table>
<script>window.onload = function(){ window.focus(); window.print(); };</script>
</body></html>`;
    const w = window.open('', '_blank', 'width=1100,height=800');
    if (!w) {
      notify('Print window was blocked by the browser.', 'warn');
      return;
    }
    w.document.open();
    w.document.write(html);
    w.document.close();
  };

  const handleImportActionPlanSnapshot = () => {
    const plans = ECCOperationsService.getActionPlans();
    if (!plans || plans.length === 0) {
      notify('Action Plan has no loaded records yet.', 'warn');
      return;
    }
    const headers = ['Inbound', 'STA', 'Origin', 'Outbound', 'STD', 'Dest', 'Gate', 'Pax', 'Bags', 'Conn(m)', 'Remarks'];
    const cells: Record<string, CellData> = {};
    headers.forEach((h, c) => {
      cells[cellKey(c, 0)] = {
        raw: h,
        style: { bold: true, tint: 'emerald', align: 'center' },
      };
    });
    const slice = plans.slice(0, 80);
    slice.forEach((p, i) => {
      const r = i + 1;
      const vals = [
        p.inboundFlight || '',
        p.sta || '',
        p.origin || '',
        p.outboundFlight || '',
        p.std || '',
        p.destination || '',
        p.outboundGate || p.inboundGate || '',
        String(p.paxCount || 0),
        String(p.bags || 0),
        String(p.connectionMinutes ?? p.connTime ?? ''),
        p.remarks || '',
      ];
      vals.forEach((v, c) => {
        if (v) cells[cellKey(c, r)] = { raw: v };
      });
    });
    const totalRow = slice.length + 1;
    cells[cellKey(6, totalRow)] = { raw: 'TOTAL PAX', style: { bold: true, tint: 'amber', align: 'right' } };
    cells[cellKey(7, totalRow)] = { raw: `=SUM(H2:H${totalRow})`, style: { bold: true, tint: 'amber', align: 'right' } };

    const newSheet: SheetModel = {
      ...createBlankSheet(`Action Plan (${slice.length})`, `sheet-ap-${Date.now()}`, Math.max(DEFAULT_ROWS, totalRow + 10), DEFAULT_COLS),
      cells,
      frozenRows: 1,
      ephemeralOperationalSnapshot: true,
    };
    applyWorkbookChange((wb) => ({
      ...wb,
      activeSheetId: newSheet.id,
      sheets: [...wb.sheets, newSheet],
    }));
    notify(`Loaded ${slice.length} Action Plan rows into session-only snapshot tab.`);
  };

  // Merge lookup map for rendering (placed unconditionally before early returns)
  const mergeLookup = useMemo(() => {
    const anchors = new Map<string, CellRange>();
    const covered = new Set<string>();
    (activeSheet?.merges || []).forEach((m) => {
      const n = normalizeRange(m);
      anchors.set(cellKey(n.sCol, n.sRow), n);
      for (let r = n.sRow; r <= n.eRow; r++) {
        for (let c = n.sCol; c <= n.eCol; c++) {
          if (r !== n.sRow || c !== n.sCol) {
            covered.add(cellKey(c, r));
          }
        }
      }
    });
    return { anchors, covered };
  }, [activeSheet?.merges]);

  const findMatches = useMemo(() => {
    if (!showFindBar || !findText || !activeSheet) return [];
    return findMatchesInSheet(activeSheet, findText);
  }, [activeSheet, findText, showFindBar]);

  // Distinct values in filterPopoverCol (placed unconditionally before early returns)
  const filterColValues = useMemo(() => {
    if (filterPopoverCol === null || !activeSheet) return [];
    const vals = new Set<string>();
    for (let r = 1; r < activeSheet.rowCount; r++) {
      const k = cellKey(filterPopoverCol, r);
      if (activeSheet.cells[k] || r < 30) {
        vals.add(formulaEngine.evaluateCell(activeSheet.id, k).display);
      }
    }
    return Array.from(vals).sort();
  }, [activeSheet, filterPopoverCol, formulaEngine]);

  // Cumulative sticky offsets for frozen rows (top) & frozen columns (left)
  const frozenColLeftMap = useMemo(() => {
    const map = new Map<number, number>();
    let accLeft = 44; // Row-number column width (44px)
    for (let i = 0; i < frozenColCount; i++) {
      const c = visibleCols[i];
      map.set(c, accLeft);
      accLeft += getColWidth(c);
    }
    return map;
  }, [frozenColCount, visibleCols, getColWidth]);

  const frozenRowTopMap = useMemo(() => {
    const map = new Map<number, number>();
    let accTop = 28; // Column header row height (h-7 = 28px)
    for (let i = 0; i < frozenRowCount; i++) {
      const r = visibleRows[i];
      map.set(r, accTop);
      accTop += getRowHeight(r);
    }
    return map;
  }, [frozenRowCount, visibleRows, getRowHeight]);

  // Handle unrecoverable missing workbook or unavailable engine error states explicitly
  if (!workbook || !activeSheet) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center p-6 bg-[var(--theme-surface)] text-[var(--theme-text)] font-mono text-xs gap-3">
        <AlertTriangle className="w-8 h-8 text-amber-500" />
        <div className="font-bold text-sm">Workbook Not Loaded</div>
        <button
          type="button"
          onClick={() => setWorkbook(loadWorkbookDraft().workbook)}
          className="px-3.5 py-2 rounded-lg bg-emerald-600 text-[var(--theme-on-accent)] font-bold cursor-pointer"
        >
          Initialize Blank Workbook
        </button>
      </div>
    );
  }

  if (!formulaEngine.isAvailable()) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center p-6 bg-[var(--theme-surface)] text-[var(--theme-text)] font-mono text-xs gap-2">
        <AlertTriangle className="w-8 h-8 text-rose-500" />
        <div className="font-bold text-sm">Formula Engine Unavailable</div>
        <div className="text-[var(--theme-text-secondary)]">
          Spreadsheet Engine Failed to Initialize fast-formula-parser.
        </div>
      </div>
    );
  }

  const activeCellData = activeSheet.cells[activeCellKey];
  const activeStyle = activeCellData?.style || {};

  const copyIttDetail = (part: 'all' | 'inbound' | 'outbound') => {
    if (!ittBusRowDetail) return;
    const d = ittBusRowDetail;
    const inbound = [
      `BUS NO: ${d.busNo || '—'}`,
      `INBOUND FLIGHT`,
      `Flight: ${d.inboundFlight || '—'}`,
      `STA: ${d.sta || '—'}`,
      `Arrival location: ${d.arrivalLocation || '—'}`,
      `Arrival gate: ${d.arrGate || '—'}`,
    ].join('\n');
    const outbound = [
      `OUTBOUND FLIGHT`,
      `Flight: ${d.outboundFlight || '—'}`,
      `Destination: ${d.destination || '—'}`,
      `ETD: ${d.etd || '—'}`,
      `Departure gate: ${d.depGate || '—'}`,
      `Route: ${d.route || '—'}`,
      `Status: ${d.status || '—'}`,
      `PAX: ${d.pax || '—'}`,
      `Escort: ${d.escort || '—'}`,
      `MCT (min): ${d.mct || '—'}`,
      `Min left to departure: ${d.remaining || '—'}`,
      `Released at: ${d.releasedAt || '—'}`,
      `Auto arrival: ${d.arrivedAt || '—'}`,
      `RTT (min): ${d.rtt || '—'}`,
      `Remarks: ${d.notes || '—'}`,
    ].join('\n');
    const text = part === 'inbound' ? inbound : part === 'outbound' ? outbound : `${inbound}\n\n${outbound}`;
    const done = () => {
      setIttCopied(part);
      window.setTimeout(() => setIttCopied(''), 1600);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(done);
    } else {
      done();
    }
  };

  // ITT BUS row detail: show inbound and outbound flight details for the clicked row.
  const ittBusRowDetail = (() => {
    if (activeSheet.name !== ITT_BUS_EXCEL_SHEET_NAME) return null;
    const row = activeRange.sRow;
    if (row <= 0) return null;
    const cell = (col: number) => String(activeSheet.cells[cellKey(col, row)]?.raw ?? '').trim();
    const flightText = cell(3);
    if (!flightText) return null;
    const parts = flightText.split('+').map((p) => p.trim()).filter(Boolean);
    const inboundFlight = parts.length > 1 ? parts[0] : '';
    const outboundFlight = parts.length > 1 ? parts.slice(1).join('+') : parts[0] || '';
    const staEtd = cell(9).split('/').map((p) => p.trim());
    const hasSplit = staEtd.length === 2;
    return {
      row,
      busNo: cell(0),
      inboundFlight,
      outboundFlight,
      destination: cell(2),
      arrGate: cell(5),
      depGate: cell(6),
      route: cell(7),
      pax: cell(8),
      sta: hasSplit ? staEtd[0] : cell(9),
      etd: hasSplit ? staEtd[1] : '',
      escort: cell(10),
      notes: cell(11),
      arrivalLocation: cell(12),
      mct: cell(4),
      remaining: cell(17),
      status: cell(14),
      releasedAt: cell(1),
      arrivedAt: cell(16),
      rtt: cell(15),
    };
  })();
  const activeRawValue = editingCell === activeCellKey ? editDraft : activeCellData?.raw ?? '';
  const activeEval = formulaEngine.evaluateCell(activeSheet.id, activeCellKey);

  const handleToggleMerge = (merge: boolean) => {
    if (activeSheet.protected) return;
    if (merge) {
      if (activeRange.sRow === activeRange.eRow && activeRange.sCol === activeRange.eCol) return;
      updateActiveSheet((sheet) => ({
        ...sheet,
        merges: [
          ...(sheet.merges || []).filter(
            (m) =>
              m.eRow < activeRange.sRow ||
              m.sRow > activeRange.eRow ||
              m.eCol < activeRange.sCol ||
              m.sCol > activeRange.eCol
          ),
          activeRange,
        ],
      }));
      notify('Merged selected cells.');
    } else {
      updateActiveSheet((sheet) => ({
        ...sheet,
        merges: (sheet.merges || []).filter(
          (m) =>
            m.eRow < activeRange.sRow ||
            m.sRow > activeRange.eRow ||
            m.eCol < activeRange.sCol ||
            m.sCol > activeRange.eCol
        ),
      }));
      notify('Unmerged cells.');
    }
  };

  const jumpToFindMatch = (idx: number) => {
    if (findMatches.length === 0) return;
    const safeIdx = ((idx % findMatches.length) + findMatches.length) % findMatches.length;
    setFindIndex(safeIdx);
    const m = findMatches[safeIdx];
    setSelection({
      active: { row: m.row, col: m.col },
      anchor: { row: m.row, col: m.col },
      focus: { row: m.row, col: m.col },
      extraRanges: [],
      mode: 'cell',
    });
  };

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Allow normal browser typing inside Formula Bar, Name Box, Find Box, or Cell Editor
    const targetTag = (e.target as HTMLElement)?.tagName;
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT') {
      return;
    }
    if (editingCell) return;

    const mod = e.ctrlKey || e.metaKey;

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setCellContextMenu(null);
      setSheetMenu(null);
      setShowFileMenu(false);
      setFilterPopoverCol(null);
      setFormatPainterStyle(null);
      return;
    }

    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) handleRedo();
      else handleUndo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      e.stopPropagation();
      handleRedo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      e.stopPropagation();
      handleCopyOrCut(false);
      return;
    }
    if (mod && e.key.toLowerCase() === 'x') {
      e.preventDefault();
      e.stopPropagation();
      handleCopyOrCut(true);
      return;
    }
    if (mod && e.key.toLowerCase() === 'v') {
      e.preventDefault();
      e.stopPropagation();
      handlePaste(e.shiftKey ? 'values' : 'all');
      return;
    }
    if (mod && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      e.stopPropagation();
      setShowFindBar(true);
      return;
    }
    if (mod && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      e.stopPropagation();
      if (activeRange.eRow > activeRange.sRow) {
        const firstRowRange = { ...activeRange, eRow: activeRange.sRow };
        updateActiveSheet((sh) => fillRangeSeries(sh, firstRowRange, activeRange));
      } else if (selection.active.row > 0) {
        const src = {
          sRow: selection.active.row - 1,
          sCol: selection.active.col,
          eRow: selection.active.row - 1,
          eCol: selection.active.col,
        };
        updateActiveSheet((sh) => fillRangeSeries(sh, src, { ...src, eRow: selection.active.row }));
      }
      return;
    }
    if (mod && e.key.toLowerCase() === 'r') {
      e.preventDefault();
      e.stopPropagation();
      if (activeRange.eCol > activeRange.sCol) {
        const firstColRange = { ...activeRange, eCol: activeRange.sCol };
        updateActiveSheet((sh) => fillRangeSeries(sh, firstColRange, activeRange));
      } else if (selection.active.col > 0) {
        const src = {
          sRow: selection.active.row,
          sCol: selection.active.col - 1,
          eRow: selection.active.row,
          eCol: selection.active.col - 1,
        };
        updateActiveSheet((sh) => fillRangeSeries(sh, src, { ...src, eCol: selection.active.col }));
      }
      return;
    }
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      e.stopPropagation();
      const res = saveWorkbookDraft(workbook);
      setSaveStatus(res.ok ? 'saved' : 'save_failed');
      setHasUnsavedDraft(!res.ok);
      notify(res.ok ? 'Saved user workbook draft.' : `Save Failed: ${res.error}`, res.ok ? 'info' : 'error');
      return;
    }
    if (mod && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      applyStyleToSelection({ bold: !activeStyle.bold });
      return;
    }
    if (mod && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      applyStyleToSelection({ italic: !activeStyle.italic });
      return;
    }
    if (mod && e.key.toLowerCase() === 'u') {
      e.preventDefault();
      applyStyleToSelection({ underline: !activeStyle.underline });
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveSelection(0, -1, e.shiftKey);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveSelection(0, 1, e.shiftKey);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      moveSelection(-1, 0, e.shiftKey);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      moveSelection(1, 0, e.shiftKey);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      moveSelection(e.shiftKey ? -1 : 1, 0, false);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) moveSelection(0, -1, false);
      else startEditingCell(selection.active.row, selection.active.col);
    } else if (e.key === 'F2') {
      e.preventDefault();
      startEditingCell(selection.active.row, selection.active.col);
    } else if (e.key === 'Home') {
      e.preventDefault();
      if (mod) {
        setSelection({
          active: { row: 0, col: 0 },
          anchor: { row: 0, col: 0 },
          focus: { row: 0, col: 0 },
          extraRanges: [],
          mode: 'cell',
        });
      } else {
        setSelection((prev) => ({
          ...prev,
          active: { row: prev.active.row, col: 0 },
          anchor: { row: prev.active.row, col: 0 },
          focus: { row: prev.active.row, col: 0 },
          extraRanges: [],
        }));
      }
    } else if (e.key === 'End') {
      e.preventDefault();
      if (mod) {
        let maxR = 0;
        let maxC = 0;
        Object.keys(activeSheet.cells).forEach((k) => {
          const p = parseCellRef(k);
          if (p) {
            if (p.row > maxR) maxR = p.row;
            if (p.col > maxC) maxC = p.col;
          }
        });
        setSelection({
          active: { row: maxR, col: maxC },
          anchor: { row: maxR, col: maxC },
          focus: { row: maxR, col: maxC },
          extraRanges: [],
          mode: 'cell',
        });
      } else {
        setSelection((prev) => ({
          ...prev,
          active: { row: prev.active.row, col: activeSheet.colCount - 1 },
          anchor: { row: prev.active.row, col: activeSheet.colCount - 1 },
          focus: { row: prev.active.row, col: activeSheet.colCount - 1 },
          extraRanges: [],
        }));
      }
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      moveSelection(0, 15, e.shiftKey);
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      moveSelection(0, -15, e.shiftKey);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      clearSelectionContents();
    } else if (e.key.length === 1 && !mod && !e.altKey) {
      e.preventDefault();
      startEditingCell(selection.active.row, selection.active.col, e.key);
    }
  };

  const hiddenSheetsList = workbook.sheets.filter((s) => s.hidden);

  // Render helper for a single grid cell
  const renderGridCell = (r: number, c: number, isFrozenRow: boolean, isFrozenCol: boolean) => {
    const k = cellKey(c, r);
    if (mergeLookup.covered.has(k)) return null;
    const mergeSpan = mergeLookup.anchors.get(k);

    const isActive = selection.active.row === r && selection.active.col === c;
    const isInSelection = isCellInRange(r, c, activeRange) || isCellInAnyRange(r, c, selection.extraRanges);
    const isFillPreview = fillTargetRange ? isCellInRange(r, c, fillTargetRange) && !isInSelection : false;
    const isEditing = editingCell === k;
    const isRangeBottomRight =
      r === activeRange.eRow &&
      c === activeRange.eCol &&
      !isEditing;

    const cell = activeSheet.cells[k];
    const evalRes = formulaEngine.evaluateCell(activeSheet.id, k);
    const st = cell?.style || {};
    const condOverride = evaluateConditionalFormatStyle(
      activeSheet,
      r,
      c,
      Array.isArray(evalRes.value) ? evalRes.display : evalRes.value,
      evalRes.display,
      duplicateKeys
    );

    const effectiveFill =
      condOverride?.fillColor ||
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
    const effectiveText = condOverride?.textColor || st.textColor;
    const effectiveBold = condOverride?.bold ?? st.bold;

    const isNum = evalRes.type === 'number';
    const alignClass =
      st.align === 'center'
        ? 'text-center'
        : st.align === 'right' || (!st.align && isNum)
        ? 'text-right'
        : 'text-left';

    const vAlignClass =
      st.vAlign === 'top' ? 'align-top' : st.vAlign === 'bottom' ? 'align-bottom' : 'align-middle';

    const borderStyle: React.CSSProperties = {};
    if (effectiveFill) borderStyle.backgroundColor = effectiveFill;
    if (effectiveText) borderStyle.color = effectiveText;
    if (st.fontFamily) borderStyle.fontFamily = st.fontFamily;
    if (st.fontSize) borderStyle.fontSize = `${st.fontSize}px`;
    if (st.borders?.top) borderStyle.borderTop = `${st.borders.top === 'medium' ? '2px' : '1px'} solid #334155`;
    if (st.borders?.right) borderStyle.borderRight = `${st.borders.right === 'medium' ? '2px' : '1px'} solid #334155`;
    if (st.borders?.bottom) borderStyle.borderBottom = `${st.borders.bottom === 'medium' ? '2px' : '1px'} solid #334155`;
    if (st.borders?.left) borderStyle.borderLeft = `${st.borders.left === 'medium' ? '2px' : '1px'} solid #334155`;

    const stickyStyle: React.CSSProperties = {
      width: `${getColWidth(c)}px`,
      minWidth: `${getColWidth(c)}px`,
      height: `${getRowHeight(r)}px`,
      ...(isFrozenRow || isFrozenCol
        ? {
            position: 'sticky',
            top: isFrozenRow ? `${frozenRowTopMap.get(r) ?? 28}px` : undefined,
            left: isFrozenCol ? `${frozenColLeftMap.get(c) ?? 44}px` : undefined,
            zIndex: isFrozenRow && isFrozenCol ? 35 : isFrozenRow ? 25 : 22,
          }
        : {}),
      ...borderStyle,
    };

    return (
      <td
        key={k}
        colSpan={mergeSpan ? mergeSpan.eCol - mergeSpan.sCol + 1 : undefined}
        rowSpan={mergeSpan ? mergeSpan.eRow - mergeSpan.sRow + 1 : undefined}
        style={stickyStyle}
        title={cell?.comment ? `Note: ${cell.comment}` : evalRes.error || undefined}
        onMouseDown={(e) => {
          if (e.button === 2) return;
          setCellContextMenu(null);
          setSheetMenu(null);
          if (editingCell && editingCell !== k) {
            commitCellEdit(editingCell, editDraft);
            setEditingCell(null);
          }

          if (formatPainterStyle) {
            updateActiveSheet((sh) => ({
              ...sh,
              cells: {
                ...sh.cells,
                [k]: { ...(sh.cells[k] || { raw: '' }), style: { ...formatPainterStyle } },
              },
            }));
            setFormatPainterStyle(null);
            return;
          }

          if (e.shiftKey) {
            setSelection((prev) => ({ ...prev, focus: { row: r, col: c }, mode: 'cell' }));
          } else if (e.ctrlKey || e.metaKey) {
            setSelection((prev) => ({
              ...prev,
              active: { row: r, col: c },
              extraRanges: [...prev.extraRanges, activeRange],
              anchor: { row: r, col: c },
              focus: { row: r, col: c },
              mode: 'cell',
            }));
          } else {
            isSelectingDragRef.current = true;
            setSelection({
              active: { row: r, col: c },
              anchor: { row: r, col: c },
              focus: { row: r, col: c },
              extraRanges: [],
              mode: 'cell',
            });
            if (activeSheet.name === ITT_BUS_EXCEL_SHEET_NAME && r > 0) {
              setIttDetailOpen(true);
            }
          }
        }}
        onMouseEnter={() => {
          if (isSelectingDragRef.current) {
            setSelection((prev) => ({ ...prev, focus: { row: r, col: c } }));
          } else if (isFillDraggingRef.current) {
            setFillTargetRange({
              sRow: Math.min(activeRange.sRow, r),
              sCol: Math.min(activeRange.sCol, c),
              eRow: Math.max(activeRange.eRow, r),
              eCol: Math.max(activeRange.eCol, c),
            });
          }
        }}
        onDoubleClick={() => startEditingCell(r, c)}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!isInSelection) {
            setSelection({
              active: { row: r, col: c },
              anchor: { row: r, col: c },
              focus: { row: r, col: c },
              extraRanges: [],
              mode: 'cell',
            });
          }
          setCellContextMenu({ x: e.clientX, y: e.clientY, row: r, col: c });
        }}
        className={`border px-1.5 relative cursor-cell tabular-nums select-none ${vAlignClass} ${
          isFrozenRow || isFrozenCol ? 'z-20' : ''
        } dxb-sheet-cell ${isInSelection ? 'dxb-sheet-cell-selected' : ''} ${
          isActive ? 'dxb-sheet-cell-active' : ''
        } ${isFillPreview ? 'dxb-sheet-cell-fill-preview' : ''}`}
      >
        {cell?.comment && (
          <span
            className="absolute top-0 right-0 w-0 h-0 border-t-[6px] border-t-amber-500 border-l-[6px] border-l-transparent pointer-events-none"
            title={cell.comment}
          />
        )}

        {isEditing ? (
          <textarea
            ref={cellEditorRef}
            data-spreadsheet-editor="true"
            value={editDraft}
            onChange={(e) => setEditDraft(e.target.value)}
            onBlur={() => {
              commitCellEdit(k, editDraft);
              setEditingCell(null);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' && !e.altKey && !e.shiftKey) {
                e.preventDefault();
                if (commitCellEdit(k, editDraft)) {
                  setEditingCell(null);
                  moveSelection(0, 1, false);
                  gridContainerRef.current?.focus();
                }
              } else if (e.key === 'Enter' && e.altKey) {
                e.preventDefault();
                setEditDraft((d) => `${d}\n`);
              } else if (e.key === 'Tab') {
                e.preventDefault();
                if (commitCellEdit(k, editDraft)) {
                  setEditingCell(null);
                  moveSelection(e.shiftKey ? -1 : 1, 0, false);
                  gridContainerRef.current?.focus();
                }
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setEditingCell(null);
                gridContainerRef.current?.focus();
              }
            }}
            className="w-full h-full min-h-[24px] resize-none border-0 bg-[var(--theme-input)] text-[var(--theme-text)] text-xs font-mono p-0.5 focus:outline-none"
          />
        ) : (
          <div
            className={`text-xs leading-snug ${alignClass} ${
              st.wrapText ? 'whitespace-pre-wrap break-words' : 'truncate whitespace-nowrap'
            } ${effectiveBold ? 'font-bold' : 'font-normal'} ${st.italic ? 'italic' : ''} ${
              st.underline ? 'underline' : ''
            } ${evalRes.error ? 'text-rose-600 font-bold' : ''}`}
          >
            {evalRes.display}
          </div>
        )}

        {/* Validation List Quick Picker when active cell has list rule */}
        {isActive && !isEditing && cell?.validation?.type === 'list' && cell.validation.items && (
          <select
            aria-label={`List validation for ${k}`}
            value={cell.raw}
            onChange={(e) => commitCellEdit(k, e.target.value)}
            className="absolute right-0.5 top-1/2 -translate-y-1/2 w-4 h-4 opacity-80 bg-[var(--theme-card)] border border-[var(--theme-border)] rounded text-[10px] cursor-pointer"
          >
            <option value="">—</option>
            {cell.validation.items.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        )}

        {/* Drag Fill Handle */}
        {isRangeBottomRight && (
          <div
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              isFillDraggingRef.current = true;
              setFillTargetRange(activeRange);
            }}
            title="Drag to fill series or copy formulas"
            className="absolute -bottom-1 -right-1 w-2.5 h-2.5 bg-emerald-600 border border-[var(--theme-surface)] cursor-crosshair z-30"
          />
        )}
      </td>
    );
  };

  return (
    <div
      className="flex flex-col h-full w-full bg-[var(--theme-surface)] text-[var(--theme-text)] overflow-hidden relative"
      onClick={() => {
        setCellContextMenu(null);
        setSheetMenu(null);
      }}
    >
      {/* Hidden File Input (.xlsx, .xlsm, .csv, .tsv, .txt, .json) */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xlsm,.csv,.tsv,.txt,.json"
        onChange={handleImportFile}
        className="hidden"
      />

      {/* Top Row: Workbook Title, Save Status, File Operations, Operational Snapshots */}
      <div className="px-2.5 py-1.5 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] flex items-center justify-between gap-2 overflow-x-auto scrollbar-none shrink-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-500 flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-4 h-4" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-extrabold font-mono text-[var(--theme-text)] truncate max-w-[160px]">
              {workbook.name}
            </span>
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border ${
                saveStatus === 'save_failed'
                  ? 'bg-rose-500/15 text-rose-500 border-rose-500/40'
                  : saveStatus === 'saving'
                  ? 'bg-amber-500/15 text-amber-500 border-amber-500/40'
                  : 'bg-emerald-500/15 text-emerald-500 border-emerald-500/40'
              }`}
            >
              {saveStatus === 'saving'
                ? 'SAVING...'
                : saveStatus === 'save_failed'
                ? 'SAVE FAILED'
                : saveStatus === 'saved'
                ? 'SAVED'
                : 'READY'}
            </span>
            {activeSheet.ephemeralOperationalSnapshot && (
              <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-sky-500/15 text-sky-500 border border-sky-500/40">
                SESSION SNAPSHOT
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0 relative">
          <div className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowFileMenu((v) => !v);
              }}
              className="px-2.5 py-1 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[11px] font-mono font-bold cursor-pointer whitespace-nowrap"
            >
              File ▾
            </button>
            {showFileMenu && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="fixed sm:absolute left-2 sm:left-0 top-24 sm:top-full mt-1 w-60 bg-[var(--theme-modal)] border border-[var(--theme-border)] rounded-xl shadow-2xl z-[9999] py-1 text-xs font-mono"
              >
                <button
                  type="button"
                  onClick={() => {
                    const fresh = createBlankSheet('Sheet 1', 'sheet-1');
                    setWorkbook({
                      id: `wb-${Date.now()}`,
                      name: 'Untitled Workbook',
                      activeSheetId: fresh.id,
                      sheets: [fresh],
                      deletedSheets: [],
                      updatedAt: Date.now(),
                      version: 1,
                      sourceKind: 'new_blank',
                      compatibilityWarnings: [],
                    });
                    setHistoryPast([]);
                    setHistoryFuture([]);
                    setRecoveredNotice(false);
                    setShowFileMenu(false);
                    notify('Created new blank workbook.');
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--theme-hover)] flex items-center gap-2 cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5 text-emerald-500" /> New Workbook
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowFileMenu(false);
                    fileInputRef.current?.click();
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--theme-hover)] flex items-center gap-2 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-sky-500" /> Open / Import (.xlsx, .csv, .tsv, .json)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const res = saveWorkbookDraft(workbook);
                    setSaveStatus(res.ok ? 'saved' : 'save_failed');
                    setHasUnsavedDraft(!res.ok);
                    setShowFileMenu(false);
                    notify(res.ok ? 'Saved user workbook draft.' : `Save Failed: ${res.error}`, res.ok ? 'info' : 'error');
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--theme-hover)] flex items-center gap-2 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5 text-amber-500" /> Save Draft Now
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSaveAsName(workbook.name);
                    setSaveAsModalOpen(true);
                    setShowFileMenu(false);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--theme-hover)] flex items-center gap-2 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5 text-purple-500" /> Save As / Rename Workbook
                </button>
                <div className="my-1 border-t border-[var(--theme-border)]" />
                <button
                  type="button"
                  onClick={() => {
                    setShowFileMenu(false);
                    handleDownloadXlsx();
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--theme-hover)] flex items-center gap-2 cursor-pointer font-bold text-emerald-500"
                >
                  <Download className="w-3.5 h-3.5" /> Export .xlsx (Excel / Sheets)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowFileMenu(false);
                    handleDownloadCsv();
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--theme-hover)] flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-sky-500" /> Export Active Sheet (.csv)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowFileMenu(false);
                    handleDownloadJson();
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--theme-hover)] flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-amber-500" /> Export JSON Backup
                </button>
                <div className="my-1 border-t border-[var(--theme-border)]" />
                <button
                  type="button"
                  onClick={() => {
                    setShowFileMenu(false);
                    handlePrintSheet();
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--theme-hover)] flex items-center gap-2 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-sky-500" /> Print Active Sheet
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowFileMenu(false);
                    setShowCompatModal(true);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--theme-hover)] flex items-center gap-2 cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-sky-500" /> Compatibility & Cloud Status
                </button>
              </div>
            )}
          </div>

          <div className="relative">
            <button
              ref={syncBtnRef}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowFileMenu(false);
                const rect = e.currentTarget.getBoundingClientRect();
                const width = 256;
                const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
                setSyncPopoverPos({ top: rect.bottom + 4, left });
                setShowSyncPopover((v) => !v);
              }}
              className="px-2 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-500 text-[11px] font-mono font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              title="Sync live arrivals using the selected filters"
            >
              <Plane className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sync Flights</span>
            </button>
            {showSyncPopover && (
              <div
                onClick={(e) => e.stopPropagation()}
                style={{ top: syncPopoverPos.top, left: syncPopoverPos.left }}
                className="fixed w-64 max-h-[70vh] overflow-y-auto bg-[var(--theme-modal)] border border-[var(--theme-border)] rounded-xl shadow-2xl z-[9999] p-3 text-[11px] font-mono space-y-2"
              >
                <div className="font-bold text-sky-500">Sync Flights - Filters</div>
                <label className="block space-y-1">
                  <span className="text-[var(--theme-text-secondary)]">Airline</span>
                  <select
                    value={syncFilters.airline}
                    onChange={(e) =>
                      setSyncFilters((f) => ({ ...f, airline: e.target.value as SyncAirlineFilter }))
                    }
                    className="w-full px-2 py-1 rounded border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] text-[11px]"
                  >
                    <option value="BOTH">EK + FZ (Both)</option>
                    <option value="EK">EK only</option>
                    <option value="FZ">FZ only</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[var(--theme-text-secondary)]">Flight status</span>
                  <select
                    value={syncFilters.status}
                    onChange={(e) =>
                      setSyncFilters((f) => ({ ...f, status: e.target.value as SyncStatusFilter }))
                    }
                    className="w-full px-2 py-1 rounded border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] text-[11px]"
                  >
                    <option value="ALL">Arrived + Will arrive</option>
                    <option value="ARRIVED">Arrived only</option>
                    <option value="WILL_ARRIVE">Will arrive only</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[var(--theme-text-secondary)]">Shift</span>
                  <select
                    value={syncFilters.shift}
                    onChange={(e) =>
                      setSyncFilters((f) => ({ ...f, shift: e.target.value as SyncShiftFilter }))
                    }
                    className="w-full px-2 py-1 rounded border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] text-[11px]"
                  >
                    <option value="MORNING">Morning (05:00-17:00)</option>
                    <option value="NIGHT">Night (17:00-05:00)</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncFilters.remoteOnly}
                    onChange={(e) => setSyncFilters((f) => ({ ...f, remoteOnly: e.target.checked }))}
                  />
                  <span>Remote arrivals only</span>
                </label>
                <button
                  type="button"
                  onClick={handleSyncLiveFlightsSnapshot}
                  className="w-full px-2 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-[var(--theme-on-accent)] font-bold cursor-pointer"
                >
                  Sync Now
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleImportActionPlanSnapshot}
            className="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-500 text-[11px] font-mono font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
            title="Import Action Plan snapshot into a separate session-only sheet"
          >
            <ClipboardList className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Action Plan</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-2 py-1 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[11px] font-mono font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
            title="Import .xlsx / .csv / .tsv / .json"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Import</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadXlsx}
            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[var(--theme-on-accent)] text-[11px] font-mono font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
            title="Export workbook as .xlsx"
          >
            <Download className="w-3.5 h-3.5" />
            <span>.XLSX</span>
          </button>

          <button
            type="button"
            onClick={handlePrintSheet}
            className="px-2 py-1 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[11px] font-mono font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
            title="Print the current sheet"
          >
            <Printer className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Print</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCompatModal(true)}
            className="p-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-sky-500 cursor-pointer"
            title="Formula Compatibility & Cloud Connector Status"
          >
            <HelpCircle className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Recovered Draft or Compatibility Warning Strip */}
      {(recoveredNotice || (workbook.compatibilityWarnings && workbook.compatibilityWarnings.length > 0)) && (
        <div className="px-3 py-1 bg-amber-500/10 border-b border-amber-500/30 flex items-center justify-between gap-2 text-[11px] font-mono shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span className="truncate">
              {recoveredNotice
                ? 'Recovered Unsaved Draft from your local browser workspace (user workbook state only).'
                : workbook.compatibilityWarnings[0]}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {workbook.compatibilityWarnings?.length > 0 && (
              <button
                type="button"
                onClick={() => setShowWarningsModal(true)}
                className="underline font-bold text-amber-500 cursor-pointer"
              >
                Details ({workbook.compatibilityWarnings.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setRecoveredNotice(false)}
              className="text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Formatting & Data Toolbar */}
      <div className="px-2.5 py-1 bg-[var(--theme-card)] border-b border-[var(--theme-border)] flex items-center gap-1 overflow-x-auto scrollbar-none shrink-0 text-xs">
        <button
          type="button"
          onClick={handleUndo}
          disabled={historyPast.length === 0}
          className="p-1.5 rounded border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] disabled:opacity-40 cursor-pointer"
          title="Undo (Ctrl+Z)"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleRedo}
          disabled={historyFuture.length === 0}
          className="p-1.5 rounded border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] disabled:opacity-40 cursor-pointer"
          title="Redo (Ctrl+Y)"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 bg-[var(--theme-border)] mx-0.5 shrink-0" />

        <button
          type="button"
          onClick={() => handleCopyOrCut(false)}
          className="p-1.5 rounded border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] cursor-pointer"
          title="Copy (Ctrl+C)"
        >
          <Copy className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => handleCopyOrCut(true)}
          className="p-1.5 rounded border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] cursor-pointer"
          title="Cut (Ctrl+X)"
        >
          <Scissors className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => handlePaste('all')}
          className="p-1.5 rounded border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] cursor-pointer"
          title="Paste (Ctrl+V)"
        >
          <ClipboardPaste className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            if (formatPainterStyle) setFormatPainterStyle(null);
            else setFormatPainterStyle({ ...activeStyle });
          }}
          className={`p-1.5 rounded border cursor-pointer ${
            formatPainterStyle
              ? 'bg-amber-500 text-[var(--theme-on-warning)] border-amber-400'
              : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)]'
          }`}
          title="Format Painter (click then click destination cell)"
        >
          <Paintbrush className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 bg-[var(--theme-border)] mx-0.5 shrink-0" />

        <select
          aria-label="Font Family"
          value={activeStyle.fontFamily || 'Calibri'}
          onChange={(e) => applyStyleToSelection({ fontFamily: e.target.value })}
          className="px-1.5 py-1 rounded bg-[var(--theme-input)] border border-[var(--theme-border)] text-[11px] font-mono"
        >
          <option value="Calibri">Calibri</option>
          <option value="Arial">Arial</option>
          <option value="JetBrains Mono">Mono</option>
          <option value="Georgia">Georgia</option>
        </select>

        <select
          aria-label="Font Size"
          value={activeStyle.fontSize || 12}
          onChange={(e) => applyStyleToSelection({ fontSize: Number(e.target.value) })}
          className="px-1 py-1 rounded bg-[var(--theme-input)] border border-[var(--theme-border)] text-[11px] font-mono w-14"
        >
          {[10, 11, 12, 14, 16, 18, 24].map((sz) => (
            <option key={sz} value={sz}>
              {sz}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => applyStyleToSelection({ bold: !activeStyle.bold })}
          className={`p-1.5 rounded border cursor-pointer ${
            activeStyle.bold
              ? 'bg-amber-500 text-[var(--theme-on-warning)] border-amber-400'
              : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)]'
          }`}
          title="Bold (Ctrl+B)"
        >
          <Bold className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => applyStyleToSelection({ italic: !activeStyle.italic })}
          className={`p-1.5 rounded border cursor-pointer ${
            activeStyle.italic
              ? 'bg-amber-500 text-[var(--theme-on-warning)] border-amber-400'
              : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)]'
          }`}
          title="Italic (Ctrl+I)"
        >
          <Italic className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => applyStyleToSelection({ underline: !activeStyle.underline })}
          className={`p-1.5 rounded border cursor-pointer ${
            activeStyle.underline
              ? 'bg-amber-500 text-[var(--theme-on-warning)] border-amber-400'
              : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)]'
          }`}
          title="Underline (Ctrl+U)"
        >
          <Underline className="w-3.5 h-3.5" />
        </button>

        {/* Text Color Picker */}
        <select
          aria-label="Text Color"
          value={activeStyle.textColor || '#334155'}
          onChange={(e) => applyStyleToSelection({ textColor: e.target.value })}
          className="px-1 py-1 rounded bg-[var(--theme-input)] border border-[var(--theme-border)] text-[10px] font-mono"
          title="Text Color"
        >
          {TEXT_PALETTE.map((hex) => (
            <option key={hex} value={hex}>
              A:{hex}
            </option>
          ))}
        </select>

        {/* Fill Color Picker */}
        <select
          aria-label="Fill Color"
          value={activeStyle.fillColor || '#ffffff'}
          onChange={(e) => applyStyleToSelection({ fillColor: e.target.value, tint: undefined })}
          className="px-1 py-1 rounded bg-[var(--theme-input)] border border-[var(--theme-border)] text-[10px] font-mono"
          title="Cell Fill Color"
        >
          {FILL_PALETTE.map((hex) => (
            <option key={hex} value={hex}>
              Fill:{hex === '#ffffff' ? 'Clear' : hex}
            </option>
          ))}
        </select>

        <div className="w-px h-4 bg-[var(--theme-border)] mx-0.5 shrink-0" />

        {(['left', 'center', 'right'] as const).map((al) => {
          const Icon = al === 'left' ? AlignLeft : al === 'center' ? AlignCenter : AlignRight;
          return (
            <button
              key={al}
              type="button"
              onClick={() => applyStyleToSelection({ align: al })}
              className={`p-1.5 rounded border cursor-pointer ${
                activeStyle.align === al
                  ? 'bg-sky-500 text-[var(--theme-on-accent)] border-sky-400'
                  : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)]'
              }`}
              title={`Align ${al}`}
            >
              <Icon className="w-3.5 h-3.5" />
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => applyStyleToSelection({ wrapText: !activeStyle.wrapText })}
          className={`p-1.5 rounded border cursor-pointer ${
            activeStyle.wrapText
              ? 'bg-emerald-500 text-[var(--theme-on-accent)] border-emerald-400'
              : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)]'
          }`}
          title="Wrap Text"
        >
          <WrapText className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() =>
            applyStyleToSelection((cur) => ({
              ...cur,
              borders: cur.borders ? undefined : { top: 'thin', right: 'thin', bottom: 'thin', left: 'thin' },
            }))
          }
          className={`p-1.5 rounded border cursor-pointer ${
            activeStyle.borders
              ? 'bg-sky-500/20 text-sky-500 border-sky-500'
              : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)]'
          }`}
          title="Toggle Cell Borders"
        >
          <Grid className="w-3.5 h-3.5" />
        </button>

        {/* Number Format */}
        <select
          aria-label="Number Format"
          value={activeStyle.numFmt || 'General'}
          onChange={(e) => applyStyleToSelection({ numFmt: e.target.value })}
          className="px-1.5 py-1 rounded bg-[var(--theme-input)] border border-[var(--theme-border)] text-[11px] font-mono"
          title="Number / Date / Currency Format"
        >
          <option value="General">General</option>
          <option value="#,##0.00">Number (1,234.56)</option>
          <option value="0.00%">Percent (0.00%)</option>
          <option value="$#,##0.00">Currency ($)</option>
          <option value="yyyy-mm-dd">Date (YYYY-MM-DD)</option>
          <option value="hh:mm">Time (HH:MM)</option>
          <option value="yyyy-mm-dd hh:mm">Date-Time</option>
          <option value="@">Plain Text</option>
        </select>

        <button
          type="button"
          onClick={() =>
            applyStyleToSelection((cur) => ({ ...cur, decimals: Math.max(0, (cur.decimals ?? 2) - 1) }))
          }
          className="px-1.5 py-1 rounded border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] text-[10px] font-mono cursor-pointer"
          title="Decrease Decimal Places"
        >
          .0←
        </button>
        <button
          type="button"
          onClick={() =>
            applyStyleToSelection((cur) => ({ ...cur, decimals: Math.min(6, (cur.decimals ?? 1) + 1) }))
          }
          className="px-1.5 py-1 rounded border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] text-[10px] font-mono cursor-pointer"
          title="Increase Decimal Places"
        >
          →.00
        </button>

        <button
          type="button"
          onClick={() => handleToggleMerge(true)}
          className="p-1.5 rounded border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] cursor-pointer"
          title="Merge Selected Cells"
        >
          <Merge className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => handleToggleMerge(false)}
          className="p-1.5 rounded border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] cursor-pointer"
          title="Unmerge Selected Cells"
        >
          <Split className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 bg-[var(--theme-border)] mx-0.5 shrink-0" />

        {/* Freeze, Sort, Filter, Find, Conditional, Validation, Duplicates, Chart */}
        <select
          aria-label="Freeze Panes"
          value={
            activeSheet.frozenRows === 0 && activeSheet.frozenCols === 0
              ? '0:0'
              : activeSheet.frozenRows === 1 && activeSheet.frozenCols === 0
              ? '1:0'
              : activeSheet.frozenRows === 0 && activeSheet.frozenCols === 1
              ? '0:1'
              : 'sel'
          }
          onChange={(e) => {
            const val = e.target.value;
            if (val === '0:0') updateActiveSheet((s) => ({ ...s, frozenRows: 0, frozenCols: 0 }));
            else if (val === '1:0') updateActiveSheet((s) => ({ ...s, frozenRows: 1, frozenCols: 0 }));
            else if (val === '0:1') updateActiveSheet((s) => ({ ...s, frozenRows: 0, frozenCols: 1 }));
            else {
              updateActiveSheet((s) => ({
                ...s,
                frozenRows: selection.active.row,
                frozenCols: selection.active.col,
              }));
            }
          }}
          className="px-1.5 py-1 rounded bg-[var(--theme-input)] border border-[var(--theme-border)] text-[11px] font-mono"
          title="Freeze Rows & Columns"
        >
          <option value="0:0">Unfreeze</option>
          <option value="1:0">Freeze Row 1</option>
          <option value="0:1">Freeze Col A</option>
          <option value="sel">Freeze to Active ({activeCellKey})</option>
        </select>

        <button
          type="button"
          onClick={() => setShowSortModal(true)}
          className="p-1.5 rounded border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] cursor-pointer"
          title="Sort Selected Range"
        >
          <ArrowUpDown className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() =>
            updateActiveSheet((s) => ({
              ...s,
              filtersEnabled: !s.filtersEnabled,
              activeFilters: s.filtersEnabled ? [] : s.activeFilters,
            }))
          }
          className={`p-1.5 rounded border cursor-pointer ${
            activeSheet.filtersEnabled
              ? 'bg-emerald-500/20 border-emerald-500 text-emerald-500'
              : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)]'
          }`}
          title="Toggle Column Filters"
        >
          <Filter className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setShowFindBar((v) => !v)}
          className={`p-1.5 rounded border cursor-pointer ${
            showFindBar
              ? 'bg-amber-500/20 border-amber-500 text-amber-500'
              : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)]'
          }`}
          title="Find & Replace (Ctrl+F)"
        >
          <Search className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setHighlightDupesActive((v) => !v)}
          className={`px-2 py-1 rounded border text-[10px] font-mono font-bold cursor-pointer whitespace-nowrap ${
            highlightDupesActive
              ? 'bg-rose-500/20 border-rose-500 text-rose-500'
              : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)]'
          }`}
          title="Highlight Duplicate Values in Selected Range"
        >
          Dupes
        </button>

        <button
          type="button"
          onClick={() => setShowCondFormatModal(true)}
          className="p-1.5 rounded border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] cursor-pointer"
          title="Conditional Formatting Rules"
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-500" />
        </button>

        <button
          type="button"
          onClick={() => setShowValidationModal(true)}
          className="p-1.5 rounded border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] cursor-pointer"
          title="Data Validation Rule"
        >
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
        </button>

        <button
          type="button"
          onClick={() => setShowChartModal(true)}
          className="p-1.5 rounded border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] cursor-pointer"
          title="Create Bar / Line Chart from Selection"
        >
          <BarChart3 className="w-3.5 h-3.5 text-sky-500" />
        </button>

        <button
          type="button"
          onClick={clearSelectionFormatting}
          className="p-1.5 rounded border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] cursor-pointer"
          title="Clear Formatting Only"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Find & Replace Strip */}
      {showFindBar && (
        <div className="px-3 py-1.5 bg-[var(--theme-card)] border-b border-[var(--theme-border)] flex flex-wrap items-center gap-2 text-xs font-mono shrink-0">
          <input
            type="text"
            value={findText}
            onChange={(e) => {
              setFindText(e.target.value);
              setFindIndex(0);
            }}
            placeholder="Find..."
            className="px-2 py-1 rounded bg-[var(--theme-input)] border border-[var(--theme-border)] text-xs min-w-[120px] flex-1"
          />
          <span className="text-[11px] text-[var(--theme-text-secondary)] tabular-nums">
            {findMatches.length > 0 ? `${findIndex + 1}/${findMatches.length}` : '0/0'}
          </span>
          <button
            type="button"
            onClick={() => jumpToFindMatch(findIndex - 1)}
            disabled={findMatches.length === 0}
            className="px-2 py-1 rounded bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] disabled:opacity-40 cursor-pointer"
          >
            Prev
          </button>
          <button
            type="button"
            onClick={() => jumpToFindMatch(findIndex + 1)}
            disabled={findMatches.length === 0}
            className="px-2 py-1 rounded bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] disabled:opacity-40 cursor-pointer"
          >
            Next
          </button>
          <input
            type="text"
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            placeholder="Replace with..."
            className="px-2 py-1 rounded bg-[var(--theme-input)] border border-[var(--theme-border)] text-xs min-w-[120px] flex-1"
          />
          <button
            type="button"
            onClick={() => {
              const { sheet: updated, count } = replaceAllInSheet(activeSheet, findText, replaceText);
              if (count > 0) {
                updateActiveSheet(() => updated);
                notify(`Replaced ${count} occurrence(s).`);
              } else {
                notify('No matches found to replace.', 'warn');
              }
            }}
            disabled={!findText}
            className="px-2.5 py-1 rounded bg-amber-500 text-[var(--theme-on-warning)] font-bold disabled:opacity-40 cursor-pointer"
          >
            Replace All
          </button>
          <button type="button" onClick={() => setShowFindBar(false)} className="p-1 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Name Box + Formula Bar */}
      <div className="px-2.5 py-1.5 bg-[var(--theme-surface)] border-b border-[var(--theme-border)] flex items-center gap-2 shrink-0">
        <input
          type="text"
          aria-label="Cell Reference Name Box"
          value={nameBoxText}
          onChange={(e) => setNameBoxText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              const rng = parseRangeRef(nameBoxText);
              if (rng) {
                setSelection({
                  active: { row: rng.sRow, col: rng.sCol },
                  anchor: { row: rng.sRow, col: rng.sCol },
                  focus: { row: rng.eRow, col: rng.eCol },
                  extraRanges: [],
                  mode: 'cell',
                });
                gridContainerRef.current?.focus();
              } else {
                notify(`Invalid cell or range reference "${nameBoxText}".`, 'warn');
              }
            }
          }}
          className="px-2 py-1 rounded bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] text-xs font-mono font-black text-amber-500 w-24 text-center focus:outline-none focus:border-amber-500"
        />
        <span className="text-xs font-mono italic font-bold text-emerald-500 shrink-0">fx</span>
        <input
          type="text"
          aria-label="Formula Bar"
          value={activeRawValue}
          onFocus={() => {
            if (editingCell !== activeCellKey) {
              setEditingCell(activeCellKey);
              setEditDraft(activeCellData?.raw ?? '');
            }
          }}
          onChange={(e) => {
            setEditDraft(e.target.value);
            commitCellEdit(activeCellKey, e.target.value);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              commitCellEdit(activeCellKey, editDraft);
              setEditingCell(null);
              moveSelection(0, 1, false);
              gridContainerRef.current?.focus();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setEditingCell(null);
              gridContainerRef.current?.focus();
            }
          }}
          placeholder="Value or formula e.g. =SUM(C2:C4), =XLOOKUP(...), =Sheet2!B2"
          className="flex-1 min-w-0 px-2.5 py-1 rounded-lg bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-amber-500 focus:outline-none text-xs font-mono text-[var(--theme-text)]"
        />
        {activeEval.error && (
          <span className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-500 text-[10px] font-mono font-bold shrink-0">
            {activeCellKey}: {activeEval.error}
          </span>
        )}
      </div>

      {/* Status / Error Banner */}
      {statusBanner && (
        <div
          className={`px-3 py-1 border-b text-[11px] font-mono flex items-center justify-between shrink-0 ${
            statusBanner.type === 'error'
              ? 'bg-rose-500/15 border-rose-500/40 text-rose-500'
              : statusBanner.type === 'warn'
              ? 'bg-amber-500/15 border-amber-500/40 text-amber-500'
              : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500'
          }`}
        >
          <span>{statusBanner.text}</span>
          <button type="button" onClick={() => setStatusBanner(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ITT BUS search bar: filters the visible rows only */}
      {activeSheet.name === ITT_BUS_EXCEL_SHEET_NAME && (
        <div className="px-3 py-1.5 bg-[var(--theme-card)] border-b border-[var(--theme-border)] flex flex-wrap items-center gap-2 text-xs shrink-0">
          <label className="flex items-center gap-1.5 text-[var(--theme-text-secondary)]">
            <span>Search</span>
            <input
              type="search"
              value={ittSearch}
              onChange={(e) => setIttSearch(e.target.value)}
              placeholder="Flight, city, gate, escort, status..."
              aria-label="Search ITT BUS rows"
              className="w-64 min-h-[30px] px-2 py-1 rounded-lg bg-[var(--theme-input)] border border-[var(--theme-border)] text-[var(--theme-text)] focus:border-amber-500 focus:outline-none"
            />
          </label>
          <span className="text-[var(--theme-text-secondary)] tabular-nums">
            {Math.max(0, visibleRows.length - 1)} match{Math.max(0, visibleRows.length - 1) === 1 ? '' : 'es'}
          </span>
          {ittSearch.trim() && (
            <button
              type="button"
              onClick={() => setIttSearch('')}
              className="min-h-[30px] px-2.5 py-1 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-bg)] text-[var(--theme-text)] font-bold cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {/* ITT BUS row detail panel: opens when a row is clicked */}
      {ittDetailOpen && ittBusRowDetail && (
        <div className="fixed inset-0 z-[100000] bg-[var(--theme-overlay)] flex items-center justify-center p-4" onClick={() => setIttDetailOpen(false)}>
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Flight details for row ${ittBusRowDetail.row + 1}`}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-3xl max-h-[85vh] overflow-y-auto rounded-2xl border-2 border-[var(--theme-border)] bg-[var(--theme-modal)] shadow-2xl text-xs"
        >
          <div className="px-3 py-2 border-b border-[var(--theme-border)] bg-[var(--theme-toolbar)] flex items-center justify-between gap-2">
            <span className="font-bold text-[var(--theme-text)]">
              Flight details · Row {ittBusRowDetail.row + 1} · {ittBusRowDetail.inboundFlight ? `${ittBusRowDetail.inboundFlight} → ${ittBusRowDetail.outboundFlight}` : ittBusRowDetail.outboundFlight}
            </span>
            <button
              type="button"
              onClick={() => setIttDetailOpen(false)}
              aria-label="Close flight details"
              className="min-h-[32px] px-3 py-1 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)] text-[var(--theme-text)] font-bold cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500"
            >
              Close
            </button>
          </div>
          <div className="px-3 py-2 border-b border-[var(--theme-border)] flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => copyIttDetail('all')}
              className="min-h-[32px] px-3 py-1 rounded-lg bg-amber-500 text-[var(--theme-on-accent)] font-bold cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-700"
            >
              Copy all details
            </button>
            <button
              type="button"
              onClick={() => copyIttDetail('inbound')}
              className="min-h-[32px] px-3 py-1 rounded-lg border border-amber-500/50 bg-amber-500/10 text-[var(--theme-text)] font-bold cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500"
            >
              Copy inbound
            </button>
            <button
              type="button"
              onClick={() => copyIttDetail('outbound')}
              className="min-h-[32px] px-3 py-1 rounded-lg border border-sky-500/50 bg-sky-500/10 text-[var(--theme-text)] font-bold cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-500"
            >
              Copy outbound
            </button>
            {ittCopied && (
              <span role="status" aria-live="polite" className="text-[11px] font-bold text-emerald-500">
                Copied
              </span>
            )}
          </div>
          <div className="p-3 grid grid-cols-1 md:grid-cols-2 gap-2">
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 space-y-1">
            <p className="font-bold text-amber-500">INBOUND FLIGHT</p>
            {ittBusRowDetail.inboundFlight ? (
              <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
                <span className="text-[var(--theme-text-secondary)]">Flight</span>
                <span className="font-bold text-[var(--theme-text)]">{ittBusRowDetail.inboundFlight}</span>
                <span className="text-[var(--theme-text-secondary)]">STA</span>
                <span className="text-[var(--theme-text)]">{ittBusRowDetail.sta || '—'}</span>
                <span className="text-[var(--theme-text-secondary)]">Arrival location</span>
                <span className="text-[var(--theme-text)]">{ittBusRowDetail.arrivalLocation || '—'}</span>
                <span className="text-[var(--theme-text-secondary)]">Arrival gate</span>
                <span className="text-[var(--theme-text)]">{ittBusRowDetail.arrGate || '—'}</span>
              </div>
            ) : (
              <p className="text-[var(--theme-text-secondary)]">No inbound flight on this row.</p>
            )}
          </div>
          <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 p-2 space-y-1">
            <p className="font-bold text-sky-500">OUTBOUND FLIGHT</p>
            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
              <span className="text-[var(--theme-text-secondary)]">Flight</span>
              <span className="font-bold text-[var(--theme-text)]">{ittBusRowDetail.outboundFlight || '—'}</span>
              <span className="text-[var(--theme-text-secondary)]">Destination</span>
              <span className="text-[var(--theme-text)]">{ittBusRowDetail.destination || '—'}</span>
              <span className="text-[var(--theme-text-secondary)]">ETD</span>
              <span className="text-[var(--theme-text)]">{ittBusRowDetail.etd || '—'}</span>
              <span className="text-[var(--theme-text-secondary)]">Departure gate</span>
              <span className="text-[var(--theme-text)]">{ittBusRowDetail.depGate || '—'}</span>
              <span className="text-[var(--theme-text-secondary)]">Route</span>
              <span className="text-[var(--theme-text)]">{ittBusRowDetail.route || '—'}</span>
              <span className="text-[var(--theme-text-secondary)]">Status</span>
              <span className="text-[var(--theme-text)]">{ittBusRowDetail.status || '—'}</span>
              <span className="text-[var(--theme-text-secondary)]">PAX</span>
              <span className="text-[var(--theme-text)]">{ittBusRowDetail.pax || '—'}</span>
              <span className="text-[var(--theme-text-secondary)]">Escort</span>
              <span className="text-[var(--theme-text)]">{ittBusRowDetail.escort || '—'}</span>
              <span className="text-[var(--theme-text-secondary)]">MCT (min)</span>
              <span className="text-[var(--theme-text)]">{ittBusRowDetail.mct || '—'}</span>
              <span className="text-[var(--theme-text-secondary)]">Left after arrival (min)</span>
              <span className="text-[var(--theme-text)]">{ittBusRowDetail.remaining || '—'}</span>
              <span className="text-[var(--theme-text-secondary)]">Released at</span>
              <span className="text-[var(--theme-text)]">{ittBusRowDetail.releasedAt || '—'}</span>
              <span className="text-[var(--theme-text-secondary)]">Auto arrival</span>
              <span className="text-[var(--theme-text)]">{ittBusRowDetail.arrivedAt || '—'}</span>
              <span className="text-[var(--theme-text-secondary)]">RTT (min)</span>
              <span className="text-[var(--theme-text)]">{ittBusRowDetail.rtt || '—'}</span>
              <span className="text-[var(--theme-text-secondary)]">Bus no</span>
              <span className="text-[var(--theme-text)]">{ittBusRowDetail.busNo || '—'}</span>
              <span className="text-[var(--theme-text-secondary)]">Notes</span>
              <span className="text-[var(--theme-text)]">{ittBusRowDetail.notes || '—'}</span>
            </div>
          </div>
          </div>
        </div>
        </div>
      )}

      {/* Virtualized Worksheet Grid */}
      <div
        ref={gridContainerRef}
        tabIndex={0}
        onScroll={(e) =>
          setScrollPos({
            top: e.currentTarget.scrollTop,
            left: e.currentTarget.scrollLeft,
          })
        }
        onKeyDown={handleGridKeyDown}
        className="flex-1 min-h-0 overflow-auto dxb-sheet-canvas scrollbar-thin focus:outline-none relative"
      >
        <table className="border-collapse table-fixed font-mono text-xs min-w-max">
          <thead className="sticky top-0 z-30">
            <tr>
              {/* Top-left Select All (#) */}
              <th
                onClick={() =>
                  setSelection({
                    active: { row: 0, col: 0 },
                    anchor: { row: 0, col: 0 },
                    focus: { row: activeSheet.rowCount - 1, col: activeSheet.colCount - 1 },
                    extraRanges: [],
                    mode: 'all',
                  })
                }
                title="Select All Cells"
                className="sticky left-0 z-40 w-11 min-w-[44px] h-7 border dxb-sheet-header-cell text-[10px] font-bold text-center cursor-pointer"
              >
                #
              </th>

              {/* Frozen Columns Header */}
              {visibleCols.slice(0, frozenColCount).map((c) => {
                const isColSelected = c >= activeRange.sCol && c <= activeRange.eCol;
                return (
                  <th
                    key={c}
                    style={{
                      width: `${getColWidth(c)}px`,
                      minWidth: `${getColWidth(c)}px`,
                      position: 'sticky',
                      left: `${frozenColLeftMap.get(c) ?? 44}px`,
                      zIndex: 45,
                    }}
                    onClick={() =>
                      setSelection({
                        active: { row: 0, col: c },
                        anchor: { row: 0, col: c },
                        focus: { row: activeSheet.rowCount - 1, col: c },
                        extraRanges: [],
                        mode: 'col',
                      })
                    }
                    className={`h-7 border relative text-[11px] font-bold text-center cursor-pointer select-none ${
                      isColSelected ? 'dxb-sheet-header-active' : 'dxb-sheet-header-cell'
                    }`}
                  >
                    <span>{colIndexToLabel(c)}</span>
                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        handleStartColResize(c, e.clientX);
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        handleAutoFitCol(c);
                      }}
                      title="Drag to resize, double-click to auto-fit"
                      className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-emerald-500/60"
                    />
                  </th>
                );
              })}

              {leftSpacer > 0 && <th style={{ width: `${leftSpacer}px`, minWidth: `${leftSpacer}px` }} />}

              {visibleCols.slice(startColIdx, endColIdx + 1).map((c) => {
                const isColSelected = c >= activeRange.sCol && c <= activeRange.eCol;
                return (
                  <th
                    key={c}
                    style={{ width: `${getColWidth(c)}px`, minWidth: `${getColWidth(c)}px` }}
                    onClick={() =>
                      setSelection({
                        active: { row: 0, col: c },
                        anchor: { row: 0, col: c },
                        focus: { row: activeSheet.rowCount - 1, col: c },
                        extraRanges: [],
                        mode: 'col',
                      })
                    }
                    className={`h-7 border relative text-[11px] font-bold text-center cursor-pointer select-none ${
                      isColSelected ? 'dxb-sheet-header-active' : 'dxb-sheet-header-cell'
                    }`}
                  >
                    <div className="flex items-center justify-center gap-1 px-1">
                      <span>{colIndexToLabel(c)}</span>
                      {activeSheet.filtersEnabled && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFilterPopoverCol(filterPopoverCol === c ? null : c);
                          }}
                          className="text-[9px] px-1 rounded border border-[var(--theme-border)] cursor-pointer"
                          title={`Filter column ${colIndexToLabel(c)}`}
                        >
                          ▾
                        </button>
                      )}
                    </div>
                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        handleStartColResize(c, e.clientX);
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        handleAutoFitCol(c);
                      }}
                      title="Drag to resize, double-click to auto-fit"
                      className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-emerald-500/60"
                    />
                  </th>
                );
              })}

              {rightSpacer > 0 && <th style={{ width: `${rightSpacer}px`, minWidth: `${rightSpacer}px` }} />}
            </tr>
          </thead>

          <tbody>
            {/* Frozen Rows */}
            {visibleRows.slice(0, frozenRowCount).map((r) => {
              const isRowSel = r >= activeRange.sRow && r <= activeRange.eRow;
              const frozenTopPx = frozenRowTopMap.get(r) ?? 28;
              return (
                <tr key={r} style={{ height: `${getRowHeight(r)}px` }}>
                  <td
                    style={{ position: 'sticky', top: `${frozenTopPx}px`, left: 0, zIndex: 35 }}
                    onClick={() =>
                      setSelection({
                        active: { row: r, col: 0 },
                        anchor: { row: r, col: 0 },
                        focus: { row: r, col: activeSheet.colCount - 1 },
                        extraRanges: [],
                        mode: 'row',
                      })
                    }
                    className={`w-11 min-w-[44px] border text-[10px] font-bold text-center tabular-nums relative cursor-pointer ${
                      isRowSel ? 'dxb-sheet-header-active' : 'dxb-sheet-header-cell'
                    }`}
                  >
                    {r + 1}
                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        handleStartRowResize(r, e.clientY);
                      }}
                      className="absolute left-0 right-0 bottom-0 h-1 cursor-row-resize hover:bg-emerald-500/60"
                    />
                  </td>
                  {visibleCols.slice(0, frozenColCount).map((c) => renderGridCell(r, c, true, true))}
                  {leftSpacer > 0 && <td style={{ width: `${leftSpacer}px` }} />}
                  {visibleCols.slice(startColIdx, endColIdx + 1).map((c) => renderGridCell(r, c, true, false))}
                  {rightSpacer > 0 && <td style={{ width: `${rightSpacer}px` }} />}
                </tr>
              );
            })}

            {topSpacer > 0 && (
              <tr style={{ height: `${topSpacer}px` }}>
                <td colSpan={visibleCols.length + 3} />
              </tr>
            )}

            {/* Virtualized Body Rows */}
            {visibleRows.slice(startRowIdx, endRowIdx + 1).map((r) => {
              const isRowSel = r >= activeRange.sRow && r <= activeRange.eRow;
              return (
                <tr key={r} style={{ height: `${getRowHeight(r)}px` }}>
                  <td
                    onClick={() =>
                      setSelection({
                        active: { row: r, col: 0 },
                        anchor: { row: r, col: 0 },
                        focus: { row: r, col: activeSheet.colCount - 1 },
                        extraRanges: [],
                        mode: 'row',
                      })
                    }
                    className={`sticky left-0 z-20 w-11 min-w-[44px] border text-[10px] font-bold text-center tabular-nums relative cursor-pointer ${
                      isRowSel ? 'dxb-sheet-header-active' : 'dxb-sheet-header-cell'
                    }`}
                  >
                    {r + 1}
                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        handleStartRowResize(r, e.clientY);
                      }}
                      className="absolute left-0 right-0 bottom-0 h-1 cursor-row-resize hover:bg-emerald-500/60"
                    />
                  </td>
                  {visibleCols.slice(0, frozenColCount).map((c) => renderGridCell(r, c, false, true))}
                  {leftSpacer > 0 && <td style={{ width: `${leftSpacer}px` }} />}
                  {visibleCols.slice(startColIdx, endColIdx + 1).map((c) => renderGridCell(r, c, false, false))}
                  {rightSpacer > 0 && <td style={{ width: `${rightSpacer}px` }} />}
                </tr>
              );
            })}

            {bottomSpacer > 0 && (
              <tr style={{ height: `${bottomSpacer}px` }}>
                <td colSpan={visibleCols.length + 3} />
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Column Filter Popover */}
      {filterPopoverCol !== null && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute top-28 right-4 z-[9999] w-60 max-h-72 bg-[var(--theme-modal)] border-2 border-[var(--theme-border)] rounded-xl shadow-2xl flex flex-col overflow-hidden text-xs font-mono"
        >
          <div className="px-3 py-2 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] flex items-center justify-between font-bold">
            <span>Filter Column {colIndexToLabel(filterPopoverCol)}</span>
            <button type="button" onClick={() => setFilterPopoverCol(null)} className="cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="p-2 overflow-y-auto space-y-1 flex-1">
            {filterColValues.map((val) => {
              const existingRule = activeSheet.activeFilters.find((f) => f.col === filterPopoverCol);
              const checked = !existingRule || existingRule.allowedValues.includes(val);
              return (
                <label key={val || '__BLANK__'} className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      const baseList = existingRule ? existingRule.allowedValues : filterColValues;
                      const nextAllowed = checked
                        ? baseList.filter((v) => v !== val)
                        : [...baseList, val];
                      updateActiveSheet((s) => ({
                        ...s,
                        activeFilters: [
                          ...s.activeFilters.filter((f) => f.col !== filterPopoverCol),
                          { col: filterPopoverCol, allowedValues: nextAllowed },
                        ],
                      }));
                    }}
                  />
                  <span className="truncate">{val || '(Blank)'}</span>
                </label>
              );
            })}
          </div>
          <div className="px-2 py-1.5 bg-[var(--theme-toolbar)] border-t border-[var(--theme-border)] flex justify-between">
            <button
              type="button"
              onClick={() =>
                updateActiveSheet((s) => ({
                  ...s,
                  activeFilters: s.activeFilters.filter((f) => f.col !== filterPopoverCol),
                }))
              }
              className="text-sky-500 font-bold cursor-pointer"
            >
              Reset Col
            </button>
            <button
              type="button"
              onClick={() => setFilterPopoverCol(null)}
              className="text-emerald-500 font-bold cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Right-Click Cell Context Menu */}
      {cellContextMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ left: `${Math.min(cellContextMenu.x, window.innerWidth - 220)}px`, top: `${Math.min(cellContextMenu.y, window.innerHeight - 360)}px` }}
          className="fixed z-[99999] w-52 bg-[var(--theme-modal)] border border-[var(--theme-border)] rounded-xl shadow-2xl py-1 text-xs font-mono text-[var(--theme-text)]"
        >
          <button type="button" onClick={() => { handleCopyOrCut(true); setCellContextMenu(null); }} className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] cursor-pointer">Cut</button>
          <button type="button" onClick={() => { handleCopyOrCut(false); setCellContextMenu(null); }} className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] cursor-pointer">Copy</button>
          <button type="button" onClick={() => { handlePaste('all'); setCellContextMenu(null); }} className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] cursor-pointer">Paste</button>
          <button type="button" onClick={() => { handlePaste('values'); setCellContextMenu(null); }} className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] cursor-pointer">Paste Values Only</button>
          <div className="my-1 border-t border-[var(--theme-border)]" />
          <button type="button" onClick={() => { applyWorkbookChange((wb) => mutateSheetRowCol(wb, activeSheet.id, 'insert_row', cellContextMenu.row)); setCellContextMenu(null); }} className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] cursor-pointer">Insert Row Above</button>
          <button type="button" onClick={() => { applyWorkbookChange((wb) => mutateSheetRowCol(wb, activeSheet.id, 'insert_row', cellContextMenu.row + 1)); setCellContextMenu(null); }} className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] cursor-pointer">Insert Row Below</button>
          <button type="button" onClick={() => { applyWorkbookChange((wb) => mutateSheetRowCol(wb, activeSheet.id, 'delete_row', cellContextMenu.row)); setCellContextMenu(null); }} className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] text-rose-500 cursor-pointer">Delete Row</button>
          <div className="my-1 border-t border-[var(--theme-border)]" />
          <button type="button" onClick={() => { applyWorkbookChange((wb) => mutateSheetRowCol(wb, activeSheet.id, 'insert_col', cellContextMenu.col)); setCellContextMenu(null); }} className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] cursor-pointer">Insert Column Left</button>
          <button type="button" onClick={() => { applyWorkbookChange((wb) => mutateSheetRowCol(wb, activeSheet.id, 'insert_col', cellContextMenu.col + 1)); setCellContextMenu(null); }} className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] cursor-pointer">Insert Column Right</button>
          <button type="button" onClick={() => { applyWorkbookChange((wb) => mutateSheetRowCol(wb, activeSheet.id, 'delete_col', cellContextMenu.col)); setCellContextMenu(null); }} className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] text-rose-500 cursor-pointer">Delete Column</button>
          <div className="my-1 border-t border-[var(--theme-border)]" />
          <button type="button" onClick={() => { updateActiveSheet((s) => ({ ...s, hiddenRows: Array.from(new Set([...s.hiddenRows, cellContextMenu.row])) })); setCellContextMenu(null); }} className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] cursor-pointer">Hide Row</button>
          <button type="button" onClick={() => { updateActiveSheet((s) => ({ ...s, hiddenRows: [] })); setCellContextMenu(null); }} className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] cursor-pointer">Unhide All Rows</button>
          <button type="button" onClick={() => { updateActiveSheet((s) => ({ ...s, hiddenCols: Array.from(new Set([...s.hiddenCols, cellContextMenu.col])) })); setCellContextMenu(null); }} className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] cursor-pointer">Hide Column</button>
          <button type="button" onClick={() => { updateActiveSheet((s) => ({ ...s, hiddenCols: [] })); setCellContextMenu(null); }} className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] cursor-pointer">Unhide All Columns</button>
          <div className="my-1 border-t border-[var(--theme-border)]" />
          <button type="button" onClick={() => { clearSelectionContents(); setCellContextMenu(null); }} className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] cursor-pointer">Clear Contents</button>
          <button type="button" onClick={() => { clearSelectionFormatting(); setCellContextMenu(null); }} className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] cursor-pointer">Clear Formatting</button>
          <button type="button" onClick={() => { handleToggleMerge(true); setCellContextMenu(null); }} className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] cursor-pointer">Merge Cells</button>
          <button type="button" onClick={() => { handleToggleMerge(false); setCellContextMenu(null); }} className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] cursor-pointer">Unmerge Cells</button>
          <button
            type="button"
            onClick={() => {
              const k = cellKey(cellContextMenu.col, cellContextMenu.row);
              setCommentModal({ key: k, text: activeSheet.cells[k]?.comment || '' });
              setCellContextMenu(null);
            }}
            className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] flex items-center gap-1.5 cursor-pointer"
          >
            <MessageSquarePlus className="w-3 h-3" /> Add / Edit Note
          </button>
        </div>
      )}

      {/* Bottom Sheet Tabs & Status Summary Bar */}
      <div className="px-2 py-1.5 bg-[var(--theme-toolbar)] border-t border-[var(--theme-border)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none min-w-0 flex-1">
          <button
            type="button"
            onClick={() => applyWorkbookChange((wb) => addSheetToWorkbook(wb))}
            className="px-2 py-1 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-emerald-500 text-xs font-mono font-bold flex items-center gap-1 shrink-0 cursor-pointer"
            title="Add New Sheet"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Sheet</span>
          </button>

          {workbook.deletedSheets && workbook.deletedSheets.length > 0 && (
            <button
              type="button"
              onClick={() => applyWorkbookChange((wb) => restoreLastDeletedSheet(wb))}
              className="px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-500 text-[11px] font-mono font-bold shrink-0 cursor-pointer"
              title="Restore recently deleted sheet"
            >
              Restore Sheet
            </button>
          )}

          {workbook.sheets
            .filter((s) => !s.hidden)
            .map((sheet) => {
              const isActive = sheet.id === activeSheet.id;
              return (
                <div
                  key={sheet.id}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setSheetMenu({ sheetId: sheet.id, x: e.clientX, y: e.clientY });
                  }}
                  style={sheet.tabColor ? { borderBottomColor: sheet.tabColor, borderBottomWidth: '3px' } : undefined}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-mono shrink-0 transition-colors ${
                    isActive
                      ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-500 font-bold'
                      : 'bg-[var(--theme-card)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                  }`}
                >
                  {sheet.protected && <Lock className="w-3 h-3 text-amber-500" />}
                  {renamingSheetId === sheet.id ? (
                    <input
                      type="text"
                      value={renameSheetDraft}
                      onChange={(e) => setRenameSheetDraft(e.target.value)}
                      onBlur={() => {
                        applyWorkbookChange((wb) => renameSheetInWorkbook(wb, sheet.id, renameSheetDraft));
                        setRenamingSheetId(null);
                      }}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') {
                          applyWorkbookChange((wb) => renameSheetInWorkbook(wb, sheet.id, renameSheetDraft));
                          setRenamingSheetId(null);
                        } else if (e.key === 'Escape') {
                          setRenamingSheetId(null);
                        }
                      }}
                      autoFocus
                      className="w-24 px-1 py-0.5 rounded bg-[var(--theme-input)] border border-emerald-500 text-xs text-[var(--theme-text)] focus:outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCell(null);
                        setWorkbook((prev) => ({ ...prev, activeSheetId: sheet.id }));
                      }}
                      onDoubleClick={() => {
                        setRenamingSheetId(sheet.id);
                        setRenameSheetDraft(sheet.name);
                      }}
                      className="cursor-pointer whitespace-nowrap"
                      title="Click to switch, double-click to rename, right-click for options"
                    >
                      {sheet.name}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      setSheetMenu({ sheetId: sheet.id, x: rect.left, y: rect.top - 220 });
                    }}
                    className="text-[10px] opacity-70 hover:opacity-100 cursor-pointer"
                    title="Sheet Actions"
                  >
                    ▾
                  </button>
                </div>
              );
            })}

          {hiddenSheetsList.length > 0 && (
            <select
              aria-label="Unhide Sheet"
              value=""
              onChange={(e) => {
                if (e.target.value) {
                  applyWorkbookChange((wb) => toggleSheetVisibility(wb, e.target.value, false));
                }
              }}
              className="px-2 py-1 rounded bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] text-[10px] font-mono"
            >
              <option value="">Unhide ({hiddenSheetsList.length})</option>
              {hiddenSheetsList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="hidden md:flex items-center gap-3 text-[10px] font-mono text-[var(--theme-text-secondary)] shrink-0 tabular-nums">
          {filteredOutRows.size > 0 && (
            <span className="text-sky-500 font-bold">Filtered: {visibleRows.length} rows</span>
          )}
          <span>{activeSheet.rowCount}×{activeSheet.colCount}</span>
        </div>
      </div>

      {/* Sheet Tab Actions Popover Menu */}
      {sheetMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ left: `${Math.min(sheetMenu.x, window.innerWidth - 200)}px`, bottom: '44px' }}
          className="fixed z-[99999] w-48 bg-[var(--theme-modal)] border border-[var(--theme-border)] rounded-xl shadow-2xl py-1 text-xs font-mono text-[var(--theme-text)]"
        >
          {(() => {
            const target = workbook.sheets.find((s) => s.id === sheetMenu.sheetId);
            if (!target) return null;
            return (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setRenamingSheetId(target.id);
                    setRenameSheetDraft(target.name);
                    setSheetMenu(null);
                  }}
                  className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] cursor-pointer"
                >
                  Rename Sheet
                </button>
                <button
                  type="button"
                  onClick={() => {
                    applyWorkbookChange((wb) => duplicateSheetInWorkbook(wb, target.id));
                    setSheetMenu(null);
                  }}
                  className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] cursor-pointer"
                >
                  Duplicate Sheet
                </button>
                <button
                  type="button"
                  onClick={() => {
                    applyWorkbookChange((wb) => reorderSheetInWorkbook(wb, target.id, 'left'));
                    setSheetMenu(null);
                  }}
                  className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] flex items-center gap-1.5 cursor-pointer"
                >
                  <ChevronLeft className="w-3 h-3" /> Move Left
                </button>
                <button
                  type="button"
                  onClick={() => {
                    applyWorkbookChange((wb) => reorderSheetInWorkbook(wb, target.id, 'right'));
                    setSheetMenu(null);
                  }}
                  className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] flex items-center gap-1.5 cursor-pointer"
                >
                  <ChevronRight className="w-3 h-3" /> Move Right
                </button>
                <button
                  type="button"
                  onClick={() => {
                    applyWorkbookChange((wb) => ({
                      ...wb,
                      sheets: wb.sheets.map((s) =>
                        s.id === target.id ? { ...s, protected: !s.protected } : s
                      ),
                    }));
                    setSheetMenu(null);
                  }}
                  className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] flex items-center gap-1.5 cursor-pointer"
                >
                  {target.protected ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                  {target.protected ? 'Unprotect Sheet' : 'Protect Sheet'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    applyWorkbookChange((wb) => toggleSheetVisibility(wb, target.id, true));
                    setSheetMenu(null);
                  }}
                  className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] flex items-center gap-1.5 cursor-pointer"
                >
                  <EyeOff className="w-3 h-3" /> Hide Sheet
                </button>
                <div className="px-3 py-1.5 flex items-center gap-1.5 border-y border-[var(--theme-border)] my-1">
                  {TAB_COLORS.map((colHex, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        applyWorkbookChange((wb) => updateSheetTabColor(wb, target.id, colHex));
                        setSheetMenu(null);
                      }}
                      style={{ backgroundColor: colHex || 'transparent' }}
                      className="w-4 h-4 rounded-full border border-[var(--theme-border)] cursor-pointer text-[9px] flex items-center justify-center"
                      title={colHex ? `Tab Color ${colHex}` : 'Clear Tab Color'}
                    >
                      {!colHex ? '∅' : ''}
                    </button>
                  ))}
                </div>
                {workbook.sheets.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      applyWorkbookChange((wb) => deleteSheetFromWorkbook(wb, target.id));
                      setSheetMenu(null);
                    }}
                    className="w-full px-3 py-1 text-left hover:bg-[var(--theme-hover)] text-rose-500 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" /> Delete Sheet
                  </button>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* Modals */}
      {showCompatModal && <CompatibilityReportModal onClose={() => setShowCompatModal(false)} />}
      {showSortModal && (
        <SortRangeModal
          range={activeRange}
          onApply={(specs) =>
            updateActiveSheet((sheet) => sortSheetRange(sheet, activeRange, specs, formulaEngine))
          }
          onClose={() => setShowSortModal(false)}
        />
      )}
      {showCondFormatModal && (
        <ConditionalFormatModal
          range={activeRange}
          existingRules={activeSheet.conditionalFormats || []}
          onAddRule={(rule: ConditionalFormatRule) =>
            updateActiveSheet((s) => ({
              ...s,
              conditionalFormats: [...(s.conditionalFormats || []), rule],
            }))
          }
          onClearRules={() => updateActiveSheet((s) => ({ ...s, conditionalFormats: [] }))}
          onClose={() => setShowCondFormatModal(false)}
        />
      )}
      {showValidationModal && (
        <DataValidationModal
          range={activeRange}
          existingRule={activeCellData?.validation}
          onSave={(rule?: CellValidationRule) => {
            const n = normalizeRange(activeRange);
            updateActiveSheet((sheet) => {
              const nextCells = { ...sheet.cells };
              for (let r = n.sRow; r <= n.eRow; r++) {
                for (let c = n.sCol; c <= n.eCol; c++) {
                  const k = cellKey(c, r);
                  nextCells[k] = { ...(nextCells[k] || { raw: '' }), validation: rule };
                }
              }
              return { ...sheet, cells: nextCells };
            });
          }}
          onClose={() => setShowValidationModal(false)}
        />
      )}
      {showChartModal && (
        <ChartViewerModal
          sheet={activeSheet}
          range={activeRange}
          engine={formulaEngine}
          onClose={() => setShowChartModal(false)}
        />
      )}
      {showWarningsModal && workbook.compatibilityWarnings?.length > 0 && (
        <CompatibilityWarningsModal
          warnings={workbook.compatibilityWarnings}
          onClose={() => setShowWarningsModal(false)}
        />
      )}

      {/* Save As Modal */}
      {saveAsModalOpen && (
        <div
          data-modal-dialog="true"
          className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-[var(--theme-overlay)] backdrop-blur-sm"
        >
          <div className="w-full max-w-sm bg-[var(--theme-modal)] border-2 border-[var(--theme-border)] rounded-2xl shadow-2xl overflow-hidden text-[var(--theme-text)]">
            <div className="px-4 py-3 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] text-xs font-mono font-bold flex justify-between">
              <span>Save As / Rename Workbook</span>
              <button type="button" onClick={() => setSaveAsModalOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2 text-xs font-mono">
              <label className="block text-[11px] text-[var(--theme-text-secondary)]">Workbook Name</label>
              <input
                type="text"
                value={saveAsName}
                onChange={(e) => setSaveAsName(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--theme-input)] border border-[var(--theme-border)]"
              />
            </div>
            <div className="px-4 py-3 bg-[var(--theme-toolbar)] border-t border-[var(--theme-border)] flex justify-end gap-2 text-xs font-mono">
              <button
                type="button"
                onClick={() => setSaveAsModalOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const clean = saveAsName.trim();
                  if (clean) {
                    applyWorkbookChange((wb) => ({ ...wb, name: clean }));
                    notify(`Saved workbook as "${clean}".`);
                  }
                  setSaveAsModalOpen(false);
                }}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-[var(--theme-on-accent)] font-bold cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cell Comment / Note Modal */}
      {commentModal && (
        <div
          data-modal-dialog="true"
          className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-[var(--theme-overlay)] backdrop-blur-sm"
        >
          <div className="w-full max-w-sm bg-[var(--theme-modal)] border-2 border-[var(--theme-border)] rounded-2xl shadow-2xl overflow-hidden text-[var(--theme-text)]">
            <div className="px-4 py-3 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] text-xs font-mono font-bold flex justify-between">
              <span>Cell Note ({commentModal.key})</span>
              <button type="button" onClick={() => setCommentModal(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4">
              <textarea
                rows={4}
                value={commentModal.text}
                onChange={(e) => setCommentModal({ ...commentModal, text: e.target.value })}
                placeholder="Add note or operational remark for this cell..."
                className="w-full p-2.5 rounded-xl bg-[var(--theme-input)] border border-[var(--theme-border)] text-xs font-mono"
              />
            </div>
            <div className="px-4 py-3 bg-[var(--theme-toolbar)] border-t border-[var(--theme-border)] flex justify-end gap-2 text-xs font-mono">
              <button
                type="button"
                onClick={() => setCommentModal(null)}
                className="px-3 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const trimmed = commentModal.text.trim();
                  updateActiveSheet((sh) => ({
                    ...sh,
                    cells: {
                      ...sh.cells,
                      [commentModal.key]: {
                        ...(sh.cells[commentModal.key] || { raw: '' }),
                        comment: trimmed || undefined,
                      },
                    },
                  }));
                  setCommentModal(null);
                }}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-[var(--theme-on-accent)] font-bold cursor-pointer"
              >
                Save Note
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
