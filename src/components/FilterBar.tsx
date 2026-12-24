import React, { useState, useRef, useEffect, useMemo } from 'react';
import { AirlineFilter, DayFilter, DxbRawFlight, ShiftType, TerminalFilter } from '../types/flight';
import { useDXBTheme } from '../utils/themeSystem';
import {
  Clock,
  Filter,
  Building2,
  Check,
  ChevronDown,
  CheckSquare,
  Square,
  Search,
  X,
  RotateCcw,
} from 'lucide-react';

interface FilterBarProps {
  airlineFilter: AirlineFilter;
  onAirlineChange: (filter: AirlineFilter) => void;
  terminalFilter: TerminalFilter;
  onTerminalChange: (terminal: TerminalFilter) => void;
  onOpenTerminalDebug?: () => void;
  dayFilter: DayFilter;
  onDayChange: (day: DayFilter) => void;
  shiftFilter: ShiftType;
  onShiftChange: (shift: ShiftType) => void;
  currentDxbShift: 'MORNING' | 'NIGHT';
  hideCompleted: boolean;
  onHideCompletedChange: (hide: boolean) => void;
  completedHiddenCount: number;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  suggestionFlights?: DxbRawFlight[];
  counts: {
    total: number;
    arrivals: number;
    departures: number;
    alerts: number;
  };
  totalUnfilteredCount?: number;
  compact?: boolean;
}

export const FilterBar: React.FC<FilterBarProps> = ({
  airlineFilter,
  onAirlineChange,
  terminalFilter,
  onTerminalChange,
  onOpenTerminalDebug,
  shiftFilter,
  onShiftChange,
  currentDxbShift,
  hideCompleted,
  onHideCompletedChange,
  completedHiddenCount,
  searchQuery,
  onSearchChange,
  suggestionFlights = [],
  counts,
  totalUnfilteredCount = counts.total,
  compact = false,
}) => {
  // Track open dropdown popup: 'shift' | 'airline' | 'terminal' | null
  const [openDropdown, setOpenDropdown] = useState<'shift' | 'airline' | 'terminal' | null>(null);
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [localQuery, setLocalQuery] = useState<string>(searchQuery);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  // Clear the typed text when the committed search is cleared or reset externally.
  useEffect(() => {
    if (!searchQuery) {
      setLocalQuery('');
      setSuggestionsOpen(false);
      setHighlightedIndex(0);
    }
  }, [searchQuery]);

  const suggestions = useMemo(() => {
    const raw = localQuery.trim().toLowerCase();
    if (!raw) return [];
    const compact = raw.replace(/[^a-z0-9]/g, '');
    if (!compact) return [];
    const seen = new Set<string>();
    const matches: DxbRawFlight[] = [];
    for (const flight of suggestionFlights) {
      const flightNumber = (flight.flightNumber || '').trim().toUpperCase();
      const compactFlight = flightNumber.replace(/[^A-Z0-9]/g, '');
      if (!compactFlight) continue;
      const fields = [
        flightNumber,
        compactFlight,
        flight.airlineName || '',
        flight.airlineCode_iata || '',
        flight.origin_iata || '',
        flight.originName || '',
        flight.destination_iata || '',
        flight.destinationName || '',
        flight.gateNumber || '',
        flight.aircraftTerminal ? `T${flight.aircraftTerminal}` : '',
      ];
      const haystack = fields.join(' ').toLowerCase();
      const matchesFlightNumber = compactFlight.includes(compact);
      const matchesText = haystack.includes(raw);
      if (!matchesFlightNumber && !matchesText) continue;
      const key = `${compactFlight}-${flight.arrivalDepartureFlag || flight.aviation || ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      matches.push(flight);
      if (matches.length >= 8) break;
    }
    return matches;
  }, [localQuery, suggestionFlights]);

  const commitSearch = (value: string) => {
    const committed = value.trim();
    if (!committed) return;
    onSearchChange(committed);
    setLocalQuery('');
    setSuggestionsOpen(false);
    setHighlightedIndex(0);
  };

  const handleInputChange = (val: string) => {
    setLocalQuery(val);
    setSuggestionsOpen(!!val.trim());
    setHighlightedIndex(0);
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      if (!suggestions.length) return;
      event.preventDefault();
      setSuggestionsOpen(true);
      setHighlightedIndex((index) => (index + 1) % suggestions.length);
    } else if (event.key === 'ArrowUp') {
      if (!suggestions.length) return;
      event.preventDefault();
      setSuggestionsOpen(true);
      setHighlightedIndex((index) => (index - 1 + suggestions.length) % suggestions.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (suggestionsOpen && suggestions[highlightedIndex]) {
        commitSearch(suggestions[highlightedIndex].flightNumber);
      } else {
        commitSearch(localQuery);
      }
    } else if (event.key === 'Escape') {
      setSuggestionsOpen(false);
    }
  };

  const handleClearInput = () => {
    setLocalQuery('');
    setSuggestionsOpen(false);
    setHighlightedIndex(0);
  };

  // Close dropdowns on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpenDropdown(null);
        setSuggestionsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Direct single-select button labels
  const getShiftLabel = () => {
    if (shiftFilter === 'CURRENT') return 'Live Shift (Auto)';
    if (shiftFilter === 'MORNING') return 'Morning (05:00-17:00)';
    if (shiftFilter === 'NIGHT') return 'Night (17:00-05:00)';
    return 'All Shifts (24h)';
  };

  const getAirlineLabel = () => {
    if (airlineFilter === 'EK_FZ') return 'EK + FZ';
    if (airlineFilter === 'EK') return 'Emirates (EK)';
    if (airlineFilter === 'FZ') return 'flydubai (FZ)';
    if (airlineFilter === 'OTHERS') return 'Global Carriers';
    return 'All Airlines';
  };

  const getTerminalLabel = () => {
    if (terminalFilter === 'DWC') return 'DWC Airport';
    if (terminalFilter === '3') return 'Terminal 3';
    if (terminalFilter === '2') return 'Terminal 2';
    if (terminalFilter === '1') return 'Terminal 1';
    return 'All Terminals';
  };

  const hasActiveCustomFilters =
    shiftFilter !== 'ALL' ||
    airlineFilter !== 'ALL' ||
    terminalFilter !== 'ALL' ||
    hideCompleted ||
    Boolean(searchQuery.trim());

  const handleResetFilters = () => {
    setLocalQuery('');
    setSuggestionsOpen(false);
    setHighlightedIndex(0);
    onShiftChange('ALL');
    onAirlineChange('ALL');
    onTerminalChange('ALL');
    onHideCompletedChange(false);
    onSearchChange('');
    setOpenDropdown(null);
  };

  useDXBTheme();

  return (
    <div
      ref={containerRef}
      data-design-id="global-filter-bar"
      data-design-name="Global Filter Bar"
      data-design-type="Panel"
      data-design-path="DXB OPS → Controls → Global Filter Bar"
      className="bg-[var(--theme-card)] border-b border-[var(--theme-border)] px-2.5 sm:px-6 py-2 transition-all relative z-40 w-full max-w-full overflow-visible"
    >
      <div className="w-full max-w-full flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 lg:gap-3 min-w-0">
        {/* Top Section on Mobile / Right Section on Desktop: Search Bar & Counters */}
        <div className="order-2 lg:order-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 lg:flex-none lg:w-[420px] lg:max-w-[45%] lg:justify-end min-w-0 w-full">
          {/* Search Box with High-Contrast Border & Icon (Top on mobile) */}
          <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[170px] sm:max-w-xs">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--theme-accent)] pointer-events-none" />
            <input
              type="text"
              aria-label="Search flights"
              aria-expanded={suggestionsOpen && suggestions.length > 0}
              aria-controls="flight-search-suggestions"
              aria-autocomplete="list"
              autoComplete="off"
              value={localQuery}
              onChange={(e) => handleInputChange(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              onFocus={() => { if (localQuery.trim()) setSuggestionsOpen(true); }}
              placeholder="Search flight, origin, gate..."
              className="w-full rounded-lg pl-8 pr-7 py-1.5 text-xs focus:outline-none transition-colors font-sans bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-[var(--theme-accent)] focus:ring-1 focus:ring-amber-400/30 text-[var(--theme-text)] placeholder-slate-400"
            />
            {localQuery && (
              <button
                type="button"
                onClick={handleClearInput}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] p-0.5 rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                title="Clear input"
                aria-label="Clear input"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            {suggestionsOpen && localQuery.trim() && (
              <div
                id="flight-search-suggestions"
                role="listbox"
                aria-label="Flight search suggestions"
                className="absolute left-0 right-0 mt-1.5 w-full max-h-72 overflow-y-auto bg-[var(--theme-modal)] border border-[var(--theme-border)] text-[var(--theme-text)] rounded-xl shadow-2xl p-1.5 z-[100]"
              >
                {suggestions.length > 0 ? (
                  suggestions.map((flight, index) => {
                    const isHighlighted = index === highlightedIndex;
                    const route = flight.arrivalDepartureFlag === 'A' || flight.aviation === 'arrival'
                      ? [flight.origin_iata, flight.destination_iata].filter(Boolean).join(' - ')
                      : [flight.destination_iata, flight.origin_iata].filter(Boolean).join(' - ');
                    return (
                      <button
                        key={`${flight.aodbUniqueField}-${index}`}
                        type="button"
                        role="option"
                        aria-selected={isHighlighted}
                        onMouseEnter={() => setHighlightedIndex(index)}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => commitSearch(flight.flightNumber)}
                        className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                          isHighlighted ? 'bg-[var(--theme-hover)]' : 'hover:bg-[var(--theme-hover)]'
                        }`}
                      >
                        <span className="font-mono font-bold text-[var(--theme-text)] shrink-0">{flight.flightNumber}</span>
                        <span className="truncate text-[var(--theme-text-secondary)] min-w-0 flex-1">{flight.airlineName}</span>
                        <span className="font-mono text-[10px] text-[var(--theme-text-secondary)] shrink-0">
                          {[route, flight.aircraftTerminal ? `T${flight.aircraftTerminal}` : ''].filter(Boolean).join(' · ')}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <div className="px-2.5 py-2 text-xs text-[var(--theme-text-secondary)]">No matching flights today</div>
                )}
              </div>
            )}
          </div>

          {/* Operational Count Statistics */}
          <div
            data-design-id="ops-counter-card"
            data-design-name="Operations Counter Card"
            data-design-type="Card"
            data-design-path="DXB OPS → Controls → Global Filter Bar → Operations Counter Card"
            className="flight-card-container flight-feed-interactive flex items-center justify-between sm:justify-start gap-2 text-xs font-mono tabular-nums px-2.5 py-1.5 rounded-lg border shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out shrink-0 bg-[var(--theme-card-secondary)] border-[var(--theme-border)] text-[var(--theme-text-secondary)]"
          >
            <span>Arr: <strong className="text-emerald-600 font-bold">{counts.arrivals}</strong></span>
            <span aria-hidden="true" className="text-[var(--theme-text-secondary)]">·</span>
            <span>Dep: <strong className="text-blue-600 font-bold">{counts.departures}</strong></span>
            <span aria-hidden="true" className="text-[var(--theme-text-secondary)]">·</span>
            <span>Alerts: <strong className="text-rose-600 font-bold">{counts.alerts}</strong></span>
          </div>
        </div>

        {/* Filters Section (Under Search on Mobile / Left on Desktop) */}
        <div className="order-1 lg:order-1 grid grid-cols-2 sm:flex sm:flex-wrap lg:flex-1 items-center gap-1.5 sm:gap-2 min-w-0 w-full">
          {compact && (
            <button type="button" onClick={()=>setShowMoreFilters((v)=>!v)} aria-expanded={showMoreFilters} aria-label="More filters (shift, hide completed, reset)" className="col-span-2 sm:col-span-1 w-fit min-h-[36px] flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold bg-[var(--theme-card-secondary)] border-[var(--theme-border)] text-[var(--theme-text)] hover:bg-[var(--theme-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 cursor-pointer">
              <Filter className="w-3.5 h-3.5 text-amber-500 shrink-0" /> More filters <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showMoreFilters ? 'rotate-180' : ''}`} />
            </button>
          )}
          {(!compact || showMoreFilters) && (<>
          {/* 1. SHIFT FILTER PILL */}
          <div className="relative min-w-0">
            <button
              type="button"
              onClick={() => setOpenDropdown(openDropdown === 'shift' ? null : 'shift')}
              className={`w-full lg:w-auto flex items-center justify-between lg:justify-start gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all cursor-pointer select-none min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                openDropdown === 'shift'
                  ? 'bg-amber-500 text-[var(--theme-on-warning)] border-amber-400 font-bold shadow-md ring-2 ring-amber-500/30'
                  : shiftFilter !== 'ALL'
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-500 shadow-sm font-bold'
                  : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)] text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
              }`}
            >
              <span className="flex items-center gap-1.5 min-w-0 truncate">
                <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span className="hidden sm:inline text-[11px] font-mono text-[var(--theme-text-secondary)] font-bold uppercase">Shift:</span>
                <span className="font-sans font-bold truncate">{getShiftLabel()}</span>
                {(shiftFilter === currentDxbShift || shiftFilter === 'CURRENT') && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                )}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                  openDropdown === 'shift' ? 'rotate-180 text-[var(--theme-on-warning)]' : 'text-[var(--theme-text-secondary)]'
                }`}
              />
            </button>

            {/* Shift Popover Dropdown (Direct Single Select) */}
            {openDropdown === 'shift' && (
              <div className="fixed inset-x-3 sm:inset-x-auto sm:absolute sm:left-0 mt-1.5 w-auto sm:w-64 max-h-[70vh] overflow-y-auto bg-[var(--theme-modal)] border border-[var(--theme-border)] text-[var(--theme-text)] rounded-xl shadow-2xl p-1.5 z-[100] animate-in fade-in zoom-in-95 duration-150">
                <div className="px-2.5 py-1 text-[10px] font-mono uppercase font-bold text-[var(--theme-text-secondary)] border-b border-[var(--theme-border)] mb-1">
                  Operational Shift Windows
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onShiftChange('CURRENT');
                    setOpenDropdown(null);
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    shiftFilter === 'CURRENT'
                      ? 'bg-amber-500/20 text-amber-500 font-bold border border-amber-500/40'
                      : 'text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                  }`}
                >
                  <div className="text-left">
                    <div className="font-semibold flex items-center gap-1.5">
                      <span>Live Shift (Auto)</span>
                      <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                    </div>
                    <div className="text-[10px] text-[var(--theme-text-secondary)] font-mono">Auto-detect Active Shift Window</div>
                  </div>
                  {shiftFilter === 'CURRENT' && <Check className="w-4 h-4 text-amber-500 shrink-0" />}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onShiftChange('MORNING');
                    setOpenDropdown(null);
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    shiftFilter === 'MORNING'
                      ? 'bg-emerald-500/20 text-emerald-500 font-bold border border-emerald-500/40'
                      : 'text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                  }`}
                >
                  <div className="text-left">
                    <div className="font-semibold">Morning Shift</div>
                    <div className="text-[10px] text-[var(--theme-text-secondary)] font-mono">05:00 – 17:00 (Hides Night)</div>
                  </div>
                  {shiftFilter === 'MORNING' && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onShiftChange('NIGHT');
                    setOpenDropdown(null);
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    shiftFilter === 'NIGHT'
                      ? 'bg-sky-500/20 text-sky-500 font-bold border border-sky-500/40'
                      : 'text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                  }`}
                >
                  <div className="text-left">
                    <div className="font-semibold">Night Shift</div>
                    <div className="text-[10px] text-[var(--theme-text-secondary)] font-mono">17:00 – 05:00 +1 (Hides Day)</div>
                  </div>
                  {shiftFilter === 'NIGHT' && <Check className="w-4 h-4 text-blue-600 shrink-0" />}
                </button>

                <div className="mt-1 pt-1 border-t border-[var(--theme-border)]">
                  <button
                    type="button"
                    onClick={() => {
                      onShiftChange('ALL');
                      setOpenDropdown(null);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                      shiftFilter === 'ALL'
                        ? 'bg-[var(--theme-selected)] text-[var(--theme-text)] font-bold'
                        : 'text-[var(--theme-text-secondary)] hover:bg-[var(--theme-hover)] hover:text-[var(--theme-text)]'
                    }`}
                  >
                    <div className="text-left">
                      <div className="font-semibold">Show All Shifts</div>
                      <div className="text-[10px] text-[var(--theme-text-secondary)] font-mono">24-Hour Complete Schedule</div>
                    </div>
                    {shiftFilter === 'ALL' && <Check className="w-4 h-4 text-amber-500 shrink-0" />}
                  </button>
                </div>
              </div>
            )}
          </div>

          </>)}
          {/* 2. AIRLINE FILTER PILL */}
          <div className="relative min-w-0">
            <button
              type="button"
              onClick={() => setOpenDropdown(openDropdown === 'airline' ? null : 'airline')}
              className={`w-full lg:w-auto flex items-center justify-between lg:justify-start gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all cursor-pointer select-none min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                openDropdown === 'airline'
                  ? 'bg-amber-500 text-[var(--theme-on-warning)] border-amber-400 font-bold shadow-md ring-2 ring-amber-500/30'
                  : airlineFilter !== 'ALL'
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-500 shadow-sm font-bold'
                  : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)] text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
              }`}
            >
              <span className="flex items-center gap-1.5 min-w-0 truncate">
                <Filter className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span className="hidden sm:inline text-[11px] font-mono text-[var(--theme-text-secondary)] font-bold uppercase">Airline:</span>
                <span className="font-sans font-bold truncate">{getAirlineLabel()}</span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                  openDropdown === 'airline' ? 'rotate-180 text-[var(--theme-on-warning)]' : 'text-[var(--theme-text-secondary)]'
                }`}
              />
            </button>

            {/* Airline Popover Dropdown (Direct Single Select) */}
            {openDropdown === 'airline' && (
              <div className="fixed inset-x-3 sm:inset-x-auto sm:absolute sm:left-0 mt-1.5 w-auto sm:w-64 max-h-[70vh] overflow-y-auto bg-[var(--theme-modal)] border border-[var(--theme-border)] text-[var(--theme-text)] rounded-xl shadow-2xl p-1.5 z-[100] animate-in fade-in zoom-in-95 duration-150">
                <div className="px-2.5 py-1 text-[10px] font-mono uppercase font-bold text-[var(--theme-text-secondary)] border-b border-[var(--theme-border)] mb-1">
                  Carrier Groups
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onAirlineChange('EK_FZ');
                    setOpenDropdown(null);
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer mb-1 ${
                    airlineFilter === 'EK_FZ'
                      ? 'bg-amber-500/20 text-amber-500 font-bold border border-amber-500/40'
                      : 'text-amber-500 hover:bg-[var(--theme-hover)] border border-amber-500/20'
                  }`}
                >
                  <div className="text-left">
                    <div className="font-bold">EK + FZ (Home Carriers)</div>
                    <div className="text-[10px] text-[var(--theme-text-secondary)] font-mono">Emirates + flydubai</div>
                  </div>
                  {airlineFilter === 'EK_FZ' && <Check className="w-4 h-4 text-amber-600 shrink-0" />}
                </button>

                {[
                  { id: 'EK' as const, label: 'Emirates (EK)', desc: 'EK Flights Only' },
                  { id: 'FZ' as const, label: 'flydubai (FZ)', desc: 'FZ Flights Only' },
                  { id: 'OTHERS' as const, label: 'Global Carriers', desc: 'BA, LH, QR, AI, SV, 6E, TK...' },
                ].map((item) => {
                  const isSelected = airlineFilter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onAirlineChange(item.id);
                        setOpenDropdown(null);
                      }}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-amber-500/20 text-amber-500 font-bold border border-amber-500/40'
                          : 'text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                      }`}
                    >
                      <div className="text-left">
                        <div className="font-semibold">{item.label}</div>
                        <div className="text-[10px] text-[var(--theme-text-secondary)] font-mono">{item.desc}</div>
                      </div>
                      {isSelected && <Check className="w-4 h-4 text-amber-600 shrink-0" />}
                    </button>
                  );
                })}

                <div className="mt-1 pt-1 border-t border-[var(--theme-border)]">
                  <button
                    type="button"
                    onClick={() => {
                      onAirlineChange('ALL');
                      setOpenDropdown(null);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                      airlineFilter === 'ALL'
                        ? 'bg-[var(--theme-selected)] text-[var(--theme-text)] font-bold'
                        : 'text-[var(--theme-text-secondary)] hover:bg-[var(--theme-hover)] hover:text-[var(--theme-text)]'
                    }`}
                  >
                    <span>Select All Airlines</span>
                    {airlineFilter === 'ALL' && <Check className="w-4 h-4 text-amber-600 shrink-0" />}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 3. TERMINAL FILTER PILL */}
          <div className="relative min-w-0">
            <button
              type="button"
              onClick={() => setOpenDropdown(openDropdown === 'terminal' ? null : 'terminal')}
              className={`w-full lg:w-auto flex items-center justify-between lg:justify-start gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all cursor-pointer select-none min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                openDropdown === 'terminal'
                  ? 'bg-amber-500 text-[var(--theme-on-warning)] border-amber-400 font-bold shadow-md ring-2 ring-amber-500/30'
                  : terminalFilter !== 'ALL'
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-500 shadow-sm font-bold'
                  : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)] text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
              }`}
            >
              <span className="flex items-center gap-1.5 min-w-0 truncate">
                <Building2 className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span className="hidden sm:inline text-[11px] font-mono text-[var(--theme-text-secondary)] font-bold uppercase">Terminal:</span>
                <span className="font-sans font-bold truncate">{getTerminalLabel()}</span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                  openDropdown === 'terminal' ? 'rotate-180 text-[var(--theme-on-warning)]' : 'text-[var(--theme-text-secondary)]'
                }`}
              />
            </button>

            {/* Terminal Popover Dropdown (Direct Single Select) */}
            {openDropdown === 'terminal' && (
              <div className="fixed inset-x-3 sm:inset-x-auto sm:absolute sm:left-0 mt-1.5 w-auto sm:w-60 max-h-[70vh] overflow-y-auto bg-[var(--theme-modal)] border border-[var(--theme-border)] text-[var(--theme-text)] rounded-xl shadow-2xl p-1.5 z-[100] animate-in fade-in zoom-in-95 duration-150">
                <div className="px-2.5 py-1 text-[10px] font-mono uppercase font-bold text-[var(--theme-text-secondary)] border-b border-[var(--theme-border)] mb-1">
                  Airport Terminals
                </div>

                {[
                  { id: '3' as const, label: 'Terminal 3', desc: 'Emirates & Concourse A/B/C' },
                  { id: '2' as const, label: 'Terminal 2', desc: 'flydubai & Regional' },
                  { id: '1' as const, label: 'Terminal 1', desc: 'Concourse D & Global' },
                  { id: 'DWC' as const, label: 'DWC Airport', desc: 'Dubai World Central / OMDB' },
                ].map((item) => {
                  const isSelected = terminalFilter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onTerminalChange(item.id);
                        setOpenDropdown(null);
                      }}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-amber-500/20 text-amber-500 font-bold border border-amber-500/40'
                          : 'text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                      }`}
                    >
                      <div className="text-left">
                        <div className="font-semibold">{item.label}</div>
                        <div className="text-[10px] text-[var(--theme-text-secondary)] font-mono">{item.desc}</div>
                      </div>
                      {isSelected && <Check className="w-4 h-4 text-amber-600 shrink-0" />}
                    </button>
                  );
                })}

                <div className="mt-1 pt-1 border-t border-[var(--theme-border)]">
                  <button
                    type="button"
                    onClick={() => {
                      onTerminalChange('ALL');
                      setOpenDropdown(null);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                      terminalFilter === 'ALL'
                        ? 'bg-[var(--theme-selected)] text-[var(--theme-text)] font-bold'
                        : 'text-[var(--theme-text-secondary)] hover:bg-[var(--theme-hover)] hover:text-[var(--theme-text)]'
                    }`}
                  >
                    <span>Select All Terminals</span>
                    {terminalFilter === 'ALL' && <Check className="w-4 h-4 text-amber-600 shrink-0" />}
                  </button>
                </div>

                {/* Terminal Diagnostics Display */}
                <div className="mt-2 pt-2 border-t border-[var(--theme-border)] bg-[var(--theme-card-secondary)] px-2.5 py-2 rounded-lg font-mono text-[10px] space-y-1">
                  <div className="flex items-center justify-between border-b border-[var(--theme-border)] pb-1 mb-1">
                    <span className="text-amber-500 font-bold uppercase">
                      Terminal Diagnostics
                    </span>
                    {onOpenTerminalDebug && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenDropdown(null);
                          onOpenTerminalDebug();
                        }}
                        className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-500 border-amber-500/40 font-bold text-[9px] border cursor-pointer transition-colors"
                      >
                        Debug Filter
                      </button>
                    )}
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--theme-text-secondary)]">Selected Terminal:</span>
                    <strong className="text-amber-500 font-bold">
                      {terminalFilter === 'DWC' ? 'DWC' : terminalFilter === '3' ? 'T3' : terminalFilter === '2' ? 'T2' : terminalFilter === '1' ? 'T1' : 'ALL'}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--theme-text-secondary)]">Matching Flights:</span>
                    <strong className="text-emerald-600 font-bold">{counts.total}</strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--theme-text-secondary)]">Filtered Out:</span>
                    <strong className="text-rose-600 font-bold">
                      {Math.max(0, totalUnfilteredCount - counts.total)}
                    </strong>
                  </div>
                </div>
              </div>
            )}
          </div>

          {(!compact || showMoreFilters) && (<>
          {/* 4. HIDE COMPLETED TOGGLE PILL */}
          <button
            type="button"
            role="checkbox"
            aria-checked={hideCompleted}
            onClick={() => onHideCompletedChange(!hideCompleted)}
            className={`w-full lg:w-auto flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all cursor-pointer select-none min-w-0 truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
              hideCompleted
                ? 'bg-amber-500/15 border-amber-500/50 text-amber-500 shadow-sm font-bold'
                : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
            }`}
          >
            {hideCompleted ? (
              <CheckSquare className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            ) : (
              <Square className="w-3.5 h-3.5 text-[var(--theme-text-secondary)] shrink-0" />
            )}
            <span className="truncate">Hide Completed</span>
            {completedHiddenCount > 0 && (
              <span className="text-amber-500 font-mono text-[11px] font-bold shrink-0">
                ({completedHiddenCount.toLocaleString()})
              </span>
            )}
          </button>

          {/* 5. RESET FILTERS BUTTON (Shown when non-default filters active) */}
          {hasActiveCustomFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              title="Reset all filters to default"
              className="w-full lg:w-auto justify-center flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg transition-colors text-rose-500 hover:bg-rose-500/15 border border-rose-500/30"
            >
              <RotateCcw className="w-3 h-3 shrink-0" />
              <span>Reset Filters</span>
            </button>
          )}
          </>)}
        </div>
      </div>
    </div>
  );
};
