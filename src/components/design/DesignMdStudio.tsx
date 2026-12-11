/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Download,
  Edit3,
  Eye,
  FileText,
  FolderPlus,
  Info,
  Moon,
  MoreVertical,
  Paintbrush,
  Palette,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  DesignComponentOverride,
  DesignComponentTarget,
  DesignShadowStyle,
  DesignSpacingMode,
  DesignStudioTheme,
  DesignThemeMode,
  DesignThemeStylePreset,
} from '../../types/designStudio';
import {
  applyDesignThemeToDom,
  BODY_FONT_OPTIONS,
  BUILTIN_DESIGN_THEMES,
  downloadDesignMdFile,
  generateSmartTheme,
  getContrastText,
  getStyleBlueprint,
  HEADLINE_FONT_OPTIONS,
  isValidHexColor,
  MONO_FONT_OPTIONS,
  normalizeHex,
  parseAndValidateDesignTheme,
  resolveThemeById,
  serializeThemeToDesignMd,
  switchThemeModeWithVariants,
  THEME_STYLE_NAMES,
  THEME_STYLE_PRESETS,
} from '../../services/designStudioService';
import { UserPreferencesStore, useActiveUserId, useUserPreferences } from '../../utils/userPreferencesStore';
import { useDXBTheme } from '../../utils/themeSystem';
import { useRenderSafetyGuard } from '../../utils/renderSafetyGuard';
import { DesignStudioLivePreview } from './DesignStudioLivePreview';
import { DesignModeOverlay } from './DesignModeOverlay';

type StudioView = 'library' | 'editor' | 'import';
type EditorTab = 'theme' | 'design_md';

const SHADOW_OPTIONS: DesignShadowStyle[] = ['minimal', 'elevated', 'flat', 'glass'];
const SPACING_OPTIONS: DesignSpacingMode[] = ['compact', 'comfortable', 'spacious'];
const QUICK_OPTIONAL_SEEDS = ['#0066FF', '#059669', '#D97706', '#6366F1', '#E11D48', '#0891B2'];

function ColorWheelBadge({
  primary,
  secondary,
  tertiary,
  size = 28,
}: {
  primary: string;
  secondary: string;
  tertiary: string;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      className="shrink-0 rounded-full shadow-xs border border-black/10"
      aria-hidden="true"
    >
      <path d="M16,16 L32,16 A16,16 0 1,0 0,16 Z" fill={primary} />
      <path d="M16,16 L0,16 A16,16 0 0,0 16,32 Z" fill={secondary} />
      <path d="M16,16 L16,32 A16,16 0 0,0 32,16 Z" fill={tertiary} />
    </svg>
  );
}

export interface DesignMdStudioProps {
  onClose?: () => void;
  isFloatingWindow?: boolean;
}

export const DesignMdStudio: React.FC<DesignMdStudioProps> = ({
  onClose,
  isFloatingWindow = false,
}) => {
  const { effectiveTheme } = useDXBTheme();
  const { guardUpdate } = useRenderSafetyGuard('DesignMdStudio');
  const activeUserId = useActiveUserId();
  const userPrefs = useUserPreferences(activeUserId);

  const [isOpen, setIsOpen] = useState(isFloatingWindow ? true : false);
  const [studioView, setStudioView] = useState<StudioView>('library');
  const [editorTab, setEditorTab] = useState<EditorTab>('theme');
  const [isLivePreviewOpen, setIsLivePreviewOpen] = useState(false);
  const [isDesignMode, setIsDesignMode] = useState(false);

  // Per-user saved themes from UserPreferencesStore
  const [userThemes, setUserThemes] = useState<DesignStudioTheme[]>(() =>
    UserPreferencesStore.getUserDesignThemes(activeUserId)
  );
  const activeDesignThemeId = userPrefs.workspacePreferences?.activeDesignThemeId || null;

  // Draft theme state for AI Generator & live preview
  const [draftTheme, setDraftTheme] = useState<DesignStudioTheme>(() => {
    const initialThemes = UserPreferencesStore.getUserDesignThemes(activeUserId);
    return resolveThemeById(activeDesignThemeId, initialThemes) || { ...BUILTIN_DESIGN_THEMES[0] };
  });
  const draftThemeRef = useRef<DesignStudioTheme>(draftTheme);
  draftThemeRef.current = draftTheme;

  // AI Theme Generator form inputs
  const [genName, setGenName] = useState<string>(draftTheme.name || 'Concourse B');
  const [genStyle, setGenStyle] = useState<DesignThemeStylePreset>(draftTheme.style || 'Airport Modern');
  const [genMode, setGenMode] = useState<DesignThemeMode>(draftTheme.mode || 'light');
  const [genSeedInput, setGenSeedInput] = useState<string>('');
  const [variantOffset, setVariantOffset] = useState<number>(0);
  const [hasGeneratedPreview, setHasGeneratedPreview] = useState<boolean>(false);

  // DESIGN.md raw markdown editor state
  const [markdownText, setMarkdownText] = useState<string>(() =>
    serializeThemeToDesignMd(BUILTIN_DESIGN_THEMES[0])
  );
  const [markdownStatus, setMarkdownStatus] = useState<{
    type: 'ok' | 'error';
    message: string;
  } | null>(null);

  // Inline UI states (zero window.alert / window.prompt)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [isEditingHeaderName, setIsEditingHeaderName] = useState(false);
  const [isSaveAsOpen, setIsSaveAsOpen] = useState(false);
  const [saveAsName, setSaveAsName] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Import state
  const [importText, setImportText] = useState('');
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [importValidatedTheme, setImportValidatedTheme] = useState<DesignStudioTheme | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Draggable Left Floating Pill position (vertically centered)
  const [pillPos, setPillPos] = useState<{ x: number; y: number }>(() => ({
    x: 16,
    y: typeof window !== 'undefined' ? Math.max(90, Math.round(window.innerHeight / 2 - 42)) : 320,
  }));
  const dragStateRef = useRef<{
    dragging: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ dragging: false, moved: false, startX: 0, startY: 0, origX: 16, origY: 320 });

  const showToast = useCallback(
    (msg: string) => {
      guardUpdate('showToast', () => {
        setToastMessage(msg);
      });
      setTimeout(() => {
        setToastMessage((prev) => (prev === msg ? null : prev));
      }, 2500);
    },
    [guardUpdate]
  );

  // Sync per-user themes cleanly in useEffect
  useEffect(() => {
    const nextUserThemes = UserPreferencesStore.getUserDesignThemes(activeUserId);
    setUserThemes(nextUserThemes);
    if (studioView !== 'editor' && !isDesignMode) {
      const resolved = resolveThemeById(activeDesignThemeId, nextUserThemes) || BUILTIN_DESIGN_THEMES[0];
      setDraftTheme(resolved);
    }
  }, [activeUserId, activeDesignThemeId, studioView, isDesignMode]);

  // Keep markdownText synced cleanly via useEffect when not manually typing in DESIGN.md tab
  useEffect(() => {
    if (editorTab === 'theme') {
      setMarkdownText(serializeThemeToDesignMd(draftTheme));
    }
  }, [draftTheme, editorTab]);

  // Keep pill clamped on window resize
  useEffect(() => {
    const onResize = () => {
      setPillPos((prev) => ({
        x: Math.max(8, Math.min(window.innerWidth - 76, prev.x)),
        y: Math.max(72, Math.min(window.innerHeight - 100, prev.y)),
      }));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Drag handlers for left collapsed floating button
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      if (!ds.dragging) return;
      const dx = e.clientX - ds.startX;
      const dy = e.clientY - ds.startY;
      if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
        ds.moved = true;
      }
      const maxX = typeof window !== 'undefined' ? window.innerWidth - 76 : 900;
      const maxY = typeof window !== 'undefined' ? window.innerHeight - 100 : 700;
      setPillPos({
        x: Math.max(8, Math.min(maxX, ds.origX + dx)),
        y: Math.max(72, Math.min(maxY, ds.origY + dy)),
      });
    };

    const handlePointerUp = () => {
      dragStateRef.current.dragging = false;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, []);

  // Live preview effect: whenever editing/previewing or Design Mode is active, apply draft live to DOM
  useEffect(() => {
    if (studioView === 'editor' || isDesignMode) {
      applyDesignThemeToDom(draftTheme, effectiveTheme);
    }
  }, [draftTheme, studioView, isDesignMode, effectiveTheme]);

  // Restore saved user theme when closing the studio without saving
  const restoreSavedTheme = useCallback(() => {
    const latestUserThemes = UserPreferencesStore.getUserDesignThemes(activeUserId);
    const savedId = UserPreferencesStore.getActiveDesignThemeId(activeUserId);
    const savedTheme = resolveThemeById(savedId, latestUserThemes);
    applyDesignThemeToDom(savedTheme, effectiveTheme);
  }, [activeUserId, effectiveTheme]);

  const handleCloseStudio = useCallback(() => {
    guardUpdate('handleCloseStudio', () => {
      if (isFloatingWindow && onClose) {
        onClose();
        return;
      }
      setIsOpen(false);
      setOpenMenuId(null);
      setStudioView('library');
      setHasGeneratedPreview(false);
      if (!isDesignMode) {
        restoreSavedTheme();
      }
    });
  }, [guardUpdate, isDesignMode, restoreSavedTheme, isFloatingWindow, onClose]);

  // Pure draft updater — never invokes nested setState inside updater
  const applyDraftChange = useCallback(
    (nextTheme: DesignStudioTheme) => {
      guardUpdate('applyDraftChange', () => {
        setDraftTheme(nextTheme);
        setMarkdownText(serializeThemeToDesignMd(nextTheme));
        setMarkdownStatus(null);
      });
    },
    [guardUpdate]
  );

  // Apply theme strictly for active user
  const handleApplyTheme = useCallback(
    (theme: DesignStudioTheme) => {
      guardUpdate('handleApplyTheme', () => {
        if (!theme.isBuiltIn) {
          const updated = UserPreferencesStore.saveUserDesignTheme(theme, activeUserId);
          setUserThemes(updated);
        }
        UserPreferencesStore.setActiveDesignThemeId(theme.id, activeUserId);
        applyDesignThemeToDom(theme, effectiveTheme);
        setDraftTheme(theme);
        setMarkdownText(serializeThemeToDesignMd(theme));
        setOpenMenuId(null);
        showToast(`Applied "${theme.name}" for ${activeUserId}`);
      });
    },
    [activeUserId, effectiveTheme, guardUpdate, showToast]
  );

  // Reset back to default DXB OPS Light/Dark
  const handleResetToDefault = useCallback(() => {
    guardUpdate('handleResetToDefault', () => {
      UserPreferencesStore.setActiveDesignThemeId(null, activeUserId);
      applyDesignThemeToDom(null, effectiveTheme);
      setIsDesignMode(false);
      showToast('Restored default DXB OPS theme');
    });
  }, [activeUserId, effectiveTheme, guardUpdate, showToast]);

  // Open AI Theme Generator / Editor for an existing or new theme
  const handleOpenInEditor = useCallback(
    (sourceTheme: DesignStudioTheme, asCopy = false, markGenerated = false) => {
      guardUpdate('handleOpenInEditor', () => {
        const editable: DesignStudioTheme = asCopy
          ? {
              ...sourceTheme,
              id: `theme-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: `${sourceTheme.name} Custom`,
              isBuiltIn: false,
              updatedAt: Date.now(),
            }
          : { ...sourceTheme };
        setDraftTheme(editable);
        setGenName(editable.name);
        setGenStyle(editable.style || 'Airport Modern');
        setGenMode(editable.mode);
        setGenSeedInput('');
        setVariantOffset(0);
        setHasGeneratedPreview(markGenerated);
        setMarkdownText(serializeThemeToDesignMd(editable));
        setMarkdownStatus(null);
        setIsEditingHeaderName(false);
        setIsSaveAsOpen(false);
        setOpenMenuId(null);
        setEditorTab('theme');
        setStudioView('editor');
      });
    },
    [guardUpdate]
  );

  const handleCreateNew = useCallback(() => {
    const defaultName = `DXB Theme ${userThemes.length + 1}`;
    const blueprint = getStyleBlueprint('Airport Modern');
    const fresh = generateSmartTheme({
      name: defaultName,
      style: blueprint.style,
      mode: blueprint.defaultMode,
      seedColor: blueprint.defaultSeed,
      baseTheme: {
        id: `ai-theme-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        isBuiltIn: false,
      },
    });
    handleOpenInEditor(fresh, false, false);
  }, [handleOpenInEditor, userThemes.length]);

  const activeAppliedTheme = useMemo(
    () => resolveThemeById(activeDesignThemeId, userThemes) || BUILTIN_DESIGN_THEMES[0],
    [activeDesignThemeId, userThemes]
  );

  const handleStartWithCurrent = useCallback(() => {
    handleOpenInEditor(activeAppliedTheme, true, false);
  }, [activeAppliedTheme, handleOpenInEditor]);

  // AI Smart Theme Generator Action
  const handleGenerateSmartTheme = useCallback(
    (nextOffset = 0) => {
      guardUpdate('handleGenerateSmartTheme', () => {
        const targetStyle = genStyle;
        const blueprint = getStyleBlueprint(targetStyle);
        const cleanSeed =
          genSeedInput.trim() && isValidHexColor(genSeedInput.trim())
            ? normalizeHex(genSeedInput.trim())
            : blueprint.defaultSeed;
        const cleanName = genName.trim() || `${targetStyle} Operations`;

        const generated = generateSmartTheme({
          name: cleanName,
          style: targetStyle,
          seedColor: cleanSeed,
          mode: genMode,
          variantOffset: nextOffset,
          baseTheme: {
            id: draftThemeRef.current.isBuiltIn
              ? `ai-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`
              : draftThemeRef.current.id,
            isBuiltIn: false,
          },
        });

        setVariantOffset(nextOffset);
        setDraftTheme(generated);
        setMarkdownText(serializeThemeToDesignMd(generated));
        setMarkdownStatus({
          type: 'ok',
          message: `WCAG AA verified (${generated.wcagReport?.minContrastRatio ?? 4.5}:1 min contrast)`,
        });
        setHasGeneratedPreview(true);
        showToast(`Generated "${generated.name}" (${targetStyle})`);
      });
    },
    [genMode, genName, genSeedInput, genStyle, guardUpdate, showToast]
  );

  const handleDuplicateTheme = useCallback(
    (source: DesignStudioTheme) => {
      guardUpdate('handleDuplicateTheme', () => {
        const copy: DesignStudioTheme = {
          ...source,
          id: `theme-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: `${source.name} Copy`,
          isBuiltIn: false,
          updatedAt: Date.now(),
        };
        const next = UserPreferencesStore.saveUserDesignTheme(copy, activeUserId);
        setUserThemes(next);
        setOpenMenuId(null);
        showToast(`Duplicated "${source.name}"`);
      });
    },
    [activeUserId, guardUpdate, showToast]
  );

  const handleDeleteUserTheme = useCallback(
    (themeId: string) => {
      guardUpdate('handleDeleteUserTheme', () => {
        const next = UserPreferencesStore.deleteUserDesignTheme(themeId, activeUserId);
        setUserThemes(next);
        setOpenMenuId(null);
        showToast('Theme deleted from My Themes');
      });
    },
    [activeUserId, guardUpdate, showToast]
  );

  const handleCommitInlineRename = useCallback(
    (theme: DesignStudioTheme) => {
      guardUpdate('handleCommitInlineRename', () => {
        const clean = renameValue.trim();
        if (!clean) {
          setRenamingId(null);
          return;
        }
        const updatedTheme: DesignStudioTheme = {
          ...theme,
          name: clean,
          isBuiltIn: false,
          id: theme.isBuiltIn ? `theme-${Date.now()}` : theme.id,
          updatedAt: Date.now(),
        };
        const next = UserPreferencesStore.saveUserDesignTheme(updatedTheme, activeUserId);
        setUserThemes(next);
        setRenamingId(null);
        setOpenMenuId(null);
        showToast(`Renamed to "${clean}"`);
      });
    },
    [activeUserId, guardUpdate, renameValue, showToast]
  );

  const ensureCustomId = (t: DesignStudioTheme): DesignStudioTheme => ({
    ...t,
    name: genName.trim() || t.name,
    id: t.isBuiltIn ? `theme-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` : t.id,
    isBuiltIn: false,
    updatedAt: Date.now(),
  });

  const handleSaveTheme = useCallback(() => {
    guardUpdate('handleSaveTheme', () => {
      const toSave = ensureCustomId(draftThemeRef.current);
      const next = UserPreferencesStore.saveUserDesignTheme(toSave, activeUserId);
      setUserThemes(next);
      setDraftTheme(toSave);
      showToast(`Saved "${toSave.name}" to My Themes`);
    });
  }, [activeUserId, genName, guardUpdate, showToast]);

  const handleSaveAndApply = useCallback(() => {
    guardUpdate('handleSaveAndApply', () => {
      const toSave = ensureCustomId(draftThemeRef.current);
      const next = UserPreferencesStore.saveUserDesignTheme(toSave, activeUserId);
      setUserThemes(next);
      setDraftTheme(toSave);
      UserPreferencesStore.setActiveDesignThemeId(toSave.id, activeUserId);
      applyDesignThemeToDom(toSave, effectiveTheme);
      showToast(`Saved & Applied "${toSave.name}"`);
    });
  }, [activeUserId, effectiveTheme, genName, guardUpdate, showToast]);

  const handleSaveAsSubmit = useCallback(() => {
    guardUpdate('handleSaveAsSubmit', () => {
      const clean = saveAsName.trim();
      if (!clean) return;
      const copy: DesignStudioTheme = {
        ...draftThemeRef.current,
        id: `theme-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: clean,
        isBuiltIn: false,
        updatedAt: Date.now(),
      };
      const next = UserPreferencesStore.saveUserDesignTheme(copy, activeUserId);
      setUserThemes(next);
      setDraftTheme(copy);
      setGenName(clean);
      setMarkdownText(serializeThemeToDesignMd(copy));
      setIsSaveAsOpen(false);
      setSaveAsName('');
      showToast(`Saved copy "${clean}"`);
    });
  }, [activeUserId, guardUpdate, saveAsName, showToast]);

  // DESIGN.md tab actions
  const handleApplyMarkdownEdit = useCallback(
    (raw: string) => {
      guardUpdate('handleApplyMarkdownEdit', () => {
        const current = draftThemeRef.current;
        const result = parseAndValidateDesignTheme(raw, current.id);
        if (!result.valid || !result.theme) {
          setMarkdownStatus({
            type: 'error',
            message: result.errors[0] || 'Invalid DESIGN.md format',
          });
          return;
        }
        const nextTheme: DesignStudioTheme = {
          ...result.theme,
          id: current.id,
          isBuiltIn: current.isBuiltIn,
        };
        setDraftTheme(nextTheme);
        setGenName(nextTheme.name);
        setGenMode(nextTheme.mode);
        setMarkdownStatus({ type: 'ok', message: 'Validated & synced to live preview' });
      });
    },
    [guardUpdate]
  );

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(markdownText);
      showToast('Copied DESIGN.md to clipboard');
    } catch {
      showToast('Clipboard blocked — select text to copy');
    }
  };

  const handlePasteMarkdown = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip.trim()) {
        setMarkdownText(clip);
        handleApplyMarkdownEdit(clip);
      }
    } catch {
      showToast('Paste directly into the DESIGN.md editor');
    }
  };

  // Import validation & upload
  const validateImportContent = useCallback(
    (raw: string) => {
      guardUpdate('validateImportContent', () => {
        setImportText(raw);
        if (!raw.trim()) {
          setImportErrors([]);
          setImportValidatedTheme(null);
          return;
        }
        const res = parseAndValidateDesignTheme(raw);
        if (res.valid && res.theme) {
          setImportErrors([]);
          setImportValidatedTheme(res.theme);
        } else {
          setImportErrors(res.errors);
          setImportValidatedTheme(null);
        }
      });
    },
    [guardUpdate]
  );

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      validateImportContent(content);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleConfirmImport = useCallback(
    (applyImmediately: boolean) => {
      if (!importValidatedTheme) return;
      guardUpdate('handleConfirmImport', () => {
        const next = UserPreferencesStore.saveUserDesignTheme(importValidatedTheme, activeUserId);
        setUserThemes(next);
        if (applyImmediately) {
          UserPreferencesStore.setActiveDesignThemeId(importValidatedTheme.id, activeUserId);
          applyDesignThemeToDom(importValidatedTheme, effectiveTheme);
          showToast(`Imported & Applied "${importValidatedTheme.name}"`);
        } else {
          showToast(`Imported "${importValidatedTheme.name}" to My Themes`);
        }
        setDraftTheme(importValidatedTheme);
        setMarkdownText(serializeThemeToDesignMd(importValidatedTheme));
        setStudioView('library');
      });
    },
    [activeUserId, effectiveTheme, guardUpdate, importValidatedTheme, showToast]
  );

  const persistDesignModeOverrides = useCallback(
    (nextThemeDraft: DesignStudioTheme): DesignStudioTheme => {
      const targetTheme: DesignStudioTheme = nextThemeDraft.isBuiltIn
        ? {
            ...nextThemeDraft,
            id: `design-${nextThemeDraft.id.replace(/^builtin-/, '')}`,
            name: `${nextThemeDraft.name} Custom`,
            isBuiltIn: false,
            updatedAt: Date.now(),
          }
        : {
            ...nextThemeDraft,
            updatedAt: Date.now(),
          };
      const updated = UserPreferencesStore.saveUserDesignTheme(targetTheme, activeUserId);
      setUserThemes(updated);
      UserPreferencesStore.setActiveDesignThemeId(targetTheme.id, activeUserId);
      return targetTheme;
    },
    [activeUserId]
  );

  // Safe non-nested Design Mode handlers
  const handleUpdateComponentOverride = useCallback(
    (target: DesignComponentTarget, override: DesignComponentOverride | null) => {
      guardUpdate('handleUpdateComponentOverride', () => {
        const prev = draftThemeRef.current;
        const nextOverrides = { ...(prev.componentOverrides || {}) };
        if (override === null) {
          delete nextOverrides[target];
        } else {
          nextOverrides[target] = override;
        }
        const saved = persistDesignModeOverrides({
          ...prev,
          componentOverrides: nextOverrides,
          updatedAt: Date.now(),
        });
        setDraftTheme(saved);
      });
    },
    [guardUpdate, persistDesignModeOverrides]
  );

  const handleUpdateElementOverride = useCallback(
    (elementId: string, override: DesignComponentOverride | null) => {
      guardUpdate('handleUpdateElementOverride', () => {
        const prev = draftThemeRef.current;
        const nextElementOverrides = { ...(prev.elementOverrides || {}) };
        if (override === null) {
          delete nextElementOverrides[elementId];
        } else {
          nextElementOverrides[elementId] = override;
        }
        const saved = persistDesignModeOverrides({
          ...prev,
          elementOverrides: nextElementOverrides,
          updatedAt: Date.now(),
        });
        setDraftTheme(saved);
      });
    },
    [guardUpdate, persistDesignModeOverrides]
  );

  const handleToggleDesignMode = useCallback(() => {
    guardUpdate('handleToggleDesignMode', () => {
      const next = !isDesignMode;
      setDraftTheme(activeAppliedTheme);
      setIsDesignMode(next);
      if (next) {
        setIsOpen(false);
      }
    });
  }, [activeAppliedTheme, guardUpdate, isDesignMode]);

  const renderThemeCard = (theme: DesignStudioTheme, isUserOwned: boolean) => {
    const isActive = activeDesignThemeId === theme.id;
    const isMenuOpen = openMenuId === theme.id;
    const isRenaming = renamingId === theme.id;

    return (
      <div
        key={theme.id}
        className={`relative rounded-2xl p-3 transition-all border ${
          isActive
            ? 'bg-[#059669]/10 border-[#059669]/50 shadow-sm'
            : 'bg-[var(--theme-card)]/80 hover:bg-[var(--theme-card)] border-[var(--theme-border)]'
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          {isRenaming ? (
            <div className="flex items-center gap-1 flex-1">
              <input
                type="text"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCommitInlineRename(theme);
                  if (e.key === 'Escape') setRenamingId(null);
                }}
                autoFocus
                className="flex-1 px-2 py-0.5 text-xs font-semibold rounded-lg bg-[var(--theme-input-bg)] border border-[#059669] text-[var(--theme-text)] outline-none"
              />
              <button
                type="button"
                onClick={() => handleCommitInlineRename(theme)}
                className="p-1 rounded-lg bg-[#059669] text-white cursor-pointer"
                title="Save name"
              >
                <Check className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-sm font-semibold text-[var(--theme-text)] truncate">
                {theme.name}
              </span>
              {isActive && (
                <span className="px-1.5 py-0.2 rounded-md text-[9px] font-bold bg-[#059669] text-white uppercase">
                  Active
                </span>
              )}
            </div>
          )}

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setOpenMenuId(isMenuOpen ? null : theme.id)}
              className="w-6 h-6 rounded-full hover:bg-[var(--theme-hover)] flex items-center justify-center text-[var(--theme-text-secondary)] cursor-pointer"
              title="Theme actions"
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleOpenInEditor(theme, false)}
              className="w-6 h-6 rounded-full hover:bg-[var(--theme-hover)] flex items-center justify-center text-[var(--theme-text-secondary)] cursor-pointer"
              title="Open in AI Theme Generator"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Visual Preview Row: Aa + Color Wheel + Button Preview */}
        <div
          onClick={() => handleApplyTheme(theme)}
          className="flex items-center gap-3 cursor-pointer"
          title="Click to apply theme"
        >
          <span
            className="text-2xl font-bold leading-none select-none"
            style={{
              fontFamily: `'${theme.typography.headline}', system-ui, sans-serif`,
              color: theme.colors.text,
              backgroundColor: theme.colors.surface,
              padding: '3px 7px',
              borderRadius: `${Math.min(8, theme.radius.card)}px`,
              border: `1px solid ${theme.colors.border || 'rgba(15,23,42,0.12)'}`,
            }}
          >
            Aa
          </span>

          <ColorWheelBadge
            primary={theme.colors.primary}
            secondary={theme.colors.secondary}
            tertiary={theme.colors.tertiary}
            size={28}
          />

          <span
            className="px-3.5 py-1 text-xs font-semibold shadow-xs"
            style={{
              backgroundColor: theme.colors.primary,
              color: getContrastText(theme.colors.primary),
              borderRadius: `${Math.min(14, theme.radius.button)}px`,
            }}
          >
            Button
          </span>

          <span className="ml-auto text-[10px] font-mono uppercase text-[var(--theme-text-secondary)]">
            {theme.mode}
          </span>
        </div>

        {isMenuOpen && (
          <div className="absolute right-3 top-9 z-30 w-44 rounded-xl bg-[var(--theme-modal)] border border-[var(--theme-border)] shadow-xl py-1 text-xs animate-in fade-in zoom-in-95 duration-100">
            <button
              type="button"
              onClick={() => handleApplyTheme(theme)}
              className="w-full px-3 py-1.5 text-left hover:bg-[var(--theme-hover)] flex items-center gap-2 font-semibold text-[#059669] cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" /> Apply
            </button>
            <button
              type="button"
              onClick={() => handleOpenInEditor(theme, false)}
              className="w-full px-3 py-1.5 text-left hover:bg-[var(--theme-hover)] flex items-center gap-2 cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5" /> Customize Style
            </button>
            <button
              type="button"
              onClick={() => handleDuplicateTheme(theme)}
              className="w-full px-3 py-1.5 text-left hover:bg-[var(--theme-hover)] flex items-center gap-2 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" /> Duplicate
            </button>
            <button
              type="button"
              onClick={() => {
                setRenamingId(theme.id);
                setRenameValue(theme.name);
                setOpenMenuId(null);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[var(--theme-hover)] flex items-center gap-2 cursor-pointer"
            >
              <Paintbrush className="w-3.5 h-3.5" /> Rename
            </button>
            <button
              type="button"
              onClick={() => {
                downloadDesignMdFile(theme);
                setOpenMenuId(null);
                showToast(`Downloaded ${theme.name}.md`);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[var(--theme-hover)] flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export .md
            </button>
            {isUserOwned && (
              <button
                type="button"
                onClick={() => handleDeleteUserTheme(theme.id)}
                className="w-full px-3 py-1.5 text-left hover:bg-rose-500/15 text-rose-500 flex items-center gap-2 cursor-pointer border-t border-[var(--theme-border)] mt-0.5 pt-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderStudioPanel = () => (
      <aside
        data-design-studio="true"
        className={
          isFloatingWindow
            ? "w-full h-full flex flex-col overflow-hidden text-[var(--theme-text)] bg-[var(--theme-surface)] relative"
            : "fixed left-4 top-1/2 -translate-y-1/2 z-[9999] w-[382px] max-w-[calc(100vw-2rem)] h-[min(780px,calc(100vh-2rem))] rounded-3xl bg-[var(--theme-surface)]/92 backdrop-blur-2xl border border-[var(--theme-border)] shadow-2xl flex flex-col overflow-hidden text-[var(--theme-text)] animate-in fade-in slide-in-from-left-4 duration-200"
        }
      >
        <>
          {/* PANEL HEADER */}
          {studioView === 'library' && (
            <div className="px-4 py-3.5 border-b border-[var(--theme-border)] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Palette className="w-4 h-4 text-[#059669] shrink-0" />
                <span className="font-bold text-sm tracking-tight">DESIGN.md</span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] truncate max-w-[90px]">
                  {activeUserId}
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setDraftTheme(activeAppliedTheme);
                    setIsLivePreviewOpen(true);
                  }}
                  className="px-2 py-1 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  title="Open 11-Module Live Preview"
                >
                  <Eye className="w-3 h-3 text-[#0284C7]" />
                  <span>Preview</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleDesignMode}
                  className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                    isDesignMode
                      ? 'bg-[#059669] text-white border-[#059669]'
                      : 'bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border-[var(--theme-border)]'
                  }`}
                  title="Toggle interactive Design Mode"
                >
                  <span>🎨</span>
                </button>
                <button
                  type="button"
                  onClick={handleCloseStudio}
                  className="w-7 h-7 rounded-full hover:bg-[var(--theme-hover)] flex items-center justify-center text-[var(--theme-text-secondary)] cursor-pointer"
                  aria-label="Close DESIGN.md Studio"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {studioView === 'editor' && (
            <div className="border-b border-[var(--theme-border)] shrink-0">
              <div className="px-3.5 py-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setStudioView('library');
                    setHasGeneratedPreview(false);
                    restoreSavedTheme();
                  }}
                  className="w-7 h-7 rounded-full hover:bg-[var(--theme-hover)] flex items-center justify-center cursor-pointer shrink-0"
                  title="Back to Theme Library"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                {isEditingHeaderName ? (
                  <input
                    type="text"
                    value={genName}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      setGenName(nextName);
                      applyDraftChange({ ...draftTheme, name: nextName });
                    }}
                    onBlur={() => setIsEditingHeaderName(false)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') setIsEditingHeaderName(false);
                    }}
                    autoFocus
                    className="flex-1 px-2 py-0.5 text-sm font-bold rounded-lg bg-[var(--theme-input-bg)] border border-[#059669] outline-none"
                  />
                ) : (
                  <span className="flex-1 text-sm font-bold truncate">
                    {genName || draftTheme.name}
                  </span>
                )}

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsEditingHeaderName((prev) => !prev)}
                    className="w-7 h-7 rounded-full hover:bg-[var(--theme-hover)] flex items-center justify-center text-[var(--theme-text-secondary)] cursor-pointer"
                    title="Rename theme"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsLivePreviewOpen(true)}
                    className="w-7 h-7 rounded-full hover:bg-[var(--theme-hover)] flex items-center justify-center text-[#0284C7] cursor-pointer"
                    title="Open Full 11-Module Live Preview"
                  >
                    <Eye className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleCloseStudio}
                    className="w-7 h-7 rounded-full hover:bg-[var(--theme-hover)] flex items-center justify-center text-[var(--theme-text-secondary)] cursor-pointer"
                    title="Close Studio"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Editor Tabs: AI Generator | DESIGN.md */}
              <div className="grid grid-cols-2 px-3">
                <button
                  type="button"
                  onClick={() => setEditorTab('theme')}
                  className={`py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                    editorTab === 'theme'
                      ? 'border-[var(--theme-text)] text-[var(--theme-text)]'
                      : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                  }`}
                >
                  AI Generator
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMarkdownText(serializeThemeToDesignMd(draftTheme));
                    setEditorTab('design_md');
                  }}
                  className={`py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                    editorTab === 'design_md'
                      ? 'border-[var(--theme-text)] text-[var(--theme-text)]'
                      : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                  }`}
                >
                  DESIGN.md
                </button>
              </div>
            </div>
          )}

          {studioView === 'import' && (
            <div className="px-3.5 py-3 border-b border-[var(--theme-border)] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStudioView('library')}
                  className="w-7 h-7 rounded-full hover:bg-[var(--theme-hover)] flex items-center justify-center cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-sm font-bold">Import Theme</span>
              </div>
              <button
                type="button"
                onClick={handleCloseStudio}
                className="w-7 h-7 rounded-full hover:bg-[var(--theme-hover)] flex items-center justify-center text-[var(--theme-text-secondary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Toast Feedback Banner */}
          {toastMessage && (
            <div className="mx-3.5 mt-2.5 px-3 py-1.5 rounded-xl bg-[#059669]/15 border border-[#059669]/40 text-[#059669] text-xs font-semibold flex items-center gap-1.5 shrink-0">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{toastMessage}</span>
            </div>
          )}

          {/* VIEW 1: LIBRARY & HOME */}
          {studioView === 'library' && (
            <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
              {/* Primary Action Links */}
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={handleStartWithCurrent}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-[var(--theme-hover)] flex items-center gap-2.5 text-sm font-semibold text-left cursor-pointer transition-colors"
                >
                  <Plus className="w-4 h-4 text-[#059669]" />
                  <span>Start with your design</span>
                </button>

                <button
                  type="button"
                  onClick={handleCreateNew}
                  className="w-full px-3 py-2.5 rounded-xl bg-gradient-to-r from-[#059669]/12 to-[#0284C7]/12 hover:from-[#059669]/20 hover:to-[#0284C7]/20 border border-[#059669]/30 flex items-center justify-between text-sm font-bold text-left cursor-pointer transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <Sparkles className="w-4 h-4 text-[#059669]" />
                    <span>+ Create Theme (AI Generator)</span>
                  </span>
                  <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#059669] text-white">
                    Smart
                  </span>
                </button>

                {/* Import Theme / Export Theme / Design Mode Quick Bar */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setImportText('');
                      setImportErrors([]);
                      setImportValidatedTheme(null);
                      setStudioView('import');
                    }}
                    className="px-3 py-2 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#0284C7]" />
                    <span>Import Theme</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      downloadDesignMdFile(activeAppliedTheme);
                      showToast(`Exported ${activeAppliedTheme.name}.md`);
                    }}
                    className="px-3 py-2 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#059669]" />
                    <span>Export Theme</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleToggleDesignMode}
                  className={`w-full mt-1.5 px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between cursor-pointer transition-colors ${
                    isDesignMode
                      ? 'bg-[#059669] text-white border-[#059669]'
                      : 'bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border-[var(--theme-border)]'
                  }`}
                >
                  <span>🎨 Design Mode (Click Component)</span>
                  <span className="text-[10px] uppercase opacity-80">
                    {isDesignMode ? 'ON' : 'OFF'}
                  </span>
                </button>
              </div>

              {/* Active Status / Reset */}
              {activeDesignThemeId && (
                <div className="px-3 py-2 rounded-xl bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] flex items-center justify-between text-xs">
                  <span className="text-[var(--theme-text-secondary)] truncate">
                    Personal theme active
                  </span>
                  <button
                    type="button"
                    onClick={handleResetToDefault}
                    className="text-[#D97706] font-bold hover:underline cursor-pointer shrink-0"
                  >
                    Reset Default
                  </button>
                </div>
              )}

              {/* My Themes (Strictly Per-User) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-bold uppercase tracking-wider text-[var(--theme-text-secondary)]">
                    My Themes ({userThemes.length})
                  </span>
                  <span className="text-[10px] font-mono text-[var(--theme-text-secondary)]">
                    userPreferences/{activeUserId}/themes
                  </span>
                </div>
                {userThemes.length === 0 ? (
                  <div className="p-3 rounded-2xl border border-dashed border-[var(--theme-border)] text-center text-xs text-[var(--theme-text-secondary)]">
                    No saved personal themes yet. Click <strong>+ Create Theme</strong> to generate one automatically.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {userThemes.map((t) => renderThemeCard(t, true))}
                  </div>
                )}
              </div>

              {/* Theme Library (All 20 Presets) */}
              <div className="space-y-2">
                <div className="px-1 text-xs font-bold uppercase tracking-wider text-[var(--theme-text-secondary)]">
                  Theme Library ({BUILTIN_DESIGN_THEMES.length} Styles)
                </div>
                <div className="space-y-2">
                  {BUILTIN_DESIGN_THEMES.map((t) => renderThemeCard(t, false))}
                </div>
              </div>
            </div>
          )}

          {/* VIEW 2: AI THEME GENERATOR (ZERO MANUAL COLOR PICKERS) */}
          {studioView === 'editor' && editorTab === 'theme' && (
            <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
              {/* Step Banner */}
              <div className="p-3 rounded-2xl bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <Wand2 className="w-3.5 h-3.5 text-[#059669]" />
                    <span>AI Smart Theme Generator</span>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#059669]/15 text-[#059669] font-bold">
                    WCAG AA Engine
                  </span>
                </div>

                {/* 1. Theme Name */}
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--theme-text-secondary)]">
                    Theme Name
                  </span>
                  <input
                    type="text"
                    value={genName}
                    onChange={(e) => setGenName(e.target.value)}
                    placeholder="e.g. Concourse B"
                    className="w-full px-3 py-2 rounded-xl bg-[var(--theme-input-bg)] border border-[var(--theme-border)] focus:border-[#059669] text-xs font-semibold outline-none"
                  />
                </label>

                {/* 2. Theme Style (20 Presets) */}
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--theme-text-secondary)]">
                    Theme Style (20 Presets)
                  </span>
                  <select
                    value={genStyle}
                    onChange={(e) => {
                      const nextStyle = e.target.value as DesignThemeStylePreset;
                      const bp = getStyleBlueprint(nextStyle);
                      setGenStyle(nextStyle);
                      setGenMode(bp.defaultMode);
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--theme-input-bg)] border border-[var(--theme-border)] focus:border-[#059669] text-xs font-semibold outline-none cursor-pointer"
                  >
                    {THEME_STYLE_NAMES.map((styleName) => (
                      <option key={styleName} value={styleName}>
                        {styleName}
                      </option>
                    ))}
                  </select>
                </label>

                {/* 3. Light / Dark Variant */}
                <div className="space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--theme-text-secondary)]">
                    Variant Mode
                  </span>
                  <div className="grid grid-cols-2 p-1 rounded-full bg-[var(--theme-input-bg)] border border-[var(--theme-border)]">
                    <button
                      type="button"
                      onClick={() => {
                        setGenMode('light');
                        applyDraftChange(switchThemeModeWithVariants(draftTheme, 'light'));
                      }}
                      className={`py-1.5 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        genMode === 'light'
                          ? 'bg-[#059669] text-white shadow-sm'
                          : 'text-[var(--theme-text-secondary)]'
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5" />
                      <span>Light Variant</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setGenMode('dark');
                        applyDraftChange(switchThemeModeWithVariants(draftTheme, 'dark'));
                      }}
                      className={`py-1.5 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        genMode === 'dark'
                          ? 'bg-[#0284C7] text-white shadow-sm'
                          : 'text-[var(--theme-text-secondary)]'
                      }`}
                    >
                      <Moon className="w-3.5 h-3.5" />
                      <span>Dark Variant</span>
                    </button>
                  </div>
                </div>

                {/* 4. Optional Seed Color (Single Optional Input, Zero Manual Palette Pickers) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-[var(--theme-text-secondary)]">
                      Optional Seed Color
                    </span>
                    {genSeedInput && (
                      <button
                        type="button"
                        onClick={() => setGenSeedInput('')}
                        className="text-[10px] text-[#0284C7] hover:underline cursor-pointer"
                      >
                        Use style default
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={genSeedInput}
                      onChange={(e) => setGenSeedInput(e.target.value)}
                      placeholder={`Style default (${getStyleBlueprint(genStyle).defaultSeed})`}
                      className="flex-1 px-3 py-1.5 rounded-xl bg-[var(--theme-input-bg)] border border-[var(--theme-border)] font-mono text-xs outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 pt-0.5">
                    {QUICK_OPTIONAL_SEEDS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setGenSeedInput(hex)}
                        className={`w-5 h-5 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                          genSeedInput.toUpperCase() === hex
                            ? 'ring-2 ring-offset-1 ring-[#059669] border-white'
                            : 'border-black/15'
                        }`}
                        style={{ backgroundColor: hex }}
                        title={`Optional seed ${hex}`}
                      />
                    ))}
                  </div>
                </div>

                {/* Generate CTA */}
                <button
                  type="button"
                  onClick={() => handleGenerateSmartTheme(0)}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#059669] to-[#0284C7] hover:opacity-95 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-md cursor-pointer transition-opacity"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Generate Smart Theme</span>
                </button>
              </div>

              {/* Instant Live Preview Options right after Generate */}
              {hasGeneratedPreview && (
                <div className="p-3 rounded-2xl bg-[#059669]/10 border border-[#059669]/40 space-y-2.5 animate-in fade-in duration-150">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#059669] flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5" />
                      <span>Instant Live Preview Active (Current User Only)</span>
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleApplyTheme(draftTheme)}
                      className="py-1.5 px-2 rounded-lg bg-[#059669] hover:bg-[#047857] text-white text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Apply</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleGenerateSmartTheme(variantOffset + 1)}
                      className="py-1.5 px-2 rounded-lg bg-[var(--theme-surface)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-[#0284C7]" />
                      <span>Regenerate</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveTheme}
                      className="py-1.5 px-2 rounded-lg bg-[var(--theme-surface)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <FolderPlus className="w-3.5 h-3.5 text-[#D97706]" />
                      <span>Save Theme</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveAndApply}
                      className="py-1.5 px-2 rounded-lg bg-[#0284C7] hover:opacity-90 text-white text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Save &amp; Apply</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Read-Only Auto-Generated Smart Palette Preview + WCAG AA Verification */}
              <div className="p-3 rounded-2xl bg-[var(--theme-card)] border border-[var(--theme-border)] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">Auto-Generated Smart Palette</span>
                  <span className="text-[10px] font-mono text-[#059669] flex items-center gap-1 font-bold">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {draftTheme.wcagReport
                      ? `AA ${draftTheme.wcagReport.minContrastRatio}:1`
                      : 'AA Verified'}
                  </span>
                </div>

                {/* Read-only Swatch Grid */}
                <div className="grid grid-cols-4 gap-1.5 text-[10px]">
                  {(
                    [
                      ['Primary', draftTheme.colors.primary],
                      ['Secondary', draftTheme.colors.secondary],
                      ['Tertiary', draftTheme.colors.tertiary],
                      ['Border', draftTheme.colors.border || '#CBD5E1'],
                      ['Background', draftTheme.colors.background],
                      ['Surface', draftTheme.colors.surface],
                      ['Text', draftTheme.colors.text],
                      ['Hover', draftTheme.colors.hover || draftTheme.colors.surface],
                    ] as const
                  ).map(([label, hex]) => (
                    <div
                      key={label}
                      className="p-1.5 rounded-lg bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] flex flex-col gap-1"
                    >
                      <span
                        className="w-full h-4 rounded border border-black/15"
                        style={{ backgroundColor: hex }}
                      />
                      <span className="font-semibold truncate">{label}</span>
                      <span className="font-mono text-[9px] text-[var(--theme-text-secondary)] truncate">
                        {hex}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Auto-Generated Status & Component Badges */}
                {draftTheme.colors.status && (
                  <div className="flex flex-wrap gap-1.5 pt-1 text-[10px] font-bold">
                    <span
                      className="px-2 py-0.5 rounded"
                      style={{
                        backgroundColor: draftTheme.colors.status.onTimeBg,
                        color: draftTheme.colors.status.onTime,
                      }}
                    >
                      ON TIME
                    </span>
                    <span
                      className="px-2 py-0.5 rounded"
                      style={{
                        backgroundColor: draftTheme.colors.status.warningBg,
                        color: draftTheme.colors.status.warning,
                      }}
                    >
                      DELAY WARNING
                    </span>
                    <span
                      className="px-2 py-0.5 rounded"
                      style={{
                        backgroundColor: draftTheme.colors.status.criticalBg,
                        color: draftTheme.colors.status.critical,
                      }}
                    >
                      CRITICAL
                    </span>
                    <span
                      className="px-2 py-0.5 rounded"
                      style={{
                        backgroundColor: draftTheme.colors.status.infoBg,
                        color: draftTheme.colors.status.info,
                      }}
                    >
                      GATE INFO
                    </span>
                  </div>
                )}

                {/* Auto-Generated Light & Dark Variants Preview */}
                {draftTheme.colors.lightVariant && draftTheme.colors.darkVariant && (
                  <div className="grid grid-cols-2 gap-2 pt-1 text-[10px]">
                    <button
                      type="button"
                      onClick={() => {
                        setGenMode('light');
                        applyDraftChange(switchThemeModeWithVariants(draftTheme, 'light'));
                      }}
                      className="p-2 rounded-xl border text-left cursor-pointer"
                      style={{
                        backgroundColor: draftTheme.colors.lightVariant.surface,
                        color: draftTheme.colors.lightVariant.text,
                        borderColor: draftTheme.colors.lightVariant.border,
                      }}
                    >
                      <div className="font-bold flex items-center justify-between">
                        <span>Light Variant</span>
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: draftTheme.colors.lightVariant.primary }}
                        />
                      </div>
                      <div className="opacity-75 mt-0.5">WCAG AA Light UI</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setGenMode('dark');
                        applyDraftChange(switchThemeModeWithVariants(draftTheme, 'dark'));
                      }}
                      className="p-2 rounded-xl border text-left cursor-pointer"
                      style={{
                        backgroundColor: draftTheme.colors.darkVariant.surface,
                        color: draftTheme.colors.darkVariant.text,
                        borderColor: draftTheme.colors.darkVariant.border,
                      }}
                    >
                      <div className="font-bold flex items-center justify-between">
                        <span>Dark Variant</span>
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: draftTheme.colors.darkVariant.primary }}
                        />
                      </div>
                      <div className="opacity-75 mt-0.5">WCAG AA Dark UI</div>
                    </button>
                  </div>
                )}
              </div>

              {/* Quick Theme Style Chips (20 Presets) */}
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-[var(--theme-text)]">Quick Style Presets</div>
                <div className="flex flex-wrap gap-1.5">
                  {THEME_STYLE_PRESETS.map((preset) => (
                    <button
                      key={preset.style}
                      type="button"
                      onClick={() => {
                        setGenStyle(preset.style);
                        setGenMode(preset.defaultMode);
                        const generated = generateSmartTheme({
                          name: genName.trim() || preset.style,
                          style: preset.style,
                          seedColor: genSeedInput.trim() || preset.defaultSeed,
                          mode: preset.defaultMode,
                          baseTheme: { id: draftTheme.id, isBuiltIn: false },
                        });
                        applyDraftChange(generated);
                        setHasGeneratedPreview(true);
                      }}
                      className={`px-2 py-1 rounded-lg border text-[10px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                        genStyle === preset.style
                          ? 'bg-[#059669]/15 border-[#059669] text-[#059669] font-bold'
                          : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)] hover:bg-[var(--theme-hover)]'
                      }`}
                    >
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: preset.defaultSeed }}
                      />
                      <span>{preset.style}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Font Selection (Safe Non-Color Layout Controls) */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-[var(--theme-text)]">Typography &amp; Layout</div>
                <div className="space-y-1.5">
                  <div className="px-3 py-2 rounded-2xl bg-[var(--theme-card)] border border-[var(--theme-border)] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-base font-bold">Aa</span>
                      <div className="min-w-0">
                        <div className="text-[10px] text-[var(--theme-text-secondary)]">Headline Font</div>
                        <select
                          value={draftTheme.typography.headline}
                          onChange={(e) =>
                            applyDraftChange({
                              ...draftTheme,
                              typography: { ...draftTheme.typography, headline: e.target.value },
                            })
                          }
                          className="bg-transparent text-xs font-semibold outline-none cursor-pointer"
                        >
                          {HEADLINE_FONT_OPTIONS.map((f) => (
                            <option key={f} value={f}>
                              {f}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="px-3 py-2 rounded-2xl bg-[var(--theme-card)] border border-[var(--theme-border)] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-base font-medium">Aa</span>
                      <div className="min-w-0">
                        <div className="text-[10px] text-[var(--theme-text-secondary)]">Body Font</div>
                        <select
                          value={draftTheme.typography.body}
                          onChange={(e) =>
                            applyDraftChange({
                              ...draftTheme,
                              typography: { ...draftTheme.typography, body: e.target.value },
                            })
                          }
                          className="bg-transparent text-xs font-semibold outline-none cursor-pointer"
                        >
                          {BODY_FONT_OPTIONS.map((f) => (
                            <option key={f} value={f}>
                              {f}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="px-3 py-2 rounded-2xl bg-[var(--theme-card)] border border-[var(--theme-border)] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-sm font-mono font-bold">Aa</span>
                      <div className="min-w-0">
                        <div className="text-[10px] text-[var(--theme-text-secondary)]">Data Grid Font</div>
                        <select
                          value={draftTheme.typography.mono}
                          onChange={(e) =>
                            applyDraftChange({
                              ...draftTheme,
                              typography: { ...draftTheme.typography, mono: e.target.value },
                            })
                          }
                          className="bg-transparent text-xs font-semibold font-mono outline-none cursor-pointer"
                        >
                          {MONO_FONT_OPTIONS.map((f) => (
                            <option key={f} value={f}>
                              {f}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Radius, Spacing & Shadow Style */}
              <div className="space-y-2 p-3 rounded-2xl bg-[var(--theme-card)] border border-[var(--theme-border)]">
                <div className="text-xs font-bold text-[var(--theme-text)]">Radius</div>
                <div className="space-y-2 text-xs">
                  <label className="flex items-center justify-between gap-3">
                    <span className="text-[var(--theme-text-secondary)]">Card ({draftTheme.radius.card}px)</span>
                    <input
                      type="range"
                      min={0}
                      max={24}
                      value={draftTheme.radius.card}
                      onChange={(e) =>
                        applyDraftChange({
                          ...draftTheme,
                          radius: { ...draftTheme.radius, card: Number(e.target.value) },
                        })
                      }
                      className="w-36 accent-[#059669] cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3">
                    <span className="text-[var(--theme-text-secondary)]">Button ({draftTheme.radius.button}px)</span>
                    <input
                      type="range"
                      min={0}
                      max={24}
                      value={draftTheme.radius.button}
                      onChange={(e) =>
                        applyDraftChange({
                          ...draftTheme,
                          radius: { ...draftTheme.radius, button: Number(e.target.value) },
                        })
                      }
                      className="w-36 accent-[#059669] cursor-pointer"
                    />
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-2xl bg-[var(--theme-card)] border border-[var(--theme-border)] space-y-1">
                  <div className="text-[11px] font-bold">Spacing</div>
                  <select
                    value={draftTheme.spacing}
                    onChange={(e) =>
                      applyDraftChange({
                        ...draftTheme,
                        spacing: e.target.value as DesignSpacingMode,
                      })
                    }
                    className="w-full bg-transparent text-xs font-semibold outline-none capitalize cursor-pointer"
                  >
                    {SPACING_OPTIONS.map((sp) => (
                      <option key={sp} value={sp}>
                        {sp}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="p-2.5 rounded-2xl bg-[var(--theme-card)] border border-[var(--theme-border)] space-y-1">
                  <div className="text-[11px] font-bold">Shadow Style</div>
                  <select
                    value={draftTheme.shadow.style}
                    onChange={(e) =>
                      applyDraftChange({
                        ...draftTheme,
                        shadow: { style: e.target.value as DesignShadowStyle },
                      })
                    }
                    className="w-full bg-transparent text-xs font-semibold outline-none capitalize cursor-pointer"
                  >
                    {SHADOW_OPTIONS.map((sh) => (
                      <option key={sh} value={sh}>
                        {sh}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* VIEW 2B: DESIGN.md MARKDOWN/YAML EDITOR */}
          {studioView === 'editor' && editorTab === 'design_md' && (
            <div className="flex-1 flex flex-col p-3.5 space-y-2.5 overflow-hidden">
              <div className="flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <FileText className="w-3.5 h-3.5 text-[#059669]" />
                  <span>DESIGN.md</span>
                  <span title="Edit YAML frontmatter directly and click Validate & Sync">
                    <Info className="w-3.5 h-3.5 text-[var(--theme-text-secondary)]" />
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handlePasteMarkdown}
                    className="px-2 py-1 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                    title="Paste theme from clipboard"
                  >
                    <ClipboardPaste className="w-3 h-3" />
                    <span>Paste</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyMarkdown}
                    className="px-2 py-1 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                    title="Copy DESIGN.md"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Copy</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGenerateSmartTheme(variantOffset + 1)}
                    className="px-2 py-1 rounded-lg bg-[#059669]/15 hover:bg-[#059669]/25 text-[#059669] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    title="Regenerate WCAG AA theme"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Regenerate</span>
                  </button>
                </div>
              </div>

              <textarea
                value={markdownText}
                onChange={(e) => {
                  const val = e.target.value;
                  setMarkdownText(val);
                  const res = parseAndValidateDesignTheme(val, draftTheme.id);
                  if (res.valid && res.theme) {
                    setDraftTheme({
                      ...res.theme,
                      id: draftTheme.id,
                      isBuiltIn: draftTheme.isBuiltIn,
                    });
                    setMarkdownStatus({ type: 'ok', message: 'Live preview synced' });
                  } else {
                    setMarkdownStatus({
                      type: 'error',
                      message: res.errors[0] || 'Check YAML syntax',
                    });
                  }
                }}
                spellCheck={false}
                className="flex-1 w-full p-3 rounded-2xl bg-[var(--theme-card)] border border-[var(--theme-border)] focus:border-[#059669] font-mono text-xs leading-relaxed outline-none resize-none"
              />

              {markdownStatus && (
                <div
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-medium shrink-0 ${
                    markdownStatus.type === 'ok'
                      ? 'bg-[#059669]/15 text-[#059669]'
                      : 'bg-rose-500/15 text-rose-500'
                  }`}
                >
                  {markdownStatus.message}
                </div>
              )}

              <button
                type="button"
                onClick={() => handleApplyMarkdownEdit(markdownText)}
                className="w-full py-2 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-xs font-bold cursor-pointer shrink-0"
              >
                Validate &amp; Sync Theme
              </button>
            </div>
          )}

          {/* VIEW 3: IMPORT THEME */}
          {studioView === 'import' && (
            <div className="flex-1 flex flex-col p-3.5 space-y-3 overflow-y-auto">
              <input
                ref={fileInputRef}
                type="file"
                accept=".md,.txt,.json"
                onChange={handleImportFile}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="p-4 rounded-2xl border-2 border-dashed border-[var(--theme-border)] hover:border-[#059669] bg-[var(--theme-card-secondary)]/60 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer transition-colors"
              >
                <Upload className="w-5 h-5 text-[#059669]" />
                <span className="text-xs font-bold">Upload .md, .txt, or .json</span>
                <span className="text-[11px] text-[var(--theme-text-secondary)]">
                  Auto-validates contrast, typography, radius, and shadows before applying
                </span>
              </button>

              <div className="flex-1 flex flex-col space-y-1.5 min-h-[200px]">
                <label className="text-xs font-bold">Or Paste DESIGN.md / JSON Content</label>
                <textarea
                  value={importText}
                  onChange={(e) => validateImportContent(e.target.value)}
                  placeholder={`---\nname: Concourse B\nstyle: Airport Modern\ncolors:\n  primary: "#0066FF"\n---`}
                  spellCheck={false}
                  className="flex-1 w-full p-3 rounded-2xl bg-[var(--theme-card)] border border-[var(--theme-border)] font-mono text-xs outline-none resize-none"
                />
              </div>

              {importErrors.length > 0 && (
                <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-500 text-xs space-y-1">
                  {importErrors.map((err, i) => (
                    <div key={i}>• {err}</div>
                  ))}
                </div>
              )}

              {importValidatedTheme && (
                <div className="p-2.5 rounded-xl bg-[#059669]/15 border border-[#059669]/30 text-[#059669] text-xs flex items-center justify-between gap-2">
                  <span>
                    Validated: <strong>{importValidatedTheme.name}</strong> ({importValidatedTheme.mode})
                  </span>
                  <ColorWheelBadge
                    primary={importValidatedTheme.colors.primary}
                    secondary={importValidatedTheme.colors.secondary}
                    tertiary={importValidatedTheme.colors.tertiary}
                    size={22}
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  disabled={!importValidatedTheme}
                  onClick={() => handleConfirmImport(false)}
                  className="py-2 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-xs font-bold disabled:opacity-40 cursor-pointer"
                >
                  Save to My Themes
                </button>
                <button
                  type="button"
                  disabled={!importValidatedTheme}
                  onClick={() => handleConfirmImport(true)}
                  className="py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                >
                  Import &amp; Apply
                </button>
              </div>
            </div>
          )}

          {/* BOTTOM STICKY SAVE BAR IN EDITOR */}
          {studioView === 'editor' && (
            <div className="p-3 border-t border-[var(--theme-border)] bg-[var(--theme-surface)] space-y-2 shrink-0">
              {isSaveAsOpen && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={saveAsName}
                    onChange={(e) => setSaveAsName(e.target.value)}
                    placeholder="New theme name..."
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveAsSubmit();
                    }}
                    autoFocus
                    className="flex-1 px-2.5 py-1.5 rounded-xl bg-[var(--theme-input-bg)] border border-[var(--theme-border)] text-xs outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSaveAsSubmit}
                    className="px-3 py-1.5 rounded-xl bg-[#059669] text-white text-xs font-bold cursor-pointer"
                  >
                    Create
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsSaveAsOpen(false)}
                    className="p-1.5 rounded-xl hover:bg-[var(--theme-hover)] text-xs cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={handleSaveTheme}
                  className="py-2 rounded-full bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-xs font-bold cursor-pointer"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSaveAsName(`${genName.trim() || draftTheme.name} Copy`);
                    setIsSaveAsOpen((prev) => !prev);
                  }}
                  className="py-2 rounded-full bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-xs font-bold cursor-pointer"
                >
                  Save As
                </button>
                <button
                  type="button"
                  onClick={handleSaveAndApply}
                  className="col-span-1 py-2 px-1 rounded-full bg-[#059669] hover:bg-[#047857] text-white text-[11px] font-bold cursor-pointer truncate"
                >
                  Save &amp; Apply
                </button>
                <button
                  type="button"
                  onClick={() => {
                    downloadDesignMdFile(draftTheme);
                    showToast(`Downloaded ${draftTheme.name}.md`);
                  }}
                  className="py-2 rounded-full bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                  title="Download ThemeName.md"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      </aside>
  );

  if (isFloatingWindow) {
    const overlays = (
      <>
        <DesignStudioLivePreview
          theme={draftTheme}
          isOpen={isLivePreviewOpen}
          onClose={() => setIsLivePreviewOpen(false)}
        />
        <DesignModeOverlay
          isActive={isDesignMode}
          theme={draftTheme}
          onUpdateOverride={handleUpdateComponentOverride}
          onUpdateElementOverride={handleUpdateElementOverride}
          onExit={() => setIsDesignMode(false)}
        />
      </>
    );
    return (
      <>
        {renderStudioPanel()}
        {typeof document !== 'undefined' ? createPortal(overlays, document.body) : overlays}
      </>
    );
  }

  return (
    <>
      {/* LEFT FLOATING COLLAPSED BUTTON: 🎨 (Vertically Centered, Always Visible, Draggable, Glassmorphism) */}
      {!isOpen && (
        <div
          data-design-studio="true"
          style={{ left: `${pillPos.x}px`, top: `${pillPos.y}px` }}
          onPointerDown={(e) => {
            dragStateRef.current = {
              dragging: true,
              moved: false,
              startX: e.clientX,
              startY: e.clientY,
              origX: pillPos.x,
              origY: pillPos.y,
            };
          }}
          className="fixed z-[9998] flex flex-col items-center gap-1.5 p-1.5 rounded-full bg-[var(--theme-surface)]/80 backdrop-blur-xl border border-[var(--theme-border)] shadow-2xl select-none touch-none"
        >
          <button
            type="button"
            onClick={() => {
              if (dragStateRef.current.moved) return;
              setIsOpen(true);
            }}
            className="w-11 h-11 rounded-full bg-gradient-to-br from-[#059669] to-[#0284C7] text-white flex items-center justify-center text-xl shadow-md hover:scale-105 transition-transform cursor-grab active:cursor-grabbing"
            title="Open DESIGN.md Theme Studio (Drag to move)"
            aria-label="Open DESIGN.md Studio"
          >
            🎨
          </button>

          <button
            type="button"
            onClick={() => {
              if (dragStateRef.current.moved) return;
              handleToggleDesignMode();
            }}
            className={`w-9 h-9 rounded-full flex items-center justify-center text-xs transition-all cursor-pointer border ${
              isDesignMode
                ? 'bg-[#D97706] text-white border-[#D97706] shadow-md'
                : 'bg-[var(--theme-card-secondary)]/90 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] border-[var(--theme-border)]'
            }`}
            title={isDesignMode ? 'Disable Design Mode' : 'Enable Design Mode Inspector'}
            aria-label="Toggle Design Mode"
          >
            <Paintbrush className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {isOpen && (
        <>
          {renderStudioPanel()}
          <DesignStudioLivePreview
            theme={draftTheme}
            isOpen={isLivePreviewOpen}
            onClose={() => setIsLivePreviewOpen(false)}
          />
          <DesignModeOverlay
            isActive={isDesignMode}
            theme={draftTheme}
            onUpdateOverride={handleUpdateComponentOverride}
            onUpdateElementOverride={handleUpdateElementOverride}
            onExit={() => setIsDesignMode(false)}
          />
        </>
      )}
    </>
  );
};
