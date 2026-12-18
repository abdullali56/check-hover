/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { FloatingWindowState } from '../../types/placard';
import { WorkspaceSettingsService } from '../../services/WorkspaceSettingsService';
import { FloatingWindowTitleBar } from './FloatingWindowTitleBar';
import { ResizeHandle, ResizeDirection } from './ResizeHandle';
import { useDXBTheme } from '../../utils/themeSystem';

interface FloatingToolWindowProps {
  windowState: FloatingWindowState;
  minWidth?: number;
  minHeight?: number;
  isTopWindow?: boolean;
  onUpdateState: (updates: Partial<FloatingWindowState>) => void;
  onClose: () => void;
  onFocus: () => void;
  children: React.ReactNode;
}

export const FloatingToolWindow: React.FC<FloatingToolWindowProps> = ({
  windowState,
  minWidth = 620,
  minHeight = 480,
  isTopWindow = true,
  onUpdateState,
  onClose,
  onFocus,
  children,
}) => {
  useDXBTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Dragging state
  const isDraggingRef = useRef<boolean>(false);
  const dragStartPosRef = useRef<{ mouseX: number; mouseY: number; initialX: number; initialY: number }>({
    mouseX: 0,
    mouseY: 0,
    initialX: 0,
    initialY: 0,
  });

  // Resizing state
  const isResizingRef = useRef<boolean>(false);
  const resizeDirectionRef = useRef<ResizeDirection | null>(null);
  const resizeStartBoundsRef = useRef<{ mouseX: number; mouseY: number; x: number; y: number; width: number; height: number }>({
    mouseX: 0,
    mouseY: 0,
    x: 0,
    y: 0,
    width: 0,
    height: 0,
  });

  // Screen size detection for responsive modes
  const [screenType, setScreenType] = useState<'desktop' | 'tablet-landscape' | 'tablet-portrait' | 'mobile'>('desktop');

  const updateScreenType = useCallback(() => {
    if (typeof window === 'undefined') return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w < 640) {
      setScreenType('mobile');
    } else if (w < 1024 && h > w) {
      setScreenType('tablet-portrait');
    } else if (w < 1280) {
      setScreenType('tablet-landscape');
    } else {
      setScreenType('desktop');
    }
  }, []);

  useEffect(() => {
    updateScreenType();
    window.addEventListener('resize', updateScreenType);
    return () => window.removeEventListener('resize', updateScreenType);
  }, [updateScreenType]);

  // Handle Dragging
  const handleDragStart = (e: React.MouseEvent | React.TouchEvent) => {
    if (windowState.isMaximized || screenType === 'mobile') return;
    onFocus();

    isDraggingRef.current = true;
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;

    const currentXPos = windowState.x;
    const currentYPos = windowState.y;

    dragStartPosRef.current = {
      mouseX: clientX,
      mouseY: clientY,
      initialX: currentXPos,
      initialY: currentYPos,
      currentX: currentXPos,
      currentY: currentYPos,
    } as any;

    const handlePointerMove = (moveEvent: MouseEvent | TouchEvent) => {
      if (!isDraggingRef.current || !containerRef.current) return;
      const currentX = 'touches' in moveEvent ? moveEvent.touches[0].clientX : moveEvent.clientX;
      const currentY = 'touches' in moveEvent ? moveEvent.touches[0].clientY : moveEvent.clientY;

      const deltaX = currentX - dragStartPosRef.current.mouseX;
      const deltaY = currentY - dragStartPosRef.current.mouseY;

      const rawX = dragStartPosRef.current.initialX + deltaX;
      const rawY = dragStartPosRef.current.initialY + deltaY;

      // Clamping to visible viewport
      const maxX = Math.max(0, window.innerWidth - windowState.width);
      const maxY = Math.max(0, window.innerHeight - 60);

      const clampedX = Math.max(10, Math.min(rawX, maxX - 10));
      const clampedY = Math.max(10, Math.min(rawY, maxY));

      (dragStartPosRef.current as any).currentX = clampedX;
      (dragStartPosRef.current as any).currentY = clampedY;

      // Update DOM directly for zero-latency 60fps smooth dragging
      containerRef.current.style.left = `${clampedX}px`;
      containerRef.current.style.top = `${clampedY}px`;
    };

    const handlePointerUp = () => {
      if (!isDraggingRef.current) return;
      isDraggingRef.current = false;
      window.removeEventListener('mousemove', handlePointerMove);
      window.removeEventListener('mouseup', handlePointerUp);
      window.removeEventListener('touchmove', handlePointerMove);
      window.removeEventListener('touchend', handlePointerUp);

      const finalX = (dragStartPosRef.current as any).currentX;
      const finalY = (dragStartPosRef.current as any).currentY;

      if (finalX !== undefined && finalY !== undefined) {
        onUpdateState({ x: finalX, y: finalY });
      }
    };

    window.addEventListener('mousemove', handlePointerMove);
    window.addEventListener('mouseup', handlePointerUp);
    window.addEventListener('touchmove', handlePointerMove, { passive: false });
    window.addEventListener('touchend', handlePointerUp);
  };

  // Handle Resizing
  const handleResizeStart = (direction: ResizeDirection, e: React.MouseEvent | React.TouchEvent) => {
    if (windowState.isMaximized || screenType === 'mobile') return;
    onFocus();

    isResizingRef.current = true;
    resizeDirectionRef.current = direction;

    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;

    resizeStartBoundsRef.current = {
      mouseX: clientX,
      mouseY: clientY,
      x: windowState.x,
      y: windowState.y,
      width: windowState.width,
      height: windowState.height,
      finalX: windowState.x,
      finalY: windowState.y,
      finalWidth: windowState.width,
      finalHeight: windowState.height,
    } as any;

    const handleResizeMove = (moveEvent: MouseEvent | TouchEvent) => {
      if (!isResizingRef.current || !resizeDirectionRef.current || !containerRef.current) return;
      const curX = 'touches' in moveEvent ? moveEvent.touches[0].clientX : moveEvent.clientX;
      const curY = 'touches' in moveEvent ? moveEvent.touches[0].clientY : moveEvent.clientY;

      const deltaX = curX - resizeStartBoundsRef.current.mouseX;
      const deltaY = curY - resizeStartBoundsRef.current.mouseY;

      let newX = resizeStartBoundsRef.current.x;
      let newY = resizeStartBoundsRef.current.y;
      let newWidth = resizeStartBoundsRef.current.width;
      let newHeight = resizeStartBoundsRef.current.height;

      const dir = resizeDirectionRef.current;

      if (dir.includes('e')) {
        newWidth = Math.max(minWidth, resizeStartBoundsRef.current.width + deltaX);
      } else if (dir.includes('w')) {
        const potentialWidth = resizeStartBoundsRef.current.width - deltaX;
        if (potentialWidth >= minWidth) {
          newWidth = potentialWidth;
          newX = resizeStartBoundsRef.current.x + deltaX;
        }
      }

      if (dir.includes('s')) {
        newHeight = Math.max(minHeight, resizeStartBoundsRef.current.height + deltaY);
      } else if (dir.includes('n')) {
        const potentialHeight = resizeStartBoundsRef.current.height - deltaY;
        if (potentialHeight >= minHeight) {
          newHeight = potentialHeight;
          newY = resizeStartBoundsRef.current.y + deltaY;
        }
      }

      const maxW = window.innerWidth - newX;
      const maxH = window.innerHeight - newY;
      newWidth = Math.min(newWidth, maxW);
      newHeight = Math.min(newHeight, maxH);

      const finalX = Math.max(0, newX);
      const finalY = Math.max(0, newY);
      const finalW = Math.max(minWidth, newWidth);
      const finalH = Math.max(minHeight, newHeight);

      (resizeStartBoundsRef.current as any).finalX = finalX;
      (resizeStartBoundsRef.current as any).finalY = finalY;
      (resizeStartBoundsRef.current as any).finalWidth = finalW;
      (resizeStartBoundsRef.current as any).finalHeight = finalH;

      containerRef.current.style.left = `${finalX}px`;
      containerRef.current.style.top = `${finalY}px`;
      containerRef.current.style.width = `${finalW}px`;
      containerRef.current.style.height = `${finalH}px`;
    };

    const handleResizeEnd = () => {
      if (!isResizingRef.current) return;
      isResizingRef.current = false;
      resizeDirectionRef.current = null;
      window.removeEventListener('mousemove', handleResizeMove);
      window.removeEventListener('mouseup', handleResizeEnd);
      window.removeEventListener('touchmove', handleResizeMove);
      window.removeEventListener('touchend', handleResizeEnd);

      const b = resizeStartBoundsRef.current as any;
      if (b.finalWidth !== undefined && b.finalHeight !== undefined) {
        onUpdateState({
          x: b.finalX,
          y: b.finalY,
          width: b.finalWidth,
          height: b.finalHeight,
        });
      }
    };

    window.addEventListener('mousemove', handleResizeMove);
    window.addEventListener('mouseup', handleResizeEnd);
    window.addEventListener('touchmove', handleResizeMove, { passive: false });
    window.addEventListener('touchend', handleResizeEnd);
  };

  // Maximize / Restore Toggle
  const handleToggleMaximize = () => {
    if (windowState.isMaximized) {
      // Restore from maximized
      if (windowState.prevBounds) {
        onUpdateState({
          isMaximized: false,
          x: windowState.prevBounds.x,
          y: windowState.prevBounds.y,
          width: windowState.prevBounds.width,
          height: windowState.prevBounds.height,
        });
      } else {
        onUpdateState({
          isMaximized: false,
          x: 40,
          y: 40,
          width: 900,
          height: 720,
        });
      }
    } else {
      // Save current bounds and maximize
      onUpdateState({
        isMaximized: true,
        prevBounds: {
          x: windowState.x,
          y: windowState.y,
          width: windowState.width,
          height: windowState.height,
        },
      });
    }
  };

  // Keyboard accessibility listeners (only active on non-minimized top window)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (windowState.isMinimized || !isTopWindow) return;

      const targetEl = e.target as HTMLElement | null;
      const activeEl = (typeof document !== 'undefined' ? document.activeElement : null) as HTMLElement | null;
      const isEditingTarget = (el: HTMLElement | null): boolean => {
        if (!el) return false;
        const tag = el.tagName;
        return (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          tag === 'OPTION' ||
          el.isContentEditable ||
          Boolean(el.closest('[data-spreadsheet-editor="true"], [data-modal-dialog="true"]'))
        );
      };

      if (e.key === 'Escape') {
        if (e.defaultPrevented || isEditingTarget(targetEl) || isEditingTarget(activeEl)) {
          return;
        }
        onClose();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 'w' || e.key === 'W')) {
        e.preventDefault();
        onClose();
      } else if (e.altKey && (e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        onUpdateState({ isMinimized: true });
      } else if (e.altKey && e.key === 'Enter' && !isEditingTarget(targetEl)) {
        e.preventDefault();
        handleToggleMaximize();
      } else if (e.altKey && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        onUpdateState({ isPinned: !windowState.isPinned });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isTopWindow,
    windowState.isMinimized,
    windowState.isPinned,
    windowState.isMaximized,
    windowState.x,
    windowState.y,
    windowState.width,
    windowState.height,
    windowState.prevBounds,
    onClose,
    onUpdateState,
  ]);

  // If minimized, keep mounted in DOM with display none to preserve exact form state and prevent unmounting destruction
  const isMinimized = windowState.isMinimized;

  // Strictly hide floating tools from mobile view if configured
  if (screenType === 'mobile' && WorkspaceSettingsService.loadSettings().hideFromMobileView) {
    return null;
  }

  // Calculate positioning and sizing styles based on screen type & state
  const getWindowStyles = (): React.CSSProperties => {
    const baseZIndex = windowState.isPinned ? 9500 + windowState.zIndex : 8000 + windowState.zIndex;

    const displayValue = windowState.isMinimized ? 'none' : 'flex';

    if (screenType === 'mobile') {
      return {
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100dvh',
        zIndex: baseZIndex + 1000,
        borderRadius: 0,
        display: displayValue,
      };
    }

    if (screenType === 'tablet-portrait') {
      return {
        position: 'fixed',
        top: '1rem',
        bottom: '1rem',
        left: '1rem',
        right: '1rem',
        zIndex: baseZIndex,
        display: displayValue,
      };
    }

    if (windowState.isMaximized) {
      return {
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
        zIndex: baseZIndex,
        borderRadius: 0,
        display: displayValue,
      };
    }

    // Default desktop and tablet landscape floating window
    if (screenType === 'tablet-landscape') {
      return {
        position: 'fixed',
        left: `${Math.min(windowState.x, Math.max(12, (typeof window !== 'undefined' ? window.innerWidth : 1024) - Math.min(windowState.width, 960) - 12))}px`,
        top: `${Math.min(windowState.y, 24)}px`,
        width: `${windowState.width}px`,
        maxWidth: 'calc(100vw - 1.5rem)',
        height: `${windowState.height}px`,
        maxHeight: 'calc(100vh - 1.5rem)',
        zIndex: baseZIndex,
        display: windowState.isMinimized ? 'none' : 'flex',
      };
    }

    const safeWidth = Math.max(windowState.width, minWidth);
    const safeHeight = Math.max(windowState.height, minHeight);
    return {
      position: 'fixed',
      left: `${windowState.x}px`,
      top: `${windowState.y}px`,
      width: `${safeWidth}px`,
      height: `${safeHeight}px`,
      zIndex: baseZIndex,
      display: windowState.isMinimized ? 'none' : 'flex',
    };
  };

  const isFloatingDraggable = !windowState.isMaximized && screenType === 'desktop';

  const designToolName =
    windowState.toolId === 'paging_placard'
      ? 'Paging Placard'
      : windowState.toolId === 'action_plan' || windowState.toolId === 'operations_follow_up'
      ? 'Action Plan Table'
      : false
      ? 'ITT Bus Panel'
      : windowState.title;

  const designToolType =
    windowState.toolId === 'action_plan' || windowState.toolId === 'operations_follow_up'
      ? 'Table'
      : 'Panel';

  return (
    <div
      ref={containerRef}
      onMouseDown={onFocus}
      style={getWindowStyles()}
      data-floating-tool-window="true"
      data-tool-title={designToolName}
      data-design-id={`floating-${windowState.toolId}`}
      data-design-name={designToolName}
      data-design-type={designToolType}
      data-design-path={`DXB OPS → Floating Tools → ${designToolName}`}
      className="flex flex-col bg-transparent border-0 sm:border-2 border-[var(--theme-border)] text-[var(--theme-text)] rounded-none sm:rounded-xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 select-text outline-none"
      role="dialog"
      aria-modal={screenType === 'mobile'}
      aria-label={windowState.title}
      tabIndex={-1}
    >
      {/* Title Bar */}
      <FloatingWindowTitleBar
        title={windowState.title}
        isPinned={windowState.isPinned}
        isMaximized={windowState.isMaximized}
        onDragStart={handleDragStart}
        onMinimize={() => onUpdateState({ isMinimized: true })}
        onToggleMaximize={handleToggleMaximize}
        onTogglePin={() => onUpdateState({ isPinned: !windowState.isPinned })}
        onClose={onClose}
      />

      {/* Main Tool Content */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col bg-transparent">
        {children}
      </div>

      {/* Resize Handles (8 directions - only in desktop floating mode) */}
      {isFloatingDraggable && (
        <>
          <ResizeHandle direction="n" onResizeStart={handleResizeStart} />
          <ResizeHandle direction="s" onResizeStart={handleResizeStart} />
          <ResizeHandle direction="e" onResizeStart={handleResizeStart} />
          <ResizeHandle direction="w" onResizeStart={handleResizeStart} />
          <ResizeHandle direction="nw" onResizeStart={handleResizeStart} />
          <ResizeHandle direction="ne" onResizeStart={handleResizeStart} />
          <ResizeHandle direction="sw" onResizeStart={handleResizeStart} />
          <ResizeHandle direction="se" onResizeStart={handleResizeStart} />
        </>
      )}
    </div>
  );
};
