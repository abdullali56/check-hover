/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Automated Theme Compliance Fix Engine
 * Replaces hardcoded dark mode utility classes and hexes with theme-aware variables.
 */
export class ThemeFixEngine {
  static fixContent(content: string): { fixedContent: string; fixCount: number } {
    let fixedContent = content;
    let fixCount = 0;

    const replacements: [RegExp, string][] = [
      [/\bbg-slate-950\b/g, 'bg-[var(--theme-bg)]'],
      [/\bbg-slate-900\b/g, 'bg-[var(--theme-card)]'],
      [/\bbg-slate-800\b/g, 'bg-[var(--theme-card-secondary)]'],
      [/\bbg-black\b/g, 'bg-[var(--theme-bg)]'],
      [/\btext-white\b/g, 'text-[var(--theme-text)]'],
      [/\btext-slate-100\b/g, 'text-[var(--theme-text)]'],
      [/\btext-slate-200\b/g, 'text-[var(--theme-text)]'],
      [/\btext-slate-300\b/g, 'text-[var(--theme-text-secondary)]'],
      [/\btext-slate-400\b/g, 'text-[var(--theme-text-secondary)]'],
      [/\bborder-slate-800\b/g, 'border-[var(--theme-border)]'],
      [/\bborder-slate-700\b/g, 'border-[var(--theme-border)]'],
      [/#050B17/gi, 'var(--theme-bg)'],
      [/#071225/gi, 'var(--theme-surface)'],
      [/#111827/gi, 'var(--theme-card)'],
      [/#1A2A45/gi, 'var(--theme-border)'],
    ];

    replacements.forEach(([regex, replacement]) => {
      const matches = fixedContent.match(regex);
      if (matches) {
        fixCount += matches.length;
        fixedContent = fixedContent.replace(regex, replacement);
      }
    });

    return { fixedContent, fixCount };
  }
}
