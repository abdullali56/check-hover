/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { useDXBTheme } from '../../utils/themeSystem';
import {
  IdCard,
  Pin,
  PinOff,
  Minus,
  Maximize2,
  Minimize2,
  X,
  FileSpreadsheet,
  FileText,
  Bus,
  Palette,
  Layers,
} from 'lucide-react';

interface FloatingWindowTitleBarProps {
  title: string;
  isPinned: boolean;
  isMaximized: boolean;
  onDragStart: (e: React.MouseEvent | React.TouchEvent) => void;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onTogglePin: () => void;
  onClose: () => void;
}

function getTitleIcon(title: string) {
  const t = title.toLowerCase();
  if (t.includes('excel') || t.includes('action plan')) {
    return <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />;
  }
  if (t.includes('notebook') || t.includes('.text')) {
    return <FileText className="w-3.5 h-3.5" aria-hidden="true" />;
  }
  if (t.includes('bus')) {
    return <Bus className="w-3.5 h-3.5" aria-hidden="true" />;
  }
  if (t.includes('design') || t.includes('theme')) {
    return <Palette className="w-3.5 h-3.5" aria-hidden="true" />;
  }
  if (t.includes('operations') || t.includes('developer')) {
    return <Layers className="w-3.5 h-3.5" aria-hidden="true" />;
  }
  return <IdCard className="w-3.5 h-3.5" aria-hidden="true" />;
}

export const FloatingWindowTitleBar: React.FC<FloatingWindowTitleBarProps> = ({
  title,
  isPinned,
  isMaximized,
  onDragStart,
  onMinimize,
  onToggleMaximize,
  onTogglePin,
  onClose,
}) => {
  useDXBTheme();

  return (
    <header
      onMouseDown={onDragStart}
      onTouchStart={onDragStart}
      onDoubleClick={onToggleMaximize}
      className="flex items-center justify-between px-3 py-2 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] text-[var(--theme-text)] select-none cursor-move shrink-0 rounded-t-xl"
      aria-label={`${title} title bar`}
    >
      {/* Left side: [Tool icon] [Tool Title] [Pinned badge] */}
      <div className="flex items-center gap-2 min-w-0">
        <div className="w-6 h-6 rounded-md bg-amber-500/20 border border-amber-500/40 text-amber-500 flex items-center justify-center shrink-0">
          {getTitleIcon(title)}
        </div>

        <h2 className="text-xs sm:text-sm font-bold font-mono text-[var(--theme-text)] tracking-tight truncate">
          {title}
        </h2>

        {isPinned && (
          <span
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-cyan-500/15 border border-cyan-500/50 text-cyan-500"
            title="Window is Pinned On Top"
          >
            <Pin className="w-2.5 h-2.5 fill-cyan-500" aria-hidden="true" />
            <span>PINNED</span>
          </span>
        )}
      </div>

      {/* Right side: [Minimize] [Maximize or Restore] [Pin or Unpin] [Close] */}
      <div
        className="flex items-center gap-1 shrink-0 ml-2"
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
      >
        {/* Minimize Button */}
        <button
          type="button"
          onClick={onMinimize}
          className="w-7 h-7 rounded-md bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] flex items-center justify-center transition-colors cursor-pointer"
          title="Minimize to Tray (Alt+M)"
          aria-label="Minimize tool window"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>

        {/* Maximize / Restore Button */}
        <button
          type="button"
          onClick={onToggleMaximize}
          className="w-7 h-7 rounded-md bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] flex items-center justify-center transition-colors cursor-pointer"
          title={isMaximized ? 'Restore Window (Alt+Enter)' : 'Maximize Window (Alt+Enter)'}
          aria-label={isMaximized ? 'Restore window size' : 'Maximize window size'}
        >
          {isMaximized ? (
            <Minimize2 className="w-3.5 h-3.5" />
          ) : (
            <Maximize2 className="w-3.5 h-3.5" />
          )}
        </button>

        {/* Pin / Unpin Button */}
        <button
          type="button"
          onClick={onTogglePin}
          className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
            isPinned
              ? 'bg-cyan-500 text-[var(--theme-on-warning)] hover:bg-cyan-400 font-bold'
              : 'bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] hover:text-cyan-500'
          }`}
          title={isPinned ? 'Unpin from Top (Alt+P)' : 'Pin On Top (Alt+P)'}
          aria-label={isPinned ? 'Unpin window from top' : 'Pin window on top'}
        >
          {isPinned ? (
            <PinOff className="w-3.5 h-3.5" />
          ) : (
            <Pin className="w-3.5 h-3.5" />
          )}
        </button>

        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          className="w-7 h-7 rounded-md bg-[var(--theme-card-secondary)] hover:bg-rose-600 text-[var(--theme-text-secondary)] hover:text-[var(--theme-on-accent)] flex items-center justify-center transition-colors cursor-pointer"
          title="Close Window (Esc or Ctrl+W)"
          aria-label="Close tool window"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
