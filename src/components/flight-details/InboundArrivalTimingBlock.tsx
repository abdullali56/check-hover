/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { useDXBTheme } from '../../utils/themeSystem';
import { formatClockOrPlaceholder } from '../../utils/flightActionPlanSelector';

export interface InboundArrivalTimingBlockProps {
  sta?: string | null;
  eta?: string | null;
  ata?: string | null;
  variant?: 'panel' | 'table-cell' | 'mobile-card';
  staDate?: string;
  etaDate?: string;
  ataDate?: string;
  fontScale?: 'sm' | 'md' | 'lg';
}

/**
 * Compact, consistently aligned STA / ETA / ATA inbound arrival timing block.
 * - Strictly renders HH:mm or "--:--" when unavailable.
 * - Clearly distinguishes Estimated (ETA) and Actual (ATA) arrival without excessive highlighting.
 */
export const InboundArrivalTimingBlock: React.FC<InboundArrivalTimingBlockProps> = ({
  sta,
  eta,
  ata,
  variant = 'panel',
  staDate,
  etaDate,
  ataDate,
  fontScale = 'md',
}) => {
  const { isLight } = useDXBTheme();

  const staClock = formatClockOrPlaceholder(sta);
  const etaClock = formatClockOrPlaceholder(eta);
  const ataClock = formatClockOrPlaceholder(ata);

  const hasSta = staClock !== '--:--';
  const hasEta = etaClock !== '--:--';
  const hasAta = ataClock !== '--:--';

  if (variant === 'table-cell') {
    return (
      <div
        className="grid grid-cols-3 gap-1.5 items-end font-mono tabular-nums leading-none min-w-0"
        aria-label={`STA ${staClock}, ETA ${etaClock}, ATA ${ataClock}`}
      >
        <div className="min-w-0">
          <span className="block text-[9px] font-semibold uppercase tracking-wider text-[var(--theme-text-secondary)]">
            STA
          </span>
          <span
            className={`mt-0.5 block text-[11px] font-bold ${
              hasSta ? 'text-[var(--theme-text)]' : 'text-[var(--theme-text-secondary)]'
            }`}
          >
            {staClock}
          </span>
        </div>

        <div
          className={`min-w-0 pl-1 border-l-2 ${
            hasEta ? 'border-sky-500/60' : 'border-[var(--theme-border)]'
          }`}
        >
          <span
            className={`block text-[9px] font-bold uppercase tracking-wider ${
              hasEta
                ? isLight
                  ? 'text-sky-700'
                  : 'text-sky-300'
                : 'text-[var(--theme-text-secondary)]'
            }`}
          >
            ETA
          </span>
          <span
            className={`mt-0.5 block text-[11px] font-bold ${
              hasEta
                ? isLight
                  ? 'text-sky-700'
                  : 'text-sky-300'
                : 'text-[var(--theme-text-secondary)]'
            }`}
          >
            {etaClock}
          </span>
        </div>

        <div
          className={`min-w-0 pl-1 border-l-2 ${
            hasAta ? 'border-emerald-500/60' : 'border-[var(--theme-border)]'
          }`}
        >
          <span
            className={`block text-[9px] font-bold uppercase tracking-wider ${
              hasAta
                ? isLight
                  ? 'text-emerald-700'
                  : 'text-emerald-400'
                : 'text-[var(--theme-text-secondary)]'
            }`}
          >
            ATA
          </span>
          <span
            className={`mt-0.5 block text-[11px] font-bold ${
              hasAta
                ? isLight
                  ? 'text-emerald-700'
                  : 'text-emerald-400'
                : 'text-[var(--theme-text-secondary)]'
            }`}
          >
            {ataClock}
          </span>
        </div>
      </div>
    );
  }

  if (variant === 'mobile-card') {
    const labelSize = fontScale === 'sm' ? 'text-[8px]' : fontScale === 'lg' ? 'text-[10px]' : 'text-[9px]';
    const timeSize =
      fontScale === 'sm' ? 'text-[10px]' : fontScale === 'lg' ? 'text-sm font-black' : 'text-xs';

    return (
      <div
        className="grid grid-cols-3 gap-2 w-full font-mono tabular-nums"
        aria-label={`STA ${staClock}, ETA ${etaClock}, ATA ${ataClock}`}
      >
        <div className="min-w-0">
          <div className={`${labelSize} uppercase tracking-wider text-[var(--theme-text-secondary)] font-semibold`}>
            STA
          </div>
          <div className={`${timeSize} font-bold text-[var(--theme-text)] mt-0.5`}>
            {staClock}
          </div>
        </div>

        <div className={`min-w-0 pl-2 border-l-2 ${hasEta ? 'border-sky-500/60' : 'border-[var(--theme-border)]'}`}>
          <div
            className={`${labelSize} uppercase tracking-wider font-bold ${
              hasEta ? (isLight ? 'text-sky-700' : 'text-sky-300') : 'text-[var(--theme-text-secondary)]'
            }`}
          >
            ETA
          </div>
          <div
            className={`${timeSize} font-bold mt-0.5 ${
              hasEta ? (isLight ? 'text-sky-700' : 'text-sky-300') : 'text-[var(--theme-text-secondary)]'
            }`}
          >
            {etaClock}
          </div>
        </div>

        <div className={`min-w-0 pl-2 border-l-2 ${hasAta ? 'border-emerald-500/60' : 'border-[var(--theme-border)]'}`}>
          <div
            className={`${labelSize} uppercase tracking-wider font-bold ${
              hasAta ? (isLight ? 'text-emerald-700' : 'text-emerald-400') : 'text-[var(--theme-text-secondary)]'
            }`}
          >
            ATA
          </div>
          <div
            className={`${timeSize} font-bold mt-0.5 ${
              hasAta ? (isLight ? 'text-emerald-700' : 'text-emerald-400') : 'text-[var(--theme-text-secondary)]'
            }`}
          >
            {ataClock}
          </div>
        </div>
      </div>
    );
  }

  // Default 'panel' variant (FlightDetailsModal + Action Plan Inbound Card)
  return (
    <div
      className="grid grid-cols-3 gap-2 font-mono tabular-nums"
      aria-label={`Inbound Arrival Timings: STA ${staClock}, ETA ${etaClock}, ATA ${ataClock}`}
    >
      {/* STA: Scheduled */}
      <div className="p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] min-w-0">
        <div className="flex items-center justify-between gap-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)]">
            STA
          </span>
          <span className="text-[9px] uppercase text-[var(--theme-text-secondary)] truncate">
            Sched
          </span>
        </div>
        <div
          className={`mt-1 text-sm font-bold leading-tight ${
            hasSta ? 'text-[var(--theme-text)]' : 'text-[var(--theme-text-secondary)]'
          }`}
        >
          {staClock}
        </div>
        {staDate && (
          <div className="mt-0.5 text-[10px] text-[var(--theme-text-secondary)] truncate">
            {staDate}
          </div>
        )}
      </div>

      {/* ETA: Estimated (subtle border/accent distinction without excessive highlighting) */}
      <div
        className={`p-2.5 rounded-lg bg-[var(--theme-card)] border min-w-0 ${
          hasEta
            ? isLight
              ? 'border-sky-600/45 border-l-[3px] border-l-sky-600'
              : 'border-sky-400/45 border-l-[3px] border-l-sky-400'
            : 'border-[var(--theme-border)]'
        }`}
      >
        <div className="flex items-center justify-between gap-1">
          <span
            className={`text-[10px] font-bold uppercase tracking-wider ${
              hasEta
                ? isLight
                  ? 'text-sky-700'
                  : 'text-sky-300'
                : 'text-[var(--theme-text-secondary)]'
            }`}
          >
            ETA
          </span>
          <span
            className={`text-[9px] font-semibold uppercase truncate ${
              hasEta
                ? isLight
                  ? 'text-sky-700'
                  : 'text-sky-300'
                : 'text-[var(--theme-text-secondary)]'
            }`}
          >
            Est
          </span>
        </div>
        <div
          className={`mt-1 text-sm font-bold leading-tight ${
            hasEta
              ? isLight
                ? 'text-sky-700'
                : 'text-sky-300'
              : 'text-[var(--theme-text-secondary)]'
          }`}
        >
          {etaClock}
        </div>
        {etaDate && hasEta && (
          <div className="mt-0.5 text-[10px] text-[var(--theme-text-secondary)] truncate">
            {etaDate}
          </div>
        )}
      </div>

      {/* ATA: Actual (distinct verified arrival vs pending "--:--") */}
      <div
        className={`p-2.5 rounded-lg border min-w-0 ${
          hasAta
            ? isLight
              ? 'bg-emerald-50 border-emerald-600/45 border-l-[3px] border-l-emerald-600'
              : 'bg-emerald-500/10 border-emerald-400/45 border-l-[3px] border-l-emerald-400'
            : 'bg-[var(--theme-card)] border-[var(--theme-border)]'
        }`}
      >
        <div className="flex items-center justify-between gap-1">
          <span
            className={`text-[10px] font-bold uppercase tracking-wider ${
              hasAta
                ? isLight
                  ? 'text-emerald-700'
                  : 'text-emerald-400'
                : 'text-[var(--theme-text-secondary)]'
            }`}
          >
            ATA
          </span>
          <span
            className={`text-[9px] font-semibold uppercase truncate ${
              hasAta
                ? isLight
                  ? 'text-emerald-700'
                  : 'text-emerald-400'
                : 'text-[var(--theme-text-secondary)]'
            }`}
          >
            Actual
          </span>
        </div>
        <div
          className={`mt-1 text-sm font-bold leading-tight ${
            hasAta
              ? isLight
                ? 'text-emerald-700'
                : 'text-emerald-400'
              : 'text-[var(--theme-text-secondary)]'
          }`}
        >
          {ataClock}
        </div>
        {ataDate && hasAta && (
          <div className="mt-0.5 text-[10px] text-[var(--theme-text-secondary)] truncate">
            {ataDate}
          </div>
        )}
      </div>
    </div>
  );
};
