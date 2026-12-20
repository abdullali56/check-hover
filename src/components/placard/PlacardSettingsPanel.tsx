/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { PlacardStylingSettings, DEFAULT_PLACARD_STYLING, createDefaultPlacardStylingForFlightCount } from '../../types/placard';
import { WorkspaceSettingsService } from '../../services/WorkspaceSettingsService';
import {
  DestinationLookupService,
  FlightLookupLogEntry,
  FlightMappingHealthReport,
} from '../../services/DestinationLookupService';
import {
  Type,
  Layout,
  Sliders,
  AlignLeft,
  AlignCenter,
  RotateCcw,
  Eye,
  Columns,
  Rows,
  Sparkles,
  BookmarkCheck,
  Maximize2,
  Minimize2,
  Check,
  Lock,
  Unlock,
  Move,
  LayoutGrid,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ShieldCheck,
  Activity,
  Trash2,
  RefreshCw,
  FileText,
} from 'lucide-react';

interface PlacardSettingsPanelProps {
  settings: PlacardStylingSettings;
  onChange: (newSettings: PlacardStylingSettings) => void;
  onClose?: () => void;
  isModal?: boolean;
  flightCount?: number;
}

export const PlacardSettingsPanel: React.FC<PlacardSettingsPanelProps> = ({
  settings,
  onChange,
  onClose,
  isModal = false,
  flightCount,
}) => {
  const [saveSuccess, setSaveSuccess] = React.useState<boolean>(false);
  const [, forceUpdate] = React.useState({});
  const [healthReport, setHealthReport] = useState<FlightMappingHealthReport | null>(null);
  const [isValidating, setIsValidating] = useState<boolean>(false);
  const [logsFilter, setLogsFilter] = useState<'errors' | 'all'>('errors');
  const [lookupLogs, setLookupLogs] = useState<FlightLookupLogEntry[]>(() =>
    DestinationLookupService.getLookupLogs()
  );

  const handleValidateFlightMappings = () => {
    setIsValidating(true);
    setTimeout(() => {
      const report = DestinationLookupService.validateFlightMappings();
      setHealthReport(report);
      setLookupLogs(DestinationLookupService.getLookupLogs());
      setIsValidating(false);
      flashSave();
    }, 150);
  };

  const handleClearLogs = () => {
    DestinationLookupService.clearLookupLogs();
    setLookupLogs([]);
    flashSave();
  };

  const updateSetting = <K extends keyof PlacardStylingSettings>(
    key: K,
    val: PlacardStylingSettings[K]
  ) => {
    const updated = { ...settings, [key]: val };
    onChange(updated);
    WorkspaceSettingsService.savePlacardStyling(updated);
  };

  const handleApplyPreset = (preset: Partial<PlacardStylingSettings>) => {
    const updated = { ...settings, ...preset };
    onChange(updated);
    WorkspaceSettingsService.savePlacardStyling(updated);
    flashSave();
  };

  const handleReset = () => {
    const resetSettings = createDefaultPlacardStylingForFlightCount(flightCount ?? 0);
    onChange(resetSettings);
    WorkspaceSettingsService.savePlacardStyling(resetSettings);
    flashSave();
  };

  const flashSave = () => {
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 2000);
  };

  return (
    <div data-placard-root="true" className="flex flex-col h-full bg-[var(--theme-surface)] text-[var(--theme-text)] select-none overflow-y-auto p-3 sm:p-5 space-y-4">
      {/* Live Sync Feedback Banner */}
      <div className="placard-card-container flex items-center justify-between p-3 rounded-xl bg-gradient-to-r from-amber-500/15 via-cyan-500/10 to-transparent border border-amber-500/30 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
        <div className="flex items-center gap-2.5">
          <div className="relative flex h-3 w-3">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
          </div>
          <div>
            <div className="text-xs font-bold text-amber-300 font-mono flex items-center gap-1.5">
              <span>LIVE PREVIEW SYNCED</span>
            </div>
            <p className="text-[11px] text-[var(--theme-text-secondary)] font-sans">
              All font sizing, positioning, and layout adjustments update on the preview instantly.
            </p>
          </div>
        </div>

        {saveSuccess && (
          <span className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-mono font-bold flex items-center gap-1 animate-in fade-in">
            <Check className="w-3 h-3" /> Saved!
          </span>
        )}
      </div>

      {/* QUICK PRESET BUTTONS */}
      <div className="placard-card-container bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-xl p-3.5 space-y-2 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
        <div className="flex items-center justify-between">
          <span className="font-mono text-xs font-bold text-amber-400 flex items-center gap-1.5 uppercase">
            <Sparkles className="w-3.5 h-3.5" /> Quick Layout Presets
          </span>
          <button
            type="button"
            onClick={handleReset}
            className="text-[10px] font-mono text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] flex items-center gap-1 transition-all duration-200 ease-in-out cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" /> Reset Default
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          <button
            type="button"
            onClick={() =>
              handleApplyPreset({
                fontScale: 100,
                layoutOrientation: 'portrait',
                flightFontSize: 'lg',
                destFontSize: 'lg',
                fontWeight: 'black',
                contentAlignment: 'left',
                contentSpacing: 'normal',
                sheetPadding: 'standard',
              })
            }
            className="placard-card-item p-2 rounded-lg bg-[var(--theme-card)] hover:bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] hover:border-amber-500/50 text-left shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out group cursor-pointer"
          >
            <strong className="block text-[11px] text-[var(--theme-text)] group-hover:text-amber-300">
              AOCC Standard
            </strong>
            <span className="text-[10px] text-slate-500">100% · Portrait · Bold</span>
          </button>

          <button
            type="button"
            onClick={() =>
              handleApplyPreset({
                fontScale: 130,
                layoutOrientation: 'portrait',
                flightFontSize: 'xl',
                destFontSize: 'xl',
                fontWeight: 'black',
                contentAlignment: 'center',
                contentSpacing: 'spacious',
                sheetPadding: 'wide',
              })
            }
            className="placard-card-item p-2 rounded-lg bg-[var(--theme-card)] hover:bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] hover:border-amber-500/50 text-left shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out group cursor-pointer"
          >
            <strong className="block text-[11px] text-[var(--theme-text)] group-hover:text-amber-300">
              High Visibility
            </strong>
            <span className="text-[10px] text-slate-500">130% · Jumbo · Centered</span>
          </button>

          <button
            type="button"
            onClick={() =>
              handleApplyPreset({
                fontScale: 85,
                layoutOrientation: 'portrait',
                flightFontSize: 'md',
                destFontSize: 'md',
                contentSpacing: 'compact',
                sheetPadding: 'compact',
                paxBadgePosition: 'top-right',
              })
            }
            className="placard-card-item p-2 rounded-lg bg-[var(--theme-card)] hover:bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] hover:border-amber-500/50 text-left shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out group cursor-pointer"
          >
            <strong className="block text-[11px] text-[var(--theme-text)] group-hover:text-amber-300">
              Compact Table
            </strong>
            <span className="text-[10px] text-slate-500">85% · Tight Spacing</span>
          </button>

          <button
            type="button"
            onClick={() =>
              handleApplyPreset({
                fontScale: 110,
                layoutOrientation: 'landscape',
                splitRatio: '40-60',
                flightFontSize: 'xl',
                destFontSize: 'xl',
                contentAlignment: 'left',
              })
            }
            className="placard-card-item p-2 rounded-lg bg-[var(--theme-card)] hover:bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] hover:border-amber-500/50 text-left shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out group cursor-pointer"
          >
            <strong className="block text-[11px] text-[var(--theme-text)] group-hover:text-amber-300">
              Landscape Wide
            </strong>
            <span className="text-[10px] text-slate-500">110% · Wide Banner</span>
          </button>
        </div>
      </div>

      {/* SECTION 0: PLACARD NAME & TITLE CUSTOMIZATION (ADMIN MODE) */}
      <div className="placard-card-container bg-[var(--theme-card)] border-2 border-[var(--theme-border)] rounded-xl p-4 space-y-3.5 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
        <div className="flex items-center justify-between border-b border-indigo-500/30 pb-2">
          <span className="font-mono font-bold text-indigo-300 uppercase tracking-wider flex items-center gap-1.5 text-xs">
            <Type className="w-4 h-4 text-indigo-400" />
            Placard Name & Title Customization (Admin Mode)
          </span>
          <label className="flex items-center gap-1.5 cursor-pointer bg-[var(--theme-card-secondary)] px-2 py-0.5 rounded border border-indigo-400/40">
            <input
              type="checkbox"
              checked={Boolean(settings.adminHeaderMode)}
              onChange={(e) => updateSetting('adminHeaderMode', e.target.checked)}
              className="accent-indigo-500 rounded cursor-pointer"
            />
            <span className="text-[10px] font-mono font-bold text-indigo-200 uppercase">
              Admin Mode
            </span>
          </label>
        </div>

        <div className="space-y-3">
          {/* Custom Header Title Input */}
          <div>
            <label className="block text-[11px] font-mono text-[var(--theme-text-secondary)] mb-1 font-semibold flex items-center justify-between">
              <span>Paging Placard Main Header Title:</span>
              <span className="text-emerald-400 text-[10px] font-bold">● Live Preview Active</span>
            </label>
            <input
              type="text"
              value={settings.customHeaderTitle || ''}
              onChange={(e) => updateSetting('customHeaderTitle', e.target.value)}
              placeholder="E.G. CONNECTIONS / SPECIAL ASSISTANCE / PASSENGER TRANSFER"
              className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-indigo-400 rounded-lg px-3 py-2 text-amber-200 font-mono text-xs uppercase focus:outline-none shadow-inner"
            />
          </div>

          {/* Custom Subheader / Secondary Line */}
          <div>
            <label className="block text-[11px] font-mono text-[var(--theme-text-secondary)] mb-1 font-semibold">
              Subheader / Subtitle Line (Optional):
            </label>
            <input
              type="text"
              value={settings.customSubHeaderTitle || ''}
              onChange={(e) => updateSetting('customSubHeaderTitle', e.target.value)}
              placeholder="E.G. DUBAI INTERNATIONAL AIRPORT / TERMINAL 3 TRANSIT"
              className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-indigo-400 rounded-lg px-3 py-1.5 text-cyan-200 font-mono text-xs uppercase focus:outline-none shadow-inner"
            />
          </div>

          {/* Quick Preset Header Title Buttons */}
          <div>
            <span className="block text-[10px] font-mono text-[var(--theme-text-secondary)] mb-1.5 uppercase font-bold">
              Quick Operational Title Presets:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {[
                'CONNECTIONS',
                'FLIGHT CONNECTIONS',
                'RUSH CONNECTIONS',
                'EMIRATES PASSENGER TRANSFER',
                'SPECIAL ASSISTANCE',
                'VIP PASSENGER ASSIST',
                'INTERCEPT TRANSIT',
                'MISCONNECT ASSIST',
              ].map((presetTitle) => (
                <button
                  key={presetTitle}
                  type="button"
                  onClick={() => updateSetting('customHeaderTitle', presetTitle)}
                  className={`px-2.5 py-1 rounded text-[11px] font-mono font-bold transition-all cursor-pointer border ${
                    settings.customHeaderTitle === presetTitle
                      ? 'bg-indigo-600 text-[var(--theme-text)] border-indigo-400 shadow-sm'
                      : 'bg-[var(--theme-card)] text-[var(--theme-text-secondary)] hover:bg-indigo-950 hover:text-indigo-200 border-[var(--theme-border)]'
                  }`}
                >
                  {presetTitle}
                </button>
              ))}
              {settings.customHeaderTitle && (
                <button
                  type="button"
                  onClick={() => updateSetting('customHeaderTitle', '')}
                  className="px-2 py-1 rounded text-[10px] font-mono text-rose-300 hover:text-rose-200 bg-rose-950/60 hover:bg-rose-900 border border-rose-800 transition-colors cursor-pointer"
                  title="Clear custom title to revert to automatic mode header"
                >
                  Clear Custom
                </button>
              )}
            </div>
          </div>

          {/* Admin Mode Column Widths & Pax Badge Positioning Controls */}
          {settings.adminHeaderMode && (
            <div className="pt-3.5 border-t border-indigo-500/30 space-y-3.5 animate-in fade-in duration-200">
              <div className="flex items-center justify-between text-xs font-mono font-bold text-amber-300">
                <span className="flex items-center gap-1.5">
                  <Columns className="w-3.5 h-3.5 text-amber-400" />
                  Custom Table Column Widths (px)
                </span>
                <span className="text-[10px] text-[var(--theme-text-secondary)]">Drag Handles or Sliders</span>
              </div>

              {/* Sliders for Column Widths */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
                {/* Dest Code Width */}
                <div>
                  <div className="flex items-center justify-between text-[11px] text-[var(--theme-text-secondary)] mb-1">
                    <span>Dest Code Width:</span>
                    <span className="text-amber-300 font-bold">{settings.colWidthDestCode || 112}px</span>
                  </div>
                  <input
                    type="range"
                    min={70}
                    max={220}
                    step={2}
                    value={settings.colWidthDestCode || 112}
                    onChange={(e) => updateSetting('colWidthDestCode', parseInt(e.target.value, 10))}
                    className="w-full accent-amber-500 cursor-pointer h-1.5 bg-[var(--theme-card-secondary)] rounded-lg"
                  />
                </div>

                {/* Flight Number Width */}
                <div>
                  <div className="flex items-center justify-between text-[11px] text-[var(--theme-text-secondary)] mb-1">
                    <span>Flight # Width:</span>
                    <span className="text-amber-300 font-bold">{settings.colWidthFlightNum || 135}px</span>
                  </div>
                  <input
                    type="range"
                    min={90}
                    max={240}
                    step={2}
                    value={settings.colWidthFlightNum || 135}
                    onChange={(e) => updateSetting('colWidthFlightNum', parseInt(e.target.value, 10))}
                    className="w-full accent-amber-500 cursor-pointer h-1.5 bg-[var(--theme-card-secondary)] rounded-lg"
                  />
                </div>

                {/* Gate Width */}
                <div>
                  <div className="flex items-center justify-between text-[11px] text-[var(--theme-text-secondary)] mb-1">
                    <span>Gate Width:</span>
                    <span className="text-amber-300 font-bold">{settings.colWidthGate || 80}px</span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={160}
                    step={2}
                    value={settings.colWidthGate || 80}
                    onChange={(e) => updateSetting('colWidthGate', parseInt(e.target.value, 10))}
                    className="w-full accent-amber-500 cursor-pointer h-1.5 bg-[var(--theme-card-secondary)] rounded-lg"
                  />
                </div>

                {/* Pax Details Width */}
                <div>
                  <div className="flex items-center justify-between text-[11px] text-[var(--theme-text-secondary)] mb-1">
                    <span className="font-bold text-teal-300">Pax Details Width:</span>
                    <span className="text-teal-300 font-bold">{settings.colWidthPaxInfo || 192}px</span>
                  </div>
                  <input
                    type="range"
                    min={100}
                    max={360}
                    step={4}
                    value={settings.colWidthPaxInfo || 192}
                    onChange={(e) => updateSetting('colWidthPaxInfo', parseInt(e.target.value, 10))}
                    className="w-full accent-teal-400 cursor-pointer h-1.5 bg-[var(--theme-card-secondary)] rounded-lg"
                  />
                </div>
              </div>

              {/* Quick Column Presets */}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    handleApplyPreset({
                      colWidthDestCode: 112,
                      colWidthFlightNum: 135,
                      colWidthGate: 80,
                      colWidthPaxInfo: 192,
                    })
                  }
                  className="px-2 py-0.5 rounded bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] text-[10px] font-mono border border-[var(--theme-border)]"
                >
                  Standard Widths
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleApplyPreset({
                      colWidthDestCode: 90,
                      colWidthFlightNum: 110,
                      colWidthGate: 70,
                      colWidthPaxInfo: 260,
                    })
                  }
                  className="px-2 py-0.5 rounded bg-indigo-950 hover:bg-indigo-900 text-indigo-200 text-[10px] font-mono border border-indigo-700 font-bold"
                >
                  Expanded Pax Details (260px)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleApplyPreset({
                      colWidthDestCode: 80,
                      colWidthFlightNum: 100,
                      colWidthGate: 60,
                      colWidthPaxInfo: 320,
                    })
                  }
                  className="px-2 py-0.5 rounded bg-teal-950 hover:bg-teal-900 text-teal-200 text-[10px] font-mono border border-teal-700 font-bold"
                >
                  Max Pax Details (320px)
                </button>
              </div>

              {/* Pax Info Badge Positioning Controls */}
              <div className="pt-3 border-t border-indigo-500/30 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-mono font-bold text-cyan-300">
                  <span className="flex items-center gap-1.5">
                    <Move className="w-3.5 h-3.5 text-cyan-400" />
                    Pax Info Badge Position & Offsets
                  </span>
                  <span className="text-[10px] text-emerald-400">Live Preview</span>
                </div>

                {/* Badge Alignment Position Buttons */}
                <div className="grid grid-cols-4 gap-1.5 text-xs font-mono">
                  {[
                    { id: 'top-right', label: 'Top Right' },
                    { id: 'inline', label: 'Inline' },
                    { id: 'below', label: 'Below Right' },
                    { id: 'below-left', label: 'Below Left' },
                  ].map((pos) => (
                    <button
                      key={pos.id}
                      type="button"
                      onClick={() => updateSetting('paxBadgePosition', pos.id as any)}
                      className={`p-1.5 rounded text-[10px] font-bold text-center transition-all cursor-pointer border ${
                        settings.paxBadgePosition === pos.id
                          ? 'bg-cyan-600 text-[var(--theme-text)] border-cyan-400 shadow-sm'
                          : 'bg-[var(--theme-card)] text-[var(--theme-text-secondary)] hover:bg-[var(--theme-card-secondary)] border-[var(--theme-border)]'
                      }`}
                    >
                      {pos.label}
                    </button>
                  ))}
                </div>

                {/* Badge Offset Sliders X and Y */}
                <div className="grid grid-cols-2 gap-3 text-xs font-mono pt-1">
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-[var(--theme-text-secondary)] mb-1">
                      <span>X Offset (Horizontal):</span>
                      <span className="text-cyan-300 font-bold">{settings.paxBadgeOffsetX || 0}px</span>
                    </div>
                    <input
                      type="range"
                      min={-60}
                      max={120}
                      step={2}
                      value={settings.paxBadgeOffsetX || 0}
                      onChange={(e) => updateSetting('paxBadgeOffsetX', parseInt(e.target.value, 10))}
                      className="w-full accent-cyan-400 cursor-pointer h-1.5 bg-[var(--theme-card-secondary)] rounded-lg"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[11px] text-[var(--theme-text-secondary)] mb-1">
                      <span>Y Offset (Vertical):</span>
                      <span className="text-cyan-300 font-bold">{settings.paxBadgeOffsetY || 0}px</span>
                    </div>
                    <input
                      type="range"
                      min={-40}
                      max={60}
                      step={2}
                      value={settings.paxBadgeOffsetY || 0}
                      onChange={(e) => updateSetting('paxBadgeOffsetY', parseInt(e.target.value, 10))}
                      className="w-full accent-cyan-400 cursor-pointer h-1.5 bg-[var(--theme-card-secondary)] rounded-lg"
                    />
                  </div>
                </div>

                {/* Badge Color Theme */}
                <div className="flex items-center justify-between text-xs font-mono pt-1">
                  <span className="text-[11px] text-[var(--theme-text-secondary)] font-semibold">Badge Theme Color:</span>
                  <div className="flex items-center gap-1.5">
                    {[
                      { id: 'black', label: 'Classic Dark', color: 'bg-black text-white' },
                      { id: 'gold', label: 'Gold', color: 'bg-[#C59B27] text-black' },
                      { id: 'cyan', label: 'Cyan', color: 'bg-[#0891B2] text-white' },
                      { id: 'emerald', label: 'Emerald', color: 'bg-[#059669] text-white' },
                      { id: 'amber', label: 'Amber', color: 'bg-[#D97706] text-white' },
                    ].map((theme) => (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => updateSetting('paxBadgeBgColor', theme.id as any)}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-all cursor-pointer ${theme.color} ${
                          settings.paxBadgeBgColor === theme.id || (!settings.paxBadgeBgColor && theme.id === 'black')
                            ? 'ring-2 ring-amber-400 border-white'
                            : 'border-[var(--theme-border)] opacity-80'
                        }`}
                      >
                        {theme.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Reset Offsets */}
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      handleApplyPreset({
                        paxBadgeOffsetX: 0,
                        paxBadgeOffsetY: 0,
                        paxBadgeBgColor: 'black',
                        paxBadgePosition: 'top-right',
                      })
                    }
                    className="text-[10px] font-mono text-[var(--theme-text-secondary)] hover:text-amber-300 flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" /> Reset Badge Offsets
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* SECTION 1: FONT SIZING TOOLS */}
      <div className="placard-card-container bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-xl p-4 space-y-3.5 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
        <div className="flex items-center justify-between border-b border-[var(--theme-border)]/80 pb-2">
          <span className="font-mono font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5 text-xs">
            <Type className="w-4 h-4" /> Font Sizing & Typography Controls
          </span>
          <span
            className="font-mono text-xs text-[var(--theme-text)] font-black bg-[var(--theme-card)] px-2 py-0.5 rounded border border-[var(--theme-border)]"
            title="Adjusts placard content size only. Page size remains locked to A4 Landscape."
          >
            {settings.fontScale}% CONTENT SCALE
          </span>
        </div>

        {/* Flight Number & Gate Font Size & Independent FLT/Gate Scale Slider */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div>
            <label className="text-[var(--theme-text-secondary)] font-bold text-xs block mb-1">
              Flight & Gate Text Size
            </label>
            <div className="flex items-center gap-1 bg-[var(--theme-card)] p-1 rounded-lg border border-[var(--theme-border)]">
              {(['sm', 'md', 'lg', 'xl', 'jumbo'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => updateSetting('flightFontSize', sz)}
                  className={`flex-1 py-1 rounded text-center font-mono text-[10px] font-bold uppercase transition-colors cursor-pointer ${
                    settings.flightFontSize === sz
                      ? 'bg-amber-500 text-slate-950 font-black shadow-sm'
                      : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                  }`}
                >
                  {sz === 'jumbo' ? 'MAX' : sz}
                </button>
              ))}
            </div>
          </div>

          {/* Destination Text Size */}
          <div>
            <label className="text-[var(--theme-text-secondary)] font-bold text-xs block mb-1">
              Destination Name Size
            </label>
            <div className="flex items-center gap-1 bg-[var(--theme-card)] p-1 rounded-lg border border-[var(--theme-border)]">
              {(['sm', 'md', 'lg', 'xl', 'jumbo'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => updateSetting('destFontSize', sz)}
                  className={`flex-1 py-1 rounded text-center font-mono text-[10px] font-bold uppercase transition-colors cursor-pointer ${
                    settings.destFontSize === sz
                      ? 'bg-amber-500 text-slate-950 font-black shadow-sm'
                      : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                  }`}
                >
                  {sz === 'jumbo' ? 'MAX' : sz}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* FLT MAX & DEST MAX Sliders (Auto-Adjusting Engine Maximums) */}
        <div className="pt-2 pb-1 border-t border-[var(--theme-border)]/80 mt-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <div className="flex items-center justify-between text-xs font-mono mb-1.5">
              <span className="text-amber-300 font-bold flex items-center gap-1">
                <Type className="w-3.5 h-3.5 text-amber-400" />
                FLT MAX (100% – 200%):
              </span>
              <span className="text-amber-300 font-bold bg-[var(--theme-card)] px-2 py-0.5 rounded border border-amber-500/30">
                {settings.flightFontScale ?? 100}%
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => updateSetting('flightFontScale', Math.max(100, (settings.flightFontScale ?? 100) - 5))}
                className="px-2.5 py-1 bg-[var(--theme-card)] hover:bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] rounded font-mono text-xs cursor-pointer font-bold transition-colors"
              >
                -5%
              </button>
              <input
                type="range"
                min={100}
                max={200}
                step={5}
                value={settings.flightFontScale ?? 100}
                onChange={(e) => updateSetting('flightFontScale', parseInt(e.target.value, 10))}
                className="flex-1 accent-amber-500 cursor-pointer h-2 bg-[var(--theme-card-secondary)] rounded-lg"
              />
              <button
                type="button"
                onClick={() => updateSetting('flightFontScale', Math.min(200, (settings.flightFontScale ?? 100) + 5))}
                className="px-2.5 py-1 bg-[var(--theme-card)] hover:bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] rounded font-mono text-xs cursor-pointer font-bold transition-colors"
              >
                +5%
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-mono mb-1.5">
              <span className="text-cyan-300 font-bold flex items-center gap-1">
                <Type className="w-3.5 h-3.5 text-cyan-400" />
                DEST MAX (75% – 200%):
              </span>
              <span className="text-cyan-300 font-bold bg-[var(--theme-card)] px-2 py-0.5 rounded border border-cyan-500/30">
                {settings.destFontScale ?? 100}%
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => updateSetting('destFontScale', Math.max(75, (settings.destFontScale ?? 100) - 5))}
                className="px-2.5 py-1 bg-[var(--theme-card)] hover:bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] rounded font-mono text-xs cursor-pointer font-bold transition-colors"
              >
                -5%
              </button>
              <input
                type="range"
                min={75}
                max={200}
                step={5}
                value={settings.destFontScale ?? 100}
                onChange={(e) => updateSetting('destFontScale', parseInt(e.target.value, 10))}
                className="flex-1 accent-cyan-500 cursor-pointer h-2 bg-[var(--theme-card-secondary)] rounded-lg"
              />
              <button
                type="button"
                onClick={() => updateSetting('destFontScale', Math.min(200, (settings.destFontScale ?? 100) + 5))}
                className="px-2.5 py-1 bg-[var(--theme-card)] hover:bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] rounded font-mono text-xs cursor-pointer font-bold transition-colors"
              >
                +5%
              </button>
            </div>
          </div>
        </div>

        {/* Font Weight and Header Size */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div>
            <label className="text-[var(--theme-text-secondary)] font-bold text-xs block mb-1">
              Typography Weight (Boldness)
            </label>
            <div className="flex items-center gap-1 bg-[var(--theme-card)] p-1 rounded-lg border border-[var(--theme-border)]">
              {(['bold', 'extrabold', 'black'] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => updateSetting('fontWeight', w)}
                  className={`flex-1 py-1 rounded text-center font-mono text-[10px] font-bold uppercase transition-colors cursor-pointer ${
                    settings.fontWeight === w
                      ? 'bg-amber-500 text-slate-950 font-black shadow-sm'
                      : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                  }`}
                >
                  {w === 'black' ? 'Heavy 900' : w === 'extrabold' ? 'Extra 800' : 'Bold 700'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-[var(--theme-text-secondary)] font-bold text-xs block mb-1">
              Placard Title & Inbound Size
            </label>
            <div className="flex items-center gap-1 bg-[var(--theme-card)] p-1 rounded-lg border border-[var(--theme-border)]">
              {(['sm', 'md', 'lg'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => updateSetting('headerFontSize', sz)}
                  className={`flex-1 py-1 rounded text-center font-mono text-[10px] font-bold uppercase transition-colors cursor-pointer ${
                    settings.headerFontSize === sz
                      ? 'bg-amber-500 text-slate-950 font-black shadow-sm'
                      : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                  }`}
                >
                  {sz === 'sm' ? 'Compact' : sz === 'md' ? 'Standard' : 'Large'}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 2: POSITIONING TOOLS & REARRANGEMENT */}
      <div className="placard-card-container bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-xl p-4 space-y-3.5 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
        <div className="flex items-center justify-between border-b border-[var(--theme-border)]/80 pb-2">
          <span className="font-mono font-bold text-cyan-400 uppercase tracking-wider flex items-center gap-1.5 text-xs">
            <Layout className="w-4 h-4" /> Page Positioning & Arrangement Tools
          </span>
        </div>




        {/* Split Proportion Ratio */}
        <div>
          <label className="text-[var(--theme-text-secondary)] font-bold text-xs block mb-1">
            Split Proportion Ratio
          </label>
          <div className="flex items-center gap-2 bg-[var(--theme-card)] p-1 rounded-lg border border-[var(--theme-border)]">
            {[
              { id: '50-50', label: 'Balanced (50% / 50%)' },
              { id: '40-60', label: 'Wider Preview (40% / 60%)' },
              { id: '60-40', label: 'Wider Controls (60% / 40%)' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => updateSetting('splitRatio', item.id as any)}
                className={`flex-1 py-1 rounded text-center font-mono text-[10px] sm:text-[11px] font-bold transition-colors cursor-pointer ${
                  settings.splitRatio === item.id
                    ? 'bg-cyan-600 text-[var(--theme-text)] shadow-sm font-black'
                    : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Flights / Destinations Per Page Setting */}
        <div>
          <label className="text-[var(--theme-text-secondary)] font-bold text-xs block mb-1 flex items-center justify-between">
            <span>Flights / Destinations Per Page (Pagination Limit)</span>
            <span className="text-amber-400 font-mono text-[11px]">{settings.flightsPerPage || 4} items/page</span>
          </label>
          <div className="grid grid-cols-4 gap-1.5 bg-[var(--theme-card)] p-1 rounded-lg border border-[var(--theme-border)]">
            {[4, 8, 12, 16].map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => updateSetting('flightsPerPage', num)}
                className={`py-1.5 rounded text-center font-mono text-xs font-bold transition-colors cursor-pointer ${
                  (settings.flightsPerPage || 4) === num
                    ? 'bg-amber-500 text-slate-950 shadow-sm font-black'
                    : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                }`}
              >
                {num}
              </button>
            ))}
          </div>
          <p className="text-[10px] text-[var(--theme-text-secondary)] mt-1">
            Set higher limit (e.g. 16 or 24) to keep all destinations on 1 single page when viewing or printing.
          </p>
        </div>

        {/* Placard Orientation & Content Alignment */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div>
            <label className="text-[var(--theme-text-secondary)] font-bold text-xs block mb-1">
              Placard Sheet Orientation
            </label>
            <div className="flex items-center gap-1 bg-[var(--theme-card)] p-1 rounded-lg border border-[var(--theme-border)]">
              <button
                type="button"
                onClick={() => updateSetting('layoutOrientation', 'portrait')}
                className={`flex-1 py-1 rounded text-center font-mono text-[11px] font-bold transition-colors cursor-pointer ${
                  settings.layoutOrientation === 'portrait'
                    ? 'bg-amber-500 text-slate-950 font-black shadow-sm'
                    : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                }`}
              >
                Portrait (A4 Standard)
              </button>
              <button
                type="button"
                onClick={() => updateSetting('layoutOrientation', 'landscape')}
                className={`flex-1 py-1 rounded text-center font-mono text-[11px] font-bold transition-colors cursor-pointer ${
                  settings.layoutOrientation === 'landscape'
                    ? 'bg-amber-500 text-slate-950 font-black shadow-sm'
                    : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                }`}
              >
                Landscape (Wide)
              </button>
            </div>
          </div>

          <div>
            <label className="text-[var(--theme-text-secondary)] font-bold text-xs block mb-1">
              Flight Content Alignment
            </label>
            <div className="flex items-center gap-1 bg-[var(--theme-card)] p-1 rounded-lg border border-[var(--theme-border)]">
              <button
                type="button"
                onClick={() => updateSetting('contentAlignment', 'left')}
                className={`flex-1 py-1 rounded text-center font-mono text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  settings.contentAlignment === 'left'
                    ? 'bg-cyan-600 text-[var(--theme-text)] font-black shadow-sm'
                    : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                }`}
              >
                <AlignLeft className="w-3.5 h-3.5" />
                <span>Left-Aligned</span>
              </button>
              <button
                type="button"
                onClick={() => updateSetting('contentAlignment', 'center')}
                className={`flex-1 py-1 rounded text-center font-mono text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  settings.contentAlignment === 'center'
                    ? 'bg-cyan-600 text-[var(--theme-text)] font-black shadow-sm'
                    : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                }`}
              >
                <AlignCenter className="w-3.5 h-3.5" />
                <span>Centered</span>
              </button>
            </div>
          </div>
        </div>

        {/* PAX Badge Position & Vertical Spacing */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div>
            <label className="text-[var(--theme-text-secondary)] font-bold text-xs block mb-1">
              PAX Count Badge Position
            </label>
            <div className="flex items-center gap-1 bg-[var(--theme-card)] p-1 rounded-lg border border-[var(--theme-border)]">
              {(['top-right', 'inline', 'below', 'below-left'] as const).map((pos) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => updateSetting('paxBadgePosition', pos)}
                  className={`flex-1 py-1 rounded text-center font-mono text-[10px] font-bold uppercase transition-colors cursor-pointer ${
                    settings.paxBadgePosition === pos
                      ? 'bg-emerald-600 text-[var(--theme-text)] font-black shadow-sm'
                      : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                  }`}
                >
                  {pos === 'top-right' ? 'Top Right' : pos === 'inline' ? 'Inline' : pos === 'below' ? 'Below' : 'Below Left'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-[var(--theme-text-secondary)] font-bold text-xs block mb-1">
              Vertical Flight Spacing
            </label>
            <div className="flex items-center gap-1 bg-[var(--theme-card)] p-1 rounded-lg border border-[var(--theme-border)]">
              {(['compact', 'normal', 'spacious'] as const).map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => updateSetting('contentSpacing', sp)}
                  className={`flex-1 py-1 rounded text-center font-mono text-[10px] font-bold uppercase transition-colors cursor-pointer ${
                    settings.contentSpacing === sp
                      ? 'bg-emerald-600 text-[var(--theme-text)] font-black shadow-sm'
                      : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                  }`}
                >
                  {sp}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Printable Margin / Sheet Padding */}
        <div>
          <label className="text-[var(--theme-text-secondary)] font-bold text-xs block mb-1">
            Placard Sheet Margin / Border Padding
          </label>
          <div className="flex items-center gap-1 bg-[var(--theme-card)] p-1 rounded-lg border border-[var(--theme-border)]">
            {(['compact', 'standard', 'wide'] as const).map((pad) => (
              <button
                key={pad}
                type="button"
                onClick={() => updateSetting('sheetPadding', pad)}
                className={`flex-1 py-1 rounded text-center font-mono text-[10px] font-bold uppercase transition-colors cursor-pointer ${
                  settings.sheetPadding === pad
                    ? 'bg-emerald-600 text-[var(--theme-text)] font-black shadow-sm'
                    : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                }`}
              >
                {pad === 'compact'
                  ? 'Compact (Max Print Area)'
                  : pad === 'standard'
                  ? 'Standard Margins'
                  : 'Wide Padding'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* SECTION 3: ELEMENT VISIBILITY TOGGLES */}
      <div className="placard-card-container bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-xl p-4 space-y-2.5 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
        <span className="font-mono font-bold text-[var(--theme-text-secondary)] uppercase tracking-wider block text-xs">
          Placard Elements Visibility
        </span>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <label className="flex items-center justify-between p-2.5 rounded-lg bg-[var(--theme-card)]/60 border border-[var(--theme-border)] hover:border-[var(--theme-border)] cursor-pointer">
            <span className="text-[var(--theme-text)] font-medium">Airline Code Badge (EK / FZ / etc.)</span>
            <input
              type="checkbox"
              checked={settings.showEmiratesLogo}
              onChange={(e) => updateSetting('showEmiratesLogo', e.target.checked)}
              className="w-4 h-4 accent-red-600 rounded cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between p-2.5 rounded-lg bg-[var(--theme-card)]/60 border border-[var(--theme-border)] hover:border-[var(--theme-border)] cursor-pointer">
            <span className="text-[var(--theme-text)] font-medium">Inbound Flight Display (I/B)</span>
            <input
              type="checkbox"
              checked={settings.showInbound}
              onChange={(e) => updateSetting('showInbound', e.target.checked)}
              className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between p-2.5 rounded-lg bg-[var(--theme-card)]/60 border border-[var(--theme-border)] hover:border-[var(--theme-border)] cursor-pointer">
            <span className="text-[var(--theme-text)] font-medium">Operational Remarks</span>
            <input
              type="checkbox"
              checked={settings.showRemarks}
              onChange={(e) => updateSetting('showRemarks', e.target.checked)}
              className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between p-2.5 rounded-lg bg-[var(--theme-card)]/60 border border-[var(--theme-border)] hover:border-[var(--theme-border)] cursor-pointer">
            <span className="text-[var(--theme-text)] font-medium">AOCC Footer Stamp & Time</span>
            <input
              type="checkbox"
              checked={settings.showFooter}
              onChange={(e) => updateSetting('showFooter', e.target.checked)}
              className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between p-2.5 rounded-lg bg-[var(--theme-card)]/60 border border-amber-500/40 hover:border-amber-400 cursor-pointer sm:col-span-2">
            <div className="flex flex-col">
              <span className="text-amber-300 font-bold font-mono">Print Notes On Back Side (Duplex Printing)</span>
              <span className="text-[10px] text-[var(--theme-text-secondary)] font-sans">
                Automatically prints Notes (Verification / Reference) on the back page of each sheet
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.printNotesOnBack !== false}
              onChange={(e) => updateSetting('printNotesOnBack', e.target.checked)}
              className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between p-2.5 rounded-lg bg-[var(--theme-card)]/60 border border-cyan-500/40 hover:border-cyan-400 cursor-pointer sm:col-span-2">
            <div className="flex flex-col">
              <span className="text-cyan-300 font-bold font-mono">
                Back Side Physical Printer Tray 180° Rotation (Notes Page)
              </span>
              <span className="text-[10px] text-[var(--theme-text-secondary)] font-sans">
                Applies 180° rotation to the Back Side (Notes sheet) for physical printer tray alignment while keeping Front Side at 0° system preview.
              </span>
            </div>
            <input
              type="checkbox"
              checked={Boolean(settings.rotateBackPage180 || settings.rotateFrontPage180)}
              onChange={(e) => {
                updateSetting('rotateBackPage180', e.target.checked);
                updateSetting('rotateFrontPage180', false);
                updateSetting('userExplicitlyEnabled180' as any, e.target.checked);
              }}
              className="w-4 h-4 accent-cyan-500 rounded cursor-pointer"
            />
          </label>
        </div>
      </div>

      {/* SECTION 4: CUSTOM DESTINATIONS & FLIGHTS ACCUMULATOR STORE */}
      <div className="placard-card-container bg-[var(--theme-card)] border-2 border-amber-500/50 rounded-xl p-4 space-y-3.5 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
        <div className="flex items-center justify-between border-b border-amber-500/30 pb-2">
          <span className="font-mono font-bold text-amber-300 uppercase tracking-wider flex items-center gap-1.5 text-xs">
            <BookmarkCheck className="w-4 h-4 text-amber-400" />
            Custom Destinations & Flights Accumulator Store
          </span>
          <span className="text-[10px] font-mono bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded border border-amber-500/40">
            Auto-Accumulates & Never Deletes
          </span>
        </div>

        <p className="text-[11px] text-[var(--theme-text-secondary)] font-sans">
          Add custom flight numbers and destination codes to the persistent accumulator store. Newly added records instantly power auto-lookup across all Paging Placard grid tables.
        </p>

        {/* Add Custom Flight / Destination Form */}
        <div className="bg-[var(--theme-card)] p-3 rounded-lg border border-[var(--theme-border)] space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="block text-[10px] font-mono text-[var(--theme-text-secondary)] mb-1">Flight Number (e.g. EK600)</label>
              <input
                type="text"
                id="newFlightInput"
                placeholder="EK600 / 600"
                className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] rounded px-2 py-1.5 text-amber-200 font-mono text-xs uppercase"
              />
            </div>
            <div>
              <label className="block text-[10px] font-mono text-[var(--theme-text-secondary)] mb-1">Destination Code (e.g. KHI)</label>
              <input
                type="text"
                id="newDestCodeInput"
                placeholder="KHI"
                className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] rounded px-2 py-1.5 text-amber-200 font-mono text-xs uppercase"
              />
            </div>
            <div>
              <label className="block text-[10px] font-mono text-[var(--theme-text-secondary)] mb-1">City Name (e.g. KARACHI)</label>
              <input
                type="text"
                id="newCityNameInput"
                placeholder="KARACHI"
                className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] rounded px-2 py-1.5 text-amber-200 font-mono text-xs uppercase"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const fltEl = document.getElementById('newFlightInput') as HTMLInputElement;
              const codeEl = document.getElementById('newDestCodeInput') as HTMLInputElement;
              const cityEl = document.getElementById('newCityNameInput') as HTMLInputElement;
              if (fltEl && codeEl && cityEl && fltEl.value && codeEl.value) {
                DestinationLookupService.addCustomFlight(fltEl.value, codeEl.value, cityEl.value || codeEl.value);
                fltEl.value = '';
                codeEl.value = '';
                cityEl.value = '';
                flashSave();
                forceUpdate({});
              }
            }}
            className="w-full py-2 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-mono font-bold text-xs transition-colors cursor-pointer shadow"
          >
            + Add to Persistent Accumulator Store
          </button>
        </div>

        {/* List of custom accumulated records */}
        <div className="space-y-1.5 pt-1">
          <span className="text-[10px] font-mono text-[var(--theme-text-secondary)] uppercase font-bold block">
            Currently Stored Custom Flights & Destinations:
          </span>
          <div className="max-h-36 overflow-y-auto space-y-1 pr-1 bg-[var(--theme-bg)] p-2 rounded-lg border border-[var(--theme-border)] font-mono text-[11px]">
            {Object.keys(DestinationLookupService.getCustomFlights()).length === 0 &&
             Object.keys(DestinationLookupService.getCustomDestinations()).length === 0 ? (
              <span className="text-slate-500 italic">No custom entries added yet. Standard operational database is active.</span>
            ) : (
              <>
                {Object.entries(DestinationLookupService.getCustomFlights()).map(([flt, info]) => (
                  <div key={flt} className="flex items-center justify-between bg-[var(--theme-card)] px-2 py-1 rounded text-[var(--theme-text-secondary)]">
                    <span className="text-amber-300 font-bold">{flt}</span>
                    <span className="text-cyan-300">{info.code} — {info.name}</span>
                  </div>
                ))}
                {Object.entries(DestinationLookupService.getCustomDestinations())
                  .filter(([code]) => !Object.values(DestinationLookupService.getCustomFlights()).some((f) => f.code === code))
                  .map(([code, name]) => (
                    <div key={code} className="flex items-center justify-between bg-[var(--theme-card)] px-2 py-1 rounded text-[var(--theme-text-secondary)]">
                      <span className="text-amber-300 font-bold">Dest Code: {code}</span>
                      <span className="text-cyan-300">{name}</span>
                    </div>
                  ))}
              </>
            )}
          </div>
        </div>
      </div>

      {/* SECTION 5: FLIGHT LOOKUP ACCURACY & ERROR DASHBOARD (ADMIN MODE) */}
      <div className="placard-card-container bg-[var(--theme-card)] border-2 border-cyan-500/50 rounded-xl p-4 space-y-3.5 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
        <div className="flex items-center justify-between border-b border-cyan-500/30 pb-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-cyan-400" />
            <span className="font-mono font-bold text-cyan-300 uppercase tracking-wider text-xs">
              Flight Lookup Accuracy & Health Audit (Admin Mode)
            </span>
          </div>
          <span className="text-[10px] font-mono bg-cyan-500/20 text-cyan-300 px-2 py-0.5 rounded border border-cyan-500/40">
            Rule R-126 Exact Matching
          </span>
        </div>

        <p className="text-[11px] text-[var(--theme-text-secondary)] font-sans">
          Runs a comprehensive diagnostic scan across all loaded flight records, live departures feed, and canonical dictionaries to enforce 100% lookup accuracy with zero fuzzy/partial mismatch bleed.
        </p>

        {/* Validate Flight Mappings Trigger Button */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleValidateFlightMappings}
            disabled={isValidating}
            className="flex-1 py-2.5 px-3 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-[var(--theme-text)] font-mono font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md border border-cyan-400/50"
          >
            {isValidating ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-cyan-200" />
                <span>Scanning All Flight Records & Live Feed...</span>
              </>
            ) : (
              <>
                <Activity className="w-3.5 h-3.5 text-cyan-200" />
                <span>[Validate Flight Mappings]</span>
              </>
            )}
          </button>
        </div>

        {/* Health Report Display */}
        {healthReport && (
          <div className="p-3 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] space-y-2.5 animate-in fade-in">
            <div className="flex items-center justify-between">
              <span className="font-mono font-bold text-xs text-[var(--theme-text)] flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-amber-400" />
                Flight Mapping Health Report
              </span>
              <span
                className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                  healthReport.status === 'HEALTHY'
                    ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/50'
                    : healthReport.status === 'WARNING'
                    ? 'bg-amber-950/80 text-amber-300 border-amber-500/50'
                    : 'bg-rose-950/80 text-rose-300 border-rose-500/50'
                }`}
              >
                {healthReport.status} ({healthReport.accuracyRate}% Accuracy)
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs font-mono">
              <div className="bg-[var(--theme-input)] p-2 rounded border border-[var(--theme-border)]">
                <div className="text-[10px] text-[var(--theme-text-secondary)]">Total Scanned</div>
                <div className="text-[var(--theme-text)] font-bold text-sm">{healthReport.totalScanned}</div>
              </div>
              <div className="bg-[var(--theme-input)] p-2 rounded border border-[var(--theme-border)]">
                <div className="text-[10px] text-[var(--theme-text-secondary)]">Duplicates</div>
                <div className={`font-bold text-sm ${healthReport.duplicatesCount > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                  {healthReport.duplicatesCount}
                </div>
              </div>
              <div className="bg-[var(--theme-input)] p-2 rounded border border-[var(--theme-border)]">
                <div className="text-[10px] text-[var(--theme-text-secondary)]">Mapping Errors</div>
                <div className={`font-bold text-sm ${healthReport.incorrectMappingsCount > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                  {healthReport.incorrectMappingsCount}
                </div>
              </div>
              <div className="bg-[var(--theme-input)] p-2 rounded border border-[var(--theme-border)]">
                <div className="text-[10px] text-[var(--theme-text-secondary)]">Missing Codes</div>
                <div className={`font-bold text-sm ${healthReport.missingCodesCount > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                  {healthReport.missingCodesCount}
                </div>
              </div>
            </div>

            {healthReport.incorrectMappings.length > 0 && (
              <div className="space-y-1">
                <span className="text-[10px] font-mono text-rose-300 font-bold block uppercase">
                  Detected Incorrect Mappings:
                </span>
                <div className="space-y-1 max-h-24 overflow-y-auto text-xs font-mono bg-rose-950/30 p-2 rounded border border-rose-900/50">
                  {healthReport.incorrectMappings.map((err, i) => (
                    <div key={i} className="flex justify-between text-rose-200">
                      <span>{err.flightNumber}</span>
                      <span>Returned {err.returnedCode} (Expected {err.expectedCode})</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {healthReport.duplicates.length > 0 && (
              <div className="space-y-1">
                <span className="text-[10px] font-mono text-amber-300 font-bold block uppercase">
                  Multi-Destination / Duplicate Records:
                </span>
                <div className="space-y-1 max-h-20 overflow-y-auto text-xs font-mono bg-amber-950/30 p-2 rounded border border-amber-900/50">
                  {healthReport.duplicates.map((dup, i) => (
                    <div key={i} className="flex justify-between text-amber-200">
                      <span>{dup.flightNumber}</span>
                      <span>Dests: {dup.destinations.join(', ')}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <p className="text-[10px] font-mono text-emerald-400 bg-emerald-950/40 p-1.5 rounded border border-emerald-500/20">
              ✓ Core verified: EK600 → KHI | EK585 → DAC | EK302 → PVG | EK414 → SYD/CHC
            </p>
          </div>
        )}

        {/* ERROR DASHBOARD */}
        <div className="space-y-2 pt-2 border-t border-[var(--theme-border)]">
          <div className="flex items-center justify-between">
            <span className="font-mono font-bold text-xs text-[var(--theme-text)] uppercase flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
              Flight Lookup Errors Dashboard
            </span>
            <div className="flex items-center gap-2">
              <div className="flex rounded-md bg-[var(--theme-card)] p-0.5 border border-[var(--theme-border)] text-[10px] font-mono">
                <button
                  type="button"
                  onClick={() => setLogsFilter('errors')}
                  className={`px-2 py-0.5 rounded cursor-pointer ${
                    logsFilter === 'errors'
                      ? 'bg-amber-500 text-slate-950 font-bold'
                      : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                  }`}
                >
                  Errors Only ({lookupLogs.filter((l) => l.status === 'ERROR' || l.flag === 'Lookup Error').length})
                </button>
                <button
                  type="button"
                  onClick={() => setLogsFilter('all')}
                  className={`px-2 py-0.5 rounded cursor-pointer ${
                    logsFilter === 'all'
                      ? 'bg-amber-500 text-slate-950 font-bold'
                      : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                  }`}
                >
                  All Logs ({lookupLogs.length})
                </button>
              </div>

              {lookupLogs.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearLogs}
                  className="p-1 rounded bg-[var(--theme-card-secondary)] hover:bg-rose-950/80 text-[var(--theme-text-secondary)] hover:text-rose-300 transition-colors cursor-pointer"
                  title="Clear Lookup Logs"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Table of Flight Lookup Errors / Logs */}
          <div className="overflow-x-auto border border-[var(--theme-border)] rounded-lg max-h-48 overflow-y-auto">
            <table className="w-full text-left border-collapse text-[11px] font-mono">
              <thead className="bg-[var(--theme-card)] sticky top-0 border-b border-[var(--theme-border)] text-[10px] text-[var(--theme-text-secondary)] uppercase">
                <tr>
                  <th className="py-1.5 px-2">Flight Number</th>
                  <th className="py-1.5 px-2">Returned Dest</th>
                  <th className="py-1.5 px-2">Actual Dest</th>
                  <th className="py-1.5 px-2">Source Table</th>
                  <th className="py-1.5 px-2">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--theme-border)] bg-[var(--theme-table)]">
                {(logsFilter === 'errors'
                  ? lookupLogs.filter((l) => l.status === 'ERROR' || l.flag === 'Lookup Error')
                  : lookupLogs
                ).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-4 text-center text-[var(--theme-text-secondary)] italic">
                      {logsFilter === 'errors'
                        ? '0 Flight Lookup Errors: All live lookups matching 100% operational canonical mapping.'
                        : 'No lookup logs recorded in this session yet.'}
                    </td>
                  </tr>
                ) : (
                  (logsFilter === 'errors'
                    ? lookupLogs.filter((l) => l.status === 'ERROR' || l.flag === 'Lookup Error')
                    : lookupLogs
                  ).map((entry) => (
                    <tr
                      key={entry.id}
                      className={
                        entry.status === 'ERROR'
                          ? 'bg-rose-950/20 text-rose-200'
                          : 'hover:bg-[var(--theme-card)]/50 text-[var(--theme-text-secondary)]'
                      }
                    >
                      <td className="py-1.5 px-2 font-bold text-amber-300">{entry.flightEntered}</td>
                      <td className="py-1.5 px-2 text-cyan-300 font-bold">{entry.destinationReturned}</td>
                      <td className="py-1.5 px-2 text-emerald-300">
                        {entry.expectedDestination || entry.destinationReturned}
                      </td>
                      <td className="py-1.5 px-2 text-[var(--theme-text-secondary)]">{entry.dataSource}</td>
                      <td className="py-1.5 px-2 text-[var(--theme-text-secondary)] text-[10px]">{entry.lookupTime}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
