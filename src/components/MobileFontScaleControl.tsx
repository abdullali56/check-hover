/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { useMobileFontScale } from '../utils/useMobileFontScale';

interface MobileFontScaleControlProps {
  className?: string;
}

export const MobileFontScaleControl: React.FC<MobileFontScaleControlProps> = ({ className = '' }) => {
  const [scale, setScale] = useMobileFontScale();

  return (
    <div
      className={`inline-flex items-center bg-[var(--theme-bg)]/90 border border-[var(--theme-border)]/80 rounded p-0.5 gap-0.5 font-mono select-none shadow-xs shrink-0 ${className}`}
      title="Mobile Card Font Size: A- (Small), A (Medium), A+ (Large)"
      aria-label="Mobile font size control"
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setScale('sm');
        }}
        className={`px-1.5 py-0.5 rounded text-[10px] font-bold leading-none transition-all cursor-pointer ${
          scale === 'sm'
            ? 'bg-amber-400 text-[var(--theme-on-warning)] font-black shadow-xs'
            : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)]'
        }`}
        title="Small font size (A-)"
      >
        A-
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setScale('md');
        }}
        className={`px-1.5 py-0.5 rounded text-[10px] font-bold leading-none transition-all cursor-pointer ${
          scale === 'md'
            ? 'bg-amber-400 text-[var(--theme-on-warning)] font-black shadow-xs'
            : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)]'
        }`}
        title="Medium font size (A - Default)"
      >
        A
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setScale('lg');
        }}
        className={`px-1.5 py-0.5 rounded text-[10px] font-bold leading-none transition-all cursor-pointer ${
          scale === 'lg'
            ? 'bg-amber-400 text-[var(--theme-on-warning)] font-black shadow-xs'
            : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)]'
        }`}
        title="Large font size (A+)"
      >
        A+
      </button>
    </div>
  );
};
