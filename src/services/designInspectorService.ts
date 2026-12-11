/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  DesignComponentOverride,
  DesignComponentTarget,
  DesignLayerNode,
  DesignStudioTheme,
  SelectedDesignElementInfo,
} from '../types/designStudio';
import { getShadowCssValue, rgbToHex } from './designStudioService';

const GENERIC_WORDS = new Set(['div', 'span', 'container', 'component', 'element', 'box', 'wrapper', 'region']);

export function getTypeBadgePrefix(type: DesignComponentTarget): string {
  switch (type) {
    case 'Card':
      return '📦 Card Selected';
    case 'Button':
      return '🔘 Button Selected';
    case 'Table':
      return '📊 Table Selected';
    case 'Badge':
      return '🏷 Badge Selected';
    case 'Panel':
    default:
      return '📋 Panel Selected';
  }
}

export function cssColorToHex(cssColor: string, fallback = '#FFFFFF'): string {
  const val = (cssColor || '').trim();
  if (!val || val === 'transparent' || val === 'rgba(0, 0, 0, 0)') {
    return fallback;
  }
  if (val.startsWith('#')) {
    return val.toUpperCase();
  }
  const match = val.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (match) {
    return rgbToHex(Number(match[1]), Number(match[2]), Number(match[3]));
  }
  return fallback;
}

function sanitizeFriendlyName(raw: string | null | undefined, fallback: string): string {
  const cleaned = (raw || '')
    .replace(/\s+/g, ' ')
    .replace(/[^\w\s\-/&.:()]/g, '')
    .trim();
  if (!cleaned) return fallback;
  const lower = cleaned.toLowerCase();
  if (GENERIC_WORDS.has(lower)) return fallback;
  return cleaned.length > 36 ? `${cleaned.slice(0, 34).trim()}…` : cleaned;
}

function slugifyId(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'dxb-element'
  );
}

/**
 * Finds the nearest meaningful inspectable UI component for any mouse target,
 * never returning generic "div" / "container" / "component".
 */
export function findInspectableElement(rawTarget: HTMLElement | null): HTMLElement | null {
  if (!rawTarget) return null;
  if (rawTarget.closest('[data-design-studio]') || rawTarget.closest('.placard-print-sheet')) {
    return null;
  }

  // Prefer closest explicit interactive/structural element
  const match = rawTarget.closest(
    'button, [role="button"], table, [data-design-id], header, section, article, span[class*="rounded-full"], [class*="rounded-2xl"], [class*="rounded-xl"]'
  ) as HTMLElement | null;

  if (!match || match.closest('[data-design-studio]') || match.closest('.placard-print-sheet')) {
    return null;
  }

  // Avoid selecting root #root or full-page wrapper
  if (match.id === 'root' || match.tagName === 'BODY' || match.tagName === 'HTML') {
    return null;
  }

  return match;
}

export function detectComponentType(el: HTMLElement): DesignComponentTarget {
  const explicitType = el.getAttribute('data-design-type');
  if (
    explicitType === 'Card' ||
    explicitType === 'Button' ||
    explicitType === 'Table' ||
    explicitType === 'Panel' ||
    explicitType === 'Badge'
  ) {
    return explicitType;
  }

  if (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button') return 'Button';
  if (el.tagName === 'TABLE' || el.closest('table') === el) return 'Table';

  const classStr = String(el.className || '');
  if (
    el.tagName === 'SPAN' ||
    (classStr.includes('rounded-full') && (el.textContent || '').trim().length < 40)
  ) {
    return 'Badge';
  }

  if (el.tagName === 'HEADER' || el.tagName === 'SECTION' || el.getAttribute('role') === 'region') {
    return 'Panel';
  }

  if (classStr.includes('min-h-[')) {
    return 'Panel';
  }

  return 'Card';
}

function deriveFriendlyName(el: HTMLElement, type: DesignComponentTarget): string {
  const explicitName = el.getAttribute('data-design-name');
  if (explicitName && !GENERIC_WORDS.has(explicitName.toLowerCase())) {
    return explicitName;
  }

  const ariaLabel = el.getAttribute('aria-label') || el.getAttribute('title');
  if (ariaLabel && !GENERIC_WORDS.has(ariaLabel.toLowerCase())) {
    return sanitizeFriendlyName(ariaLabel, `${type} Item`);
  }

  if (type === 'Button' || type === 'Badge') {
    const txt = sanitizeFriendlyName(el.textContent, '');
    if (txt) {
      return type === 'Button' && !txt.toLowerCase().includes('button')
        ? txt
        : txt;
    }
  }

  if (type === 'Table') {
    const parentCard = el.closest('[data-design-name]');
    const parentName = parentCard?.getAttribute('data-design-name');
    if (parentName) return `${parentName} Table`;
    return 'Flight Data Table';
  }

  const heading = el.querySelector('h1, h2, h3, h4');
  if (heading?.textContent) {
    const headingName = sanitizeFriendlyName(heading.textContent, '');
    if (headingName) return headingName;
  }

  const textSnippet = sanitizeFriendlyName(el.textContent, '');
  if (textSnippet) {
    if (type === 'Card') return `${textSnippet} Card`;
    if (type === 'Panel') return `${textSnippet} Panel`;
    return textSnippet;
  }

  const fallbackMap: Record<DesignComponentTarget, string> = {
    Button: 'Action Button',
    Table: 'Operations Table',
    Badge: 'Status Badge',
    Panel: 'Operations Panel',
    Card: 'Operations Card',
  };
  return fallbackMap[type] || 'Operations Card';
}

function buildBreadcrumb(el: HTMLElement, friendlyName: string): string[] {
  const explicitPath = el.getAttribute('data-design-path');
  if (explicitPath) {
    return explicitPath.split('→').map((s) => s.trim()).filter(Boolean);
  }

  const parts: string[] = ['DXB OPS'];
  const ancestors: HTMLElement[] = [];
  let cursor: HTMLElement | null = el.parentElement;

  while (cursor && cursor.id !== 'root') {
    if (cursor.hasAttribute('data-design-name')) {
      ancestors.unshift(cursor);
    }
    cursor = cursor.parentElement;
  }

  for (const anc of ancestors) {
    const ancPath = anc.getAttribute('data-design-path');
    if (ancPath) {
      const segs = ancPath.split('→').map((s) => s.trim()).filter(Boolean);
      segs.forEach((seg) => {
        if (!parts.includes(seg)) parts.push(seg);
      });
    } else {
      const ancName = anc.getAttribute('data-design-name');
      if (ancName && !parts.includes(ancName)) parts.push(ancName);
    }
  }

  if (!parts.includes(friendlyName)) {
    parts.push(friendlyName);
  }

  return parts;
}

export function getOrAssignElementId(el: HTMLElement, name: string, type: DesignComponentTarget, breadcrumb: string[]): string {
  const existingExplicit = el.getAttribute('data-design-id') || el.getAttribute('data-design-node-id');
  if (existingExplicit) {
    el.setAttribute('data-design-node-id', existingExplicit);
    return existingExplicit;
  }

  const parentId = el.closest('[data-design-id]')?.getAttribute('data-design-id') || 'workspace';
  const baseSlug = slugifyId(`${parentId}-${type}-${name}`);
  const id = baseSlug;
  el.setAttribute('data-design-node-id', id);
  return id;
}

export function inspectDesignElement(el: HTMLElement): SelectedDesignElementInfo {
  const type = detectComponentType(el);
  const name = deriveFriendlyName(el, type);
  const breadcrumb = buildBreadcrumb(el, name);
  const elementId = getOrAssignElementId(el, name, type, breadcrumb);

  const computed = typeof window !== 'undefined' ? window.getComputedStyle(el) : null;
  const bg = computed ? cssColorToHex(computed.backgroundColor, '#FFFFFF') : '#FFFFFF';
  const text = computed ? cssColorToHex(computed.color, '#0F172A') : '#0F172A';
  const borderColor = computed ? cssColorToHex(computed.borderTopColor, '#CBD5E1') : '#CBD5E1';
  const borderWidth = computed ? Math.round(parseFloat(computed.borderTopWidth) || 0) : 1;
  const radius = computed ? Math.round(parseFloat(computed.borderTopLeftRadius) || 0) : 8;
  const padding = computed ? computed.padding : '8px';
  const margin = computed ? computed.margin : '0px';
  const shadow = computed && computed.boxShadow !== 'none' ? computed.boxShadow : 'none';
  const fontFamily = computed
    ? computed.fontFamily.split(',')[0].replace(/['"]/g, '').trim()
    : 'Space Grotesk';
  const rect = el.getBoundingClientRect();

  return {
    elementId,
    name,
    type,
    breadcrumb,
    currentStyles: {
      background: bg,
      text,
      borderColor,
      borderWidth,
      radius,
      padding,
      margin,
      shadow,
      fontFamily,
      width: `${Math.round(rect.width)}px`,
      height: `${Math.round(rect.height)}px`,
    },
  };
}

/**
 * Discovers live visible DXB OPS layers for the Figma-style Layers Panel.
 */
export function discoverDesignLayers(): DesignLayerNode[] {
  if (typeof document === 'undefined') return [];

  const nodes: DesignLayerNode[] = [];
  const rootEls = Array.from(document.querySelectorAll<HTMLElement>('[data-design-id]')).filter(
    (el) => !el.closest('[data-design-studio]') && !el.closest('.placard-print-sheet')
  );

  const mapById = new Map<string, DesignLayerNode>();
  const childIds = new Set<string>();

  for (const el of rootEls) {
    const id = el.getAttribute('data-design-id')!;
    const type = detectComponentType(el);
    const name = el.getAttribute('data-design-name') || deriveFriendlyName(el, type);
    const breadcrumb = buildBreadcrumb(el, name);
    el.setAttribute('data-design-node-id', id);

    mapById.set(id, {
      id,
      name,
      type,
      breadcrumb,
      children: [],
    });
  }

  for (const el of rootEls) {
    const id = el.getAttribute('data-design-id')!;
    const node = mapById.get(id)!;
    const parentEl = el.parentElement?.closest<HTMLElement>('[data-design-id]');
    if (parentEl) {
      const parentId = parentEl.getAttribute('data-design-id')!;
      const parentNode = mapById.get(parentId);
      if (parentNode && parentId !== id) {
        parentNode.children = parentNode.children || [];
        parentNode.children.push(node);
        childIds.add(id);
      }
    }
  }

  for (const [id, node] of mapById.entries()) {
    if (!childIds.has(id)) {
      nodes.push(node);
    }
  }

  // Also include open floating tools if mounted and not already registered via data-design-id
  const floatingWindows = Array.from(
    document.querySelectorAll<HTMLElement>('[data-floating-tool-window="true"]')
  );
  floatingWindows.forEach((win, idx) => {
    const existingId = win.getAttribute('data-design-id');
    if (existingId && mapById.has(existingId)) {
      return;
    }
    const title =
      sanitizeFriendlyName(win.getAttribute('data-tool-title') || win.querySelector('h2,h3')?.textContent, `Floating Tool ${idx + 1}`);
    const id = `floating-tool-${slugifyId(title)}`;
    win.setAttribute('data-design-node-id', id);
    nodes.push({
      id,
      name: title,
      type: 'Panel',
      breadcrumb: ['DXB OPS', 'Floating Tools', title],
    });
  });

  return nodes;
}

export function findElementByDesignId(elementId: string): HTMLElement | null {
  if (typeof document === 'undefined' || !elementId) return null;
  return (
    document.querySelector<HTMLElement>(`[data-design-node-id="${CSS.escape(elementId)}"]`) ||
    document.querySelector<HTMLElement>(`[data-design-id="${CSS.escape(elementId)}"]`)
  );
}

export function buildAllOverridesCss(
  theme: DesignStudioTheme,
  liveDraftElementId?: string | null,
  liveDraftOverride?: DesignComponentOverride | null
): string {
  const isDark = theme.mode === 'dark';
  const rules: string[] = [];

  const formatProps = (ov: DesignComponentOverride): string => {
    const props: string[] = [];
    if (ov.background) props.push(`background-color: ${ov.background} !important; background-image: none !important;`);
    if (ov.text) props.push(`color: ${ov.text} !important;`);
    if (ov.border) props.push(`border-color: ${ov.border} !important;`);
    if (ov.borderWidth !== undefined) props.push(`border-width: ${ov.borderWidth}px !important; border-style: solid !important;`);
    if (ov.radius !== undefined) props.push(`border-radius: ${ov.radius}px !important;`);
    if (ov.padding) props.push(`padding: ${ov.padding} !important;`);
    if (ov.margin) props.push(`margin: ${ov.margin} !important;`);
    if (ov.shadow) props.push(`box-shadow: ${getShadowCssValue(ov.shadow, isDark)} !important;`);
    if (ov.fontFamily) props.push(`font-family: '${ov.fontFamily}', system-ui, sans-serif !important;`);
    if (ov.width && ov.width !== 'auto') props.push(`width: ${ov.width} !important;`);
    if (ov.height && ov.height !== 'auto') props.push(`height: ${ov.height} !important;`);
    return props.join(' ');
  };

  // Type-level overrides
  const typeOverrides = theme.componentOverrides || {};
  if (typeOverrides.Card) {
    const css = formatProps(typeOverrides.Card);
    if (css) {
      rules.push(
        `[class*="rounded-xl"]:not(button):not([data-design-studio]):not([data-design-studio] *):not(.placard-print-sheet):not(.placard-print-sheet *), [class*="rounded-2xl"]:not(button):not([data-design-studio]):not([data-design-studio] *):not(.placard-print-sheet):not(.placard-print-sheet *) { ${css} }`
      );
    }
  }
  if (typeOverrides.Button) {
    const css = formatProps(typeOverrides.Button);
    if (css) {
      rules.push(`button:not([data-design-studio] *):not(.placard-print-sheet *) { ${css} }`);
    }
  }
  if (typeOverrides.Table) {
    const css = formatProps(typeOverrides.Table);
    if (css) {
      rules.push(
        `table:not([data-design-studio] *):not(.placard-print-sheet *), table th:not([data-design-studio] *), table td:not([data-design-studio] *) { ${css} }`
      );
    }
  }
  if (typeOverrides.Panel) {
    const css = formatProps(typeOverrides.Panel);
    if (css) {
      rules.push(
        `section:not([data-design-studio] *):not(.placard-print-sheet *), header:not([data-design-studio] *):not(.placard-print-sheet *) { ${css} }`
      );
    }
  }
  if (typeOverrides.Badge) {
    const css = formatProps(typeOverrides.Badge);
    if (css) {
      rules.push(`span[class*="rounded-full"]:not([data-design-studio] *):not(.placard-print-sheet *) { ${css} }`);
    }
  }

  // Element-specific overrides (merged with live draft if editing that element)
  const mergedElements: Record<string, DesignComponentOverride> = {
    ...(theme.elementOverrides || {}),
  };
  if (liveDraftElementId && liveDraftOverride) {
    mergedElements[liveDraftElementId] = liveDraftOverride;
  }

  Object.entries(mergedElements).forEach(([elId, ov]) => {
    if (!ov) return;
    const css = formatProps(ov);
    if (css) {
      const safeId = elId.replace(/"/g, '\\"');
      rules.push(
        `[data-design-node-id="${safeId}"]:not([data-design-studio]):not([data-design-studio] *):not(.placard-print-sheet), [data-design-id="${safeId}"]:not([data-design-studio]):not([data-design-studio] *):not(.placard-print-sheet) { ${css} }`
      );
    }
  });

  return rules.join('\n');
}
