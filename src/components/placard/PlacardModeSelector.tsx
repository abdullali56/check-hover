/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { PlacardMode, SavedArrangement } from '../../types/placard';
import {
  User,
  Table,
  BookmarkCheck,
  Sparkles,
} from 'lucide-react';

interface PlacardModeSelectorProps {
  currentMode: PlacardMode;
  onSelectMode: (mode: PlacardMode) => void;
  savedArrangements?: SavedArrangement[];
  onSelectSavedArrangement?: (arrangement: SavedArrangement) => void;
}

interface ModeItem {
  id: PlacardMode;
  label: string;
  shortLabel: string;
  icon: React.ReactNode;
}

const MODES: ModeItem[] = [
  {
    id: 'GRID_TABLE',
    label: 'DESTINATION PLACARD',
    shortLabel: 'Destination Placard',
    icon: <Table className="w-3.5 h-3.5 text-amber-400" />,
  },
  {
    id: 'PASSENGER_NAME',
    label: 'Passenger Name Placard',
    shortLabel: 'Pax Name',
    icon: <User className="w-3.5 h-3.5 text-cyan-400" />,
  },
];

export const PlacardModeSelector: React.FC<PlacardModeSelectorProps> = ({
  currentMode,
  onSelectMode,
  savedArrangements = [],
  onSelectSavedArrangement,
}) => {
  return (
    <nav
      className="flex items-center justify-between gap-2 p-1.5 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] overflow-x-auto scrollbar-none shrink-0 select-none"
      aria-label="Placard Mode Selection"
    >
      <div className="flex items-center gap-1.5 flex-wrap">
        {MODES.map((mode) => {
          const isActive = currentMode === mode.id;
          return (
            <button
              key={mode.id}
              type="button"
              onClick={() => onSelectMode(mode.id)}
              className={`placard-interactive flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all duration-200 ease-in-out hover:scale-105 hover:shadow-xl whitespace-nowrap cursor-pointer shrink-0 ${
                isActive
                  ? 'bg-amber-500 text-[var(--theme-on-warning)] shadow-lg ring-1 ring-amber-400 font-extrabold'
                  : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)]/80 bg-[var(--theme-card)]/70 border border-[var(--theme-border)] shadow-lg'
              }`}
              title={mode.label}
            >
              {mode.icon}
              <span className="hidden sm:inline">{mode.label}</span>
              <span className="sm:hidden">{mode.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* Saved Arrangements Quick List right next to Auto Placard Live Feed filter */}
      {savedArrangements.length > 0 && (
        <div className="relative group shrink-0">
          <button
            type="button"
            className="placard-interactive flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 hover:text-cyan-200 text-xs font-mono font-bold transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer shrink-0 shadow-lg hover:shadow-xl"
          >
            <BookmarkCheck className="w-3.5 h-3.5 text-cyan-400" />
            <span>Saved Arrangements ({savedArrangements.length})</span>
          </button>
          
          <div className="absolute right-0 top-full mt-1 w-48 bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg shadow-xl hidden group-hover:block z-50">
            {savedArrangements.map((arr) => (
              <button
                key={arr.id}
                type="button"
                data-placard-no-scale="true"
                onClick={() => {
                  onSelectMode('GRID_TABLE');
                  if (onSelectSavedArrangement) {
                    onSelectSavedArrangement(arr);
                  }
                }}
                className="block w-full text-left px-3 py-2 text-xs text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)] font-mono transition-colors duration-200 ease-in-out"
              >
                {arr.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </nav>
  );
};
