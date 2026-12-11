/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { SavedArrangement, PlacardStylingSettings, DEFAULT_PLACARD_STYLING } from '../../types/placard';
import { PlacardPreview } from './PlacardPreview';
import { PlacardPrintService } from '../../services/PlacardPrintService';
import { WorkspaceSettingsService } from '../../services/WorkspaceSettingsService';
import { Printer, Edit3, X, Sparkles } from 'lucide-react';

interface SavedPlacardModalProps {
  isOpen: boolean;
  onClose: () => void;
  arrangement: SavedArrangement | null;
  onEdit: (arrangement: SavedArrangement) => void;
}

export const SavedPlacardModal: React.FC<SavedPlacardModalProps> = ({
  isOpen,
  onClose,
  arrangement,
  onEdit,
}) => {
  if (!isOpen || !arrangement) return null;

  const stylingSettings: PlacardStylingSettings = WorkspaceSettingsService.loadPlacardStyling();

  const arrangementFlights = Array.isArray(arrangement?.flights) ? arrangement.flights : [];

  const effectiveStyling: PlacardStylingSettings = arrangement.stylingSettings || stylingSettings;

  // Construct placard form state from arrangement
  const placardState = {
    inboundFlight: arrangement.inboundFlight || arrangement.name?.match(/I\/B\s*([A-Z0-9]+)/i)?.[1] || 'EK',
    placardType: arrangement.placardType || ((arrangementFlights[0]?.remarks ? 'RUSH CONNECTIONS' : 'CONNECTIONS') as any),
    remarks: arrangement.remarks ?? (arrangementFlights[0]?.remarks || ''),
    flights: arrangementFlights,
  };

  const handlePrint = () => {
    PlacardPrintService.printPlacard(placardState, effectiveStyling);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--theme-overlay)] backdrop-blur-sm p-4 animate-fadeIn">
      <div data-placard-modal="true" className="placard-card-container bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-2xl w-full max-w-3xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--theme-border)] bg-[var(--theme-bg)]/80">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-amber-500/20 text-amber-400 border border-amber-500/30">
              <Sparkles className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[var(--theme-text)] font-sans">{arrangement.name}</h2>
              <p className="text-xs text-[var(--theme-text-secondary)] font-mono">
                Last updated: {new Date(arrangement.updatedAt || Date.now()).toLocaleTimeString()} ({arrangementFlights.length} flights)
                {arrangementFlights[0]?.recordId ? ` · Master ID: ${arrangementFlights[0].recordId}` : ''}
                {placardState.placardType !== 'MISCONNECT' && arrangementFlights[0]?.gate ? ` · Gate ${arrangementFlights[0].gate}` : ''}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="placard-interactive p-2 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] rounded-lg hover:bg-[var(--theme-card-secondary)] transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body: Live Preview */}
        <div className="flex-1 overflow-y-auto p-6 flex items-center justify-center bg-[var(--theme-bg)] min-h-[420px]">
          <div className="w-full max-w-[842px] mx-auto flex items-center justify-center shadow-2xl">
            <PlacardPreview
              mode="GRID_TABLE"
              state={placardState}
              settings={effectiveStyling}
              isEnlarged={true}
            />
          </div>
        </div>

        {/* Modal Footer: Actions */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-[var(--theme-border)] bg-[var(--theme-bg)]/90">
          <button
            onClick={onClose}
            className="placard-interactive px-4 py-2 rounded-xl text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)] font-medium text-sm shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out cursor-pointer"
          >
            Close
          </button>
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                onEdit(arrangement);
                onClose();
              }}
              className="placard-interactive px-4 py-2 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-amber-500 font-semibold text-sm border border-[var(--theme-border)] flex items-center gap-2 shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out cursor-pointer"
            >
              <Edit3 className="w-4 h-4" />
              Edit Arrangement
            </button>
            <button
              onClick={handlePrint}
              className="placard-interactive px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-[var(--theme-on-warning)] font-bold text-sm flex items-center gap-2 shadow-lg hover:shadow-xl shadow-amber-500/20 hover:scale-105 transition-all duration-200 ease-in-out cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Reprint Placard
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
