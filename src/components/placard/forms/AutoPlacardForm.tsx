/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { DxbRawFlight } from '../../../types/flight';
import { PlacardFormState } from '../../../types/placard';
import { DestinationLookupService } from '../../../services/DestinationLookupService';
import { FlightNormalizationLookupService } from '../../../services/FlightNormalizationLookupService';
import { FlightRoutingService } from '../../../services/FlightRoutingService';
import { useGlobalLiveFlights } from '../../../utils/liveFlightsStore';
import {
  Search,
  Sparkles,
  Plane,
  Building2,
  Check,
  X,
  RotateCcw,
  CheckCircle2,
  ArrowRight,
  Table,
} from 'lucide-react';

interface AutoPlacardFormProps {
  liveFlights: DxbRawFlight[];
  state: PlacardFormState;
  onChange: (newState: PlacardFormState) => void;
  onSwitchToDestinationPlacard?: () => void;
}

export type ConcourseFilter = 'ALL' | 'A' | 'B' | 'C' | 'D';

/**
 * Helper to derive Concourse strictly from Gate (never stand).
 * Concourses A, B, C, D at DXB are gate concourses.
 */
export function getFlightConcourse(flight: DxbRawFlight): 'A' | 'B' | 'C' | 'D' | undefined {
  const gate = (flight.gateNumber || '').trim().toUpperCase();
  if (!gate) return undefined;
  if (gate.startsWith('A')) return 'A';
  if (gate.startsWith('B')) return 'B';
  if (gate.startsWith('C')) return 'C';
  if (gate.startsWith('D')) return 'D';
  if (gate.startsWith('F')) {
    const m = gate.match(/^F(\d+)/);
    if (m) {
      const num = parseInt(m[1], 10);
      return num >= 16 ? 'B' : 'C';
    }
    return 'B';
  }
  return undefined;
}

export const AutoPlacardForm: React.FC<AutoPlacardFormProps> = ({
  liveFlights,
  state,
  onChange,
  onSwitchToDestinationPlacard,
}) => {
  const globalFlights = useGlobalLiveFlights();
  const flightsToUse = liveFlights && liveFlights.length > 0 ? liveFlights : globalFlights;

  const [filterQuery, setFilterQuery] = useState<string>('');
  const [selectedDirection, setSelectedDirection] = useState<'ALL' | 'A' | 'D'>('D');
  const [selectedConcourse, setSelectedConcourse] = useState<ConcourseFilter>('ALL');
  const [filterAddedOnly, setFilterAddedOnly] = useState<boolean>(false);
  const [routingRevision, setRoutingRevision] = useState<number>(0);

  useEffect(() => FlightRoutingService.subscribe(() => setRoutingRevision((v) => v + 1)), []);

  const isMisconnect = state?.placardType === 'MISCONNECT';

  // Helper to check which placard slot indices (0 to 3) a flight is currently added to
  const getAddedSlotIndices = (flight: DxbRawFlight): number[] => {
    const rawFlt = (flight.flightNumber || '').trim().toUpperCase();
    const fAir = (flight.airlineCode_iata || 'EK').toUpperCase();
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
    const flightEntries = Array.isArray(state?.flights) ? state.flights : [];
    flightEntries.forEach((entry, idx) => {
      if (!entry) return;
      const entryRaw = (entry.flightNumber || '').trim().toUpperCase();
      const entryAir = (entry.airlineCode || 'EK').toUpperCase();
      const entryNum = entryRaw.replace(/^[A-Z\s]+/i, '').trim();
      const entryDest = (entry.destinationCode || '').toUpperCase();
      const entryGate = DestinationLookupService.normalizeGate(entry.gate || '');

      // Match 1: Non-empty flight number matches and matching airline
      if (fNum && entryNum && fNum === entryNum && (!entryAir || entryAir === fAir)) {
        addedSlots.push(idx);
        return;
      }

      // Match 2: Matching destination and gate if both are present (ignore gate for MISCONNECT)
      if (
        fDest &&
        entryDest &&
        fDest === entryDest &&
        (isMisconnect || (fGate && entryGate && fGate === entryGate))
      ) {
        addedSlots.push(idx);
        return;
      }
    });

    return addedSlots;
  };

  // Live flight counts per Concourse strictly from Gate
  const concourseCounts = useMemo(() => {
    const counts: Record<string, number> = { A: 0, B: 0, C: 0, D: 0 };
    flightsToUse.forEach((f) => {
      if (selectedDirection !== 'ALL' && f.arrivalDepartureFlag !== selectedDirection) {
        return;
      }
      const conc = getFlightConcourse(f);
      if (conc && counts[conc] !== undefined) {
        counts[conc]++;
      }
    });
    return counts;
  }, [flightsToUse, selectedDirection]);

  const availableConcourses: ('A' | 'B' | 'C' | 'D')[] = useMemo(() => {
    const list: ('A' | 'B' | 'C' | 'D')[] = ['A', 'B', 'C'];
    if (concourseCounts.D > 0) {
      list.push('D');
    }
    return list;
  }, [concourseCounts]);

  // Filter flights based on search, direction, concourse, and added status
  const filtered = useMemo(() => {
    return flightsToUse.filter((f) => {
      // 1. Direction Filter
      if (selectedDirection !== 'ALL' && f.arrivalDepartureFlag !== selectedDirection) {
        return false;
      }

      // 2. Concourse Filter (strictly by Gate)
      if (selectedConcourse !== 'ALL') {
        const conc = getFlightConcourse(f);
        if (conc !== selectedConcourse) {
          return false;
        }
      }

      // 3. Added Only Filter
      const addedSlots = getAddedSlotIndices(f);
      if (filterAddedOnly && addedSlots.length === 0) {
        return false;
      }

      // 4. Text Query Filter
      if (!filterQuery.trim()) return true;
      const q = filterQuery.toLowerCase().trim();
      const fltNum = (f.flightNumber || '').toLowerCase();
      const airline = (f.airlineCode_iata || '').toLowerCase();
      const isArrival = f.arrivalDepartureFlag === 'A' || f.aviation === 'arrival';
      const resolvedRouting = !isArrival ? FlightRoutingService.resolveFlightRecord(f) : null;
      const destCode = (
        (resolvedRouting && resolvedRouting.canonicalRouting && resolvedRouting.canonicalRouting !== '____'
          ? resolvedRouting.canonicalRouting
          : '') ||
        f.destination_iata ||
        f.origin_iata ||
        ''
      ).toLowerCase();
      const destName = (
        (resolvedRouting &&
        resolvedRouting.fullDestinationDisplay &&
        resolvedRouting.fullDestinationDisplay !== 'Destination Not Available'
          ? resolvedRouting.fullDestinationDisplay
          : '') ||
        f.destinationName ||
        f.originName ||
        ''
      ).toLowerCase();
      const gate = (f.gateNumber || '').toLowerCase();

      return (
        fltNum.includes(q) ||
        `${airline}${fltNum}`.includes(q) ||
        `${airline} ${fltNum}`.includes(q) ||
        destCode.includes(q) ||
        destName.includes(q) ||
        gate.includes(q)
      );
    });
  }, [flightsToUse, selectedDirection, selectedConcourse, filterAddedOnly, filterQuery, state.flights, routingRevision]);

  // Total added count in the entire live stream
  const totalAddedCount = useMemo(() => {
    return flightsToUse.filter((f) => getAddedSlotIndices(f).length > 0).length;
  }, [flightsToUse, state.flights]);

  const handleApplyFlight = (flight: DxbRawFlight, slotIndex: number) => {
    const canonicalKey = FlightNormalizationLookupService.normalizeLiveFlightKey(flight);
    const airline = (flight.airlineCode_iata || (canonicalKey ? canonicalKey.slice(0, 2) : 'EK')).toUpperCase();
    const rawDigits = canonicalKey && canonicalKey.startsWith(airline)
      ? canonicalKey.slice(airline.length)
      : (flight.flightNumber || '').trim().toUpperCase().replace(/^[A-Z\s]+/i, '');
    const fltNum = FlightNormalizationLookupService.formatDisplayNumericDigits(rawDigits, airline);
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
    const gate = isMisconnect ? '' : DestinationLookupService.normalizeGate(flight.gateNumber || '');

    const updatedFlights = [...state.flights];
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
    const isAlreadyLoadedHere =
      currentEntry &&
      ((currentEntry.flightNumber && fltNum && currentEntry.flightNumber === fltNum) ||
        (currentEntry.destinationCode === destCode && (isMisconnect || currentEntry.gate === gate)));

    if (isAlreadyLoadedHere) {
      // Toggle off / clear if re-clicked
      updatedFlights[slotIndex] = {
        airlineCode: 'EK',
        flightNumber: '',
        destinationCode: '',
        fullDestination: '',
        gate: '',
        passengerInfo: '',
      };
    } else {
      updatedFlights[slotIndex] = {
        airlineCode: airline,
        flightNumber: fltNum,
        destinationCode: destCode,
        fullDestination: resolvedDest,
        isManualDestinationOverride: false,
        gate: isMisconnect ? (currentEntry?.gate || '') : gate,
        isManualGateOverride: false,
        liveGateConflict: undefined,
        recordId: flight.aodbUniqueField || undefined,
        passengerInfo: currentEntry?.passengerInfo || '',
      };
    }

    onChange({
      ...state,
      flights: updatedFlights,
    });
  };

  const handleSetInbound = (flight: DxbRawFlight) => {
    const canonicalKey = FlightNormalizationLookupService.normalizeLiveFlightKey(flight);
    onChange({
      ...state,
      inboundFlight: canonicalKey || flight.flightNumber || '',
    });
  };

  const handleResetFilters = () => {
    setFilterQuery('');
    setSelectedDirection('D');
    setSelectedConcourse('ALL');
    setFilterAddedOnly(false);
  };

  const hasCustomFilters =
    Boolean(filterQuery.trim()) ||
    selectedDirection !== 'D' ||
    selectedConcourse !== 'ALL' ||
    filterAddedOnly;

  return (
    <div className="flex flex-col gap-3 p-3 sm:p-4 text-[var(--theme-text)] text-xs font-sans h-full overflow-hidden">
      {/* Search & Filter Header */}
      <div className="placard-card-container bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-xl p-3 flex flex-col gap-2.5 shrink-0 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
        {/* Title Bar & Counts */}
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <h3 className="text-xs font-bold font-mono text-[var(--theme-text)] tracking-wide">
              Authorized AODB Live Stream Records
            </h3>
          </div>
          <div className="flex items-center gap-2 text-[10px] font-mono">
            {totalAddedCount > 0 && (
              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold flex items-center gap-1">
                <Check className="w-3 h-3 text-emerald-400" />
                <span>{totalAddedCount} Added to Placard</span>
              </span>
            )}
            <span className="text-[var(--theme-text-secondary)]">
              {filtered.length} Flights Available
            </span>
          </div>
        </div>

        {/* Row 1: Search Input & Direction Tabs */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-[var(--theme-text-secondary)] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Search flight, destination, gate..."
              className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-amber-500 rounded-lg pl-8 pr-7 py-1.5 text-xs text-[var(--theme-text)] placeholder-slate-500 focus:outline-none"
            />
            {filterQuery && (
              <button
                type="button"
                onClick={() => setFilterQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] p-0.5 rounded cursor-pointer"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Direction Filter Tabs */}
          <div className="flex items-center gap-1 bg-[var(--theme-input)] p-0.5 rounded-lg border border-[var(--theme-border)] shrink-0">
            <button
              type="button"
              onClick={() => setSelectedDirection('ALL')}
              className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold transition-colors cursor-pointer ${
                selectedDirection === 'ALL'
                  ? 'bg-amber-500 text-[var(--theme-on-warning)] font-black shadow-sm'
                  : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setSelectedDirection('D')}
              className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold transition-colors cursor-pointer ${
                selectedDirection === 'D'
                  ? 'bg-sky-500 text-[var(--theme-on-warning)] font-black shadow-sm'
                  : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
              }`}
            >
              Departures
            </button>
            <button
              type="button"
              onClick={() => setSelectedDirection('A')}
              className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold transition-colors cursor-pointer ${
                selectedDirection === 'A'
                  ? 'bg-emerald-500 text-[var(--theme-on-warning)] font-black shadow-sm'
                  : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
              }`}
            >
              Arrivals
            </button>
          </div>
        </div>

        {/* Row 2: Concourse Filter (matching Image 3 pixel-for-pixel) */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--theme-border)]/80">
          <span
            className="text-[11px] font-mono font-bold uppercase text-amber-400 bg-amber-500/10 px-2.5 py-1 rounded-lg border border-amber-500/30 flex items-center gap-1.5 shrink-0 shadow-sm"
            title="Filtered strictly by Departure Gate (never by stand)"
          >
            <Building2 className="w-3.5 h-3.5 text-sky-400" />
            <span>CONCOURSE (BY GATE) :</span>
          </span>

          <div className="flex flex-wrap items-center gap-1 bg-[var(--theme-input)] p-1 rounded-lg border border-[var(--theme-border)] shadow-sm">
            <button
              type="button"
              onClick={() => setSelectedConcourse('ALL')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                selectedConcourse === 'ALL'
                  ? 'bg-sky-500 text-[var(--theme-on-warning)] font-bold shadow-sm'
                  : 'text-[var(--theme-text)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)]'
              }`}
            >
              ALL
            </button>
            {availableConcourses.map((conc) => {
              const count = concourseCounts[conc] || 0;
              const isSelected = selectedConcourse === conc;
              return (
                <button
                  key={conc}
                  type="button"
                  onClick={() => setSelectedConcourse(conc)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all flex items-center gap-1.5 cursor-pointer ${
                    isSelected
                      ? 'bg-sky-500 text-[var(--theme-on-warning)] font-bold shadow-sm'
                      : 'text-[var(--theme-text)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)]'
                  }`}
                >
                  <span>Concourse {conc}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                      isSelected
                        ? 'bg-[var(--theme-bg)] text-sky-500'
                        : 'bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Quick "Added Only" Filter Toggle */}
          <div className="flex items-center gap-1 ml-auto">
            <button
              type="button"
              onClick={() => setFilterAddedOnly((prev) => !prev)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold border flex items-center gap-1.5 transition-all cursor-pointer ${
                filterAddedOnly
                  ? 'bg-emerald-500 text-[var(--theme-on-warning)] border-emerald-400 shadow-md font-black'
                  : 'bg-[var(--theme-input)] text-[var(--theme-text-secondary)] border-[var(--theme-border)] hover:text-[var(--theme-text)] hover:border-[var(--theme-border)]'
              }`}
              title="Show only flights currently loaded on the placard"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Show Added Only ({totalAddedCount})</span>
            </button>

            {hasCustomFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="px-2 py-1 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] text-[10px] font-mono transition-colors flex items-center gap-1 cursor-pointer"
                title="Reset all filters"
              >
                <RotateCcw className="w-3 h-3" />
                <span className="hidden sm:inline">Reset</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Real-time Placard Synchronization & Quick Table Editor Bar */}
      <div className="placard-card-container bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] rounded-xl p-3 flex flex-col gap-2.5 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out shrink-0">
        <div className="flex items-center justify-between flex-wrap gap-2">
          {/* Inbound Flight Quick Input */}
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5 shrink-0">
              <Plane className="w-3.5 h-3.5 rotate-90 text-amber-400" />
              Inbound Flt (I/B):
            </span>
            <input
              type="text"
              value={state.inboundFlight || ''}
              onChange={(e) =>
                onChange({
                  ...state,
                  inboundFlight: e.target.value.toUpperCase(),
                })
              }
              placeholder="e.g. EK397 or 184"
              className="w-32 bg-[#FFFF00] text-black font-black font-mono text-xs px-2.5 py-1 rounded focus:outline-none shadow-sm uppercase tracking-wider placeholder-neutral-600"
              title="Inbound flight number (e.g. EK397 or 184)"
            />
          </div>

          {/* Direct Switch to Destination Placard Table Button */}
          {onSwitchToDestinationPlacard && (
            <button
              type="button"
              onClick={onSwitchToDestinationPlacard}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] font-mono font-black text-xs transition-all shadow-md cursor-pointer ml-auto"
              title="Open the Destination Placard spreadsheet table to edit flight rows, destinations, gates, or pax numbers"
            >
              <Table className="w-3.5 h-3.5" />
              <span>Edit in Destination Placard</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* 4 Placard Slots Preview Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1 border-t border-[var(--theme-border)]">
          {[0, 1, 2, 3].map((slotIdx) => {
            const entry = state.flights[slotIdx];
            const hasData = Boolean(entry?.flightNumber || entry?.destinationCode);
            const slotStyles = [
              { label: 'Slot 1', border: 'border-amber-500/40', text: 'text-amber-500', bg: 'bg-amber-500/10' },
              { label: 'Slot 2', border: 'border-sky-500/40', text: 'text-sky-500', bg: 'bg-sky-500/10' },
              { label: 'Slot 3', border: 'border-purple-500/40', text: 'text-purple-500', bg: 'bg-purple-500/10' },
              { label: 'Slot 4', border: 'border-emerald-500/40', text: 'text-emerald-500', bg: 'bg-emerald-500/10' },
            ][slotIdx];

            return (
              <div
                key={slotIdx}
                className={`placard-card-item p-1.5 rounded-lg border ${slotStyles.border} ${slotStyles.bg} flex flex-col min-w-0 shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out`}
              >
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className={`font-black uppercase ${slotStyles.text}`}>
                    {slotStyles.label}
                  </span>
                  {hasData && (
                    <span className="text-[9px] px-1 rounded bg-emerald-500/20 text-emerald-500 font-bold">
                      Loaded
                    </span>
                  )}
                </div>
                <div className="text-[11px] font-mono font-bold text-[var(--theme-text)] truncate mt-0.5">
                  {hasData ? (
                    <>
                      <span>{entry.airlineCode || 'EK'} {entry.flightNumber}</span>
                      {entry.destinationCode && (
                        <span className="text-amber-300 ml-1">· {entry.destinationCode}</span>
                      )}
                      {!isMisconnect && entry.gate && (
                        <span className="text-[var(--theme-text-secondary)] ml-1">· {entry.gate.replace(/[()]/g, '')}</span>
                      )}
                    </>
                  ) : (
                    <span className="text-[var(--theme-text-secondary)] italic text-[10px]">[Empty Slot]</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Flight Records List */}
      <div className="flex-1 overflow-y-auto space-y-2.5 px-3 py-1 min-h-0 scrollbar-thin">
        {filtered.length === 0 ? (
          <div className="py-14 text-center text-[var(--theme-text-secondary)] font-mono text-xs flex flex-col items-center justify-center gap-2 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)] border-dashed">
            <p className="text-sm font-bold text-[var(--theme-text-secondary)] uppercase tracking-wider">
              No Matching Flights Found
            </p>
            <p className="text-[11px] text-[var(--theme-text-secondary)]">
              Try adjusting your concourse filter or search query
            </p>
            {hasCustomFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="mt-1 px-3 py-1 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-cyan-500 text-xs font-mono font-bold transition-colors cursor-pointer"
              >
                Reset All Filters
              </button>
            )}
          </div>
        ) : (
          filtered.slice(0, 100).map((flight) => {
            const isDep = flight.arrivalDepartureFlag === 'D';
            const resolvedRouting = isDep ? FlightRoutingService.resolveFlightRecord(flight) : null;
            const code =
              (resolvedRouting && resolvedRouting.canonicalRouting && resolvedRouting.canonicalRouting !== '____'
                ? resolvedRouting.canonicalRouting
                : '') ||
              (isDep ? flight.destination_iata : flight.origin_iata) ||
              '';
            const destName =
              (resolvedRouting &&
              resolvedRouting.fullDestinationDisplay &&
              resolvedRouting.fullDestinationDisplay !== 'Destination Not Available'
                ? resolvedRouting.fullDestinationDisplay
                : '') ||
              (isDep ? flight.destinationName : flight.originName);
            const gate = flight.gateNumber ? DestinationLookupService.normalizeGate(flight.gateNumber) : '—';
            const conc = getFlightConcourse(flight);
            const addedSlots = getAddedSlotIndices(flight);
            const isAdded = addedSlots.length > 0;

            return (
              <div
                key={flight.aodbUniqueField || `${flight.airlineCode_iata}-${flight.flightNumber}-${gate}`}
                className={`placard-card-item p-2.5 rounded-xl border transition-all duration-200 ease-in-out hover:scale-105 hover:shadow-xl ${
                  isAdded
                    ? 'bg-emerald-500/10 border-emerald-500/60 shadow-lg ring-1 ring-emerald-500/20'
                    : 'bg-[var(--theme-card)] border-[var(--theme-border)] hover:bg-[var(--theme-hover)] shadow-lg'
                } flex flex-col sm:flex-row sm:items-center justify-between gap-2.5`}
              >
                {/* Flight Info Area */}
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      isAdded
                        ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                        : isDep
                        ? 'bg-sky-500/20 text-sky-400 border border-sky-500/30'
                        : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                    }`}
                  >
                    <Plane className={`w-4 h-4 ${!isDep ? 'rotate-90' : ''}`} />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <strong className="text-xs font-mono font-bold text-[var(--theme-text)] tracking-wide">
                        {flight.airlineCode_iata || 'EK'} {flight.flightNumber}
                      </strong>

                      {!isMisconnect && (
                        <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] border border-[var(--theme-border)]">
                          Gate {gate}
                        </span>
                      )}

                      {conc && (
                        <span className="text-[9px] font-mono font-bold px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-500 border border-sky-500/30">
                          Conc {conc}
                        </span>
                      )}

                      {/* Prominent Added Badge */}
                      {isAdded && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/25 text-emerald-300 border border-emerald-400/60 font-black flex items-center gap-1 shadow-sm">
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span>Added: Flt {addedSlots.map((s) => s + 1).join(', ')}</span>
                        </span>
                      )}
                    </div>

                    <div className="text-[11px] text-[var(--theme-text-secondary)] font-sans truncate mt-0.5">
                      {code ? (
                        <strong className="text-amber-300 font-mono mr-1">{code.toUpperCase()}</strong>
                      ) : null}
                      <span>· {destName || DestinationLookupService.lookup(code) || 'Dubai (DXB)'}</span>
                    </div>
                  </div>
                </div>

                {/* Load Flt 1, 2, 3, 4 Action Buttons */}
                <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center flex-wrap">
                  {/* Load Flt 1 Button */}
                  {(() => {
                    const isSlot1 = addedSlots.includes(0);
                    return (
                      <button
                        type="button"
                        onClick={() => handleApplyFlight(flight, 0)}
                        className={`px-2.5 py-1 rounded font-mono text-[10px] font-bold transition-all cursor-pointer ${
                          isSlot1
                            ? 'bg-amber-500 text-[var(--theme-on-warning)] font-black border border-amber-300 shadow-md ring-1 ring-amber-400'
                            : 'bg-amber-500/15 hover:bg-amber-500 text-amber-500 hover:text-[var(--theme-on-warning)] border border-amber-500/40 hover:border-amber-400'
                        }`}
                        title={isSlot1 ? 'Loaded in Flight 1 Slot (click to unload)' : 'Load into Flight 1 Slot'}
                      >
                        {isSlot1 ? '✓ Flt 1' : 'Load Flt 1'}
                      </button>
                    );
                  })()}

                  {/* Load Flt 2 Button */}
                  {(() => {
                    const isSlot2 = addedSlots.includes(1);
                    return (
                      <button
                        type="button"
                        onClick={() => handleApplyFlight(flight, 1)}
                        className={`px-2.5 py-1 rounded font-mono text-[10px] font-bold transition-all cursor-pointer ${
                          isSlot2
                            ? 'bg-sky-400 text-[var(--theme-on-warning)] font-black border border-sky-200 shadow-md ring-1 ring-sky-300'
                            : 'bg-sky-500/15 hover:bg-sky-500 text-sky-500 hover:text-[var(--theme-on-warning)] border border-sky-500/40 hover:border-sky-400'
                        }`}
                        title={isSlot2 ? 'Loaded in Flight 2 Slot (click to unload)' : 'Load into Flight 2 Slot'}
                      >
                        {isSlot2 ? '✓ Flt 2' : 'Load Flt 2'}
                      </button>
                    );
                  })()}

                  {/* Load Flt 3 Button */}
                  {(() => {
                    const isSlot3 = addedSlots.includes(2);
                    return (
                      <button
                        type="button"
                        onClick={() => handleApplyFlight(flight, 2)}
                        className={`px-2.5 py-1 rounded font-mono text-[10px] font-bold transition-all cursor-pointer ${
                          isSlot3
                            ? 'bg-purple-400 text-[var(--theme-on-warning)] font-black border border-purple-200 shadow-md ring-1 ring-purple-300'
                            : 'bg-purple-500/15 hover:bg-purple-500 text-purple-500 hover:text-[var(--theme-on-warning)] border border-purple-500/40 hover:border-purple-400'
                        }`}
                        title={isSlot3 ? 'Loaded in Flight 3 Slot (click to unload)' : 'Load into Flight 3 Slot'}
                      >
                        {isSlot3 ? '✓ Flt 3' : 'Load Flt 3'}
                      </button>
                    );
                  })()}

                  {/* Load Flt 4 Button */}
                  {(() => {
                    const isSlot4 = addedSlots.includes(3);
                    return (
                      <button
                        type="button"
                        onClick={() => handleApplyFlight(flight, 3)}
                        className={`px-2.5 py-1 rounded font-mono text-[10px] font-bold transition-all cursor-pointer ${
                          isSlot4
                            ? 'bg-emerald-400 text-[var(--theme-on-warning)] font-black border border-emerald-200 shadow-md ring-1 ring-emerald-300'
                            : 'bg-emerald-500/15 hover:bg-emerald-500 text-emerald-500 hover:text-[var(--theme-on-warning)] border border-emerald-500/40 hover:border-emerald-400'
                        }`}
                        title={isSlot4 ? 'Loaded in Flight 4 Slot (click to unload)' : 'Load into Flight 4 Slot'}
                      >
                        {isSlot4 ? '✓ Flt 4' : 'Load Flt 4'}
                      </button>
                    );
                  })()}

                  {/* Optional Set Inbound for Arrival flights */}
                  {!isDep && (
                    <button
                      type="button"
                      onClick={() => handleSetInbound(flight)}
                      className="px-2 py-1 rounded bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-amber-500 font-mono text-[10px] font-bold border border-[var(--theme-border)] transition-colors cursor-pointer"
                      title="Set as Placard Inbound Flight (I/B)"
                    >
                      Set I/B
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
