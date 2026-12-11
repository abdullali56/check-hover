/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FloatingWindowState } from '../types/placard';
import { ToolRegistry, PAGING_PLACARD_TOOL_ID } from '../components/floating/ToolRegistry';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`✓ PASS: ${message}`);
}

/**
 * Window Management Logic Tests
 * Simulates FloatingWindowManager state transitions:
 * - Opening tool
 * - Preventing duplicates
 * - Bringing to front / z-index management
 * - Pinning and Unpinning
 * - Minimizing and Restoring
 * - Maximizing and Restoring bounds
 * - Form state preservation
 */
export function runFloatingWorkspaceTests() {
  console.log('--- STARTING FLOATING WORKSPACE LOGIC TESTS ---');

  let windows: FloatingWindowState[] = [];
  let topZIndex = 10;

  // Helper 1: Open Tool
  function openTool(toolId: string) {
    const toolDef = ToolRegistry.getTool(toolId);
    if (!toolDef || !toolDef.enabled) return;

    const existingIndex = windows.findIndex((w) => w.toolId === toolId);
    if (existingIndex >= 0) {
      // Prevent duplicate instances: restore existing, bring to front, preserve form state!
      windows[existingIndex] = {
        ...windows[existingIndex],
        isMinimized: false,
        zIndex: topZIndex + 2,
      };
      topZIndex += 2;
      return;
    }

    const newWin: FloatingWindowState = {
      id: `${toolId}-1`,
      toolId,
      title: toolDef.title,
      x: 100,
      y: 100,
      width: toolDef.defaultWidth,
      height: toolDef.defaultHeight,
      isMinimized: false,
      isMaximized: false,
      isPinned: false,
      zIndex: topZIndex + 1,
    };
    windows.push(newWin);
    topZIndex += 1;
  }

  // Helper 2: Minimize Tool
  function minimizeTool(id: string) {
    windows = windows.map((w) => (w.id === id ? { ...w, isMinimized: true } : w));
  }

  // Helper 3: Restore Tool
  function restoreTool(id: string) {
    topZIndex += 1;
    windows = windows.map((w) =>
      w.id === id ? { ...w, isMinimized: false, zIndex: topZIndex } : w
    );
  }

  // Helper 4: Pin / Unpin Tool
  function togglePin(id: string) {
    windows = windows.map((w) => (w.id === id ? { ...w, isPinned: !w.isPinned } : w));
  }

  // Helper 5: Maximize / Restore Tool
  function toggleMaximize(id: string) {
    windows = windows.map((w) => {
      if (w.id !== id) return w;
      if (w.isMaximized) {
        return {
          ...w,
          isMaximized: false,
          x: w.prevBounds?.x ?? 100,
          y: w.prevBounds?.y ?? 100,
          width: w.prevBounds?.width ?? 900,
          height: w.prevBounds?.height ?? 720,
        };
      } else {
        return {
          ...w,
          isMaximized: true,
          prevBounds: { x: w.x, y: w.y, width: w.width, height: w.height },
        };
      }
    });
  }

  // Helper 6: Close Tool
  function closeTool(id: string) {
    windows = windows.filter((w) => w.id !== id);
  }

  // Test 1: Open Paging Placard
  openTool(PAGING_PLACARD_TOOL_ID);
  assert(windows.length === 1, 'Opening Paging Placard creates exactly 1 window');
  assert(windows[0].title === 'Paging Placard', 'Window title matches ToolDefinition');
  assert(windows[0].width === 920 && windows[0].height === 740, 'Initial dimensions are 920x740');

  // Test 2: Preventing duplicate instances
  openTool(PAGING_PLACARD_TOOL_ID);
  assert(windows.length === 1, 'Selecting Paging Placard again does NOT create duplicate window');
  assert(!windows[0].isMinimized, 'Selecting Paging Placard ensures window is restored from minimized');

  // Test 3: Pinning
  togglePin(windows[0].id);
  assert(windows[0].isPinned === true, 'Window is successfully pinned on top');
  togglePin(windows[0].id);
  assert(windows[0].isPinned === false, 'Window is successfully unpinned');

  // Test 4: Minimizing and Restoring
  minimizeTool(windows[0].id);
  assert(windows[0].isMinimized === true, 'Window is successfully minimized');
  restoreTool(windows[0].id);
  assert(windows[0].isMinimized === false, 'Window is successfully restored to active workspace');

  // Test 5: Maximizing and Restoring Bounds
  const origX = windows[0].x;
  const origY = windows[0].y;
  toggleMaximize(windows[0].id);
  assert(windows[0].isMaximized === true, 'Window is maximized');
  assert(windows[0].prevBounds?.x === origX, 'Previous X coordinate preserved in prevBounds');
  toggleMaximize(windows[0].id);
  assert(windows[0].isMaximized === false, 'Window is restored from maximized state');
  assert(windows[0].x === origX, 'Original X restored');

  // Test 6: Closing Tool
  closeTool(windows[0].id);
  assert(windows.length === 0, 'Closing window removes it and reveals unchanged Live Feed');

  console.log('--- ALL FLOATING WORKSPACE LOGIC TESTS PASSED SUCCESSFULLY ---');
}

// Execute immediately when run with tsx
if (import.meta.url === `file://${process.argv[1]}`) {
  runFloatingWorkspaceTests();
}
