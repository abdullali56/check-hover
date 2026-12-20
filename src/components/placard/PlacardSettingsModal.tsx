/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  PlacardStylingSettings,
  PlacardMode,
  PlacardFormState,
  DEFAULT_PLACARD_STYLING,
} from '../../types/placard';
import { PlacardSettingsPanel } from './PlacardSettingsPanel';
import { PlacardPreview } from './PlacardPreview';
import { Settings, X, Eye, Check } from 'lucide-react';

interface PlacardSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: PlacardStylingSettings;
  onChange: (newSettings: PlacardStylingSettings) => void;
  mode?: PlacardMode;
  state?: PlacardFormState;
  flightCount?: number;
}

export const PlacardSettingsModal: React.FC<PlacardSettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onChange,
  mode = 'GRID_TABLE',
  state,
  flightCount,
}) => {
  if (!isOpen) return null;

  const fallbackState: PlacardFormState = state || {
    inboundFlight: 'EK184',
    placardType: 'CONNECTIONS',
    remarks: 'HOT CONNECTION',
    flights: [
      {
        airlineCode: 'EK',
        flightNumber: '318',
        destinationCode: 'NRT',
        fullDestination: 'Tokyo / Narita',
        gate: 'A03',
        passengerInfo: 'PAX: Y20',
      },
      {
        airlineCode: 'EK',
        flightNumber: '384',
        destinationCode: 'BKK',
        fullDestination: 'Bangkok / Suvarnabhumi',
        gate: 'B12',
        passengerInfo: 'PAX: J4',
      },
    ],
  };

  return (
    <div className="fixed inset-0 z-[99999] flex items-center justify-center p-2 sm:p-4 bg-[var(--theme-overlay)] backdrop-blur-md animate-in fade-in duration-150">
      <div data-placard-modal="true" className="placard-card-container w-full max-w-6xl bg-[var(--theme-modal)] border-2 border-amber-500/50 rounded-2xl shadow-2xl overflow-hidden flex flex-col text-[var(--theme-text)] max-h-[95vh] h-[850px]">
        {/* Header Bar */}
        <div className="bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] px-4 sm:px-6 py-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-400 flex items-center justify-center">
              <Settings className="w-4 h-4 animate-spin-slow" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[var(--theme-text)] font-sans flex items-center gap-2">
                <span>Paging Placard Settings & Positioning Tools</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                  REAL-TIME PREVIEW
                </span>
              </h2>
              <p className="text-[11px] text-[var(--theme-text-secondary)] font-sans">
                Adjust font sizing and positioning tools on the left — observe live updates on the right simultaneously
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="placard-interactive flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] font-mono font-bold text-xs shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Apply & Close</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="placard-interactive p-1.5 rounded-lg text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)] transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Dual Side-by-Side Body: Settings on Left, Live Placard Preview on Right! */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* Left Column: Settings & Positioning Tools */}
          <div className="lg:col-span-6 border-b lg:border-b-0 lg:border-r border-[var(--theme-border)] min-h-0 overflow-y-auto">
            <PlacardSettingsPanel
              settings={settings}
              onChange={onChange}
              onClose={onClose}
              isModal={true}
              flightCount={flightCount ?? (Array.isArray(state?.flights) ? state.flights.length : fallbackState.flights.length)}
            />
          </div>

          {/* Right Column: Live Placard Preview Updating in Real-time */}
          <div className="lg:col-span-6 bg-[var(--theme-bg)] p-4 sm:p-6 min-h-0 overflow-y-auto flex flex-col items-center justify-center">
            <div className="w-full flex items-center justify-between mb-3 text-xs font-mono text-[var(--theme-text-secondary)]">
              <span className="flex items-center gap-1.5 font-bold text-amber-300">
                <Eye className="w-3.5 h-3.5 text-amber-400" /> Live Placard View
              </span>
              <span
                className="text-[10px] text-[var(--theme-text-secondary)] uppercase"
                title="Adjusts placard content size only. Page size remains locked to A4 Landscape."
              >
                {settings.layoutOrientation} · {settings.fontScale}% CONTENT SCALE
              </span>
            </div>

            <div className="w-full flex items-center justify-center">
              <PlacardPreview
                mode={mode}
                state={fallbackState}
                settings={settings}
                isEnlarged={false}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
