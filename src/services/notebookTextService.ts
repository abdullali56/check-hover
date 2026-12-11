/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface TextNoteItem {
  id: string;
  filename: string;
  content: string;
  updatedAt: number;
}

export interface NotebookTextStorage {
  activeNoteId: string | null;
  notes: TextNoteItem[];
  useMonospace: boolean;
  fontSize: 'sm' | 'md' | 'lg';
  wordWrap: boolean;
  showLineNumbers?: boolean;
}

export const NOTEBOOK_STORAGE_KEY = 'dxb_notebook_text_state_v1';

export function getCurrentGstStamp(): string {
  const now = new Date();
  const d = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);
  return `[${d.toUpperCase()} GST]`;
}

export function createDefaultNotebookState(): NotebookTextStorage {
  const now = Date.now();
  return {
    activeNoteId: 'note-handover',
    useMonospace: true,
    fontSize: 'md',
    wordWrap: true,
    showLineNumbers: true,
    notes: [
      {
        id: 'note-handover',
        filename: 'shift-handover.txt',
        updatedAt: now,
        content: [
          'DXB AOCC SHIFT HANDOVER LOG',
          '========================================',
          'ACTIVE PRIORITIES:',
          '- Monitor Terminal 3 Concourse A/B tight connections',
          '- Verify remote stand bussing waves',
          '- Cross-check EK & FZ gate changes on Action Plan',
          '',
          'NOTES:',
          '',
        ].join('\n'),
      },
      {
        id: 'note-gates',
        filename: 'gate-notes.txt',
        updatedAt: now,
        content: [
          'TERMINAL 3 GATE & STAND QUICK NOTES',
          '----------------------------------------',
          'ALPHA: A1 - A24',
          'JULIET: B1 - B32',
          'CHARLIE: C1 - C50',
          'REMOTE: F / E / D Apron Stands',
          '',
        ].join('\n'),
      },
    ],
  };
}

export function loadNotebookStorage(): NotebookTextStorage {
  try {
    if (typeof localStorage === 'undefined') {
      return createDefaultNotebookState();
    }
    const saved = localStorage.getItem(NOTEBOOK_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && Array.isArray(parsed.notes)) {
        return {
          activeNoteId:
            parsed.activeNoteId !== undefined
              ? parsed.activeNoteId
              : parsed.notes[0]?.id ?? null,
          notes: parsed.notes,
          useMonospace: Boolean(parsed.useMonospace ?? true),
          fontSize: parsed.fontSize || 'md',
          wordWrap: parsed.wordWrap !== undefined ? Boolean(parsed.wordWrap) : true,
          showLineNumbers:
            parsed.showLineNumbers !== undefined ? Boolean(parsed.showLineNumbers) : true,
        };
      }
    }
  } catch {
    // Fallback cleanly to default plain-text documents
  }
  return createDefaultNotebookState();
}

export function saveNotebookStorage(storage: NotebookTextStorage): {
  ok: boolean;
  error?: string;
} {
  try {
    if (typeof localStorage === 'undefined') {
      return { ok: true };
    }
    localStorage.setItem(NOTEBOOK_STORAGE_KEY, JSON.stringify(storage));
    return { ok: true };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Unable to persist plain-text document in localStorage',
    };
  }
}

export function computeCursorLineCol(
  text: string,
  selectionStart: number
): { line: number; col: number } {
  const safeOffset = Math.max(0, Math.min(text.length, selectionStart));
  const before = text.slice(0, safeOffset);
  const lines = before.split(/\r?\n/);
  return {
    line: lines.length,
    col: (lines[lines.length - 1]?.length ?? 0) + 1,
  };
}

export function computeTextStats(text: string): {
  lines: number;
  words: number;
  chars: number;
} {
  const lines = text.length === 0 ? 1 : text.split(/\r?\n/).length;
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const chars = text.length;
  return { lines, words, chars };
}

export function findTextOccurrences(
  text: string,
  term: string,
  caseSensitive = false
): number[] {
  if (!term) return [];
  const haystack = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? term : term.toLowerCase();
  const offsets: number[] = [];
  let idx = 0;
  while (idx <= haystack.length) {
    const found = haystack.indexOf(needle, idx);
    if (found === -1) break;
    offsets.push(found);
    idx = found + Math.max(1, needle.length);
  }
  return offsets;
}

export function replaceAllOccurrences(
  text: string,
  term: string,
  replacement: string,
  caseSensitive = false
): { text: string; count: number } {
  if (!term) return { text, count: 0 };
  const offsets = findTextOccurrences(text, term, caseSensitive);
  if (offsets.length === 0) return { text, count: 0 };
  let out = '';
  let last = 0;
  for (const pos of offsets) {
    out += text.slice(last, pos) + replacement;
    last = pos + term.length;
  }
  out += text.slice(last);
  return { text: out, count: offsets.length };
}

export function insertTextAtRange(
  text: string,
  start: number,
  end: number,
  insertStr: string
): { text: string; cursor: number } {
  const s = Math.max(0, Math.min(text.length, start));
  const e = Math.max(s, Math.min(text.length, end));
  const next = text.slice(0, s) + insertStr + text.slice(e);
  return { text: next, cursor: s + insertStr.length };
}

const ALLOWED_TEXT_EXTS = ['.txt', '.log', '.md', '.csv', '.tsv', '.json'];

export function validateTextImportContent(
  filename: string,
  content: string
): { valid: boolean; error?: string } {
  const lower = filename.toLowerCase();
  const hasSupportedExt = ALLOWED_TEXT_EXTS.some((ext) => lower.endsWith(ext));
  if (!hasSupportedExt && lower.includes('.')) {
    return {
      valid: false,
      error: `File Format Not Supported (${filename}). Supported: .txt, .log, .md, .csv, .tsv`,
    };
  }
  // Reject binary payloads containing NUL bytes
  if (content.includes('\u0000')) {
    return {
      valid: false,
      error: `Text File Could Not Be Opened: "${filename}" contains binary data.`,
    };
  }
  return { valid: true };
}
