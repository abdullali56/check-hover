/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { CheckSquare, Square } from 'lucide-react';

export interface AoccFilterGridItem {
  id: string;
  label: string;
  count: number;
  title?: string;
}

interface AoccFilterGridProps {
  title: string;
  icon: React.ReactNode;
  badgeTitle?: string;
  items: AoccFilterGridItem[];
  selectedIds: string[];
  allCount: number;
  visibleCount: number;
  onSelectAll: () => void;
  onToggleItem: (id: string) => void;
  columnsClassName?: string;
  accentTone?: 'emerald' | 'blue';
  totalVisibleLabel?: string;
}

export const AoccFilterGrid: React.FC<AoccFilterGridProps> = ({
  title,
  icon,
  badgeTitle,
  items,
  selectedIds,
  allCount,
  visibleCount,
  onSelectAll,
  onToggleItem,
  columnsClassName = 'grid-cols-2 lg:grid-cols-3',
  accentTone = 'emerald',
  totalVisibleLabel = 'Total Visible:',
}) => {
  const isAllSelected = selectedIds.length === 0;

  const tone =
    accentTone === 'blue'
      ? {
          headerBadge: 'text-blue-500 bg-blue-500/10 border-blue-500/30',
          visibleContainer: 'bg-blue-500/15 border-blue-500/40 text-blue-500',
          visibleCountPill: 'bg-blue-600 text-[var(--theme-on-accent)]',
          activeButton:
            'bg-blue-600 hover:bg-blue-500 text-[var(--theme-on-accent)] font-bold shadow-sm border border-blue-500',
          activeCountPill: 'bg-[var(--theme-card)] text-blue-500 font-bold',
        }
      : {
          headerBadge: 'text-emerald-500 bg-emerald-500/10 border-emerald-500/30',
          visibleContainer: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500',
          visibleCountPill: 'bg-emerald-600 text-[var(--theme-on-accent)]',
          activeButton:
            'bg-emerald-600 hover:bg-emerald-500 text-[var(--theme-on-accent)] font-bold shadow-sm border border-emerald-500',
          activeCountPill: 'bg-[var(--theme-card)] text-emerald-500 font-bold',
        };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span
          className={`text-[11px] font-mono font-bold uppercase px-2.5 py-1 rounded-lg border flex items-center gap-1.5 shrink-0 shadow-sm w-fit ${tone.headerBadge}`}
          title={badgeTitle}
        >
          {icon}
          <span>{title}</span>
        </span>
        {!isAllSelected && (
          <div
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono font-bold border ${tone.visibleContainer}`}
            title={`Total visible across [${selectedIds.join(' + ')}]: ${visibleCount} flights`}
          >
            <span className="uppercase tracking-wider">{totalVisibleLabel}</span>
            <span
              className={`px-1.5 py-0.2 rounded-full font-mono font-black text-[11px] shadow-sm ${tone.visibleCountPill}`}
            >
              {visibleCount}
            </span>
          </div>
        )}
      </div>

      {/* Fixed Operational Multi-Select Grid (Zero Horizontal Scroll) */}
      <div
        className={`flight-card-container grid ${columnsClassName} gap-1.5 p-1.5 rounded-lg border shadow-lg bg-[var(--theme-toolbar)] border-[var(--theme-border)] w-full transition-all duration-200 ease-in-out`}
      >
        {/* ALL Card */}
        <button
          type="button"
          onClick={onSelectAll}
          className={`flight-feed-interactive px-2.5 py-1.5 text-xs font-semibold rounded-md transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer flex items-center justify-between gap-1.5 select-none min-w-0 ${
            isAllSelected
              ? tone.activeButton
              : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] bg-[var(--theme-card)]'
          }`}
          title={
            isAllSelected
              ? `All active (${allCount} flights)`
              : `Click ALL to select all (${allCount} flights)`
          }
        >
          <span className="flex items-center gap-1.5 min-w-0">
            {isAllSelected ? (
              <CheckSquare className="w-3.5 h-3.5 text-[var(--theme-on-accent)] shrink-0" />
            ) : (
              <Square className="w-3.5 h-3.5 text-[var(--theme-text-secondary)] shrink-0 opacity-70" />
            )}
            <span
              className={`uppercase truncate ${
                isAllSelected ? 'text-[var(--theme-on-accent)] font-bold' : ''
              }`}
            >
              ALL
            </span>
          </span>
          <span
            className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono shrink-0 ${
              isAllSelected
                ? tone.activeCountPill
                : 'bg-[var(--theme-badge-bg)] text-[var(--theme-text-secondary)] font-medium'
            }`}
          >
            {allCount}
          </span>
        </button>

        {/* Individual Option Cards */}
        {items.map((item) => {
          const isSelected = selectedIds.some(
            (id) => id.toLowerCase() === item.id.toLowerCase()
          );
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onToggleItem(item.id)}
              className={`flight-feed-interactive px-2.5 py-1.5 text-xs font-semibold rounded-md transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer flex items-center justify-between gap-1.5 select-none min-w-0 ${
                isSelected
                  ? tone.activeButton
                  : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] bg-[var(--theme-card)]'
              }`}
              title={item.title || `${isSelected ? 'Selected' : 'Toggle'}: ${item.label} (${item.count} flights)`}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                {isSelected ? (
                  <CheckSquare className="w-3.5 h-3.5 text-[var(--theme-on-accent)] shrink-0" />
                ) : (
                  <Square className="w-3.5 h-3.5 text-[var(--theme-text-secondary)] shrink-0 opacity-70" />
                )}
                <span
                  className={`uppercase truncate ${
                    isSelected ? 'text-[var(--theme-on-accent)] font-bold' : ''
                  }`}
                >
                  {item.label}
                </span>
              </span>
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono shrink-0 ${
                  isSelected
                    ? tone.activeCountPill
                    : 'bg-[var(--theme-badge-bg)] text-[var(--theme-text-secondary)] font-medium'
                }`}
              >
                {item.count}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
