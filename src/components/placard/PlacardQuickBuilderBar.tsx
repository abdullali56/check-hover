/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  usePlacardBuilderSelection,
  buildArrangementFromSelection,
  setPlacardPrefillArrangement,
} from '../../utils/liveFlightsStore';
import { useFloatingWorkspace } from '../floating/FloatingWindowManager';
import { PAGING_PLACARD_TOOL_ID } from '../floating/ToolRegistry';
import { PlacardPrintService } from '../../services/PlacardPrintService';
import { FlightRoutingService } from '../../services/FlightRoutingService';
import { PlacardFormState } from '../../types/placard';
import {
  Printer,
  FileText,
  X,
  PlaneLanding,
  PlaneTakeoff,
  Sparkles,
} from 'lucide-react';

export const PlacardQuickBuilderBar: React.FC = () => {
  const {
    selectedInbound,
    setSelectedInbound,
    selectedDepartures,
    toggleDeparture,
    clearSelection,
  } = usePlacardBuilderSelection();

  const [, setRoutingRevision] = React.useState(0);
  React.useEffect(() => FlightRoutingService.subscribe(() => setRoutingRevision((v) => v + 1)), []);

  const { openTool } = useFloatingWorkspace();

  const hasSelection = selectedInbound || selectedDepartures.length > 0;

  if (!hasSelection) {
    return null;
  }

  const handleOpenPlacard = () => {
    const arrangement = buildArrangementFromSelection(selectedInbound, selectedDepartures);
    setPlacardPrefillArrangement(arrangement);
    openTool(PAGING_PLACARD_TOOL_ID);
  };

  const handlePrintPlacard = () => {
    const arrangement = buildArrangementFromSelection(selectedInbound, selectedDepartures);
    setPlacardPrefillArrangement(arrangement);
    openTool(PAGING_PLACARD_TOOL_ID);

    const formState: PlacardFormState = {
      inboundFlight: arrangement.inboundFlight || '',
      placardType: arrangement.placardType || 'CONNECTIONS',
      remarks: arrangement.remarks || '',
      flights: arrangement.flights || [],
    };

    PlacardPrintService.printPlacard(formState);
  };

  return (
    <aside
      aria-label="Placard quick builder"
      data-placard-quick-builder="true"
      className="fixed bottom-4 sm:bottom-6 left-1/2 -translate-x-1/2 z-[9999] w-[95%] max-w-4xl bg-[var(--theme-bg)]/95 border-2 border-amber-500 rounded-2xl shadow-[0_12px_40px_rgba(0,0,0,0.85)] backdrop-blur-md px-3 sm:px-5 py-3 animate-in fade-in slide-in-from-bottom-4 transition-[box-shadow] duration-200 ease-in-out hover:shadow-2xl"
    >
      <div className="flex flex-col md:flex-row items-center justify-between gap-3">
        {/* Left: Live Selection Status */}
        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          {/* Header pill */}
          <div className="placard-card-item flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 font-mono text-xs font-bold uppercase tracking-wider shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out">
            <Sparkles className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
            <span>Placard Builder</span>
          </div>

          {/* Inbound Selection */}
          <div className="flex items-center gap-1.5">
            {selectedInbound ? (
              <span className="placard-card-item inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-mono text-xs font-bold shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out">
                <PlaneLanding className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>
                  I/B: {selectedInbound.flightNumber} ({selectedInbound.origin_iata || 'ARR'})
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedInbound(null)}
                  className="placard-interactive p-0.5 rounded hover:bg-emerald-500/30 text-emerald-400 hover:text-[var(--theme-text)] transition-all duration-200 ease-in-out hover:scale-105"
                  title="Remove Inbound flight"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ) : (
              <span className="placard-card-item inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] text-[var(--theme-text-secondary)] font-mono text-xs shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out">
                <PlaneLanding className="w-3.5 h-3.5 text-[var(--theme-text-secondary)] shrink-0" />
                <span>No Inbound chosen (select from Arrivals)</span>
              </span>
            )}
          </div>

          {/* Departures Selection */}
          <div className="flex items-center gap-1.5">
            {selectedDepartures.length > 0 ? (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="placard-card-item inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500/20 border border-sky-500/40 text-sky-300 font-mono text-xs font-bold shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out">
                  <PlaneTakeoff className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span>
                    Departures ({selectedDepartures.length}):
                  </span>
                </span>
                <div className="flex items-center gap-1 flex-wrap max-w-[280px] sm:max-w-[340px]">
                  {selectedDepartures.map((dep) => {
                    const resolved = FlightRoutingService.resolveFlightRecord(dep);
                    const displayDest =
                      resolved.canonicalRouting && resolved.canonicalRouting !== '____'
                        ? resolved.canonicalRouting
                        : dep.destination_iata || '';
                    return (
                    <span
                      key={dep.aodbUniqueField || dep.flightNumber}
                      className="placard-card-item inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] text-[var(--theme-text)] font-mono text-[11px] font-semibold shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out"
                    >
                      <span>
                        {dep.flightNumber}
                        {displayDest ? ` [${displayDest}]` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleDeparture(dep)}
                        className="placard-interactive hover:text-rose-400 transition-all duration-200 ease-in-out hover:scale-105"
                        title="Remove flight"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </span>
                    );
                  })}
                </div>
              </div>
            ) : (
              <span className="placard-card-item inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] text-[var(--theme-text-secondary)] font-mono text-xs shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out">
                <PlaneTakeoff className="w-3.5 h-3.5 text-[var(--theme-text-secondary)] shrink-0" />
                <span>0 Departures (select from Departures)</span>
              </span>
            )}
          </div>
        </div>

        {/* Right: Action Buttons */}
        <div className="flex items-center gap-2 w-full md:w-auto justify-end">
          {/* Print Option: Auto-generates placard & launches print */}
          <button
            type="button"
            onClick={handlePrintPlacard}
            className="placard-interactive flex-1 md:flex-none flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] font-sans font-black text-xs sm:text-sm shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out cursor-pointer whitespace-nowrap"
            title="Auto-select flights into placard and open print dialog"
          >
            <Printer className="w-4 h-4" />
            <span>Print Placard</span>
          </button>

          {/* Open in Placard: Loads flights into Paging Placard editor */}
          <button
            type="button"
            onClick={handleOpenPlacard}
            className="placard-interactive flex-1 md:flex-none flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text)] font-sans font-bold text-xs sm:text-sm border border-[var(--theme-border)] shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out cursor-pointer whitespace-nowrap"
            title="Open Paging Placard tool with selected flights"
          >
            <FileText className="w-4 h-4 text-emerald-400" />
            <span>Get into Placard</span>
          </button>

          {/* Clear button */}
          <button
            type="button"
            onClick={clearSelection}
            className="placard-interactive p-2 rounded-xl bg-[var(--theme-card)] hover:bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] hover:text-rose-400 border border-[var(--theme-border)] shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out cursor-pointer"
            title="Clear all selected flights"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );
};
