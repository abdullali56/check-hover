/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { FloatingWindowState } from '../../types/placard';
import { IdCard, Pin, ExternalLink, FileSpreadsheet, FileText, Bus, Palette, Layers } from 'lucide-react';

interface MinimizedToolTrayProps {
  minimizedWindows: FloatingWindowState[];
  onRestore: (id: string) => void;
}

function getTrayIcon(title: string) {
  const t = title.toLowerCase();
  if (t.includes('excel') || t.includes('action plan')) return <FileSpreadsheet className="w-3 h-3" />;
  if (t.includes('notebook') || t.includes('.text')) return <FileText className="w-3 h-3" />;
  if (t.includes('bus')) return <Bus className="w-3 h-3" />;
  if (t.includes('design') || t.includes('theme')) return <Palette className="w-3 h-3" />;
  if (t.includes('operations') || t.includes('developer')) return <Layers className="w-3 h-3" />;
  return <IdCard className="w-3 h-3" />;
}

export const MinimizedToolTray: React.FC<MinimizedToolTrayProps> = ({
  minimizedWindows,
  onRestore,
}) => {
  if (minimizedWindows.length === 0) return null;

  return (
    <div
      className="fixed bottom-16 sm:bottom-4 left-3 sm:left-4 z-[9990] flex flex-wrap items-center gap-2 max-w-[calc(100vw-10rem)] sm:max-w-[calc(100vw-2rem)] select-none pointer-events-auto"
      role="region"
      aria-label="Minimized tool windows"
    >
      {minimizedWindows.map((win) => (
        <button
          key={win.id}
          type="button"
          onClick={() => onRestore(win.id)}
          className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--theme-card)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[var(--theme-text)] shadow-xl backdrop-blur-md transition-all duration-200 cursor-pointer group"
          title={`Click to restore ${win.title}`}
          aria-label={`Restore ${win.title}`}
        >
          <div className="w-5 h-5 rounded bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
            {getTrayIcon(win.title)}
          </div>
          <span className="text-xs font-mono font-bold truncate max-w-[120px] sm:max-w-none">{win.title}</span>
          {win.isPinned && (
            <Pin className="w-2.5 h-2.5 text-cyan-400 fill-cyan-400" />
          )}
          <ExternalLink className="w-3 h-3 text-[var(--theme-text-secondary)] group-hover:text-amber-400 transition-colors" />
        </button>
      ))}
    </div>
  );
};
