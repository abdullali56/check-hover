/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { DxbRawFlight } from '../../../types/flight';
import {
  PlacardFormState,
  PlacardType,
  FlightPlacardEntry,
  SavedArrangement,
  getEffectivePageAssignment,
  PlacardStylingSettings,
} from '../../../types/placard';
import { DestinationLookupService, APPROVED_DESTINATIONS } from '../../../services/DestinationLookupService';
import { FlightNormalizationLookupService } from '../../../services/FlightNormalizationLookupService';
import { WorkspaceSettingsService } from '../../../services/WorkspaceSettingsService';
import { GateSynchronizationService } from '../../../services/GateSynchronizationService';
import {
  ECCOperationsService,
  normalizeFlightNumber,
  parseRawActionPlanText,
  RAW_SAMPLE_EK_ACTION_PLAN_TSV,
} from '../../../services/eccOperationsService';
import { CentralConnectionRecord } from '../../../types/eccOperations';
import { useGlobalLiveFlights } from '../../../utils/liveFlightsStore';
import { useDXBTheme } from '../../../utils/themeSystem';
import { AirlineCodeSelector } from '../AirlineCodeSelector';
import {
  validateCrossModuleFlightConsistency,
  CrossModuleFlightValidationReport,
} from '../../../utils/flightMasterValidation';

import {
  Plus,
  Trash2,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Save,
  RotateCcw,
  Sparkles,
  Check,
  BookmarkCheck,
  ChevronDown,
  ClipboardList,
  FileSpreadsheet,
  X,
  Copy,
  CornerDownLeft,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';

interface PlacardGridTableFormProps {
  state: PlacardFormState;
  onChange: (newState: PlacardFormState) => void;
  stylingSettings?: PlacardStylingSettings;
  onUpdateStyling?: (newSettings: PlacardStylingSettings) => void;
  onSetFlightCount?: (count: number) => void;
  onArrangementSaved?: () => void;
  liveFlights?: DxbRawFlight[];
  isWindowMaximized?: boolean;
}

/**
 * Helper to determine if a line or token is a Destination Code (e.g. KHI, AMD, COK, PER)
 * vs a Flight Number (e.g. EK923, 923, FZ501).
 */
export const isDestinationCodeToken = (token: string): boolean => {
  if (!token) return false;
  const clean = token.trim().toUpperCase().replace(/\s+/g, '');
  // If it contains any digits, it's definitely a flight number (e.g. EK923, 923, FZ501)
  if (/\d/.test(clean)) {
    return false;
  }
  // Standard 3-letter IATA airport/destination code: strictly routes to destination placards
  if (/^[A-Z]{3}$/.test(clean)) {
    return true;
  }
  // 4-letter ICAO code or approved destination
  if (/^[A-Z]{4}$/.test(clean)) {
    const lookedUp = DestinationLookupService.lookupSingleSector(clean);
    if (lookedUp && lookedUp !== 'Destination Not Available') {
      return true;
    }
  }
  if (APPROVED_DESTINATIONS[clean]) {
    return true;
  }
  return false;
};

const getEtdTimeInputValue = (etd?: string): string => {
  const match = etd?.match(/(\d{1,2}):(\d{2})/);
  return match ? `${match[1].padStart(2, '0')}:${match[2]}` : '';
};

/**
 * Helper to parse consecutive lines from NOTES (VERIFICATION / REFERENCE)
 * supporting both Flight Numbers (e.g. EK923, EK538) AND Destination Codes (e.g. KHI, AMD, COK, PER).
 * Auto-pairs consecutive lines into AAA//BBB MISCONNECT placard entries without corrupting flight numbers
 * or displaying 'WAITING FOR PAIR'.
 */
export const generatePairedFlightsFromNotes = (
  notesText: string,
  existingFlights: FlightPlacardEntry[] = []
): FlightPlacardEntry[] => {
  const lines = notesText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !['NOTE', 'NOTES', 'PAX'].includes(line.toUpperCase()));

  if (lines.length === 0) {
    return existingFlights.length > 0
      ? existingFlights
      : [
          {
            airlineCode: 'EK',
            flightNumber: '',
            destinationCode: '',
            fullDestination: '',
            gate: '',
            passengerInfo: '',
          },
        ];
  }

  const paired: FlightPlacardEntry[] = [];
  for (let idx = 0; idx < lines.length; idx += 2) {
    const l1 = lines[idx] ? lines[idx].trim().toUpperCase() : '';
    const l2 = lines[idx + 1] ? lines[idx + 1].trim().toUpperCase() : '';

    const globalPairIdx = Math.floor(idx / 2);
    const prev = existingFlights[globalPairIdx] || {};

    const isDest1 = isDestinationCodeToken(l1);
    const isDest2 = l2 ? isDestinationCodeToken(l2) : false;

    if (isDest1 || isDest2) {
      // Inputs in NOTES are DESTINATION CODES (e.g. KHI, AMD, COK, PER, MAA, BNE)
      const name1 = l1 ? (DestinationLookupService.lookupSingleSector(l1) || l1) : '';
      const code1 = (name1 && name1 !== 'Destination Not Available') ? l1 : (l1 || '____');

      let code2 = '____';
      let name2 = '';
      if (l2) {
        const resolvedName2 = DestinationLookupService.lookupSingleSector(l2) || l2;
        if (resolvedName2 && resolvedName2 !== 'Destination Not Available') {
          code2 = l2;
          name2 = resolvedName2;
        } else {
          code2 = l2;
          name2 = l2;
        }
      }

      const destCode = l2 ? `${code1}//${code2}` : `${code1}//____`;
      const fullDest = name2 ? `${name1} // ${name2}` : name1;

      paired.push({
        airlineCode: prev.airlineCode || 'EK',
        flightNumber: prev.flightNumber || '',
        leftFlightNumber: prev.leftFlightNumber,
        rightFlightNumber: prev.rightFlightNumber,
        destinationCode: destCode,
        fullDestination: fullDest,
        gate: prev.gate || '',
        passengerInfo: prev.passengerInfo || '',
        remarks: prev.remarks || '',
        pageAssignment: prev.pageAssignment,
      });
    } else {
      // Inputs in NOTES are FLIGHT NUMBERS (e.g. EK923, EK538 or 923, 538)
      const f1 = l1;
      const f2 = l2;

      const live1 = DestinationLookupService.lookupFlightDetails(f1);
      const lookup1 = live1
        ? { code: live1.destinationCode, name: live1.fullDestination }
        : DestinationLookupService.lookupFlight(f1, idx);

      let lookup2 = { code: '____', name: '' };
      if (f2) {
        const live2 = DestinationLookupService.lookupFlightDetails(f2);
        lookup2 = live2
          ? { code: live2.destinationCode, name: live2.fullDestination }
          : DestinationLookupService.lookupFlight(f2, idx + 1);
      }

      const leftFlight = f1;
      const rightFlight = f2;

      const destCode = f2 ? `${lookup1.code}//${lookup2.code}` : `${lookup1.code}//____`;
      const fullDest = lookup2.name ? `${lookup1.name} // ${lookup2.name}` : lookup1.name;
      const fltNumCombined = rightFlight ? `${leftFlight}//${rightFlight}` : leftFlight;

      paired.push({
        airlineCode: prev.airlineCode || 'EK',
        flightNumber: fltNumCombined,
        leftFlightNumber: leftFlight,
        rightFlightNumber: rightFlight || undefined,
        destinationCode: destCode,
        fullDestination: fullDest,
        gate: prev.gate || '',
        passengerInfo: prev.passengerInfo || '',
        remarks: prev.remarks || '',
        pageAssignment: prev.pageAssignment,
      });
    }
  }

  return paired.length > 0 ? paired : existingFlights;
};

/**
 * Helper to parse pasted flight data from Excel or text lists.
 * Supports:
 * - Single-column flight numbers (e.g. EK717, EK302, EK538, FZ501, or 717, 302)
 * - Multi-column rows from Excel (Tab-separated: Flight \t Destination \t Gate \t Pax)
 * - Comma-separated entries
 * - Paired flights (e.g. EK0414//EK0570)
 * Automatically looks up destination codes and names!
 */
export const parseExcelFlightData = (
  rawText: string,
  defaultAirline = 'EK',
  liveFlights?: DxbRawFlight[],
  options?: { isMisconnect?: boolean }
): FlightPlacardEntry[] => {
  if (!rawText || !rawText.trim()) return [];

  const lines = rawText
    .split(/\r\n|\r|\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const results: FlightPlacardEntry[] = [];

  for (const line of lines) {
    // Check and skip common Excel table header rows
    const firstCellLower = (line.split(/\t|,/)[0] || '').trim().toLowerCase();
    if (
      /^(flight|flt|flight\s*#|flight\s*no|airline|destination|dest|city|gate|pax|#|no\.)/i.test(
        firstCellLower
      )
    ) {
      continue;
    }

    // Check if line contains tab characters (standard Excel copy) or commas
    const cells = line.includes('\t')
      ? line.split('\t').map((c) => c.trim())
      : line.includes(',')
      ? line.split(',').map((c) => c.trim())
      : [line];

    const rawFlightCol = cells[0] || '';
    const rawDestCol = cells[1] || '';
    const rawGateCol = cells[2] || '';
    const rawPaxCol = cells[3] || '';

    let airline = defaultAirline.toUpperCase();
    let cleanFlt = rawFlightCol.toUpperCase().replace(/\s+/g, '');
    let isInvalidFlight = false;

    // Check paired flights like EK414//EK570
    if (cleanFlt.includes('//')) {
      const parts = cleanFlt.split('//').map((p) => p.trim()).filter(Boolean);
      const normalizedParts: string[] = [];
      for (const part of parts) {
        const res = FlightNormalizationLookupService.normalizeAndValidateFlight(part, {
          defaultAirline: airline,
          allowBareDigits: true,
        });
        if (!res.isValid) {
          isInvalidFlight = true;
          break;
        }
        if (normalizedParts.length === 0) {
          airline = res.airlineCode;
        }
        normalizedParts.push(res.canonicalFlightKey);
      }
      cleanFlt = isInvalidFlight ? '' : normalizedParts.join('//');
    } else if (cleanFlt) {
      // Single flight entry: validate using centralized FlightNormalizationLookupService
      const res = FlightNormalizationLookupService.normalizeAndValidateFlight(rawFlightCol, {
        defaultAirline: airline,
        allowBareDigits: true,
      });
      if (res.isValid) {
        airline = res.airlineCode;
        cleanFlt = FlightNormalizationLookupService.formatDisplayNumericDigits(res.flightNumber, airline);
      } else {
        isInvalidFlight = true;
        cleanFlt = '';
      }
    }

    // Destination handling
    let destCode = rawDestCol.toUpperCase();
    let fullDest = '';
    if (destCode) {
      const lookedUp = DestinationLookupService.lookup(destCode);
      if (lookedUp && lookedUp !== 'Destination Not Available') {
        fullDest = lookedUp;
      } else {
        fullDest = destCode;
      }
    }

    let matchedLookup: ReturnType<typeof DestinationLookupService.lookupFlightDetails> = null;
    if (cleanFlt && !isInvalidFlight) {
      const lookupQuery = cleanFlt.includes('//')
        ? cleanFlt.split('//')[0]
        : `${airline}${cleanFlt}`;
      const lookup = DestinationLookupService.lookupFlightDetails(lookupQuery, liveFlights, airline);
      matchedLookup = lookup;
      if (lookup) {
        if (!destCode && lookup.destinationCode) {
          destCode = lookup.destinationCode;
        }
        if (!fullDest && lookup.fullDestination) {
          fullDest = lookup.fullDestination;
        }
      } else if (!destCode && !fullDest) {
        fullDest = 'Flight Not Found';
      }
    } else if (isInvalidFlight && !destCode) {
      fullDest = 'Flight Not Found';
    }

    const rawNormalizedGate = options?.isMisconnect
      ? ''
      : rawGateCol
      ? DestinationLookupService.normalizeGate(rawGateCol)
      : '';
    const masterGate =
      matchedLookup?.gate && matchedLookup.gate !== 'Unassigned' ? matchedLookup.gate : '';
    if (!options?.isMisconnect && rawNormalizedGate && masterGate && rawNormalizedGate !== masterGate) {
      GateSynchronizationService.logFlightRecordMismatch(
        'Paging Placard',
        matchedLookup?.fullFlightNumber || cleanFlt,
        matchedLookup?.recordId || '',
        rawNormalizedGate,
        masterGate,
        'Departures Live Feed'
      );
    }
    // Rule R-132: Gate auto-updating on paging placard form is strictly disabled until explicit refresh button is clicked
    const gate = options?.isMisconnect ? '' : (rawNormalizedGate || '');
    const passengerInfo = rawPaxCol || '';

    // Only add if there is at least a flight number or destination
    if (cleanFlt || destCode) {
      results.push({
        airlineCode: airline,
        flightNumber: cleanFlt,
        destinationCode: destCode,
        fullDestination: fullDest,
        isManualDestinationOverride: false,
        gate,
        stand: matchedLookup?.stand,
        etd: matchedLookup?.etd,
        recordId: matchedLookup?.recordId,
        feedUtcTimestamp: matchedLookup?.feedUtcTimestamp,
        feedDxbTimestamp: matchedLookup?.feedDxbTimestamp,
        passengerInfo,
      });
    }
  }

  return results;
};

const PageAssignmentBadge: React.FC<{
  flight: FlightPlacardEntry;
  index: number;
  onSelectPage: (page: number) => void;
}> = ({ flight, index, onSelectPage }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [dropdownPosition, setDropdownPosition] = useState<{ top: number; left: number } | null>(null);
  const dropdownRef = React.useRef<HTMLDivElement>(null);
  const dropdownMenuRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);

  const effectivePage = getEffectivePageAssignment(flight, index);

  React.useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!dropdownRef.current?.contains(target) && !dropdownMenuRef.current?.contains(target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  React.useEffect(() => {
    if (!isOpen) return;
    const updateDropdownPosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const menuHeight = 140;
      const verticalGap = 4;
      const canOpenBelow = window.innerHeight - rect.bottom >= menuHeight + verticalGap;
      const top = canOpenBelow || rect.top < menuHeight + verticalGap
        ? rect.bottom + verticalGap
        : rect.top - menuHeight - verticalGap;
      const edge = Math.min(44, window.innerWidth / 2);
      const center = rect.left + rect.width / 2;
      const left = Math.min(Math.max(center, edge), window.innerWidth - edge);
      setDropdownPosition({ top, left });
    };

    updateDropdownPosition();
    window.addEventListener('scroll', updateDropdownPosition, true);
    window.addEventListener('resize', updateDropdownPosition);
    return () => {
      window.removeEventListener('scroll', updateDropdownPosition, true);
      window.removeEventListener('resize', updateDropdownPosition);
    };
  }, [isOpen]);

  const getBadgeStyle = (page: number) => {
    switch (page) {
      case 1:
        return 'bg-amber-500/25 text-amber-300 border-amber-500/50 hover:bg-amber-500/40';
      case 2:
        return 'bg-cyan-500/25 text-cyan-300 border-cyan-500/50 hover:bg-cyan-500/40';
      case 3:
        return 'bg-emerald-500/25 text-emerald-300 border-emerald-500/50 hover:bg-emerald-500/40';
      case 4:
        return 'bg-purple-500/25 text-purple-300 border-purple-500/50 hover:bg-purple-500/40';
      case 5:
        return 'bg-rose-500/25 text-rose-300 border-rose-500/50 hover:bg-rose-500/40';
      default:
        return 'bg-amber-500/25 text-amber-300 border-amber-500/50 hover:bg-amber-500/40';
    }
  };

  return (
    <div className="relative inline-block" ref={dropdownRef}>
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen(!isOpen);
        }}
        className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-black transition-all cursor-pointer shadow-sm flex items-center gap-0.5 ${getBadgeStyle(
          effectivePage
        )}`}
        title={`Assigned to Page P${effectivePage}. Click to reassign (P1-P5).`}
      >
        <span>P{effectivePage}</span>
        <ChevronDown className="w-2.5 h-2.5 opacity-80" />
      </button>

      {isOpen && dropdownPosition && typeof document !== 'undefined' && createPortal(
        <div
          ref={dropdownMenuRef}
          data-placard-modal="true"
          style={{ top: dropdownPosition.top, left: dropdownPosition.left }}
          className="fixed -translate-x-1/2 z-[10000] bg-[var(--theme-card)] border-2 border-amber-500/80 rounded-lg shadow-2xl p-1 min-w-[72px] max-h-[70vh] overflow-y-auto flex flex-col gap-0.5 animate-in fade-in zoom-in-95 duration-150"
        >
          <div className="text-[9px] font-mono text-[var(--theme-text-secondary)] font-bold px-1 py-0.5 text-center uppercase border-b border-[var(--theme-border)]/80 mb-0.5 select-none">
            Assign Page
          </div>
          {[1, 2, 3, 4, 5].map((pageNum) => (
            <button
              key={pageNum}
              type="button"
              data-placard-no-scale="true"
              onClick={(e) => {
                e.stopPropagation();
                onSelectPage(pageNum);
                setIsOpen(false);
              }}
              className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold transition-all duration-200 ease-in-out text-left flex items-center justify-between cursor-pointer ${
                effectivePage === pageNum
                  ? 'bg-amber-500 text-[var(--theme-on-warning)] font-black'
                  : 'text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)] hover:text-[var(--theme-text)]'
              }`}
            >
              <span>P{pageNum}</span>
              {effectivePage === pageNum && <Check className="w-3 h-3 text-[var(--theme-on-warning)] stroke-[3]" />}
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
};

export const PlacardGridTableForm: React.FC<PlacardGridTableFormProps> = ({
  state,
  onChange,
  stylingSettings,
  onUpdateStyling,
  onSetFlightCount,
  onArrangementSaved,
  liveFlights,
  isWindowMaximized,
}) => {
  const { isLight } = useDXBTheme();
  const isMisconnect = state.placardType === 'MISCONNECT';
  const showGateField = !isMisconnect;
  const globalLiveFlights = useGlobalLiveFlights();
  const flightsToScan = liveFlights && liveFlights.length > 0 ? liveFlights : globalLiveFlights;

  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [savedArrangementsList, setSavedArrangementsList] = useState<SavedArrangement[]>(() =>
    WorkspaceSettingsService.loadSavedArrangements()
  );
  const actionPlanDropdownRef = useRef<HTMLDivElement>(null);

  const pendingFocusIndexRef = useRef<number | null>(null);
  const pendingFocusDestIndexRef = useRef<number | null>(null);
  const [focusedRowIndex, setFocusedRowIndex] = useState<number>(0);
  const [rowFlightErrors, setRowFlightErrors] = useState<Record<number, string>>({});
  const [inboundError, setInboundError] = useState<string | null>(null);
  const [isPasteModalOpen, setIsPasteModalOpen] = useState<boolean>(false);
  const [pasteInputText, setPasteInputText] = useState<string>('');
  const [pasteDefaultAirline, setPasteDefaultAirline] = useState<string>('EK');

  const [isActionPlanPreviewOpen, setIsActionPlanPreviewOpen] = useState<boolean>(false);
  const [isActionPlanPasteModalOpen, setIsActionPlanPasteModalOpen] = useState<boolean>(false);
  const [isActionPlanReplaceMode, setIsActionPlanReplaceMode] = useState<boolean>(false);
  const [isActionPlanDropdownOpen, setIsActionPlanDropdownOpen] = useState<boolean>(false);
  const [actionPlanPasteText, setActionPlanPasteText] = useState<string>('');
  const [actionPlanPreviewInbound, setActionPlanPreviewInbound] = useState<string>('');
  const [actionPlanConnections, setActionPlanConnections] = useState<CentralConnectionRecord[]>([]);
  const [selectedConnectionIds, setSelectedConnectionIds] = useState<Set<string>>(new Set());
  const [previewFilter, setPreviewFilter] = useState<'ALL' | 'CONNECT' | 'MISCONNECT' | 'HEAVY LOAD' | 'ITT Required'>('ALL');
  const [importMode, setImportMode] = useState<'ALL' | 'TOP_4' | 'TOP_8' | 'MANUAL'>('ALL');

  // Memoized inbound connections count: evaluated only when inboundFlight changes
  const inboundConnectionsSummary = useMemo(() => {
    const norm = normalizeFlightNumber(state.inboundFlight);
    if (!norm) return null;
    const conns = ECCOperationsService.lookupConnectionsForInbound(norm);
    if (conns.length === 0) return null;
    const totalPax = conns.reduce((sum, c) => sum + (c.paxCount || 0), 0);
    return { count: conns.length, totalPax };
  }, [state.inboundFlight]);

  // Memoized available inbound options for Action Plan import modal
  const availableInboundOptions = useMemo(() => {
    if (!isActionPlanPasteModalOpen && !isActionPlanPreviewOpen) return [];
    const conns = ECCOperationsService.getConnectionRecords();
    const countMap = new Map<string, number>();
    for (let i = 0; i < conns.length; i++) {
      const ib = conns[i].inboundFlight;
      countMap.set(ib, (countMap.get(ib) || 0) + 1);
    }
    return Array.from(countMap.entries()).map(([ib, count]) => ({
      inbound: ib,
      count,
    }));
  }, [isActionPlanPasteModalOpen, isActionPlanPreviewOpen]);

  const [investigationResults, setInvestigationResults] = useState<any[] | null>(null);
  const [crossModuleValidation, setCrossModuleValidation] = useState<CrossModuleFlightValidationReport | null>(null);
  const [lastLookupValidation, setLastLookupValidation] = useState<{
    flight: string;
    recordId?: string;
    destinationReturned: string;
    fullDestination: string;
    gate?: string;
    placardGate?: string;
    source: string;
    timestamp: string;
    status?: string;
    arrivalDepartureFlag?: string;
  } | null>(() => {
    const logs = DestinationLookupService.getLookupLogs();
    if (logs.length > 0) {
      const top = logs[0];
      return {
        flight: top.flightEntered,
        recordId: (top as any).recordId || 'MATCHED',
        destinationReturned: top.destinationReturned,
        fullDestination: top.fullDestination || '',
        gate: (top as any).gate || 'Unassigned',
        placardGate: (top as any).gate || 'Unassigned',
        source: top.dataSource,
        timestamp: top.lookupTime,
        status: '✅ Using Same Record',
        arrivalDepartureFlag: (top as any).arrivalDepartureFlag || 'D',
      };
    }
    return null;
  });

  // Column width calculations (from Admin Mode settings or defaults)
  const colDestWidth = stylingSettings?.colWidthDestCode || 112;
  const colFlightWidth = stylingSettings?.colWidthFlightNum || 135;
  const colGateWidth = stylingSettings?.colWidthGate || 80;
  const colPaxWidth = stylingSettings?.colWidthPaxInfo || 192;

  // Mouse drag handler for live interactive column resizing
  const handleColumnResizeStart = (
    e: React.MouseEvent,
    field: 'colWidthDestCode' | 'colWidthFlightNum' | 'colWidthGate' | 'colWidthPaxInfo'
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = stylingSettings?.[field] || (field === 'colWidthDestCode' ? 112 : field === 'colWidthFlightNum' ? 135 : field === 'colWidthGate' ? 80 : 192);

    const onMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const newWidth = Math.max(50, Math.min(420, startWidth + deltaX));
      if (onUpdateStyling && stylingSettings) {
        onUpdateStyling({
          ...stylingSettings,
          [field]: newWidth,
        });
      }
    };

    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  };
  
  // Action Plan Dropdown Click Outside
  useEffect(() => {
    if (!isActionPlanDropdownOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (actionPlanDropdownRef.current && !actionPlanDropdownRef.current.contains(e.target as Node)) {
        setIsActionPlanDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isActionPlanDropdownOpen]);

  // Focus effect when new rows are added or when jumping
  useEffect(() => {
    if (pendingFocusIndexRef.current !== null) {
      const targetIdx = pendingFocusIndexRef.current;
      pendingFocusIndexRef.current = null;
      focusFlightInput(targetIdx);
    }
  }, [state.flights.length]);

  useEffect(() => {
    if (pendingFocusDestIndexRef.current !== null) {
      const targetIdx = pendingFocusDestIndexRef.current;
      pendingFocusDestIndexRef.current = null;
      focusDestInput(targetIdx);
    }
  }, [state.flights.length]);

  const focusFlightInput = (index: number) => {
    requestAnimationFrame(() => {
      const el = document.getElementById(`flight-number-input-${index}`) as HTMLInputElement | null;
      if (el) {
        el.focus();
        el.select();
      }
    });
  };

  const focusDestInput = (index: number) => {
    requestAnimationFrame(() => {
      const el = document.getElementById(`dest-code-input-${index}`) as HTMLInputElement | null;
      if (el) {
        el.focus();
        el.select();
      }
    });
  };

  // Keyboard navigation & Enter-to-jump/add-row for Flight Number input
  const handleFlightKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    idx: number
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      // If there is an existing row below, jump to it
      if (idx < state.flights.length - 1) {
        focusFlightInput(idx + 1);
      } else {
        // Create new row below and immediately focus into it
        const currentFlight = state.flights[idx];
        const updatedFlights = [
          ...state.flights,
          {
            airlineCode: currentFlight?.airlineCode || 'EK',
            flightNumber: '',
            destinationCode: '',
            fullDestination: '',
            gate: '',
            passengerInfo: '',
          },
        ];
        pendingFocusIndexRef.current = idx + 1;
        onChange({
          ...state,
          flights: updatedFlights,
        });
        if (onSetFlightCount) {
          onSetFlightCount(updatedFlights.length);
        }
      }
    } else if (e.key === 'ArrowDown') {
      if (idx < state.flights.length - 1) {
        e.preventDefault();
        focusFlightInput(idx + 1);
      }
    } else if (e.key === 'ArrowUp') {
      if (idx > 0) {
        e.preventDefault();
        focusFlightInput(idx - 1);
      }
    }
  };

  // Paste handler for Excel multi-line or tab-separated flight columns, or single flight paste
  const handleFlightPaste = (
    e: React.ClipboardEvent<HTMLInputElement>,
    idx: number
  ) => {
    const pastedText = e.clipboardData.getData('text');
    if (!pastedText) return;

    // Check if pasted text contains multi-line (newlines) or multi-column (tabs)
    if (
      pastedText.includes('\n') ||
      pastedText.includes('\r') ||
      pastedText.includes('\t')
    ) {
      e.preventDefault();
      const parsed = parseExcelFlightData(
        pastedText,
        state.flights[idx]?.airlineCode || 'EK',
        flightsToScan,
        { isMisconnect }
      );

      if (parsed.length > 0) {
        const updated = [...state.flights];
        parsed.forEach((item, offset) => {
          const targetIndex = idx + offset;
          if (targetIndex < updated.length) {
            updated[targetIndex] = {
              ...updated[targetIndex],
              ...item,
              gate: isMisconnect ? (updated[targetIndex].gate || '') : item.gate,
            };
          } else {
            updated.push(isMisconnect ? { ...item, gate: '' } : item);
          }
        });

        const autoDetection = DestinationLookupService.detectPlacardType(
          updated.map((f) => f.destinationCode)
        );
        const nextPlacardType = autoDetection.hasSeparator
          ? autoDetection.placardType
          : isMisconnect
          ? 'MISCONNECT'
          : autoDetection.placardType;
        const nextHeaderTitle = autoDetection.hasSeparator
          ? autoDetection.headerTitle
          : isMisconnect
          ? state.headerTitle || 'MISCONNECT'
          : autoDetection.headerTitle;

        onChange({
          ...state,
          placardType: nextPlacardType,
          headerTitle: nextHeaderTitle,
          flights: updated,
        });

        if (onSetFlightCount) {
          onSetFlightCount(updated.length);
        }

        setSaveToast(
          `📋 Pasted ${parsed.length} flight(s) from Excel! Auto-populated destinations.`
        );
        setTimeout(() => setSaveToast(null), 3000);

        // Focus the row after the last pasted flight or the last pasted row
        const nextFocus = Math.min(idx + parsed.length, updated.length - 1);
        focusFlightInput(nextFocus);
      }
      return;
    }

    // Single flight pasted into cell: validate and block invalid without truncation
    e.preventDefault();
    const updatedFlights = [...(Array.isArray(state?.flights) ? state.flights : [])];
    const currentFlight = { ...(updatedFlights[idx] || {
      airlineCode: 'EK',
      flightNumber: '',
      destinationCode: '',
      fullDestination: '',
      gate: '',
      passengerInfo: '',
    }) };
    const currentFlt = currentFlight.flightNumber || '';
    const currentAirline = (currentFlight.airlineCode || 'EK').toUpperCase();
    const pasteResult = FlightNormalizationLookupService.handlePlacardFlightPaste(
      pastedText,
      currentFlt,
      currentAirline
    );
    if (!pasteResult.accepted) {
      const errorMsg = pasteResult.error || 'Use 1–4 digits or 2 airline-code characters followed by 1–4 digits.';
      // Immediately invalidate and clear all previously resolved flight-derived fields on rejected paste
      currentFlight.destinationCode = '';
      currentFlight.fullDestination = 'Flight Not Found';
      currentFlight.isManualDestinationOverride = false;
      if (!isMisconnect) {
        currentFlight.gate = '';
      }
      currentFlight.stand = undefined;
      currentFlight.etd = undefined;
      currentFlight.recordId = undefined;
      currentFlight.feedUtcTimestamp = undefined;
      currentFlight.feedDxbTimestamp = undefined;
      updatedFlights[idx] = currentFlight;
      setLastLookupValidation(null);
      setRowFlightErrors((prev) => ({ ...prev, [idx]: errorMsg }));
      onChange({
        ...state,
        flights: updatedFlights,
      });
      setSaveToast(errorMsg);
      setTimeout(() => setSaveToast(null), 3000);
      return;
    }

    updateFlightCell(idx, 'flightNumber', `${pasteResult.airlineCode}${pasteResult.flightNumber}`);
  };

  // Keyboard navigation for Destination Code
  const handleDestinationKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    idx: number
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (idx < state.flights.length - 1) {
        focusDestInput(idx + 1);
      } else {
        const updatedFlights = [
          ...state.flights,
          {
            airlineCode: state.flights[idx]?.airlineCode || 'EK',
            flightNumber: '',
            destinationCode: '',
            fullDestination: '',
            gate: '',
            passengerInfo: '',
          },
        ];
        pendingFocusDestIndexRef.current = idx + 1;
        onChange({
          ...state,
          flights: updatedFlights,
        });
        if (onSetFlightCount) {
          onSetFlightCount(updatedFlights.length);
        }
      }
    } else if (e.key === 'ArrowDown') {
      if (idx < state.flights.length - 1) {
        e.preventDefault();
        focusDestInput(idx + 1);
      }
    } else if (e.key === 'ArrowUp') {
      if (idx > 0) {
        e.preventDefault();
        focusDestInput(idx - 1);
      }
    }
  };

  // Paste handler for Excel Modal
  const handleApplyExcelPaste = (mode: 'replace' | 'append') => {
    const parsed = parseExcelFlightData(pasteInputText, pasteDefaultAirline, flightsToScan, {
      isMisconnect,
    });
    if (parsed.length === 0) return;

    let newFlights: FlightPlacardEntry[] = [];
    if (mode === 'replace') {
      newFlights = parsed;
    } else {
      newFlights = [...state.flights, ...parsed];
    }

    const autoDetection = DestinationLookupService.detectPlacardType(
      newFlights.map((f) => f.destinationCode)
    );
    const nextPlacardType = autoDetection.hasSeparator
      ? autoDetection.placardType
      : isMisconnect
      ? 'MISCONNECT'
      : autoDetection.placardType;
    const nextHeaderTitle = autoDetection.hasSeparator
      ? autoDetection.headerTitle
      : isMisconnect
      ? state.headerTitle || 'MISCONNECT'
      : autoDetection.headerTitle;

    onChange({
      ...state,
      placardType: nextPlacardType,
      headerTitle: nextHeaderTitle,
      flights: newFlights,
    });

    if (onSetFlightCount) {
      onSetFlightCount(newFlights.length);
    }

    setIsPasteModalOpen(false);
    setPasteInputText('');
    setSaveToast(`📋 Applied ${parsed.length} flight(s) from Excel!`);
    setTimeout(() => setSaveToast(null), 3000);
  };

  const handlePasteFromClipboardBtn = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setPasteInputText(text);
      }
    } catch {
      // Browser permissions or focus
    }
  };

  const handleSelectArrangement = (arr: SavedArrangement) => {
    onChange({
      ...state,
      flights: arr.flights,
    });
    setSaveToast(`Loaded arrangement: ${arr.name}`);
    setTimeout(() => setSaveToast(null), 2500);
  };

  const updateGeneralField = (field: keyof PlacardFormState, value: any) => {
    onChange({
      ...state,
      [field]: value,
    });
  };

  const handleToggleAutoPair = (enabled: boolean) => {
    if (enabled) {
      let currentNotes = state.notes || '';
      if (!currentNotes.trim()) {
        currentNotes = 'COK\nPER\nMAA\nBNE\nMEL\nNRT';
      }
      const paired = generatePairedFlightsFromNotes(currentNotes, state.flights);
      onChange({
        ...state,
        autoPairDestinations: true,
        notes: currentNotes,
        placardType: 'MISCONNECT',
        headerTitle: 'MISCONNECT',
        flights: paired,
      });
      setSaveToast('Auto Pair Consecutive Destinations: Enabled (MISCONNECT Pairs Created)');
      setTimeout(() => setSaveToast(null), 3000);
    } else {
      onChange({
        ...state,
        autoPairDestinations: false,
      });
      setSaveToast('Auto Pair Consecutive Destinations: Disabled (Manual Editing Unlocked)');
      setTimeout(() => setSaveToast(null), 2500);
    }
  };

  const handleNotesChange = (newNotesText: string) => {
    if (state.autoPairDestinations) {
      const paired = generatePairedFlightsFromNotes(newNotesText, state.flights);
      onChange({
        ...state,
        notes: newNotesText,
        placardType: 'MISCONNECT',
        headerTitle: 'MISCONNECT',
        flights: paired,
      });
    } else {
      updateGeneralField('notes', newNotesText);
    }
  };

  const updateFlightCell = (
    index: number,
    field: keyof FlightPlacardEntry,
    value: string
  ) => {
    const updatedFlights = [...(Array.isArray(state?.flights) ? state.flights : [])];
    while (updatedFlights.length <= index) {
      updatedFlights.push({
        airlineCode: 'EK',
        flightNumber: '',
        destinationCode: '',
        fullDestination: '',
        gate: '',
        passengerInfo: '',
      });
    }

    const currentFlight = { ...updatedFlights[index] };

    if (field === 'destinationCode') {
      const newDestCode = value.toUpperCase();
      currentFlight.destinationCode = newDestCode;
      currentFlight.isManualDestinationOverride = false;

      // Automatic lookup from approved destination reference (resolves city name like SHANGHAI)
      const lookupResult = DestinationLookupService.lookup(value);
      currentFlight.fullDestination =
        lookupResult !== 'Destination Not Available'
          ? lookupResult
          : value
          ? 'Destination Not Available'
          : '';

      updatedFlights[index] = currentFlight;

      // Automatically determine placard type and header title based on destination codes separator
      const autoDetection = DestinationLookupService.detectPlacardType(
        updatedFlights.map((f) => f.destinationCode)
      );
      const nextPlacardType = autoDetection.hasSeparator
        ? autoDetection.placardType
        : isMisconnect
        ? 'MISCONNECT'
        : autoDetection.placardType;
      const nextHeaderTitle = autoDetection.hasSeparator
        ? autoDetection.headerTitle
        : isMisconnect
        ? state.headerTitle || 'MISCONNECT'
        : autoDetection.headerTitle;

      onChange({
        ...state,
        placardType: nextPlacardType,
        headerTitle: nextHeaderTitle,
        flights: updatedFlights,
      });
      return;
    } else if (field === 'flightNumber') {
      const prevFlightNumber = currentFlight.flightNumber || '';
      const activeAirline = (currentFlight.airlineCode || 'EK').toUpperCase();
      const sanitize = FlightNormalizationLookupService.sanitizePlacardFlightKeystroke(
        value,
        prevFlightNumber,
        activeAirline
      );
      if (!sanitize.accepted) {
        if (sanitize.error) {
          setRowFlightErrors((prev) => ({ ...prev, [index]: sanitize.error! }));
          setSaveToast(sanitize.error);
          setTimeout(() => setSaveToast(null), 3000);
        }
        return;
      }

      currentFlight.airlineCode = sanitize.airlineCode;
      currentFlight.flightNumber = sanitize.flightNumber;

      // Immediately clear all previously resolved flight-derived fields before validating/resolving new input
      currentFlight.destinationCode = '';
      currentFlight.fullDestination = '';
      currentFlight.isManualDestinationOverride = false;
      if (!isMisconnect) {
        currentFlight.gate = '';
      }
      currentFlight.stand = undefined;
      currentFlight.etd = undefined;
      currentFlight.recordId = undefined;
      currentFlight.feedUtcTimestamp = undefined;
      currentFlight.feedDxbTimestamp = undefined;
      setLastLookupValidation(null);
      setRowFlightErrors((prev) => {
        if (!(index in prev)) return prev;
        const next = { ...prev };
        delete next[index];
        return next;
      });

      if (sanitize.status === 'empty' || sanitize.status === 'incomplete') {
        // Typing state (e.g. "E", "EK", "0"): leave cleared, do NOT trigger lookup, do NOT show "Flight Not Found"
      } else if (sanitize.status === 'invalid') {
        const errMsg = sanitize.error || 'Flight Not Found';
        currentFlight.fullDestination = 'Flight Not Found';
        setRowFlightErrors((prev) => ({ ...prev, [index]: errMsg }));
        setSaveToast(errMsg);
        setTimeout(() => setSaveToast(null), 3000);
      } else if (sanitize.status === 'valid' && sanitize.canonicalFlightKey) {
        const lookupResult = DestinationLookupService.lookupFlightDetails(
          sanitize.canonicalFlightKey,
          flightsToScan,
          sanitize.airlineCode
        );

        if (lookupResult) {
          const masterGate = lookupResult.gate || 'Unassigned';

          // Bind exact Master Operational Record fields
          if (lookupResult.destinationCode && lookupResult.destinationCode !== '____') {
            currentFlight.destinationCode = lookupResult.destinationCode;
          }
          if (lookupResult.fullDestination) {
            currentFlight.fullDestination = lookupResult.fullDestination;
          }
          if (lookupResult.recordId) {
            currentFlight.recordId = lookupResult.recordId;
          }
          if (lookupResult.stand) {
            currentFlight.stand = lookupResult.stand;
          }
          if (lookupResult.etd) {
            currentFlight.etd = lookupResult.etd;
          }
          if (lookupResult.feedUtcTimestamp) {
            currentFlight.feedUtcTimestamp = lookupResult.feedUtcTimestamp;
          }
          if (lookupResult.feedDxbTimestamp) {
            currentFlight.feedDxbTimestamp = lookupResult.feedDxbTimestamp;
          }

          setLastLookupValidation({
            flight: lookupResult.fullFlightNumber || sanitize.canonicalFlightKey,
            recordId: lookupResult.recordId || 'MATCHED',
            destinationReturned: lookupResult.destinationCode,
            fullDestination: lookupResult.fullDestination,
            gate: isMisconnect ? undefined : masterGate,
            placardGate: isMisconnect ? undefined : (currentFlight.gate || ''),
            source: lookupResult.source,
            timestamp: lookupResult.timestamp,
            status: '✅ Master Operational Record',
            arrivalDepartureFlag: lookupResult.arrivalDepartureFlag,
          });
        } else {
          currentFlight.destinationCode = '';
          currentFlight.fullDestination = 'Flight Not Found';
          setRowFlightErrors((prev) => ({ ...prev, [index]: 'Flight Not Found' }));
          setSaveToast('Flight Not Found');
          setTimeout(() => setSaveToast(null), 3000);
        }
      }
    } else if (field === 'airlineCode') {
      const code = value.trim().toUpperCase();
      currentFlight.airlineCode = code;

      // Preserve existing numeric portion (DO NOT clear or slice numeric digits on airline change).
      // If a legacy or partial non-numeric prefix is in flightNumber, strip prefix or clear non-digits.
      const existingRaw = (currentFlight.flightNumber || '').trim().toUpperCase();
      let numericPart = '';
      if (/^\d+$/.test(existingRaw)) {
        numericPart = FlightNormalizationLookupService.formatDisplayNumericDigits(existingRaw, code);
      } else if (/^[A-Z0-9]{2}\d+$/.test(existingRaw) && FlightNormalizationLookupService.isValidAirlinePrefix(existingRaw.slice(0, 2))) {
        numericPart = FlightNormalizationLookupService.formatDisplayNumericDigits(existingRaw.slice(2), code);
      }
      currentFlight.flightNumber = numericPart;

      // Immediately clear all previously resolved flight-derived fields before validating/resolving
      currentFlight.destinationCode = '';
      currentFlight.fullDestination = '';
      currentFlight.isManualDestinationOverride = false;
      if (!isMisconnect) {
        currentFlight.gate = '';
      }
      currentFlight.stand = undefined;
      currentFlight.etd = undefined;
      currentFlight.recordId = undefined;
      currentFlight.feedUtcTimestamp = undefined;
      currentFlight.feedDxbTimestamp = undefined;
      setLastLookupValidation(null);
      setRowFlightErrors((prev) => {
        if (!(index in prev)) return prev;
        const next = { ...prev };
        delete next[index];
        return next;
      });

      if (numericPart) {
        const validation = FlightNormalizationLookupService.validateFlightInput(`${code}${numericPart}`);
        if (validation.status === 'valid' && validation.canonicalFlightKey) {
          const lookupResult = DestinationLookupService.lookupFlightDetails(
            validation.canonicalFlightKey,
            flightsToScan,
            code
          );

          if (lookupResult) {
            if (lookupResult.destinationCode && lookupResult.destinationCode !== '____') {
              currentFlight.destinationCode = lookupResult.destinationCode;
            }
            if (lookupResult.fullDestination) {
              currentFlight.fullDestination = lookupResult.fullDestination;
            }
            if (lookupResult.recordId) {
              currentFlight.recordId = lookupResult.recordId;
            }
            if (lookupResult.stand) {
              currentFlight.stand = lookupResult.stand;
            }
            if (lookupResult.etd) {
              currentFlight.etd = lookupResult.etd;
            }
            if (lookupResult.feedUtcTimestamp) {
              currentFlight.feedUtcTimestamp = lookupResult.feedUtcTimestamp;
            }
            if (lookupResult.feedDxbTimestamp) {
              currentFlight.feedDxbTimestamp = lookupResult.feedDxbTimestamp;
            }

            setLastLookupValidation({
              flight: lookupResult.fullFlightNumber || validation.canonicalFlightKey,
              recordId: lookupResult.recordId || 'MATCHED',
              destinationReturned: lookupResult.destinationCode,
              fullDestination: lookupResult.fullDestination,
              gate: isMisconnect ? undefined : (lookupResult.gate || 'Unassigned'),
              placardGate: isMisconnect ? undefined : (currentFlight.gate || ''),
              source: lookupResult.source,
              timestamp: lookupResult.timestamp,
              status: '✅ Master Operational Record',
              arrivalDepartureFlag: lookupResult.arrivalDepartureFlag,
            });
          } else {
            currentFlight.destinationCode = '';
            currentFlight.fullDestination = 'Flight Not Found';
            setRowFlightErrors((prev) => ({ ...prev, [index]: 'Flight Not Found' }));
            setSaveToast('Flight Not Found');
            setTimeout(() => setSaveToast(null), 3000);
          }
        } else if (validation.status === 'invalid') {
          const errMsg = validation.message || 'Flight Not Found';
          currentFlight.fullDestination = 'Flight Not Found';
          setRowFlightErrors((prev) => ({ ...prev, [index]: errMsg }));
        }
      }
    } else if (field === 'gate') {
      if (!isMisconnect) {
        currentFlight.gate = DestinationLookupService.normalizeGate(value);
      }
    } else if (field === 'passengerInfo') {
      currentFlight.passengerInfo = value;
    } else if (field === 'fullDestination') {
      currentFlight.fullDestination = value.toUpperCase();
      currentFlight.isManualDestinationOverride = true;
    } else if (field === 'destScale') {
      currentFlight.destScale = Math.min(200, Math.max(50, Number(value) || 100));
    } else {
      (currentFlight as any)[field] = value;
    }

    updatedFlights[index] = currentFlight;

    const autoDetection = DestinationLookupService.detectPlacardType(
      updatedFlights.map((f) => f.destinationCode)
    );
    const nextPlacardType = autoDetection.hasSeparator
      ? autoDetection.placardType
      : isMisconnect
      ? 'MISCONNECT'
      : autoDetection.placardType;
    const nextHeaderTitle = autoDetection.hasSeparator
      ? autoDetection.headerTitle
      : isMisconnect
      ? state.headerTitle || 'MISCONNECT'
      : autoDetection.headerTitle;

    onChange({
      ...state,
      placardType: nextPlacardType,
      headerTitle: nextHeaderTitle,
      flights: updatedFlights,
    });
  };

  // Restore automatic destination lookup for a single manually overridden row
  const handleResetDestinationToAuto = (idx: number) => {
    const updatedFlights = [...(Array.isArray(state?.flights) ? state.flights : [])];
    const targetFlight = updatedFlights[idx];
    if (!targetFlight) return;

    const currentFlight: FlightPlacardEntry = {
      ...targetFlight,
      isManualDestinationOverride: false,
    };

    const rawNum = (currentFlight.flightNumber || '').trim().toUpperCase();
    const airline = (currentFlight.airlineCode || 'EK').trim().toUpperCase() || 'EK';

    let resolvedFromFlight = false;
    if (rawNum) {
      const fullQuery = /^\d{1,4}$/.test(rawNum)
        ? `${airline}${rawNum}`
        : rawNum.length >= 3 && FlightNormalizationLookupService.isValidAirlinePrefix(rawNum.slice(0, 2))
        ? rawNum
        : `${airline}${rawNum}`;

      const validation = FlightNormalizationLookupService.validateFlightInput(fullQuery);
      if (validation.status === 'valid' && validation.canonicalFlightKey) {
        const lookupResult = DestinationLookupService.lookupFlightDetails(
          validation.canonicalFlightKey,
          flightsToScan,
          validation.airlineCode || airline
        );
        if (lookupResult) {
          if (lookupResult.destinationCode && lookupResult.destinationCode !== '____') {
            currentFlight.destinationCode = lookupResult.destinationCode;
          }
          if (lookupResult.fullDestination) {
            currentFlight.fullDestination = lookupResult.fullDestination;
            resolvedFromFlight = true;
          }
        }
      }
    }

    if (!resolvedFromFlight) {
      const rawDestCode = (currentFlight.destinationCode || '').trim();
      if (rawDestCode) {
        const destLookup = DestinationLookupService.lookup(rawDestCode);
        currentFlight.fullDestination =
          destLookup !== 'Destination Not Available'
            ? destLookup
            : 'Destination Not Available';
      } else if (rawNum) {
        currentFlight.fullDestination = 'Flight Not Found';
      } else {
        currentFlight.fullDestination = '';
      }
    }

    updatedFlights[idx] = currentFlight;
    const autoDetection = DestinationLookupService.detectPlacardType(
      updatedFlights.map((f) => f.destinationCode)
    );
    const nextPlacardType = autoDetection.hasSeparator
      ? autoDetection.placardType
      : isMisconnect
      ? 'MISCONNECT'
      : autoDetection.placardType;
    const nextHeaderTitle = autoDetection.hasSeparator
      ? autoDetection.headerTitle
      : isMisconnect
      ? state.headerTitle || 'MISCONNECT'
      : autoDetection.headerTitle;

    onChange({
      ...state,
      placardType: nextPlacardType,
      headerTitle: nextHeaderTitle,
      flights: updatedFlights,
    });
  };

  // Add a new flight row dynamically
  const handleAddRow = () => {
    const lastAirline = state.flights[state.flights.length - 1]?.airlineCode || 'EK';
    const updatedFlights = [
      ...state.flights,
      {
        airlineCode: lastAirline,
        flightNumber: '',
        destinationCode: '',
        fullDestination: '',
        gate: '',
        passengerInfo: '',
      },
    ];
    pendingFocusIndexRef.current = updatedFlights.length - 1;
    onChange({
      ...state,
      flights: updatedFlights,
    });
    if (onSetFlightCount) {
      onSetFlightCount(updatedFlights.length);
    }
  };

  // Remove a specific flight row
  const handleRemoveRow = (index: number) => {
    if (state.flights.length <= 1) {
      onChange({
        ...state,
        flights: [
          {
            airlineCode: 'EK',
            flightNumber: '',
            destinationCode: '',
            fullDestination: '',
            gate: '',
            passengerInfo: '',
          },
        ],
      });
      return;
    }
    const updatedFlights = state.flights.filter((_, i) => i !== index);
    const autoDetection = DestinationLookupService.detectPlacardType(
      updatedFlights.map((f) => f.destinationCode)
    );
    const nextPlacardType = autoDetection.hasSeparator
      ? autoDetection.placardType
      : isMisconnect
      ? 'MISCONNECT'
      : autoDetection.placardType;
    const nextHeaderTitle = autoDetection.hasSeparator
      ? autoDetection.headerTitle
      : isMisconnect
      ? state.headerTitle || 'MISCONNECT'
      : autoDetection.headerTitle;
    onChange({
      ...state,
      placardType: nextPlacardType,
      headerTitle: nextHeaderTitle,
      flights: updatedFlights,
    });
    if (onSetFlightCount) {
      onSetFlightCount(updatedFlights.length);
    }
  };

  // Move flight up
  const handleMoveUp = (index: number) => {
    if (index === 0) return;
    const newFlights = [...state.flights];
    const temp = newFlights[index];
    newFlights[index] = newFlights[index - 1];
    newFlights[index - 1] = temp;
    onChange({ ...state, flights: newFlights });
  };

  // Move flight down
  const handleMoveDown = (index: number) => {
    if (index === state.flights.length - 1) return;
    const newFlights = [...state.flights];
    const temp = newFlights[index];
    newFlights[index] = newFlights[index + 1];
    newFlights[index + 1] = temp;
    onChange({ ...state, flights: newFlights });
  };

  // HTML5 Drag and Drop handlers for reordering flights
  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === targetIndex) {
      setDraggedIndex(null);
      return;
    }

    const newFlights = [...state.flights];
    const [movedFlight] = newFlights.splice(draggedIndex, 1);
    newFlights.splice(targetIndex, 0, movedFlight);

    onChange({ ...state, flights: newFlights });
    setDraggedIndex(null);
  };

  const handleSaveArrangement = () => {
    const flightsToSave = state.flights.map((f) => ({
      ...f,
      remarks: f.remarks || state.remarks,
    }));
    const updated = WorkspaceSettingsService.addSavedArrangement(flightsToSave, state.placardType, state.inboundFlight);
    setSavedArrangementsList(updated);
    const dests = state.flights.map((f) => f.destinationCode).filter(Boolean).join(', ');
    const ib = state.inboundFlight ? state.inboundFlight.replace(/^[A-Z\/\s]+/i, '').trim() : '';
    setSaveToast(`Saved: I/B EK${ib || '184'} TO ${dests || 'Placard'}`);
    if (onArrangementSaved) {
      onArrangementSaved();
    }
    setTimeout(() => setSaveToast(null), 3000);
  };

  // Load saved arrangement from local storage
  const handleLoadSavedArrangement = () => {
    const saved = WorkspaceSettingsService.loadPlacardLayout();
    if (saved && Array.isArray(saved) && saved.length > 0) {
      onChange({ ...state, flights: saved });
      setSaveToast('Restored saved flight arrangement!');
      setTimeout(() => setSaveToast(null), 2500);
    } else {
      setSaveToast('No previously saved arrangement found');
      setTimeout(() => setSaveToast(null), 2500);
    }
  };

  // Single flight reload handler (Explicit user reload action)
  const handleRefreshSingleFlight = (idx: number) => {
    const targetFlight = state.flights[idx];
    if (!targetFlight || !targetFlight.flightNumber) return;

    const rawNum = targetFlight.flightNumber.trim().toUpperCase();
    const fullQuery = /^\d{1,4}$/.test(rawNum)
      ? `${targetFlight.airlineCode || 'EK'}${rawNum}`
      : rawNum.length >= 3 && FlightNormalizationLookupService.isValidAirlinePrefix(rawNum.slice(0, 2))
      ? rawNum
      : `${targetFlight.airlineCode || 'EK'}${rawNum}`;

    const validation = FlightNormalizationLookupService.validateFlightInput(fullQuery);
    if (validation.status !== 'valid' || !validation.canonicalFlightKey) {
      setSaveToast(`⚠ Invalid flight format: ${fullQuery}`);
      setTimeout(() => setSaveToast(null), 2500);
      return;
    }

    const lookupResult = DestinationLookupService.lookupFlightDetails(
      validation.canonicalFlightKey,
      flightsToScan,
      validation.airlineCode!
    );

    if (lookupResult) {
      const updated = [...state.flights];
      const capturedGate = isMisconnect
        ? targetFlight.gate
        : lookupResult.gate && lookupResult.gate !== 'Unassigned'
        ? lookupResult.gate
        : targetFlight.gate;
      const keepManualDest = targetFlight.isManualDestinationOverride === true;
      updated[idx] = {
        ...targetFlight,
        destinationCode: keepManualDest
          ? targetFlight.destinationCode
          : (lookupResult.destinationCode || targetFlight.destinationCode),
        fullDestination: keepManualDest
          ? targetFlight.fullDestination
          : (lookupResult.fullDestination || targetFlight.fullDestination),
        isManualDestinationOverride: keepManualDest ? true : false,
        gate: capturedGate,
        recordId: lookupResult.recordId,
        etd: lookupResult.etd,
        stand: lookupResult.stand,
        feedUtcTimestamp: lookupResult.feedUtcTimestamp,
        feedDxbTimestamp: lookupResult.feedDxbTimestamp,
      };

      setRowFlightErrors((prev) => {
        if (!(idx in prev)) return prev;
        const next = { ...prev };
        delete next[idx];
        return next;
      });
      onChange({ ...state, flights: updated });

      setLastLookupValidation({
        flight: lookupResult.fullFlightNumber || validation.canonicalFlightKey,
        recordId: lookupResult.recordId || 'MATCHED',
        destinationReturned: lookupResult.destinationCode,
        fullDestination: lookupResult.fullDestination,
        gate: isMisconnect ? undefined : capturedGate,
        placardGate: isMisconnect ? undefined : capturedGate,
        source: lookupResult.source,
        timestamp: lookupResult.timestamp,
        status: isMisconnect ? '✅ Flight Reloaded' : '✅ Flight Reloaded & Gate Captured',
        arrivalDepartureFlag: lookupResult.arrivalDepartureFlag,
      });

      setSaveToast(
        isMisconnect
          ? `✓ Refreshed ${validation.canonicalFlightKey}`
          : `✓ Refreshed ${validation.canonicalFlightKey}: Gate captured as ${capturedGate || 'Unassigned'}`
      );
      setTimeout(() => setSaveToast(null), 2500);
    } else {
      setSaveToast(`⚠ No live feed record found for ${validation.canonicalFlightKey}`);
      setTimeout(() => setSaveToast(null), 2500);
    }
  };

  // Reload all active flights from live feed
  const handleRefreshAllFlights = () => {
    let refreshedCount = 0;
    const updatedFlights = state.flights.map((target) => {
      if (!target.flightNumber) return target;
      const rawNum = target.flightNumber.trim().toUpperCase();
      const fullQuery = /^\d{1,4}$/.test(rawNum)
        ? `${target.airlineCode || 'EK'}${rawNum}`
        : rawNum.length >= 3 && FlightNormalizationLookupService.isValidAirlinePrefix(rawNum.slice(0, 2))
        ? rawNum
        : `${target.airlineCode || 'EK'}${rawNum}`;

      const validation = FlightNormalizationLookupService.validateFlightInput(fullQuery);
      if (validation.status !== 'valid' || !validation.canonicalFlightKey) {
        return target;
      }

      const lookupResult = DestinationLookupService.lookupFlightDetails(
        validation.canonicalFlightKey,
        flightsToScan,
        validation.airlineCode!
      );

      if (lookupResult) {
        refreshedCount++;
        const capturedGate = isMisconnect
          ? target.gate
          : lookupResult.gate && lookupResult.gate !== 'Unassigned'
          ? lookupResult.gate
          : target.gate;
        const keepManualDest = target.isManualDestinationOverride === true;
        return {
          ...target,
          destinationCode: keepManualDest
            ? target.destinationCode
            : (lookupResult.destinationCode || target.destinationCode),
          fullDestination: keepManualDest
            ? target.fullDestination
            : (lookupResult.fullDestination || target.fullDestination),
          isManualDestinationOverride: keepManualDest ? true : false,
          gate: capturedGate,
          recordId: lookupResult.recordId,
          etd: lookupResult.etd,
          stand: lookupResult.stand,
          feedUtcTimestamp: lookupResult.feedUtcTimestamp,
          feedDxbTimestamp: lookupResult.feedDxbTimestamp,
        };
      }
      return target;
    });

    if (refreshedCount > 0) {
      onChange({ ...state, flights: updatedFlights });
      setSaveToast(`✓ Refreshed ${refreshedCount} flight(s) from Active Departures Feed`);
    } else {
      setSaveToast(`No matching live flight records to reload`);
    }
    setTimeout(() => setSaveToast(null), 2500);
  };

  // Load 1, 2, 3, or 4 flights directly from Active Departures Feed (Master Operational Records)
  const handleLoadFlightPreset = (count: 1 | 2 | 3 | 4) => {
    const departures = flightsToScan && flightsToScan.length > 0 ? flightsToScan : [];
    const targetDepartures = departures.slice(0, count);

    const chosen: FlightPlacardEntry[] = targetDepartures.map((dep, i) => {
      const canonicalLive = FlightNormalizationLookupService.normalizeLiveFlightKey(dep);
      const rawFlt = (dep.flightNumber || '').trim().toUpperCase().replace(/\s+/g, '');
      const airline = (dep.airlineCode_iata || (canonicalLive ? canonicalLive.slice(0, 2) : (rawFlt.startsWith('FZ') ? 'FZ' : 'EK'))).toUpperCase();
      const fullQuery = canonicalLive || (rawFlt.startsWith(airline) ? rawFlt : `${airline}${rawFlt}`);
      const masterLookup = DestinationLookupService.lookupFlightDetails(fullQuery, departures, airline);
      const rawNumericPart = fullQuery.startsWith(airline) ? fullQuery.slice(airline.length) : fullQuery.replace(/^[A-Z]+/i, '');
      const displayFlightNum = FlightNormalizationLookupService.formatDisplayNumericDigits(rawNumericPart, airline);

      const destCode = masterLookup?.destinationCode || (dep.destination_iata || dep.origin_iata || '').toUpperCase();
      const lookupResult = DestinationLookupService.lookup(destCode);
      const fullDest =
        masterLookup?.fullDestination ||
        (lookupResult && lookupResult !== 'Destination Not Available'
          ? lookupResult
          : (dep.destinationName || dep.originName || destCode).toUpperCase());
      const gate = isMisconnect
        ? ''
        : masterLookup?.gate && masterLookup.gate !== 'Unassigned'
        ? masterLookup.gate
        : DestinationLookupService.normalizeGate(dep.gateNumber || '');

      return {
        airlineCode: airline,
        flightNumber: displayFlightNum,
        destinationCode: destCode,
        fullDestination: fullDest,
        gate,
        stand: masterLookup?.stand || dep.aircraftParkingPosition || '',
        etd: masterLookup?.etd || '',
        recordId: masterLookup?.recordId || dep.aodbUniqueField,
        feedUtcTimestamp: masterLookup?.feedUtcTimestamp,
        feedDxbTimestamp: masterLookup?.feedDxbTimestamp,
        passengerInfo: `y${(i + 1) * 5}`,
      };
    });

    while (chosen.length < count) {
      chosen.push({
        airlineCode: 'EK',
        flightNumber: '',
        destinationCode: '',
        fullDestination: '',
        gate: '',
        passengerInfo: '',
      });
    }

    onChange({
      ...state,
      inboundFlight: state.inboundFlight || 'EK0184',
      placardType: state.placardType || 'CONNECTIONS',
      flights: chosen,
    });
    setSaveToast(`Loaded ${count} Flight${count > 1 ? 's' : ''} directly from Departures Live Feed Master Record`);
    if (onSetFlightCount) {
      onSetFlightCount(count);
    }
    setTimeout(() => setSaveToast(null), 2500);
  };

  // Load 12-destination operational example matching user prompt requirement
  const handleLoad12DestinationsSample = () => {
    onChange({
      ...state,
      inboundFlight: 'EK0016',
      placardType: 'CONNECTIONS',
      remarks: '',
      flights: [
        { airlineCode: 'EK', flightNumber: '', destinationCode: 'KIX', fullDestination: 'OSAKA', gate: '', passengerInfo: '' },
        { airlineCode: 'EK', flightNumber: '', destinationCode: 'DPS', fullDestination: 'BALI', gate: '', passengerInfo: '' },
        { airlineCode: 'EK', flightNumber: '', destinationCode: 'HYD', fullDestination: 'HYDERABAD', gate: '', passengerInfo: '' },
        { airlineCode: 'EK', flightNumber: '', destinationCode: 'MNL', fullDestination: 'MANILA', gate: '', passengerInfo: '' },
        { airlineCode: 'EK', flightNumber: '', destinationCode: 'HKG', fullDestination: 'HONG KONG', gate: '', passengerInfo: '' },
        { airlineCode: 'EK', flightNumber: '', destinationCode: 'BLR', fullDestination: 'BENGALURU', gate: '', passengerInfo: '' },
        { airlineCode: 'EK', flightNumber: '', destinationCode: 'ZNZ', fullDestination: 'ZANZIBAR', gate: '', passengerInfo: '' },
        { airlineCode: 'EK', flightNumber: '', destinationCode: 'MAA', fullDestination: 'CHENNAI', gate: '', passengerInfo: '' },
        { airlineCode: 'EK', flightNumber: '', destinationCode: 'KUL', fullDestination: 'KUALA LUMPUR', gate: '', passengerInfo: '' },
        { airlineCode: 'EK', flightNumber: '', destinationCode: 'SIN', fullDestination: 'SINGAPORE', gate: '', passengerInfo: '' },
        { airlineCode: 'EK', flightNumber: '', destinationCode: 'NRT', fullDestination: 'TOKYO', gate: '', passengerInfo: '' },
        { airlineCode: 'EK', flightNumber: '', destinationCode: 'DAC', fullDestination: 'DHAKA', gate: '', passengerInfo: '' },
      ],
    });
    setSaveToast('Loaded 12-Destination Operational Sample (Page 1: 1-8, Page 2: 9-12)');
    setTimeout(() => setSaveToast(null), 3000);
  };

  const getRowFlightMismatch = (_flight: FlightPlacardEntry) => {
    return null;
  };

  // Load reference template matching user's operational screenshot
  const handleLoadSampleTemplate = () => {
    setRowFlightErrors({});
    setInboundError(null);
    onChange({
      ...state,
      inboundFlight: 'EK0184',
      placardType: 'CONNECTIONS',
      flights: [
        {
          airlineCode: 'EK',
          destinationCode: 'PVG',
          flightNumber: '302',
          gate: 'C13',
          passengerInfo: 'y20',
          fullDestination: 'SHANGHAI',
        },
        {
          airlineCode: 'EK',
          destinationCode: 'AMD',
          flightNumber: '538',
          gate: 'b20',
          passengerInfo: 'y1',
          fullDestination: 'AHMEDABAD',
        },
        {
          airlineCode: 'EK',
          destinationCode: 'NBO',
          flightNumber: '717',
          gate: 'c20',
          passengerInfo: 'y13',
          fullDestination: 'NAIROBI',
        },
        {
          airlineCode: 'EK',
          destinationCode: 'SYD/CHC',
          flightNumber: '414',
          gate: 'a20',
          passengerInfo: 'y18',
          fullDestination: 'SYDNEY, CHRISTCHURCH',
        },
      ],
    });
  };

  // Action Plan Preview & Controlled Import Launch
  const handleLoadFromActionPlan = (targetInbound?: string) => {
    const rawInbound = targetInbound || state.inboundFlight || '';
    const norm = normalizeFlightNumber(rawInbound);

    let connections = norm ? ECCOperationsService.lookupConnectionsForInbound(norm) : [];

    if (connections.length === 0) {
      const allConns = ECCOperationsService.getConnectionRecords();
      if (allConns.length > 0) {
        const firstInbound = norm || allConns[0].inboundFlight;
        const matching = ECCOperationsService.lookupConnectionsForInbound(firstInbound);
        if (matching.length > 0) {
          connections = matching;
          setActionPlanPreviewInbound(firstInbound);
        } else {
          connections = allConns;
          setActionPlanPreviewInbound(allConns[0].inboundFlight);
        }
      } else {
        setSaveToast('⚠️ No Action Plan connections stored in ECC. Please import an Action Plan first.');
        setTimeout(() => setSaveToast(null), 3500);
        return;
      }
    } else {
      setActionPlanPreviewInbound(norm);
    }

    setActionPlanConnections(connections);
    setSelectedConnectionIds(new Set(connections.map((c) => c.id)));
    setPreviewFilter('ALL');
    setImportMode('ALL');
    setIsActionPlanPreviewOpen(true);
  };

  // Switch active Inbound Flight inside Action Plan Preview modal
  const handleSwitchPreviewInbound = (newInbound: string) => {
    const norm = normalizeFlightNumber(newInbound);
    if (!norm) return;
    const conns = ECCOperationsService.lookupConnectionsForInbound(norm);
    setActionPlanPreviewInbound(norm);
    setActionPlanConnections(conns);
    setSelectedConnectionIds(new Set(conns.map((c) => c.id)));
    setPreviewFilter('ALL');
    setImportMode('ALL');
  };

  // Apply Quick Presets in Action Plan Preview modal
  const handleApplyPreset = (
    mode: 'ALL' | 'TOP_4' | 'TOP_8' | 'MANUAL',
    filteredList: CentralConnectionRecord[]
  ) => {
    setImportMode(mode);
    if (mode === 'ALL') {
      setSelectedConnectionIds(new Set(filteredList.map((c) => c.id)));
    } else if (mode === 'TOP_4') {
      setSelectedConnectionIds(new Set(filteredList.slice(0, 4).map((c) => c.id)));
    } else if (mode === 'TOP_8') {
      setSelectedConnectionIds(new Set(filteredList.slice(0, 8).map((c) => c.id)));
    } else if (mode === 'MANUAL') {
      // Keep selection as-is
    }
  };

  // Confirm Controlled Import into Paging Placard
  const handleConfirmActionPlanImport = () => {
    const selectedRecords = actionPlanConnections.filter((c) => selectedConnectionIds.has(c.id));

    if (selectedRecords.length === 0) {
      setSaveToast('⚠️ Please select at least one connection to insert');
      setTimeout(() => setSaveToast(null), 3000);
      return;
    }

    const mappedFlights: FlightPlacardEntry[] = selectedRecords.map((conn) => {
      const rawOut = conn.outboundFlight || '';
      const normRes = FlightNormalizationLookupService.normalizeAndValidateFlight(rawOut, {
        defaultAirline: 'EK',
        allowBareDigits: true,
      });
      const airline = normRes.isValid ? normRes.airlineCode : 'EK';
      const displayFlt = normRes.isValid
        ? FlightNormalizationLookupService.formatDisplayNumericDigits(normRes.flightNumber, airline)
        : '';

      const destCode = conn.destination || '';
      let fullDest = conn.destinationName || DestinationLookupService.lookupSingleSector(destCode);
      if (!fullDest || fullDest === 'Destination Not Available') {
        fullDest = destCode;
      }

      let paxInfo = '';
      if (conn.classF > 0 || conn.classJ > 0 || conn.classW > 0) {
        const parts: string[] = [];
        if (conn.classF > 0) parts.push(`F${conn.classF}`);
        if (conn.classJ > 0) parts.push(`J${conn.classJ}`);
        if (conn.classW > 0) parts.push(`W${conn.classW}`);
        if (conn.classY > 0) parts.push(`Y${conn.classY}`);
        paxInfo = parts.join(' ');
      } else if (conn.classY > 0) {
        paxInfo = `Y${conn.classY}`;
      } else {
        paxInfo = `Y${conn.paxCount || 1}`;
      }

      const targetIsMisconnect = isMisconnect || previewFilter === 'MISCONNECT';

      return {
        airlineCode: airline,
        flightNumber: displayFlt,
        destinationCode: destCode,
        fullDestination: fullDest,
        gate: targetIsMisconnect ? '' : (conn.gate || ''),
        passengerInfo: paxInfo,
        remarks: conn.remarks || '',
      };
    });

    const targetIsMisconnect = isMisconnect || previewFilter === 'MISCONNECT';
    onChange({
      ...state,
      inboundFlight: actionPlanPreviewInbound,
      placardType: targetIsMisconnect ? 'MISCONNECT' : 'CONNECTIONS',
      headerTitle: targetIsMisconnect ? (state.headerTitle || 'MISCONNECT') : state.headerTitle,
      flights: mappedFlights,
    });

    if (onSetFlightCount) {
      onSetFlightCount(mappedFlights.length);
    }

    setIsActionPlanPreviewOpen(false);
    setSaveToast(`✓ Inserted ${mappedFlights.length} Controlled Connection(s) into Paging Placard for I/B ${actionPlanPreviewInbound}`);
    setTimeout(() => setSaveToast(null), 3500);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-y-auto overflow-x-hidden text-[var(--theme-text)] text-xs font-sans relative scrollbar-thin [&::-webkit-scrollbar]:w-2.5 [&::-webkit-scrollbar-track]:bg-[var(--theme-bg)] [&::-webkit-scrollbar-thumb]:bg-slate-500 [&::-webkit-scrollbar-thumb]:rounded-full hover:[&::-webkit-scrollbar-thumb]:bg-amber-400">
      {/* Toast Notification */}
      {saveToast && (
        <div className="mx-3 sm:mx-4 mt-2.5 bg-emerald-600/90 text-[var(--theme-on-accent)] text-xs font-mono font-bold px-3 py-1.5 rounded-lg flex items-center gap-2 shadow-lg animate-in fade-in duration-200 shrink-0">
          <Check className="w-4 h-4" />
          <span>{saveToast}</span>
        </div>
      )}

      {/* Sticky Operational Toolbar - Pinned at top while scrolling */}
      {isWindowMaximized && (
        <div className="sticky top-0 z-30 bg-[var(--theme-toolbar)] backdrop-blur-md border-b border-[var(--theme-border)] px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shadow-lg shrink-0">
          <div className="flex items-center gap-2">
            {(() => {
              const flts = Array.isArray(state?.flights) ? state.flights : [];
              const valid = flts.filter(
                (f) =>
                  f?.destinationCode?.trim() ||
                  f?.flightNumber?.trim() ||
                  f?.fullDestination?.trim() ||
                  (!isMisconnect && f?.gate?.trim()) ||
                  f?.passengerInfo?.trim()
              );
              const count = valid.length > 0 ? valid.length : flts.length;
              return (
                <span className="text-[11px] font-mono font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                  <GripVertical className="w-3.5 h-3.5" />
                  Destination Placard List ({count} destination{count !== 1 ? 's' : ''})
                </span>
              );
            })()}
          </div>

          {/* Action Controls: Add Destination, Load Flt 1,2,3,4, 12 Dest Sample, Pax Form, Save, Clear, Load Saved */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleAddRow}
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[var(--theme-on-accent)] text-[11px] font-mono font-bold transition-colors shadow-sm cursor-pointer"
              title="Add another flight row to the placard"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Destination</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPasteInputText('');
                setIsPasteModalOpen(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-indigo-600/90 hover:bg-indigo-500 border border-indigo-400/60 text-[var(--theme-on-accent)] text-[11px] font-mono font-bold transition-colors shadow-sm cursor-pointer"
              title="Paste multiple flight rows directly from Excel or clipboard"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-200" />
              <span>Paste Excel List</span>
            </button>

            {/* Compact Action Plan Dropdown */}
            <div className="relative" ref={actionPlanDropdownRef}>
              <button
                type="button"
                onClick={() => setIsActionPlanDropdownOpen(!isActionPlanDropdownOpen)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-black font-mono text-xs shadow-lg transition-all border cursor-pointer ${
                  isActionPlanDropdownOpen 
                    ? 'bg-amber-500 text-[var(--theme-on-warning)] border-amber-400' 
                    : 'bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-amber-400 border-[var(--theme-border)] hover:border-amber-500/50'
                }`}
                title="Action Plan Operations: Paste, Load, Replace, Clear, View"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>📥 Action Plan</span>
                <ChevronDown className={`w-3 h-3 transition-transform duration-200 ${isActionPlanDropdownOpen ? 'rotate-180' : ''}`} />
              </button>

              {isActionPlanDropdownOpen && (
                <div className="absolute right-0 top-full mt-1.5 z-[100] w-64 bg-[var(--theme-card)] border-2 border-[var(--theme-border)] rounded-2xl shadow-2xl p-1.5 flex flex-col gap-1 animate-in fade-in zoom-in-95 duration-150 ring-1 ring-amber-500/20">
                  <div className="px-3 py-1.5 text-[10px] font-mono font-bold text-[var(--theme-text-secondary)] uppercase tracking-widest border-b border-[var(--theme-border)] mb-1 flex items-center justify-between">
                    <span>ECC Operations</span>
                    <span className="text-amber-500/60 font-black">v2.2</span>
                  </div>
                  
                  <button
                    data-placard-no-scale="true"
                    onClick={() => {
                      setActionPlanPasteText(RAW_SAMPLE_EK_ACTION_PLAN_TSV);
                      setIsActionPlanPasteModalOpen(true);
                      setIsActionPlanDropdownOpen(false);
                    }}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-sky-500/15 text-[var(--theme-text)] hover:text-sky-300 transition-all duration-200 ease-in-out text-left text-[11px] font-bold font-mono group"
                  >
                    <ClipboardList className="w-4 h-4 text-sky-400 group-hover:scale-110 transition-transform" />
                    <div className="flex flex-col">
                      <span>Paste Action Plan</span>
                      <span className="text-[9px] font-normal opacity-60">Import from Excel/Clipboard</span>
                    </div>
                  </button>

                  <button
                    data-placard-no-scale="true"
                    onClick={() => {
                      handleLoadFromActionPlan();
                      setIsActionPlanDropdownOpen(false);
                    }}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-amber-500/15 text-[var(--theme-text)] hover:text-amber-400 transition-all duration-200 ease-in-out text-left text-[11px] font-bold font-mono group"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-amber-500 group-hover:scale-110 transition-transform" />
                    <div className="flex flex-col">
                      <span>Load From Action Plan</span>
                      <span className="text-[9px] font-normal opacity-60">Sync with Central Store</span>
                    </div>
                  </button>

                  <div className="h-px bg-[var(--theme-card-secondary)]/80 mx-2 my-1" />

                  <button
                    data-placard-no-scale="true"
                    onClick={() => {
                      setIsActionPlanReplaceMode(true);
                      setIsActionPlanPasteModalOpen(true);
                      setIsActionPlanDropdownOpen(false);
                      setSaveToast('Replace mode: next import will overwrite current Action Plan.');
                      setTimeout(() => setSaveToast(null), 2500);
                    }}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-indigo-500/15 text-[var(--theme-text)] hover:text-indigo-400 transition-all duration-200 ease-in-out text-left text-[11px] font-bold font-mono group cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4 text-indigo-400 group-hover:scale-110 transition-transform" />
                    <div className="flex flex-col">
                      <span>Replace Action Plan</span>
                      <span className="text-[9px] font-normal opacity-60">Full flush & re-import</span>
                    </div>
                  </button>

                  <button
                    data-placard-no-scale="true"
                    onClick={async () => {
                      setIsActionPlanDropdownOpen(false);
                      try {
                        const res = await ECCOperationsService.clearActionPlansShared();
                        setSaveToast(`✓ SAVED AND SYNCHRONIZED: Action Plan cleared (${res.actionPlanVersion}).`);
                      } catch {
                        setSaveToast('⚠️ ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED');
                      }
                      setTimeout(() => setSaveToast(null), 3500);
                    }}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-rose-500/15 text-[var(--theme-text)] hover:text-rose-400 transition-all duration-200 ease-in-out text-left text-[11px] font-bold font-mono group cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4 text-rose-500 group-hover:scale-110 transition-transform" />
                    <div className="flex flex-col">
                      <span>Clear Action Plan</span>
                      <span className="text-[9px] font-normal opacity-60">Reset manifest store</span>
                    </div>
                  </button>

                  <div className="h-px bg-[var(--theme-card-secondary)]/80 mx-2 my-1" />

                  <button
                    data-placard-no-scale="true"
                    onClick={() => {
                      if (typeof window !== 'undefined') {
                        window.dispatchEvent(
                          new CustomEvent('aistudio:open_tool', { detail: { toolId: 'operations_follow_up' } })
                        );
                      }
                      setIsActionPlanDropdownOpen(false);
                    }}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-emerald-500/15 text-[var(--theme-text)] hover:text-emerald-400 transition-all duration-200 ease-in-out text-left text-[11px] font-bold font-mono group"
                  >
                    <Sparkles className="w-4 h-4 text-emerald-400 group-hover:scale-110 transition-transform" />
                    <div className="flex flex-col">
                      <span>View Connections</span>
                      <span className="text-[9px] font-normal opacity-60">Open Follow-Up Center</span>
                    </div>
                  </button>
                </div>
              )}
            </div>

            {/* Quick Load Flights 1, 2, 3, 4 */}
            <div className="flex items-center gap-1 bg-[var(--theme-card-secondary)] px-2 py-0.5 rounded-lg border border-amber-500/50 shadow-inner">
              <span className="text-[10px] uppercase font-mono text-amber-400 font-black flex items-center gap-1 pr-1 border-r border-[var(--theme-border)]">
                <Sparkles className="w-3 h-3 text-amber-400" />
                Load Flt:
              </span>
              {[1, 2, 3, 4].map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => handleLoadFlightPreset(num as any)}
                  className="px-2 py-0.5 rounded bg-[var(--theme-card-secondary)] hover:bg-amber-500 hover:text-[var(--theme-on-warning)] text-amber-400 text-xs font-mono font-black transition-all cursor-pointer border border-[var(--theme-border)] hover:border-amber-400 shadow-sm"
                  title={`Load ${num} Flight${num > 1 ? 's' : ''} Template`}
                >
                  {num}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleRefreshAllFlights}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-[var(--theme-on-accent)] text-[11px] font-mono font-bold transition-all shadow-lg shadow-sky-500/20 cursor-pointer border border-sky-300/40"
              title="Reload active flight gates and details from current feed"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[var(--theme-on-accent)] animate-pulse" />
              <span>Refresh Flights</span>
            </button>


            <button
              type="button"
              onClick={handleLoad12DestinationsSample}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/25 hover:bg-amber-500/40 border border-amber-400/80 text-amber-200 text-[11px] font-mono font-bold transition-colors cursor-pointer shadow-sm"
              title="Load 12-destination operational example (Page 1: 1-8, Page 2: 9-12)"
            >
              <Sparkles className="w-3 h-3 text-amber-300" />
              <span>12 Dest Sample (2 Pages)</span>
            </button>


            <button
              type="button"
              onClick={handleSaveArrangement}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[var(--theme-text)] text-[11px] font-mono font-bold transition-colors cursor-pointer"
              title="Save this arrangement manually to your preferences"
            >
              <Save className="w-3 h-3 text-amber-400" />
              <span>Save</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setRowFlightErrors({});
                setInboundError(null);
                setLastLookupValidation(null);
                onChange({
                  ...state,
                  inboundFlight: '',
                  remarks: '',
                  notes: '',
                  flights: [
                    { airlineCode: 'EK', flightNumber: '', destinationCode: '', fullDestination: '', gate: '', passengerInfo: '' },
                    { airlineCode: 'EK', flightNumber: '', destinationCode: '', fullDestination: '', gate: '', passengerInfo: '' },
                  ],
                });
                setSaveToast('Form fields cleared');
                setTimeout(() => setSaveToast(null), 2000);
              }}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] hover:text-rose-300 border border-[var(--theme-border)] font-bold transition-colors cursor-pointer"
              title="Reset active form fields"
              aria-label="Clear active placard form"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Clear</span>
            </button>

            <button
              type="button"
              onClick={handleLoadSavedArrangement}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] text-[11px] font-mono transition-colors cursor-pointer"
              title="Load your saved arrangement"
            >
              <RotateCcw className="w-3 h-3 text-[var(--theme-text-secondary)]" />
              <span>Load Saved</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Content Body with Vertical Scroll */}
      <div className="flex flex-col gap-3.5 p-3 sm:p-4">

      {/* Show History Master Record Source of Truth Validation Display */}
      {lastLookupValidation && (
        <div className="placard-card-container p-2.5 rounded-lg bg-[var(--theme-card)] border border-cyan-500/40 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out flex flex-wrap items-center justify-between gap-2.5 font-mono text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1.5 font-bold text-cyan-300 text-[11px] uppercase tracking-wider">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              Show History Master Record:
            </span>
            <div className="flex items-center gap-1 text-[var(--theme-text-secondary)]">
              <span className="text-[var(--theme-text-secondary)] text-[10px]">Flight:</span>
              <strong className="text-[var(--theme-text)] bg-[var(--theme-card-secondary)] px-1.5 py-0.5 rounded border border-[var(--theme-border)]">
                {lastLookupValidation.flight}
              </strong>
            </div>
            <div className="flex items-center gap-1 text-[var(--theme-text-secondary)]">
              <span className="text-[var(--theme-text-secondary)] text-[10px]">Show History Record ID:</span>
              <strong className="text-cyan-300 bg-[var(--theme-card-secondary)] px-1.5 py-0.5 rounded border border-[var(--theme-border)]">
                {lastLookupValidation.recordId || 'MATCHED'}
              </strong>
            </div>
            <div className="flex items-center gap-1 text-[var(--theme-text-secondary)]">
              <span className="text-[var(--theme-text-secondary)] text-[10px]">Destination:</span>
              <strong className="text-emerald-300 bg-[var(--theme-card-secondary)] px-1.5 py-0.5 rounded border border-[var(--theme-border)]">
                {lastLookupValidation.destinationReturned}
                {lastLookupValidation.fullDestination ? ` (${lastLookupValidation.fullDestination})` : ''}
              </strong>
            </div>
            {!isMisconnect && (
              <>
                <div className="flex items-center gap-1 text-[var(--theme-text-secondary)]">
                  <span className="text-[var(--theme-text-secondary)] text-[10px]">Feed Gate:</span>
                  <strong className="text-amber-300 bg-[var(--theme-card-secondary)] px-1.5 py-0.5 rounded border border-[var(--theme-border)]">
                    {lastLookupValidation.gate || 'Unassigned'}
                  </strong>
                </div>
                <div className="flex items-center gap-1 text-[var(--theme-text-secondary)]">
                  <span className="text-[var(--theme-text-secondary)] text-[10px]">Returned Gate:</span>
                  <strong className="text-amber-300 bg-[var(--theme-card-secondary)] px-1.5 py-0.5 rounded border border-[var(--theme-border)]">
                    {lastLookupValidation.placardGate || lastLookupValidation.gate || 'Unassigned'}
                  </strong>
                </div>
              </>
            )}
            <div className="flex items-center gap-1 text-[var(--theme-text-secondary)]">
              <span className="text-[var(--theme-text-secondary)] text-[10px]">Flag:</span>
              <strong className={`px-1.5 py-0.5 rounded border text-[11px] font-bold ${
                lastLookupValidation.arrivalDepartureFlag === 'D' 
                  ? 'bg-blue-500/20 text-blue-300 border-blue-500/40' 
                  : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
              }`}>
                {lastLookupValidation.arrivalDepartureFlag === 'D' ? 'Departure (D)' : 'Arrival (A)'}
              </strong>
            </div>
            <div className="flex items-center gap-1 text-[var(--theme-text-secondary)]">
              <span className="text-[var(--theme-text-secondary)] text-[10px]">Source:</span>
              <span className={`px-1.5 py-0.5 rounded border font-bold text-[10px] transition-all flex items-center gap-1 ${
                lastLookupValidation.source === 'Live Feed' 
                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40' 
                  : 'bg-amber-500/15 text-amber-500 border-amber-500/30'
              }`}>
                {lastLookupValidation.source === 'Live Feed' && (
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
                )}
                <span className="tracking-widest">{lastLookupValidation.source}</span>
              </span>
            </div>
            <div className="flex items-center gap-1 text-[var(--theme-text-secondary)] text-[11px]">
              <span className="text-[10px]">Timestamp:</span>
              <span className="text-[var(--theme-text-secondary)]">{lastLookupValidation.timestamp}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const results = DestinationLookupService.investigateFlightRecords(lastLookupValidation.flight, flightsToScan);
                const report = validateCrossModuleFlightConsistency(lastLookupValidation.flight, flightsToScan);
                setInvestigationResults(results);
                setCrossModuleValidation(report);
              }}
              className="text-[10px] font-bold text-cyan-500 hover:text-cyan-400 bg-cyan-500/15 px-2.5 py-0.5 rounded border border-cyan-500/30 flex items-center gap-1.5 transition-all"
              title="Compare all matching records for this flight number across all modules"
            >
              <AlertTriangle className="w-3 h-3" />
              <span>Investigate Discrepancy</span>
            </button>
            <span className="text-[10px] font-bold text-emerald-500 bg-emerald-500/15 px-2 py-0.5 rounded border border-emerald-500/30">
              {lastLookupValidation.status || '✅ Master Operational Record'}
            </span>
            {!isMisconnect && (
              <div className={`flex items-center gap-1.5 px-2 py-0.5 rounded border ${
                lastLookupValidation.placardGate &&
                lastLookupValidation.gate &&
                lastLookupValidation.placardGate !== lastLookupValidation.gate &&
                lastLookupValidation.gate !== 'Unassigned'
                  ? 'bg-rose-500/10 border-rose-500/40'
                  : 'bg-emerald-500/10 border-emerald-500/40'
              }`}>
                <span className={`text-[10px] font-bold font-mono ${
                  lastLookupValidation.placardGate &&
                  lastLookupValidation.gate &&
                  lastLookupValidation.placardGate !== lastLookupValidation.gate &&
                  lastLookupValidation.gate !== 'Unassigned'
                    ? 'text-rose-400'
                    : 'text-emerald-400'
                }`}>
                  RESULT: {
                    lastLookupValidation.placardGate &&
                    lastLookupValidation.gate &&
                    lastLookupValidation.placardGate !== lastLookupValidation.gate &&
                    lastLookupValidation.gate !== 'Unassigned'
                      ? 'MISMATCH'
                      : 'PASS'
                  }
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => setLastLookupValidation(null)}
              className="text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] px-1 text-sm font-bold cursor-pointer"
              title="Dismiss validation display"
            >
              ×
            </button>
          </div>
        </div>
      )}

      {/* Flight Investigation Result & Cross-Module Consistency Table */}
      {investigationResults && (
        <div className="placard-card-container p-4 rounded-xl bg-[var(--theme-card)] border-2 border-amber-500/60 shadow-2xl animate-in slide-in-from-top-4 transition-all duration-200 ease-in-out space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black font-mono text-[var(--theme-text)] tracking-widest uppercase">
                  Flight Record Investigation Results
                </h3>
                <p className="text-[10px] text-[var(--theme-text-secondary)] font-mono">
                  Single Master Operational Record anchored directly to Departures Live Feed (No Proximity Ranking)
                </p>
              </div>
            </div>
            <button
              onClick={() => {
                setInvestigationResults(null);
                setCrossModuleValidation(null);
              }}
              className="px-3 py-1 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-rose-600 hover:text-[var(--theme-on-accent)] text-[var(--theme-text)] text-xs font-bold transition-all"
            >
              Close Investigation
            </button>
          </div>

          {crossModuleValidation && (
            <div className="overflow-x-auto rounded-lg border border-[var(--theme-border)] bg-[var(--theme-table)]">
              <div className="px-3 py-2 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] flex items-center justify-between text-[11px] font-mono">
                <span className="font-bold text-[var(--theme-text)]">
                  CROSS-MODULE VALIDATION ({crossModuleValidation.flightNumber}) · MASTER ID: {crossModuleValidation.masterRecordId}
                </span>
                <span className={`px-2 py-0.5 rounded font-black text-[10px] ${
                  crossModuleValidation.status === 'PASS'
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    : 'bg-rose-500/20 text-rose-400 border border-rose-500/40'
                }`}>
                  STATUS: {crossModuleValidation.status}
                </span>
              </div>
              <table className="w-full text-left font-mono text-[11px]">
                <thead>
                  <tr className="bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] border-b border-[var(--theme-border)]">
                    <th className="py-1.5 px-3">Module</th>
                    <th className="py-1.5 px-3">Record ID</th>
                    {showGateField && <th className="py-1.5 px-3">Gate</th>}
                    {showGateField && <th className="py-1.5 px-3">Expected Gate</th>}
                    <th className="py-1.5 px-3">Stand</th>
                    <th className="py-1.5 px-3">Source</th>
                    <th className="py-1.5 px-3 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--theme-border)]">
                  {crossModuleValidation.checks.map((chk) => (
                    <tr key={chk.module} className={chk.passed ? '' : 'bg-rose-500/10'}>
                      <td className="py-1.5 px-3 font-bold text-[var(--theme-text)]">{chk.module}</td>
                      <td className="py-1.5 px-3 text-cyan-400 truncate max-w-[140px]" title={chk.recordId}>{chk.recordId}</td>
                      {showGateField && <td className="py-1.5 px-3 text-amber-400 font-bold">{chk.gate}</td>}
                      {showGateField && <td className="py-1.5 px-3 text-emerald-400 font-bold">{chk.expectedGate}</td>}
                      <td className="py-1.5 px-3 text-[var(--theme-text-secondary)]">{chk.stand}</td>
                      <td className="py-1.5 px-3 text-[var(--theme-text-secondary)]">{chk.source}</td>
                      <td className="py-1.5 px-3 text-center">
                        <span className={`px-2 py-0.5 rounded font-bold text-[9px] ${
                          chk.passed
                            ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                            : 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                        }`}>
                          {chk.passed ? 'PASS' : 'Flight Record Mismatch'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="overflow-x-auto rounded-lg border border-[var(--theme-border)] bg-[var(--theme-table)]">
            <table className="w-full text-left font-mono text-[11px]">
              <thead>
                <tr className="bg-[var(--theme-toolbar)] text-[var(--theme-text-secondary)] border-b border-[var(--theme-border)]">
                  <th className="py-2 px-3">Source</th>
                  <th className="py-2 px-3">Record ID</th>
                  <th className="py-2 px-3">Flt #</th>
                  <th className="py-2 px-3">Dir</th>
                  {showGateField && <th className="py-2 px-3">Raw Gate</th>}
                  <th className="py-2 px-3">Raw Stand</th>
                  {showGateField && <th className="py-2 px-3">Mapped Gate</th>}
                  {showGateField && <th className="py-2 px-3">Displayed Gate</th>}
                  <th className="py-2 px-3">Sched Time (GST)</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3 text-center">Master Record</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--theme-border)]">
                {investigationResults.map((rec, i) => {
                  const isSelected = Boolean(rec.isMasterRecord);
                  return (
                    <tr key={i} className={`hover:bg-[var(--theme-card-secondary)]/40 ${isSelected ? 'bg-emerald-500/10 border-l-2 border-emerald-400' : ''}`}>
                      <td className="py-2 px-3 font-bold text-sky-400">{rec.source}</td>
                      <td className="py-2 px-3 text-[var(--theme-text-secondary)] truncate max-w-[130px]" title={rec.recordId}>{rec.recordId}</td>
                      <td className="py-2 px-3 text-[var(--theme-text)] font-bold">{rec.flightNumber}</td>
                      <td className={`py-2 px-3 font-black ${rec.arrivalDepartureFlag === 'D' ? 'text-blue-400' : 'text-amber-400'}`}>
                        {rec.arrivalDepartureFlag}
                      </td>
                      {showGateField && <td className="py-2 px-3 text-[var(--theme-text-secondary)]">{rec.gateNumber || '—'}</td>}
                      <td className="py-2 px-3 text-[var(--theme-text-secondary)]">{rec.aircraftParkingPosition || '—'}</td>
                      {showGateField && <td className="py-2 px-3 text-cyan-400 font-bold">{rec.mappedGate || '—'}</td>}
                      {showGateField && <td className="py-2 px-3 text-amber-400 font-bold">{rec.finalGate || rec.gateNumber || '—'}</td>}
                      <td className="py-2 px-3 text-emerald-400">{rec.dxbTime}</td>
                      <td className="py-2 px-3 text-[var(--theme-text-secondary)] uppercase font-semibold">{rec.status}</td>
                      <td className="py-2 px-3 text-center">
                        {isSelected ? (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500 text-[var(--theme-on-warning)] font-black text-[9px] shadow-sm">
                            <Check className="w-2.5 h-2.5" />
                            ACTIVE MASTER
                          </div>
                        ) : (
                          <span className="text-[var(--theme-text-secondary)] italic text-[10px]">Alternate</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="p-2.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-[10px] text-[var(--theme-text)] font-mono flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
            <span>
              <strong>MASTER OPERATIONAL RECORD:</strong> Single authoritative departure record bound to Departures Live Feed active countdown status. Proximity ranking and shift boundary filters eliminated. All modules reference the exact same Master Record ID, Gate, and Stand.
            </span>
          </div>
        </div>
      )}

      {/* Spreadsheet / Table Grid with Drag-and-Drop Reordering and Visible Horizontal Scrollbar */}
      <div className="placard-card-container bg-[var(--theme-card)] border-2 border-[var(--theme-border)] rounded-xl overflow-hidden shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
        <div className="overflow-x-auto scrollbar-thin [&::-webkit-scrollbar]:h-2.5 [&::-webkit-scrollbar-track]:bg-[var(--theme-bg)] [&::-webkit-scrollbar-thumb]:bg-slate-500 [&::-webkit-scrollbar-thumb]:rounded-full hover:[&::-webkit-scrollbar-thumb]:bg-amber-400">
          <table className="w-full table-fixed text-left border-collapse min-w-[760px]">
            {/* Table Header: Golden/Amber Background with dark text matching image */}
            <thead>
              <tr className="bg-[#C59B27] text-[var(--theme-on-warning)] font-sans font-bold text-xs uppercase tracking-tight select-none">
                <th className="py-2.5 px-1 border-r border-[#A8821B] w-20 text-center" title="Drag to reorder; row number and page assignment below">
                  Drag / #
                </th>

                {/* Dest Code Header with Resizer */}
                <th
                  style={{ width: `${colDestWidth}px` }}
                  className="py-2.5 px-2.5 border-r border-[#A8821B] relative group select-none"
                >
                  <span>Dest Code</span>
                  {stylingSettings?.adminHeaderMode && (
                    <div
                      onMouseDown={(e) => handleColumnResizeStart(e, 'colWidthDestCode')}
                      className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize bg-amber-900/40 hover:bg-amber-950 transition-colors"
                      title="Drag to resize Destination Code column"
                    />
                  )}
                </th>

                {/* Flight # Header with Resizer */}
                <th
                  style={{ width: `${colFlightWidth}px` }}
                  className="py-2.5 px-2.5 border-r border-[#A8821B] relative group select-none"
                >
                  <span>Flight # (↵ / Paste)</span>
                  {stylingSettings?.adminHeaderMode && (
                    <div
                      onMouseDown={(e) => handleColumnResizeStart(e, 'colWidthFlightNum')}
                      className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize bg-amber-900/40 hover:bg-amber-950 transition-colors"
                      title="Drag to resize Flight Number column"
                    />
                  )}
                </th>

                {/* Gate Header with Resizer (hidden for MISCONNECT) */}
                {showGateField && (
                  <th
                    style={{ width: `${colGateWidth}px` }}
                    className="py-2.5 px-2 border-r border-[#A8821B] relative group select-none"
                  >
                    <span>Gate</span>
                    {stylingSettings?.adminHeaderMode && (
                      <div
                        onMouseDown={(e) => handleColumnResizeStart(e, 'colWidthGate')}
                        className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize bg-amber-900/40 hover:bg-amber-950 transition-colors"
                        title="Drag to resize Gate column"
                      />
                    )}
                  </th>
                )}

                {/* Pax Info Header with Resizer */}
                <th
                  style={{ width: `${colPaxWidth}px` }}
                  className="py-2.5 px-3 border-r border-[#A8821B] font-black text-amber-950 relative group select-none"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span>Pax Details</span>
                    <label className="flex items-center gap-1 text-[9px] font-bold whitespace-nowrap cursor-pointer">
                      All ETD
                      <input
                        type="checkbox"
                        checked={state.flights.length > 0 && state.flights.every((flight) => flight.showEtd)}
                        ref={(element) => {
                          if (element) {
                            const selectedCount = state.flights.filter((flight) => flight.showEtd).length;
                            element.indeterminate = selectedCount > 0 && selectedCount < state.flights.length;
                          }
                        }}
                        onChange={(e) => {
                          const showEtd = e.target.checked;
                          onChange({
                            ...state,
                            flights: state.flights.map((flight) => ({ ...flight, showEtd })),
                          });
                        }}
                        aria-label="Show ETD for all flights"
                        className="accent-amber-500"
                      />
                    </label>
                  </div>
                  {stylingSettings?.adminHeaderMode && (
                    <div
                      onMouseDown={(e) => handleColumnResizeStart(e, 'colWidthPaxInfo')}
                      className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize bg-amber-900/40 hover:bg-amber-950 transition-colors"
                      title="Drag to resize Pax Info column"
                    />
                  )}
                </th>

                <th className="py-2.5 px-3 border-r border-[#A8821B]">
                  Automatic Lookup
                </th>
                <th className="py-2.5 px-2 w-20 text-center">
                  Arrange
                </th>
              </tr>
            </thead>

            {/* Table Body: Alternating clean rows matching the pale blue spreadsheet styling */}
            <tbody>
              {state.flights.map((flight, idx) => {
                const isBeingDragged = draggedIndex === idx;
                const mismatch = getRowFlightMismatch(flight);

                return (
                  <tr
                    key={idx}
                    draggable
                    onDragStart={(e) => handleDragStart(e, idx)}
                    onDragOver={handleDragOver}
                    onDrop={(e) => handleDrop(e, idx)}
                    className={`border-b border-[var(--theme-border)] transition-colors ${
                      isBeingDragged
                        ? 'opacity-40 bg-amber-500/20'
                        : 'bg-[var(--theme-table)] hover:bg-[var(--theme-hover)]'
                    }`}
                  >
                    {/* Drag Handle, Row Number, and Page Assignment */}
                    <td className="py-0 px-1 text-center font-bold font-mono text-[var(--theme-text)] bg-[var(--theme-card-secondary)] border-r border-[var(--theme-border)] whitespace-nowrap">
                      <div className="flex flex-col items-center justify-center gap-0">
                        <div
                          className="flex items-center justify-center text-[var(--theme-text-secondary)] hover:text-amber-400 cursor-grab active:cursor-grabbing select-none"
                          title="Drag to rearrange flight order"
                        >
                          <GripVertical className="w-3 h-3" />
                        </div>
                        <div className="flex items-center justify-center gap-1.5">
                          <span className="text-xs font-mono font-bold text-[var(--theme-text)]">#{idx + 1}</span>
                          <PageAssignmentBadge
                            flight={flight}
                            index={idx}
                            onSelectPage={(newPage) => {
                              const updatedFlights = [...(Array.isArray(state?.flights) ? state.flights : [])];
                              if (updatedFlights[idx]) {
                                updatedFlights[idx] = {
                                  ...updatedFlights[idx],
                                  pageAssignment: newPage,
                                };
                                onChange({
                                  ...state,
                                  flights: updatedFlights,
                                });
                              }
                            }}
                          />
                        </div>
                      </div>
                    </td>

                    {/* Destination Code Input with Inline Scale [-] [+] Controls Outside */}
                    <td style={{ width: `${colDestWidth}px` }} className="py-0.5 px-2 border-r border-[var(--theme-border)]">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            const current = flight.destScale ?? 100;
                            updateFlightCell(idx, 'destScale', Math.max(50, current - 10) as any);
                          }}
                          className="w-5 h-7 bg-[var(--theme-card-secondary)] hover:bg-amber-500 hover:text-[var(--theme-on-warning)] text-amber-500 rounded flex items-center justify-center font-black cursor-pointer shadow-inner border border-[var(--theme-border)]"
                          title="Decrease scale for this destination code"
                        >
                          -
                        </button>
                        <input
                          id={`dest-code-input-${idx}`}
                          type="text"
                          value={flight.destinationCode}
                          onChange={(e) => updateFlightCell(idx, 'destinationCode', e.target.value)}
                          onKeyDown={(e) => handleDestinationKeyDown(e, idx)}
                          placeholder="E.G. PVG"
                          className="w-[67px] h-7 bg-[var(--theme-input)] border border-[var(--theme-border)]/90 focus:border-amber-400 text-cyan-300 rounded-md px-2 py-0.5 text-xs font-mono font-bold placeholder:text-cyan-400/60 uppercase focus:outline-none shadow-inner"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const current = flight.destScale ?? 100;
                            updateFlightCell(idx, 'destScale', Math.min(200, current + 10) as any);
                          }}
                          className="w-5 h-7 bg-[var(--theme-card-secondary)] hover:bg-amber-500 hover:text-[var(--theme-on-warning)] text-amber-500 rounded flex items-center justify-center font-black cursor-pointer shadow-inner border border-[var(--theme-border)]"
                          title="Increase scale for this destination code"
                        >
                          +
                        </button>
                      </div>
                    </td>

                    {/* Flight Number Input with Airline Selector (EK, FZ, and Other Airlines) */}
                    <td style={{ width: `${colFlightWidth}px` }} className="py-0 pl-2 pr-0 border-r border-[var(--theme-border)]">
                      <div className="flex flex-col gap-0.5 w-full">
                        <div className="flex items-center gap-1.5 w-full">
                          <AirlineCodeSelector
                            value={flight.airlineCode || 'EK'}
                            onChange={(code) => updateFlightCell(idx, 'airlineCode', code)}
                            className="w-[63px] h-7 shrink-0"
                          />
                          <input
                            id={`flight-number-input-${idx}`}
                            type="text"
                            inputMode="text"
                            maxLength={6}
                            value={flight.flightNumber || ''}
                            onChange={(e) => updateFlightCell(idx, 'flightNumber', e.target.value)}
                            onKeyDown={(e) => handleFlightKeyDown(e, idx)}
                            onPaste={(e) => handleFlightPaste(e, idx)}
                            onFocus={() => setFocusedRowIndex(idx)}
                            placeholder="E.G. 338"
                            className={`flex-1 min-w-0 h-7 border ${
                              rowFlightErrors[idx]
                                ? 'border-rose-500 focus:border-rose-500'
                                : 'border-[var(--theme-border)]/90 focus:border-amber-400'
                            } rounded-md px-2.5 py-1 text-xs font-mono font-bold uppercase focus:outline-none shadow-inner ${
                              isLight
                                ? 'bg-[#FFFFFF] text-[#0F172A] placeholder:text-slate-400'
                                : 'bg-[var(--theme-input)] text-[var(--theme-text)] placeholder:text-cyan-400/60'
                            }`}
                            style={isLight ? { backgroundColor: '#FFFFFF', color: '#0F172A' } : { backgroundColor: '#0f172a', color: '#FFFFFF' }}
                          />
                        </div>
                        {rowFlightErrors[idx] && (
                          <span className="text-[10px] font-mono font-semibold text-rose-500 leading-tight pl-1">
                            {rowFlightErrors[idx]}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Gate Input (hidden for MISCONNECT, value preserved internally) */}
                    {showGateField && (
                      <td style={{ width: `${colGateWidth}px` }} className="py-0.5 px-2 border-r border-[var(--theme-border)]">
                        <input
                          type="text"
                          value={flight.gate}
                          onChange={(e) => updateFlightCell(idx, 'gate', e.target.value)}
                          placeholder="E.G. C13"
                          className={`w-full h-7 border border-[var(--theme-border)]/90 focus:border-amber-400 rounded-md px-2.5 py-1 text-xs font-mono font-bold uppercase focus:outline-none shadow-inner ${
                            isLight
                              ? 'bg-[#FFFFFF] text-[#0F172A] placeholder:text-slate-400'
                              : 'bg-[var(--theme-input)] text-amber-300 placeholder:text-cyan-400/60'
                          }`}
                          style={isLight ? { backgroundColor: '#FFFFFF', color: '#0F172A' } : { backgroundColor: '#0f172a', color: '#FFFFFF' }}
                        />
                      </td>
                    )}

                    {/* Pax Info Input */}
                    <td style={{ width: `${colPaxWidth}px` }} className="py-0.5 px-2 border-r border-[var(--theme-border)]">
                      <div className="flex flex-col gap-1">
                        <input
                          type="text"
                          value={flight.passengerInfo}
                          onChange={(e) => updateFlightCell(idx, 'passengerInfo', e.target.value)}
                          placeholder="E.G. Y20 / 2 PAX"
                          className={`w-full h-7 border border-[var(--theme-border)]/90 focus:border-amber-400 rounded-md px-2.5 py-1 text-xs font-mono font-bold focus:outline-none shadow-inner uppercase ${
                            isLight
                              ? 'bg-[#FFFFFF] text-[#0F172A] placeholder:text-slate-400'
                              : 'bg-[var(--theme-input)] text-teal-300 placeholder:text-teal-400/50'
                          }`}
                          style={
                            isLight
                              ? { backgroundColor: '#FFFFFF', color: '#0F172A' }
                              : { backgroundColor: '#0f172a', borderColor: '#b45309', color: '#FFFFFF' }
                          }
                        />
                        <div className="flex items-center justify-end gap-2">
                          {flight.showEtd && (
                            <input
                              type="time"
                              value={getEtdTimeInputValue(flight.etd)}
                              onChange={(e) => updateFlightCell(idx, 'etd', e.target.value)}
                              aria-label={`Departure time for ${flight.flightNumber || `flight ${idx + 1}`}`}
                              className="h-6 w-[120px] min-w-0 border border-[var(--theme-border)] rounded px-1 text-[11px] font-mono font-bold bg-[var(--theme-input)] text-[var(--theme-text)] focus:border-amber-400 focus:outline-none"
                            />
                          )}
                          <label className="flex items-center gap-1 text-[10px] font-bold text-[var(--theme-text-secondary)] whitespace-nowrap">
                            <input
                              type="checkbox"
                              checked={Boolean(flight.showEtd)}
                              onChange={(e) => updateFlightCell(idx, 'showEtd', e.target.checked as any)}
                              className="accent-amber-500"
                              aria-label={`Show ETD for ${flight.flightNumber || `flight ${idx + 1}`}`}
                            />
                            ETD
                          </label>
                        </div>
                      </div>
                    </td>

                    {/* Full Destination (automatic lookup with manual editing & Reset to Auto) */}
                    <td className="py-0.5 px-2 border-r border-[var(--theme-border)]">
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            list={`dest-list-${idx}`}
                            value={flight.fullDestination}
                            onChange={(e) => updateFlightCell(idx, 'fullDestination', e.target.value)}
                            placeholder={flight.isManualDestinationOverride ? 'MANUAL DESTINATION' : 'AUTOMATIC LOOKUP'}
                            aria-label={`Destination Name for flight ${idx + 1}`}
                            className={`w-full min-w-0 h-7 bg-[var(--theme-input)] border ${
                              flight.isManualDestinationOverride
                                ? 'border-amber-500/80 focus:border-amber-400'
                                : 'border-[var(--theme-border)]/90 focus:border-amber-400'
                            } rounded-md px-2.5 py-1 text-xs font-mono font-bold uppercase focus:outline-none shadow-inner ${
                              isLight ? 'text-[#0F172A]' : 'text-amber-200'
                            }`}
                          />
                          {flight.isManualDestinationOverride && (
                            <button
                              type="button"
                              onClick={() => handleResetDestinationToAuto(idx)}
                              className="h-7 px-2 rounded-md bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-amber-500 hover:text-amber-400 text-[10px] font-mono font-bold whitespace-nowrap flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
                              title="Clear manual override and restore automatic destination lookup"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reset to Auto</span>
                            </button>
                          )}
                        </div>
                        <datalist id={`dest-list-${idx}`}>
                          {Array.from(
                            new Set(
                              Object.values(APPROVED_DESTINATIONS).map((dest) =>
                                dest.split(',')[0].trim()
                              )
                            )
                          ).map((firstName) => (
                            <option key={firstName} value={firstName} />
                          ))}
                        </datalist>
                      </div>
                    </td>

                    {/* Reorder and Delete Actions */}
                    <td className="py-0.5 px-1 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleMoveUp(idx)}
                          disabled={idx === 0}
                          className="p-1 rounded text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] disabled:opacity-20 hover:bg-[var(--theme-card-secondary)] transition-colors cursor-pointer"
                          title="Move Flight Up"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleMoveDown(idx)}
                          disabled={idx === state.flights.length - 1}
                          className="p-1 rounded text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] disabled:opacity-20 hover:bg-[var(--theme-card-secondary)] transition-colors cursor-pointer"
                          title="Move Flight Down"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRefreshSingleFlight(idx)}
                          className="p-1 rounded text-cyan-500 hover:text-cyan-400 hover:bg-cyan-500/15 transition-colors cursor-pointer"
                          title={`Refresh Flight ${flight.flightNumber || (idx + 1)} from active feed`}
                          aria-label={`Refresh Flight ${idx + 1}`}
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRemoveRow(idx)}
                          className="p-1 rounded text-[var(--theme-text-secondary)] hover:text-rose-500 hover:bg-rose-500/15 transition-colors cursor-pointer"
                          title={`Remove Flight ${idx + 1}`}
                          aria-label={`Remove Flight ${idx + 1}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {/* Inbound Flight Row: Matching the yellow highlight cell with standardized input dimensions */}
              <tr className="bg-[var(--theme-card-secondary)] border-t-2 border-[#A8821B]">
                <td colSpan={2} className="py-2.5 px-3 text-center font-black font-sans text-xs text-[var(--theme-text)] border-r border-[var(--theme-border)] uppercase whitespace-nowrap">
                  Inbound Flight
                </td>
                <td colSpan={showGateField ? 3 : 2} className="py-1.5 px-3 border-r border-[var(--theme-border)]">
                  <div className="flex flex-col gap-0.5">
                    <div className="flex items-center gap-3">
                      <input
                        type="text"
                        inputMode="text"
                        maxLength={6}
                        value={state.inboundFlight || ''}
                        onChange={(e) => {
                          const cur = state.inboundFlight || '';
                          const res = FlightNormalizationLookupService.sanitizeFlightKeystroke(e.target.value, cur);
                          if (!res.accepted) {
                            if (res.error) {
                              setInboundError(res.error);
                              setSaveToast(res.error);
                              setTimeout(() => setSaveToast(null), 3000);
                            }
                            return;
                          }
                          setInboundError(null);
                          updateGeneralField('inboundFlight', res.value);
                        }}
                        onPaste={(e) => {
                          e.preventDefault();
                          const pasted = e.clipboardData.getData('text');
                          const cur = state.inboundFlight || '';
                          const res = FlightNormalizationLookupService.handleFlightPaste(pasted, cur);
                          if (!res.accepted) {
                            const errMsg = res.error || 'Use 2 airline-code characters followed by 1–4 digits.';
                            setInboundError(errMsg);
                            setSaveToast(errMsg);
                            setTimeout(() => setSaveToast(null), 3000);
                            return;
                          }
                          setInboundError(null);
                          updateGeneralField('inboundFlight', res.value);
                        }}
                        placeholder="E.G. EK0022"
                        className="w-32 h-8.5 bg-[#FFFF00] text-black font-black font-mono text-xs px-2.5 py-1 rounded-md focus:outline-none shadow-md placeholder-neutral-600 uppercase tracking-wider border border-amber-400 shrink-0"
                        style={{ backgroundColor: '#FFFF00', color: '#000000' }}
                      />
                      {inboundConnectionsSummary && (
                        <div className="placard-card-item h-8.5 px-3 py-1 bg-[var(--theme-card)] border border-cyan-500/40 rounded-md shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out flex flex-col justify-center shrink-0 min-w-[145px]">
                          <div className="flex items-center justify-between gap-2.5 leading-none">
                            <span className="text-amber-400 font-semibold text-[10px] tracking-tight">Connections Found:</span>
                            <span className="text-amber-300 font-mono font-bold text-[11px]">{inboundConnectionsSummary.count}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2.5 leading-none mt-1">
                            <span className="text-cyan-400 font-semibold text-[10px] tracking-tight">Total Pax:</span>
                            <span className="text-cyan-200 font-mono font-bold text-[11px]">{inboundConnectionsSummary.totalPax}</span>
                          </div>
                        </div>
                      )}
                    </div>
                    {inboundError && (
                      <span className="text-[10px] font-mono font-semibold text-rose-500 leading-tight">
                        {inboundError}
                      </span>
                    )}
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Secondary Controls: Unified Editable/Writable Placard Title & Remarks */}
      {isWindowMaximized && (
        <div className="placard-card-container bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-xl p-3 flex flex-wrap items-center gap-3 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
          {/* Unified Editable & Writable Placard Title / Type */}
          <div className="flex items-center gap-2 flex-1 min-w-[280px]">
            <div className="flex items-center gap-1.5 shrink-0">
              <label className="text-[11px] font-mono font-bold text-[var(--theme-text-secondary)] uppercase shrink-0">
                Placard Title:
              </label>
              {DestinationLookupService.detectPlacardType(state.flights.map((f) => f.destinationCode)).hasSeparator && (
                <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  AUTO-TYPE
                </span>
              )}
            </div>
            <div className="flex items-center flex-1 bg-[var(--theme-input)] border border-[var(--theme-border)] rounded-lg overflow-hidden focus-within:border-amber-500">
              {/* Quick Presets Dropdown */}
              <select
                value={state.placardType}
                onChange={(e) => {
                  const val = e.target.value as PlacardType;
                  onChange({
                    ...state,
                    placardType: val,
                    headerTitle: val,
                  });
                }}
                className="bg-[var(--theme-card)] border-r border-[var(--theme-border)] px-2.5 py-1 text-amber-300 font-mono text-xs font-bold uppercase focus:outline-none cursor-pointer shrink-0"
                title="Select preset title or edit/write custom text on the right"
              >
                <option value="CONNECTION">CONNECTION</option>
                <option value="CONNECTIONS">CONNECTIONS</option>
                <option value="RUSH CONNECTION">RUSH CONNECTION</option>
                <option value="RUSH CONNECTIONS">RUSH CONNECTIONS</option>
                <option value="INTERCEPT RUSH">INTERCEPT RUSH</option>
                <option value="INTERCEPT">INTERCEPT</option>
                <option value="MISCONNECT">MISCONNECT</option>
              </select>

              {/* Direct Writing / Editing Text Input */}
              <input
                type="text"
                value={state.headerTitle !== undefined ? state.headerTitle : state.placardType}
                onChange={(e) => {
                  const val = e.target.value.toUpperCase();
                  const validPlacardTypes: PlacardType[] = [
                    'CONNECTIONS',
                    'CONNECTION',
                    'RUSH CONNECTIONS',
                    'RUSH CONNECTION',
                    'INTERCEPT',
                    'INTERCEPT RUSH',
                    'MISCONNECT',
                  ];
                  onChange({
                    ...state,
                    headerTitle: val,
                    placardType: validPlacardTypes.includes(val as PlacardType)
                      ? (val as PlacardType)
                      : state.placardType,
                  });
                }}
                placeholder="Edit or write custom title..."
                className="w-full bg-transparent px-2.5 py-1 text-[var(--theme-text)] text-xs uppercase font-mono font-bold focus:outline-none"
                title="Freely edit or write your custom placard header title"
              />
            </div>
          </div>

          {/* Operational Remarks */}
          <div className="flex-1 flex items-center gap-2 min-w-[220px]">
            <label className="text-[11px] font-mono font-bold text-[var(--theme-text-secondary)] uppercase shrink-0">
              Remarks:
            </label>
            <input
              type="text"
              value={state.remarks}
              onChange={(e) => updateGeneralField('remarks', e.target.value)}
              placeholder="e.g. T3 CONCOURSE C PIER / GATE ESCORT"
              className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-amber-500 rounded-lg px-2.5 py-1 text-[var(--theme-text)] text-xs focus:outline-none font-mono"
            />
          </div>
        </div>
      )}

      {/* Saved Arrangements Below Placard Type & Remarks */}
      {isWindowMaximized && (
        <div className="placard-card-container bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-xl p-3 flex flex-col gap-2 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono font-bold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
              <BookmarkCheck className="w-3.5 h-3.5 text-amber-400" />
              SAVED ARRANGEMENTS (CLICK TO LOAD DIRECTLY)
            </span>
            <span className="text-[10px] font-mono text-[var(--theme-text-secondary)]">
              {savedArrangementsList.length} saved
            </span>
          </div>
          {savedArrangementsList.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {savedArrangementsList.map((arr) => (
                <div
                  key={arr.id}
                  className="placard-card-item flex items-center gap-1.5 bg-[var(--theme-input)] border border-cyan-500/40 hover:border-cyan-400 rounded-lg px-2.5 py-1 text-cyan-300 text-xs font-mono font-bold shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out"
                >
                  <button
                    type="button"
                    data-placard-no-scale="true"
                    onClick={() => handleSelectArrangement(arr)}
                    className="hover:text-cyan-200 cursor-pointer truncate max-w-[240px]"
                    title={`Load arrangement: ${arr.name}`}
                  >
                    {arr.name}
                  </button>
                  <button
                    type="button"
                    data-placard-no-scale="true"
                    onClick={() => {
                      const updated = savedArrangementsList.filter((a) => a.id !== arr.id);
                      WorkspaceSettingsService.saveSavedArrangements(updated);
                      setSavedArrangementsList(updated);
                      setSaveToast(`Removed arrangement: ${arr.name}`);
                      setTimeout(() => setSaveToast(null), 2000);
                    }}
                    className="text-[var(--theme-text-secondary)] hover:text-rose-400 p-0.5 rounded cursor-pointer"
                    title="Delete saved arrangement"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[11px] font-mono text-[var(--theme-text-secondary)] italic py-0.5">
              No saved arrangements yet. Click &quot;Save&quot; in the toolbar above to save current arrangement.
            </div>
          )}
        </div>
      )}

      {/* NOTES (VERIFICATION / REFERENCE) - Matches user screenshot with Auto Pair feature */}
      {isWindowMaximized && (
        <div className="placard-card-container bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-xl p-3 sm:p-4 flex flex-col gap-2.5 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="text-[11px] font-mono font-bold text-[var(--theme-text-secondary)] uppercase tracking-wider flex items-center gap-2">
              <span>NOTES (VERIFICATION / REFERENCE)</span>
              {state.autoPairDestinations && (
                <span className="text-[9px] font-mono font-black px-2 py-0.5 rounded bg-emerald-500/25 text-emerald-500 border border-emerald-500/50 uppercase">
                  AUTO PAIR ACTIVE
                </span>
              )}
            </div>

            <label className="flex items-center gap-2 cursor-pointer bg-[var(--theme-card-secondary)] border border-amber-500/60 hover:border-amber-400 px-2.5 py-1 rounded-lg transition-colors select-none shadow-sm">
              <input
                type="checkbox"
                checked={Boolean(state.autoPairDestinations)}
                onChange={(e) => handleToggleAutoPair(e.target.checked)}
                className="w-3.5 h-3.5 accent-amber-500 rounded cursor-pointer"
              />
              <span className="text-[11px] font-mono font-bold text-amber-400 uppercase">
                ☑ Auto Pair Consecutive Destinations
              </span>
            </label>
          </div>

          <textarea
            value={state.notes || ''}
            onChange={(e) => handleNotesChange(e.target.value)}
            placeholder="Type or paste verification notes or consecutive destinations here (e.g. COK, PER, MAA, BNE, MEL, NRT)..."
            rows={5}
            className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)]/80 focus:border-amber-400 rounded-lg p-3 text-[var(--theme-text)] text-xs font-mono focus:outline-none resize-y min-h-[110px] leading-relaxed placeholder-[var(--theme-text-secondary)]/60 shadow-inner"
          />

          {state.autoPairDestinations && (
            <div className="bg-[var(--theme-input)] border border-emerald-500/40 rounded-lg p-2.5 text-[11px] font-mono text-emerald-300 flex items-center justify-between gap-2 shadow-inner">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-400 shrink-0 animate-pulse" />
                <span>
                  <strong>Auto pairing active:</strong> Consecutive destinations in NOTES (Line 1+2, 3+4, etc.) are automatically paired into <strong>AAA//BBB</strong> MISCONNECT placard entries with page assignments (P1, P2, P3). Odd numbers display <strong>Waiting For Pair</strong> until completed.
                </span>
              </div>
            </div>
          )}
        </div>
      )}
      </div>

      {/* Excel / Multi-line Paste Dialog Modal */}
      {isPasteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[var(--theme-overlay)] backdrop-blur-sm animate-in fade-in duration-150">
          <div data-placard-modal="true" className="placard-card-container bg-[var(--theme-modal)] border-2 border-indigo-500/50 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-3.5 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)]">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="w-5 h-5 text-indigo-400" />
                <div>
                  <h3 className="text-sm font-bold font-mono text-[var(--theme-text)] tracking-wide">
                    Paste Flights From Excel / Clipboard
                  </h3>
                  <p className="text-[11px] text-[var(--theme-text-secondary)]">
                    Copy columns from Excel and paste here. Destination codes and airport names are auto-populated.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPasteModalOpen(false)}
                className="text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] p-1 rounded-lg hover:bg-[var(--theme-card-secondary)] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 flex-1 overflow-y-auto space-y-4">
              {/* Controls bar */}
              <div className="flex items-center justify-between flex-wrap gap-2 text-xs font-mono">
                <div className="flex items-center gap-2">
                  <span className="text-[var(--theme-text-secondary)] font-semibold">Default Airline:</span>
                  <select
                    value={pasteDefaultAirline}
                    onChange={(e) => setPasteDefaultAirline(e.target.value)}
                    className="bg-[var(--theme-input)] border border-[var(--theme-border)] text-amber-500 font-bold rounded-lg px-2.5 py-1 text-xs focus:outline-none cursor-pointer"
                  >
                    <option value="EK">EK (Emirates)</option>
                    <option value="FZ">FZ (flydubai)</option>
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePasteFromClipboardBtn}
                    className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-[var(--theme-text)] font-bold transition-colors cursor-pointer text-xs"
                  >
                    <ClipboardList className="w-3.5 h-3.5" />
                    <span>Paste from Clipboard</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPasteInputText("EK717\tNBO\tC20\tY13\nEK302\tPVG\tC13\tY20\nEK538\tAMD\tB20\tY1\nFZ501\tKHI\tF1\tY5");
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-amber-300 font-bold transition-colors cursor-pointer border border-[var(--theme-border)] text-xs"
                  >
                    Load Sample Excel Demo
                  </button>
                </div>
              </div>

              {/* Textarea */}
              <div>
                <label className="block text-[11px] font-mono text-[var(--theme-text-secondary)] mb-1 font-semibold flex items-center justify-between">
                  <span>Paste Excel rows or flight numbers:</span>
                  <span className="text-[var(--theme-text-secondary)] text-[10px]">Tab, comma, or newline-separated</span>
                </label>
                <textarea
                  value={pasteInputText}
                  onChange={(e) => setPasteInputText(e.target.value)}
                  rows={5}
                  placeholder={"Paste Excel list here, e.g.:\nEK717\nEK302\nEK538\nFZ501\n\nOr multi-column Excel copy:\nEK717\tNBO\tC20\tY13\nEK302\tPVG\tC13\tY20"}
                  className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-amber-400 rounded-xl p-3 text-[var(--theme-text)] text-xs font-mono focus:outline-none resize-y min-h-[110px] placeholder:text-[var(--theme-text-secondary)]/60 shadow-inner"
                  autoFocus
                />
              </div>

              {/* Live parsed preview */}
              {(() => {
                const parsed = parseExcelFlightData(pasteInputText, pasteDefaultAirline, flightsToScan, {
                  isMisconnect,
                });
                if (parsed.length === 0) {
                  return (
                    <div className="text-[11px] font-mono text-[var(--theme-text-secondary)] bg-[var(--theme-input)] p-3 rounded-xl border border-[var(--theme-border)]/80 text-center">
                      Paste flights above to see live automatic destination lookup preview.
                    </div>
                  );
                }
                return (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-mono">
                      <span className="font-bold text-emerald-400 flex items-center gap-1.5">
                        <Check className="w-4 h-4" />
                        {parsed.length} Flight{parsed.length !== 1 ? 's' : ''} Recognized:
                      </span>
                      <span className="text-[var(--theme-text-secondary)] text-[10px]">
                        {isMisconnect ? 'Auto-lookup active' : 'Auto-lookup & gate mapping active'}
                      </span>
                    </div>
                    <div className="max-h-48 overflow-y-auto border border-[var(--theme-border)] rounded-xl bg-[var(--theme-table)] text-xs font-mono">
                      <table className="w-full text-left">
                        <thead className="bg-[var(--theme-toolbar)] text-[10px] text-[var(--theme-text-secondary)] uppercase border-b border-[var(--theme-border)] sticky top-0">
                          <tr>
                            <th className="py-1.5 px-3">#</th>
                            <th className="py-1.5 px-3">Flight</th>
                            <th className="py-1.5 px-3">Dest Code</th>
                            <th className="py-1.5 px-3">Full Airport / City</th>
                            {showGateField && <th className="py-1.5 px-3">Gate</th>}
                            <th className="py-1.5 px-3">Pax</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--theme-border)]">
                          {parsed.map((item, i) => (
                            <tr key={i} className="hover:bg-[var(--theme-hover)]">
                              <td className="py-1.5 px-3 text-[var(--theme-text-secondary)]">{i + 1}</td>
                              <td className="py-1.5 px-3 font-bold text-amber-400">
                                {item.airlineCode} {item.flightNumber}
                              </td>
                              <td className="py-1.5 px-3 text-cyan-400 font-bold">{item.destinationCode || '—'}</td>
                              <td className="py-1.5 px-3 text-[var(--theme-text)]">{item.fullDestination || '—'}</td>
                              {showGateField && <td className="py-1.5 px-3 text-amber-400">{item.gate || '—'}</td>}
                              <td className="py-1.5 px-3 text-teal-400">{item.passengerInfo || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 bg-[var(--theme-toolbar)] border-t border-[var(--theme-border)] flex items-center justify-between flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setIsPasteModalOpen(false)}
                className="px-4 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] text-xs font-mono font-bold transition-colors cursor-pointer"
              >
                Cancel
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!pasteInputText.trim()}
                  onClick={() => handleApplyExcelPaste('append')}
                  className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-[var(--theme-on-accent)] text-xs font-mono font-bold transition-colors cursor-pointer shadow-sm"
                >
                  Append to Bottom
                </button>
                <button
                  type="button"
                  disabled={!pasteInputText.trim()}
                  onClick={() => handleApplyExcelPaste('replace')}
                  className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-[var(--theme-on-accent)] text-xs font-mono font-bold transition-colors cursor-pointer shadow-sm"
                >
                  Replace All Flights
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Action Plan Paste Modal */}
      {isActionPlanPasteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-[var(--theme-overlay)] backdrop-blur-md animate-in fade-in duration-200">
      <div data-placard-modal="true" className="placard-card-container max-w-4xl w-full bg-[var(--theme-modal)] border-2 border-sky-500/70 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="px-5 py-3.5 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-sky-500/20 border border-sky-500/50 flex items-center justify-center text-sky-400 font-bold shadow-md">
                  <ClipboardList className="w-5 h-5 text-sky-400" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-black font-mono text-[var(--theme-text)] tracking-widest uppercase">
                      Paste & Parse Action Plan (Passenger Source of Truth)
                    </h3>
                    <span className="px-2 py-0.5 rounded bg-sky-500/20 border border-sky-500/40 text-sky-400 font-mono font-bold text-[10px]">
                      DIRECT PAGING PLACARD IMPORT
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-[var(--theme-text-secondary)] mt-0.5">
                    Paste Excel Action Plan rows. ECC parses connections without opening the Follow-Up Center.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsActionPlanPasteModalOpen(false)}
                  className="p-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-rose-500/20 hover:text-rose-400 text-[var(--theme-text-secondary)] transition-colors cursor-pointer"
                  title="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Content Area */}
            <div className="p-5 overflow-y-auto space-y-4 flex-1 font-mono text-xs">
              <div className="flex items-center justify-between">
                <label className="text-[var(--theme-text-secondary)] font-bold flex items-center gap-2">
                  <span>Paste Action Plan Table Data (Excel / TSV / CSV):</span>
                </label>
                <button
                  type="button"
                  onClick={() => setActionPlanPasteText(RAW_SAMPLE_EK_ACTION_PLAN_TSV)}
                  className="px-2.5 py-1 rounded bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-sky-400 text-[11px] font-bold border border-[var(--theme-border)] transition-colors cursor-pointer"
                >
                  Load Sample EK Action Plan
                </button>
              </div>

              <textarea
                value={actionPlanPasteText}
                onChange={(e) => setActionPlanPasteText(e.target.value)}
                rows={7}
                placeholder="Paste Action Plan table cells here..."
                className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-sky-400 rounded-xl p-3 text-[var(--theme-text)] text-xs font-mono focus:outline-none resize-y placeholder:text-[var(--theme-text-secondary)]/60 shadow-inner"
              />

              {/* Live Preview of Parsed Action Plan */}
              {(() => {
                if (!actionPlanPasteText.trim()) return null;
                const parsedRecords = parseRawActionPlanText(actionPlanPasteText);
                if (parsedRecords.length === 0) {
                  return (
                    <div className="p-4 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)] text-[var(--theme-text-secondary)] text-center">
                      No Action Plan records recognized. Check formatting or column headers.
                    </div>
                  );
                }

                // Group by Inbound Flight for preview
                const firstInbound = parsedRecords[0]?.inboundFlight || 'EK0226';
                const connections = ECCOperationsService.generateConnectionRecordsFromActionPlans(parsedRecords as any);
                const totalPax = connections.reduce((sum, c) => sum + (c.paxCount || 0), 0);

                return (
                  <div className="space-y-3 pt-2">
                    <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--theme-card-secondary)] border border-sky-500/30">
                      <div className="flex items-center gap-3">
                        <span className="text-amber-500 font-black text-sm">{firstInbound}</span>
                        <span className="text-[var(--theme-text-secondary)]">|</span>
                        <span className="text-[var(--theme-text)] font-bold">Connections: {connections.length}</span>
                        <span className="text-[var(--theme-text-secondary)]">|</span>
                        <span className="text-cyan-500 font-bold">Total Pax: {totalPax}</span>
                      </div>
                      <span className="text-[10px] text-emerald-500 bg-emerald-500/15 px-2 py-0.5 rounded border border-emerald-500/30 font-bold">
                        ✓ PARSED SUCCESSFULLY
                      </span>
                    </div>

                    <div className="max-h-52 overflow-y-auto rounded-xl border border-[var(--theme-border)] bg-[var(--theme-table)]">
                      <table className="w-full text-left font-mono text-[11px]">
                        <thead className="bg-[var(--theme-toolbar)] text-[var(--theme-text-secondary)] uppercase text-[10px] sticky top-0">
                          <tr>
                            <th className="py-2 px-3">Inbound</th>
                            <th className="py-2 px-3">Outbound</th>
                            <th className="py-2 px-3">Destination</th>
                            {showGateField && <th className="py-2 px-3">Gate</th>}
                            <th className="py-2 px-3">Pax</th>
                            <th className="py-2 px-3">Conn Time</th>
                            <th className="py-2 px-3">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--theme-border)]">
                          {connections.map((c, i) => (
                            <tr key={i} className="hover:bg-[var(--theme-card)]/40">
                              <td className="py-1.5 px-3 font-bold text-amber-300">{c.inboundFlight}</td>
                              <td className="py-1.5 px-3 font-bold text-[var(--theme-text)]">{c.outboundFlight}</td>
                              <td className="py-1.5 px-3 text-cyan-300 font-bold">{c.destination}</td>
                              {showGateField && <td className="py-1.5 px-3 text-amber-400">{c.gate || '—'}</td>}
                              <td className="py-1.5 px-3 text-emerald-300">{c.paxCount} PAX</td>
                              <td className="py-1.5 px-3 text-[var(--theme-text)]">{c.connTime}</td>
                              <td className="py-1.5 px-3 text-emerald-400 font-bold">{c.statusText}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 bg-[var(--theme-toolbar)] border-t border-[var(--theme-border)] flex items-center justify-between flex-wrap gap-3 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await ECCOperationsService.clearActionPlansShared();
                      setActionPlanPasteText('');
                      setSaveToast(`✓ SAVED AND SYNCHRONIZED: Action Plan cleared (${res.actionPlanVersion}).`);
                    } catch {
                      setSaveToast('⚠️ ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED');
                    }
                    setTimeout(() => setSaveToast(null), 3500);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-rose-500/15 text-rose-500 text-xs font-bold transition-colors cursor-pointer border border-[var(--theme-border)] flex items-center gap-1.5"
                  title="Clear Action Plan Dataset, Connections, and Preview"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear Action Plan</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsActionPlanReplaceMode(true);
                    setActionPlanPasteText('');
                    setSaveToast('Replace mode active: paste new Action Plan to overwrite existing dataset.');
                    setTimeout(() => setSaveToast(null), 2500);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer border flex items-center gap-1.5 ${
                    isActionPlanReplaceMode
                      ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                      : 'bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-sky-300 border-[var(--theme-border)]'
                  }`}
                  title="Replace Action Plan with new paste"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{isActionPlanReplaceMode ? 'Replace Mode (Active)' : 'Replace Action Plan'}</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsActionPlanPasteModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] text-xs font-bold transition-colors cursor-pointer border border-[var(--theme-border)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!actionPlanPasteText.trim()}
                  onClick={async () => {
                    try {
                      const parsed = parseRawActionPlanText(actionPlanPasteText);
                      if (parsed.length > 0) {
                        const res = await ECCOperationsService.importActionPlanShared(parsed, flightsToScan, isActionPlanReplaceMode);
                        const firstInbound = normalizeFlightNumber(parsed[0].inboundFlight || 'EK0226');
                        setIsActionPlanPasteModalOpen(false);
                        setIsActionPlanReplaceMode(false);
                        setActionPlanPasteText('');
                        setSaveToast(`✓ SAVED AND SYNCHRONIZED (${res.actionPlanVersion}).`);
                        setTimeout(() => setSaveToast(null), 3500);
                        // Open Preview Modal with the newly imported connections
                        handleLoadFromActionPlan(firstInbound);
                      }
                    } catch (err: any) {
                      const msg = String(err?.message || '');
                      setSaveToast(
                        msg.includes('ACTION PLAN SAVE FAILED')
                          ? '⚠️ ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED'
                          : `⚠️ ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED (${msg})`
                      );
                      setTimeout(() => setSaveToast(null), 3500);
                    }
                  }}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 text-[var(--theme-on-accent)] font-black font-mono text-xs shadow-lg shadow-sky-500/20 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer border border-sky-300/80 flex items-center gap-2"
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>Parse & Preview Connections</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Action Plan Controlled Import & Preview Modal */}
      {isActionPlanPreviewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-[var(--theme-bg)]/80 backdrop-blur-md animate-in fade-in duration-200">
          <div data-placard-modal="true" className="placard-card-container max-w-5xl w-full bg-[var(--theme-modal)] border-2 border-amber-500/70 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="px-5 py-3.5 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/50 flex items-center justify-center text-amber-400 font-bold shadow-md">
                  <FileSpreadsheet className="w-5 h-5 text-amber-400" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-black font-mono text-[var(--theme-text)] tracking-widest uppercase">
                      Action Plan Connection Preview & Controlled Import
                    </h3>
                    <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 font-mono font-bold text-[10px]">
                      PASSENGER SOURCE OF TRUTH
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-[var(--theme-text-secondary)] mt-0.5">
                    Review and select specific passenger connections before inserting rows into Paging Placard.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsActionPlanPreviewOpen(false)}
                  className="p-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-rose-500/15 hover:text-rose-500 text-[var(--theme-text-secondary)] transition-colors cursor-pointer"
                  title="Close Preview Panel"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Inbound Flight Selector Bar & Quick Stats */}
            <div className="p-4 bg-[var(--theme-card-secondary)] border-b border-[var(--theme-border)] flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs font-mono font-bold text-amber-500 uppercase tracking-wider flex items-center gap-1.5">
                  Inbound Flight:
                </label>
                <div className="flex items-center gap-2">
                  <select
                    value={actionPlanPreviewInbound}
                    onChange={(e) => handleSwitchPreviewInbound(e.target.value)}
                    className="bg-[var(--theme-input)] border border-amber-500/60 focus:border-amber-400 text-[var(--theme-text)] font-mono font-bold text-xs rounded-lg px-3 py-1.5 outline-none shadow-inner"
                  >
                    {availableInboundOptions.map(({ inbound: ib, count }: { inbound: string; count: number }) => (
                      <option key={ib} value={ib}>
                        Inbound {ib} ({count} Conns)
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    value={actionPlanPreviewInbound}
                    onChange={(e) => handleSwitchPreviewInbound(e.target.value)}
                    placeholder="E.G. EK0226"
                    className="w-28 bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-amber-400 text-amber-500 font-mono font-bold text-xs rounded-lg px-2.5 py-1.5 uppercase outline-none shadow-inner"
                  />
                </div>

                <div className="px-3 py-1 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] text-[var(--theme-text-secondary)] font-mono text-xs font-bold flex items-center gap-2">
                  <span className="text-[var(--theme-text-secondary)] text-[10px] uppercase">Available Conns:</span>
                  <span className="text-amber-500 font-black">{actionPlanConnections.length}</span>
                </div>
              </div>

              {/* Import Mode Presets */}
              <div className="flex items-center gap-1.5 bg-[var(--theme-card)] p-1 rounded-xl border border-[var(--theme-border)]">
                <span className="text-[10px] font-mono text-[var(--theme-text-secondary)] font-bold px-2 uppercase select-none">
                  Import Presets:
                </span>
                {[
                  { id: 'ALL', label: 'All Connections' },
                  { id: 'TOP_4', label: 'Top 4' },
                  { id: 'TOP_8', label: 'Top 8' },
                  { id: 'MANUAL', label: 'Manual' },
                ].map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => {
                      const filtered = actionPlanConnections.filter((conn) => {
                        if (previewFilter === 'ALL') return true;
                        if (previewFilter === 'CONNECT') return conn.statusText?.toUpperCase() === 'CONNECT';
                        if (previewFilter === 'MISCONNECT') return conn.statusText?.toUpperCase() === 'MISCONNECT';
                        if (previewFilter === 'HEAVY LOAD') return (conn.remarks || '').toUpperCase().includes('HEAVY');
                        if (previewFilter === 'ITT Required') return conn.isIttEligible;
                        return true;
                      });
                      handleApplyPreset(mode.id as any, filtered);
                    }}
                    className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-bold transition-all cursor-pointer ${
                      importMode === mode.id
                        ? 'bg-amber-500 text-[var(--theme-on-warning)] shadow-md font-black'
                        : 'text-[var(--theme-text-secondary)] hover:bg-[var(--theme-card-secondary)] hover:text-[var(--theme-text)]'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Quick Status Filters */}
            <div className="px-4 py-2 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] flex items-center justify-between flex-wrap gap-2 text-xs font-mono shrink-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[var(--theme-text-secondary)] text-[11px] font-bold uppercase mr-1">
                  Filter List:
                </span>
                {[
                  { id: 'ALL', label: 'ALL', count: actionPlanConnections.length, color: 'text-[var(--theme-text)]' },
                  {
                    id: 'CONNECT',
                    label: 'CONNECT',
                    count: actionPlanConnections.filter((c) => c.statusText?.toUpperCase() === 'CONNECT').length,
                    color: 'text-emerald-500',
                  },
                  {
                    id: 'MISCONNECT',
                    label: 'MISCONNECT',
                    count: actionPlanConnections.filter((c) => c.statusText?.toUpperCase() === 'MISCONNECT').length,
                    color: 'text-rose-500',
                  },
                  {
                    id: 'HEAVY LOAD',
                    label: 'HEAVY LOAD',
                    count: actionPlanConnections.filter((c) => (c.remarks || '').toUpperCase().includes('HEAVY')).length,
                    color: 'text-amber-500',
                  },
                  {
                    id: 'ITT Required',
                    label: 'ITT Required',
                    count: actionPlanConnections.filter((c) => c.isIttEligible).length,
                    color: 'text-cyan-500',
                  },
                ].map((flt) => (
                  <button
                    key={flt.id}
                    type="button"
                    onClick={() => setPreviewFilter(flt.id as any)}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer border flex items-center gap-1.5 ${
                      previewFilter === flt.id
                        ? 'bg-[var(--theme-card-secondary)] border-amber-400 text-amber-500 shadow-sm'
                        : 'bg-[var(--theme-card)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                    }`}
                  >
                    <span className={flt.color}>{flt.label}</span>
                    <span className="px-1.5 py-0.2 rounded bg-[var(--theme-card)] text-[10px] text-[var(--theme-text-secondary)] font-black">
                      {flt.count}
                    </span>
                  </button>
                ))}
              </div>

              {/* Selection Summary Badge */}
              <div className="text-[11px] text-[var(--theme-text-secondary)]">
                <span className="text-[var(--theme-text-secondary)] font-bold">Selection:</span>{' '}
                <strong className="text-amber-400 font-black">{selectedConnectionIds.size}</strong> of{' '}
                {actionPlanConnections.length} connection(s) selected
              </div>
            </div>

            {/* Connection List Table */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 scrollbar-thin [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:bg-[var(--theme-bg)] [&::-webkit-scrollbar-thumb]:bg-slate-500">
              {(() => {
                const filtered = actionPlanConnections.filter((conn) => {
                  if (previewFilter === 'ALL') return true;
                  if (previewFilter === 'CONNECT') return conn.statusText?.toUpperCase() === 'CONNECT';
                  if (previewFilter === 'MISCONNECT') return conn.statusText?.toUpperCase() === 'MISCONNECT';
                  if (previewFilter === 'HEAVY LOAD') return (conn.remarks || '').toUpperCase().includes('HEAVY');
                  if (previewFilter === 'ITT Required') return conn.isIttEligible;
                  return true;
                });

                if (filtered.length === 0) {
                  return (
                    <div className="p-8 text-center font-mono text-xs text-[var(--theme-text-secondary)] bg-[var(--theme-card-secondary)] rounded-xl border border-[var(--theme-border)]">
                      No connections match the selected filter ({previewFilter}).
                    </div>
                  );
                }

                const allFilteredSelected =
                  filtered.length > 0 && filtered.every((c) => selectedConnectionIds.has(c.id));

                return (
                  <div className="border border-[var(--theme-border)] rounded-xl overflow-hidden bg-[var(--theme-table)]">
                    <table className="w-full text-left font-mono text-xs border-collapse">
                      <thead className="bg-[var(--theme-toolbar)] text-[var(--theme-text-secondary)] uppercase text-[10px] font-bold border-b border-[var(--theme-border)] sticky top-0 z-10">
                        <tr>
                          <th className="py-2.5 px-3 w-10 text-center">
                            <input
                              type="checkbox"
                              checked={allFilteredSelected}
                              onChange={(e) => {
                                const next = new Set(selectedConnectionIds);
                                if (e.target.checked) {
                                  filtered.forEach((c) => next.add(c.id));
                                } else {
                                  filtered.forEach((c) => next.delete(c.id));
                                }
                                setSelectedConnectionIds(next);
                                setImportMode('MANUAL');
                              }}
                              className="rounded border-[var(--theme-border)] bg-[var(--theme-card)] text-amber-500 focus:ring-amber-500 cursor-pointer"
                              title="Select/Deselect All Filtered Connections"
                            />
                          </th>
                          <th className="py-2.5 px-3">Outbound Flt</th>
                          <th className="py-2.5 px-3">Destination</th>
                          {showGateField && previewFilter !== 'MISCONNECT' && <th className="py-2.5 px-3">Gate</th>}
                          <th className="py-2.5 px-3">Pax Breakdown</th>
                          <th className="py-2.5 px-3 text-center">Conn Time</th>
                          <th className="py-2.5 px-3 text-center">Status</th>
                          <th className="py-2.5 px-3">Remarks / Badges</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--theme-border)]">
                        {filtered.map((conn) => {
                          const isSelected = selectedConnectionIds.has(conn.id);
                          const isHeavy = (conn.remarks || '').toUpperCase().includes('HEAVY');
                          const connMins = conn.connectionMinutes ?? 90;
                          const isTight = connMins < 60;

                          return (
                            <tr
                              key={conn.id}
                              onClick={() => {
                                const next = new Set(selectedConnectionIds);
                                if (next.has(conn.id)) {
                                  next.delete(conn.id);
                                } else {
                                  next.add(conn.id);
                                }
                                setSelectedConnectionIds(next);
                                setImportMode('MANUAL');
                              }}
                              className={`transition-colors cursor-pointer select-none ${
                                isSelected
                                  ? isHeavy
                                    ? 'bg-rose-500/15 hover:bg-rose-500/20 border-l-4 border-l-rose-500'
                                    : 'bg-amber-500/10 hover:bg-amber-500/15 border-l-4 border-l-amber-400'
                                  : 'hover:bg-[var(--theme-hover)] opacity-60'
                              }`}
                            >
                              <td className="py-2.5 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={(e) => {
                                    const next = new Set(selectedConnectionIds);
                                    if (e.target.checked) {
                                      next.add(conn.id);
                                    } else {
                                      next.delete(conn.id);
                                    }
                                    setSelectedConnectionIds(next);
                                    setImportMode('MANUAL');
                                  }}
                                  className="rounded border-[var(--theme-border)] bg-[var(--theme-card)] text-amber-500 focus:ring-amber-500 cursor-pointer"
                                />
                              </td>
                              <td className="py-2.5 px-3 font-bold text-[var(--theme-text)] font-mono text-sm">
                                {conn.outboundFlight}
                              </td>
                              <td className="py-2.5 px-3">
                                <span className="font-black text-cyan-300 mr-2 text-sm">
                                  {conn.destination}
                                </span>
                                {(() => {
                                  const dCode = conn.destination || "";
                                  const dName = conn.destinationName || DestinationLookupService.lookupSingleSector(dCode);
                                  if (dName && dName.toUpperCase() !== dCode.toUpperCase() && dName !== "Destination Not Available") {
                                    return (
                                      <span className="text-[var(--theme-text-secondary)] font-medium">
                                        {dName}
                                      </span>
                                    );
                                  }
                                  return null;
                                })()}
                              </td>
                              {showGateField && previewFilter !== 'MISCONNECT' && (
                                <td className="py-2.5 px-3 font-bold text-amber-300">
                                  {conn.gate || 'Unassigned'}
                                </td>
                              )}
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {conn.classF > 0 && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold border border-amber-500/40">
                                      F{conn.classF}
                                    </span>
                                  )}
                                  {conn.classJ > 0 && (
                                    <span className="px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 text-[10px] font-bold border border-purple-500/40">
                                      J{conn.classJ}
                                    </span>
                                  )}
                                  {conn.classW > 0 && (
                                    <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 text-[10px] font-bold border border-blue-500/40">
                                      W{conn.classW}
                                    </span>
                                  )}
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold border border-emerald-500/40">
                                    Y{conn.classY || conn.paxCount}
                                  </span>
                                  <span className="text-[var(--theme-text-secondary)] font-bold text-[10px]">
                                    (Total: {conn.paxCount})
                                  </span>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <span
                                  className={`px-2 py-0.5 rounded font-black font-mono text-xs border ${
                                    isTight
                                      ? 'bg-rose-500/25 text-rose-300 border-rose-500/50'
                                      : 'bg-[var(--theme-card-secondary)] text-[var(--theme-text)] border-[var(--theme-border)]'
                                  }`}
                                >
                                  {conn.connTime || '01:20'}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <span
                                  className={`px-2 py-0.5 rounded font-black text-[10px] uppercase border ${
                                    conn.statusText?.toUpperCase() === 'MISCONNECT'
                                      ? 'bg-rose-600 text-[var(--theme-on-accent)] border-rose-400'
                                      : 'bg-emerald-500/20 text-emerald-500 border-emerald-500/50'
                                  }`}
                                >
                                  {conn.statusText || 'CONNECT'}
                                </span>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {isHeavy && (
                                    <span className="px-2 py-0.5 rounded bg-rose-500 text-[var(--theme-on-accent)] font-black text-[10px] shadow-sm animate-pulse">
                                      HEAVY LOAD
                                    </span>
                                  )}
                                  {conn.isIttEligible && (
                                    <span className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-500 font-bold text-[10px] border border-cyan-500/40">
                                      ITT Required
                                    </span>
                                  )}
                                  {conn.isEscortEligible && (
                                    <span className="px-2 py-0.5 rounded bg-purple-500/20 text-purple-500 font-bold text-[10px] border border-purple-500/40">
                                      Escort
                                    </span>
                                  )}
                                  {!isHeavy && !conn.isIttEligible && !conn.isEscortEligible && (
                                    <span className="text-[var(--theme-text-secondary)] text-[10px]">Standard</span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })()}
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 bg-[var(--theme-toolbar)] border-t border-[var(--theme-border)] flex items-center justify-between flex-wrap gap-3 shrink-0">
              <div className="flex items-center gap-3 text-xs font-mono">
                <span className="text-[var(--theme-text-secondary)]">Total Selected Passengers:</span>
                <strong className="text-amber-400 font-black text-sm bg-[var(--theme-card-secondary)] px-2.5 py-0.5 rounded border border-[var(--theme-border)]">
                  {actionPlanConnections
                    .filter((c) => selectedConnectionIds.has(c.id))
                    .reduce((sum, c) => sum + (c.paxCount || 0), 0)}{' '}
                  PAX
                </strong>
                <span className="text-[var(--theme-text-secondary)]">|</span>
                <span className="text-[var(--theme-text-secondary)]">
                  <strong className="text-[var(--theme-text)]">{selectedConnectionIds.size}</strong> connection(s) will be
                  inserted into Placard rows.
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsActionPlanPreviewOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] text-xs font-mono font-bold transition-colors cursor-pointer border border-[var(--theme-border)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={selectedConnectionIds.size === 0}
                  onClick={handleConfirmActionPlanImport}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-[var(--theme-on-warning)] font-black font-mono text-xs shadow-lg shadow-amber-500/20 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer border border-amber-300/80 flex items-center gap-2"
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>Insert Selected Connections ({selectedConnectionIds.size}) into Paging Placard</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
