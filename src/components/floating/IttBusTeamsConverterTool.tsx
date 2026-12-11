/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Terminal,
  Copy,
  Trash2,
  Clock,
  Bus,
  RefreshCw,
  Check,
  AlertTriangle,
  Edit3,
  RotateCcw,
  ShieldCheck,
  Activity,
  Layers,
  CheckSquare,
  Square,
  Plus,
  Minus,
  Info,
  Users,
  PlaneTakeoff,
  PlaneLanding,
  FileSpreadsheet,
  Search,
  MapPin,
} from 'lucide-react';
import { IttMacsParser } from '../../services/ittMacsParser';
import {
  IttAreaAssignmentService,
  IttConnectionCalculationService,
  IttTeamsMessageFormatter,
} from '../../services/ittConnectionCalculationService';
import { FlightRoutingService } from '../../services/FlightRoutingService';
import { ECCOperationsService } from '../../services/eccOperationsService';
import { ActionPlanRecord } from '../../types/eccOperations';
import { useGlobalLiveFlights } from '../../utils/liveFlightsStore';
import { useStandGateStore } from '../../utils/standGateStore';
import {
  buildIttActionPlanRows,
  buildIttParseResultFromActionPlanRows,
  IttActionPlanRow,
} from '../../utils/ittActionPlanAdapter';
import {
  ChildCountMode,
  IttAreaCalculationSummary,
  IttConnectionRecord,
  IttMacsParseResult,
  PaxParsingMode,
} from '../../types/ittConverter';
import { useDXBTheme } from '../../utils/themeSystem';

// Helper to get Gulf Standard Time (Asia/Dubai, UTC+4) in HH:mm format
export function getDubaiTimeHm(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dubai',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '00';
    return `${getPart('hour')}:${getPart('minute')}`;
  } catch {
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }
}

interface IttBusTeamsConverterToolProps {
  onClose?: () => void;
  isFloatingWindow?: boolean;
  windowId?: string;
  registerUnsavedChecker?: (windowId: string, checker: () => boolean) => void;
  unregisterUnsavedChecker?: (windowId: string) => void;
}

export const IttBusTeamsConverterTool: React.FC<IttBusTeamsConverterToolProps> = ({
  windowId,
  registerUnsavedChecker,
  unregisterUnsavedChecker,
}) => {
  useDXBTheme();

  const [sourceMode, setSourceMode] = useState<'macs' | 'action_plan'>('macs');
  const [rawInput, setRawInput] = useState<string>('');
  const [busNumber, setBusNumber] = useState<string>('');
  const [releasedTime, setReleasedTime] = useState<string>(() => getDubaiTimeHm());
  const [isLiveClock, setIsLiveClock] = useState<boolean>(true);
  const [selectedTab, setSelectedTab] = useState<'ALL' | 'A' | 'B' | 'C' | 'ECHO'>('ALL');
  const [viewMode, setViewMode] = useState<'boxes' | 'preview'>('boxes');
  const [parsingMode] = useState<PaxParsingMode>('legacyExcelCompatible');
  const [childCountMode, setChildCountMode] = useState<ChildCountMode>('additionalToSeatedTotal');
  const [showDiagnosticAudit, setShowDiagnosticAudit] = useState<boolean>(false);
  const [routingRevision, setRoutingRevision] = useState<number>(0);

  // Live Action Plan & Flight Feed State for Action Plan Viewer / Selector
  const liveFlights = useGlobalLiveFlights();
  const standGateStore = useStandGateStore();
  const [actionPlans, setActionPlans] = useState<ActionPlanRecord[]>(() =>
    ECCOperationsService.getActionPlans()
  );
  const [apSearchQuery, setApSearchQuery] = useState<string>('');
  const [apInboundFilter, setApInboundFilter] = useState<string>('ALL');
  const [apShowIttOnly, setApShowIttOnly] = useState<boolean>(false);
  const [apShowCompleted, setApShowCompleted] = useState<boolean>(false);
  const [selectedApPlanIds, setSelectedApPlanIds] = useState<Set<string>>(() => new Set());
  const [apCardExcludedIds, setApCardExcludedIds] = useState<Set<string>>(() => new Set());
  const [apPaxOverrides, setApPaxOverrides] = useState<
    Record<
      string,
      Partial<
        Pick<
          IttConnectionRecord,
          'firstClass' | 'businessClass' | 'premiumEconomy' | 'economyClass' | 'infantCount' | 'childCount'
        >
      >
    >
  >({});

  useEffect(() => FlightRoutingService.subscribe(() => setRoutingRevision((v) => v + 1)), []);

  useEffect(() => {
    ECCOperationsService.initialize();
    setActionPlans(ECCOperationsService.getActionPlans());
    return ECCOperationsService.subscribe(() => {
      setActionPlans(ECCOperationsService.getActionPlans());
    });
  }, []);

  // Parsed MACS records state
  const [macsParseResult, setMacsParseResult] = useState<IttMacsParseResult | null>(null);

  // Selected MACS Flight Record IDs for dynamic bus allocation
  const [macsSelectedRecordIds, setMacsSelectedRecordIds] = useState<Set<string>>(new Set());

  // Enriched Action Plan rows for viewing & selection
  const allActionPlanRows = useMemo<IttActionPlanRow[]>(() => {
    void standGateStore.lastUpdated;
    void routingRevision;
    return buildIttActionPlanRows(actionPlans, liveFlights);
  }, [actionPlans, liveFlights, standGateStore.lastUpdated, routingRevision]);

  const apScopedRows = useMemo(() => {
    return allActionPlanRows.filter((row) => {
      if (!apShowCompleted && row.isCompleted) return false;
      if (apShowIttOnly && !row.isIttEligible) return false;
      return true;
    });
  }, [allActionPlanRows, apShowCompleted, apShowIttOnly]);

  const apInboundGroups = useMemo(() => {
    const map = new Map<
      string,
      { inboundFlight: string; arrivalArea: string; bayGate: string; count: number; totalPax: number }
    >();
    for (const row of apScopedRows) {
      const key = row.inboundFlight || 'UNKNOWN';
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
        existing.totalPax += row.totalPax;
      } else {
        map.set(key, {
          inboundFlight: key,
          arrivalArea: row.arrivalArea,
          bayGate: row.inboundBayGate,
          count: 1,
          totalPax: row.totalPax,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.inboundFlight.localeCompare(b.inboundFlight));
  }, [apScopedRows]);

  const filteredActionPlanRows = useMemo(() => {
    const q = apSearchQuery.trim().toLowerCase();
    return apScopedRows.filter((row) => {
      if (apInboundFilter !== 'ALL' && row.inboundFlight !== apInboundFilter) {
        return false;
      }
      if (!q) return true;
      return (
        row.inboundFlight.toLowerCase().includes(q) ||
        row.outboundFlight.toLowerCase().includes(q) ||
        row.destination.toLowerCase().includes(q) ||
        row.inboundOrigin.toLowerCase().includes(q) ||
        row.outboundGate.toLowerCase().includes(q) ||
        row.inboundBayGate.toLowerCase().includes(q) ||
        row.arrivalArea.toLowerCase().includes(q) ||
        row.remarks.toLowerCase().includes(q)
      );
    });
  }, [apScopedRows, apInboundFilter, apSearchQuery]);

  const selectedApRows = useMemo(() => {
    return allActionPlanRows.filter((row) => selectedApPlanIds.has(row.planId));
  }, [allActionPlanRows, selectedApPlanIds]);

  const apConverted = useMemo(() => {
    const base = buildIttParseResultFromActionPlanRows(selectedApRows);
    if (!base.parseResult) return base;
    const adjustedRecords = base.parseResult.records.map((rec) => {
      const override = apPaxOverrides[rec.recordId];
      if (!override) return rec;
      const merged: IttConnectionRecord = {
        ...rec,
        ...override,
      };
      const seated = IttConnectionCalculationService.calculateSeatedTotal(merged);
      const total = IttConnectionCalculationService.calculateTotalPassengers(
        {
          seatedPassengerTotal: seated,
          infantCount: merged.infantCount,
          childCount: merged.childCount,
        },
        childCountMode
      );
      return {
        ...merged,
        seatedPassengerTotal: seated,
        totalPassengerCount: total,
      };
    });
    return {
      distinctInboundFlights: base.distinctInboundFlights,
      parseResult: {
        ...base.parseResult,
        records: adjustedRecords,
      },
    };
  }, [selectedApRows, apPaxOverrides, childCountMode]);

  const parseResult: IttMacsParseResult | null =
    sourceMode === 'action_plan' ? apConverted.parseResult : macsParseResult;

  const selectedRecordIds: Set<string> = useMemo(() => {
    if (sourceMode === 'action_plan') {
      const activeIds = new Set<string>();
      for (const rec of apConverted.parseResult?.records || []) {
        if (!apCardExcludedIds.has(rec.recordId)) {
          activeIds.add(rec.recordId);
        }
      }
      return activeIds;
    }
    return macsSelectedRecordIds;
  }, [sourceMode, apConverted.parseResult, apCardExcludedIds, macsSelectedRecordIds]);

  // Manual edited outputs per area (optional raw override)
  const [manualOutputs, setManualOutputs] = useState<{
    ALL: string;
    A: string;
    B: string;
    C: string;
    ECHO: string;
  }>({
    ALL: '',
    A: '',
    B: '',
    C: '',
    ECHO: '',
  });

  const [isModified, setIsModified] = useState<{
    ALL: boolean;
    A: boolean;
    B: boolean;
    C: boolean;
    ECHO: boolean;
  }>({
    ALL: false,
    A: false,
    B: false,
    C: false,
    ECHO: false,
  });

  const [isEditingActive, setIsEditingActive] = useState<{
    ALL: boolean;
    A: boolean;
    B: boolean;
    C: boolean;
    ECHO: boolean;
  }>({
    ALL: false,
    A: false,
    B: false,
    C: false,
    ECHO: false,
  });

  // Copy feedback state
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  // Clear confirmation modal state
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState<boolean>(false);

  // Live Dubai Clock ticker
  useEffect(() => {
    if (!isLiveClock) return;
    const interval = setInterval(() => {
      setReleasedTime(getDubaiTimeHm());
    }, 1000);
    return () => clearInterval(interval);
  }, [isLiveClock]);

  // Centralized calculations per area using single source of truth and active flight selection
  const summaries: Record<'ALL' | 'A' | 'B' | 'C' | 'ECHO', IttAreaCalculationSummary | null> = useMemo(() => {
    if (!parseResult) {
      return { ALL: null, A: null, B: null, C: null, ECHO: null };
    }

    const calcArea = (areaKey: 'ALL' | 'A' | 'B' | 'C' | 'ECHO', title: string) => {
      const areaRecords = IttAreaAssignmentService.filterRecordsForArea(parseResult.records, areaKey);
      // Filter for currently selected flight boxes
      const selectedOnly = areaRecords.filter((r) => selectedRecordIds.has(r.recordId));

      return IttTeamsMessageFormatter.formatTeamsMessage({
        inboundFlight: parseResult.inboundFlight,
        busNumber,
        releasedTime,
        areaTitle: title,
        records: selectedOnly,
      });
    };

    return {
      ALL: calcArea('ALL', 'ALL GATES'),
      A: calcArea('A', 'A GATES (Alpha)'),
      B: calcArea('B', 'B GATES'),
      C: calcArea('C', 'C GATES'),
      ECHO: calcArea('ECHO', 'ECHO STANDS'),
    };
  }, [parseResult, selectedRecordIds, busNumber, releasedTime, routingRevision]);

  // Current active summary
  const activeSummary = summaries[selectedTab];

  // Records filtered for current concourse tab (all records in area)
  const currentAreaRecords = useMemo(() => {
    if (!parseResult) return [];
    return IttAreaAssignmentService.filterRecordsForArea(parseResult.records, selectedTab);
  }, [parseResult, selectedTab]);

  // Count of selected flights in current area
  const selectedCountInCurrentArea = useMemo(() => {
    return currentAreaRecords.filter((r) => selectedRecordIds.has(r.recordId)).length;
  }, [currentAreaRecords, selectedRecordIds]);

  // Total passengers in current concourse (all flights in area vs selected)
  const currentAreaTotalAllPax = useMemo(() => {
    return IttConnectionCalculationService.sumPassengerTotal(currentAreaRecords);
  }, [currentAreaRecords]);

  // Total passengers of selected flights in current area
  const currentAreaSelectedPax = activeSummary?.totalPax ?? 0;

  // Active Cabin Breakdown for Passenger Count Summary Card
  const activeCabinBreakdown = useMemo(() => {
    if (!activeSummary) {
      return { f: 0, j: 0, w: 0, y: 0, inf: 0, chd: 0, seated: 0, total: 0 };
    }
    const records = activeSummary.records;
    return {
      f: records.reduce((acc, r) => acc + (r.firstClass || 0), 0),
      j: records.reduce((acc, r) => acc + (r.businessClass || 0), 0),
      w: records.reduce((acc, r) => acc + (r.premiumEconomy || 0), 0),
      y: records.reduce((acc, r) => acc + (r.economyClass || 0), 0),
      inf: records.reduce((acc, r) => acc + (r.infantCount || 0), 0),
      chd: records.reduce((acc, r) => acc + (r.childCount || 0), 0),
      seated: activeSummary.totalSeatedPax,
      total: activeSummary.totalPax,
    };
  }, [activeSummary]);

  // Active displayed output for current tab (supports manual override)
  const activeOutputText = useMemo(() => {
    if (!activeSummary) return '';
    return isModified[selectedTab] ? manualOutputs[selectedTab] : activeSummary.teamsMessage;
  }, [selectedTab, isModified, manualOutputs, activeSummary]);

  // Atomic parser transaction
  const executeParse = useCallback(
    (text: string) => {
      if (!text.trim()) {
        setMacsParseResult(null);
        setMacsSelectedRecordIds(new Set());
        return;
      }
      const res = IttMacsParser.parseMacsReport(text, parsingMode, childCountMode);
      setMacsParseResult(res);
      // By default, select all valid records
      const validIds = new Set(res.records.filter((r) => r.isValid).map((r) => r.recordId));
      setMacsSelectedRecordIds(validIds);
    },
    [parsingMode, childCountMode]
  );

  // Toggle selection for an Action Plan connection row
  const toggleApPlanSelection = useCallback((planId: string) => {
    const recId = `ap-${planId}`;
    setSelectedApPlanIds((prev) => {
      const next = new Set(prev);
      if (next.has(planId)) {
        next.delete(planId);
      } else {
        next.add(planId);
      }
      return next;
    });
    setApCardExcludedIds((prev) => {
      if (!prev.has(recId)) return prev;
      const next = new Set(prev);
      next.delete(recId);
      return next;
    });
  }, []);

  const selectAllVisibleActionPlans = useCallback(() => {
    setSelectedApPlanIds((prev) => {
      const next = new Set(prev);
      filteredActionPlanRows.forEach((row) => next.add(row.planId));
      return next;
    });
    setApCardExcludedIds((prev) => {
      const next = new Set(prev);
      filteredActionPlanRows.forEach((row) => next.delete(row.recordId));
      return next;
    });
  }, [filteredActionPlanRows]);

  const clearActionPlanSelection = useCallback(() => {
    setSelectedApPlanIds(new Set());
    setApCardExcludedIds(new Set());
    setApPaxOverrides({});
  }, []);

  // Toggle selection for an individual flight box
  const toggleFlightSelection = useCallback(
    (recordId: string) => {
      if (sourceMode === 'action_plan') {
        setApCardExcludedIds((prev) => {
          const next = new Set(prev);
          if (next.has(recordId)) {
            next.delete(recordId);
          } else {
            next.add(recordId);
          }
          return next;
        });
        return;
      }
      setMacsSelectedRecordIds((prev) => {
        const next = new Set(prev);
        if (next.has(recordId)) {
          next.delete(recordId);
        } else {
          next.add(recordId);
        }
        return next;
      });
    },
    [sourceMode]
  );

  // Select all flights in current concourse
  const selectAllCurrentArea = useCallback(() => {
    if (sourceMode === 'action_plan') {
      setApCardExcludedIds((prev) => {
        const next = new Set(prev);
        currentAreaRecords.forEach((r) => next.delete(r.recordId));
        return next;
      });
      return;
    }
    setMacsSelectedRecordIds((prev) => {
      const next = new Set(prev);
      currentAreaRecords.forEach((r) => next.add(r.recordId));
      return next;
    });
  }, [sourceMode, currentAreaRecords]);

  // Deselect all flights in current concourse
  const deselectAllCurrentArea = useCallback(() => {
    if (sourceMode === 'action_plan') {
      setApCardExcludedIds((prev) => {
        const next = new Set(prev);
        currentAreaRecords.forEach((r) => next.add(r.recordId));
        return next;
      });
      return;
    }
    setMacsSelectedRecordIds((prev) => {
      const next = new Set(prev);
      currentAreaRecords.forEach((r) => next.delete(r.recordId));
      return next;
    });
  }, [sourceMode, currentAreaRecords]);

  // Interactive passenger counter update for a flight box
  const handleUpdatePax = useCallback(
    (
      recordId: string,
      field: 'firstClass' | 'businessClass' | 'premiumEconomy' | 'economyClass' | 'infantCount' | 'childCount',
      delta: number,
      directValue?: number
    ) => {
      if (sourceMode === 'action_plan') {
        const currentRec = apConverted.parseResult?.records.find((r) => r.recordId === recordId);
        if (!currentRec) return;
        const currentVal = currentRec[field] || 0;
        const nextVal = directValue !== undefined ? Math.max(0, directValue) : Math.max(0, currentVal + delta);
        setApPaxOverrides((prev) => ({
          ...prev,
          [recordId]: {
            ...(prev[recordId] || {}),
            [field]: nextVal,
          },
        }));
        return;
      }

      setMacsParseResult((prev) => {
        if (!prev) return null;
        const nextRecords = prev.records.map((r) => {
          if (r.recordId !== recordId) return r;
          const currentVal = r[field] || 0;
          const nextVal = directValue !== undefined ? Math.max(0, directValue) : Math.max(0, currentVal + delta);
          const nextR: IttConnectionRecord = {
            ...r,
            [field]: nextVal,
          };
          const seated = IttConnectionCalculationService.calculateSeatedTotal(nextR);
          const total = IttConnectionCalculationService.calculateTotalPassengers(
            {
              seatedPassengerTotal: seated,
              infantCount: nextR.infantCount,
              childCount: nextR.childCount,
            },
            childCountMode
          );
          return {
            ...nextR,
            seatedPassengerTotal: seated,
            totalPassengerCount: total,
            hasPax: total > 0,
          };
        });

        return {
          ...prev,
          records: nextRecords,
        };
      });
    },
    [sourceMode, apConverted.parseResult, childCountMode]
  );

  // Toggle Child Count Mode (Additive vs Included in Economy)
  const handleToggleChildMode = useCallback(() => {
    setChildCountMode((prevMode) => {
      const nextMode: ChildCountMode =
        prevMode === 'additionalToSeatedTotal' ? 'alreadyIncludedInEconomy' : 'additionalToSeatedTotal';
      setMacsParseResult((prevRes) => {
        if (!prevRes) return null;
        return {
          ...prevRes,
          records: prevRes.records.map((r) => {
            const total = IttConnectionCalculationService.calculateTotalPassengers(
              {
                seatedPassengerTotal: r.seatedPassengerTotal,
                infantCount: r.infantCount,
                childCount: r.childCount,
              },
              nextMode
            );
            return { ...r, totalPassengerCount: total };
          }),
        };
      });
      return nextMode;
    });
  }, []);

  // Handle Convert Action
  const handleConvert = useCallback(() => {
    setSourceMode('macs');
    executeParse(rawInput);
  }, [rawInput, executeParse]);

  // Handle Paste Action
  const handlePaste = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setSourceMode('macs');
        setRawInput(text);
        executeParse(text);
      }
    } catch {
      // Fallback
    }
  }, [executeParse]);

  // Handle Clear Input Only
  const handleClearInput = useCallback(() => {
    setRawInput('');
    setMacsParseResult(null);
    setMacsSelectedRecordIds(new Set());
  }, []);

  // Handle Clear Generated Outputs
  const handleClearOutputs = useCallback(() => {
    setManualOutputs({ ALL: '', A: '', B: '', C: '', ECHO: '' });
    setIsModified({ ALL: false, A: false, B: false, C: false, ECHO: false });
    setIsEditingActive({ ALL: false, A: false, B: false, C: false, ECHO: false });
  }, []);

  // Handle Clear Everything
  const handleClearEverything = useCallback(() => {
    setRawInput('');
    setMacsParseResult(null);
    setMacsSelectedRecordIds(new Set());
    setSelectedApPlanIds(new Set());
    setApCardExcludedIds(new Set());
    setApPaxOverrides({});
    setBusNumber('');
    setReleasedTime(getDubaiTimeHm());
    setIsLiveClock(true);
    handleClearOutputs();
    setIsClearConfirmOpen(false);
  }, [handleClearOutputs]);

  // Unsaved checker for window manager
  const hasUnsavedContent = useMemo(() => {
    return Boolean(
      rawInput.trim() ||
        parseResult ||
        isModified.ALL ||
        isModified.A ||
        isModified.B ||
        isModified.C ||
        isModified.ECHO
    );
  }, [rawInput, parseResult, isModified]);

  useEffect(() => {
    if (registerUnsavedChecker && windowId) {
      registerUnsavedChecker(windowId, () => hasUnsavedContent);
    }
    return () => {
      if (unregisterUnsavedChecker && windowId) unregisterUnsavedChecker(windowId);
    };
  }, [registerUnsavedChecker, unregisterUnsavedChecker, windowId, hasUnsavedContent]);

  // Copy handler
  const handleCopy = useCallback(
    async (tab: 'ALL' | 'A' | 'B' | 'C' | 'ECHO') => {
      const textToCopy = isModified[tab] ? manualOutputs[tab] : summaries[tab]?.teamsMessage || '';
      if (!textToCopy) return;

      try {
        await navigator.clipboard.writeText(textToCopy);
        const nameMap: Record<string, string> = {
          ALL: 'All Gates',
          A: 'A Gate',
          B: 'B Gate',
          C: 'C Gate',
          ECHO: 'Echo Stands',
        };
        setCopyFeedback(`${nameMap[tab] || tab} message copied (${summaries[tab]?.totalPax ?? 0} PAX)`);
        setTimeout(() => setCopyFeedback(null), 3000);
      } catch {
        setCopyFeedback('Copy failed');
        setTimeout(() => setCopyFeedback(null), 3000);
      }
    },
    [isModified, manualOutputs, summaries]
  );

  // Line count calculation for MACS input
  const inputLineCount = useMemo(() => {
    if (!rawInput) return 0;
    return rawInput.split(/\r?\n/).length;
  }, [rawInput]);

  return (
    <div className="flex flex-col h-full bg-[var(--theme-background)] text-[var(--theme-text)] font-sans overflow-hidden">
      {/* Top Toolbar */}
      <div className="border-b border-[var(--theme-border)] bg-[var(--theme-toolbar)] px-4 py-2.5 shrink-0 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
            <Bus className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xs font-black uppercase tracking-wider font-mono text-[var(--theme-text)] flex items-center gap-2">
              <span>ITT Bus to Teams Converter</span>
              <span className="px-2 py-0.5 rounded text-[9px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                Single Source of Truth
              </span>
            </h2>
            <span className="text-[10px] text-[var(--theme-text-secondary)] font-mono">
              Live Flight Selection · Dynamic PAX Recalculation · Zero Excel Grids
            </span>
          </div>
        </div>

        {/* Operational Header Actions (Original Toolbar Only) */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handlePaste}
            className="px-2.5 py-1.5 rounded-xl bg-[var(--theme-card)] hover:bg-[var(--theme-hover)] text-[var(--theme-text)] border border-[var(--theme-border)] text-xs font-mono font-bold transition-colors flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#059669]" />
            <span>Paste & Convert</span>
          </button>

          <button
            type="button"
            onClick={handleConvert}
            className="px-3 py-1.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-mono font-black transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5 text-white" />
            <span>Convert</span>
          </button>

          <button
            type="button"
            onClick={() => setIsClearConfirmOpen(true)}
            className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-mono font-bold transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5 text-rose-400" />
            <span>Clear</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setReleasedTime(getDubaiTimeHm());
              setIsLiveClock(true);
            }}
            className={`px-2.5 py-1.5 rounded-xl border text-xs font-mono transition-colors flex items-center gap-1.5 cursor-pointer ${
              isLiveClock
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 font-bold'
                : 'bg-[var(--theme-card)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] border-[var(--theme-border)]'
            }`}
            title="Sync Released At to current Gulf Standard Time (Asia/Dubai, UTC+4)"
          >
            <Clock className="w-3.5 h-3.5 text-amber-400" />
            <span>{isLiveClock ? 'Live GST Active' : 'Use Current Time'}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleChildMode}
            className="px-2.5 py-1.5 rounded-xl bg-[var(--theme-card)] hover:bg-[var(--theme-hover)] text-[var(--theme-text)] border border-[var(--theme-border)] text-[11px] font-mono transition-colors flex items-center gap-1 cursor-pointer"
            title="Toggle Child Count calculation mode"
          >
            <span className="text-[var(--theme-text-secondary)]">CHD:</span>
            <span className={childCountMode === 'additionalToSeatedTotal' ? 'text-amber-400 font-bold' : 'text-sky-300'}>
              {childCountMode === 'additionalToSeatedTotal' ? '+CHD (Additive)' : 'in Economy (Y)'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowDiagnosticAudit((prev) => !prev)}
            className={`px-2.5 py-1.5 rounded-xl border text-xs font-mono font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
              showDiagnosticAudit
                ? 'bg-sky-500/25 text-sky-300 border-sky-500/40'
                : 'bg-[var(--theme-card)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] border-[var(--theme-border)]'
            }`}
          >
            <Activity className="w-3.5 h-3.5 text-sky-400" />
            <span>{showDiagnosticAudit ? 'Hide Audit' : 'Audit Cards'}</span>
          </button>
        </div>
      </div>

      {/* Operational Status Badges Bar: Bus Number Badge, Released Time Badge, Flight Count Badge */}
      <div className="bg-[var(--theme-card)] border-b border-[var(--theme-border)] px-4 py-2 flex flex-wrap items-center justify-between gap-3 text-xs font-mono shrink-0 shadow-inner">
        <div className="flex flex-wrap items-center gap-3">
          {/* Bus Number Badge */}
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-400 font-bold">
            <Bus className="w-3.5 h-3.5" />
            <span>Bus:</span>
            <input
              type="text"
              value={busNumber}
              onChange={(e) => setBusNumber(e.target.value)}
              placeholder="___"
              className="w-14 px-1.5 py-0.5 bg-[var(--theme-bg)] border border-amber-500/40 rounded-lg text-amber-300 font-black text-center focus:outline-none focus:border-amber-400"
            />
          </div>

          {/* Released Time Badge */}
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-sky-500/15 border border-sky-500/35 text-sky-300 font-bold">
            <Clock className="w-3.5 h-3.5 text-sky-400" />
            <span>Released:</span>
            <input
              type="text"
              value={releasedTime}
              onChange={(e) => {
                setReleasedTime(e.target.value);
                setIsLiveClock(false);
              }}
              placeholder="HH:mm"
              maxLength={5}
              className="w-14 px-1.5 py-0.5 bg-[var(--theme-bg)] border border-sky-500/40 rounded-lg text-sky-200 font-black text-center focus:outline-none focus:border-sky-400"
            />
            <span className="text-[10px] text-sky-400/80">GST</span>
          </div>

          {/* Flight Count Badge */}
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-purple-500/15 border border-purple-500/35 text-purple-300 font-bold">
            <PlaneTakeoff className="w-3.5 h-3.5 text-purple-400" />
            <span>Flights:</span>
            <span className="text-purple-200 font-black">
              {parseResult ? `${selectedCountInCurrentArea} / ${currentAreaRecords.length}` : '0'} Active
            </span>
          </div>
        </div>

        {/* Inbound Flight Detected Metadata */}
        {parseResult && (
          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <span className="text-emerald-400 font-bold">I/B: {parseResult.inboundFlight}</span>
            {parseResult.inboundDate && (
              <span className="text-sky-300">Date: {parseResult.inboundDate}</span>
            )}
            {parseResult.inboundStand && (
              <span className="text-amber-300">Stand: {parseResult.inboundStand}</span>
            )}
            {parseResult.inboundArrivalTime && (
              <span className="text-purple-300">Arr: {parseResult.inboundArrivalTime}</span>
            )}
            <span className="text-amber-300 bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 rounded-full font-bold">
              Report Total: {parseResult.records.reduce((acc, r) => acc + r.totalPassengerCount, 0)} PAX
            </span>
          </div>
        )}
      </div>

      {/* Main Split Layout: Left MACS Input (~45%), Right Generated Outputs & Flight Cards (~55%) */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-0 overflow-hidden">
        {/* Left Column: Source Switcher (MACS TI/ALL vs Live Action Plan View & Select) */}
        <div className="lg:col-span-5 flex flex-col p-3 border-r border-[var(--theme-border)] bg-[var(--theme-background)] overflow-hidden">
          {/* Source Mode Tabs */}
          <div className="flex items-center gap-1.5 mb-2.5 p-1 rounded-xl bg-[var(--theme-card)] border border-[var(--theme-border)] shrink-0 font-mono text-xs">
            <button
              type="button"
              onClick={() => setSourceMode('macs')}
              className={`flex-1 px-2.5 py-1.5 rounded-lg font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                sourceMode === 'macs'
                  ? 'bg-[#059669] text-white shadow-sm'
                  : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
              }`}
            >
              <Terminal className="w-3.5 h-3.5 shrink-0" />
              <span>MACS TI/ALL</span>
              {inputLineCount > 0 && (
                <span className="px-1.5 py-0 rounded-full text-[10px] bg-black/20">
                  {inputLineCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSourceMode('action_plan')}
              className={`flex-1 px-2.5 py-1.5 rounded-lg font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                sourceMode === 'action_plan'
                  ? 'bg-[#059669] text-white shadow-sm'
                  : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
              <span>Action Plan</span>
              <span className="px-1.5 py-0 rounded-full text-[10px] bg-black/20">
                {selectedApPlanIds.size > 0 ? `${selectedApPlanIds.size}/${allActionPlanRows.length}` : allActionPlanRows.length}
              </span>
            </button>
          </div>

          {sourceMode === 'macs' ? (
            <>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-mono font-bold text-[var(--theme-text)] uppercase tracking-wider flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5 text-[#059669]" />
                    <span>PASTE TI/ALL FROM MACS</span>
                  </label>
                  {inputLineCount > 0 && (
                    <span className="px-2 py-0.2 rounded-full text-[10px] font-mono font-bold bg-[#059669]/15 text-[#059669] border border-[#059669]/30">
                      {inputLineCount} lines · {rawInput.length} chars
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleClearInput}
                  className="text-[10px] font-mono text-[var(--theme-text-secondary)] hover:text-rose-400 cursor-pointer"
                >
                  Clear Input Only
                </button>
              </div>

              {/* Auto-Expanding Textarea */}
              <textarea
                value={rawInput}
                rows={Math.min(28, Math.max(10, inputLineCount + 2))}
                onChange={(e) => {
                  setRawInput(e.target.value);
                  executeParse(e.target.value);
                }}
                placeholder="Paste complete MACS TI/ALL report here (e.g. EK0804 18NOV DXB F03 2115/2139 PAX 330...)"
                className="flex-1 min-h-[220px] w-full p-3.5 bg-[var(--theme-bg)] border border-[var(--theme-border)] focus:border-[#059669] rounded-xl font-mono text-xs text-[var(--theme-text)] placeholder:text-[var(--theme-text-secondary)]/60 outline-none resize-none leading-relaxed whitespace-pre scrollbar-thin overflow-y-auto transition-all"
              />

              {/* Validation & Aggregate Warning Panel */}
              {macsParseResult && (
                <div className="mt-2.5 p-2.5 bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-xl space-y-1.5 max-h-36 overflow-y-auto font-mono text-xs shrink-0">
                  <div className="flex items-center justify-between text-[11px] font-bold border-b border-[var(--theme-border)] pb-1 text-[var(--theme-text)]">
                    <span className="flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Validation Invariants</span>
                    </span>
                    <span className="text-[10px] text-[var(--theme-text-secondary)]">
                      Skipped: {macsParseResult.malformedSkipped} · Duplicates: {macsParseResult.duplicateRecordsSkipped} · Incomplete: {macsParseResult.missingGates}
                    </span>
                  </div>
                  {macsParseResult.warnings.length > 0 ? (
                    <div className="space-y-1 text-[11px] text-amber-300">
                      {macsParseResult.warnings.map((w, idx) => (
                        <div key={idx} className="flex items-start gap-1.5">
                          <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0 mt-0.5" />
                          <span>
                            Record {w.sequence}, {w.flight}: {w.reason}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[11px] text-emerald-400 flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      <span>All parsed records passed gate, time, and passenger validation cleanly.</span>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            /* Action Plan Live View & Selection Panel */
            <div className="flex-1 flex flex-col min-h-0 space-y-2 font-mono text-xs">
              {/* Filter & Search Bar */}
              <div className="space-y-1.5 shrink-0">
                <div className="relative flex items-center">
                  <Search className="w-3.5 h-3.5 text-[var(--theme-text-secondary)] absolute left-2.5 pointer-events-none" />
                  <input
                    type="search"
                    value={apSearchQuery}
                    onChange={(e) => setApSearchQuery(e.target.value)}
                    placeholder="Search I/B, O/B, dest, origin, bay/gate..."
                    aria-label="Search Action Plan connections"
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-[#059669] focus:outline-none text-xs text-[var(--theme-text)] placeholder:text-[var(--theme-text-secondary)]"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setApShowIttOnly((prev) => !prev)}
                      className={`px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors cursor-pointer ${
                        apShowIttOnly
                          ? 'bg-sky-500/20 text-sky-400 border-sky-500/40'
                          : 'bg-[var(--theme-card)] text-[var(--theme-text-secondary)] border-[var(--theme-border)] hover:text-[var(--theme-text)]'
                      }`}
                    >
                      {apShowIttOnly ? 'ITT Eligible Only' : 'All Connections'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setApShowCompleted((prev) => !prev)}
                      className={`px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors cursor-pointer ${
                        apShowCompleted
                          ? 'bg-amber-500/20 text-amber-400 border-amber-500/40'
                          : 'bg-[var(--theme-card)] text-[var(--theme-text-secondary)] border-[var(--theme-border)] hover:text-[var(--theme-text)]'
                      }`}
                    >
                      {apShowCompleted ? 'Including Completed' : 'Active Only'}
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={selectAllVisibleActionPlans}
                      disabled={filteredActionPlanRows.length === 0}
                      className="px-2 py-1 rounded-lg bg-[var(--theme-card)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[10px] font-bold text-[var(--theme-text)] disabled:opacity-40 cursor-pointer"
                    >
                      Select All ({filteredActionPlanRows.length})
                    </button>
                    <button
                      type="button"
                      onClick={clearActionPlanSelection}
                      disabled={selectedApPlanIds.size === 0}
                      className="px-2 py-1 rounded-lg bg-[var(--theme-card)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[10px] font-bold text-rose-400 disabled:opacity-40 cursor-pointer"
                    >
                      Clear ({selectedApPlanIds.size})
                    </button>
                  </div>
                </div>
              </div>

              {/* Inbound Flight Quick-Filter Chips */}
              {apInboundGroups.length > 0 && (
                <div className="flex items-center gap-1 overflow-x-auto pb-1 shrink-0 scrollbar-thin">
                  <button
                    type="button"
                    onClick={() => setApInboundFilter('ALL')}
                    className={`px-2 py-1 rounded-lg border text-[10px] font-bold whitespace-nowrap cursor-pointer transition-colors ${
                      apInboundFilter === 'ALL'
                        ? 'bg-amber-500/20 text-amber-400 border-amber-500/40'
                        : 'bg-[var(--theme-card)] text-[var(--theme-text-secondary)] border-[var(--theme-border)] hover:text-[var(--theme-text)]'
                    }`}
                  >
                    All I/B ({apScopedRows.length})
                  </button>
                  {apInboundGroups.map((grp) => (
                    <button
                      key={grp.inboundFlight}
                      type="button"
                      onClick={() =>
                        setApInboundFilter((curr) =>
                          curr === grp.inboundFlight ? 'ALL' : grp.inboundFlight
                        )
                      }
                      title={`${grp.inboundFlight} · ${grp.arrivalArea} (${grp.bayGate}) · ${grp.totalPax} PAX`}
                      className={`px-2 py-1 rounded-lg border text-[10px] font-bold whitespace-nowrap cursor-pointer transition-colors ${
                        apInboundFilter === grp.inboundFlight
                          ? 'bg-sky-500/20 text-sky-400 border-sky-500/40'
                          : 'bg-[var(--theme-card)] text-[var(--theme-text-secondary)] border-[var(--theme-border)] hover:text-[var(--theme-text)]'
                      }`}
                    >
                      {grp.inboundFlight} ({grp.count})
                    </button>
                  ))}
                </div>
              )}

              {/* Multi-Inbound Advisory */}
              {apConverted.distinctInboundFlights.length > 1 && (
                <div className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-400 text-[10px] flex items-start gap-1.5 shrink-0">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    Multiple inbound flights selected ({apConverted.distinctInboundFlights.join(', ')}). Teams header uses {apConverted.distinctInboundFlights[0]}; filter an I/B chip for a single-flight bus.
                  </span>
                </div>
              )}

              {/* Scrollable Action Plan Connection List */}
              <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1 scrollbar-thin">
                {filteredActionPlanRows.length === 0 ? (
                  <div className="p-6 text-center rounded-xl border border-dashed border-[var(--theme-border)] bg-[var(--theme-card)] text-[var(--theme-text-secondary)] space-y-1">
                    <p className="font-bold text-xs text-[var(--theme-text)]">
                      {allActionPlanRows.length === 0
                        ? 'No Action Plan records loaded'
                        : 'No connections match current filters'}
                    </p>
                    <p className="text-[11px]">
                      {allActionPlanRows.length === 0
                        ? 'Upload or import connections inside Action Plan to view and select them here.'
                        : 'Try clearing the search, switching All Connections, or enabling Completed records.'}
                    </p>
                  </div>
                ) : (
                  filteredActionPlanRows.map((row) => {
                    const isChecked = selectedApPlanIds.has(row.planId);
                    const areaBadgeClass =
                      row.gateArea === 'A'
                        ? 'bg-amber-500/20 text-amber-400 border-amber-500/40'
                        : row.gateArea === 'B'
                          ? 'bg-sky-500/20 text-sky-400 border-sky-500/40'
                          : row.gateArea === 'C'
                            ? 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40'
                            : 'bg-purple-500/20 text-purple-400 border-purple-500/40';

                    return (
                      <div
                        key={row.planId}
                        role="button"
                        tabIndex={0}
                        onClick={() => toggleApPlanSelection(row.planId)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            toggleApPlanSelection(row.planId);
                          }
                        }}
                        className={`p-2.5 rounded-xl border transition-all cursor-pointer select-none ${
                          isChecked
                            ? 'bg-[var(--theme-selected)]/40 border-amber-500/60 shadow-sm'
                            : 'bg-[var(--theme-card)] border-[var(--theme-border)] hover:border-amber-500/40 hover:bg-[var(--theme-hover)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            <span className="mt-0.5 text-amber-400 shrink-0">
                              {isChecked ? (
                                <CheckSquare className="w-4 h-4 text-amber-500" />
                              ) : (
                                <Square className="w-4 h-4 text-[var(--theme-text-secondary)]" />
                              )}
                            </span>
                            <div className="min-w-0 space-y-1">
                              {/* Inbound Line */}
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                <PlaneLanding className="w-3 h-3 text-sky-400 shrink-0" />
                                <span className="font-black text-[var(--theme-text)]">
                                  {row.inboundFlight}
                                </span>
                                {row.inboundOrigin && (
                                  <span className="text-[var(--theme-text-secondary)]">
                                    {row.inboundOrigin}
                                  </span>
                                )}
                                <span className="px-1.5 py-0 rounded bg-[var(--theme-bg)] border border-[var(--theme-border)] text-[10px] text-[var(--theme-text-secondary)] flex items-center gap-1">
                                  <MapPin className="w-2.5 h-2.5 text-emerald-400" />
                                  {row.arrivalArea} · {row.inboundBayGate}
                                </span>
                              </div>

                              {/* Outbound Line */}
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                <PlaneTakeoff className="w-3 h-3 text-emerald-400 shrink-0" />
                                <span className="font-black text-emerald-400">
                                  {row.outboundFlight}
                                </span>
                                <span className="font-bold text-sky-400">{row.destination}</span>
                                <span className={`px-1.5 py-0 rounded text-[10px] font-black border ${areaBadgeClass}`}>
                                  {row.outboundGate}
                                </span>
                                <span className="text-[10px] text-[var(--theme-text-secondary)]">
                                  {row.departureTime}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Right Metrics Column */}
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-400 font-black text-[11px]">
                              {row.totalPax} PAX
                            </span>
                            <div className="flex items-center gap-1">
                              {row.isIttEligible && (
                                <span className="px-1.5 py-0 rounded bg-sky-500/15 border border-sky-500/35 text-sky-400 text-[9px] font-bold">
                                  ITT
                                </span>
                              )}
                              {row.isTightConnect && (
                                <span className="px-1.5 py-0 rounded bg-amber-500/20 border border-amber-500/40 text-amber-400 text-[9px] font-bold">
                                  {row.connTime}
                                </span>
                              )}
                              {!row.isTightConnect && row.connTime !== '—' && (
                                <span className="text-[9px] text-[var(--theme-text-secondary)]">
                                  {row.connTime}
                                </span>
                              )}
                              {row.isCompleted && (
                                <span className="px-1.5 py-0 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[9px] font-bold">
                                  DONE
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Passenger Summary Card, Interactive Flight Cards & Teams Message Preview */}
        <div className="lg:col-span-7 flex flex-col p-3 bg-[var(--theme-background)] overflow-hidden space-y-2">
          {/* Passenger Count Summary Card */}
          <div className="p-3.5 bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-2xl shadow-sm shrink-0 font-mono">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--theme-border)]/60 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-xl bg-[#059669]/20 text-[#059669] flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-xs font-black uppercase tracking-wider text-[var(--theme-text)]">
                    Passenger Count Summary
                  </span>
                  <span className="text-[10px] text-[var(--theme-text-secondary)] block">
                    Active Bus Allocation ({selectedTab === 'ALL' ? 'All Concourses' : `${selectedTab} Concourse`})
                  </span>
                </div>
              </div>

              <div className="text-right">
                <span className="text-[10px] text-[var(--theme-text-secondary)] uppercase block">Total On Bus</span>
                <span className="text-xl font-black text-[#059669]">
                  {currentAreaSelectedPax} PAX
                </span>
              </div>
            </div>

              {/* Cabin Breakdown Pills */}
              <div className="pt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 font-bold">
                    Y: {activeCabinBreakdown.y}
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-300 font-bold">
                    J: {activeCabinBreakdown.j}
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-purple-500/15 border border-purple-500/30 text-purple-300 font-bold">
                    F: {activeCabinBreakdown.f}
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 font-bold">
                    W: {activeCabinBreakdown.w}
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-pink-500/15 border border-pink-500/30 text-pink-300 font-bold">
                    INF: {activeCabinBreakdown.inf}
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-teal-500/15 border border-teal-500/30 text-teal-300 font-bold">
                    CHD: {activeCabinBreakdown.chd}
                  </span>
                </div>

                <div className="text-[11px] text-[var(--theme-text-secondary)] flex items-center gap-2">
                  <span>Seated: <strong className="text-[var(--theme-text)]">{activeCabinBreakdown.seated}</strong></span>
                  <span>·</span>
                  <span>Flights: <strong className="text-amber-400">{selectedCountInCurrentArea}</strong></span>
                  {selectedTab === 'ALL' && currentAreaTotalAllPax > currentAreaSelectedPax && (
                    <span className="text-[10px] text-amber-300">
                      (of {currentAreaTotalAllPax} telex PAX)
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Concourse Tabs & View Mode Switcher */}
            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1 bg-[var(--theme-card)] p-1 rounded-xl border border-[var(--theme-border)] font-mono text-xs overflow-x-auto">
                {(['ALL', 'A', 'B', 'C', 'ECHO'] as const).map((tab) => {
                  const count =
                    tab === 'ALL'
                      ? parseResult?.allGateCount ?? 0
                      : tab === 'A'
                      ? parseResult?.aGateCount ?? 0
                      : tab === 'B'
                      ? parseResult?.bGateCount ?? 0
                      : tab === 'C'
                      ? parseResult?.cGateCount ?? 0
                      : parseResult?.echoGateCount ?? 0;

                  const labelMap: Record<string, string> = {
                    ALL: 'ALL GATES',
                    A: 'A GATES',
                    B: 'B GATES',
                    C: 'C GATES',
                    ECHO: 'ECHO STANDS',
                  };

                  const accentColor =
                    tab === 'ALL'
                      ? 'text-emerald-400'
                      : tab === 'A'
                      ? 'text-amber-400'
                      : tab === 'B'
                      ? 'text-sky-400'
                      : tab === 'C'
                      ? 'text-cyan-400'
                      : 'text-purple-400';

                  const isTabActive = selectedTab === tab;

                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setSelectedTab(tab)}
                      className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                        isTabActive
                          ? 'bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] shadow-sm text-[var(--theme-text)]'
                          : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                      }`}
                    >
                      <span className={accentColor}>{labelMap[tab]}</span>
                      <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-[var(--theme-bg)] text-[var(--theme-text)]">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* View Mode Switcher + Single Always-Visible Copy Button */}
              <div className="flex items-center gap-2 shrink-0 font-mono text-xs">
                <div className="flex items-center bg-[var(--theme-card)] p-0.5 rounded-lg border border-[var(--theme-border)]">
                  <button
                    type="button"
                    onClick={() => setViewMode('boxes')}
                    className={`px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer transition-colors ${
                      viewMode === 'boxes'
                        ? 'bg-[#059669] text-white'
                        : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                    }`}
                  >
                    Flight Cards
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('preview')}
                    className={`px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer transition-colors ${
                      viewMode === 'preview'
                        ? 'bg-[#059669] text-white'
                        : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                    }`}
                  >
                    Teams Output
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => handleCopy(selectedTab)}
                  className="px-3.5 py-1.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-mono font-black transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer"
                  title={`Copy ${selectedTab} Teams message`}
                >
                  <Copy className="w-3.5 h-3.5 text-white" />
                  <span>Copy</span>
                </button>
              </div>
            </div>

            {/* Sub-bar: Selection Counters & Select All / Deselect All */}
            <div className="bg-[var(--theme-card)] border border-[var(--theme-border)] px-3 py-1.5 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs font-mono shrink-0">
              <div className="flex items-center gap-3">
                <span className="text-[var(--theme-text-secondary)]">
                  Selected for Bus:{' '}
                  <strong className="text-amber-400 font-bold">{selectedCountInCurrentArea}</strong> /{' '}
                  {currentAreaRecords.length} flights
                </span>
                <span className="text-zinc-600">|</span>
                <span className="text-[var(--theme-text-secondary)]">
                  Total Bus PAX:{' '}
                  <strong className="text-emerald-400 font-black text-sm">{currentAreaSelectedPax} PAX</strong>
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={selectAllCurrentArea}
                  className="px-2.5 py-0.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[10px] font-bold text-[var(--theme-text)] border border-[var(--theme-border)] cursor-pointer"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={deselectAllCurrentArea}
                  className="px-2.5 py-0.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[10px] font-bold text-[var(--theme-text-secondary)] hover:text-rose-400 border border-[var(--theme-border)] cursor-pointer"
                >
                  Deselect All
                </button>
              </div>
            </div>

            {/* Copy Feedback Toast */}
            {copyFeedback && (
              <div className="px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-mono flex items-center gap-2 animate-in fade-in shrink-0">
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>{copyFeedback}</span>
              </div>
            )}

            {/* MAIN VIEW AREA: Flight Cards OR Larger-Font Teams Output Preview */}
            {viewMode === 'boxes' ? (
              <div className="flex-1 flex flex-col min-h-0 bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-2xl overflow-hidden shadow-inner">
                <div className="bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] px-3 py-2 flex items-center justify-between text-xs font-mono shrink-0">
                  <span className="font-bold text-[var(--theme-text)] uppercase tracking-wider">
                    Interactive Flight Cards ({selectedTab === 'ALL' ? 'All Areas' : `${selectedTab} Concourse`})
                  </span>
                  <span className="text-[10px] text-[var(--theme-text-secondary)]">
                    Toggle checkbox for bus · Use + / - to adjust PAX numbers
                  </span>
                </div>

                {/* Scrollable List of Flight Cards */}
                <div className="flex-1 p-3 space-y-2.5 overflow-y-auto font-mono text-xs">
                  {currentAreaRecords.length === 0 ? (
                    <div className="p-8 text-center text-[var(--theme-text-secondary)] font-mono">
                      <p className="text-sm">No connections detected for {selectedTab} area.</p>
                      <p className="text-[11px] text-zinc-500 mt-1">Paste a MACS report on the left and click Convert.</p>
                    </div>
                  ) : (
                    currentAreaRecords.map((r) => {
                      const isSelected = selectedRecordIds.has(r.recordId);
                      const gateColor =
                        r.gateArea === 'A'
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                          : r.gateArea === 'B'
                          ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                          : r.gateArea === 'C'
                          ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                          : 'bg-purple-500/20 text-purple-300 border-purple-500/40';

                      return (
                        <div
                          key={r.recordId}
                          className={`p-3 rounded-xl border transition-all ${
                            isSelected
                              ? 'bg-[var(--theme-card-secondary)] border-amber-500/50 shadow-sm'
                              : 'bg-[var(--theme-bg)]/50 border-[var(--theme-border)]/60 opacity-60'
                          }`}
                        >
                          {/* Card Top Row: Checkbox, Flight, Gate, Destination, Departure Time & Flight Total */}
                          <div className="flex items-center justify-between gap-2 border-b border-[var(--theme-border)]/40 pb-2.5">
                            <div className="flex items-center gap-2.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => toggleFlightSelection(r.recordId)}
                                className="text-amber-400 hover:text-amber-300 cursor-pointer p-0.5"
                                title={isSelected ? 'Deselect flight from bus' : 'Select flight for bus'}
                              >
                                {isSelected ? (
                                  <CheckSquare className="w-4 h-4 text-amber-400" />
                                ) : (
                                  <Square className="w-4 h-4 text-zinc-500" />
                                )}
                              </button>

                              <span className={`px-2 py-0.5 rounded text-[11px] font-black border ${gateColor}`}>
                                {r.gate}
                                {r.isIncompleteGate && <span className="ml-1 text-[9px]">(Incomplete)</span>}
                              </span>

                              <span className="font-black text-sm text-[var(--theme-text)]">
                                {r.outboundFlight}
                              </span>

                              <span className="px-2 py-0.5 rounded bg-[var(--theme-bg)] text-sky-300 border border-[var(--theme-border)] text-[11px] font-bold">
                                {IttTeamsMessageFormatter.resolveDisplayDestination(r)}
                              </span>

                              <span className="text-[11px] text-[var(--theme-text-secondary)] font-bold">
                                STD: <span className="text-[var(--theme-text)] font-mono">{r.departureTime}</span>
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              <span className="text-xs font-black text-amber-400 bg-amber-500/10 border border-amber-500/30 px-3 py-1 rounded-xl shadow-xs">
                                {r.totalPassengerCount} PAX
                              </span>
                            </div>
                          </div>

                          {/* Card Bottom Row: Interactive Cabin Breakdown Inputs */}
                          <div className="pt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <div className="flex flex-wrap items-center gap-2">
                              {/* Economy Y */}
                              <div className="flex items-center gap-1 bg-[var(--theme-bg)] px-2 py-1 rounded-lg border border-[var(--theme-border)]">
                                <span className="font-bold text-amber-300">Y:</span>
                                <button
                                  type="button"
                                  onClick={() => handleUpdatePax(r.recordId, 'economyClass', -1)}
                                  className="w-5 h-5 rounded bg-[var(--theme-card)] hover:bg-rose-500/20 text-rose-300 flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <span className="w-6 text-center font-bold text-[var(--theme-text)]">
                                  {r.economyClass}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleUpdatePax(r.recordId, 'economyClass', 1)}
                                  className="w-5 h-5 rounded bg-[var(--theme-card)] hover:bg-emerald-500/20 text-emerald-300 flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>

                              {/* Business J */}
                              <div className="flex items-center gap-1 bg-[var(--theme-bg)] px-2 py-1 rounded-lg border border-[var(--theme-border)]">
                                <span className="font-bold text-sky-300">J:</span>
                                <button
                                  type="button"
                                  onClick={() => handleUpdatePax(r.recordId, 'businessClass', -1)}
                                  className="w-5 h-5 rounded bg-[var(--theme-card)] hover:bg-rose-500/20 text-rose-300 flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <span className="w-6 text-center font-bold text-[var(--theme-text)]">
                                  {r.businessClass}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleUpdatePax(r.recordId, 'businessClass', 1)}
                                  className="w-5 h-5 rounded bg-[var(--theme-card)] hover:bg-emerald-500/20 text-emerald-300 flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>

                              {/* First Class F */}
                              <div className="flex items-center gap-1 bg-[var(--theme-bg)] px-2 py-1 rounded-lg border border-[var(--theme-border)]">
                                <span className="font-bold text-purple-300">F:</span>
                                <button
                                  type="button"
                                  onClick={() => handleUpdatePax(r.recordId, 'firstClass', -1)}
                                  className="w-5 h-5 rounded bg-[var(--theme-card)] hover:bg-rose-500/20 text-rose-300 flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <span className="w-6 text-center font-bold text-[var(--theme-text)]">
                                  {r.firstClass}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleUpdatePax(r.recordId, 'firstClass', 1)}
                                  className="w-5 h-5 rounded bg-[var(--theme-card)] hover:bg-emerald-500/20 text-emerald-300 flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>

                              {/* Premium Economy W */}
                              <div className="flex items-center gap-1 bg-[var(--theme-bg)] px-2 py-1 rounded-lg border border-[var(--theme-border)]">
                                <span className="font-bold text-cyan-300">W:</span>
                                <button
                                  type="button"
                                  onClick={() => handleUpdatePax(r.recordId, 'premiumEconomy', -1)}
                                  className="w-5 h-5 rounded bg-[var(--theme-card)] hover:bg-rose-500/20 text-rose-300 flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <span className="w-6 text-center font-bold text-[var(--theme-text)]">
                                  {r.premiumEconomy}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleUpdatePax(r.recordId, 'premiumEconomy', 1)}
                                  className="w-5 h-5 rounded bg-[var(--theme-card)] hover:bg-emerald-500/20 text-emerald-300 flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>

                              {/* Infant INF */}
                              <div className="flex items-center gap-1 bg-[var(--theme-bg)] px-2 py-1 rounded-lg border border-[var(--theme-border)]">
                                <span className="font-bold text-pink-300">INF:</span>
                                <button
                                  type="button"
                                  onClick={() => handleUpdatePax(r.recordId, 'infantCount', -1)}
                                  className="w-5 h-5 rounded bg-[var(--theme-card)] hover:bg-rose-500/20 text-rose-300 flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <span className="w-5 text-center font-bold text-[var(--theme-text)]">
                                  {r.infantCount}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleUpdatePax(r.recordId, 'infantCount', 1)}
                                  className="w-5 h-5 rounded bg-[var(--theme-card)] hover:bg-emerald-500/20 text-emerald-300 flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>

                              {/* Child CHD */}
                              <div className="flex items-center gap-1 bg-[var(--theme-bg)] px-2 py-1 rounded-lg border border-[var(--theme-border)]">
                                <span className="font-bold text-teal-300">CHD:</span>
                                <button
                                  type="button"
                                  onClick={() => handleUpdatePax(r.recordId, 'childCount', -1)}
                                  className="w-5 h-5 rounded bg-[var(--theme-card)] hover:bg-rose-500/20 text-rose-300 flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <span className="w-5 text-center font-bold text-[var(--theme-text)]">
                                  {r.childCount}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleUpdatePax(r.recordId, 'childCount', 1)}
                                  className="w-5 h-5 rounded bg-[var(--theme-card)] hover:bg-emerald-500/20 text-emerald-300 flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>
                            </div>

                            <span className="text-[10px] text-[var(--theme-text-secondary)]">
                              Seated: <strong>{r.seatedPassengerTotal}</strong> | Total: <strong className="text-amber-400">{r.totalPassengerCount}</strong>
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Bottom Quick-Preview Drawer for Selected Flights Message */}
                <div className="bg-[var(--theme-toolbar)] border-t border-[var(--theme-border)] p-3 flex items-center justify-between gap-3 shrink-0 text-xs font-mono">
                  <div className="truncate">
                    <span className="text-[var(--theme-text-secondary)] font-bold">Teams Header: </span>
                    <span className="text-emerald-400 font-bold truncate">
                      {activeSummary?.headerTotal !== undefined
                        ? `I/B ${parseResult?.inboundFlight || 'EK'} | Total ${activeSummary.headerTotal} PAX | Bus ${busNumber.trim() || '___'} | Released at ${releasedTime}`
                        : 'Paste report to generate'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(selectedTab)}
                    className="px-3.5 py-1.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-black flex items-center gap-1.5 cursor-pointer shrink-0 shadow-sm"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </button>
                </div>
              </div>
            ) : (
              /* Teams Message Preview & Manual Editor View (Larger Teams Preview Font) */
              <div className="flex-1 flex flex-col bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-2xl overflow-hidden shadow-inner">
                {/* Sticky Header with Font Size Control & Actions */}
                <div className="bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono shrink-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold uppercase tracking-wider text-[var(--theme-text)]">
                      {selectedTab === 'ALL' ? 'All Connections' : `${selectedTab} Area`} Teams Output Preview
                    </span>
                    {isModified[selectedTab] && (
                      <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-bold">
                        MODIFIED
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const currentGen = activeSummary?.teamsMessage || '';
                        setManualOutputs((prev) => ({ ...prev, [selectedTab]: currentGen }));
                        setIsEditingActive((prev) => ({ ...prev, [selectedTab]: !prev[selectedTab] }));
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text)] border border-[var(--theme-border)] text-[11px] font-mono flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-[#D97706]" />
                      <span>{isEditingActive[selectedTab] ? 'Lock Edit' : 'Edit Output'}</span>
                    </button>

                    {isModified[selectedTab] && (
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm('Discard local edits and reset to generated output?')) {
                            setManualOutputs((prev) => ({ ...prev, [selectedTab]: '' }));
                            setIsModified((prev) => ({ ...prev, [selectedTab]: false }));
                            setIsEditingActive((prev) => ({ ...prev, [selectedTab]: false }));
                          }
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] border border-[var(--theme-border)] text-[11px] font-mono flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-[#0284C7]" />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Larger Teams Preview Output Area */}
                {isEditingActive[selectedTab] ? (
                  <textarea
                    value={manualOutputs[selectedTab]}
                    onChange={(e) => {
                      const val = e.target.value;
                      setManualOutputs((prev) => ({ ...prev, [selectedTab]: val }));
                      setIsModified((prev) => ({ ...prev, [selectedTab]: true }));
                    }}
                    className="flex-1 w-full p-5 bg-[var(--theme-bg)] font-mono text-base text-[var(--theme-text)] outline-none resize-none leading-relaxed whitespace-pre scrollbar-thin overflow-y-auto"
                  />
                ) : (
                  <div className="flex-1 p-5 bg-[var(--theme-bg)] font-mono text-base leading-relaxed text-[var(--theme-text)] whitespace-pre-wrap select-all overflow-y-auto selection:bg-[#059669]/30 tracking-wide">
                    {activeOutputText || '(No records or output generated. Paste MACS report and click Convert.)'}
                  </div>
                )}
              </div>
            )}
          </div>
      </div>

      {/* Diagnostic & Calculation Audit: CARDS INSTEAD OF TABLES (No Excel Grids) */}
      {showDiagnosticAudit && parseResult && (
        <div className="border-t border-[var(--theme-border)] bg-[var(--theme-card)] p-4 max-h-72 overflow-y-auto font-mono text-xs space-y-3 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--theme-border)] pb-2.5">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-sky-400" />
              <span className="font-bold uppercase tracking-wider text-[var(--theme-text)]">
                Calculation Audit Cards (Single Source of Truth)
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] bg-sky-500/20 text-sky-300 border border-sky-500/30">
                Cards View
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[11px]">
              <span>
                Selected Row Sum: <strong className="text-emerald-400 font-bold">{activeSummary?.rowSum ?? 0} PAX</strong>
              </span>
              <span>
                Header Total: <strong className="text-sky-400 font-bold">{activeSummary?.headerTotal ?? 0} PAX</strong>
              </span>
              <span>
                Difference:{' '}
                <strong
                  className={
                    activeSummary?.difference === 0
                      ? 'text-emerald-400 font-bold'
                      : 'text-rose-400 font-black'
                  }
                >
                  {activeSummary?.difference === 0 ? '0 (Valid)' : `${activeSummary?.difference} (Mismatch!)`}
                </strong>
              </span>
            </div>
          </div>

          {/* Cards Grid: Replaces Excel-style <table> */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {parseResult.records.map((r, idx) => {
              const isInArea =
                selectedTab === 'ALL' ||
                (selectedTab === 'A' && (r.gateArea === 'A' || r.gateArea === 'ALPHA')) ||
                (selectedTab === 'B' && r.gateArea === 'B') ||
                (selectedTab === 'C' && r.gateArea === 'C') ||
                (selectedTab === 'ECHO' && r.gateArea === 'ECHO');

              const isSelected = selectedRecordIds.has(r.recordId);
              const gateColor =
                r.gateArea === 'A'
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : r.gateArea === 'B'
                  ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                  : r.gateArea === 'C'
                  ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                  : 'bg-purple-500/20 text-purple-300 border-purple-500/40';

              return (
                <div
                  key={idx}
                  className={`p-3 rounded-xl border transition-all ${
                    isSelected
                      ? 'bg-[var(--theme-card-secondary)] border-amber-500/40 shadow-sm'
                      : 'bg-[var(--theme-bg)]/60 border-[var(--theme-border)]/60 opacity-60'
                  } ${!isInArea ? 'opacity-40' : ''}`}
                >
                  {/* Card Header */}
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--theme-border)]/50 pb-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleFlightSelection(r.recordId)}
                        className="text-amber-400 cursor-pointer p-0.5"
                      >
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4" />
                        ) : (
                          <Square className="w-4 h-4 text-zinc-500" />
                        )}
                      </button>
                      <span className="font-bold text-[var(--theme-text)] text-xs">
                        {r.outboundFlight}
                      </span>
                      <span className="px-1.5 py-0.2 rounded bg-[var(--theme-bg)] text-sky-300 border border-[var(--theme-border)] text-[10px] font-bold">
                        {r.destination}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${gateColor}`}>
                        {r.gate}
                      </span>
                      <span className="text-[10px] text-[var(--theme-text-secondary)] font-bold">
                        {r.departureTime}
                      </span>
                    </div>
                  </div>

                  {/* Card Cabin Breakdown Metrics */}
                  <div className="py-2 grid grid-cols-6 gap-1 text-center text-[10px]">
                    <div className="bg-[var(--theme-bg)] p-1 rounded border border-[var(--theme-border)]/60">
                      <span className="text-purple-300 font-bold block">F</span>
                      <span className="font-bold text-[var(--theme-text)]">{r.firstClass || '-'}</span>
                    </div>
                    <div className="bg-[var(--theme-bg)] p-1 rounded border border-[var(--theme-border)]/60">
                      <span className="text-sky-300 font-bold block">J</span>
                      <span className="font-bold text-[var(--theme-text)]">{r.businessClass || '-'}</span>
                    </div>
                    <div className="bg-[var(--theme-bg)] p-1 rounded border border-[var(--theme-border)]/60">
                      <span className="text-cyan-300 font-bold block">W</span>
                      <span className="font-bold text-[var(--theme-text)]">{r.premiumEconomy || '-'}</span>
                    </div>
                    <div className="bg-[var(--theme-bg)] p-1 rounded border border-[var(--theme-border)]/60">
                      <span className="text-amber-300 font-bold block">Y</span>
                      <span className="font-bold text-[var(--theme-text)]">{r.economyClass || '-'}</span>
                    </div>
                    <div className="bg-[var(--theme-bg)] p-1 rounded border border-[var(--theme-border)]/60">
                      <span className="text-pink-300 font-bold block">INF</span>
                      <span className="font-bold text-[var(--theme-text)]">{r.infantCount || '-'}</span>
                    </div>
                    <div className="bg-[var(--theme-bg)] p-1 rounded border border-[var(--theme-border)]/60">
                      <span className="text-teal-300 font-bold block">CHD</span>
                      <span className="font-bold text-[var(--theme-text)]">{r.childCount || '-'}</span>
                    </div>
                  </div>

                  {/* Card Footer: Totals & Status */}
                  <div className="pt-2 border-t border-[var(--theme-border)]/40 flex items-center justify-between text-[10px]">
                    <span className="text-[var(--theme-text-secondary)]">
                      Seated: <strong>{r.seatedPassengerTotal}</strong> · Line {r.sourceRowStart}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-black text-amber-400 bg-amber-500/10 border border-amber-500/25 px-2 py-0.5 rounded">
                        Total {r.totalPassengerCount} PAX
                      </span>
                      {r.isValid ? (
                        <span className="px-1.5 py-0.5 rounded text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 font-bold">
                          VALID
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded text-rose-400 bg-rose-500/15 border border-rose-500/30 font-bold">
                          INVALID
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Clear Confirmation Modal */}
      {isClearConfirmOpen && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center bg-[var(--theme-overlay)] backdrop-blur-sm p-4">
          <div className="max-w-md w-full bg-[var(--theme-modal)] border border-[var(--theme-border)] rounded-2xl shadow-2xl overflow-hidden font-mono text-xs p-6 space-y-4">
            <div className="flex items-center gap-3 text-amber-400">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="text-sm font-black text-[var(--theme-text)] uppercase">
                Confirm Clear Everything
              </h3>
            </div>
            <p className="text-[var(--theme-text-secondary)] leading-relaxed">
              This will clear all raw input, bus numbers, released times, flight selections, and generated outputs. Are you sure?
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsClearConfirmOpen(false)}
                className="px-4 py-2 rounded-xl bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] border border-[var(--theme-border)] font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleClearEverything}
                className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-bold cursor-pointer"
              >
                Clear Everything
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
