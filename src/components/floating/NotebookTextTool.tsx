/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useDXBTheme } from '../../utils/themeSystem';
import {
  computeCursorLineCol,
  computeTextStats,
  findTextOccurrences,
  getCurrentGstStamp,
  insertTextAtRange,
  loadNotebookStorage,
  NotebookTextStorage,
  replaceAllOccurrences,
  saveNotebookStorage,
  TextNoteItem,
  validateTextImportContent,
} from '../../services/notebookTextService';
import {
  FileText,
  Plus,
  Trash2,
  Download,
  Upload,
  Copy,
  Scissors,
  ClipboardPaste,
  Check,
  Search,
  Clock,
  WrapText,
  Type,
  FolderOpen,
  X,
  Edit3,
  Save,
  Undo2,
  Redo2,
  ListOrdered,
  AlertTriangle,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';

interface NotebookTextToolProps {
  onClose?: () => void;
  isFloatingWindow?: boolean;
  windowId?: string;
  registerUnsavedChecker?: (windowId: string, checker: () => boolean) => void;
  unregisterUnsavedChecker?: (windowId: string) => void;
}

type SaveIndicator = 'saved' | 'unsaved' | 'saving' | 'save_failed';

export const NotebookTextTool: React.FC<NotebookTextToolProps> = ({
  windowId,
  registerUnsavedChecker,
  unregisterUnsavedChecker,
}) => {
  useDXBTheme();

  const initialStorage = useMemo(() => loadNotebookStorage(), []);
  const [state, setState] = useState<NotebookTextStorage>(initialStorage);

  // Track last explicitly saved snapshot per document ID for real dirty/saved accuracy
  const [savedSnapshots, setSavedSnapshots] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    initialStorage.notes.forEach((n) => {
      map[n.id] = n.content;
    });
    return map;
  });

  // Undo/Redo history per document ID
  const [undoStacks, setUndoStacks] = useState<Record<string, string[]>>({});
  const [redoStacks, setRedoStacks] = useState<Record<string, string[]>>({});

  const [saveState, setSaveState] = useState<SaveIndicator>('saved');
  const [statusNotice, setStatusNotice] = useState<{ type: 'info' | 'warn' | 'error'; text: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showFindReplace, setShowFindReplace] = useState<boolean>(false);
  const [findTerm, setFindTerm] = useState<string>('');
  const [replaceTerm, setReplaceTerm] = useState<string>('');
  const [findMatchIdx, setFindMatchIdx] = useState<number>(0);
  const [copied, setCopied] = useState<boolean>(false);
  const [showMobileDrawer, setShowMobileDrawer] = useState<boolean>(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>('');
  const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  const [saveAsModalOpen, setSaveAsModalOpen] = useState<boolean>(false);
  const [saveAsDraftName, setSaveAsDraftName] = useState<string>('');
  const [confirmDiscardModal, setConfirmDiscardModal] = useState<{
    title: string;
    message: string;
    onDiscard: () => void;
    onSaveAndProceed?: () => void;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);

  const notify = useCallback((text: string, type: 'info' | 'warn' | 'error' = 'info') => {
    setStatusNotice({ text, type });
  }, []);

  useEffect(() => {
    if (!statusNotice) return;
    const t = setTimeout(() => setStatusNotice(null), 4000);
    return () => clearTimeout(t);
  }, [statusNotice]);

  const activeNote = useMemo(() => {
    if (!state.activeNoteId) return undefined;
    return state.notes.find((n) => n.id === state.activeNoteId);
  }, [state.notes, state.activeNoteId]);

  const isNoteDirty = useCallback(
    (note: TextNoteItem | undefined) => {
      if (!note) return false;
      const savedVal = savedSnapshots[note.id];
      return savedVal === undefined ? note.content.length > 0 : note.content !== savedVal;
    },
    [savedSnapshots]
  );

  const anyNoteDirty = useMemo(
    () => state.notes.some((n) => isNoteDirty(n)),
    [state.notes, isNoteDirty]
  );

  const activeDirty = isNoteDirty(activeNote);

  // Sync save indicator badge
  useEffect(() => {
    if (saveState === 'save_failed' || saveState === 'saving') return;
    setSaveState(activeDirty || anyNoteDirty ? 'unsaved' : 'saved');
  }, [activeDirty, anyNoteDirty, saveState]);

  // Register unsaved-changes guard with FloatingWindowManager
  useEffect(() => {
    if (!windowId || !registerUnsavedChecker) return;
    registerUnsavedChecker(windowId, () => anyNoteDirty || saveState === 'save_failed');
    return () => {
      unregisterUnsavedChecker?.(windowId);
    };
  }, [windowId, registerUnsavedChecker, unregisterUnsavedChecker, anyNoteDirty, saveState]);

  // Persist workspace metadata + explicit saved drafts safely (never failing silently)
  const persistWorkspace = useCallback(
    (nextState: NotebookTextStorage, markActiveSaved = false) => {
      setSaveState('saving');
      const res = saveNotebookStorage(nextState);
      if (!res.ok) {
        setSaveState('save_failed');
        notify(`Save Failed: ${res.error || 'Storage error'}`, 'error');
        return false;
      }
      if (markActiveSaved) {
        const map: Record<string, string> = {};
        nextState.notes.forEach((n) => {
          map[n.id] = n.content;
        });
        setSavedSnapshots(map);
        setSaveState('saved');
      } else {
        setSaveState(nextState.notes.some((n) => n.content !== (savedSnapshots[n.id] ?? '')) ? 'unsaved' : 'saved');
      }
      return true;
    },
    [notify, savedSnapshots]
  );

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return state.notes;
    return state.notes.filter(
      (n) =>
        n.filename.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
    );
  }, [state.notes, searchQuery]);

  const stats = useMemo(
    () => computeTextStats(activeNote?.content || ''),
    [activeNote?.content]
  );

  const findOffsets = useMemo(() => {
    if (!showFindReplace || !findTerm || !activeNote) return [];
    return findTextOccurrences(activeNote.content, findTerm, false);
  }, [activeNote, findTerm, showFindReplace]);

  const syncCursorFromTextarea = useCallback(() => {
    const el = textareaRef.current;
    if (!el || !activeNote) return;
    setCursorPos(computeCursorLineCol(activeNote.content, el.selectionStart || 0));
  }, [activeNote]);

  const applyContentEdit = useCallback(
    (nextContent: string, pushHistory = true) => {
      if (!activeNote) return;
      if (nextContent === activeNote.content) return;

      if (pushHistory) {
        setUndoStacks((prev) => ({
          ...prev,
          [activeNote.id]: [...(prev[activeNote.id] || []).slice(-99), activeNote.content],
        }));
        setRedoStacks((prev) => ({ ...prev, [activeNote.id]: [] }));
      }

      const nextState: NotebookTextStorage = {
        ...state,
        notes: state.notes.map((n) =>
          n.id === activeNote.id ? { ...n, content: nextContent, updatedAt: Date.now() } : n
        ),
      };
      setState(nextState);
      setSaveState('unsaved');
      saveNotebookStorage(nextState);
    },
    [activeNote, state]
  );

  const handleSaveExplicit = useCallback(() => {
    if (!activeNote) return;
    const ok = persistWorkspace(state, true);
    if (ok) {
      notify(`Saved "${activeNote.filename}" to local workspace.`);
    }
  }, [activeNote, notify, persistWorkspace, state]);

  const handleUndo = useCallback(() => {
    if (!activeNote) return;
    const stack = undoStacks[activeNote.id] || [];
    if (stack.length === 0) return;
    const prevText = stack[stack.length - 1];
    setUndoStacks((prev) => ({ ...prev, [activeNote.id]: stack.slice(0, -1) }));
    setRedoStacks((prev) => ({
      ...prev,
      [activeNote.id]: [activeNote.content, ...(prev[activeNote.id] || []).slice(0, 99)],
    }));

    const nextState: NotebookTextStorage = {
      ...state,
      notes: state.notes.map((n) =>
        n.id === activeNote.id ? { ...n, content: prevText, updatedAt: Date.now() } : n
      ),
    };
    setState(nextState);
    saveNotebookStorage(nextState);
  }, [activeNote, state, undoStacks]);

  const handleRedo = useCallback(() => {
    if (!activeNote) return;
    const stack = redoStacks[activeNote.id] || [];
    if (stack.length === 0) return;
    const nextText = stack[0];
    setRedoStacks((prev) => ({ ...prev, [activeNote.id]: stack.slice(1) }));
    setUndoStacks((prev) => ({
      ...prev,
      [activeNote.id]: [...(prev[activeNote.id] || []).slice(-99), activeNote.content],
    }));

    const nextState: NotebookTextStorage = {
      ...state,
      notes: state.notes.map((n) =>
        n.id === activeNote.id ? { ...n, content: nextText, updatedAt: Date.now() } : n
      ),
    };
    setState(nextState);
    saveNotebookStorage(nextState);
  }, [activeNote, redoStacks, state]);

  const createNoteImmediate = useCallback(() => {
    const nextIdx = state.notes.length + 1;
    const id = `note-${Date.now()}`;
    const newNote: TextNoteItem = {
      id,
      filename: `note-${nextIdx}.txt`,
      content: '',
      updatedAt: Date.now(),
    };
    const nextState: NotebookTextStorage = {
      ...state,
      activeNoteId: id,
      notes: [newNote, ...state.notes],
    };
    setState(nextState);
    setSavedSnapshots((prev) => ({ ...prev, [id]: '' }));
    saveNotebookStorage(nextState);
    setShowMobileDrawer(false);
    setCursorPos({ line: 1, col: 1 });
  }, [state]);

  const handleCreateNote = () => {
    createNoteImmediate();
  };

  const deleteNoteImmediate = useCallback(
    (id: string) => {
      const remaining = state.notes.filter((n) => n.id !== id);
      const nextActive =
        state.activeNoteId === id ? remaining[0]?.id ?? null : state.activeNoteId;
      const nextState: NotebookTextStorage = {
        ...state,
        activeNoteId: nextActive,
        notes: remaining,
      };
      setState(nextState);
      setSavedSnapshots((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      saveNotebookStorage(nextState);
    },
    [state]
  );

  const handleDeleteOrCloseNote = (note: TextNoteItem) => {
    if (isNoteDirty(note)) {
      setConfirmDiscardModal({
        title: `Unsaved Changes in ${note.filename}`,
        message: 'This plain-text document has unsaved edits. Save before closing/deleting, or discard changes?',
        onDiscard: () => {
          deleteNoteImmediate(note.id);
          setConfirmDiscardModal(null);
        },
        onSaveAndProceed: () => {
          handleDownloadTxt(note);
          deleteNoteImmediate(note.id);
          setConfirmDiscardModal(null);
        },
      });
      return;
    }
    deleteNoteImmediate(note.id);
  };

  const handleCommitRename = (id: string) => {
    const clean = renameDraft.trim();
    if (clean) {
      const finalName = clean.endsWith('.txt') ? clean : `${clean}.txt`;
      const nextState: NotebookTextStorage = {
        ...state,
        notes: state.notes.map((n) => (n.id === id ? { ...n, filename: finalName } : n)),
      };
      setState(nextState);
      saveNotebookStorage(nextState);
    }
    setRenamingId(null);
  };

  const handleCopySelectionOrAll = async (isCut = false) => {
    if (!activeNote) return;
    const el = textareaRef.current;
    const start = el ? el.selectionStart : 0;
    const end = el ? el.selectionEnd : 0;
    const hasSel = end > start;
    const textToCopy = hasSel ? activeNote.content.slice(start, end) : activeNote.content;

    try {
      if (!navigator.clipboard?.writeText) {
        notify('Clipboard Permission Required: browser clipboard API unavailable.', 'warn');
        return;
      }
      await navigator.clipboard.writeText(textToCopy);
      if (isCut && hasSel) {
        const res = insertTextAtRange(activeNote.content, start, end, '');
        applyContentEdit(res.text);
        setTimeout(() => {
          if (textareaRef.current) {
            textareaRef.current.focus();
            textareaRef.current.setSelectionRange(res.cursor, res.cursor);
          }
        }, 0);
        notify('Cut selected text.');
      } else {
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
        notify(hasSel ? 'Copied selection.' : 'Copied full text document.');
      }
    } catch {
      notify('Clipboard Permission Required to access system clipboard.', 'warn');
    }
  };

  const handlePasteFromClipboard = async () => {
    if (!activeNote) return;
    try {
      if (!navigator.clipboard?.readText) {
        notify('Clipboard Permission Required: press Ctrl+V directly inside the editor.', 'warn');
        return;
      }
      const clip = await navigator.clipboard.readText();
      const el = textareaRef.current;
      const start = el ? el.selectionStart : activeNote.content.length;
      const end = el ? el.selectionEnd : activeNote.content.length;
      const res = insertTextAtRange(activeNote.content, start, end, clip);
      applyContentEdit(res.text);
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          textareaRef.current.setSelectionRange(res.cursor, res.cursor);
          setCursorPos(computeCursorLineCol(res.text, res.cursor));
        }
      }, 0);
      notify('Pasted plain text at cursor.');
    } catch {
      notify('Clipboard Permission Required: allow clipboard read or press Ctrl+V.', 'warn');
    }
  };

  const handleDownloadTxt = (noteOverride?: TextNoteItem) => {
    const target = noteOverride || activeNote;
    if (!target) return;
    const blob = new Blob([target.content], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = target.filename.endsWith('.txt') ? target.filename : `${target.filename}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    notify(`Downloaded "${a.download}".`);
  };

  const handleImportTxt = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const check = validateTextImportContent(file.name, text);
      if (!check.valid) {
        notify(check.error || 'Text File Could Not Be Opened.', 'error');
        return;
      }
      const id = `note-${Date.now()}`;
      const imported: TextNoteItem = {
        id,
        filename: file.name || 'imported.txt',
        content: text,
        updatedAt: Date.now(),
      };
      const nextState: NotebookTextStorage = {
        ...state,
        activeNoteId: id,
        notes: [imported, ...state.notes],
      };
      setState(nextState);
      setSavedSnapshots((prev) => ({ ...prev, [id]: text }));
      saveNotebookStorage(nextState);
      notify(`Opened "${imported.filename}".`);
    } catch (err: any) {
      notify(`Text File Could Not Be Opened: ${err?.message || 'Read error'}`, 'error');
    }
  };

  const jumpToMatch = (idx: number) => {
    if (!activeNote || findOffsets.length === 0) return;
    const safeIdx = ((idx % findOffsets.length) + findOffsets.length) % findOffsets.length;
    setFindMatchIdx(safeIdx);
    const offset = findOffsets[safeIdx];
    const el = textareaRef.current;
    if (el) {
      el.focus();
      el.setSelectionRange(offset, offset + findTerm.length);
      setCursorPos(computeCursorLineCol(activeNote.content, offset));
    }
  };

  const handleReplaceCurrent = () => {
    if (!activeNote || findOffsets.length === 0) return;
    const offset = findOffsets[Math.min(findMatchIdx, findOffsets.length - 1)];
    const res = insertTextAtRange(
      activeNote.content,
      offset,
      offset + findTerm.length,
      replaceTerm
    );
    applyContentEdit(res.text);
    notify('Replaced current match.');
  };

  const handleReplaceAll = () => {
    if (!activeNote || !findTerm) return;
    const { text, count } = replaceAllOccurrences(activeNote.content, findTerm, replaceTerm);
    if (count > 0) {
      applyContentEdit(text);
      notify(`Replaced ${count} occurrence(s).`);
    } else {
      notify('No matches found to replace.', 'warn');
    }
  };

  const handleInsertGst = () => {
    if (!activeNote) return;
    const stamp = `${getCurrentGstStamp()} `;
    const el = textareaRef.current;
    const pos = el ? el.selectionStart : activeNote.content.length;
    const end = el ? el.selectionEnd : activeNote.content.length;
    const prefix = pos > 0 && activeNote.content[pos - 1] !== '\n' && pos === activeNote.content.length ? '\n' : '';
    const res = insertTextAtRange(activeNote.content, pos, end, `${prefix}${stamp}`);
    applyContentEdit(res.text);
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(res.cursor, res.cursor);
      }
    }, 0);
  };

  const fontSizeClass =
    state.fontSize === 'sm' ? 'text-xs' : state.fontSize === 'lg' ? 'text-base' : 'text-sm';

  const lineNumberList = useMemo(() => {
    const count = stats.lines;
    const arr: number[] = [];
    for (let i = 1; i <= count; i++) arr.push(i);
    return arr;
  }, [stats.lines]);

  return (
    <div
      className="flex flex-col h-full w-full bg-[var(--theme-surface)] text-[var(--theme-text)] overflow-hidden"
      onKeyDown={(e) => {
        const mod = e.ctrlKey || e.metaKey;
        if (mod && e.key.toLowerCase() === 's') {
          e.preventDefault();
          e.stopPropagation();
          handleSaveExplicit();
        } else if (mod && e.key.toLowerCase() === 'f') {
          e.preventDefault();
          e.stopPropagation();
          setShowFindReplace(true);
        }
      }}
    >
      {/* Top Toolbar */}
      <div className="px-3 py-2 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] flex items-center justify-between gap-2 overflow-x-auto scrollbar-none shrink-0">
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowMobileDrawer((prev) => !prev)}
            className="sm:hidden p-1.5 rounded-lg bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] text-sky-500 flex items-center gap-1 cursor-pointer min-h-[34px]"
            title="Toggle .txt Notes List"
          >
            <FolderOpen className="w-4 h-4" />
            <span className="text-[11px] font-mono font-bold">{state.notes.length}</span>
          </button>

          <div className="w-7 h-7 rounded-lg bg-sky-500/15 border border-sky-500/40 text-sky-500 flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex items-center gap-2">
            <span className="text-xs font-extrabold font-mono text-[var(--theme-text)]">
              Notebook.text
            </span>
            {activeNote && (
              <span className="text-[10px] font-mono text-sky-500 truncate max-w-[120px] sm:max-w-[180px]">
                /{activeNote.filename}
              </span>
            )}
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border ${
                saveState === 'save_failed'
                  ? 'bg-rose-500/15 text-rose-500 border-rose-500/40'
                  : saveState === 'unsaved'
                  ? 'bg-amber-500/15 text-amber-500 border-amber-500/40'
                  : saveState === 'saving'
                  ? 'bg-sky-500/15 text-sky-500 border-sky-500/40'
                  : 'bg-emerald-500/15 text-emerald-500 border-emerald-500/40'
              }`}
            >
              {saveState === 'save_failed'
                ? 'SAVE FAILED'
                : saveState === 'unsaved'
                ? 'UNSAVED CHANGES'
                : saveState === 'saving'
                ? 'SAVING...'
                : 'SAVED'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleUndo}
            disabled={!activeNote || (undoStacks[activeNote.id]?.length || 0) === 0}
            className="p-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] disabled:opacity-40 cursor-pointer min-h-[34px]"
            title="Undo (Ctrl+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={!activeNote || (redoStacks[activeNote.id]?.length || 0) === 0}
            className="p-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] disabled:opacity-40 cursor-pointer min-h-[34px]"
            title="Redo (Ctrl+Y)"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => handleCopySelectionOrAll(true)}
            disabled={!activeNote}
            className="p-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] disabled:opacity-40 cursor-pointer min-h-[34px]"
            title="Cut selected text (Ctrl+X)"
          >
            <Scissors className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleCopySelectionOrAll(false)}
            disabled={!activeNote}
            className="px-2 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[11px] font-mono font-semibold flex items-center gap-1 disabled:opacity-40 cursor-pointer whitespace-nowrap min-h-[34px]"
            title="Copy selection or whole document"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            <span className="hidden md:inline">{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={handlePasteFromClipboard}
            disabled={!activeNote}
            className="p-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] disabled:opacity-40 cursor-pointer min-h-[34px]"
            title="Paste plain text at cursor"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleInsertGst}
            disabled={!activeNote}
            className="px-2 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-amber-500 text-[11px] font-mono font-bold flex items-center gap-1 disabled:opacity-40 cursor-pointer whitespace-nowrap min-h-[34px]"
            title="Insert current GST timestamp"
          >
            <Clock className="w-3.5 h-3.5" />
            <span>+GST</span>
          </button>

          <button
            type="button"
            onClick={() => setShowFindReplace((prev) => !prev)}
            disabled={!activeNote}
            className={`px-2 py-1.5 rounded-lg border text-[11px] font-mono font-semibold flex items-center gap-1 disabled:opacity-40 cursor-pointer whitespace-nowrap min-h-[34px] ${
              showFindReplace
                ? 'bg-amber-500/20 border-amber-500/50 text-amber-500'
                : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
            }`}
            title="Find & Replace (Ctrl+F)"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Find</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setState((prev) => {
                const next = { ...prev, showLineNumbers: !(prev.showLineNumbers ?? true) };
                saveNotebookStorage(next);
                return next;
              })
            }
            className={`p-1.5 rounded-lg border cursor-pointer min-h-[34px] ${
              state.showLineNumbers ?? true
                ? 'bg-sky-500/15 border-sky-500/40 text-sky-500'
                : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)] text-[var(--theme-text-secondary)]'
            }`}
            title="Toggle Line Numbers"
          >
            <ListOrdered className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() =>
              setState((prev) => {
                const next = { ...prev, useMonospace: !prev.useMonospace };
                saveNotebookStorage(next);
                return next;
              })
            }
            className={`px-2 py-1.5 rounded-lg border text-[11px] font-mono font-bold cursor-pointer min-h-[34px] flex items-center gap-1 ${
              state.useMonospace
                ? 'bg-sky-500/15 border-sky-500/40 text-sky-500'
                : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)] text-[var(--theme-text-secondary)]'
            }`}
            title="Toggle Monospace / Sans font"
          >
            <Type className="w-3.5 h-3.5" />
            <span>{state.useMonospace ? 'Mono' : 'Sans'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setState((prev) => {
                const next = { ...prev, wordWrap: !prev.wordWrap };
                saveNotebookStorage(next);
                return next;
              })
            }
            className={`p-1.5 rounded-lg border cursor-pointer min-h-[34px] min-w-[34px] flex items-center justify-center ${
              state.wordWrap
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500'
                : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)] text-[var(--theme-text-secondary)]'
            }`}
            title="Toggle Word Wrap"
          >
            <WrapText className="w-3.5 h-3.5" />
          </button>

          <div className="flex items-center rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] overflow-hidden">
            {(['sm', 'md', 'lg'] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() =>
                  setState((prev) => {
                    const next = { ...prev, fontSize: sz };
                    saveNotebookStorage(next);
                    return next;
                  })
                }
                className={`px-1.5 py-1 text-[10px] font-mono font-bold uppercase cursor-pointer min-h-[32px] ${
                  state.fontSize === sz
                    ? 'bg-amber-500 text-[var(--theme-on-warning)]'
                    : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                }`}
              >
                {sz}
              </button>
            ))}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.log,.md,.csv,.tsv"
            onChange={handleImportTxt}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-2 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[var(--theme-text)] text-[11px] font-mono flex items-center gap-1 cursor-pointer whitespace-nowrap min-h-[34px]"
            title="Open local .txt file"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Open</span>
          </button>

          <button
            type="button"
            onClick={handleSaveExplicit}
            disabled={!activeNote}
            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-[var(--theme-on-accent)] text-[11px] font-mono font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap min-h-[34px]"
            title="Save Document (Ctrl+S)"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!activeNote) return;
              setSaveAsDraftName(activeNote.filename);
              setSaveAsModalOpen(true);
            }}
            disabled={!activeNote}
            className="px-2 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[11px] font-mono font-semibold disabled:opacity-40 cursor-pointer whitespace-nowrap min-h-[34px]"
            title="Save As new filename or export .txt"
          >
            Save As
          </button>

          <button
            type="button"
            onClick={() => handleDownloadTxt()}
            disabled={!activeNote}
            className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-[var(--theme-on-accent)] text-[11px] font-mono font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap min-h-[34px]"
            title="Download as .txt"
          >
            <Download className="w-3.5 h-3.5" />
            <span>.TXT</span>
          </button>
        </div>
      </div>

      {/* Status Notice Strip */}
      {statusNotice && (
        <div
          className={`px-3 py-1 border-b text-[11px] font-mono flex items-center justify-between shrink-0 ${
            statusNotice.type === 'error'
              ? 'bg-rose-500/15 border-rose-500/40 text-rose-500'
              : statusNotice.type === 'warn'
              ? 'bg-amber-500/15 border-amber-500/40 text-amber-500'
              : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500'
          }`}
        >
          <span>{statusNotice.text}</span>
          <button type="button" onClick={() => setStatusNotice(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Find & Replace Strip */}
      {showFindReplace && (
        <div className="px-3 py-2 bg-[var(--theme-card)] border-b border-[var(--theme-border)] flex flex-wrap items-center gap-2 text-xs font-mono shrink-0">
          <input
            type="text"
            value={findTerm}
            onChange={(e) => {
              setFindTerm(e.target.value);
              setFindMatchIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                jumpToMatch(e.shiftKey ? findMatchIdx - 1 : findMatchIdx + 1);
              }
            }}
            placeholder="Find text..."
            className="px-2.5 py-1 rounded-lg bg-[var(--theme-input)] border border-[var(--theme-border)] text-xs text-[var(--theme-text)] focus:outline-none focus:border-amber-500 flex-1 min-w-[120px]"
          />
          <span className="text-[11px] text-[var(--theme-text-secondary)] tabular-nums">
            {findOffsets.length > 0 ? `${findMatchIdx + 1}/${findOffsets.length}` : '0/0'}
          </span>
          <button
            type="button"
            onClick={() => jumpToMatch(findMatchIdx - 1)}
            disabled={findOffsets.length === 0}
            className="p-1 rounded bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] disabled:opacity-40 cursor-pointer"
            title="Find Previous"
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => jumpToMatch(findMatchIdx + 1)}
            disabled={findOffsets.length === 0}
            className="p-1 rounded bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] disabled:opacity-40 cursor-pointer"
            title="Find Next"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          <input
            type="text"
            value={replaceTerm}
            onChange={(e) => setReplaceTerm(e.target.value)}
            placeholder="Replace with..."
            className="px-2.5 py-1 rounded-lg bg-[var(--theme-input)] border border-[var(--theme-border)] text-xs text-[var(--theme-text)] focus:outline-none focus:border-amber-500 flex-1 min-w-[120px]"
          />
          <button
            type="button"
            onClick={handleReplaceCurrent}
            disabled={findOffsets.length === 0}
            className="px-2.5 py-1 rounded-lg bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] disabled:opacity-40 font-bold cursor-pointer"
          >
            Replace
          </button>
          <button
            type="button"
            onClick={handleReplaceAll}
            disabled={!findTerm}
            className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[var(--theme-on-warning)] font-bold cursor-pointer"
          >
            Replace All
          </button>
          <button
            type="button"
            onClick={() => setShowFindReplace(false)}
            className="p-1 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Split: Sidebar Notes List + Editor */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* Sidebar: Desktop/Tablet persistent, Mobile toggleable drawer */}
        <aside
          className={`${
            showMobileDrawer
              ? 'flex absolute inset-y-0 left-0 z-30 w-64 shadow-2xl'
              : 'hidden sm:flex sm:w-56'
          } flex-col bg-[var(--theme-card)] border-r border-[var(--theme-border)] shrink-0`}
        >
          <div className="p-2 border-b border-[var(--theme-border)] space-y-2">
            <div className="flex items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={handleCreateNote}
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-[var(--theme-on-accent)] text-xs font-mono font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New .txt Note</span>
              </button>
              {showMobileDrawer && (
                <button
                  type="button"
                  onClick={() => setShowMobileDrawer(false)}
                  className="sm:hidden p-1.5 rounded-lg bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-[var(--theme-text-secondary)] absolute left-2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter notes..."
                className="w-full pl-7 pr-2 py-1 rounded-lg bg-[var(--theme-input)] border border-[var(--theme-border)] text-[11px] font-mono text-[var(--theme-text)] focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-1.5 space-y-1 scrollbar-thin">
            {filteredNotes.map((note) => {
              const isActive = note.id === activeNote?.id;
              const noteDirty = isNoteDirty(note);
              return (
                <div
                  key={note.id}
                  className={`p-2 rounded-xl border transition-colors flex flex-col gap-1 ${
                    isActive
                      ? 'bg-sky-500/15 border-sky-500/50 text-[var(--theme-text)]'
                      : 'bg-transparent border-transparent hover:bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    {renamingId === note.id ? (
                      <input
                        type="text"
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onBlur={() => handleCommitRename(note.id)}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') handleCommitRename(note.id);
                          if (e.key === 'Escape') setRenamingId(null);
                        }}
                        autoFocus
                        className="flex-1 min-w-0 px-1.5 py-0.5 rounded bg-[var(--theme-input)] border border-sky-500 text-xs font-mono text-[var(--theme-text)] focus:outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setState((prev) => ({ ...prev, activeNoteId: note.id }));
                          setShowMobileDrawer(false);
                          setCursorPos({ line: 1, col: 1 });
                        }}
                        className="flex-1 min-w-0 text-left flex items-center gap-1.5 cursor-pointer"
                      >
                        <FileText className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-sky-500' : ''}`} />
                        <span className={`text-xs font-mono truncate ${isActive ? 'font-bold text-[var(--theme-text)]' : ''}`}>
                          {note.filename}
                        </span>
                        {noteDirty && (
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" title="Unsaved changes" />
                        )}
                      </button>
                    )}

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(note.id);
                          setRenameDraft(note.filename);
                        }}
                        className="p-1 rounded text-[var(--theme-text-secondary)] hover:text-amber-500 cursor-pointer"
                        title="Rename .txt"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteOrCloseNote(note)}
                        className="p-1 rounded text-[var(--theme-text-secondary)] hover:text-rose-500 cursor-pointer"
                        title="Close / Delete note"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <div className="text-[10px] font-mono text-[var(--theme-text-secondary)] truncate pl-5">
                    {note.content.trim().split(/\r?\n/)[0] || 'Empty note'}
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Plain-Text Editor or Explicit Empty State */}
        <div className="flex-1 flex flex-col min-w-0 bg-[var(--theme-bg)]">
          {!activeNote ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3 font-mono text-xs">
              <FileText className="w-10 h-10 text-sky-500 opacity-70" />
              <div className="font-bold text-sm text-[var(--theme-text)]">No Text Document Open</div>
              <div className="text-[var(--theme-text-secondary)] max-w-sm font-sans">
                Create a new plain-text note or open a local <strong>.txt</strong> / <strong>.log</strong> file. Plain-text documents remain strictly isolated from live operational records.
              </div>
              <div className="flex items-center gap-2 mt-1">
                <button
                  type="button"
                  onClick={handleCreateNote}
                  className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-[var(--theme-on-accent)] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> New .txt Document
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-lg bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] text-[var(--theme-text)] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" /> Open .txt File
                </button>
              </div>
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex overflow-hidden">
              {(state.showLineNumbers ?? true) && (
                <div
                  ref={gutterRef}
                  aria-hidden="true"
                  className={`w-11 py-3 sm:py-4 pr-2 pl-1 bg-[var(--theme-card)] border-r border-[var(--theme-border)] text-right select-none overflow-hidden font-mono text-[var(--theme-text-secondary)] opacity-75 leading-relaxed shrink-0 ${fontSizeClass}`}
                >
                  {lineNumberList.map((ln) => (
                    <div key={ln} className="tabular-nums">
                      {ln}
                    </div>
                  ))}
                </div>
              )}

              <textarea
                ref={textareaRef}
                value={activeNote.content}
                onChange={(e) => {
                  applyContentEdit(e.target.value, true);
                  setCursorPos(computeCursorLineCol(e.target.value, e.target.selectionStart || 0));
                }}
                onScroll={(e) => {
                  if (gutterRef.current) {
                    gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                  }
                }}
                onClick={syncCursorFromTextarea}
                onKeyUp={syncCursorFromTextarea}
                onSelect={syncCursorFromTextarea}
                onKeyDown={(e) => {
                  const mod = e.ctrlKey || e.metaKey;
                  if (e.key === 'Tab') {
                    e.preventDefault();
                    e.stopPropagation();
                    const el = e.currentTarget;
                    const res = insertTextAtRange(
                      activeNote.content,
                      el.selectionStart,
                      el.selectionEnd,
                      '  '
                    );
                    applyContentEdit(res.text);
                    setTimeout(() => {
                      if (textareaRef.current) {
                        textareaRef.current.setSelectionRange(res.cursor, res.cursor);
                        setCursorPos(computeCursorLineCol(res.text, res.cursor));
                      }
                    }, 0);
                  } else if (mod && e.key.toLowerCase() === 'z') {
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.shiftKey) handleRedo();
                    else handleUndo();
                  } else if (mod && e.key.toLowerCase() === 'y') {
                    e.preventDefault();
                    e.stopPropagation();
                    handleRedo();
                  }
                }}
                wrap={state.wordWrap ? 'soft' : 'off'}
                spellCheck={false}
                placeholder="Start typing plain text shift notes (.txt)..."
                className={`flex-1 w-full h-full p-3 sm:p-4 bg-[var(--theme-bg)] text-[var(--theme-text)] focus:outline-none resize-none leading-relaxed ${
                  state.useMonospace ? 'font-mono' : 'font-sans'
                } ${fontSizeClass} ${state.wordWrap ? 'overflow-y-auto' : 'overflow-auto whitespace-pre'}`}
              />
            </div>
          )}

          {/* Status Footer */}
          <div className="px-3 py-1.5 bg-[var(--theme-toolbar)] border-t border-[var(--theme-border)] flex items-center justify-between gap-2 text-[10px] font-mono text-[var(--theme-text-secondary)] shrink-0">
            <div className="flex items-center gap-3 tabular-nums">
              <span>Ln <strong className="text-[var(--theme-text)]">{cursorPos.line}</strong>, Col <strong className="text-[var(--theme-text)]">{cursorPos.col}</strong></span>
              <span>Lines: <strong className="text-[var(--theme-text)]">{stats.lines}</strong></span>
              <span>Words: <strong className="text-[var(--theme-text)]">{stats.words}</strong></span>
              <span>Chars: <strong className="text-[var(--theme-text)]">{stats.chars}</strong></span>
            </div>
            <div className="flex items-center gap-2">
              <span className="hidden sm:inline">UTF-8 · Plain Text</span>
              <span
                className={`font-bold ${
                  saveState === 'save_failed'
                    ? 'text-rose-500'
                    : saveState === 'unsaved'
                    ? 'text-amber-500'
                    : 'text-emerald-500'
                }`}
              >
                {saveState === 'save_failed'
                  ? '● Save Failed'
                  : saveState === 'unsaved'
                  ? '● Unsaved Changes'
                  : saveState === 'saving'
                  ? '● Saving...'
                  : '● Saved'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Save As Modal */}
      {saveAsModalOpen && activeNote && (
        <div
          data-modal-dialog="true"
          className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-[var(--theme-overlay)] backdrop-blur-sm"
        >
          <div className="w-full max-w-sm bg-[var(--theme-modal)] border-2 border-[var(--theme-border)] rounded-2xl shadow-2xl overflow-hidden text-[var(--theme-text)]">
            <div className="px-4 py-3 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] text-xs font-mono font-bold flex justify-between">
              <span>Save Text Document As</span>
              <button type="button" onClick={() => setSaveAsModalOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2 text-xs font-mono">
              <label className="block text-[11px] text-[var(--theme-text-secondary)]">Filename (.txt)</label>
              <input
                type="text"
                value={saveAsDraftName}
                onChange={(e) => setSaveAsDraftName(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--theme-input)] border border-[var(--theme-border)]"
              />
            </div>
            <div className="px-4 py-3 bg-[var(--theme-toolbar)] border-t border-[var(--theme-border)] flex justify-end gap-2 text-xs font-mono">
              <button
                type="button"
                onClick={() => setSaveAsModalOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const clean = saveAsDraftName.trim();
                  if (!clean) return;
                  const finalName = clean.endsWith('.txt') ? clean : `${clean}.txt`;
                  const newId = `note-${Date.now()}`;
                  const cloned: TextNoteItem = {
                    id: newId,
                    filename: finalName,
                    content: activeNote.content,
                    updatedAt: Date.now(),
                  };
                  const nextState: NotebookTextStorage = {
                    ...state,
                    activeNoteId: newId,
                    notes: [cloned, ...state.notes],
                  };
                  setState(nextState);
                  persistWorkspace(nextState, true);
                  setSaveAsModalOpen(false);
                  notify(`Saved copy as "${finalName}".`);
                }}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 text-[var(--theme-on-accent)] font-bold cursor-pointer"
              >
                Save Copy
              </button>
              <button
                type="button"
                onClick={() => {
                  const clean = saveAsDraftName.trim();
                  if (!clean) return;
                  const finalName = clean.endsWith('.txt') ? clean : `${clean}.txt`;
                  const updatedNote: TextNoteItem = {
                    ...activeNote,
                    filename: finalName,
                    updatedAt: Date.now(),
                  };
                  const nextState: NotebookTextStorage = {
                    ...state,
                    notes: state.notes.map((n) => (n.id === activeNote.id ? updatedNote : n)),
                  };
                  setState(nextState);
                  persistWorkspace(nextState, true);
                  handleDownloadTxt(updatedNote);
                  setSaveAsModalOpen(false);
                }}
                className="px-3 py-1.5 rounded-lg bg-sky-600 text-[var(--theme-on-accent)] font-bold cursor-pointer"
              >
                Save & Export .txt
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unsaved Confirmation Modal */}
      {confirmDiscardModal && (
        <div
          data-modal-dialog="true"
          className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-[var(--theme-overlay)] backdrop-blur-sm"
        >
          <div className="w-full max-w-md bg-[var(--theme-modal)] border-2 border-amber-500/80 rounded-2xl p-5 shadow-2xl text-[var(--theme-text)]">
            <div className="flex items-center gap-2 text-amber-500 font-mono font-bold text-sm">
              <AlertTriangle className="w-4 h-4" />
              <span>{confirmDiscardModal.title}</span>
            </div>
            <p className="text-xs text-[var(--theme-text-secondary)] mt-2 font-sans leading-relaxed">
              {confirmDiscardModal.message}
            </p>
            <div className="flex items-center justify-end gap-2 mt-5 text-xs font-mono">
              <button
                type="button"
                onClick={() => setConfirmDiscardModal(null)}
                className="px-3 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] cursor-pointer"
              >
                Cancel
              </button>
              {confirmDiscardModal.onSaveAndProceed && (
                <button
                  type="button"
                  onClick={confirmDiscardModal.onSaveAndProceed}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-[var(--theme-on-accent)] font-bold cursor-pointer"
                >
                  Download & Close
                </button>
              )}
              <button
                type="button"
                onClick={confirmDiscardModal.onDiscard}
                className="px-3 py-1.5 rounded-lg bg-rose-600 text-[var(--theme-on-accent)] font-bold cursor-pointer"
              >
                Discard
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
