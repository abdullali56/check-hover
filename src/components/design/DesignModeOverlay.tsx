/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  Crosshair,
  Eye,
  Layers,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import {
  DesignComponentOverride,
  DesignComponentTarget,
  DesignLayerNode,
  DesignShadowStyle,
  DesignStudioTheme,
  SelectedDesignElementInfo,
} from '../../types/designStudio';
import {
  BODY_FONT_OPTIONS,
  HEADLINE_FONT_OPTIONS,
  MONO_FONT_OPTIONS,
  mixHex,
} from '../../services/designStudioService';
import {
  buildAllOverridesCss,
  discoverDesignLayers,
  findElementByDesignId,
  findInspectableElement,
  getTypeBadgePrefix,
  inspectDesignElement,
} from '../../services/designInspectorService';
import { useDXBTheme } from '../../utils/themeSystem';
import { useRenderSafetyGuard } from '../../utils/renderSafetyGuard';

interface DesignModeOverlayProps {
  isActive: boolean;
  theme: DesignStudioTheme;
  onUpdateOverride: (target: DesignComponentTarget, override: DesignComponentOverride | null) => void;
  onUpdateElementOverride: (elementId: string, override: DesignComponentOverride | null) => void;
  onExit: () => void;
}

const ALL_FONT_OPTIONS = Array.from(
  new Set([...HEADLINE_FONT_OPTIONS, ...BODY_FONT_OPTIONS, ...MONO_FONT_OPTIONS])
);

export const DesignModeOverlay: React.FC<DesignModeOverlayProps> = ({
  isActive,
  theme,
  onUpdateOverride,
  onUpdateElementOverride,
  onExit,
}) => {
  useDXBTheme();
  const { guardUpdate } = useRenderSafetyGuard('DesignModeOverlay');

  const [selectedInfo, setSelectedInfo] = useState<SelectedDesignElementInfo | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    name: string;
    type: DesignComponentTarget;
    rect: DOMRect;
  } | null>(null);
  const [selectedRect, setSelectedRect] = useState<DOMRect | null>(null);

  const [isInspectorOpen, setIsInspectorOpen] = useState(false);
  const [isLayersOpen, setIsLayersOpen] = useState(true);
  const [editScope, setEditScope] = useState<'element' | 'type'>('element');
  const [layersTree, setLayersTree] = useState<DesignLayerNode[]>([]);

  // Live draft override for the currently selected component before clicking [ Apply ]
  const [draftOverride, setDraftOverride] = useState<DesignComponentOverride>({});
  const [applyFeedback, setApplyFeedback] = useState<string | null>(null);

  const selectedElRef = useRef<HTMLElement | null>(null);
  const selectedInfoRef = useRef<SelectedDesignElementInfo | null>(null);
  selectedInfoRef.current = selectedInfo;

  // Smart-palette safe presets derived strictly from active WCAG-checked theme
  const safeTokenChoices = useMemo(() => {
    const surface = theme.colors.surface;
    const bg = theme.colors.background;
    const primary = theme.colors.primary;
    const secondary = theme.colors.secondary;
    const border = theme.colors.border || '#CBD5E1';
    const subtleCard = theme.mode === 'dark' ? mixHex(surface, '#FFFFFF', 0.94) : mixHex(surface, bg, 0.55);
    const primaryTint = theme.mode === 'dark' ? mixHex(surface, primary, 0.85) : mixHex(surface, primary, 0.92);

    return {
      backgrounds: [
        { label: 'Theme Surface', hex: surface, text: theme.colors.text },
        { label: 'Elevated Tint', hex: subtleCard, text: theme.colors.text },
        { label: 'Canvas Base', hex: bg, text: theme.colors.text },
        { label: 'Primary Wash', hex: primaryTint, text: theme.colors.text },
      ],
      borders: [
        { label: 'Theme Border', hex: border },
        { label: 'Primary Accent', hex: primary },
        { label: 'Secondary Accent', hex: secondary },
        { label: 'Neutral Hairline', hex: theme.colors.neutral },
      ],
    };
  }, [theme]);

  const refreshLayers = useCallback(() => {
    guardUpdate('refreshLayers', () => {
      setLayersTree(discoverDesignLayers());
    });
  }, [guardUpdate]);

  // Recompute CSS overrides whenever theme or live draft changes
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const styleId = 'dxb-design-mode-overrides';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;

    const liveElementId =
      isActive && editScope === 'element' && selectedInfo ? selectedInfo.elementId : null;
    const hasDraftKeys = Object.keys(draftOverride).length > 0;

    const cssText = buildAllOverridesCss(
      theme,
      liveElementId,
      liveElementId && hasDraftKeys ? draftOverride : null
    );

    if (!cssText) {
      if (styleEl) styleEl.remove();
      return;
    }

    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = cssText;
  }, [theme, isActive, editScope, selectedInfo, draftOverride]);

  // Helper to select a live DOM element and populate inspector + floating badge
  const selectDomElement = useCallback(
    (el: HTMLElement | null, openInspector = true, scrollIntoView = false) => {
      if (typeof document === 'undefined') return;

      guardUpdate('selectDomElement', () => {
        document.querySelectorAll('[data-design-selected="true"]').forEach((node) => {
          node.removeAttribute('data-design-selected');
        });

        if (!el) {
          selectedElRef.current = null;
          setSelectedInfo(null);
          setSelectedRect(null);
          setDraftOverride({});
          if (!openInspector) setIsInspectorOpen(false);
          return;
        }

        if (scrollIntoView) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        }

        el.setAttribute('data-design-selected', 'true');
        selectedElRef.current = el;

        const info = inspectDesignElement(el);
        setSelectedInfo(info);
        setSelectedRect(el.getBoundingClientRect());

        const existingElOverride = theme.elementOverrides?.[info.elementId];
        const existingTypeOverride = theme.componentOverrides?.[info.type];
        setDraftOverride(existingElOverride || existingTypeOverride || {});
        setEditScope('element');
        setApplyFeedback(null);

        if (openInspector) {
          setIsInspectorOpen(true);
        }
        setLayersTree(discoverDesignLayers());
      });
    },
    [guardUpdate, theme.elementOverrides, theme.componentOverrides]
  );

  // Sync bounding rect on scroll / resize while a component is selected
  useEffect(() => {
    if (!isActive || !selectedInfo) {
      setSelectedRect(null);
      return;
    }

    const updateRect = () => {
      const el = selectedElRef.current || findElementByDesignId(selectedInfo.elementId);
      if (el && document.contains(el)) {
        selectedElRef.current = el;
        setSelectedRect(el.getBoundingClientRect());
      }
    };

    updateRect();
    window.addEventListener('scroll', updateRect, true);
    window.addEventListener('resize', updateRect);
    const interval = setInterval(updateRect, 300);

    return () => {
      window.removeEventListener('scroll', updateRect, true);
      window.removeEventListener('resize', updateRect);
      clearInterval(interval);
    };
  }, [isActive, selectedInfo, draftOverride]);

  // Discover layers when Design Mode turns on
  useEffect(() => {
    if (!isActive) {
      setSelectedInfo(null);
      setSelectedRect(null);
      setHoverInfo(null);
      setIsInspectorOpen(false);
      setDraftOverride({});
      selectedElRef.current = null;
      return;
    }
    refreshLayers();
    const timer = setInterval(refreshLayers, 2500);
    return () => clearInterval(timer);
  }, [isActive, refreshLayers]);

  // Reset selected component helper
  const handleResetSelected = useCallback(() => {
    const info = selectedInfoRef.current;
    if (!info) return;
    guardUpdate('handleResetSelected', () => {
      if (editScope === 'element') {
        onUpdateElementOverride(info.elementId, null);
      } else {
        onUpdateOverride(info.type, null);
      }
      setDraftOverride({});
      setApplyFeedback('Reset to theme default');
      setTimeout(() => {
        const el = selectedElRef.current || findElementByDesignId(info.elementId);
        if (el) {
          setSelectedInfo(inspectDesignElement(el));
        }
        setApplyFeedback(null);
      }, 1200);
    });
  }, [editScope, guardUpdate, onUpdateElementOverride, onUpdateOverride]);

  // Apply current draft edits explicitly
  const handleApplySelected = useCallback(() => {
    const info = selectedInfoRef.current;
    if (!info) return;
    guardUpdate('handleApplySelected', () => {
      if (editScope === 'element') {
        onUpdateElementOverride(info.elementId, { ...draftOverride });
      } else {
        onUpdateOverride(info.type, { ...draftOverride });
      }
      setApplyFeedback('Applied cleanly!');
      setTimeout(() => setApplyFeedback(null), 1600);
    });
  }, [editScope, draftOverride, guardUpdate, onUpdateElementOverride, onUpdateOverride]);

  // Global Mouse + Keyboard Handlers in Design Mode
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;

    if (!isActive) {
      root.removeAttribute('data-design-mode');
      document.querySelectorAll('[data-design-hover="true"], [data-design-selected="true"]').forEach((el) => {
        el.removeAttribute('data-design-hover');
        el.removeAttribute('data-design-selected');
      });
      return;
    }

    root.setAttribute('data-design-mode', 'true');
    let lastHovered: HTMLElement | null = null;

    const handleMouseOver = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const inspectable = findInspectableElement(target);

      if (!inspectable) {
        if (lastHovered) {
          lastHovered.removeAttribute('data-design-hover');
          lastHovered = null;
        }
        setHoverInfo(null);
        return;
      }

      if (lastHovered && lastHovered !== inspectable) {
        lastHovered.removeAttribute('data-design-hover');
      }
      inspectable.setAttribute('data-design-hover', 'true');
      lastHovered = inspectable;

      const info = inspectDesignElement(inspectable);
      setHoverInfo({
        name: info.name,
        type: info.type,
        rect: inspectable.getBoundingClientRect(),
      });
    };

    const handleClickCapture = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || target.closest('[data-design-studio]')) return;

      const inspectable = findInspectableElement(target);
      if (inspectable) {
        e.preventDefault();
        e.stopPropagation();
        selectDomElement(inspectable, true, false);
      }
    };

    const handleDoubleClickCapture = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || target.closest('[data-design-studio]')) return;

      const inspectable = findInspectableElement(target);
      if (inspectable) {
        e.preventDefault();
        e.stopPropagation();
        selectDomElement(inspectable, true, false);
        setIsInspectorOpen(true);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = (document.activeElement?.tagName || '').toLowerCase();
      const isTyping = activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select';

      if (e.key === 'Escape') {
        if (selectedElRef.current || selectedInfoRef.current) {
          e.preventDefault();
          selectDomElement(null, false, false);
        }
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && !isTyping && selectedInfoRef.current) {
        e.preventDefault();
        handleResetSelected();
      }
    };

    document.addEventListener('mouseover', handleMouseOver, true);
    document.addEventListener('click', handleClickCapture, true);
    document.addEventListener('dblclick', handleDoubleClickCapture, true);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      root.removeAttribute('data-design-mode');
      if (lastHovered) lastHovered.removeAttribute('data-design-hover');
      document.removeEventListener('mouseover', handleMouseOver, true);
      document.removeEventListener('click', handleClickCapture, true);
      document.removeEventListener('dblclick', handleDoubleClickCapture, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isActive, selectDomElement, handleResetSelected]);

  const activeCustomizedCount = useMemo(() => {
    const elCount = Object.keys(theme.elementOverrides || {}).length;
    const typeCount = Object.keys(theme.componentOverrides || {}).length;
    return elCount + typeCount;
  }, [theme.elementOverrides, theme.componentOverrides]);

  if (!isActive) return null;

  const patchDraft = (patch: Partial<DesignComponentOverride>) => {
    guardUpdate('patchDraft', () => {
      setDraftOverride((prev) => ({ ...prev, ...patch }));
      setApplyFeedback(null);
    });
  };

  const renderLayerNode = (node: DesignLayerNode, depth = 0) => {
    const isSelected = selectedInfo?.elementId === node.id;
    const isCustomized = Boolean(theme.elementOverrides?.[node.id]);

    return (
      <div key={node.id}>
        <button
          type="button"
          onClick={() => {
            const el = findElementByDesignId(node.id);
            if (el) {
              selectDomElement(el, true, true);
            }
          }}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          className={`w-full pr-2.5 py-1.5 rounded-lg text-left text-xs flex items-center justify-between gap-1.5 transition-colors cursor-pointer ${
            isSelected
              ? 'bg-[#0EA5E9]/20 text-[#0284C7] font-bold border border-[#0EA5E9]/40'
              : 'hover:bg-[var(--theme-hover)] text-[var(--theme-text)]'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[10px] opacity-75 shrink-0">
              {node.type === 'Card'
                ? '📦'
                : node.type === 'Button'
                ? '🔘'
                : node.type === 'Table'
                ? '📊'
                : node.type === 'Badge'
                ? '🏷'
                : '📋'}
            </span>
            <span className="truncate">{node.name}</span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {isCustomized && (
              <span
                className="w-2 h-2 rounded-full bg-[#059669]"
                title="Component customized"
              />
            )}
            <span className="text-[9px] font-mono uppercase px-1 py-0.2 rounded bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)]">
              {node.type}
            </span>
          </div>
        </button>

        {node.children && node.children.length > 0 && (
          <div className="space-y-0.5 mt-0.5">
            {node.children.map((child) => renderLayerNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* FLOATING HOVER BLUE OUTLINE LABEL */}
      {hoverInfo && hoverInfo.rect && (!selectedInfo || hoverInfo.name !== selectedInfo.name) && (
        <div
          data-design-studio="true"
          style={{
            left: `${Math.max(8, Math.min(window.innerWidth - 220, hoverInfo.rect.left))}px`,
            top: `${Math.max(8, hoverInfo.rect.top - 26)}px`,
          }}
          className="fixed z-[100005] pointer-events-none px-2 py-0.5 rounded-md bg-[#2563EB] text-white text-[10px] font-mono font-bold shadow-lg flex items-center gap-1.5"
        >
          <span>{hoverInfo.type}:</span>
          <span className="truncate max-w-[180px]">{hoverInfo.name}</span>
        </div>
      )}

      {/* FLOATING SELECTION BADGE ABOVE SELECTED COMPONENT */}
      {selectedInfo && selectedRect && (
        <div
          data-design-studio="true"
          style={{
            left: `${Math.max(8, Math.min(window.innerWidth - 300, selectedRect.left))}px`,
            top: `${Math.max(58, selectedRect.top - 34)}px`,
          }}
          className="fixed z-[100015] pointer-events-none px-2.5 py-1 rounded-lg bg-[#0EA5E9] text-white text-[11px] font-bold shadow-xl border border-white/40 flex items-center gap-2 animate-in fade-in duration-100"
        >
          <span>{getTypeBadgePrefix(selectedInfo.type)}</span>
          <span className="opacity-80">·</span>
          <span>Selected: {selectedInfo.name}</span>
        </div>
      )}

      {/* TOP FLOATING DESIGN MODE CONTROL BAR */}
      <div
        data-design-studio="true"
        className="fixed top-3 left-1/2 -translate-x-1/2 z-[100020] max-w-[calc(100vw-2rem)] rounded-2xl bg-[var(--theme-surface)]/95 backdrop-blur-xl border-2 border-[#0EA5E9]/60 shadow-2xl px-3.5 py-2 flex flex-wrap items-center gap-2.5 text-xs text-[var(--theme-text)]"
      >
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-[#0EA5E9] animate-pulse shrink-0" />
          <span className="font-bold">🎨 Design Mode</span>
        </div>

        <div className="h-4 w-px bg-[var(--theme-border)] hidden sm:block" />

        {selectedInfo ? (
          <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[#0EA5E9]/15 border border-[#0EA5E9]/40 text-[#0284C7] font-bold">
            <Crosshair className="w-3.5 h-3.5 shrink-0" />
            <span className="uppercase text-[10px]">Selected:</span>
            <span>{selectedInfo.name}</span>
          </div>
        ) : (
          <span className="text-[11px] text-[var(--theme-text-secondary)]">
            Hover for blue outline · Click any component to inspect
          </span>
        )}

        <div className="flex items-center gap-1.5 ml-auto">
          <button
            type="button"
            onClick={() => {
              refreshLayers();
              setIsLayersOpen((prev) => !prev);
            }}
            className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
              isLayersOpen
                ? 'bg-[#0284C7] text-white border-[#0284C7]'
                : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)]'
            }`}
          >
            <Layers className="w-3 h-3" />
            <span>Layers</span>
          </button>

          {selectedInfo && (
            <button
              type="button"
              onClick={() => setIsInspectorOpen((prev) => !prev)}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                isInspectorOpen
                  ? 'bg-[#059669] text-white border-[#059669]'
                  : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)]'
              }`}
            >
              <Sliders className="w-3 h-3" />
              <span>Inspector</span>
            </button>
          )}

          {selectedInfo && (
            <button
              type="button"
              onClick={() => selectDomElement(null, false, false)}
              className="px-2 py-1 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[10px] font-semibold cursor-pointer"
              title="Deselect component (ESC)"
            >
              ESC Deselect
            </button>
          )}

          <button
            type="button"
            onClick={onExit}
            className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3 h-3" />
            <span>Exit</span>
          </button>
        </div>
      </div>

      {/* LEFT FIGMA-STYLE LAYERS PANEL */}
      {isLayersOpen && (
        <aside
          data-design-studio="true"
          className="fixed left-4 top-20 z-[100018] w-[268px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-7rem)] rounded-2xl bg-[var(--theme-surface)]/95 backdrop-blur-xl border border-[var(--theme-border)] shadow-2xl flex flex-col overflow-hidden text-[var(--theme-text)] animate-in fade-in slide-in-from-left-3 duration-150"
        >
          <div className="px-3 py-2.5 border-b border-[var(--theme-border)] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5 text-xs font-bold">
              <Layers className="w-3.5 h-3.5 text-[#0284C7]" />
              <span>AOCC Overview Layers</span>
            </div>
            <div className="flex items-center gap-1">
              {activeCustomizedCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-[#059669]/15 text-[#059669]">
                  {activeCustomizedCount} edited
                </span>
              )}
              <button
                type="button"
                onClick={() => setIsLayersOpen(false)}
                className="p-1 rounded-lg hover:bg-[var(--theme-hover)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {layersTree.length === 0 ? (
              <div className="p-4 text-center text-xs text-[var(--theme-text-secondary)]">
                Scanning live AOCC layers...
              </div>
            ) : (
              layersTree.map((node) => renderLayerNode(node, 0))
            )}
          </div>

          <div className="px-3 py-2 border-t border-[var(--theme-border)] bg-[var(--theme-card-secondary)]/60 text-[10px] text-[var(--theme-text-secondary)] flex items-center justify-between">
            <span>Single-click: Select</span>
            <span>Del: Reset</span>
          </div>
        </aside>
      )}

      {/* RIGHT FLOATING COMPONENT DESIGN INSPECTOR PANEL */}
      {isInspectorOpen && selectedInfo && (
        <aside
          data-design-studio="true"
          className="fixed right-4 top-20 z-[100018] w-[360px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-7rem)] rounded-2xl bg-[var(--theme-surface)]/95 backdrop-blur-xl border border-[var(--theme-border)] shadow-2xl flex flex-col overflow-hidden text-[var(--theme-text)] animate-in fade-in slide-in-from-right-3 duration-150"
        >
          {/* Inspector Header */}
          <div className="px-3.5 py-3 border-b border-[var(--theme-border)] flex items-start justify-between gap-2 shrink-0 bg-[var(--theme-card-secondary)]/60">
            <div className="min-w-0 space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--theme-text-secondary)]">
                Selected:
              </div>
              <div className="text-sm font-bold truncate">{selectedInfo.name}</div>
              <div className="flex items-center gap-1.5 pt-0.5">
                <span className="text-[10px] font-mono uppercase font-black px-2 py-0.5 rounded bg-[#0EA5E9] text-white">
                  Type: {selectedInfo.type}
                </span>
                <span className="text-[10px] font-mono text-[#059669] flex items-center gap-0.5">
                  <ShieldCheck className="w-3 h-3" />
                  WCAG AA
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsInspectorOpen(false)}
              className="p-1 rounded-lg hover:bg-[var(--theme-hover)] cursor-pointer shrink-0"
              title="Minimize Inspector (Double-click element to reopen)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Breadcrumb Path */}
          <div className="px-3.5 py-2 border-b border-[var(--theme-border)] bg-[var(--theme-bg)]/60 flex items-center flex-wrap gap-1 text-[10px] font-mono shrink-0">
            {selectedInfo.breadcrumb.map((segment, idx) => (
              <React.Fragment key={`${segment}-${idx}`}>
                {idx > 0 && <ChevronRight className="w-3 h-3 text-[var(--theme-text-secondary)] shrink-0" />}
                <span
                  className={
                    idx === selectedInfo.breadcrumb.length - 1
                      ? 'font-bold text-[#0284C7]'
                      : 'text-[var(--theme-text-secondary)]'
                  }
                >
                  {segment}
                </span>
              </React.Fragment>
            ))}
          </div>

          {/* Scrollable Inspector Body */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
            {/* Required Inspector Overview Card */}
            <div className="p-2.5 rounded-xl bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)] flex items-center gap-1">
                <Eye className="w-3 h-3 text-[#0284C7]" />
                <span>Component Properties</span>
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                <div className="col-span-2 flex items-center justify-between gap-2">
                  <span className="text-[var(--theme-text-secondary)]">Component Name:</span>
                  <span className="font-bold truncate max-w-[190px]">{selectedInfo.name}</span>
                </div>
                <div className="col-span-2 flex items-center justify-between gap-2">
                  <span className="text-[var(--theme-text-secondary)]">Component Type:</span>
                  <span className="font-mono font-semibold">{selectedInfo.type}</span>
                </div>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[var(--theme-text-secondary)]">Background:</span>
                  <span className="font-mono font-semibold flex items-center gap-1">
                    <span
                      className="w-3 h-3 rounded border border-black/20 inline-block"
                      style={{ backgroundColor: draftOverride.background || selectedInfo.currentStyles.background }}
                    />
                    {draftOverride.background || selectedInfo.currentStyles.background}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[var(--theme-text-secondary)]">Border:</span>
                  <span className="font-mono font-semibold flex items-center gap-1">
                    <span
                      className="w-3 h-3 rounded border border-black/20 inline-block"
                      style={{ backgroundColor: draftOverride.border || selectedInfo.currentStyles.borderColor }}
                    />
                    {draftOverride.border || selectedInfo.currentStyles.borderColor}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[var(--theme-text-secondary)]">Radius:</span>
                  <span className="font-mono font-semibold">
                    {draftOverride.radius ?? selectedInfo.currentStyles.radius}px
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[var(--theme-text-secondary)]">Spacing:</span>
                  <span className="font-mono font-semibold truncate max-w-[95px]">
                    {draftOverride.padding || selectedInfo.currentStyles.padding}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[var(--theme-text-secondary)]">Shadow:</span>
                  <span className="font-mono font-semibold capitalize">
                    {draftOverride.shadow || (selectedInfo.currentStyles.shadow === 'none' ? 'none' : theme.shadow.style)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[var(--theme-text-secondary)]">Typography:</span>
                  <span className="font-semibold truncate max-w-[95px]" title={draftOverride.fontFamily || selectedInfo.currentStyles.fontFamily}>
                    {draftOverride.fontFamily || selectedInfo.currentStyles.fontFamily}
                  </span>
                </div>
              </div>
            </div>

            {/* Scope Selector: This Component vs All of Type */}
            <div className="flex items-center justify-between gap-2 p-1 rounded-xl bg-[var(--theme-card-secondary)] border border-[var(--theme-border)]">
              <button
                type="button"
                onClick={() => {
                  setEditScope('element');
                  setDraftOverride(theme.elementOverrides?.[selectedInfo.elementId] || {});
                }}
                className={`flex-1 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                  editScope === 'element'
                    ? 'bg-[#0EA5E9] text-white'
                    : 'text-[var(--theme-text-secondary)]'
                }`}
              >
                This {selectedInfo.type} Only
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditScope('type');
                  setDraftOverride(theme.componentOverrides?.[selectedInfo.type] || {});
                }}
                className={`flex-1 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                  editScope === 'type'
                    ? 'bg-[#059669] text-white'
                    : 'text-[var(--theme-text-secondary)]'
                }`}
              >
                All {selectedInfo.type}s
              </button>
            </div>

            {/* Smart-Token Background & Border Presets (WCAG AA Safe, No Manual Pickers) */}
            <div className="space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)]">
                Smart Theme Surface &amp; Border Tokens
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {safeTokenChoices.backgrounds.map((bgOpt) => (
                  <button
                    key={bgOpt.label}
                    type="button"
                    onClick={() => patchDraft({ background: bgOpt.hex, text: bgOpt.text })}
                    className={`px-2 py-1.5 rounded-lg border text-left text-[11px] flex items-center gap-1.5 cursor-pointer ${
                      draftOverride.background === bgOpt.hex
                        ? 'border-[#0EA5E9] bg-[#0EA5E9]/10 font-bold'
                        : 'border-[var(--theme-border)] bg-[var(--theme-card-secondary)]'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded border border-black/20 shrink-0"
                      style={{ backgroundColor: bgOpt.hex }}
                    />
                    <span className="truncate">{bgOpt.label}</span>
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {safeTokenChoices.borders.map((bOpt) => (
                  <button
                    key={bOpt.label}
                    type="button"
                    onClick={() => patchDraft({ border: bOpt.hex, borderWidth: draftOverride.borderWidth ?? 1 })}
                    className={`px-2 py-1.5 rounded-lg border text-left text-[11px] flex items-center gap-1.5 cursor-pointer ${
                      draftOverride.border === bOpt.hex
                        ? 'border-[#0EA5E9] bg-[#0EA5E9]/10 font-bold'
                        : 'border-[var(--theme-border)] bg-[var(--theme-card-secondary)]'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full border-2 shrink-0"
                      style={{ borderColor: bOpt.hex }}
                    />
                    <span className="truncate">{bOpt.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Structural Controls: Border Width, Radius, Spacing, Shadow, Typography */}
            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[10px] font-semibold text-[var(--theme-text-secondary)] block">
                  Border Width ({draftOverride.borderWidth ?? selectedInfo.currentStyles.borderWidth}px)
                </span>
                <input
                  type="range"
                  min={0}
                  max={6}
                  value={draftOverride.borderWidth ?? selectedInfo.currentStyles.borderWidth}
                  onChange={(e) => patchDraft({ borderWidth: Number(e.target.value) })}
                  className="w-full accent-[#0EA5E9] cursor-pointer"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[10px] font-semibold text-[var(--theme-text-secondary)] block">
                  Radius ({draftOverride.radius ?? selectedInfo.currentStyles.radius}px)
                </span>
                <input
                  type="range"
                  min={0}
                  max={32}
                  value={draftOverride.radius ?? selectedInfo.currentStyles.radius}
                  onChange={(e) => patchDraft({ radius: Number(e.target.value) })}
                  className="w-full accent-[#0EA5E9] cursor-pointer"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[10px] font-semibold text-[var(--theme-text-secondary)] block">
                  Spacing (Padding)
                </span>
                <input
                  type="text"
                  value={draftOverride.padding ?? ''}
                  placeholder={selectedInfo.currentStyles.padding}
                  onChange={(e) => patchDraft({ padding: e.target.value })}
                  className="w-full px-2 py-1 rounded-lg bg-[var(--theme-input-bg)] border border-[var(--theme-border)] font-mono text-[11px] outline-none"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[10px] font-semibold text-[var(--theme-text-secondary)] block">
                  Margin
                </span>
                <input
                  type="text"
                  value={draftOverride.margin ?? ''}
                  placeholder={selectedInfo.currentStyles.margin}
                  onChange={(e) => patchDraft({ margin: e.target.value })}
                  className="w-full px-2 py-1 rounded-lg bg-[var(--theme-input-bg)] border border-[var(--theme-border)] font-mono text-[11px] outline-none"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[10px] font-semibold text-[var(--theme-text-secondary)] block">
                  Shadow
                </span>
                <select
                  value={draftOverride.shadow || theme.shadow.style}
                  onChange={(e) => patchDraft({ shadow: e.target.value as DesignShadowStyle })}
                  className="w-full px-2 py-1 rounded-lg bg-[var(--theme-input-bg)] border border-[var(--theme-border)] text-[11px] outline-none"
                >
                  <option value="minimal">minimal</option>
                  <option value="elevated">elevated</option>
                  <option value="flat">flat</option>
                  <option value="glass">glass</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[10px] font-semibold text-[var(--theme-text-secondary)] block">
                  Typography
                </span>
                <select
                  value={draftOverride.fontFamily || selectedInfo.currentStyles.fontFamily}
                  onChange={(e) => patchDraft({ fontFamily: e.target.value })}
                  className="w-full px-2 py-1 rounded-lg bg-[var(--theme-input-bg)] border border-[var(--theme-border)] text-[11px] outline-none"
                >
                  {ALL_FONT_OPTIONS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {applyFeedback && (
              <div className="px-2.5 py-1.5 rounded-lg bg-[#059669]/15 border border-[#059669]/30 text-[#059669] text-[11px] font-semibold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{applyFeedback}</span>
              </div>
            )}
          </div>

          {/* Sticky Footer: [ Apply ] & [ Reset ] */}
          <div className="p-3 border-t border-[var(--theme-border)] bg-[var(--theme-card-secondary)]/80 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={handleResetSelected}
              className="flex-1 py-2 rounded-xl bg-[var(--theme-surface)] hover:bg-rose-500/15 hover:text-rose-500 border border-[var(--theme-border)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>

            <button
              type="button"
              onClick={handleApplySelected}
              className="flex-1 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-sm transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Apply</span>
            </button>
          </div>
        </aside>
      )}
    </>
  );
};
