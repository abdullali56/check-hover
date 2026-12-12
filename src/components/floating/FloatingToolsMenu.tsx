/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { useFloatingWorkspace } from './FloatingWindowManager';
import { WorkspaceSettingsService } from '../../services/WorkspaceSettingsService';
import { WorkspaceSettingsModal } from './WorkspaceSettingsModal';
import { FloatingWorkspaceSettings } from '../../types/placard';
import { ModuleRegistry, DxbModuleDefinition } from '../../utils/moduleRegistry';
import { UserPreferencesStore, useUserPreferences } from '../../utils/userPreferencesStore';
import { useDXBTheme } from '../../utils/themeSystem';
import { ViewTab } from '../../types/flight';
import {
  IdCard,
  MapPin,
  Maximize2,
  Layers,
  Sparkles,
  Settings,
  Cpu,
  FileSpreadsheet,
  Bus,
  LayoutGrid,
  PlaneLanding,
  PlaneTakeoff,
  Bell,
  MessageSquare,
  Sliders,
  Star,
  Clock,
  Keyboard,
  Search,
  X,
  ChevronRight,
  Palette,
  FileText,
} from 'lucide-react';

interface FloatingToolsMenuProps {
  onOpenQuickMap?: () => void;
  onTogglePip?: () => void;
  isPipOpen?: boolean;
  activeTab?: ViewTab;
  onNavigateTab?: (tab: ViewTab) => void;
}

const MODULE_ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  IdCard,
  FileSpreadsheet,
  FileText,
  Bus,
  Layers,
  MapPin,
  Maximize2,
  LayoutGrid,
  PlaneLanding,
  PlaneTakeoff,
  Bell,
  MessageSquare,
  Sliders,
  Cpu,
  Palette,
};

function getAccentBadgeClasses(accent: DxbModuleDefinition['accentStyle']): string {
  switch (accent) {
    case 'emerald':
      return 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30';
    case 'sky':
      return 'bg-sky-500/15 text-sky-500 border border-sky-500/30';
    case 'cyan':
      return 'bg-cyan-500/15 text-cyan-500 border border-cyan-500/30';
    case 'purple':
      return 'bg-purple-500/15 text-purple-500 border border-purple-500/30';
    case 'rose':
      return 'bg-rose-500/15 text-rose-500 border border-rose-500/30';
    case 'amber':
    default:
      return 'bg-amber-500/15 text-amber-500 border border-amber-500/30';
  }
}

const SHORTCUT_SLOTS = ['ALT+1', 'ALT+2', 'ALT+3', 'ALT+4', 'ALT+5', 'ALT+6'];

/**
 * Floating Action Dock -> DXB OPS Workspace Hub
 * Keeps the existing Floating Tools button unchanged as the single entry point
 * to all DXB OPS tools and navigation.
 */
export const FloatingToolsDock: React.FC<FloatingToolsMenuProps> = ({
  onOpenQuickMap,
  onTogglePip,
  isPipOpen,
  activeTab,
  onNavigateTab,
}) => {
  const { userId } = useDXBTheme();
  useUserPreferences(userId); // Subscribe cleanly to per-user preference updates

  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [editingShortcutSlot, setEditingShortcutSlot] = useState<string | null>(null);
  const [registryVersion, setRegistryVersion] = useState<number>(0);
  const [settings, setSettings] = useState<FloatingWorkspaceSettings>(() =>
    WorkspaceSettingsService.loadSettings()
  );

  const dockRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const { openTool, isToolOpen, activeWindows } = useFloatingWorkspace();

  // Subscribe to dynamic ModuleRegistry changes (future modules appear automatically)
  useEffect(() => {
    return ModuleRegistry.subscribe(() => {
      setRegistryVersion((v) => v + 1);
    });
  }, []);

  // Close hub on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setEditingShortcutSlot(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Focus search bar when Workspace Hub opens
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 60);
    } else {
      setSearchQuery('');
      setEditingShortcutSlot(null);
    }
  }, [isOpen]);

  // Listen to storage events for workspace settings updates
  useEffect(() => {
    const handleStorage = () => {
      setSettings(WorkspaceSettingsService.loadSettings());
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  // Load all modules dynamically from DXB OPS Module Registry
  const allModules = useMemo(() => {
    void registryVersion;
    const raw = ModuleRegistry.getAllModules();
    // Respect disabled floating tool toggles if configured in Workspace Settings
    const filtered = raw.filter((mod) => {
      if (mod.id === 'quick_map' && !onOpenQuickMap) return false;
      if (mod.id === 'pip' && !onTogglePip) return false;
      if (mod.kind === 'navigation' && !onNavigateTab) return false;
      if (settings.enabledTools && settings.enabledTools[mod.id] === false) {
        return false;
      }
      return true;
    });

    // Order modules: configured toolOrder first, then remaining dynamic modules
    const orderIndex = new Map<string, number>();
    settings.toolOrder.forEach((id, idx) => orderIndex.set(id, idx));
    return [...filtered].sort((a, b) => {
      const idxA = orderIndex.has(a.id) ? orderIndex.get(a.id)! : 999;
      const idxB = orderIndex.has(b.id) ? orderIndex.get(b.id)! : 999;
      if (idxA !== idxB) return idxA - idxB;
      return 0;
    });
  }, [registryVersion, settings.enabledTools, settings.toolOrder, onOpenQuickMap, onTogglePip, onNavigateTab]);

  // User-specific Favorites, Recent, and Shortcuts
  const favoriteIds = UserPreferencesStore.getFavoriteModules(userId);
  const recentEntries = UserPreferencesStore.getRecentModules(userId);
  const shortcutMap = UserPreferencesStore.getModuleShortcuts(userId);

  const moduleMap = useMemo(() => {
    const map = new Map<string, DxbModuleDefinition>();
    allModules.forEach((m) => map.set(m.id, m));
    return map;
  }, [allModules]);

  const favoriteModules = useMemo(() => {
    return favoriteIds
      .map((id) => moduleMap.get(id))
      .filter((m): m is DxbModuleDefinition => Boolean(m));
  }, [favoriteIds, moduleMap]);

  const recentModules = useMemo(() => {
    return recentEntries
      .map((entry) => moduleMap.get(entry.moduleId))
      .filter((m): m is DxbModuleDefinition => Boolean(m))
      .slice(0, 5);
  }, [recentEntries, moduleMap]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return allModules.filter((m) => {
      const assignedKey = Object.entries(shortcutMap).find(([, id]) => id === m.id)?.[0] || '';
      return (
        m.title.toLowerCase().includes(q) ||
        m.subtitle.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        assignedKey.toLowerCase().includes(q)
      );
    });
  }, [searchQuery, allModules, shortcutMap]);

  // Unified module launcher integrating FloatingWindowManager, Navigation, Modals, and Recent history
  const launchModule = useCallback(
    (mod: DxbModuleDefinition) => {
      UserPreferencesStore.recordRecentModule(mod.id, userId);

      if (mod.kind === 'floating' && mod.toolId) {
        // FloatingWindowManager restores existing window, brings to front, and preserves state/size/pos
        openTool(mod.toolId);
      } else if (mod.id === 'quick_map' && onOpenQuickMap) {
        onOpenQuickMap();
      } else if (mod.id === 'pip' && onTogglePip) {
        onTogglePip();
      } else if (mod.kind === 'navigation' && mod.targetTab && onNavigateTab) {
        onNavigateTab(mod.targetTab);
      }

      setIsOpen(false);
    },
    [userId, openTool, onOpenQuickMap, onTogglePip, onNavigateTab]
  );

  // Global Alt+1 .. Alt+9 Keyboard Shortcut listener (User Specific)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const keyMatch = e.code?.match(/^Digit([1-9])$/) || e.key?.match(/^([1-9])$/);
      if (!keyMatch) return;
      const shortcutKey = `ALT+${keyMatch[1]}`;
      const currentShortcuts = UserPreferencesStore.getModuleShortcuts(userId);
      const targetModuleId = currentShortcuts[shortcutKey];
      if (!targetModuleId) return;
      const targetModule = moduleMap.get(targetModuleId) || ModuleRegistry.getModule(targetModuleId);
      if (!targetModule || targetModule.enabled === false) return;

      e.preventDefault();
      launchModule(targetModule);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [userId, moduleMap, launchModule]);

  const isModuleActive = (mod: DxbModuleDefinition): boolean => {
    if (mod.kind === 'floating' && mod.toolId) return isToolOpen(mod.toolId);
    if (mod.id === 'pip') return Boolean(isPipOpen);
    if (mod.kind === 'navigation' && mod.targetTab) return activeTab === mod.targetTab;
    return false;
  };

  const renderModuleRow = (mod: DxbModuleDefinition, options?: { compact?: boolean }) => {
    const Icon = MODULE_ICON_MAP[mod.iconName] || Layers;
    const isFav = favoriteIds.includes(mod.id);
    const active = isModuleActive(mod);
    const shortcutKey = Object.entries(shortcutMap).find(([, id]) => id === mod.id)?.[0];

    return (
      <div
        key={`${options?.compact ? 'fav' : 'all'}-${mod.id}`}
        className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl border transition-all group ${
          active
            ? 'bg-[var(--theme-selected)] border-amber-500/50'
            : 'bg-transparent border-transparent hover:bg-[var(--theme-card-secondary)] hover:border-[var(--theme-border)]'
        }`}
      >
        <button
          type="button"
          onClick={() => launchModule(mod)}
          className="flex items-center gap-2.5 flex-1 min-w-0 text-left cursor-pointer"
        >
          <div
            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${getAccentBadgeClasses(
              mod.accentStyle
            )}`}
          >
            <Icon className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-[var(--theme-text)] group-hover:text-amber-500 truncate">
                {mod.title}
              </span>
              {active && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                  title="Currently open / active"
                />
              )}
            </div>
            {!options?.compact && (
              <span className="text-[10px] text-[var(--theme-text-secondary)] font-mono truncate block">
                {mod.subtitle}
              </span>
            )}
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {shortcutKey && (
            <span className="px-1.5 py-0.5 rounded bg-[var(--theme-badge-bg)] border border-[var(--theme-border)] text-[9px] font-mono font-bold text-[var(--theme-text-secondary)]">
              {shortcutKey}
            </span>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              UserPreferencesStore.toggleFavoriteModule(mod.id, userId);
            }}
            className={`p-1 rounded-md transition-colors cursor-pointer ${
              isFav
                ? 'text-amber-500 hover:bg-amber-500/15'
                : 'text-[var(--theme-text-secondary)] opacity-50 hover:opacity-100 hover:bg-[var(--theme-hover)]'
            }`}
            title={isFav ? `Unpin ${mod.title} from Favorites` : `Pin ${mod.title} to Favorites`}
            aria-label={isFav ? `Unpin ${mod.title}` : `Pin ${mod.title}`}
          >
            <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-amber-500' : ''}`} />
          </button>
        </div>
      </div>
    );
  };

  const openFloatingCount = activeWindows.length;
  const shortcutEntries = SHORTCUT_SLOTS.map((slot) => ({
    slot,
    moduleId: shortcutMap[slot],
    mod: shortcutMap[slot] ? moduleMap.get(shortcutMap[slot]) : undefined,
  }));

  return (
    <>
      <div
        ref={dockRef}
        className={`fixed bottom-16 sm:bottom-4 right-3 sm:right-4 z-50 ${
          settings.hideFromMobileView ? 'hidden sm:flex' : 'flex'
        } flex-col items-end`}
      >
        {/* Workspace Hub Popup Panel */}
        {isOpen && (
          <div
            role="dialog"
            aria-label="Workspace Hub"
            className="mb-2 w-[calc(100vw-1.5rem)] sm:w-[390px] max-h-[calc(100dvh-7.5rem)] sm:max-h-[min(78vh,640px)] bg-[var(--theme-card)] border-2 border-[var(--theme-border)] rounded-2xl shadow-2xl flex flex-col overflow-hidden backdrop-blur-md animate-in fade-in slide-in-from-bottom-3 duration-200"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[var(--theme-border)] bg-[var(--theme-toolbar)] shrink-0">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-500" />
                <span className="text-xs font-extrabold text-[var(--theme-text)] font-mono tracking-tight">
                  Workspace Hub
                </span>
                {openFloatingCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 text-[10px] font-mono font-bold">
                    {openFloatingCount} open
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  setIsSettingsOpen(true);
                }}
                className="px-2 py-1 rounded-lg hover:bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] border border-transparent hover:border-[var(--theme-border)] transition-colors cursor-pointer flex items-center gap-1 text-[11px] font-mono font-semibold"
                title="Open Workspace Settings"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>Settings</span>
              </button>
            </div>

            {/* 🔍 Search Module */}
            <div className="p-2.5 border-b border-[var(--theme-border)] bg-[var(--theme-surface)] shrink-0">
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-[var(--theme-text-secondary)] absolute left-2.5 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search module, shortcut, or feed..."
                  aria-label="Search Module"
                  className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-amber-500 focus:outline-none text-xs text-[var(--theme-text)] placeholder:text-[var(--theme-text-secondary)] font-sans"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 p-0.5 rounded text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] cursor-pointer"
                    aria-label="Clear module search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Scrollable Operational Hub Body */}
            <div className="flex-1 overflow-y-auto scrollbar-thin p-2.5 space-y-3">
              {searchQuery.trim() ? (
                /* Instant Search Results */
                <div>
                  <div className="flex items-center justify-between px-1.5 mb-1.5">
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-500 flex items-center gap-1">
                      <Search className="w-3 h-3" /> Search Results
                    </span>
                    <span className="text-[10px] font-mono text-[var(--theme-text-secondary)]">
                      {searchResults.length} found
                    </span>
                  </div>
                  {searchResults.length > 0 ? (
                    <div className="space-y-1">
                      {searchResults.map((mod) => renderModuleRow(mod))}
                    </div>
                  ) : (
                    <div className="py-6 text-center text-xs text-[var(--theme-text-secondary)] font-mono border border-dashed border-[var(--theme-border)] rounded-xl">
                      No modules matching &ldquo;{searchQuery.trim()}&rdquo;
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {/* ⭐ Favorites (Always displayed first) */}
                  <section aria-label="Favorites">
                    <div className="flex items-center justify-between px-1.5 mb-1">
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-500 flex items-center gap-1.5">
                        <Star className="w-3 h-3 fill-amber-500" />
                        <span>Favorites</span>
                      </span>
                      <span className="text-[10px] font-mono text-[var(--theme-text-secondary)]">
                        {favoriteModules.length} pinned
                      </span>
                    </div>
                    {favoriteModules.length > 0 ? (
                      <div className="space-y-0.5 bg-[var(--theme-card-secondary)]/60 border border-[var(--theme-border)] rounded-xl p-1">
                        {favoriteModules.map((mod) => renderModuleRow(mod, { compact: true }))}
                      </div>
                    ) : (
                      <div className="px-2.5 py-2 rounded-xl border border-dashed border-[var(--theme-border)] text-[11px] text-[var(--theme-text-secondary)] font-sans">
                        Click the star on any module below to pin it here.
                      </div>
                    )}
                  </section>

                  {/* 🕒 Recent */}
                  <section aria-label="Recent">
                    <div className="flex items-center justify-between px-1.5 mb-1">
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-sky-500 flex items-center gap-1.5">
                        <Clock className="w-3 h-3" />
                        <span>Recent</span>
                      </span>
                      <span className="text-[10px] font-mono text-[var(--theme-text-secondary)]">
                        {recentModules.length > 0 ? 'Auto-sorted' : 'None yet'}
                      </span>
                    </div>
                    {recentModules.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 px-1">
                        {recentModules.map((mod) => {
                          const Icon = MODULE_ICON_MAP[mod.iconName] || Layers;
                          const active = isModuleActive(mod);
                          return (
                            <button
                              key={`recent-${mod.id}`}
                              type="button"
                              onClick={() => launchModule(mod)}
                              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer ${
                                active
                                  ? 'bg-[var(--theme-selected)] border-amber-500/50 text-[var(--theme-text)]'
                                  : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)] text-[var(--theme-text)] hover:border-amber-500/50 hover:bg-[var(--theme-hover)]'
                              }`}
                              title={`Open recent: ${mod.title}`}
                            >
                              <Icon className="w-3 h-3 text-amber-500 shrink-0" />
                              <span className="truncate max-w-[125px]">{mod.title}</span>
                              {active && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="px-2.5 py-1.5 rounded-xl border border-dashed border-[var(--theme-border)] text-[10px] text-[var(--theme-text-secondary)] font-mono">
                        Modules you open appear here automatically.
                      </div>
                    )}
                  </section>

                  {/* 📋 All Modules (Dynamic from DXB OPS Module Registry) */}
                  <section aria-label="All Modules">
                    <div className="flex items-center justify-between px-1.5 mb-1">
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-500 flex items-center gap-1.5">
                        <LayoutGrid className="w-3 h-3" />
                        <span>All Modules</span>
                      </span>
                      <span className="text-[10px] font-mono text-[var(--theme-text-secondary)]">
                        {allModules.length} registered
                      </span>
                    </div>
                    <div className="space-y-0.5 bg-[var(--theme-surface)] border border-[var(--theme-border)] rounded-xl p-1">
                      {allModules.map((mod) => renderModuleRow(mod))}
                    </div>
                  </section>

                  {/* ⌨ My Shortcuts */}
                  <section aria-label="My Shortcuts">
                    <div className="flex items-center justify-between px-1.5 mb-1">
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-purple-500 flex items-center gap-1.5">
                        <Keyboard className="w-3 h-3" />
                        <span>My Shortcuts</span>
                      </span>
                      <span className="text-[10px] font-mono text-[var(--theme-text-secondary)]">
                        Click key to launch or edit
                      </span>
                    </div>
                    <div className="space-y-1 bg-[var(--theme-card-secondary)]/60 border border-[var(--theme-border)] rounded-xl p-1.5">
                      {shortcutEntries
                        .filter((entry) => entry.mod || editingShortcutSlot === entry.slot)
                        .map(({ slot, mod }) => {
                          const Icon = mod ? MODULE_ICON_MAP[mod.iconName] || Layers : Keyboard;
                          const isEditing = editingShortcutSlot === slot;
                          return (
                            <div
                              key={slot}
                              className="flex items-center justify-between gap-2 px-1.5 py-1 rounded-lg hover:bg-[var(--theme-hover)] transition-colors"
                            >
                              <button
                                type="button"
                                disabled={!mod}
                                onClick={() => mod && launchModule(mod)}
                                className="flex items-center gap-2 flex-1 min-w-0 text-left cursor-pointer disabled:opacity-50"
                              >
                                <span className="px-1.5 py-0.5 rounded bg-[var(--theme-card)] border border-[var(--theme-border)] text-[10px] font-mono font-bold text-amber-500 shrink-0">
                                  {slot}
                                </span>
                                {mod && (
                                  <Icon className="w-3.5 h-3.5 text-[var(--theme-text-secondary)] shrink-0" />
                                )}
                                <span className="text-xs font-semibold text-[var(--theme-text)] truncate">
                                  {mod ? mod.title : 'Unassigned'}
                                </span>
                              </button>

                              {isEditing ? (
                                <select
                                  value={mod?.id || ''}
                                  onChange={(e) => {
                                    UserPreferencesStore.setModuleShortcut(
                                      slot,
                                      e.target.value || null,
                                      userId
                                    );
                                    setEditingShortcutSlot(null);
                                  }}
                                  onBlur={() => setEditingShortcutSlot(null)}
                                  aria-label={`Assign module to ${slot}`}
                                  className="text-[10px] font-mono bg-[var(--theme-input)] text-[var(--theme-text)] border border-[var(--theme-border)] rounded px-1.5 py-0.5 max-w-[130px]"
                                >
                                  <option value="">None</option>
                                  {allModules.map((m) => (
                                    <option key={m.id} value={m.id}>
                                      {m.title}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setEditingShortcutSlot(slot)}
                                  className="text-[10px] font-mono text-[var(--theme-text-secondary)] hover:text-amber-500 px-1.5 py-0.5 rounded border border-transparent hover:border-[var(--theme-border)] cursor-pointer"
                                  title={`Reassign ${slot}`}
                                >
                                  Edit
                                </button>
                              )}
                            </div>
                          );
                        })}
                      {/* Allow assigning extra shortcut slots */}
                      {shortcutEntries.some((e) => !e.mod) && !editingShortcutSlot && (
                        <button
                          type="button"
                          onClick={() => {
                            const freeSlot = shortcutEntries.find((e) => !e.mod);
                            if (freeSlot) setEditingShortcutSlot(freeSlot.slot);
                          }}
                          className="w-full text-left px-2 py-1 text-[10px] font-mono text-[var(--theme-text-secondary)] hover:text-amber-500 cursor-pointer"
                        >
                          + Assign additional ALT shortcut...
                        </button>
                      )}
                    </div>
                  </section>
                </>
              )}
            </div>

            {/* ⚙ Workspace Settings Footer Bar */}
            <div className="px-3 py-2 border-t border-[var(--theme-border)] bg-[var(--theme-toolbar)] shrink-0 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  setIsSettingsOpen(true);
                }}
                className="flex items-center justify-between w-full px-2.5 py-1.5 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-xs font-mono font-bold text-[var(--theme-text)] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Settings className="w-3.5 h-3.5 text-amber-500" />
                  <span>Workspace Settings</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-[var(--theme-text-secondary)]" />
              </button>
            </div>
          </div>
        )}

        {/* Existing Single Dock Trigger Button (Unchanged placement & role) */}
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className="flex items-center gap-2.5 p-1.5 sm:px-4 sm:py-2.5 rounded-2xl bg-[var(--theme-card)]/90 hover:bg-[var(--theme-card)] text-[var(--theme-text)] border-2 border-[var(--theme-border)] hover:border-amber-500/60 shadow-2xl backdrop-blur-md transition-all cursor-pointer group"
          aria-label="Toggle Floating Tools Workspace Hub"
          aria-expanded={isOpen}
        >
          <div className="w-6 h-6 rounded-lg bg-amber-500/20 text-amber-500 flex items-center justify-center">
            <Layers className="w-3.5 h-3.5 group-hover:rotate-12 transition-transform" />
          </div>
          {/* Phone shows the icon only, so the dock stays small. */}
          <span className="hidden sm:inline text-xs font-mono font-bold tracking-tight">Floating Tools</span>
          {openFloatingCount > 0 && (
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          )}
        </button>
      </div>

      {/* Settings Modal */}
      <WorkspaceSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        onSettingsUpdated={(newSettings) => setSettings(newSettings)}
      />
    </>
  );
};
