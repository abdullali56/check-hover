/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Radio } from 'lucide-react';

export interface AfterShiftNoticeItem {
  key: string;
  text: string;
}

interface AfterShiftNoticeProps {
  items: AfterShiftNoticeItem[];
  title?: string;
  className?: string;
}

/**
 * Compact red-capsule advisory strip that matches the AOCC Overview broadcast banner.
 * It lists flights shown even though they fall after the current shift boundary
 * (after 17:00 for Morning Shift, after 05:00 for Night Shift).
 */
export const AfterShiftNotice: React.FC<AfterShiftNoticeProps> = ({
  items,
  title = 'AFTER SHIFT ADVISORY',
  className = '',
}) => {
  if (!items || items.length === 0) return null;

  const fullText = `${title}: ${items.map((item) => item.text).join(' · ')}. Shown even after shift.`;

  return (
    <div
      role="status"
      aria-label={title}
      className={`flight-card-container w-full p-2 rounded-2xl border border-emerald-500/40 shadow-sm flex flex-row items-center gap-2 font-mono text-xs bg-[var(--theme-card)] overflow-hidden ${className}`}
    >
      <span className="shrink-0 flex items-center" aria-hidden="true">
        <Radio className="w-4 h-4 text-emerald-500 shrink-0 animate-pulse" />
      </span>
      <div
        className="flex-1 w-full max-w-full overflow-hidden py-0.5 relative min-w-0"
        style={{ contain: 'paint' }}
      >
        <span
          className="block w-full max-w-full truncate bg-red-600 text-[var(--theme-on-accent)] font-mono font-bold text-xs sm:text-[12px] px-3.5 py-1.5 rounded-md shadow-md tracking-wide"
          title={fullText}
        >
          {fullText}
        </span>
      </div>
    </div>
  );
};
