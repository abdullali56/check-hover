import React, { useEffect, useMemo, useState } from 'react';
import { DepartureConcourse, DxbRawFlight, ShiftType } from '../types/flight';
import { compareFlightCountdown, getActualDepartureTime, getCountdownTierStyle, getFlightAfterShiftStatus, getFlightCountdown, getGateDisplay, getScheduledDepartureTime, getTerminalDisplay, parseDxbFlightDateTime, formatCustomCountdown, filterCompletedFlights, formatFlightStatusDisplay, getFlightGateConflict, cleanGateOrStand, sortFlightsByCountdown, formatFlightNumber, isCancelledFlight, getCancelledTime, isFlightOutsideSelectedShift } from '../utils/flightUtils';
import { resolveDepartureMapping } from '../utils/standGateMapping';
import { StandGateStore, useStandGateStore } from '../utils/standGateStore';
import { EmptyOrUnavailable } from './EmptyOrUnavailable';
import { FlightDetailsModal } from './FlightDetailsModal';
import { PlaneTakeoff, ArrowUpDown, ChevronDown, MapPin, Edit3, PlusCircle, ExternalLink, Clock, Building2, AlertTriangle, Filter, Radio, Sparkles, Table, ArrowRight, Check, X, RotateCcw, CheckSquare, Square } from 'lucide-react';
import { getFlightPlacardHistory, validateShowHistoryAgainstMasterRecord } from '../utils/placardHistoryUtils';
import { SavedPlacardModal } from './placard/SavedPlacardModal';
import { SavedArrangement } from '../types/placard';
import { setPlacardPrefillArrangement, usePlacardBuilderSelection, useActivePlacardState } from '../utils/liveFlightsStore';
import { DestinationLookupService } from '../services/DestinationLookupService';
import { GateSynchronizationService } from '../services/GateSynchronizationService';
import { FlightRoutingService } from '../services/FlightRoutingService';
import { useFloatingWorkspace } from './floating/FloatingWindowManager';
import { PAGING_PLACARD_TOOL_ID } from './floating/ToolRegistry';
import { MobileFontScaleControl } from './MobileFontScaleControl';
import { useMobileFontScale } from '../utils/useMobileFontScale';
import { useDXBTheme } from '../utils/themeSystem';
import { useIssueStore } from '../utils/issueStore';
import { AoccFilterGrid } from './AoccFilterGrid';

interface DeparturesPanelProps {
  flights: DxbRawFlight[];
  allFlights?: DxbRawFlight[];
  feedUnavailable?: boolean;
  onRetry?: () => void;
  hideDeparted?: boolean;
  onToggleHideDeparted?: () => void;
  onQuickMap?: (stand?: string, gate?: string, direction?: 'Arrival' | 'Departure', flightNumber?: string) => void;
  isAoccOverview?: boolean;
  shiftFilter?: ShiftType;
  isGlobalSearchActive?: boolean;
}

const DEPARTURE_CONCOURSES: DepartureConcourse[] = ['A', 'B', 'C', 'D', 'Terminal 2'];
export const AOCC_DEPARTURE_CONCOURSE_GRID_ORDER: DepartureConcourse[] = ['A', 'B', 'C', 'D', 'Terminal 2'];

export function concourseLabel(conc: DepartureConcourse): string {
  if (conc === 'Terminal 2') return 'Concourse F';
  return `Concourse ${conc}`;
}

function concourseTerminalHelp(conc: DepartureConcourse): string {
  if (conc === 'D') return ' (Terminal 1)';
  if (conc === 'Terminal 2') return ' (Terminal 2)';
  return '';
}

const DeparturesPanelComponent: React.FC<DeparturesPanelProps> = ({
  flights,
  allFlights,
  feedUnavailable,
  onRetry,
  hideDeparted,
  onToggleHideDeparted,
  onQuickMap,
  isAoccOverview = false,
  shiftFilter = 'CURRENT',
  isGlobalSearchActive = false,
}) => {
  const store = useStandGateStore();
  const showAutoPlacardWidget = isAoccOverview
    ? (store.operationalSettings.showAutoPlacardInAocc ?? false)
    : true;
  const { openTool } = useFloatingWorkspace();
  const [displayCount, setDisplayCount] = useState<number>(isAoccOverview ? 25 : 100);
  const [overviewFiltersOpen, setOverviewFiltersOpen] = useState<boolean>(()=>{ try { return localStorage.getItem('dxb_aocc_dep_filters_open')==='1'; } catch { return false; } });
  const toggleOverviewFilters = () => setOverviewFiltersOpen((v)=>{ const n=!v; try { localStorage.setItem('dxb_aocc_dep_filters_open', n?'1':'0'); } catch {} return n; });
  const [sortField, setSortField] = useState<'countdown' | 'time' | 'flight' | 'status' | 'concourse'>('countdown');
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  useDXBTheme();
  const reportIssue = useIssueStore((state) => state.reportIssue);
  const [, setRoutingRevision] = useState<number>(0);

  useEffect(() => FlightRoutingService.subscribe(() => setRoutingRevision((v) => v + 1)), []);
  
  useEffect(() => {
    if (flights.length === 0) {
      reportIssue({
        category: 'Performance',
        severity: 'LOW',
        module: 'Departures Feed',
        component: 'DeparturesPanel',
        description: 'No active departures found in the feed.',
        recommendedFix: 'Check AODB data feed connectivity.',
      });
    }
  }, [flights.length, reportIssue]);

  const [selectedConcourses, setSelectedConcourses] = useState<DepartureConcourse[]>([]);
  const [showLoadedOnly, setShowLoadedOnly] = useState<boolean>(false);
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);

  const toggleStatus = (status: string) => {
    setSelectedStatuses((prev) =>
      prev.some((s) => s.toLowerCase() === status.toLowerCase())
        ? prev.filter((s) => s.toLowerCase() !== status.toLowerCase())
        : [...prev, status]
    );
  };

  const handleSelectAllStatuses = () => {
    setSelectedStatuses([]);
  };

  const activeStatusLabel = selectedStatuses.length === 0 ? 'ALL' : selectedStatuses.join(' + ');

  const toggleConcourse = (conc: DepartureConcourse) => {
    setShowLoadedOnly(false);
    setSelectedConcourses((prev) =>
      prev.includes(conc) ? prev.filter((c) => c !== conc) : [...prev, conc]
    );
  };

  const handleSelectAllConcourses = () => {
    setShowLoadedOnly(false);
    setSelectedConcourses([]);
  };

  const activeConcourseLabel = showLoadedOnly
    ? 'Loaded'
    : selectedConcourses.length === 0
    ? 'ALL'
    : selectedConcourses.map((c) => concourseLabel(c)).join(' + ');
  const [selectedFlight, setSelectedFlight] = useState<DxbRawFlight | null>(null);
  const [previewModalArrangement, setPreviewModalArrangement] = useState<SavedArrangement | null>(null);
  const [now, setNow] = useState<number>(Date.now());
  const [expandedFlights, setExpandedFlights] = useState<Record<string, boolean>>({});
  const { selectedDepartures, toggleDeparture } = usePlacardBuilderSelection();
  const [activePlacardState, updateActivePlacardState] = useActivePlacardState();
  const [fontScale] = useMobileFontScale();

  // User-persisted Auto Placard slot font size control: A- (sm), A (md - default), A+ (lg)
  const [slotFontSize, setSlotFontSize] = useState<'sm' | 'md' | 'lg'>(() => {
    try {
      const saved = localStorage.getItem('dxb_auto_placard_slot_font_size');
      if (saved === 'sm' || saved === 'md' || saved === 'lg') return saved;
    } catch {}
    return 'md';
  });

  const handleSetSlotFontSize = (size: 'sm' | 'md' | 'lg') => {
    setSlotFontSize(size);
    try {
      localStorage.setItem('dxb_auto_placard_slot_font_size', size);
    } catch {}
  };

  const getAddedSlotIndices = (flight: DxbRawFlight): number[] => {
    const rawFlt = (flight.flightNumber || '').trim().toUpperCase();
    const fAir = (flight.airlineCode_iata || (rawFlt.startsWith('FZ') ? 'FZ' : 'EK')).toUpperCase();
    const fNum = rawFlt.replace(/^[A-Z\s]+/i, '').trim();
    const isArrival = flight.arrivalDepartureFlag === 'A' || flight.aviation === 'arrival';
    const resolvedRouting = !isArrival ? FlightRoutingService.resolveFlightRecord(flight) : null;
    const fDest = (
      (resolvedRouting && resolvedRouting.canonicalRouting && resolvedRouting.canonicalRouting !== '____'
        ? resolvedRouting.canonicalRouting
        : '') ||
      flight.destination_iata ||
      flight.origin_iata ||
      ''
    ).toUpperCase();
    const fGate = DestinationLookupService.normalizeGate(flight.gateNumber || '');

    const addedSlots: number[] = [];
    const flightEntries = Array.isArray(activePlacardState?.flights) ? activePlacardState.flights : [];
    flightEntries.forEach((entry, idx) => {
      if (!entry) return;
      const entryRaw = (entry.flightNumber || '').trim().toUpperCase();
      const entryAir = (entry.airlineCode || 'EK').toUpperCase();
      const entryNum = entryRaw.replace(/^[A-Z\s]+/i, '').trim();
      const entryDest = (entry.destinationCode || '').toUpperCase();
      const entryGate = DestinationLookupService.normalizeGate(entry.gate || '');

      if (fNum && entryNum && fNum === entryNum && (!entryAir || entryAir === fAir)) {
        addedSlots.push(idx);
        return;
      }

      if (fDest && entryDest && fDest === entryDest && fGate && entryGate && fGate === entryGate) {
        addedSlots.push(idx);
        return;
      }
    });

    return addedSlots;
  };

  const handleApplyFlightToSlot = (flight: DxbRawFlight, slotIndex: number) => {
    const airline = (flight.airlineCode_iata || (flight.flightNumber?.toUpperCase().startsWith('FZ') ? 'FZ' : 'EK')).toUpperCase();
    let fltNum = (flight.flightNumber || '').trim().toUpperCase();
    if (fltNum.startsWith(airline)) {
      fltNum = fltNum.slice(airline.length).trim();
    }
    const isArrival = flight.arrivalDepartureFlag === 'A' || flight.aviation === 'arrival';
    const resolvedRouting = !isArrival ? FlightRoutingService.resolveFlightRecord(flight) : null;
    const rawDestCode = (flight.destination_iata || flight.origin_iata || '').toUpperCase();
    const destCode =
      resolvedRouting && resolvedRouting.canonicalRouting && resolvedRouting.canonicalRouting !== '____'
        ? resolvedRouting.canonicalRouting
        : rawDestCode;
    const lookupResult = DestinationLookupService.lookup(rawDestCode);
    const resolvedDest =
      resolvedRouting &&
      resolvedRouting.fullDestinationDisplay &&
      resolvedRouting.fullDestinationDisplay !== 'Destination Not Available'
        ? resolvedRouting.fullDestinationDisplay
        : lookupResult && lookupResult !== 'Destination Not Available'
        ? lookupResult
        : (flight.destinationName || flight.originName || destCode).toUpperCase();
    const gate = DestinationLookupService.normalizeGate(flight.gateNumber || '');

    // Concourse Memory: resolve source concourse when loaded
    const mapping = resolveDepartureMapping(flight.gateNumber, flight.aircraftParkingPosition);
    let sourceConc = mapping.departureConcourse;
    if (!sourceConc && flight.gateNumber) {
      const g = flight.gateNumber.trim().toUpperCase();
      if (g.startsWith('A')) sourceConc = 'A';
      else if (g.startsWith('B')) sourceConc = 'B';
      else if (g.startsWith('C')) sourceConc = 'C';
      else if (g.startsWith('D')) sourceConc = 'D';
      else if (g.startsWith('F')) sourceConc = 'Terminal 2';
    }

    const updatedFlights = [...(activePlacardState.flights || [])];
    while (updatedFlights.length <= slotIndex) {
      updatedFlights.push({
        airlineCode: 'EK',
        flightNumber: '',
        destinationCode: '',
        fullDestination: '',
        gate: '',
        passengerInfo: '',
      });
    }

    const currentEntry = updatedFlights[slotIndex];
    const sNum = (currentEntry?.flightNumber || '').replace(/^[A-Z\s]+/i, '').trim();
    const fNumClean = fltNum.replace(/^[A-Z\s]+/i, '').trim();
    const isAlreadyLoadedHere =
      currentEntry &&
      ((sNum && fNumClean && sNum === fNumClean) ||
        (currentEntry.destinationCode === destCode && currentEntry.gate === gate));

    if (isAlreadyLoadedHere) {
      updatedFlights[slotIndex] = {
        airlineCode: 'EK',
        flightNumber: '',
        destinationCode: '',
        fullDestination: '',
        gate: '',
        passengerInfo: '',
        sourceConcourse: undefined,
      };
    } else {
      const stand = flight.aircraftParkingPosition || '';
      const status = flight.flightStatus || 'Scheduled';
      const rawTime = flight.estimatedOffBlockTime || flight.scheduledoffblockTime || '';
      const etd = rawTime && rawTime.includes('T') ? rawTime.substring(11, 16) : '';
      const recordId = flight.aodbUniqueField || `FEED_${fNumClean || fltNum}`;

      if (currentEntry?.gate && currentEntry.gate !== gate) {
          GateSynchronizationService.logRecordConflict({
              type: 'Record Source Conflict',
              flightNumber: `${airline}${fNumClean || fltNum}`,
              activeFeedGate: gate,
              selectedGate: currentEntry.gate,
              activeFeedRecordId: recordId,
              selectedRecordSource: 'Previous Placard Entry',
              expectedSource: 'Active Departures Feed',
              actionTaken: 'Gate Capture Failed - Using Feed Gate',
          });
      }
      GateSynchronizationService.logFlightLoadedWithoutGate(`${airline}${fNumClean || fltNum}`);

      updatedFlights[slotIndex] = {
        airlineCode: airline,
        flightNumber: fNumClean || fltNum,
        destinationCode: destCode,
        fullDestination: resolvedDest,
        gate: gate,
        stand: stand,
        etd: etd,
        recordId: recordId,
        passengerInfo: currentEntry?.passengerInfo || '',
        sourceConcourse: sourceConc || undefined,
      };
    }

    updateActivePlacardState({
      ...activePlacardState,
      flights: updatedFlights,
    });
  };

  // Explicit slot reset / remove flight
  const handleRemoveSlot = (slotIdx: number, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const updatedFlights = [...(activePlacardState.flights || [])];
    if (updatedFlights[slotIdx]) {
      updatedFlights[slotIdx] = {
        airlineCode: 'EK',
        flightNumber: '',
        destinationCode: '',
        fullDestination: '',
        gate: '',
        passengerInfo: '',
        sourceConcourse: undefined,
      };
      updateActivePlacardState({
        ...activePlacardState,
        flights: updatedFlights,
      });
    }
  };

  // Explicit clear all slots
  const handleClearAllSlots = () => {
    const updatedFlights = (activePlacardState.flights || []).map((f, i) =>
      i < 8
        ? {
            airlineCode: 'EK',
            flightNumber: '',
            destinationCode: '',
            fullDestination: '',
            gate: '',
            passengerInfo: '',
            sourceConcourse: undefined,
          }
        : f
    );
    updateActivePlacardState({
      ...activePlacardState,
      flights: updatedFlights,
    });
  };

  // Concourse Counter: loaded flights belonging to each concourse for FLT1-FLT8
  const loadedConcourseCounts = useMemo(() => {
    const counts: Record<string, number> = { A: 0, B: 0, C: 0, D: 0, 'Terminal 2': 0 };
    const flightEntries = Array.isArray(activePlacardState?.flights) ? activePlacardState.flights.slice(0, 8) : [];
    flightEntries.forEach((entry) => {
      if (!entry || (!entry.flightNumber && !entry.destinationCode)) return;
      const conc = entry.sourceConcourse || (entry.gate ? (entry.gate.toUpperCase().startsWith('A') ? 'A' : entry.gate.toUpperCase().startsWith('B') ? 'B' : entry.gate.toUpperCase().startsWith('C') ? 'C' : entry.gate.toUpperCase().startsWith('D') ? 'D' : entry.gate.toUpperCase().startsWith('F') ? 'Terminal 2' : undefined) : undefined);
      if (conc && counts[conc] !== undefined) {
        counts[conc]++;
      }
    });
    return counts;
  }, [activePlacardState.flights]);

  const totalLoadedCount = useMemo(() => {
    const flightEntries = Array.isArray(activePlacardState?.flights) ? activePlacardState.flights.slice(0, 8) : [];
    return flightEntries.filter((entry) => Boolean(entry?.flightNumber || entry?.destinationCode)).length;
  }, [activePlacardState.flights]);

  const totalAddedCount = useMemo(() => {
    return flights.filter((f) => getAddedSlotIndices(f).length > 0).length;
  }, [flights, activePlacardState.flights]);

  // Periodically refresh countdown every 30 seconds
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  // Apply hide completed & overdue filtering (default +10m threshold) if hideDeparted is enabled
  const autoHideThreshold = store.operationalSettings.autoHideThresholdMinutes ?? 10;
  const activeFlights = useMemo(() => {
    if (isGlobalSearchActive) return flights;
    return hideDeparted
      ? filterCompletedFlights(flights, true, autoHideThreshold, now)
      : flights;
  }, [flights, hideDeparted, autoHideThreshold, now, isGlobalSearchActive]);

  // Dynamic available statuses from active departures
  const availableStatuses = useMemo(() => {
    const set = new Set<string>();
    activeFlights.forEach((f) => {
      const displayStatus = formatFlightStatusDisplay(f);
      if (displayStatus) {
        if (displayStatus.startsWith('D +') || displayStatus.toLowerCase().includes('delayed')) {
          set.add('Delayed');
        } else {
          set.add(displayStatus);
        }
      }
    });
    return Array.from(set).filter((s) => s.trim().length > 0).sort();
  }, [activeFlights]);

  // Live flight counts per Flight Status
  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: activeFlights.length };
    activeFlights.forEach((f) => {
      const displayStatus = formatFlightStatusDisplay(f);
      const statusKey = (displayStatus.startsWith('D +') || displayStatus.toLowerCase().includes('delayed')) ? 'Delayed' : displayStatus;
      counts[statusKey] = (counts[statusKey] || 0) + 1;
    });
    return counts;
  }, [activeFlights]);

  // Live flight counts per Concourse (strictly by Gate, not by stand)
  const concourseCounts = useMemo(() => {
    const counts: Record<DepartureConcourse, number> = { A: 0, B: 0, C: 0, D: 0, 'Terminal 2': 0 };
    activeFlights.forEach((f) => {
      const mapping = resolveDepartureMapping(f.gateNumber, f.aircraftParkingPosition);
      if (mapping.departureConcourse && counts[mapping.departureConcourse] !== undefined) {
        counts[mapping.departureConcourse]++;
      }
    });
    return counts;
  }, [activeFlights]);

  // Filter by Concourse (A, B, C) strictly by Gate, and Flight Status, or Show Loaded Only
  const filteredFlights = useMemo(() => {
    if (isGlobalSearchActive) return activeFlights;
    if (showLoadedOnly) {
      return flights.filter((f) => getAddedSlotIndices(f).length > 0);
    }
    return activeFlights.filter((f) => {
      if (selectedConcourses.length > 0) {
        const mapping = resolveDepartureMapping(f.gateNumber, f.aircraftParkingPosition);
        if (!mapping.departureConcourse || !selectedConcourses.includes(mapping.departureConcourse)) {
          return false;
        }
      }
      if (selectedStatuses.length > 0) {
        const displayStatus = formatFlightStatusDisplay(f);
        const isDelayed = displayStatus.startsWith('D +') || displayStatus.toLowerCase().includes('delayed');
        const matchesAnyStatus = selectedStatuses.some((status) => {
          const normalized = status.toLowerCase();
          if (normalized === 'delayed') {
            return isDelayed;
          }
          return displayStatus.toLowerCase() === normalized;
        });
        if (!matchesAnyStatus) return false;
      }
      return true;
    });
  }, [flights, activeFlights, showLoadedOnly, selectedConcourses, selectedStatuses, activePlacardState.flights, isGlobalSearchActive]);

  // Sort departures accurately - default by less countdown on top
  const sortedFlights = useMemo(() => {
    if (sortField === 'countdown' && sortAsc) {
      return sortFlightsByCountdown(filteredFlights, now);
    }
    return [...filteredFlights].sort((a, b) => {
      if (sortField === 'countdown') {
        const cmp = compareFlightCountdown(a, b, now);
        return sortAsc ? cmp : -cmp;
      }
      if (sortField === 'time') {
        const timeA = parseDxbFlightDateTime(a.scheduledoffblockTime)?.getTime() || 0;
        const timeB = parseDxbFlightDateTime(b.scheduledoffblockTime)?.getTime() || 0;
        return sortAsc ? timeA - timeB : timeB - timeA;
      }
      if (sortField === 'flight') {
        const fA = a.flightNumber || '';
        const fB = b.flightNumber || '';
        return sortAsc ? fA.localeCompare(fB) : fB.localeCompare(fA);
      }
      if (sortField === 'status') {
        const sA = a.flightStatus || '';
        const sB = b.flightStatus || '';
        return sortAsc ? sA.localeCompare(sB) : sB.localeCompare(sA);
      }
      if (sortField === 'concourse') {
        const cA = resolveDepartureMapping(a.gateNumber, a.aircraftParkingPosition).departureConcourse || 'Z';
        const cB = resolveDepartureMapping(b.gateNumber, b.aircraftParkingPosition).departureConcourse || 'Z';
        return sortAsc ? cA.localeCompare(cB) : cB.localeCompare(cA);
      }
      return 0;
    });
  }, [filteredFlights, sortField, sortAsc, now]);

  if (feedUnavailable) {
    return <EmptyOrUnavailable mode="unavailable" onRetry={onRetry} />;
  }

  const visibleFlights = sortedFlights.slice(0, displayCount);

  const toggleSort = (field: 'countdown' | 'time' | 'flight' | 'status' | 'concourse') => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  const getStatusStyle = (status?: string) => {
    const s = (status || '').toLowerCase();
    if (s.includes('departed')) {
      return 'text-emerald-500 font-semibold bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/30';
    }
    if (s.includes('final call')) {
      return 'text-rose-500 font-bold animate-pulse bg-rose-500/10 px-2 py-0.5 rounded border border-rose-500/30';
    }
    if (s.includes('gate open') || s.includes('boarding')) {
      return 'text-amber-500 font-bold bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/30';
    }
    if (s.includes('delayed') || s.includes('delay') || s.includes('+') || s.includes('d +')) {
      return 'text-amber-500 font-black tracking-wide bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/30';
    }
    if (s.includes('cancelled')) {
      return 'text-rose-500 font-semibold line-through bg-rose-500/10 px-2 py-0.5 rounded border border-rose-500/30';
    }
    if (s.includes('gate closed')) {
      return 'text-[var(--theme-text-secondary)] font-medium bg-[var(--theme-badge-bg)] px-2 py-0.5 rounded border border-[var(--theme-border)]';
    }
    return 'text-sky-500 font-medium bg-sky-500/10 px-2 py-0.5 rounded border border-sky-500/30';
  };

  return (
    <div
      data-design-id="departures-live-feed"
      data-design-name="Departures Feed"
      data-design-type="Card"
      data-design-path="DXB OPS → Departures Module → Departures Feed"
      className="flight-card-container bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)] shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out overflow-hidden flex flex-col h-full w-full max-w-full min-w-0"
    >
      {/* Panel Header */}
      <div className="px-3 py-2.5 sm:px-6 sm:py-3.5 border-b border-[var(--theme-border)] bg-[var(--theme-header-bg)] flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-md bg-blue-500/10 border border-blue-500/30 flex items-center justify-center text-blue-500">
              <PlaneTakeoff className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-bold tracking-tight font-sans text-[var(--theme-text)]">
                  Departures Live Feed
                </h2>
                <MobileFontScaleControl />
              </div>
            </div>
          </div>

          {/* Header Actions */}
          <div className="flex items-center gap-3">
            {onToggleHideDeparted && (
              <button
                onClick={onToggleHideDeparted}
                className={`px-2 py-0.5 text-xs font-semibold rounded border transition-colors whitespace-nowrap ${
                  hideDeparted
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-500 font-bold'
                    : 'bg-[var(--theme-toolbar)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                }`}
              >
                {hideDeparted ? 'Departed Hidden' : 'Hide Departed'}
              </button>
            )}
            <div className="text-xs font-mono text-[var(--theme-text-secondary)]">
              Showing {Math.min(visibleFlights.length, filteredFlights.length)} of {filteredFlights.length}
            </div>
          </div>
        </div>

        {/* AUTO PLACARD MODULE WIDGET (Hidden in AOCC Overview by default, and hidden on Mobile View) */}
        {showAutoPlacardWidget && (
          <div className="flight-card-container hidden sm:block rounded-xl p-3 sm:p-4 border shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out flex flex-col gap-3 my-1 bg-[var(--theme-card-secondary)] border-[var(--theme-border)]">
            {/* Header row */}
            <div className="flex items-center justify-between flex-wrap gap-2.5">
              <div className="flex items-center gap-3 flex-wrap">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-md flex items-center justify-center bg-amber-500/15 border border-amber-500/30 text-amber-500">
                    <Sparkles className="w-3.5 h-3.5" />
                  </div>
                  <h3 className="text-xs font-black font-mono tracking-wider uppercase text-[var(--theme-text)]">
                    AUTO PLACARD
                  </h3>
                </div>

                {/* Font Size Control: A-   A   A+ */}
                <div className="flex items-center p-0.5 rounded-lg border shadow-inner bg-[var(--theme-surface)] border-[var(--theme-border)]">
                  <button
                    type="button"
                    onClick={() => handleSetSlotFontSize('sm')}
                    className={`px-2 py-0.5 text-[10px] font-mono font-bold rounded transition-all cursor-pointer ${
                      slotFontSize === 'sm'
                        ? 'bg-amber-400 text-[var(--theme-on-warning)] font-black shadow-sm'
                        : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                    }`}
                    title="A- (Small Font Size)"
                  >
                    A-
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetSlotFontSize('md')}
                    className={`px-2 py-0.5 text-[11px] font-mono font-bold rounded transition-all cursor-pointer ${
                      slotFontSize === 'md'
                        ? 'bg-amber-400 text-[var(--theme-on-warning)] font-black shadow-sm'
                        : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                    }`}
                    title="A (Medium Font Size - Default)"
                  >
                    A
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetSlotFontSize('lg')}
                    className={`px-2 py-0.5 text-xs font-mono font-bold rounded transition-all cursor-pointer ${
                      slotFontSize === 'lg'
                        ? 'bg-amber-400 text-[var(--theme-on-warning)] font-black shadow-sm'
                        : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                    }`}
                    title="A+ (Large Font Size)"
                  >
                    A+
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2.5 flex-wrap">
                {/* Inbound Flight Quick Input */}
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono font-bold uppercase tracking-wider shrink-0 text-amber-500">
                    Inbound Flt (I/B):
                  </span>
                  <input
                    type="text"
                    value={activePlacardState.inboundFlight || ''}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      updateActivePlacardState({
                        ...activePlacardState,
                        inboundFlight: val,
                      });
                    }}
                    placeholder="184"
                    className="w-28 bg-[#FFFF00] text-neutral-950 font-black font-mono text-xs px-2.5 py-1 rounded focus:outline-none shadow-sm uppercase tracking-wider placeholder-neutral-600"
                    title="Inbound flight number"
                  />
                </div>

                {/* Clear Slots Button */}
                {totalLoadedCount > 0 && (
                  <button
                    type="button"
                    onClick={handleClearAllSlots}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[10px] font-mono font-bold transition-all cursor-pointer bg-[var(--theme-card)] hover:bg-rose-500/10 border-[var(--theme-border)] hover:border-rose-500/40 text-[var(--theme-text-secondary)] hover:text-rose-500"
                    title="Clear all 8 slots"
                  >
                    <RotateCcw className="w-3 h-3 text-rose-500" />
                    <span>Clear Slots</span>
                  </button>
                )}

                {/* Edit in Destination Placard Button */}
                <button
                  type="button"
                  onClick={() => openTool(PAGING_PLACARD_TOOL_ID)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] font-mono font-black text-xs transition-all shadow-md cursor-pointer"
                  title="Open Destination Placard to edit or print"
                >
                  <Table className="w-3.5 h-3.5" />
                  <span>Edit in Destination Placard</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>

                {/* Added To Placard Counter */}
                <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold px-2.5 py-1 rounded-lg border text-emerald-500 bg-emerald-500/10 border-emerald-500/30">
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Added To Placard:</span>
                  <span className="text-emerald-500 font-extrabold">{totalLoadedCount}</span>
                </div>
              </div>
            </div>

            {/* Slots 1 to 8 Cards Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 pt-1 border-t border-[var(--theme-border)]">
              {[0, 1, 2, 3, 4, 5, 6, 7].map((slotIdx) => {
                const entry = activePlacardState.flights[slotIdx];
                const hasData = Boolean(entry?.flightNumber || entry?.destinationCode);
                const slotNum = slotIdx + 1;

                const slotStyles = [
                  { border: 'border-amber-500/40', text: 'text-amber-500', bg: 'bg-amber-500/10' },
                  { border: 'border-blue-500/40', text: 'text-blue-500', bg: 'bg-blue-500/10' },
                  { border: 'border-purple-500/40', text: 'text-purple-500', bg: 'bg-purple-500/10' },
                  { border: 'border-emerald-500/40', text: 'text-emerald-500', bg: 'bg-emerald-500/10' },
                  { border: 'border-indigo-500/40', text: 'text-indigo-500', bg: 'bg-indigo-500/10' },
                  { border: 'border-rose-500/40', text: 'text-rose-500', bg: 'bg-rose-500/10' },
                  { border: 'border-teal-500/40', text: 'text-teal-500', bg: 'bg-teal-500/10' },
                  { border: 'border-cyan-500/40', text: 'text-cyan-500', bg: 'bg-cyan-500/10' },
                ][slotIdx];

                const sourceConc = entry?.sourceConcourse || (entry?.gate ? (entry.gate.toUpperCase().startsWith('A') ? 'A' : entry.gate.toUpperCase().startsWith('B') ? 'B' : entry.gate.toUpperCase().startsWith('C') ? 'C' : entry.gate.toUpperCase().startsWith('D') ? 'D' : entry.gate.toUpperCase().startsWith('F') ? 'Terminal 2' : undefined) : undefined);
                const isHiddenByFilter = Boolean(
                  hasData &&
                  !showLoadedOnly &&
                  selectedConcourses.length > 0 &&
                  sourceConc &&
                  !selectedConcourses.includes(sourceConc as DepartureConcourse)
                );

                const cleanGate = entry?.gate ? cleanGateOrStand(entry.gate) : '';

                const slotFontConfig = {
                  sm: {
                    flight: 'text-xs font-black tracking-wide',
                    dest: 'text-[10px] font-semibold',
                    gate: 'text-[9px] font-normal text-[var(--theme-text-secondary)]',
                    badge: 'text-[8.5px]',
                  },
                  md: {
                    flight: 'text-sm font-black tracking-wide',
                    dest: 'text-xs font-semibold',
                    gate: 'text-[10px] font-normal text-[var(--theme-text-secondary)]',
                    badge: 'text-[9px]',
                  },
                  lg: {
                    flight: 'text-base font-black tracking-wide',
                    dest: 'text-sm font-semibold',
                    gate: 'text-xs font-normal text-[var(--theme-text-secondary)]',
                    badge: 'text-[10px]',
                  },
                }[slotFontSize];

                return (
                  <div
                    key={slotIdx}
                    className={`flight-card-container flight-feed-interactive p-2 rounded-lg border shadow-lg hover:scale-105 ${
                      hasData
                        ? `${slotStyles.border} ${slotStyles.bg}`
                        : 'bg-[var(--theme-card)] border-[var(--theme-border)]'
                    } flex flex-col justify-between min-w-0 transition-all duration-200 ease-in-out`}
                  >
                    {/* Top Header of Slot */}
                    <div className="flex items-center justify-between text-[10px] font-mono mb-1">
                      <span className={`font-black uppercase tracking-wider ${hasData ? slotStyles.text : 'text-[var(--theme-text-secondary)]'}`}>
                        FLT{slotNum}
                      </span>
                      {hasData ? (
                        <button
                          type="button"
                          onClick={(e) => handleRemoveSlot(slotIdx, e)}
                          className="text-[var(--theme-text-secondary)] hover:text-rose-500 p-0.5 rounded cursor-pointer transition-colors"
                          title={`Remove Flight / Reset Slot ${slotNum}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      ) : (
                        <span className="text-[9px] px-1 py-0.2 rounded font-bold bg-[var(--theme-badge-bg)] text-[var(--theme-text-secondary)]">
                          Empty
                        </span>
                      )}
                    </div>

                    {/* Slot Visual Hierarchy */}
                    {hasData ? (
                      <div className="flex flex-col gap-1 min-w-0 font-mono">
                        {/* 1. Flight Number: Large, Bold, Highest Priority */}
                        <div className={`${slotFontConfig.flight} text-[var(--theme-text)] truncate`}>
                          {entry.airlineCode || 'EK'}{entry.flightNumber}
                        </div>

                        {/* 2. Destination: Medium, Semi-Bold */}
                        <div className={`${slotFontConfig.dest} text-amber-500 truncate`}>
                          {entry.destinationCode || '—'}
                        </div>

                        {/* 3. Gate: Small, Lowest Priority, No Brackets (A13 instead of (A13)) */}
                        <div className={`${slotFontConfig.gate} truncate`}>
                          {cleanGate || '—'}
                        </div>

                        {/* 4. Source Concourse Indicator & Visibility Warning */}
                        {sourceConc && (
                          <div className="pt-0.5">
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded font-mono font-bold ${slotFontConfig.badge} ${
                                isHiddenByFilter
                                  ? 'bg-amber-500/20 text-amber-500 border border-amber-500 shadow-sm animate-pulse'
                                  : 'bg-[var(--theme-card)] text-sky-500 border border-[var(--theme-border)]'
                              }`}
                              title={
                                isHiddenByFilter
                                  ? `Loaded from Concourse ${sourceConc} · Currently hidden by filter (${activeConcourseLabel})`
                                  : `Loaded from Concourse ${sourceConc}`
                              }
                            >
                              <span>[{sourceConc}]</span>
                              {isHiddenByFilter && (
                                <span className="text-amber-500 font-black">⚠</span>
                              )}
                            </span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="text-[var(--theme-text-secondary)] italic text-[10px] font-mono py-1">
                        Empty
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Departure Filters: Concourse & Flight Status */}
        <div className="flex flex-col gap-2 pt-2 border-t text-xs border-[var(--theme-border)]">
          {isAoccOverview && (
            <button type="button" onClick={toggleOverviewFilters} aria-expanded={overviewFiltersOpen} aria-label="Departure filters" className="min-h-[36px] w-full sm:w-auto sm:self-start max-w-full flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 text-xs text-[var(--theme-text)] hover:bg-blue-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer">
              <span>Concourse: <strong>{showLoadedOnly ? 'Loaded' : selectedConcourses.length===0 ? `All (${activeFlights.length})` : selectedConcourses.map((c)=>concourseLabel(c)).join(', ')}</strong> · Status: <strong>{selectedStatuses.length===0 ? `All (${activeFlights.length})` : selectedStatuses.join(', ')}</strong></span>
              <span className="font-semibold text-blue-600 shrink-0">{overviewFiltersOpen ? 'Hide filters ⌃' : 'Change filters ⌄'}</span>
            </button>
          )}
          {(!isAoccOverview || overviewFiltersOpen) && (<>
          {/* Concourse Filter: Fixed 2x2 Operational Grid on AOCC Overview | Inline Bar on Standalone Departures Feed */}
          {isAoccOverview ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className="text-[11px] font-mono font-bold uppercase px-2.5 py-1 rounded-lg border flex items-center gap-1.5 shrink-0 shadow-sm w-fit text-blue-500 bg-blue-500/10 border-blue-500/30"
                  title="Filtered strictly by Departure Gate (never by stand) — multi-select enabled"
                >
                  <Building2 className="w-3.5 h-3.5 text-blue-500" />
                  <span>Concourse (by Gate):</span>
                </span>

                {selectedConcourses.length > 0 && (
                  <div
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono font-bold bg-blue-500/15 border border-blue-500/40 text-blue-500"
                    title={`Total visible departures across [${selectedConcourses.map((c) => concourseLabel(c)).join(' + ')}]: ${filteredFlights.length} flights`}
                  >
                    <span className="uppercase tracking-wider">Total Visible:</span>
                    <span className="px-1.5 py-0.2 rounded-full font-mono font-black text-[11px] bg-blue-600 text-[var(--theme-on-accent)] shadow-sm">
                      {filteredFlights.length}
                    </span>
                  </div>
                )}
              </div>

              {/* Fixed Operational Grid (Desktop/Tablet/Mobile: 2 columns, Zero Horizontal Scroll) */}
              <div className="grid grid-cols-2 gap-1.5 p-1.5 rounded-lg border shadow-sm bg-[var(--theme-toolbar)] border-[var(--theme-border)] w-full">
                {/* Row 1 Col 1: ALL */}
                <button
                  type="button"
                  onClick={handleSelectAllConcourses}
                  className={`flight-feed-interactive px-2.5 py-1.5 text-xs font-semibold rounded-md transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer flex items-center justify-between gap-1.5 select-none min-w-0 ${
                    selectedConcourses.length === 0 && !showLoadedOnly
                      ? 'bg-blue-600 hover:bg-blue-500 text-[var(--theme-on-accent)] font-bold shadow-sm border border-blue-500'
                      : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] bg-[var(--theme-card)]'
                  }`}
                  title={
                    selectedConcourses.length === 0 && !showLoadedOnly
                      ? `All Concourses Active (${activeFlights.length} flights)`
                      : `Click ALL to select all concourses (${activeFlights.length} flights)`
                  }
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    {selectedConcourses.length === 0 && !showLoadedOnly ? (
                      <CheckSquare className="w-3.5 h-3.5 text-[var(--theme-on-accent)] shrink-0" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-[var(--theme-text-secondary)] shrink-0 opacity-70" />
                    )}
                    <span className={`uppercase truncate ${selectedConcourses.length === 0 && !showLoadedOnly ? 'text-[var(--theme-on-accent)] font-bold' : ''}`}>
                      ALL
                    </span>
                  </span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono shrink-0 ${
                      selectedConcourses.length === 0 && !showLoadedOnly
                        ? 'bg-[var(--theme-card)] text-blue-500 font-bold'
                        : 'bg-[var(--theme-badge-bg)] text-[var(--theme-text-secondary)] font-medium'
                    }`}
                  >
                    {activeFlights.length}
                  </span>
                </button>

                {/* Row 1 Col 2: CONCOURSE A | Row 2: B, C | Row 3: D, F */}
                {AOCC_DEPARTURE_CONCOURSE_GRID_ORDER.map((conc) => {
                  const isSelected = !showLoadedOnly && selectedConcourses.includes(conc);
                  const count = concourseCounts[conc] || 0;
                  return (
                    <button
                      key={conc}
                      type="button"
                      onClick={() => toggleConcourse(conc)}
                      className={`flight-feed-interactive px-2.5 py-1.5 text-xs font-semibold rounded-md transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer flex items-center justify-between gap-1.5 select-none min-w-0 ${
                        isSelected
                          ? 'bg-blue-600 hover:bg-blue-500 text-[var(--theme-on-accent)] font-bold shadow-sm border border-blue-500'
                          : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] bg-[var(--theme-card)]'
                      }`}
                      title={`${isSelected ? 'Selected' : 'Toggle'}: ${concourseLabel(conc)}${concourseTerminalHelp(conc)} (${count} departing flights)`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        {isSelected ? (
                          <CheckSquare className="w-3.5 h-3.5 text-[var(--theme-on-accent)] shrink-0" />
                        ) : (
                          <Square className="w-3.5 h-3.5 text-[var(--theme-text-secondary)] shrink-0 opacity-70" />
                        )}
                        <span className={`uppercase truncate ${isSelected ? 'text-[var(--theme-on-accent)] font-bold' : ''}`}>
                          {concourseLabel(conc).toUpperCase()}
                        </span>
                      </span>
                      <span
                        className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono shrink-0 ${
                          isSelected
                            ? 'bg-[var(--theme-card)] text-blue-500 font-bold'
                            : 'bg-[var(--theme-badge-bg)] text-[var(--theme-text-secondary)] font-medium'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="text-[11px] font-mono font-bold uppercase px-2.5 py-1 rounded-lg border flex items-center gap-1.5 shrink-0 shadow-sm text-blue-500 bg-blue-500/10 border-blue-500/30"
                title="Filtered strictly by Departure Gate (never by stand)"
              >
                <Building2 className="w-3.5 h-3.5 text-blue-500" />
                <span>Concourse (by Gate):</span>
              </span>
              <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg border shadow-sm bg-[var(--theme-toolbar)] border-[var(--theme-border)]">
                <button
                  onClick={handleSelectAllConcourses}
                  className={`flight-feed-interactive px-2.5 py-1 text-xs font-semibold rounded-md transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer ${
                    !showLoadedOnly && selectedConcourses.length === 0
                      ? 'bg-blue-600 text-[var(--theme-on-accent)] font-bold shadow-sm'
                      : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                  }`}
                >
                  ALL
                </button>
                {DEPARTURE_CONCOURSES.map((conc) => {
                  const loadedCount = loadedConcourseCounts[conc] || 0;
                  const isActive = !showLoadedOnly && selectedConcourses.length === 1 && selectedConcourses[0] === conc;
                  return (
                    <button
                      key={conc}
                      onClick={() => {
                        setShowLoadedOnly(false);
                        setSelectedConcourses([conc]);
                      }}
                      className={`flight-feed-interactive px-2.5 py-1 text-xs font-semibold rounded-md transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer flex items-center gap-1.5 ${
                        isActive
                          ? 'bg-blue-600 text-[var(--theme-on-accent)] font-bold shadow-sm'
                          : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                      }`}
                      title={`Filter Departures by ${concourseLabel(conc)}${concourseTerminalHelp(conc)}${loadedCount > 0 ? ` (${loadedCount} loaded into Auto Placard)` : ''}`}
                    >
                      <span>
                        {concourseLabel(conc)}
                        {loadedCount > 0 ? ` (${loadedCount})` : ''}
                      </span>
                    </button>
                  );
                })}
                {/* ⭐ Loaded Filter: Show only flights assigned to FLT1-FLT8 */}
                <button
                  onClick={() => {
                    setShowLoadedOnly(true);
                    setSelectedConcourses([]);
                  }}
                  className={`flight-feed-interactive px-2.5 py-1 text-xs font-semibold rounded-md transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer flex items-center gap-1.5 ${
                    showLoadedOnly
                      ? 'bg-amber-500 text-[var(--theme-on-warning)] font-black shadow-sm ring-1 ring-amber-400'
                      : 'text-amber-500 hover:bg-amber-500/15 border border-amber-500/30'
                  }`}
                  title="Show only flights assigned to FLT1-FLT8 regardless of other filters"
                >
                  <span>⭐ Loaded</span>
                  {totalLoadedCount > 0 && (
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                        showLoadedOnly
                          ? 'bg-[var(--theme-card)] text-amber-500'
                          : 'bg-amber-500/20 text-amber-500'
                      }`}
                    >
                      {totalLoadedCount}
                    </span>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Status Filter — Fixed Operational Multi-Select Grid on AOCC Overview | Inline Bar on Standalone Departures Feed */}
          {isAoccOverview ? (
            <div
              data-design-id="departures-status-filter"
              data-design-name="Departures Status Filter"
              data-design-type="Card"
              data-design-path="DXB OPS → Departures Module → Departures Live Feed → Status Filter Card"
              className="pt-2 border-t border-[var(--theme-border)]"
            >
              <AoccFilterGrid
                title="Status:"
                icon={<Filter className="w-3.5 h-3.5 text-blue-500" />}
                badgeTitle="Filter departures by flight status (multi-select supported)"
                items={availableStatuses.map((st) => ({
                  id: st,
                  label: st,
                  count: statusCounts[st] || 0,
                  title: `Toggle Status: ${st} (${statusCounts[st] || 0} flights)`,
                }))}
                selectedIds={selectedStatuses}
                allCount={activeFlights.length}
                visibleCount={filteredFlights.length}
                onSelectAll={handleSelectAllStatuses}
                onToggleItem={toggleStatus}
                columnsClassName="grid-cols-2 lg:grid-cols-3"
                accentTone="blue"
              />
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--theme-border)]">
              <span className="text-[11px] font-mono font-bold uppercase px-2.5 py-1 rounded-lg border flex items-center gap-1.5 shrink-0 shadow-sm text-blue-500 bg-blue-500/10 border-blue-500/30">
                <Filter className="w-3.5 h-3.5 text-blue-500" />
                <span>Status:</span>
              </span>
              <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg border shadow-sm bg-[var(--theme-toolbar)] border-[var(--theme-border)]">
                <button
                  onClick={handleSelectAllStatuses}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer flex items-center gap-1.5 ${
                    selectedStatuses.length === 0
                      ? 'bg-blue-600 text-[var(--theme-on-accent)] font-bold shadow-sm'
                      : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                  }`}
                >
                  <span>ALL</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                      selectedStatuses.length === 0
                        ? 'bg-[var(--theme-card)] text-sky-500 font-bold'
                        : 'bg-[var(--theme-badge-bg)] text-[var(--theme-text-secondary)]'
                    }`}
                  >
                    {activeFlights.length}
                  </span>
                </button>
                {availableStatuses.map((st) => {
                  const count = statusCounts[st] || 0;
                  const isSelected = selectedStatuses.some((s) => s.toLowerCase() === st.toLowerCase());
                  return (
                    <button
                      key={st}
                      onClick={() => setSelectedStatuses([st])}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer flex items-center gap-1.5 ${
                        isSelected
                          ? 'bg-blue-600 text-[var(--theme-on-accent)] font-bold shadow-sm'
                          : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                      }`}
                    >
                      <span>{st}</span>
                      <span
                        className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                          isSelected
                            ? 'bg-[var(--theme-card)] text-sky-500 font-bold'
                            : 'bg-[var(--theme-badge-bg)] text-[var(--theme-text-secondary)]'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quick Terminal 3 Gate Buffer Conflict Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t text-xs border-[var(--theme-border)]">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-mono font-bold uppercase px-2.5 py-1 rounded-lg border flex items-center gap-1.5 shrink-0 shadow-sm text-rose-500 bg-rose-500/10 border-rose-500/30">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
                <span>T3 Gate Conflict Buffer:</span>
              </span>

              {/* Toggle Indicator Button */}
              <button
                type="button"
                onClick={() => {
                  const current = store.operationalSettings.showGateConflictIndicator ?? true;
                  StandGateStore.updateOperationalSettings({ showGateConflictIndicator: !current });
                }}
                className={`px-2.5 py-1 text-xs font-bold font-mono rounded-md border transition-all cursor-pointer flex items-center gap-1.5 ${
                  (store.operationalSettings.showGateConflictIndicator ?? true)
                    ? 'bg-rose-500/15 text-rose-500 border-rose-500/40 hover:bg-rose-500/25'
                    : 'bg-[var(--theme-surface)] text-[var(--theme-text-secondary)] border-[var(--theme-border)] hover:text-[var(--theme-text)]'
                }`}
                title="Toggle visual conflict warnings on Terminal 3 gates"
              >
                <span>Indicator:</span>
                <span className={(store.operationalSettings.showGateConflictIndicator ?? true) ? 'text-rose-500 font-extrabold' : 'text-[var(--theme-text-secondary)]'}>
                  {(store.operationalSettings.showGateConflictIndicator ?? true) ? '● ACTIVE' : '○ HIDDEN'}
                </span>
              </button>

              {/* Buffer Window Quick Selectors */}
              <div className="flex items-center gap-1 p-1 rounded-lg border shadow-sm font-mono text-xs bg-[var(--theme-toolbar)] border-[var(--theme-border)]">
                <span className="text-[var(--theme-text-secondary)] px-1 text-[11px]">Buffer:</span>
                {[15, 30, 45, 60].map((mins) => {
                  const isActive = (store.operationalSettings.gateConflictWindowMinutes ?? 30) === mins;
                  return (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => {
                        StandGateStore.updateOperationalSettings({ gateConflictWindowMinutes: mins });
                      }}
                      className={`px-2 py-0.5 rounded text-xs font-bold transition-all cursor-pointer ${
                        isActive
                          ? 'bg-amber-500 text-[var(--theme-on-warning)] shadow-sm'
                          : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                      }`}
                      title={`Set conflict buffer window to ${mins} minutes`}
                    >
                      {mins}m
                    </button>
                  );
                })}
              </div>
            </div>

            <span className="text-[10px] font-mono hidden md:inline-block text-[var(--theme-text-secondary)]">
              Strictly Gate (never stand) · Buffer window: {store.operationalSettings.gateConflictWindowMinutes ?? 30}m
            </span>
          </div>
          </>)}
        </div>
      </div>

      {/* DESKTOP / TABLET: High-Density Operations Table (Hidden on small mobile) */}
      <div className={`hidden sm:block overflow-x-auto flex-1 scrollbar-thin ${isAoccOverview ? 'max-h-[62vh] overflow-y-auto' : ''}`}>
        <table
          data-design-id="departures-flight-table"
          data-design-name="Departures Feed"
          data-design-type="Table"
          data-design-path="DXB OPS → Departures Module → Departures Live Feed → Departures Feed"
          className="w-full text-left border-collapse min-w-[620px]"
        >
          <thead>
            <tr className="border-b text-[11px] uppercase tracking-wider font-semibold font-mono border-[var(--theme-border)] bg-[var(--theme-toolbar)] text-[var(--theme-text-secondary)]">
              <th
                onClick={() => toggleSort('flight')}
                className="py-2 px-2.5 cursor-pointer hover:text-amber-500 transition-colors w-[125px]"
              >
                <div className="flex items-center gap-1">
                  <span className="flex flex-col leading-tight whitespace-nowrap">
                    <span>Flight</span>
                    <span>Airline</span>
                  </span>
                  <ArrowUpDown className="w-3 h-3 shrink-0 text-[var(--theme-text-secondary)]" />
                </div>
              </th>
              <th
                onClick={() => toggleSort('concourse')}
                className="py-2 px-2.5 cursor-pointer hover:text-amber-500 transition-colors min-w-[125px]"
              >
                <div className="flex items-center gap-1">
                  Route / Area
                  <ArrowUpDown className="w-3 h-3 text-[var(--theme-text-secondary)]" />
                </div>
              </th>
              <th
                onClick={() => toggleSort(sortField === 'time' ? 'countdown' : 'time')}
                className="py-2 px-2.5 cursor-pointer hover:text-amber-500 transition-colors w-[130px]"
                title="Sort by Schedule Time or Countdown"
              >
                <div className="flex items-center gap-1">
                  Schedule
                  <ArrowUpDown className={`w-3 h-3 ${sortField === 'time' || sortField === 'countdown' ? 'text-amber-500' : 'text-[var(--theme-text-secondary)]'}`} />
                </div>
              </th>
              <th
                onClick={() => toggleSort('status')}
                className="py-2 px-2.5 cursor-pointer hover:text-amber-500 transition-colors w-[85px]"
              >
                <div className="flex items-center gap-1">
                  Status
                  <ArrowUpDown className="w-3 h-3 text-[var(--theme-text-secondary)]" />
                </div>
              </th>
              <th className="py-2 px-2.5 min-w-[110px]">Gate & Stand</th>
              <th className="py-2 px-2 w-[45px] text-center">Terminal</th>
              {showAutoPlacardWidget && (
                <th className="py-2 px-2 text-center font-mono font-bold text-amber-500 min-w-[380px]">Auto Placard (Load Flt 1-8)</th>
              )}
              <th className="py-2 px-1.5 w-[30px] text-center"></th>
            </tr>
          </thead>
          <tbody className="divide-y text-xs font-sans divide-[var(--theme-border)] text-[var(--theme-text)]">
            {visibleFlights.map((flight, idx) => {
              const actual = getActualDepartureTime(flight);
              const sched = getScheduledDepartureTime(flight);
              const gate = getGateDisplay(flight);
              const terminal = getTerminalDisplay(flight);
              const mapping = resolveDepartureMapping(flight.gateNumber, flight.aircraftParkingPosition);
              const countdown = getFlightCountdown(flight, now);
              const conflict = getFlightGateConflict(flight, allFlights || flights);

              const handleQuickMapClick = (e: React.MouseEvent) => {
                e.stopPropagation();
                if (onQuickMap) {
                  onQuickMap(flight.aircraftParkingPosition, flight.gateNumber, 'Departure', flight.flightNumber);
                }
              };

              const countdownText = formatCustomCountdown(
                flight,
                countdown,
                store.operationalSettings.countdownFormat || 'relative'
              );
              const isUrgentFlash =
                store.operationalSettings.flashUrgentCountdown &&
                !countdown.isCompleted &&
                countdown.minutes >= 0 &&
                countdown.minutes <= 15;
              const isImminent =
                store.operationalSettings.highlightImminentArrivals &&
                !countdown.isCompleted &&
                countdown.minutes >= 0 &&
                countdown.minutes <= (store.operationalSettings.imminentThresholdMinutes || 30);

              return (
                <tr
                  key={`${flight.aodbUniqueField || flight.flightNumber || 'dep'}-${idx}`}
                  onClick={() => setSelectedFlight(flight)}
                  className={`transition-colors group cursor-pointer ${
                    isImminent
                      ? 'bg-amber-500/10 hover:bg-amber-500/15 border-l-2 border-l-amber-500'
                      : 'bg-[var(--theme-table)] hover:bg-[var(--theme-hover)]'
                  }`}
                  title="Click to view full flight & operational details"
                >
                  {/* 1. Combined Flight + Airline */}
                  <td className="py-2.5 px-3 font-mono">
                    <div className="flex flex-col min-w-0">
                      <div className="font-bold text-xs tracking-wide text-[var(--theme-text)]">
                        {formatFlightNumber(flight.flightNumber)}
                      </div>
                      <div className="text-[var(--theme-text-secondary)] font-sans text-[11px] font-medium truncate" title={flight.airlineName || undefined}>
                        {flight.airlineName || '—'}
                      </div>
                      {/* Saved Placard History & Remarks */}
                      {(() => {
                        const history = getFlightPlacardHistory(flight.flightNumber, flights);
                        if (history.length === 0) return null;
                        const isExpanded = !!expandedFlights[flight.flightNumber];
                        return (
                          <div className="mt-1 flex flex-col gap-1 font-sans font-normal">
                            <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  validateShowHistoryAgainstMasterRecord(flight.flightNumber, flights);
                                  setExpandedFlights(prev => ({ ...prev, [flight.flightNumber]: !prev[flight.flightNumber] }));
                                }}
                                className="text-[10px] text-amber-500 hover:text-amber-400 underline font-mono cursor-pointer text-left"
                            >
                                {isExpanded ? 'Hide History' : `Show History (${history.length})`}
                            </button>
                            {isExpanded && history.slice(0, 5).map((item, hIdx) => {
                              const matchIb = item.arrangementName.match(/I\/B\s*([A-Z0-9]+)/i);
                              const ibText = matchIb ? `I/B ${matchIb[1]}` : item.arrangementName;
                              const placardType = item.arrangement.placardType || 'CONNECTIONS';
                              const remarks = item.entry.remarks || '';
                              const destCode = item.entry.destinationCode || '';
                              const syncedArrangement = {
                                ...item.arrangement,
                                flights: (item.arrangement.flights || []).map((fe) =>
                                  fe.flightNumber === item.entry.flightNumber ? item.entry : fe
                                ),
                              };
                              return (
                                <button
                                  key={`${item.arrangementId}-${hIdx}`}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    validateShowHistoryAgainstMasterRecord(flight.flightNumber, flights);
                                    setPreviewModalArrangement(syncedArrangement);
                                  }}
                                  className="flight-feed-interactive w-full p-2 rounded-xl border transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer text-left shadow-lg flex flex-col gap-1.5 font-mono group bg-[var(--theme-card-secondary)] border-[var(--theme-border)] hover:border-amber-500/50 hover:bg-[var(--theme-hover)]"
                                  title="Click to view placard preview, reprint or edit"
                                >
                                  {/* Top Mini Toolbar */}
                                  <div className="flex items-center justify-between gap-1.5 w-full">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <Radio className="w-3 h-3 text-emerald-500 animate-pulse shrink-0" />
                                      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border border-emerald-500/40 bg-emerald-500/10 text-emerald-500">
                                        PLACARD BROADCAST
                                      </span>
                                      <span className="px-1.5 py-0.5 rounded-full border text-[9px] font-bold bg-[var(--theme-card)] border-[var(--theme-border)] text-[var(--theme-text-secondary)]">
                                        {ibText}
                                      </span>
                                      {item.masterGate && (
                                        <span className="px-1.5 py-0.5 rounded border text-[9px] font-bold bg-sky-500/10 border-sky-500/30 text-sky-400">
                                          Gate {item.masterGate}
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-1 text-[10px] text-emerald-500 group-hover:text-amber-500 shrink-0 font-bold">
                                      <span>View</span>
                                      <ExternalLink className="w-3 h-3" />
                                    </div>
                                  </div>

                                  {/* Divider line */}
                                  <div className="w-full border-b border-[var(--theme-border)]" />

                                  {/* Bottom Row: Red Capsule Marquee Ticker */}
                                  <div className="w-full overflow-hidden whitespace-nowrap py-0.5">
                                    <div className="inline-block animate-marquee">
                                      <span className="inline-block bg-red-600 text-[var(--theme-on-accent)] font-mono font-bold text-[10px] sm:text-[11px] px-2.5 py-1 rounded-md shadow-sm tracking-wide">
                                        {ibText} • {placardType} {remarks ? `— ${remarks.toUpperCase()}` : ''} {destCode ? `[TO: ${destCode}]` : ''}
                                      </span>
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        );
                      })()}
                    </div>
                  </td>

                  {/* 2. Combined Destination + Concourse */}
                  <td className="py-2 px-2.5 min-w-[125px]">
                    <div className="flex flex-col min-w-0">
                      {(() => {
                        const resolved = FlightRoutingService.resolveFlightRecord(flight);
                        const displayCode =
                          resolved.canonicalRouting && resolved.canonicalRouting !== '____'
                            ? resolved.canonicalRouting
                            : flight.destination_iata || '';
                        const displayName =
                          resolved.fullDestinationDisplay && resolved.fullDestinationDisplay !== 'Destination Not Available'
                            ? resolved.fullDestinationDisplay
                            : flight.destinationName || '';
                        return (
                          <div className="font-medium text-xs truncate text-[var(--theme-text)]" title={`${displayCode ? displayCode + ' - ' : ''}${displayName}`}>
                            {displayCode ? (
                              <>
                                <span className="font-mono font-bold text-blue-500">{displayCode}</span>
                                {displayName && <span className="text-[var(--theme-text-secondary)] ml-1">- {displayName}</span>}
                              </>
                            ) : (
                              <span className="text-[var(--theme-text-secondary)]">{displayName || '—'}</span>
                            )}
                          </div>
                        );
                      })()}
                      <div className="mt-1 flex items-center gap-1">
                        {(() => {
                          const isCancelled = isCancelledFlight(flight);
                          const cancelledTime = getCancelledTime(flight);

                          if (isCancelled) {
                            return (
                              <span
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-rose-500/15 text-rose-500 border border-rose-500/40 shadow-sm whitespace-nowrap"
                                title={`Flight cancelled at ${cancelledTime}`}
                              >
                                <Clock className="w-2.5 h-2.5 text-rose-500 shrink-0" />
                                <span>Cancelled at {cancelledTime}</span>
                              </span>
                            );
                          }

                          if (mapping.departureConcourse) {
                            return (
                              <div className="flex items-center gap-1">
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold whitespace-nowrap bg-blue-500/10 text-blue-500 border border-blue-500/30">
                                  <MapPin className="w-2.5 h-2.5 shrink-0" />
                                  {mapping.departureConcourse === 'Terminal 2' ? 'Terminal 2' : `Concourse ${mapping.departureConcourse}`}
                                </span>
                                {onQuickMap && (
                                  <button
                                    onClick={handleQuickMapClick}
                                    className="opacity-0 group-hover:opacity-100 p-0.5 transition-opacity text-[var(--theme-text-secondary)] hover:text-amber-500"
                                    title="Edit Gate Allocation"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            );
                          }

                          return (
                            <div className="flex items-center gap-1">
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-mono whitespace-nowrap text-[var(--theme-text-secondary)] bg-[var(--theme-badge-bg)] border border-[var(--theme-border)]">
                                Unassigned
                              </span>
                              {onQuickMap && (
                                <button
                                  onClick={handleQuickMapClick}
                                  className="px-1 py-0.2 rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 text-[9px] font-bold border border-amber-500/40 transition-colors flex items-center gap-0.5 whitespace-nowrap"
                                  title="Map this gate"
                                >
                                  <PlusCircle className="w-2.5 h-2.5" />
                                  Map
                                </button>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </td>

                  {/* 3. Schedule (Sched + Actual/Est + Urgency Countdown) */}
                  <td className="py-2 px-2.5 font-mono tabular-nums whitespace-nowrap w-[130px] shrink-0">
                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-baseline gap-1.5 text-xs">
                        <span className="font-bold text-[var(--theme-text)]">{sched.time}</span>
                        <span className="text-[10px] text-[var(--theme-text-secondary)]">Sched</span>
                        {actual.time !== '—' && actual.time !== sched.time && (
                          <span className={`text-[11px] font-semibold ${actual.isActual ? 'text-emerald-500' : 'text-sky-500'}`}>
                            → {actual.time} <span className="text-[9px] font-sans uppercase">({actual.isActual ? 'Act' : 'Est'})</span>
                          </span>
                        )}
                        {actual.isActual && actual.time === sched.time && (
                          <span className="text-[9px] font-sans font-semibold uppercase text-emerald-500">(Act)</span>
                        )}
                      </div>
                      <div className="mt-0.5">
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border whitespace-nowrap ${
                            getCountdownTierStyle(countdown.tier).badge
                          } ${isUrgentFlash ? 'animate-pulse ring-1 ring-rose-500/50' : ''}`}
                        >
                          <span className="text-[11px] leading-none">{countdown.icon}</span>
                          <span>{countdownText}</span>
                        </span>
                      </div>
                      {(() => {
                        const afterShift = getFlightAfterShiftStatus(flight, shiftFilter);
                        const outsideShift = isGlobalSearchActive && isFlightOutsideSelectedShift(flight, shiftFilter);
                        const showOutside = isGlobalSearchActive ? outsideShift : afterShift.isAfterShift;
                        if (!showOutside) return null;
                        return (
                          <div className="mt-0.5">
                            <span
                              title={outsideShift ? 'This flight operates in a different shift today.' : afterShift.message}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border border-amber-500/40 bg-amber-500/15 text-amber-500 whitespace-nowrap"
                            >
                              <Clock className="w-2.5 h-2.5 shrink-0" />
                              <span>{outsideShift ? 'OUTSIDE CURRENT SHIFT' : `Departs after ${afterShift.boundaryClock}`}</span>
                            </span>
                          </div>
                        );
                      })()}
                    </div>
                  </td>

                  {/* 4. Status */}
                  <td className="py-2 px-2.5 whitespace-nowrap">
                    <span className={getStatusStyle(flight.flightStatus)}>
                      {formatFlightStatusDisplay(flight)}
                    </span>
                  </td>

                  {/* 5. Gate & Stand (Format preserved: Gate C06 / Stand B03) */}
                  <td className="py-2 px-2.5 font-mono">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <div className="font-bold text-xs flex items-center gap-1 text-sky-500">
                        <span>
                          {(() => {
                            const actualGate = cleanGateOrStand(flight.gateNumber);
                            const mappedGate = cleanGateOrStand(mapping.gate);
                            if (actualGate) {
                              return actualGate.toLowerCase().startsWith('gate') ? actualGate : `Gate ${actualGate}`;
                            }
                            if (mappedGate && mappedGate.toLowerCase() !== 'remote') {
                              return mappedGate.toLowerCase().startsWith('gate') ? mappedGate : `Gate ${mappedGate}`;
                            }
                            if (mapping.isRemote) {
                              return 'Remote Gate';
                            }
                            return 'Gate Unassigned';
                          })()}
                        </span>
                      </div>
                      {conflict.hasConflict && (
                        <div className="py-0.5">
                          <span
                            title={conflict.detailMessage || `Gate Conflict with ${conflict.arrivingFlightNumber ? `Arr ${conflict.arrivingFlightNumber}` : conflict.conflictingFlightNumber} (${conflict.timeGapMinutes}m buffer gap)`}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500 border border-rose-500/40 text-[10px] font-mono font-bold animate-pulse shadow-sm whitespace-nowrap"
                          >
                            <AlertTriangle className="w-3 h-3 text-rose-500 shrink-0" />
                            <span>
                              Gate Conflict {conflict.timeGapMinutes !== undefined ? `(${conflict.timeGapMinutes}m)` : ''}
                            </span>
                          </span>
                        </div>
                      )}
                      <div className="text-[11px] font-semibold text-amber-500">
                        {(() => {
                          const standVal = cleanGateOrStand(flight.aircraftParkingPosition || mapping.stand);
                          if (standVal && standVal.toLowerCase() !== 'remote') {
                            return <span>Stand {standVal}</span>;
                          }
                          if (mapping.isRemote) {
                            return <span className="text-emerald-500 font-bold">Remote Stand</span>;
                          }
                          return <span>Stand —</span>;
                        })()}
                      </div>
                    </div>
                  </td>

                  {/* 6. Terminal */}
                  <td className="py-2 px-2 font-mono font-bold text-[var(--theme-text-secondary)] whitespace-nowrap text-center">
                    {terminal}
                  </td>

                  {showAutoPlacardWidget && (
                    <td className="py-2 px-2 whitespace-nowrap">
                      <div className="flex items-center gap-1 justify-center flex-wrap">
                        {[0, 1, 2, 3, 4, 5, 6, 7].map((slotIdx) => {
                          const slotNum = slotIdx + 1;
                          const addedSlots = getAddedSlotIndices(flight);
                          const isLoadedInThisSlot = addedSlots.includes(slotIdx);
                          const slotBtnStyles = [
                            'hover:bg-amber-500 hover:text-[var(--theme-on-warning)] border-amber-500/40 text-amber-500',
                            'hover:bg-sky-500 hover:text-[var(--theme-on-accent)] border-sky-500/40 text-sky-500',
                            'hover:bg-purple-500 hover:text-[var(--theme-on-accent)] border-purple-500/40 text-purple-500',
                            'hover:bg-emerald-500 hover:text-[var(--theme-on-warning)] border-emerald-500/40 text-emerald-500',
                            'hover:bg-indigo-500 hover:text-[var(--theme-on-accent)] border-indigo-500/40 text-indigo-500',
                            'hover:bg-rose-500 hover:text-[var(--theme-on-accent)] border-rose-500/40 text-rose-500',
                            'hover:bg-teal-500 hover:text-[var(--theme-on-accent)] border-teal-500/40 text-teal-500',
                            'hover:bg-cyan-500 hover:text-[var(--theme-on-warning)] border-cyan-500/40 text-cyan-500',
                          ][slotIdx];

                          return (
                            <button
                              key={slotIdx}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleApplyFlightToSlot(flight, slotIdx);
                              }}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold transition-all cursor-pointer border ${
                                isLoadedInThisSlot
                                  ? 'bg-amber-400 text-[var(--theme-on-warning)] font-black border-amber-300 shadow-md ring-1 ring-amber-400'
                                  : `bg-[var(--theme-surface)] ${slotBtnStyles}`
                              }`}
                              title={
                                isLoadedInThisSlot
                                  ? `Loaded in Slot ${slotNum} (click to unload)`
                                  : `Load flight into Slot ${slotNum}`
                              }
                            >
                              {isLoadedInThisSlot ? `✓ Flt ${slotNum}` : `Load Flt ${slotNum}`}
                            </button>
                          );
                        })}
                      </div>
                    </td>
                  )}

                  <td className="py-2 px-1.5 text-center text-[var(--theme-text-secondary)] group-hover:text-amber-500 transition-colors">
                    <ExternalLink className="w-3.5 h-3.5 mx-auto" />
                  </td>
                </tr>
              );
            })}
            {visibleFlights.length === 0 && (
              <tr>
                <td colSpan={showAutoPlacardWidget ? 8 : 7} className="py-12 text-center text-[var(--theme-text-secondary)] font-mono text-xs">
                  <div className="flex flex-col items-center justify-center gap-2">
                    <Filter className="w-6 h-6 text-[var(--theme-text-secondary)]" />
                    <span className="font-sans font-semibold text-[var(--theme-text-secondary)]">
                      {isGlobalSearchActive
                        ? 'Flight Not Found'
                        : flights.length === 0
                        ? 'No live departures matching active shift or airline filters.'
                        : `No departures matching Gate Concourse "${activeConcourseLabel}" and status "${activeStatusLabel}".`}
                    </span>
                    {(showLoadedOnly || selectedConcourses.length > 0 || selectedStatuses.length > 0) && (
                      <button
                        onClick={() => {
                          handleSelectAllConcourses();
                          handleSelectAllStatuses();
                        }}
                        className="mt-1 px-3 py-1 rounded bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-sky-500 text-xs font-semibold cursor-pointer border border-[var(--theme-border)] transition-colors"
                      >
                        Reset Departure Filters
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* MOBILE: Touch-Optimized Mobile Cards View (Visible on small screens) */}
      <div className={`block sm:hidden p-2.5 space-y-2.5 overflow-y-auto flex-1 ${isAoccOverview ? 'max-h-[55vh]' : ''}`}>
        {visibleFlights.map((flight, idx) => {
          const actual = getActualDepartureTime(flight);
          const sched = getScheduledDepartureTime(flight);
          const terminal = getTerminalDisplay(flight);
          const gate = getGateDisplay(flight);
          const mapping = resolveDepartureMapping(flight.gateNumber, flight.aircraftParkingPosition);
          const countdown = getFlightCountdown(flight, now);
          const conflict = getFlightGateConflict(flight, allFlights || flights);

          const handleQuickMapClick = (e: React.MouseEvent) => {
            e.stopPropagation();
            if (onQuickMap) {
              onQuickMap(flight.aircraftParkingPosition, flight.gateNumber, 'Departure', flight.flightNumber);
            }
          };

          const countdownText = formatCustomCountdown(
            flight,
            countdown,
            store.operationalSettings.countdownFormat || 'relative'
          );
          const isUrgentFlash =
            store.operationalSettings.flashUrgentCountdown &&
            !countdown.isCompleted &&
            countdown.minutes >= 0 &&
            countdown.minutes <= 15;
          const isImminent =
            store.operationalSettings.highlightImminentArrivals &&
            !countdown.isCompleted &&
            countdown.minutes >= 0 &&
            countdown.minutes <= (store.operationalSettings.imminentThresholdMinutes || 30);

          return (
            <div
              key={`${flight.aodbUniqueField || flight.flightNumber || 'mdep'}-${idx}`}
              onClick={() => setSelectedFlight(flight)}
              className={`flight-card-container flight-card-item flight-feed-interactive rounded-xl border border-[var(--theme-border)] shadow-lg transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer ${
                fontScale === 'sm'
                  ? 'p-2.5 space-y-1.5'
                  : fontScale === 'lg'
                  ? 'p-4 space-y-3'
                  : 'p-3.5 space-y-2.5'
              } hover:bg-[var(--theme-hover)] ${
                isImminent ? 'bg-amber-500/10 border-l-2 border-l-amber-500' : 'bg-[var(--theme-card)]'
              }`}
            >
              {/* Card Header: Flight, Airline, Status */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className={`font-mono text-[var(--theme-text)] bg-[var(--theme-card-secondary)] rounded border border-[var(--theme-border)] font-bold ${
                      fontScale === 'sm'
                        ? 'text-xs px-1.5 py-0.5'
                        : fontScale === 'lg'
                        ? 'text-base px-2.5 py-1 font-black'
                        : 'text-sm px-2 py-0.5'
                    }`}>
                      {formatFlightNumber(flight.flightNumber)}
                    </span>
                    <span className={`font-medium truncate ${
                      fontScale === 'sm'
                        ? 'text-[10px] text-[var(--theme-text-secondary)] max-w-[100px]'
                        : fontScale === 'lg'
                        ? 'text-sm font-semibold text-[var(--theme-text)] max-w-[150px]'
                        : 'text-xs text-[var(--theme-text-secondary)] max-w-[120px]'
                    }`}>
                      {flight.airlineName || '—'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className={`rounded-full font-semibold ${
                      fontScale === 'sm'
                        ? 'text-[10px] px-1.5 py-0.5'
                        : fontScale === 'lg'
                        ? 'text-xs px-2.5 py-1 font-bold'
                        : 'text-xs px-2 py-0.5'
                    } ${getStatusStyle(flight.flightStatus)}`}>
                      {formatFlightStatusDisplay(flight)}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 text-[var(--theme-text-secondary)]" />
                  </div>
                </div>
                {/* Saved Placard History & Remarks */}
                {(() => {
                  const history = getFlightPlacardHistory(flight.flightNumber, flights);
                  if (history.length === 0) return null;
                  const isExpanded = !!expandedFlights[flight.flightNumber];
                  return (
                    <div className="flex flex-col gap-1">
                      <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            validateShowHistoryAgainstMasterRecord(flight.flightNumber, flights);
                            setExpandedFlights(prev => ({ ...prev, [flight.flightNumber]: !prev[flight.flightNumber] }));
                          }}
                          className="text-[10px] text-amber-500 hover:text-amber-400 underline font-mono cursor-pointer text-left"
                      >
                          {isExpanded ? 'Hide History' : `Show History (${history.length})`}
                      </button>
                      {isExpanded && history.slice(0, 5).map((item, hIdx) => {
                        const matchIb = item.arrangementName.match(/I\/B\s*([A-Z0-9]+)/i);
                        const ibText = matchIb ? `I/B ${matchIb[1]}` : item.arrangementName;
                        const syncedArrangement = {
                          ...item.arrangement,
                          flights: (item.arrangement.flights || []).map((fe) =>
                            fe.flightNumber === item.entry.flightNumber ? item.entry : fe
                          ),
                        };
                        return (
                          <button
                            key={`${item.arrangementId}-${hIdx}`}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              validateShowHistoryAgainstMasterRecord(flight.flightNumber, flights);
                              setPreviewModalArrangement(syncedArrangement);
                            }}
                            className="flight-feed-interactive w-full flex items-center gap-2 p-2 rounded-lg bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] hover:border-amber-500/50 hover:bg-[var(--theme-hover)] hover:scale-105 transition-all duration-200 ease-in-out cursor-pointer text-left shadow-lg group"
                            title="Click to view placard preview, reprint or edit"
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping shrink-0" />
                            <span className="font-bold text-[var(--theme-text)]">Placard {ibText}</span>
                            {item.masterGate && (
                              <span className="px-1 rounded bg-sky-500/15 text-sky-400 text-[10px]">Gate {item.masterGate}</span>
                            )}
                            {item.entry.destinationCode && (
                              <span className="px-1 rounded bg-amber-500/20 text-amber-500 text-[10px]">TO {item.entry.destinationCode}</span>
                            )}
                            {item.entry.remarks && (
                              <span className="px-1 rounded bg-rose-500/20 text-rose-500 font-bold uppercase text-[9px]">{item.entry.remarks}</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              {/* Destination Route with relocated countdown next to DXB (e.g. DXB = Departs in 6m) */}
              <div className={`flex items-center justify-between font-semibold bg-[var(--theme-card-secondary)] rounded-xl border border-[var(--theme-border)] gap-2 ${
                fontScale === 'sm'
                  ? 'p-2 text-[11px]'
                  : fontScale === 'lg'
                  ? 'p-3 text-sm'
                  : 'p-2.5 text-xs'
              }`}>
                <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                  <div className={`text-sky-500 font-mono font-bold flex items-center gap-1 shrink-0 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)] ${
                    fontScale === 'sm' ? 'px-1.5 py-0.5 text-[10px]' : fontScale === 'lg' ? 'px-2.5 py-1 text-sm' : 'px-2 py-1 text-xs'
                  }`}>
                    <PlaneTakeoff className={fontScale === 'sm' ? 'w-3 h-3 text-sky-500' : fontScale === 'lg' ? 'w-4 h-4 text-sky-500' : 'w-3.5 h-3.5 text-sky-500'} />
                    <span>DXB</span>
                  </div>
                  <span className="text-[var(--theme-text-secondary)] font-mono font-bold">=</span>
                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono font-bold border whitespace-nowrap ${
                      fontScale === 'sm' ? 'text-[9px]' : fontScale === 'lg' ? 'text-[11px]' : 'text-[10px]'
                    } ${getCountdownTierStyle(countdown.tier).badge} ${isUrgentFlash ? 'animate-pulse ring-1 ring-rose-500/50' : ''}`}
                  >
                    <span className="text-[10px] leading-none">{countdown.icon}</span>
                    <span>{countdownText}</span>
                  </span>
                </div>

                {(() => {
                  const resolved = FlightRoutingService.resolveFlightRecord(flight);
                  const displayCode =
                    resolved.canonicalRouting && resolved.canonicalRouting !== '____'
                      ? resolved.canonicalRouting
                      : flight.destination_iata || '';
                  const displayName =
                    resolved.fullDestinationDisplay && resolved.fullDestinationDisplay !== 'Destination Not Available'
                      ? resolved.fullDestinationDisplay
                      : flight.destinationName || '';
                  return (
                    <div className="flex flex-col text-[var(--theme-text)] text-right min-w-0 flex-1">
                      <span className={`truncate ${
                        fontScale === 'sm'
                          ? 'text-[10px] text-[var(--theme-text-secondary)] font-medium'
                          : fontScale === 'lg'
                          ? 'text-sm text-[var(--theme-text)] font-bold'
                          : 'text-xs text-[var(--theme-text-secondary)] font-medium'
                      }`}>
                        {displayName || '—'}
                      </span>
                      <div className="flex items-center justify-end gap-1.5 flex-wrap mt-0.5">
                        {displayCode && (
                          <span className={`text-sky-500 font-mono font-black tracking-wider ${
                            fontScale === 'sm'
                              ? 'text-xs'
                              : fontScale === 'lg'
                              ? 'text-sm font-black'
                              : 'text-xs'
                          }`}>
                            {displayCode}
                          </span>
                        )}
                        {fontScale === 'lg' && displayName && (
                          <span className="text-[var(--theme-text-secondary)] font-mono text-xs font-semibold">
                            - {displayName}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Key Operational Details Grid */}
              <div className={`grid grid-cols-2 gap-2 font-mono ${
                fontScale === 'sm' ? 'text-[10px]' : fontScale === 'lg' ? 'text-xs' : 'text-[11px]'
              }`}>
                {/* Gate & Stand */}
                <div className={`p-2 rounded border ${
                  conflict.hasConflict
                    ? 'bg-rose-500/10 border-rose-500/60 ring-1 ring-rose-500/30'
                    : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)]'
                }`}>
                  <div className={`flex items-center justify-between uppercase ${
                    fontScale === 'sm' ? 'text-[8px]' : fontScale === 'lg' ? 'text-[10px] font-bold' : 'text-[9px]'
                  }`}>
                    <span className="text-[var(--theme-text-secondary)]">Gate / Stand</span>
                    {conflict.hasConflict && (
                      <span className="text-rose-500 font-bold flex items-center gap-0.5 animate-pulse" title={conflict.detailMessage}>
                        <AlertTriangle className="w-3 h-3 shrink-0 text-rose-500" />
                        <span>{conflict.arrivingFlightNumber ? `Arr ${conflict.arrivingFlightNumber}` : 'Conflict'} ({conflict.timeGapMinutes}m)</span>
                      </span>
                    )}
                  </div>
                  <div className={`font-bold text-sky-500 truncate mt-0.5 ${
                    fontScale === 'sm' ? 'text-xs' : fontScale === 'lg' ? 'text-sm font-black' : 'text-xs'
                  }`}>
                    {(() => {
                      const actualGate = cleanGateOrStand(flight.gateNumber);
                      const mappedGate = cleanGateOrStand(mapping.gate);
                      const rawGate = actualGate || mappedGate;
                      if (rawGate && rawGate.toLowerCase() !== 'remote') {
                        const clean = rawGate.replace(/^gate\s*/i, '');
                        return fontScale === 'sm' ? clean : `Gate ${clean}`;
                      }
                      if (mapping.isRemote) {
                        return fontScale === 'sm' ? 'Remote' : 'Remote Gate';
                      }
                      return fontScale === 'sm' ? '—' : 'Gate Unassigned';
                    })()}
                  </div>
                  <div className={`text-amber-500 truncate ${
                    fontScale === 'sm' ? 'text-[9px]' : fontScale === 'lg' ? 'text-xs font-bold' : 'text-[10px]'
                  }`}>
                    {(() => {
                      const standVal = cleanGateOrStand(flight.aircraftParkingPosition || mapping.stand);
                      if (standVal && standVal.toLowerCase() !== 'remote') {
                        const clean = standVal.replace(/^stand\s*/i, '');
                        return fontScale === 'sm' ? clean : `Stand ${clean}`;
                      }
                      if (mapping.isRemote) {
                        return <span className="text-emerald-500 font-bold">Remote Stand</span>;
                      }
                      return fontScale === 'sm' ? '—' : 'Stand —';
                    })()}
                  </div>
                </div>

                {/* Concourse */}
                <div className="p-2 bg-[var(--theme-card-secondary)] rounded border border-[var(--theme-border)]">
                  <div className={`text-[var(--theme-text-secondary)] uppercase ${
                    fontScale === 'sm' ? 'text-[8px]' : fontScale === 'lg' ? 'text-[10px] font-bold' : 'text-[9px]'
                  }`}>Concourse</div>
                  {isCancelledFlight(flight) ? (
                    <div className="font-bold text-rose-500 mt-0.5 flex items-center gap-1 text-[10px] font-mono">
                      <Clock className="w-3 h-3 text-rose-500 shrink-0" />
                      <span>Cancelled at {getCancelledTime(flight)}</span>
                    </div>
                  ) : (
                    <div className={`font-bold text-sky-500 mt-0.5 flex items-center gap-1 ${
                      fontScale === 'sm' ? 'text-[10px]' : fontScale === 'lg' ? 'text-sm font-black' : 'text-xs'
                    }`}>
                      <MapPin className={fontScale === 'sm' ? 'w-2.5 h-2.5 shrink-0' : fontScale === 'lg' ? 'w-3.5 h-3.5 shrink-0' : 'w-3 h-3 shrink-0'} />
                      <span>{mapping.departureConcourse === 'Terminal 2' ? 'Terminal 2' : (mapping.departureConcourse ? (fontScale === 'sm' ? mapping.departureConcourse : `Conc ${mapping.departureConcourse}`) : 'Unmapped')}</span>
                    </div>
                  )}
                  <div className={`text-[var(--theme-text-secondary)] ${
                    fontScale === 'sm' ? 'text-[9px]' : fontScale === 'lg' ? 'text-xs font-semibold' : 'text-[10px]'
                  }`}>{terminal}</div>
                </div>

                {/* Times GST */}
                <div className="col-span-2 p-2 bg-[var(--theme-card-secondary)] rounded border border-[var(--theme-border)] flex items-center justify-between gap-2">
                  <div className={`text-[var(--theme-text-secondary)] uppercase truncate ${
                    fontScale === 'sm' ? 'text-[8px]' : fontScale === 'lg' ? 'text-[10px] font-bold' : 'text-[9px]'
                  }`}>Sched / Actual</div>
                  <div className="flex items-baseline gap-1.5 flex-wrap">
                    <span className={`text-[var(--theme-text)] font-bold ${
                      fontScale === 'sm' ? 'text-[10px]' : fontScale === 'lg' ? 'text-sm font-black' : 'text-xs'
                    }`}>{sched.time}</span>
                    <span className={`${
                      fontScale === 'sm' ? 'text-[9px]' : fontScale === 'lg' ? 'text-xs font-bold' : 'text-[10px]'
                    } ${actual.isActual ? 'text-emerald-500 font-bold' : 'text-sky-500'}`}>
                      {actual.time} {actual.isActual ? '(Act)' : '(Est)'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
        {visibleFlights.length === 0 && (
          <div className="p-8 text-center text-[var(--theme-text-secondary)] font-mono text-xs">
            <Filter className="w-6 h-6 text-[var(--theme-text-secondary)] mx-auto mb-2" />
            <p className="font-sans font-semibold text-[var(--theme-text-secondary)]">
              {isGlobalSearchActive
                ? 'Flight Not Found'
                : flights.length === 0
                ? 'No live departures matching active shift or airline filters.'
                : `No departures matching Gate Concourse "${activeConcourseLabel}" and status "${activeStatusLabel}".`}
            </p>
            {(showLoadedOnly || selectedConcourses.length > 0 || selectedStatuses.length > 0) && (
              <button
                onClick={() => {
                  handleSelectAllConcourses();
                  handleSelectAllStatuses();
                }}
                className="mt-2 px-3 py-1 rounded bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-sky-500 text-xs font-semibold cursor-pointer border border-[var(--theme-border)]"
              >
                Reset Departure Filters
              </button>
            )}
          </div>
        )}
      </div>

      {/* Load More Footer */}
      {visibleFlights.length < filteredFlights.length && (
        <div className="p-3 border-t border-[var(--theme-border)] bg-[var(--theme-toolbar)] flex items-center justify-center">
          <button
            onClick={() => setDisplayCount((prev) => prev + 50)}
            className="flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] rounded-lg transition-colors border border-[var(--theme-border)] cursor-pointer"
          >
            <ChevronDown className="w-3.5 h-3.5" />
            Show More Departures ({filteredFlights.length - visibleFlights.length} remaining)
          </button>
        </div>
      )}

      {/* Flight Details Full Inspector Modal */}
      <FlightDetailsModal
        flight={selectedFlight}
        allFlights={allFlights && allFlights.length > 0 ? allFlights : flights}
        isOpen={!!selectedFlight}
        onClose={() => setSelectedFlight(null)}
        onQuickMap={onQuickMap}
      />

      {/* Saved Placard Preview, Reprint & Edit Modal */}
      <SavedPlacardModal
        isOpen={Boolean(previewModalArrangement)}
        onClose={() => setPreviewModalArrangement(null)}
        arrangement={previewModalArrangement}
        onEdit={(arr) => {
          setPlacardPrefillArrangement(arr);
          try {
            openTool(PAGING_PLACARD_TOOL_ID);
          } catch (e) {
            console.warn('Could not open placard tool', e);
          }
        }}
      />
    </div>
  );
};

export const DeparturesPanel = React.memo(DeparturesPanelComponent);
