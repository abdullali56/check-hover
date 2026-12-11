/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

const MAX_RENDERS_IN_WINDOW = 30;
const RENDER_WINDOW_MS = 250;

export interface RenderSafetyReport {
  component: string;
  action?: string;
  reason: string;
}

/**
 * Emits standardized validation warning when an unsafe render-phase state update
 * or infinite render loop is detected.
 */
export function warnIllegalRenderStateUpdate(report: RenderSafetyReport): void {
  console.warn('Illegal render state update detected', report);
}

/**
 * Pure helper that checks if a render phase is currently active and warns/defers
 * instead of mutating React state mid-render.
 */
export function executeGuardedStateUpdate(
  isRenderingRef: { current: boolean },
  component: string,
  action: string,
  updater: () => void
): boolean {
  if (isRenderingRef.current) {
    warnIllegalRenderStateUpdate({
      component,
      action,
      reason: 'Attempted state/theme update while component render was in progress',
    });
    queueMicrotask(updater);
    return false;
  }
  updater();
  return true;
}

/**
 * Development & runtime protection hook for Design Studio components:
 * 1. Tracks active render phase (true during render, false immediately on commit).
 * 2. Detects rapid consecutive render bursts (infinite loop / max update depth risk).
 * 3. Provides `guardUpdate(action, fn)` so no handler or child callback ever mutates parent state mid-render.
 */
export function useRenderSafetyGuard(componentName: string) {
  const isRenderingRef = useRef<boolean>(false);
  const renderTimestampsRef = useRef<number[]>([]);
  const warnedBurstRef = useRef<boolean>(false);

  // Render body starts
  isRenderingRef.current = true;

  const now = Date.now();
  const recent = renderTimestampsRef.current.filter((t) => now - t < RENDER_WINDOW_MS);
  recent.push(now);
  renderTimestampsRef.current = recent;

  if (recent.length > MAX_RENDERS_IN_WINDOW && !warnedBurstRef.current) {
    warnedBurstRef.current = true;
    warnIllegalRenderStateUpdate({
      component: componentName,
      reason: `Rapid render loop detected (${recent.length} renders in ${RENDER_WINDOW_MS}ms)`,
    });
  } else if (recent.length <= 5) {
    warnedBurstRef.current = false;
  }

  useLayoutEffect(() => {
    isRenderingRef.current = false;
  });

  useEffect(() => {
    isRenderingRef.current = false;
  });

  const guardUpdate = useCallback(
    (action: string, fn: () => void) => {
      return executeGuardedStateUpdate(isRenderingRef, componentName, action, fn);
    },
    [componentName]
  );

  return {
    isRenderingRef,
    guardUpdate,
  };
}
