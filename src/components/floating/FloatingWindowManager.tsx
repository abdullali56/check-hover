/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useState, useCallback, useMemo, useRef } from 'react';
import { FloatingWindowState, ToolDefinition } from '../../types/placard';
import {
  ToolRegistry,
  PAGING_PLACARD_TOOL_ID,
} from './ToolRegistry';
import { FloatingToolWindow } from './FloatingToolWindow';
import { MinimizedToolTray } from './MinimizedToolTray';
import { useDXBTheme } from '../../utils/themeSystem';

interface FloatingWindowManagerContextType {
  openTool: (toolId: string) => void;
  closeTool: (id: string, force?: boolean) => void;
  minimizeTool: (id: string) => void;
  restoreTool: (id: string) => void;
  isToolOpen: (toolId: string) => boolean;
  activeWindows: FloatingWindowState[];
  registerUnsavedChecker: (windowId: string, checker: () => boolean) => void;
  unregisterUnsavedChecker: (windowId: string) => void;
}

const FloatingWindowManagerContext = createContext<FloatingWindowManagerContextType | null>(null);

export const useFloatingWorkspace = () => {
  const context = useContext(FloatingWindowManagerContext);
  if (!context) {
    throw new Error('useFloatingWorkspace must be used within FloatingWindowManagerProvider');
  }
  return context;
};

export const useOptionalFloatingWorkspace = () => {
  return useContext(FloatingWindowManagerContext);
};

interface FloatingWindowManagerProps {
  children: React.ReactNode;
  renderToolContent: (
    toolId: string,
    windowId: string,
    onClose: () => void,
    registerUnsavedChecker?: (windowId: string, checker: () => boolean) => void,
    unregisterUnsavedChecker?: (windowId: string) => void,
    openTool?: (toolId: string) => void,
    windowState?: FloatingWindowState
  ) => React.ReactNode;
}

export const FloatingWindowManager: React.FC<FloatingWindowManagerProps> = ({
  children,
  renderToolContent,
}) => {
  useDXBTheme();
  const [windows, setWindows] = useState<FloatingWindowState[]>([]);
  const topZIndexRef = useRef<number>(10);
  const [confirmCloseModal, setConfirmCloseModal] = useState<{
    isOpen: boolean;
    windowId: string;
    onConfirm: () => void;
  }>({
    isOpen: false,
    windowId: '',
    onConfirm: () => {},
  });

  // Track unsaved state checker functions per window
  const unsavedCheckers = useMemo(() => new Map<string, () => boolean>(), []);

  const registerUnsavedChecker = useCallback((windowId: string, checker: () => boolean) => {
    unsavedCheckers.set(windowId, checker);
  }, [unsavedCheckers]);

  const unregisterUnsavedChecker = useCallback((windowId: string) => {
    unsavedCheckers.delete(windowId);
  }, [unsavedCheckers]);

  const bringToFront = useCallback((id: string) => {
    setWindows((prev) => {
      const nextZ = Math.max(topZIndexRef.current, ...prev.map((w) => w.zIndex), 10) + 1;
      topZIndexRef.current = nextZ;
      return prev.map((win) => (win.id === id ? { ...win, zIndex: nextZ } : win));
    });
  }, []);

  const openTool = useCallback((requestedToolId: string) => {
    const toolId = requestedToolId;
    const toolDef = ToolRegistry.getTool(toolId);
    if (!toolDef || !toolDef.enabled) return;

    setWindows((prev) => {
      const nextZ = Math.max(topZIndexRef.current, ...prev.map((w) => w.zIndex), 10) + 1;
      topZIndexRef.current = nextZ;

      const existing = prev.find((w) => w.toolId === toolId);
      if (existing) {
        // Prevent duplicate instances: restore existing, bring to front, keep form data, filters, position.
        // Clamp size to the tool's minimums (and current screen) so a window opened on a narrow
        // viewport does not stay cramped when restored on a wider one.
        const screenW = typeof window !== 'undefined' ? window.innerWidth : 1200;
        const screenH = typeof window !== 'undefined' ? window.innerHeight : 800;
        const clampedW = Math.min(Math.max(existing.width, toolDef.minWidth), Math.max(toolDef.minWidth, screenW - 40));
        const clampedH = Math.min(Math.max(existing.height, toolDef.minHeight), Math.max(toolDef.minHeight, screenH - 80));
        return prev.map((w) =>
          w.id === existing.id
            ? { ...w, isMinimized: false, zIndex: nextZ, width: clampedW, height: clampedH }
            : w
        );
      }

      // Calculate initial position centered in screen
      const screenW = typeof window !== 'undefined' ? window.innerWidth : 1200;
      const screenH = typeof window !== 'undefined' ? window.innerHeight : 800;

      const initialWidth = Math.min(toolDef.defaultWidth, screenW - 40);
      const initialHeight = Math.min(toolDef.defaultHeight, screenH - 80);

      const initialX = Math.max(20, Math.floor((screenW - initialWidth) / 2));
      const initialY = Math.max(30, Math.floor((screenH - initialHeight) / 2));

      const newWindow: FloatingWindowState = {
        id: `${toolId}-${Date.now()}`,
        toolId,
        title: toolDef.title,
        x: initialX,
        y: initialY,
        width: initialWidth,
        height: initialHeight,
        isMinimized: false,
        isMaximized: false,
        isPinned: false,
        zIndex: nextZ,
      };

      return [...prev, newWindow];
    });
  }, []);

  const closeTool = useCallback((id: string, force = false) => {
    if (!force) {
      const hasUnsavedChanges = unsavedCheckers.get(id)?.() ?? false;
      if (hasUnsavedChanges) {
        setConfirmCloseModal({
          isOpen: true,
          windowId: id,
          onConfirm: () => {
            setWindows((prev) => prev.filter((w) => w.id !== id));
            unsavedCheckers.delete(id);
            setConfirmCloseModal({ isOpen: false, windowId: '', onConfirm: () => {} });
          },
        });
        return;
      }
    }

    setWindows((prev) => prev.filter((w) => w.id !== id));
    unsavedCheckers.delete(id);
  }, [unsavedCheckers]);

  const minimizeTool = useCallback((id: string) => {
    setWindows((prev) =>
      prev.map((w) => (w.id === id ? { ...w, isMinimized: true } : w))
    );
  }, []);

  const restoreTool = useCallback((id: string) => {
    setWindows((prev) => {
      const nextZ = Math.max(topZIndexRef.current, ...prev.map((w) => w.zIndex), 10) + 1;
      topZIndexRef.current = nextZ;
      return prev.map((w) =>
        w.id === id ? { ...w, isMinimized: false, zIndex: nextZ } : w
      );
    });
  }, []);

  const updateWindowState = useCallback((id: string, updates: Partial<FloatingWindowState>) => {
    setWindows((prev) =>
      prev.map((w) => (w.id === id ? { ...w, ...updates } : w))
    );
  }, []);

  const isToolOpen = useCallback(
    (toolId: string) => windows.some((w) => w.toolId === toolId),
    [windows]
  );

  const minimizedWindows = useMemo(
    () => windows.filter((w) => w.isMinimized),
    [windows]
  );

  const topVisibleWindowId = useMemo(() => {
    const visible = windows.filter((w) => !w.isMinimized);
    if (visible.length === 0) return null;
    return visible.reduce((best, cur) => (cur.zIndex >= best.zIndex ? cur : best), visible[0]).id;
  }, [windows]);

  const closingWindow = useMemo(
    () => windows.find((w) => w.id === confirmCloseModal.windowId),
    [windows, confirmCloseModal.windowId]
  );

  return (
    <FloatingWindowManagerContext.Provider
      value={{
        openTool,
        closeTool,
        minimizeTool,
        restoreTool,
        isToolOpen,
        activeWindows: windows,
        registerUnsavedChecker,
        unregisterUnsavedChecker,
      }}
    >
      {/* Underlying Live Feed and App remains strictly mounted and running! */}
      {children}

      {/* Floating Tool Windows Stack */}
      {windows.map((win) => {
        const toolDef = ToolRegistry.getTool(win.toolId);
        return (
          <FloatingToolWindow
            key={win.id}
            windowState={win}
            minWidth={toolDef?.minWidth || 620}
            minHeight={toolDef?.minHeight || 480}
            isTopWindow={win.id === topVisibleWindowId}
            onUpdateState={(updates) => updateWindowState(win.id, updates)}
            onClose={() => closeTool(win.id)}
            onFocus={() => bringToFront(win.id)}
          >
            {renderToolContent(
              win.toolId,
              win.id,
              () => closeTool(win.id),
              registerUnsavedChecker,
              unregisterUnsavedChecker,
              openTool,
              win
            )}
          </FloatingToolWindow>
        );
      })}

      {/* Minimized Windows Tray */}
      <MinimizedToolTray
        minimizedWindows={minimizedWindows}
        onRestore={restoreTool}
      />

      {/* Discard Unsaved Changes Confirmation Modal */}
      {confirmCloseModal.isOpen && (
        <div
          data-modal-dialog="true"
          className="fixed inset-0 z-[999999] flex items-center justify-center p-4 bg-[var(--theme-overlay)] backdrop-blur-sm animate-in fade-in duration-150"
        >
          <div className="w-full max-w-md bg-[var(--theme-modal)] border-2 border-amber-500/80 rounded-2xl p-6 shadow-2xl text-[var(--theme-text)]">
            <h3 className="text-base font-bold text-amber-500 font-mono flex items-center gap-2">
              <span className="text-lg">⚠️</span>{' '}
              {closingWindow?.toolId === PAGING_PLACARD_TOOL_ID
                ? 'Discard Unsaved Placard?'
                : `Discard Unsaved Changes in ${closingWindow?.title || 'Tool'}?`}
            </h3>
            <p className="text-xs sm:text-sm text-[var(--theme-text-secondary)] mt-2 font-sans leading-relaxed">
              {closingWindow?.toolId === PAGING_PLACARD_TOOL_ID
                ? 'You have entered placard data that has not been printed. Closing will clear this active form. Are you sure you want to discard your changes?'
                : `You have unsaved edits in ${closingWindow?.title || 'this workspace tool'}. Closing now will discard unsaved changes in this window. Are you sure you want to continue?`}
            </p>
            <div className="flex items-center justify-end gap-3 mt-6">
              <button
                type="button"
                onClick={() => setConfirmCloseModal({ isOpen: false, windowId: '', onConfirm: () => {} })}
                className="px-4 py-2 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[var(--theme-text)] text-xs font-mono font-bold transition-colors cursor-pointer"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={confirmCloseModal.onConfirm}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-[var(--theme-on-accent)] text-xs font-mono font-bold transition-colors shadow-lg shadow-rose-600/30 cursor-pointer"
              >
                Discard & Close
              </button>
            </div>
          </div>
        </div>
      )}
    </FloatingWindowManagerContext.Provider>
  );
};
