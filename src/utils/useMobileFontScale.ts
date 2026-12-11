/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect } from 'react';

export type MobileFontScale = 'sm' | 'md' | 'lg';

const STORAGE_KEY = 'dxb_mobile_card_font_scale';

// Read initial value synchronously from localStorage
function getInitialFontScale(): MobileFontScale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'sm' || saved === 'md' || saved === 'lg') {
      return saved;
    }
  } catch {
    // ignore
  }
  return 'md';
}

let currentFontScale: MobileFontScale = getInitialFontScale();
const listeners = new Set<(scale: MobileFontScale) => void>();

export function getMobileFontScale(): MobileFontScale {
  return currentFontScale;
}

export function setMobileFontScale(scale: MobileFontScale): void {
  currentFontScale = scale;
  try {
    localStorage.setItem(STORAGE_KEY, scale);
  } catch {
    // ignore
  }
  listeners.forEach((listener) => listener(currentFontScale));
}

export function useMobileFontScale(): [MobileFontScale, (scale: MobileFontScale) => void] {
  const [scale, setScale] = useState<MobileFontScale>(currentFontScale);

  useEffect(() => {
    const listener = (newScale: MobileFontScale) => setScale(newScale);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  return [scale, setMobileFontScale];
}
