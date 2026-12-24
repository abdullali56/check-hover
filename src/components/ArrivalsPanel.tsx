import React, { useEffect, useMemo, useState } from 'react';
import { ArrivalArea, DxbRawFlight, ShiftType } from '../types/flight';
import { compareFlightCountdown, getActualArrivalTime, getCountdownTierStyle, getFlightAfterShiftStatus, getFlightCountdown, getGateDisplay, getScheduledArrivalTime, getTerminalDisplay, parseDxbFlightDateTime, formatCustomCountdown, filterCompletedFlights, formatFlightStatusDisplay, getFlightGateConflict, sortFlightsByCountdown, cleanGateOrStand, isFlightEarly, getEarlyMinutes, formatFlightNumber, isFlightOutsideSelectedShift } from '../utils/flightUtils';
import { resolveArrivalMapping } from '../utils/standGateMapping';
import { StandGateStore, useStandGateStore } from '../utils/standGateStore';
import { EmptyOrUnavailable } from './EmptyOrUnavailable';
import { FlightDetailsModal } from './FlightDetailsModal';
import { PlaneLanding, ArrowUpDown, ChevronDown, ChevronRight, MapPin, Edit3, PlusCircle, ExternalLink, Clock, Building2, AlertTriangle, Filter, Radio, Check, CheckSquare, Square, FileText, X } from 'lucide-react';
import { getFlightPlacardHistory } from '../utils/placardHistoryUtils';
import { SavedPlacardModal } from './placard/SavedPlacardModal';
import { SavedArrangement } from '../types/placard';
import { setPlacardPrefillArrangement, usePlacardBuilderSelection } from '../utils/liveFlightsStore';
import { useFloatingWorkspace } from './floating/FloatingWindowManager';
import { PAGING_PLACARD_TOOL_ID } from './floating/ToolRegistry';
import { MobileFontScaleControl } from './MobileFontScaleControl';
import { useMobileFontScale } from '../utils/useMobileFontScale';
import { useDXBTheme } from '../utils/themeSystem';
import { UserPreferencesStore } from '../utils/userPreferencesStore';
import { AoccFilterGrid } from './AoccFilterGrid';
import { NotebookTextTool } from './floating/NotebookTextTool';

interface ArrivalsPanelProps {
  flights: DxbRawFlight[];
  allFlights?: DxbRawFlight[];
  feedUnavailable?: boolean;
  onRetry?: () => void;
  hideArrived?: boolean;
  onToggleHideArrived?: () => void;
  onQuickMap?: (stand?: string, gate?: string, direction?: 'Arrival' | 'Departure', flightNumber?: string) => void;
  isAoccOverview?: boolean;
  shiftFilter?: ShiftType;
  isGlobalSearchActive?: boolean;
}

export type SelectableArrivalArea = ArrivalArea | 'Unmapped';
// Arrival Area buttons with display label. Internal value for F stays 'Concourse F'.
// Terminal 1 / Terminal 2 only in tooltip help text, as in Departures.
export const ARRIVAL_AREA_LABELS: Record<SelectableArrivalArea, string> = {
  Alpha: 'Alpha',
  Golf: 'Golf',
  H1: 'H1',
  Juliet: 'Juliet',
  Charlie: 'Charlie',
  Remote: 'Remote',
  'Concourse D': 'Concourse D',
  'Concourse F': 'Concourse F',
  Unmapped: 'Unmapped',
};
export function arrivalAreaTerminalHelp(area: SelectableArrivalArea): string {
  if (area === 'Concourse D') return ' (Terminal 1)';
  if (area === 'Concourse F') return ' (Terminal 2)';
  return '';
}
function arrivalAreaButtonTitle(area: SelectableArrivalArea, count: number, isSelected: boolean): string {
  const label = `${ARRIVAL_AREA_LABELS[area]}${arrivalAreaTerminalHelp(area)}`;
  return `${isSelected ? 'Selected' : 'Toggle'}: ${label} (${count} arriving flights)`;
}
export const ALL_SELECTABLE_ARRIVAL_AREAS: SelectableArrivalArea[] = [
  'Alpha',
  'Golf',
  'H1',
  'Juliet',
  'Charlie',
  'Remote',
  'Concourse D',
  'Concourse F',
  'Unmapped',
];

// AOCC Overview grid order: Row 1 [ALL, Alpha, Golf, Remote], Row 2 [H1, Juliet, Charlie, Concourse D], Row 3 [Concourse F, Unmapped]
export const AOCC_ARRIVAL_AREA_GRID_ORDER: SelectableArrivalArea[] = [
  'Alpha',
  'Golf',
  'Remote',
  'H1',
  'Juliet',
  'Charlie',
  'Concourse D',
  'Concourse F',
  'Unmapped',
];

const ArrivalsPanelComponent: React.FC<ArrivalsPanelProps> = ({
  flights,
  allFlights,
  feedUnavailable,
  onRetry,
  hideArrived,
  onToggleHideArrived,
  onQuickMap,
  isAoccOverview = false,
  shiftFilter = 'CURRENT',
  isGlobalSearchActive = false,
}) => {
  const store = useStandGateStore();
  const { userId } = useDXBTheme();
  const { openTool } = useFloatingWorkspace();
  const [displayCount, setDisplayCount] = useState<number>(isAoccOverview ? 25 : 100);
  const [overviewFiltersOpen, setOverviewFiltersOpen] = useState<boolean>(()=>{ try { return localStorage.getItem('dxb_aocc_arr_filters_open')==='1'; } catch { return false; } });
  const toggleOverviewFilters = () => setOverviewFiltersOpen((v)=>{ const n=!v; try { localStorage.setItem('dxb_aocc_arr_filters_open', n?'1':'0'); } catch {} return n; });
  const [sortField, setSortField] = useState<'countdown' | 'time' | 'flight' | 'status' | 'area'>('countdown');
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const [notesOpen, setNotesOpen] = useState<boolean>(() => { try { const v = localStorage.getItem('dxb_arrivals_notes_open'); return v === null ? true : v === '1'; } catch { return true; } });
  const toggleNotes = () => setNotesOpen((v) => { const n = !v; try { localStorage.setItem('dxb_arrivals_notes_open', n ? '1' : '0'); } catch {} return n; });

  // Multi-Area Selection State: empty array represents ALL areas visible
  const [selectedAreas, setSelectedAreas] = useState<SelectableArrivalArea[]>(() => {
    try {
      const persisted = UserPreferencesStore.getSelectedArrivalAreas(userId) as SelectableArrivalArea[];
      if (Array.isArray(persisted) && persisted.length > 0) {
        return persisted;
      }
      if (typeof sessionStorage !== 'undefined') {
        const sessionSaved = sessionStorage.getItem(`dxb_arrivals_areas_${userId || 'guest'}`);
        if (sessionSaved) {
          const parsed = JSON.parse(sessionSaved);
          if (Array.isArray(parsed)) return parsed;
        }
      }
    } catch {}
    return [];
  });

  // Re-sync selected areas when active user session changes
  useEffect(() => {
    const persisted = UserPreferencesStore.getSelectedArrivalAreas(userId) as SelectableArrivalArea[];
    setSelectedAreas(persisted);
  }, [userId]);

  const toggleArea = (area: SelectableArrivalArea) => {
    setSelectedAreas((prev) => {
      let next: SelectableArrivalArea[];
      if (prev.includes(area)) {
        next = prev.filter((a) => a !== area);
      } else {
        next = [...prev, area];
      }
      UserPreferencesStore.setSelectedArrivalAreas(next, userId);
      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem(`dxb_arrivals_areas_${userId || 'guest'}`, JSON.stringify(next));
        }
      } catch {}
      return next;
    });
  };

  const handleSelectAllAreas = () => {
    setSelectedAreas([]);
    UserPreferencesStore.setSelectedArrivalAreas([], userId);
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(`dxb_arrivals_areas_${userId || 'guest'}`, JSON.stringify([]));
      }
    } catch {}
  };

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
  const [selectedFlight, setSelectedFlight] = useState<DxbRawFlight | null>(null);
  const [previewModalArrangement, setPreviewModalArrangement] = useState<SavedArrangement | null>(null);
  const [now, setNow] = useState<number>(Date.now());
  const { selectedInbound, setSelectedInbound } = usePlacardBuilderSelection();
  const [expandedFlights, setExpandedFlights] = useState<Record<string, boolean>>({});
  const [fontScale] = useMobileFontScale();

  // Periodically refresh countdown every 30 seconds
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  // Apply hide completed & overdue filtering (default +10m threshold) if hideArrived is enabled
  const autoHideThreshold = store.operationalSettings.autoHideThresholdMinutes ?? 10;
  const activeFlights = useMemo(() => {
    if (isGlobalSearchActive) return flights;
    return hideArrived
      ? filterCompletedFlights(flights, true, autoHideThreshold, now)
      : flights;
  }, [flights, hideArrived, autoHideThreshold, now, isGlobalSearchActive]);

  // Dynamic available statuses from active arrivals including Early, Cancelled, Estimated, Delayed, etc.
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
      if (isFlightEarly(f)) set.add('Early');
    });
    const list = Array.from(set).filter((s) => s.trim().length > 0).sort();
    if (list.includes('Early')) {
      return ['Early', ...list.filter((s) => s !== 'Early')];
    }
    return list;
  }, [activeFlights]);

  // Live flight counts per Flight Status
  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: activeFlights.length };
    activeFlights.forEach((f) => {
      const displayStatus = formatFlightStatusDisplay(f);
      const statusKey = (displayStatus.startsWith('D +') || displayStatus.toLowerCase().includes('delayed')) ? 'Delayed' : displayStatus;
      counts[statusKey] = (counts[statusKey] || 0) + 1;
      if (isFlightEarly(f) && displayStatus !== 'Early') {
        counts['Early'] = (counts['Early'] || 0) + 1;
      }
    });
    return counts;
  }, [activeFlights]);

  // Live flight counts per Arrival Area (matching Departures Live Feed design)
  const areaCounts = useMemo(() => {
    const counts: Record<SelectableArrivalArea, number> = {
      Alpha: 0,
      Golf: 0,
      H1: 0,
      Juliet: 0,
      Charlie: 0,
      Remote: 0,
      'Concourse D': 0,
      'Concourse F': 0,
      Unmapped: 0,
    };
    activeFlights.forEach((f) => {
      const mapping = resolveArrivalMapping(f.aircraftParkingPosition, f.gateNumber, f.aircraftTerminal);
      const area = (mapping.arrivalArea || 'Unmapped') as SelectableArrivalArea;
      if (counts[area] !== undefined) {
        counts[area]++;
      } else {
        counts.Unmapped++;
      }
    });
    return counts;
  }, [activeFlights]);

  // Filter by Multi-Selected Arrival Areas and Flight Status (including Early arrival filter)
  const filteredFlights = useMemo(() => {
    if (isGlobalSearchActive) return activeFlights;
    return activeFlights.filter((f) => {
      if (selectedAreas.length > 0) {
        const mapping = resolveArrivalMapping(f.aircraftParkingPosition, f.gateNumber, f.aircraftTerminal);
        const area = (mapping.arrivalArea || 'Unmapped') as SelectableArrivalArea;
        if (!selectedAreas.includes(area)) {
          return false;
        }
      }
      if (selectedStatuses.length > 0) {
        const displayStatus = formatFlightStatusDisplay(f);
        const isDelayed = displayStatus.startsWith('D +') || displayStatus.toLowerCase().includes('delayed');
        const matchesAnyStatus = selectedStatuses.some((status) => {
          const normalized = status.toLowerCase();
          if (normalized === 'early') {
            return isFlightEarly(f) || displayStatus.toLowerCase() === 'early';
          }
          if (normalized === 'delayed') {
            return isDelayed;
          }
          if (normalized === 'estimated') {
            // Exclude early flights from estimated count if strictly 'Estimated' is selected
            return !isFlightEarly(f) && displayStatus.toLowerCase() === 'estimated';
          }
          return displayStatus.toLowerCase() === normalized;
        });
        if (!matchesAnyStatus) return false;
      }
      return true;
    });
  }, [activeFlights, selectedAreas, selectedStatuses, isGlobalSearchActive]);

  // Sort arrivals accurately - default by less countdown on top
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
        const timeA = parseDxbFlightDateTime(a.scheduledOnblockTime)?.getTime() || 0;
        const timeB = parseDxbFlightDateTime(b.scheduledOnblockTime)?.getTime() || 0;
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
      if (sortField === 'area') {
        const mapA = resolveArrivalMapping(a.aircraftParkingPosition, a.gateNumber, a.aircraftTerminal).arrivalArea || 'ZZZ';
        const mapB = resolveArrivalMapping(b.aircraftParkingPosition, b.gateNumber, b.aircraftTerminal).arrivalArea || 'ZZZ';
        return sortAsc ? mapA.localeCompare(mapB) : mapB.localeCompare(mapA);
      }
      return 0;
    });
  }, [filteredFlights, sortField, sortAsc, now]);

  if (feedUnavailable) {
    return <EmptyOrUnavailable mode="unavailable" onRetry={onRetry} />;
  }

  const visibleFlights = sortedFlights.slice(0, displayCount);

  const toggleSort = (field: 'countdown' | 'time' | 'flight' | 'status' | 'area') => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  const getStatusStyle = (status?: string) => {
    const s = (status || '').toLowerCase();
    if (s.includes('early')) {
      return 'text-emerald-500 font-bold bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/30';
    }
    if (s.includes('arrived') || s.includes('landed')) {
      return 'text-emerald-500 font-semibold bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/30';
    }
    if (s.includes('delayed') || s.includes('delay') || s.includes('+') || s.includes('d +')) {
      return 'text-amber-500 font-black tracking-wide bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/30';
    }
    if (s.includes('cancelled')) {
      return 'text-rose-500 font-semibold line-through bg-rose-500/10 px-2 py-0.5 rounded border border-rose-500/30';
    }
    if (s.includes('estimated')) {
      return 'text-sky-500 font-medium bg-sky-500/10 px-2 py-0.5 rounded border border-sky-500/30';
    }
    return 'text-[var(--theme-text-secondary)] font-medium';
  };

  return (
    <div
      data-design-id="arrivals-live-feed"
      data-design-name="Arrivals Feed"
      data-design-type="Card"
      data-design-path="DXB OPS → Arrivals Module → Arrivals Feed"
      className="flight-card-container bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)] shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out overflow-hidden flex flex-col h-full w-full max-w-full min-w-0"
    >
      {/* Panel Header */}
      <div className="px-3 py-2.5 sm:px-6 sm:py-3.5 border-b border-[var(--theme-border)] bg-[var(--theme-header-bg)] flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-md bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-500">
              <PlaneLanding className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-bold tracking-tight font-sans text-[var(--theme-text)]">
                  Arrivals Live Feed
                </h2>
                <MobileFontScaleControl />
              </div>
            </div>
          </div>

          {/* Header Actions */}
          <div className="flex items-center gap-3">
            {!isAoccOverview && (
              <button
                type="button"
                onClick={toggleNotes}
                aria-pressed={notesOpen}
                className={`min-h-[32px] px-2 py-1 text-xs font-semibold rounded border transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                  notesOpen
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-500 font-bold'
                    : 'bg-[var(--theme-toolbar)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                }`}
                title={notesOpen ? 'Hide Notebook.txt panel' : 'Show Notebook.txt panel'}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{notesOpen ? 'Hide Notebook.txt' : 'Show Notebook.txt'}</span>
              </button>
            )}
            {onToggleHideArrived && (
              <button
                onClick={onToggleHideArrived}
                className={`px-2 py-0.5 text-xs font-semibold rounded border transition-colors whitespace-nowrap ${
                  hideArrived
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-500 font-bold'
                    : 'bg-[var(--theme-toolbar)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                }`}
              >
                {hideArrived ? 'Arrived Hidden' : 'Hide Arrived'}
              </button>
            )}
            <div className="text-xs font-mono text-[var(--theme-text-secondary)]">
              Showing {Math.min(visibleFlights.length, filteredFlights.length)} of {filteredFlights.length}
            </div>
          </div>
        </div>

        {/* Filters Bar: Arrival Area & Flight Status - Stacked 2 by 2 */}
        <div
          data-design-id="arrivals-filter-panel"
          data-design-name="Filter Panel"
          data-design-type="Panel"
          data-design-path="DXB OPS → Arrivals Module → Arrivals Live Feed → Filter Panel"
          className="flex flex-col gap-2.5 pt-2 border-t text-xs border-[var(--theme-border)]"
        >
          {isAoccOverview && (
            <button type="button" onClick={toggleOverviewFilters} aria-expanded={overviewFiltersOpen} aria-label="Arrival filters" className="min-h-[36px] w-full sm:w-auto sm:self-start max-w-full flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs text-[var(--theme-text)] hover:bg-emerald-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer">
              <span>Arrival area: <strong>{selectedAreas.length===0 ? `All (${activeFlights.length})` : selectedAreas.join(', ')}</strong> · Status: <strong>{selectedStatuses.length===0 ? `All (${activeFlights.length})` : selectedStatuses.join(', ')}</strong></span>
              <span className="font-semibold text-emerald-600 shrink-0">{overviewFiltersOpen ? 'Hide filters ⌃' : 'Change filters ⌄'}</span>
            </button>
          )}
          {(!isAoccOverview || overviewFiltersOpen) && (<>
          {/* Row 1: Arrival Area Multi-Select Filters */}
          {isAoccOverview ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span
                  className="text-[11px] font-mono font-bold uppercase px-2.5 py-1 rounded-lg border flex items-center gap-1.5 shrink-0 shadow-sm w-fit text-emerald-500 bg-emerald-500/10 border-emerald-500/30"
                  title="Filter arrivals by apron parking area (multi-select supported)"
                >
                  <MapPin className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Arrival Area</span>
                </span>
                {selectedAreas.length > 0 && (
                  <div
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono font-bold bg-emerald-500/15 border border-emerald-500/40 text-emerald-500"
                    title={`Total visible arrivals across [${selectedAreas.join(' + ')}]: ${filteredFlights.length} flights`}
                  >
                    <span className="uppercase tracking-wider">Total Visible:</span>
                    <span className="px-1.5 py-0.2 rounded-full font-mono font-black text-[11px] bg-emerald-600 text-[var(--theme-on-accent)] shadow-sm">
                      {filteredFlights.length}
                    </span>
                  </div>
                )}
              </div>

              {/* Fixed 2-Row Operational Grid (Desktop: 4x2, Tablet/Mobile: 2-col responsive, Zero Horizontal Scroll) */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-1.5 p-1.5 rounded-lg border shadow-sm bg-[var(--theme-toolbar)] border-[var(--theme-border)] w-full">
                {/* ALL Button */}
                <button
                  type="button"
                  onClick={handleSelectAllAreas}
                  className={`flight-feed-interactive px-2.5 py-1.5 text-xs font-semibold rounded-md transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer flex items-center justify-between gap-1.5 select-none min-w-0 ${
                    selectedAreas.length === 0
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-[var(--theme-on-accent)] font-bold shadow-sm border border-emerald-500'
                      : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] bg-[var(--theme-card)]'
                  }`}
                  title={
                    selectedAreas.length === 0
                      ? `All Areas Active (${activeFlights.length} flights)`
                      : `Click ALL to select all areas (${activeFlights.length} flights)`
                  }
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    {selectedAreas.length === 0 ? (
                      <CheckSquare className="w-3.5 h-3.5 text-[var(--theme-on-accent)] shrink-0" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-[var(--theme-text-secondary)] shrink-0 opacity-70" />
                    )}
                    <span className={`uppercase truncate ${selectedAreas.length === 0 ? 'text-[var(--theme-on-accent)] font-bold' : ''}`}>
                      ALL
                    </span>
                  </span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono shrink-0 ${
                      selectedAreas.length === 0
                        ? 'bg-[var(--theme-card)] text-emerald-500 font-bold'
                        : 'bg-[var(--theme-badge-bg)] text-[var(--theme-text-secondary)] font-medium'
                    }`}
                  >
                    {activeFlights.length}
                  </span>
                </button>

                {/* Row 1: ALPHA, GOLF, REMOTE | Row 2: H1, JULIET, CHARLIE, UNMAPPED */}
                {AOCC_ARRIVAL_AREA_GRID_ORDER.map((area) => {
                  const isSelected = selectedAreas.includes(area);
                  const count = areaCounts[area] || 0;
                  return (
                    <button
                      key={area}
                      type="button"
                      onClick={() => toggleArea(area)}
                      className={`flight-feed-interactive px-2.5 py-1.5 text-xs font-semibold rounded-md transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer flex items-center justify-between gap-1.5 select-none min-w-0 ${
                        isSelected
                          ? 'bg-emerald-600 hover:bg-emerald-500 text-[var(--theme-on-accent)] font-bold shadow-sm border border-emerald-500'
                          : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] bg-[var(--theme-card)]'
                      }`}
                      title={arrivalAreaButtonTitle(area, count, isSelected)}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        {isSelected ? (
                          <CheckSquare className="w-3.5 h-3.5 text-[var(--theme-on-accent)] shrink-0" />
                        ) : (
                          <Square className="w-3.5 h-3.5 text-[var(--theme-text-secondary)] shrink-0 opacity-70" />
                        )}
                        <span className={`uppercase truncate ${isSelected ? 'text-[var(--theme-on-accent)] font-bold' : ''}`}>
                          {ARRIVAL_AREA_LABELS[area]}
                        </span>
                      </span>
                      <span
                        className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono shrink-0 ${
                          isSelected
                            ? 'bg-[var(--theme-card)] text-emerald-500 font-bold'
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
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <span
                className="text-[11px] font-mono font-bold uppercase px-2.5 py-1 rounded-lg border flex items-center gap-1.5 shrink-0 shadow-sm w-fit text-emerald-500 bg-emerald-500/10 border-emerald-500/30"
                title="Filter arrivals by apron parking area (multi-select supported)"
              >
                <MapPin className="w-3.5 h-3.5 text-emerald-500" />
                <span>Arrival Area:</span>
              </span>
              <div className="flex items-center gap-1.5 p-1 rounded-lg border shadow-sm bg-[var(--theme-toolbar)] border-[var(--theme-border)] overflow-x-auto scrollbar-thin max-w-full min-w-0">
                {/* ALL Button: Click ALL clears custom selection and displays all flights */}
                <button
                  type="button"
                  onClick={handleSelectAllAreas}
                  className={`flight-feed-interactive px-2.5 py-1 text-xs font-semibold rounded-md transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer flex items-center gap-1.5 shrink-0 whitespace-nowrap select-none ${
                    selectedAreas.length === 0
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white font-bold shadow-sm border border-emerald-500'
                      : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] bg-[var(--theme-card)]'
                  }`}
                  title={
                    selectedAreas.length === 0
                      ? `All Areas Active (${activeFlights.length} flights)`
                      : `Click ALL to clear custom area selection and show all ${activeFlights.length} flights`
                  }
                >
                  {selectedAreas.length === 0 ? (
                    <CheckSquare className="w-3.5 h-3.5 text-white shrink-0" />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-[var(--theme-text-secondary)] shrink-0 opacity-70" />
                  )}
                  <span className={selectedAreas.length === 0 ? 'text-white font-bold' : ''}>ALL</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                      selectedAreas.length === 0
                        ? 'bg-white/20 text-white font-bold'
                        : 'bg-[var(--theme-badge-bg)] text-[var(--theme-text-secondary)] font-medium'
                    }`}
                  >
                    {activeFlights.length}
                  </span>
                </button>

                {/* Individual Area Toggle Buttons: Alpha, Golf, H1, Juliet, Charlie, Remote, Unmapped */}
                {ALL_SELECTABLE_ARRIVAL_AREAS.map((area) => {
                  const isSelected = selectedAreas.includes(area);
                  const count = areaCounts[area] || 0;
                  return (
                    <button
                      key={area}
                      type="button"
                      onClick={() => toggleArea(area)}
                      className={`flight-feed-interactive px-2.5 py-1 text-xs font-semibold rounded-md transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer flex items-center gap-1.5 shrink-0 whitespace-nowrap select-none ${
                        isSelected
                          ? 'bg-emerald-600 hover:bg-emerald-500 text-white font-bold shadow-sm border border-emerald-500'
                          : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] bg-[var(--theme-card)]'
                      }`}
                      title={arrivalAreaButtonTitle(area, count, isSelected)}
                    >
                      {isSelected ? (
                        <CheckSquare className="w-3.5 h-3.5 text-white shrink-0" />
                      ) : (
                        <Square className="w-3.5 h-3.5 text-[var(--theme-text-secondary)] shrink-0 opacity-70" />
                      )}
                      <span className={isSelected ? 'text-white font-bold' : ''}>{ARRIVAL_AREA_LABELS[area]}</span>
                      <span
                        className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                          isSelected
                            ? 'bg-white/20 text-white font-bold'
                            : 'bg-[var(--theme-badge-bg)] text-[var(--theme-text-secondary)] font-medium'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}

                {/* Total Visible Counter Indicator */}
                <div
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono font-bold shrink-0 whitespace-nowrap ${
                    selectedAreas.length > 0
                      ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-400'
                      : 'text-[var(--theme-text-secondary)]'
                  }`}
                  title={
                    selectedAreas.length > 0
                      ? `Total visible arrivals across [${selectedAreas.join(' + ')}]: ${filteredFlights.length} flights`
                      : `Total visible arrivals: ${filteredFlights.length} flights`
                  }
                >
                  <span className="uppercase tracking-wider">Total Visible:</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full font-mono font-black text-[11px] ${
                      selectedAreas.length > 0
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'bg-[var(--theme-card)] text-[var(--theme-text)] border border-[var(--theme-border)]'
                    }`}
                  >
                    {filteredFlights.length}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Row 2: Status Filter — Fixed Operational Multi-Select Grid on AOCC Overview | Inline Row on Standalone Arrivals Feed */}
          {isAoccOverview ? (
            <div
              data-design-id="arrivals-status-filter"
              data-design-name="Status Filter Card"
              data-design-type="Card"
              data-design-path="DXB OPS → Arrivals Module → Arrivals Live Feed → Status Filter Card"
              className="pt-2 border-t border-[var(--theme-border)]"
            >
              <AoccFilterGrid
                title="Status"
                icon={<Filter className="w-3.5 h-3.5 text-emerald-500" />}
                badgeTitle="Filter arrivals by flight status (multi-select supported)"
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
                accentTone="emerald"
              />
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-[var(--theme-border)]">
              <span className="text-[11px] font-mono font-bold uppercase px-2.5 py-1 rounded-lg border flex items-center gap-1.5 shrink-0 shadow-sm w-fit text-emerald-500 bg-emerald-500/10 border-emerald-500/30">
                <Filter className="w-3.5 h-3.5 text-emerald-500" />
                <span>Status:</span>
              </span>
              <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg border shadow-sm bg-[var(--theme-toolbar)] border-[var(--theme-border)]">
                <button
                  onClick={handleSelectAllStatuses}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer flex items-center gap-1.5 ${
                    selectedStatuses.length === 0
                      ? 'bg-emerald-500 text-[var(--theme-on-warning)] font-bold shadow-sm'
                      : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                  }`}
                  title={`All flight statuses (${activeFlights.length} flights)`}
                >
                  <span>ALL</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                      selectedStatuses.length === 0
                        ? 'bg-[var(--theme-card)] text-emerald-500 font-bold'
                        : 'bg-[var(--theme-badge-bg)] text-[var(--theme-text-secondary)]'
                    }`}
                  >
                    {activeFlights.length}
                  </span>
                </button>
                {availableStatuses.map((st) => {
                  const count = statusCounts[st] || 0;
                  const isEarly = st.toLowerCase() === 'early';
                  const isSelected = selectedStatuses.some((s) => s.toLowerCase() === st.toLowerCase());
                  return (
                    <button
                      key={st}
                      onClick={() => setSelectedStatuses([st])}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer flex items-center gap-1.5 ${
                        isSelected
                          ? isEarly
                            ? 'bg-emerald-400 text-[var(--theme-on-warning)] font-black shadow-sm ring-1 ring-emerald-300'
                            : 'bg-emerald-500 text-[var(--theme-on-warning)] font-bold shadow-sm'
                          : isEarly
                          ? 'text-emerald-500 border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20'
                          : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                      }`}
                      title={`Filter by ${st} (${count} flights)`}
                    >
                      <span>{st}</span>
                      <span
                        className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                          isSelected
                            ? 'bg-[var(--theme-card)] text-emerald-500 font-bold'
                            : isEarly
                            ? 'bg-emerald-500/20 text-emerald-500 border border-emerald-500/30 font-bold'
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

      <div className={isAoccOverview ? 'flex flex-col flex-1 min-h-0 min-w-0' : 'flex flex-col lg:flex-row flex-1 min-h-0 min-w-0'}>
        <div className="flex-1 min-w-0 flex flex-col min-h-0">
      {/* DESKTOP / TABLET: High-Density Operations Table (Hidden on small mobile) */}
      <div className={`hidden sm:block overflow-x-auto flex-1 scrollbar-thin ${isAoccOverview ? 'max-h-[62vh] overflow-y-auto' : ''}`}>
        <table
          data-design-id="arrivals-flight-table"
          data-design-name="Flight Table"
          data-design-type="Table"
          data-design-path="DXB OPS → Arrivals Module → Arrivals Live Feed → Flight Table"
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
                onClick={() => toggleSort('area')}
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
              <th className="py-2 px-1.5 w-[30px] text-center"></th>
            </tr>
          </thead>
          <tbody className="divide-y text-xs font-sans divide-[var(--theme-border)] text-[var(--theme-text)]">
            {visibleFlights.map((flight, idx) => {
              const actual = getActualArrivalTime(flight);
              const sched = getScheduledArrivalTime(flight);
              const gate = getGateDisplay(flight);
              const terminal = getTerminalDisplay(flight);
              const mapping = resolveArrivalMapping(flight.aircraftParkingPosition, flight.gateNumber, flight.aircraftTerminal);
              const countdown = getFlightCountdown(flight, now);
              const conflict = getFlightGateConflict(flight, allFlights || flights);
              const displayStatus = formatFlightStatusDisplay(flight);

              const handleQuickMapClick = (e: React.MouseEvent) => {
                e.stopPropagation();
                if (onQuickMap) {
                  onQuickMap(flight.aircraftParkingPosition, flight.gateNumber, 'Arrival', flight.flightNumber);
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
                <React.Fragment key={`${flight.aodbUniqueField || flight.flightNumber || 'arr'}-${idx}`}>
                  <tr
                    onClick={() => { setSelectedFlight(flight); }}
                    className={`transition-colors group cursor-pointer ${
                      isImminent
                        ? 'bg-amber-500/10 hover:bg-amber-500/15 border-l-2 border-l-amber-500'
                        : 'bg-[var(--theme-table)] hover:bg-[var(--theme-hover)]'
                    }`}
                    title="Click to view full flight & operational details"
                  >
                    {/* 1. Combined Flight + Airline */}
                    <td className="py-2 px-2.5 font-mono">
                      <div className="flex flex-col min-w-0">
                        <span className="font-bold text-xs tracking-wide text-[var(--theme-text)]">
                          {formatFlightNumber(flight.flightNumber)}
                        </span>
                        <span className="text-[var(--theme-text-secondary)] font-sans text-[11px] font-medium truncate" title={flight.airlineName || undefined}>
                          {flight.airlineName || '—'}
                        </span>
                      </div>
                    </td>

                    {/* 2. Combined Origin + Area */}
                    <td className="py-2 px-2.5 min-w-[125px]">
                      <div className="flex flex-col min-w-0">
                        <div className="font-medium text-xs truncate text-[var(--theme-text)]" title={`${flight.origin_iata ? flight.origin_iata + ' - ' : ''}${flight.originName || ''}`}>
                          {flight.origin_iata ? (
                            <>
                              <span className="font-mono font-bold text-amber-500">{flight.origin_iata}</span>
                              {flight.originName && <span className="text-[var(--theme-text-secondary)] ml-1">- {flight.originName}</span>}
                            </>
                          ) : (
                            <span className="text-[var(--theme-text-secondary)]">{flight.originName || '—'}</span>
                          )}
                        </div>
                        <div className="mt-1 flex items-center gap-1">
                          {mapping.arrivalArea ? (
                            <div className="flex items-center gap-1">
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold whitespace-nowrap bg-emerald-500/10 text-emerald-500 border border-emerald-500/30">
                                <MapPin className="w-2.5 h-2.5 shrink-0" />
                                {mapping.arrivalArea}
                              </span>
                              {onQuickMap && (
                                <button
                                  onClick={handleQuickMapClick}
                                  className="opacity-0 group-hover:opacity-100 p-0.5 transition-opacity text-[var(--theme-text-secondary)] hover:text-amber-500"
                                  title="Edit Stand Allocation"
                                >
                                  <Edit3 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          ) : (
                            <div className="flex items-center gap-1">
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-mono whitespace-nowrap text-[var(--theme-text-secondary)] bg-[var(--theme-badge-bg)] border border-[var(--theme-border)]">
                                Unassigned
                              </span>
                              {onQuickMap && (
                                <button
                                  onClick={handleQuickMapClick}
                                  className="px-1 py-0.2 rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 text-[9px] font-bold border border-amber-500/40 transition-colors flex items-center gap-0.5 whitespace-nowrap"
                                  title="Map this stand"
                                >
                                  <PlusCircle className="w-2.5 h-2.5" />
                                  Map
                                </button>
                              )}
                            </div>
                          )}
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
                                <span>{outsideShift ? 'OUTSIDE CURRENT SHIFT' : `Arrives after ${afterShift.boundaryClock}`}</span>
                              </span>
                            </div>
                          );
                        })()}
                      </div>
                    </td>

                    {/* 4. Status */}
                    <td className="py-2 px-2.5 whitespace-nowrap">
                      <span className={getStatusStyle(displayStatus)}>
                        {displayStatus}
                      </span>
                    </td>

                    {/* 5. Gate & Stand (Format preserved: Gate A21 / Stand A09) */}
                    <td className="py-2 px-2.5 font-mono">
                      <div className="flex flex-col gap-0.5 min-w-0">
                        {/* Gate Number UP */}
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
                              title={conflict.detailMessage || `Gate Conflict with ${conflict.direction === 'Arrival' ? `Arr ${conflict.conflictingFlightNumber}` : `Dep ${conflict.conflictingFlightNumber}`} (${conflict.timeGapMinutes}m buffer gap)`}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500 border border-rose-500/40 text-[10px] font-mono font-bold animate-pulse shadow-sm whitespace-nowrap"
                            >
                              <AlertTriangle className="w-3 h-3 text-rose-500 shrink-0" />
                              <span>
                                Gate Conflict {conflict.timeGapMinutes !== undefined ? `(${conflict.timeGapMinutes}m)` : ''}
                              </span>
                            </span>
                          </div>
                        )}
                        {/* Stand Number BELOW */}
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
                    <td className="py-2 px-2 font-mono font-bold whitespace-nowrap text-center text-[var(--theme-text-secondary)]">
                      {terminal}
                    </td>

                  </tr>
                </React.Fragment>
              );
            })}
            {visibleFlights.length === 0 && (
              <tr>
                <td colSpan={7} className="py-12 text-center text-[var(--theme-text-secondary)] font-mono text-xs">
                  <div className="flex flex-col items-center justify-center gap-2">
                    <Filter className="w-6 h-6 text-[var(--theme-text-secondary)]" />
                    <span className="font-sans font-semibold text-[var(--theme-text-secondary)]">
                      {isGlobalSearchActive
                        ? 'Flight Not Found'
                        : flights.length === 0
                        ? 'No live arrivals matching active shift or airline filters.'
                        : selectedAreas.length > 0
                        ? `No arrivals matching Arrival Area(s) "${selectedAreas.join(' + ')}"${selectedStatuses.length > 0 ? ` and status "${activeStatusLabel}"` : ''}.`
                        : `No arrivals matching status "${activeStatusLabel}".`}
                    </span>
                    {(selectedAreas.length > 0 || selectedStatuses.length > 0) && (
                      <button
                        onClick={() => {
                          handleSelectAllAreas();
                          handleSelectAllStatuses();
                        }}
                        className="mt-1 px-3 py-1 rounded bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-amber-500 text-xs font-semibold cursor-pointer border border-[var(--theme-border)] transition-colors"
                      >
                        Reset Arrival Filters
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
          const actual = getActualArrivalTime(flight);
          const sched = getScheduledArrivalTime(flight);
          const terminal = getTerminalDisplay(flight);
          const mapping = resolveArrivalMapping(flight.aircraftParkingPosition, flight.gateNumber, flight.aircraftTerminal);
          const countdown = getFlightCountdown(flight, now);
          const conflict = getFlightGateConflict(flight, allFlights || flights);

          const handleQuickMapClick = (e: React.MouseEvent) => {
            e.stopPropagation();
            if (onQuickMap) {
              onQuickMap(flight.aircraftParkingPosition, flight.gateNumber, 'Arrival', flight.flightNumber);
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
              key={`${flight.aodbUniqueField || flight.flightNumber || 'marr'}-${idx}`}
              onClick={() => { setSelectedFlight(flight); }}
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
                    {(() => {
                      const displayStatus = formatFlightStatusDisplay(flight);
                      return (
                        <span className={`rounded-full font-semibold ${
                          fontScale === 'sm'
                            ? 'text-[10px] px-1.5 py-0.5'
                            : fontScale === 'lg'
                            ? 'text-xs px-2.5 py-1 font-bold'
                            : 'text-xs px-2 py-0.5'
                        } ${getStatusStyle(displayStatus)}`}>
                          {displayStatus}
                        </span>
                      );
                    })()}
                    <ExternalLink className="w-3.5 h-3.5 text-[var(--theme-text-secondary)]" />
                  </div>
                </div>
                {/* Saved Placard History & Remarks */}
                {(() => {
                  const history = getFlightPlacardHistory(flight.flightNumber);
                  if (history.length === 0) return null;
                  const isExpanded = !!expandedFlights[flight.flightNumber];
                  return (
                    <div className="flex flex-col gap-1">
                      <button 
                          onClick={(e) => { e.stopPropagation(); setExpandedFlights(prev => ({ ...prev, [flight.flightNumber]: !prev[flight.flightNumber] })); }}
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
                        return (
                          <button
                            key={`${item.arrangementId}-${hIdx}`}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPreviewModalArrangement(item.arrangement);
                            }}
                            className="flight-feed-interactive w-full p-2 rounded-xl bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] hover:border-amber-500/50 hover:bg-[var(--theme-hover)] hover:scale-105 transition-all duration-200 ease-in-out cursor-pointer text-left shadow-lg flex flex-col gap-1.5 font-mono group"
                            title="Click to view placard preview, reprint or edit"
                          >
                            <div className="flex items-center justify-between gap-1.5 w-full">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <Radio className="w-3 h-3 text-emerald-500 animate-pulse shrink-0" />
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border border-emerald-500/40 bg-emerald-500/10 text-emerald-500">
                                  PLACARD BROADCAST
                                </span>
                                <span className="px-1.5 py-0.5 rounded-full bg-[var(--theme-card)] border border-[var(--theme-border)] text-[9px] text-[var(--theme-text-secondary)] font-bold">
                                  {ibText}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 text-[10px] text-emerald-500 group-hover:text-amber-500 shrink-0 font-bold">
                                <span>View</span>
                                <ExternalLink className="w-3 h-3" />
                              </div>
                            </div>
                            <div className="w-full border-b border-[var(--theme-border)]" />
                            <div className="w-full overflow-hidden whitespace-nowrap py-0.5">
                              <div className="inline-block animate-marquee">
                                <span className="inline-block bg-red-600 text-[var(--theme-on-accent)] font-mono font-bold text-[10px] px-2 py-0.5 rounded shadow-sm tracking-wide">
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

              {/* Origin Route with relocated countdown next to origin code (e.g. LHR = Arrives in 60m) */}
              <div className={`flex items-center justify-between font-semibold bg-[var(--theme-card-secondary)] rounded-xl border border-[var(--theme-border)] gap-2 ${
                fontScale === 'sm'
                  ? 'p-2 text-[11px]'
                  : fontScale === 'lg'
                  ? 'p-3 text-sm'
                  : 'p-2.5 text-xs'
              }`}>
                <div className="flex flex-col text-[var(--theme-text)] min-w-0 flex-1">
                  <span className={`truncate ${
                    fontScale === 'sm'
                      ? 'text-[10px] text-[var(--theme-text-secondary)] font-medium'
                      : fontScale === 'lg'
                      ? 'text-sm text-[var(--theme-text)] font-bold'
                      : 'text-xs text-[var(--theme-text-secondary)] font-medium'
                  }`}>
                    {flight.originName || '—'}
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                    <span className={`text-amber-500 font-mono font-black tracking-wider ${
                      fontScale === 'sm'
                        ? 'text-xs'
                        : fontScale === 'lg'
                        ? 'text-sm font-black'
                        : 'text-xs'
                    }`}>
                      {flight.origin_iata || 'ORIGIN'}
                    </span>
                    {fontScale === 'lg' && flight.originName && (
                      <span className="text-[var(--theme-text-secondary)] font-mono text-xs font-semibold">
                        - {flight.originName}
                      </span>
                    )}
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
                </div>
                <div className={`text-emerald-500 font-mono font-bold flex items-center gap-1 shrink-0 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)] ${
                  fontScale === 'sm' ? 'px-1.5 py-0.5 text-[10px]' : fontScale === 'lg' ? 'px-2.5 py-1 text-sm' : 'px-2 py-1 text-xs'
                }`}>
                  <PlaneLanding className={fontScale === 'sm' ? 'w-3 h-3 text-emerald-500' : fontScale === 'lg' ? 'w-4 h-4 text-emerald-500' : 'w-3.5 h-3.5 text-emerald-500'} />
                  <span>DXB</span>
                </div>
              </div>

              {/* Key Operational Details Grid */}
              <div className={`grid grid-cols-2 gap-2 font-mono ${
                fontScale === 'sm' ? 'text-[10px]' : fontScale === 'lg' ? 'text-xs' : 'text-[11px]'
              }`}>
                {/* Gate & Stand (Gate UP, Stand BELOW) */}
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
                        <span>{conflict.direction === 'Arrival' ? `Arr ${conflict.conflictingFlightNumber}` : `Dep ${conflict.conflictingFlightNumber}`} ({conflict.timeGapMinutes}m)</span>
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

                {/* Arrival Area */}
                <div className="p-2 bg-[var(--theme-card-secondary)] rounded border border-[var(--theme-border)]">
                  <div className={`text-[var(--theme-text-secondary)] uppercase ${
                    fontScale === 'sm' ? 'text-[8px]' : fontScale === 'lg' ? 'text-[10px] font-bold' : 'text-[9px]'
                  }`}>Arrival Area</div>
                  <div className={`font-bold text-emerald-500 mt-0.5 flex items-center gap-1 ${
                    fontScale === 'sm' ? 'text-[10px]' : fontScale === 'lg' ? 'text-sm font-black' : 'text-xs'
                  }`}>
                    <MapPin className={fontScale === 'sm' ? 'w-2.5 h-2.5 shrink-0' : fontScale === 'lg' ? 'w-3.5 h-3.5 shrink-0' : 'w-3 h-3 shrink-0'} />
                    <span>{mapping.arrivalArea || 'Unmapped'}</span>
                  </div>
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
                ? 'No live arrivals matching active shift or airline filters.'
                : selectedAreas.length > 0
                ? `No arrivals matching Arrival Area(s) "${selectedAreas.join(' + ')}"${selectedStatuses.length > 0 ? ` and status "${activeStatusLabel}"` : ''}.`
                : `No arrivals matching status "${activeStatusLabel}".`}
            </p>
            {(selectedAreas.length > 0 || selectedStatuses.length > 0) && (
              <button
                onClick={() => {
                  handleSelectAllAreas();
                  handleSelectAllStatuses();
                }}
                className="mt-2 px-3 py-1 rounded bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-amber-500 text-xs font-semibold cursor-pointer border border-[var(--theme-border)]"
              >
                Reset Arrival Filters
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
            Show More Arrivals ({filteredFlights.length - visibleFlights.length} remaining)
          </button>
        </div>
      )}

        </div>
        {!isAoccOverview && notesOpen && (
          <aside className="w-full lg:w-[420px] xl:w-[500px] shrink-0 border-t lg:border-t-0 lg:border-l border-[var(--theme-border)] bg-[var(--theme-card)] max-h-[65vh] lg:max-h-[72vh] overflow-hidden flex flex-col">
            <div className="px-3 py-2 border-b border-[var(--theme-border)] bg-[var(--theme-header-bg)] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-md bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-500 shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold font-mono text-[var(--theme-text)] leading-tight">Notebook.txt</div>
                  <div className="text-[10px] font-mono text-[var(--theme-text-secondary)] truncate">Write and save plain text notes</div>
                </div>
              </div>
              <button
                type="button"
                onClick={toggleNotes}
                className="p-1.5 rounded-md text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] shrink-0"
                title="Hide Notebook.txt"
                aria-label="Hide Notebook.txt"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex-1 min-h-0 flex flex-col">
              <NotebookTextTool />
            </div>
          </aside>
        )}
      </div>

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

export const ArrivalsPanel = React.memo(ArrivalsPanelComponent);
