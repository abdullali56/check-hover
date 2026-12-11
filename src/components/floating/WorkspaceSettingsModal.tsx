/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { FloatingWorkspaceSettings } from '../../types/placard';
import {
  WorkspaceSettingsService,
  DEFAULT_WORKSPACE_SETTINGS,
} from '../../services/WorkspaceSettingsService';
import {
  PAGING_PLACARD_TOOL_ID,
  ACTION_PLAN_TOOL_ID,
  ITT_BUS_TEAMS_CONVERTER_TOOL_ID,
  OPERATIONS_FOLLOW_UP_TOOL_ID,
} from './ToolRegistry';
import { ModuleRegistry } from '../../utils/moduleRegistry';
import { useDXBTheme } from '../../utils/themeSystem';
import {
  Settings,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  Check,
  RotateCcw,
  X,
  Smartphone,
  Layout,
  FileSpreadsheet,
  IdCard,
  MapPin,
  Maximize2,
  Bus,
  Layers,
  Palette,
  FileText,
} from 'lucide-react';

interface WorkspaceSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSettingsUpdated: (newSettings: FloatingWorkspaceSettings) => void;
}

const ICON_LOOKUP: Record<string, any> = {
  IdCard,
  FileSpreadsheet,
  FileText,
  Bus,
  Layers,
  MapPin,
  Maximize2,
  Palette,
};

export const WorkspaceSettingsModal: React.FC<WorkspaceSettingsModalProps> = ({
  isOpen,
  onClose,
  onSettingsUpdated,
}) => {
  useDXBTheme();
  const [settings, setSettings] = useState<FloatingWorkspaceSettings>(() =>
    WorkspaceSettingsService.loadSettings()
  );
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [saveToast, setSaveToast] = useState<boolean>(false);

  if (!isOpen) return null;

  const getToolMeta = (toolId: string) => {
    const mod = ModuleRegistry.getModule(toolId);
    if (mod) {
      const Icon = ICON_LOOKUP[mod.iconName] || Layout;
      const badgeStyle =
        mod.accentStyle === 'emerald'
          ? 'text-emerald-400 bg-emerald-500/20'
          : mod.accentStyle === 'sky'
          ? 'text-sky-400 bg-sky-500/20'
          : mod.accentStyle === 'cyan'
          ? 'text-cyan-400 bg-cyan-500/20'
          : mod.accentStyle === 'purple'
          ? 'text-purple-400 bg-purple-500/20'
          : 'text-amber-400 bg-amber-500/20';
      return { title: mod.title, desc: mod.description || mod.subtitle, icon: Icon, badgeStyle };
    }
    if (toolId === PAGING_PLACARD_TOOL_ID) {
      return { title: 'Paging Placard', desc: 'High-visibility passenger intercept placard', icon: IdCard, badgeStyle: 'text-amber-400 bg-amber-500/20' };
    }
    if (toolId === ACTION_PLAN_TOOL_ID) {
      return { title: 'Action Plan', desc: 'Passenger source & connection lifecycle', icon: FileSpreadsheet, badgeStyle: 'text-emerald-400 bg-emerald-500/20' };
    }
    if (toolId === ITT_BUS_TEAMS_CONVERTER_TOOL_ID) {
      return { title: 'ITT Bus to Teams Converter', desc: 'MACS TI/ALL & Action Plan Teams output converter', icon: Bus, badgeStyle: 'text-sky-400 bg-sky-500/20' };
    }
    if (toolId === OPERATIONS_FOLLOW_UP_TOOL_ID) {
      return { title: 'Operations Follow-Up & ECC', desc: 'ECC Health & Telex Audit Engine', icon: Layers, badgeStyle: 'text-emerald-400 bg-emerald-500/20' };
    }
    return {
      title: toolId,
      desc: 'Workspace Tool',
      icon: Layout,
      badgeStyle: 'text-[var(--theme-text-secondary)] bg-[var(--theme-card-secondary)]',
    };
  };

  const handleMoveUp = (index: number) => {
    if (index === 0) return;
    const newOrder = [...settings.toolOrder];
    const temp = newOrder[index];
    newOrder[index] = newOrder[index - 1];
    newOrder[index - 1] = temp;
    setSettings({ ...settings, toolOrder: newOrder });
  };

  const handleMoveDown = (index: number) => {
    if (index === settings.toolOrder.length - 1) return;
    const newOrder = [...settings.toolOrder];
    const temp = newOrder[index];
    newOrder[index] = newOrder[index + 1];
    newOrder[index + 1] = temp;
    setSettings({ ...settings, toolOrder: newOrder });
  };

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === targetIndex) {
      setDraggedIndex(null);
      return;
    }
    const newOrder = [...settings.toolOrder];
    const [moved] = newOrder.splice(draggedIndex, 1);
    newOrder.splice(targetIndex, 0, moved);
    setSettings({ ...settings, toolOrder: newOrder });
    setDraggedIndex(null);
  };

  const toggleToolVisibility = (toolId: string) => {
    setSettings({
      ...settings,
      enabledTools: {
        ...settings.enabledTools,
        [toolId]: !settings.enabledTools[toolId],
      },
    });
  };

  const handleSave = () => {
    WorkspaceSettingsService.saveSettings(settings);
    onSettingsUpdated(settings);
    setSaveToast(true);
    setTimeout(() => {
      setSaveToast(false);
      onClose();
    }, 800);
  };

  const handleReset = () => {
    const res = WorkspaceSettingsService.resetSettings();
    setSettings(res);
    onSettingsUpdated(res);
  };

  return (
    <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-[var(--theme-overlay)] backdrop-blur-sm animate-in fade-in duration-150">
      <div className="w-full max-w-xl bg-[var(--theme-modal)] border-2 border-[var(--theme-border)] rounded-2xl shadow-2xl overflow-hidden flex flex-col text-[var(--theme-text)] max-h-[90vh]">
        {/* Header */}
        <div className="bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-400 flex items-center justify-center">
              <Settings className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[var(--theme-text)] font-sans">
                Floating Workspace & Tools Settings
              </h2>
              <p className="text-[11px] text-[var(--theme-text-secondary)] font-sans">
                Rearrange tools, toggle visibility, and save custom preferences
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 scrollbar-thin">
          {/* Tool Arrangement & Reordering */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-mono font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                <GripVertical className="w-3.5 h-3.5" /> Drag & Rearrange Floating Tools Order
              </label>
              <span className="text-[10px] text-[var(--theme-text-secondary)] font-mono">
                Drag handle or use arrows
              </span>
            </div>

            <div className="space-y-1.5">
              {settings.toolOrder.map((toolId, idx) => {
                const meta = getToolMeta(toolId);
                const Icon = meta.icon;
                const isEnabled = settings.enabledTools[toolId] !== false;

                return (
                  <div
                    key={toolId}
                    draggable
                    onDragStart={(e) => handleDragStart(e, idx)}
                    onDragOver={handleDragOver}
                    onDrop={(e) => handleDrop(e, idx)}
                    className={`flex items-center justify-between p-2.5 rounded-xl border transition-all ${
                      isEnabled
                        ? 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)] hover:border-[var(--theme-border)]'
                        : 'bg-[var(--theme-card)]/60 border-[var(--theme-border)]/40 opacity-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      {/* Drag Grip Handle */}
                      <div
                        className="cursor-grab active:cursor-grabbing text-[var(--theme-text-secondary)] hover:text-amber-400 select-none p-1"
                        title="Drag to rearrange"
                      >
                        <GripVertical className="w-4 h-4" />
                      </div>

                      {/* Tool Icon */}
                      <div
                        className={`w-7 h-7 rounded-lg flex items-center justify-center ${meta.badgeStyle}`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </div>

                      {/* Tool info */}
                      <div>
                        <div className="text-xs font-bold font-sans text-[var(--theme-text)] flex items-center gap-2">
                          <span>{meta.title}</span>
                          <span className="text-[10px] font-mono text-[var(--theme-text-secondary)]">
                            #{idx + 1}
                          </span>
                        </div>
                        <div className="text-[10px] text-[var(--theme-text-secondary)] font-sans">
                          {meta.desc}
                        </div>
                      </div>
                    </div>

                    {/* Actions: Reorder & Toggle */}
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleMoveUp(idx)}
                        disabled={idx === 0}
                        className="p-1 rounded text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] disabled:opacity-20 hover:bg-[var(--theme-card-secondary)] transition-colors"
                        title="Move Up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveDown(idx)}
                        disabled={idx === settings.toolOrder.length - 1}
                        className="p-1 rounded text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] disabled:opacity-20 hover:bg-[var(--theme-card-secondary)] transition-colors"
                        title="Move Down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleToolVisibility(toolId)}
                        className={`p-1.5 rounded transition-colors ${
                          isEnabled
                            ? 'text-emerald-400 hover:bg-emerald-500/10'
                            : 'text-[var(--theme-text-secondary)] hover:bg-[var(--theme-card-secondary)]'
                        }`}
                        title={isEnabled ? 'Visible in menu' : 'Hidden from menu'}
                      >
                        {isEnabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Visibility Toggles */}
          <div className="bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] rounded-xl p-3.5 space-y-3">
            <span className="text-xs font-mono font-bold text-[var(--theme-text-secondary)] uppercase block">
              Workspace Display Rules
            </span>

            {/* Hide from Top Header */}
            <label className="flex items-center justify-between cursor-pointer group">
              <div>
                <span className="text-xs font-bold text-[var(--theme-text)] block">
                  Hide Floating Tools from Top Header
                </span>
                <span className="text-[11px] text-[var(--theme-text-secondary)]">
                  Keeps the top header bar clean; access floating tools via the bottom-right workspace dock
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.hideFromTopHeader}
                onChange={(e) =>
                  setSettings({ ...settings, hideFromTopHeader: e.target.checked })
                }
                className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
              />
            </label>

            {/* Hide from Mobile View */}
            <label className="flex items-center justify-between cursor-pointer group border-t border-[var(--theme-border)]/80 pt-2.5">
              <div>
                <span className="text-xs font-bold text-[var(--theme-text)] flex items-center gap-1.5">
                  <Smartphone className="w-3 h-3 text-cyan-400" />
                  Hide Floating Tools from Mobile View
                </span>
                <span className="text-[11px] text-[var(--theme-text-secondary)]">
                  Completely disables and hides floating tools when viewing on small mobile screens
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.hideFromMobileView}
                onChange={(e) =>
                  setSettings({ ...settings, hideFromMobileView: e.target.checked })
                }
                className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
              />
            </label>
          </div>
        </div>

        {/* Footer */}
        <div className="bg-[var(--theme-toolbar)] border-t border-[var(--theme-border)] px-5 py-3 flex items-center justify-between">
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-1.5 text-xs text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] font-mono transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset Defaults</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[var(--theme-text)] text-xs font-mono transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] font-mono font-bold text-xs transition-all shadow-lg shadow-amber-500/20 cursor-pointer"
            >
              {saveToast ? <Check className="w-3.5 h-3.5" /> : null}
              <span>{saveToast ? 'Saved!' : 'Save Arrangement'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
