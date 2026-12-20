/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { DxbRawFlight } from '../../types/flight';
import {
  PlacardMode,
  PlacardFormState,
  PlacardType,
  PlacardStylingSettings,
  DEFAULT_PLACARD_STYLING,
  SavedArrangement,
  FloatingWindowState,
  FlightPlacardEntry,
  getEffectivePageAssignment,
  getPlacardLayoutFlightCount,
  resolvePlacardLayoutFontMaxUpdate,
} from '../../types/placard';
import { PlacardModeSelector } from './PlacardModeSelector';
import { PlacardPreview } from './PlacardPreview';
import { PlacardNotesBackSide } from './PlacardNotesBackSide';
import { PlacardSettingsModal } from './PlacardSettingsModal';
import { PlacardSettingsPanel } from './PlacardSettingsPanel';

import { PassengerNamePlacardForm } from './forms/PassengerNamePlacardForm';
import { PlacardGridTableForm } from './forms/PlacardGridTableForm';
import { PlacardPrintService } from '../../services/PlacardPrintService';
import { DestinationLookupService } from '../../services/DestinationLookupService';
import { GateSynchronizationService } from '../../services/GateSynchronizationService';
import { FlightNormalizationLookupService } from '../../services/FlightNormalizationLookupService';
import { FlightRoutingService } from '../../services/FlightRoutingService';
import { WorkspaceSettingsService } from '../../services/WorkspaceSettingsService';
import { ECCOperationsService } from '../../services/eccOperationsService';
import { useDXBTheme } from '../../utils/themeSystem';
import {
  usePlacardPrefillFlight,
  usePlacardPrefillArrangement,
  usePlacardLayoutOverride,
  setPlacardActiveFlights,
  useActivePlacardState,
} from '../../utils/liveFlightsStore';
import {
  RotateCcw,
  Printer,
  Maximize2,
  Minimize2,
  Eye,
  EyeOff,
  Sliders,
  Settings,
  Type,
  ArrowLeftRight,
  Layout,
  Minus,
  Plus,
  FileText,
  Sparkles,
  Users,
  ChevronLeft,
  ChevronRight,
  AlignLeft,
  AlignCenter,
} from 'lucide-react';

interface PagingPlacardToolProps {
  windowId: string;
  windowState?: FloatingWindowState;
  onClose: () => void;
  liveFlights?: DxbRawFlight[];
  registerUnsavedChecker?: (windowId: string, checker: () => boolean) => void;
  unregisterUnsavedChecker?: (windowId: string) => void;
}

const createDefaultGridFormState = (): PlacardFormState => ({
  inboundFlight: 'EK0184',
  placardType: 'CONNECTIONS',
  remarks: '',
  flights: [
    {
      airlineCode: 'EK',
      flightNumber: 'EK302',
      destinationCode: 'PVG',
      fullDestination: 'SHANGHAI',
      gate: 'C13',
      passengerInfo: '',
    },
    {
      airlineCode: 'EK',
      flightNumber: 'EK538',
      destinationCode: 'AMD',
      fullDestination: 'AHMEDABAD',
      gate: 'b20',
      passengerInfo: 'y1',
    },
    {
      airlineCode: 'EK',
      flightNumber: 'EK717',
      destinationCode: 'NBO',
      fullDestination: 'NAIROBI',
      gate: 'c20',
      passengerInfo: 'y13',
    },
    {
      airlineCode: 'EK',
      flightNumber: 'EK414',
      destinationCode: 'SYD/CHC',
      fullDestination: 'SYDNEY, CHRISTCHURCH',
      gate: 'a20',
      passengerInfo: 'y18',
    },
  ],
  passengerName: '',
  passengerTitle: '',
});

const createDefaultFormState = (): PlacardFormState => ({
  inboundFlight: 'EK0184',
  placardType: 'CONNECTIONS',
  remarks: '',
  flights: [
    {
      airlineCode: 'EK',
      flightNumber: '',
      destinationCode: '',
      fullDestination: '',
      gate: '',
      passengerInfo: '',
    },
    {
      airlineCode: 'EK',
      flightNumber: '',
      destinationCode: '',
      fullDestination: '',
      gate: '',
      passengerInfo: '',
    },
    {
      airlineCode: 'EK',
      flightNumber: '',
      destinationCode: '',
      fullDestination: '',
      gate: '',
      passengerInfo: '',
    },
    {
      airlineCode: 'EK',
      flightNumber: '',
      destinationCode: '',
      fullDestination: '',
      gate: '',
      passengerInfo: '',
    },
  ],
  passengerName: '',
  passengerTitle: '',
});

export const PagingPlacardTool: React.FC<PagingPlacardToolProps> = ({
  windowId,
  windowState,
  onClose,
  liveFlights = [],
  registerUnsavedChecker,
  unregisterUnsavedChecker,
}) => {
  useDXBTheme();

  // Container ref & measured dimensions for responsive logic
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState<number>(() => {
    if (typeof window !== 'undefined') return window.innerWidth;
    return 1200;
  });

  useEffect(() => {
    if (!containerRef.current) return;
    let lastWidth = Math.round(containerRef.current.clientWidth);
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const newWidth = Math.round(entry.contentRect.width);
        if (newWidth > 0 && Math.abs(newWidth - lastWidth) >= 4) {
          lastWidth = newWidth;
          setContainerWidth(newWidth);
        }
      }
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  const [sharedGridState, setSharedGridState] = useActivePlacardState();
  const [paxState, setPaxState] = useState<PlacardFormState>(() => createDefaultFormState());

  const [currentMode, setCurrentMode] = useState<PlacardMode>(() => {
    const saved = WorkspaceSettingsService.loadPlacardActiveState();
    const mode = saved?.currentMode as PlacardMode;
    if (mode === 'GRID_TABLE' || mode === 'PASSENGER_NAME') {
      return mode;
    }
    return 'GRID_TABLE';
  });

  // Placard live styling & positioning settings
  const [stylingSettings, setStylingSettings] = useState<PlacardStylingSettings>(() =>
    WorkspaceSettingsService.loadPlacardStyling()
  );
  const stylingSettingsRef = useRef(stylingSettings);
  stylingSettingsRef.current = stylingSettings;
  const layoutFlightCountRef = useRef(0);
  const [savedArrangements, setSavedArrangements] = useState<SavedArrangement[]>(() =>
    WorkspaceSettingsService.loadSavedArrangements()
  );
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState<boolean>(false);

  // Active panel tab in left section: 'form' vs 'settings'
  const [activePanelTab, setActivePanelTab] = useState<'form' | 'settings'>('form');

  const activeState = currentMode === 'PASSENGER_NAME' ? paxState : sharedGridState;

  // Mobile / compact tab toggle: 'form' vs 'preview'
  const [mobileTab, setMobileTab] = useState<'form' | 'preview'>('form');

  // Enlarge preview modal state
  const [isEnlargedPreview, setIsEnlargedPreview] = useState<boolean>(false);

  // Clear confirmation modal state
  const [showClearConfirm, setShowClearConfirm] = useState<boolean>(false);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [previewSide, setPreviewSide] = useState<'front' | 'back'>('front');

  // Effective window & container width calculation
  const isWindowMaximized = Boolean(windowState?.isMaximized);
  const effectiveWidth = isWindowMaximized
    ? (typeof window !== 'undefined' ? window.innerWidth : containerWidth)
    : (windowState?.width ?? containerWidth);

  // When restored/small window, show flight filling form only (isPreviewVisible = false).
  // When maximized full screen via Alt+Enter, show all (isPreviewVisible = true).
  const [isPreviewVisible, setIsPreviewVisible] = useState<boolean>(isWindowMaximized);

  useEffect(() => {
    setIsPreviewVisible(isWindowMaximized);
  }, [isWindowMaximized]);

  const updateActiveState = (newState: PlacardFormState) => {
    if (currentMode === 'PASSENGER_NAME') {
      setPaxState(newState);
    } else {
      setSharedGridState(newState);
    }
  };

  const [prefillFlight, setPrefillFlight] = usePlacardPrefillFlight();

  // Populate flight when sent from Plan Excel tool
  useEffect(() => {
    if (prefillFlight) {
      const flightNum = prefillFlight.flightNumber || '';
      const airline = prefillFlight.airlineCode_iata || 'EK';
      const isArrival = prefillFlight.arrivalDepartureFlag === 'A' || prefillFlight.aviation === 'arrival';
      const resolvedRouting = !isArrival ? FlightRoutingService.resolveFlightRecord(prefillFlight) : null;
      const rawDest =
        prefillFlight.destination_iata || prefillFlight.origin_iata || '';
      const dest =
        resolvedRouting && resolvedRouting.canonicalRouting && resolvedRouting.canonicalRouting !== '____'
          ? resolvedRouting.canonicalRouting
          : rawDest;
      const gate = prefillFlight.gateNumber || '';
      const fullDest =
        (resolvedRouting &&
        resolvedRouting.fullDestinationDisplay &&
        resolvedRouting.fullDestinationDisplay !== 'Destination Not Available'
          ? resolvedRouting.fullDestinationDisplay
          : '') ||
        prefillFlight.destinationName ||
        prefillFlight.originName ||
        DestinationLookupService.lookup(rawDest);

      const base = sharedGridState || createDefaultFormState();
      const current = { ...base, flights: Array.isArray(base.flights) ? base.flights : [] };
      const isMisconnect = current.placardType === 'MISCONNECT';
      const newFlights = [...current.flights];
      const rawNum = flightNum.replace(/\s+/g, '').toUpperCase();
      const canonicalLive = FlightNormalizationLookupService.normalizeLiveFlightKey({
        flightNumber: rawNum,
        airlineCode_iata: airline,
      });
      const upperAir = airline.toUpperCase();
      const resolvedKey = canonicalLive || (rawNum.startsWith(upperAir) ? rawNum : `${upperAir}${rawNum}`);
      const numericPart = resolvedKey.startsWith(upperAir) ? resolvedKey.slice(upperAir.length) : resolvedKey.replace(/^[A-Z]+/i, '');
      const displayFlt = FlightNormalizationLookupService.formatDisplayNumericDigits(numericPart, upperAir);
      const entry = {
        airlineCode: upperAir,
        flightNumber: displayFlt,
        destinationCode: dest,
        fullDestination: fullDest,
        gate: isMisconnect ? '' : DestinationLookupService.normalizeGate(gate),
        isManualGateOverride: false,
        liveGateConflict: undefined,
        recordId: (prefillFlight as any).aodbUniqueField || undefined,
        passengerInfo: '',
      };

      if (newFlights.length > 0 && !newFlights[0].flightNumber) {
        newFlights[0] = entry;
      } else {
        newFlights.unshift(entry);
      }

      setSharedGridState({
        ...current,
        flights: newFlights,
      });

      setPrefillFlight(null);
    }
  }, [prefillFlight, sharedGridState, setPrefillFlight, setSharedGridState]);

  const sharedGridStateRef = useRef(sharedGridState);
  sharedGridStateRef.current = sharedGridState;
  const liveFlightsRef = useRef(liveFlights);
  liveFlightsRef.current = liveFlights;

  useEffect(() => {
    const syncOpenPlacardRoutings = () => {
      const current = sharedGridStateRef.current;
      if (!current || !Array.isArray(current.flights) || current.flights.length === 0) return;

      let changed = false;
      const nextFlights = current.flights.map((entry) => {
        if (!entry) return entry;
        // Preserve manual operator destination edits across routing sync & live feed updates
        if (entry.isManualDestinationOverride) {
          return entry;
        }
        const rawFlight = (entry.flightNumber || '').trim();
        // Preserve manual pair/multi-flight text rows (e.g. '414-416') and blank entries
        if (!rawFlight || rawFlight.includes('-') || rawFlight.includes('/')) {
          return entry;
        }
        const [reResolved] = FlightRoutingService.reResolvePlacardEntries([entry], liveFlightsRef.current);
        if (
          reResolved &&
          reResolved.destinationCode &&
          reResolved.destinationCode !== '____' &&
          (reResolved.destinationCode !== entry.destinationCode || reResolved.fullDestination !== entry.fullDestination)
        ) {
          changed = true;
          return reResolved;
        }
        return entry;
      });

      if (changed) {
        setSharedGridState({
          ...current,
          flights: nextFlights,
        });
      }
    };

    syncOpenPlacardRoutings();
    return FlightRoutingService.subscribe(syncOpenPlacardRoutings);
  }, [setSharedGridState]);

  // Authoritative gate synchronization: automatic rows follow the Departures Live Feed;
  // deliberate manual gate overrides are preserved and flagged with a live conflict warning.
  useEffect(() => {
    GateSynchronizationService.synchronizeAllPlacardGates();
    return GateSynchronizationService.subscribe(() => {
      GateSynchronizationService.synchronizeAllPlacardGates();
    });
  }, []);

  const [prefillArrangement, setPrefillArrangement] = usePlacardPrefillArrangement();

  useEffect(() => {
    if (prefillArrangement) {
      const matchInbound = prefillArrangement.name.match(/I\/B\s*([A-Z0-9]+)/i);
      const inbound = prefillArrangement.inboundFlight || (matchInbound ? matchInbound[1] : '');
      const updatedGrid = {
        ...createDefaultGridFormState(),
        inboundFlight: inbound,
        remarks: prefillArrangement.remarks || '',
        placardType: prefillArrangement.placardType || 'CONNECTIONS',
        flights: Array.isArray(prefillArrangement.flights) ? prefillArrangement.flights : [],
      };
      setSharedGridState(updatedGrid);
      if (prefillArrangement.stylingSettings) {
        // Preserve saved customization on the loaded arrangement; record its layout so defaults do not overwrite it.
        const preservedStyling: PlacardStylingSettings = {
          ...prefillArrangement.stylingSettings,
          fontMaxDefaultsLayout: getPlacardLayoutFlightCount(prefillArrangement.flights),
        };
        stylingSettingsRef.current = preservedStyling;
        setStylingSettings(preservedStyling);
        WorkspaceSettingsService.savePlacardStyling(preservedStyling);
      }
      setCurrentMode('GRID_TABLE');
      setPrefillArrangement(null);
    }
  }, [prefillArrangement, setPrefillArrangement, setSharedGridState]);

  // Listen for Auto-Adjusting Layout updates from Control Settings
  // (Applies font scaling, orientation, badge positions WITHOUT modifying flight rows)
  const [layoutOverride, setLayoutOverride] = usePlacardLayoutOverride();

  useEffect(() => {
    if (layoutOverride) {
      const currentLayoutCount = layoutFlightCountRef.current;
      const nextStyling: PlacardStylingSettings = {
        ...layoutOverride,
        ...(currentLayoutCount > 0 ? { fontMaxDefaultsLayout: currentLayoutCount } : {}),
      };
      stylingSettingsRef.current = nextStyling;
      setStylingSettings(nextStyling);
      WorkspaceSettingsService.savePlacardStyling(nextStyling);
      setLayoutOverride(null);
    }
  }, [layoutOverride, setLayoutOverride]);

  // Synchronize active flights to live store so Control Settings Designer can preview with real data
  const serializedActiveFlights = useMemo(() => {
    return JSON.stringify(activeState?.flights || []);
  }, [activeState?.flights]);

  useEffect(() => {
    if (activeState && Array.isArray(activeState.flights)) {
      setPlacardActiveFlights(activeState.flights);
    } else {
      setPlacardActiveFlights([]);
    }
  }, [serializedActiveFlights]);

  // Check if current form has data
  const isFormDirty = useCallback((): boolean => {
    const s = activeState || createDefaultFormState();
    if (s.inboundFlight?.trim()) return true;
    if (s.remarks?.trim()) return true;
    if (s.notes?.trim()) return true;
    if (s.passengerName?.trim()) return true;
    const isMisconnect = s.placardType === 'MISCONNECT';
    const flts = Array.isArray(s.flights) ? s.flights : [];
    return flts.some(
      (f) =>
        f?.flightNumber?.trim() ||
        f?.destinationCode?.trim() ||
        f?.fullDestination?.trim() ||
        f?.isManualDestinationOverride ||
        (!isMisconnect && f?.gate?.trim()) ||
        f?.passengerInfo?.trim()
    );
  }, [activeState]);

  // 10. DEBOUNCED PERSISTENCE ENGINE: Automatically save active placard state to localStorage
  // Prevents "Maximum update depth exceeded" by ensuring state saves are idempotent and guarded.
  const lastSavedStateRef = useRef<string>('');

  useEffect(() => {
    if (!activeState) return;
    
    const stateToSave = {
      inboundFlight: activeState.inboundFlight || '',
      placardType: activeState.placardType || 'CONNECTIONS',
      remarks: activeState.remarks || '',
      notes: activeState.notes || '',
      headerTitle: activeState.headerTitle || '',
      flights: Array.isArray(activeState.flights) ? activeState.flights : [],
      currentMode: currentMode,
    };

    const serialized = JSON.stringify(stateToSave);
    if (serialized !== lastSavedStateRef.current) {
      lastSavedStateRef.current = serialized;
      WorkspaceSettingsService.savePlacardActiveState(stateToSave);
    }
  }, [activeState, currentMode]);

  // Register unsaved changes checker for the FloatingWindowManager
  useEffect(() => {
    if (registerUnsavedChecker) {
      registerUnsavedChecker(windowId, isFormDirty);
    }
    return () => {
      if (unregisterUnsavedChecker) {
        unregisterUnsavedChecker(windowId);
      }
    };
  }, [windowId, isFormDirty, registerUnsavedChecker, unregisterUnsavedChecker]);

  // Clear action with user confirmation if fields contain data
  const handleClearClick = () => {
    if (isFormDirty()) {
      setShowClearConfirm(true);
    } else {
      performClear();
    }
  };

  const performClear = () => {
    const cleared = createDefaultFormState();
    if (currentMode === 'PASSENGER_NAME') {
      setPaxState(cleared);
    } else {
      setSharedGridState(cleared);
    }
    setShowClearConfirm(false);
  };

  // Quick FLT MAX Sizing Controls (maximum cap for flight & gate font scaling)
  const handleScaleDelta = (delta: number) => {
    setStylingSettings((prev) => {
      const nextScale = Math.min(200, Math.max(100, (prev.flightFontScale ?? 100) + delta));
      const updated = { ...prev, flightFontScale: nextScale };
      WorkspaceSettingsService.savePlacardStyling(updated);
      return updated;
    });
  };

  // Quick Side Rearrangement (Swap Form & Preview)
  const handleSwapPanels = () => {
    setStylingSettings((prev) => {
      const nextLayout: PlacardStylingSettings['splitLayout'] =
        prev.splitLayout === 'left-right'
          ? 'right-left'
          : prev.splitLayout === 'right-left'
          ? 'top-bottom'
          : 'left-right';
      const updated: PlacardStylingSettings = { ...prev, splitLayout: nextLayout };
      WorkspaceSettingsService.savePlacardStyling(updated);
      return updated;
    });
  };

  // Quick Orientation Toggle (Portrait vs Landscape)
  const handleToggleOrientation = () => {
    setStylingSettings((prev) => {
      const nextOrientation: PlacardStylingSettings['layoutOrientation'] =
        prev.layoutOrientation === 'portrait' ? 'landscape' : 'portrait';
      const updated: PlacardStylingSettings = { ...prev, layoutOrientation: nextOrientation };
      WorkspaceSettingsService.savePlacardStyling(updated);
      return updated;
    });
  };

  const [touchStartX, setTouchStartX] = useState<number | null>(null);

  const isMisconnect = activeState?.placardType === 'MISCONNECT';
  const rawFlights = Array.isArray(activeState.flights) ? activeState.flights : [];
  
  // A flight is valid if ANY operational data is populated
  const validFlights = rawFlights.filter((f) =>
    Boolean(
      f.destinationCode?.trim() ||
      f.flightNumber?.trim() ||
      f.fullDestination?.trim() ||
      f.isManualDestinationOverride ||
      (!isMisconnect && f.gate?.trim()) ||
      f.passengerInfo?.trim()
    )
  );

  const totalFlights = validFlights.length > 0 ? validFlights.length : (rawFlights.length > 0 ? 1 : 0);
  const layoutFlightCount = getPlacardLayoutFlightCount(rawFlights);
  layoutFlightCountRef.current = layoutFlightCount;

  // Auto-apply the default FLT MAX / DEST MAX values whenever the flight-count layout
  // changes (1, 2, 3 or 4 flights). Manual adjustments on the same layout are preserved.
  useEffect(() => {
    const updated = resolvePlacardLayoutFontMaxUpdate(stylingSettingsRef.current, layoutFlightCount);
    if (!updated) return;
    stylingSettingsRef.current = updated;
    setStylingSettings(updated);
    WorkspaceSettingsService.savePlacardStyling(updated);
  }, [layoutFlightCount]);

  const sourceFlights = useMemo(() => {
    return validFlights.length > 0 ? validFlights : rawFlights;
  }, [validFlights, rawFlights]);

  // Group sourceFlights by assigned page number (P1, P2, P3, P4, P5)
  const pageGroups = useMemo(() => {
    const map = new Map<number, Array<FlightPlacardEntry & { _originalIndex: number }>>();
    sourceFlights.forEach((flight, idx) => {
      const pageNum = getEffectivePageAssignment(flight, idx);
      if (!map.has(pageNum)) {
        map.set(pageNum, []);
      }
      map.get(pageNum)!.push({ ...flight, _originalIndex: idx });
    });
    return map;
  }, [sourceFlights]);

  const assignedPageNumbers = useMemo(() => {
    const nums = Array.from(pageGroups.keys()).sort((a, b) => a - b);
    return nums.length > 0 ? nums : [1];
  }, [pageGroups]);

  const totalPages = assignedPageNumbers.length;
  const maxAssignedPageNum = Math.max(...assignedPageNumbers, 1);

  // Safe active page calculation
  const safePageIndex = Math.min(Math.max(0, currentPage - 1), assignedPageNumbers.length - 1);
  const activePageNum = assignedPageNumbers[safePageIndex] || 1;
  const activePageFlights = pageGroups.get(activePageNum) || sourceFlights;

  // Touch swipe handlers for tablet and mobile
  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStartX(e.touches[0].clientX);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX === null) return;
    const deltaX = e.changedTouches[0].clientX - touchStartX;
    if (deltaX > 45) {
      // Swiped right -> go to previous page
      setCurrentPage((prev) => Math.max(1, prev - 1));
    } else if (deltaX < -45) {
      // Swiped left -> go to next page
      setCurrentPage((prev) => Math.min(totalPages, prev + 1));
    }
    setTouchStartX(null);
  };

  // Print action invoking PlacardPrintService for clean printing
  const handlePrint = () => {
    PlacardPrintService.printPlacard({
      mode: currentMode,
      state: activeState,
    }, stylingSettings);
  };

  // Split classes based on user's positioning settings
  const getSplitRatioClasses = () => {
    if (stylingSettings.splitRatio === '40-60') {
      return {
        form: 'w-[40%] shrink-0',
        preview: 'w-[60%] flex-1',
      };
    }
    if (stylingSettings.splitRatio === '60-40') {
      return {
        form: 'w-[60%] shrink-0',
        preview: 'w-[40%] flex-1',
      };
    }
    return {
      form: 'w-1/2 flex-1',
      preview: 'w-1/2 flex-1',
    };
  };

  const ratioClasses = getSplitRatioClasses();

  // Render Left Section: either Flight Form or Settings & Positioning Tools
  const renderFormSection = () => (
    <div
      className={`min-h-0 bg-[var(--theme-surface)] text-[var(--theme-text)] flex flex-col transition-all duration-200 h-full w-full ${
        isEnlargedPreview ? 'hidden' : 'flex'
      }`}
    >
      {activePanelTab === 'settings' ? (
        <div className="flex-1 min-h-0 overflow-y-auto">
          <PlacardSettingsPanel
            settings={stylingSettings}
            onChange={setStylingSettings}
            onClose={() => setActivePanelTab('form')}
            flightCount={layoutFlightCount}
          />
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
          {currentMode === 'GRID_TABLE' && (
            <PlacardGridTableForm
              state={activeState}
              onChange={updateActiveState}
              stylingSettings={stylingSettings}
              onUpdateStyling={setStylingSettings}
              liveFlights={liveFlights}
              isWindowMaximized={isWindowMaximized}
              onArrangementSaved={() => {
                setSavedArrangements(WorkspaceSettingsService.loadSavedArrangements());
              }}
            />
          )}

          {currentMode === 'PASSENGER_NAME' && (
            <PassengerNamePlacardForm state={activeState} onChange={updateActiveState} />
          )}
        </div>
      )}
    </div>
  );

  // Render Right Preview section with responsive page selector, thumbnails & touch swipe
  const renderPreviewSection = () => {
    if (!isPreviewVisible) return null;

    const paginatedState = { ...activeState, flights: activePageFlights };
    const firstOrigIdx = (activePageFlights[0] as any)?._originalIndex ?? 0;

    return (
      <div className="h-full overflow-y-auto bg-[var(--theme-bg)] text-[var(--theme-text)] flex flex-col items-center select-none w-full" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
          {/* Responsive Preview Controls Bar */}
          <div className="placard-card-container w-full max-w-4xl flex flex-col gap-2 mb-3 bg-[var(--theme-card)] border border-[var(--theme-border)] text-[var(--theme-text)] rounded-xl p-2.5 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
            <div className="flex items-center justify-between flex-wrap gap-2 text-xs font-mono">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setIsPreviewVisible(true);
                    setMobileTab('preview');
                    setIsEnlargedPreview(true);
                  }}
                  className="placard-interactive font-bold text-amber-500 hover:text-amber-400 uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-all duration-200 ease-in-out hover:scale-105"
                  title="Open Full-Screen Live Placard Preview"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Live Placard Preview
                </button>
                <span className="text-[11px] text-[var(--theme-text-secondary)] font-sans">
                  ({totalFlights} destination{totalFlights !== 1 ? 's' : ''} · P{activePageNum})
                </span>
              </div>
              
              {/* Page Selector */}
              {assignedPageNumbers.length > 1 && (
                <div className="placard-card-container flex items-center gap-1.5 bg-[var(--theme-card-secondary)] border-[var(--theme-border)] px-2 py-1 rounded-lg border shadow-lg transition-all duration-200 ease-in-out">
                  <button type="button" onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))} disabled={safePageIndex <= 0} className="placard-interactive p-1 rounded text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)] disabled:opacity-30 transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer" title="Previous Page">
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-xs font-mono font-bold text-amber-500 px-1">P{activePageNum} (Page {safePageIndex + 1} of {totalPages})</span>
                  <button type="button" onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))} disabled={safePageIndex >= totalPages - 1} className="placard-interactive p-1 rounded text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)] disabled:opacity-30 transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer" title="Next Page">
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              
              {/* Collapse Preview Button */}
              <div className="flex items-center gap-1.5 ml-auto">
                <button type="button" onClick={() => setIsPreviewVisible(false)} className="placard-interactive flex items-center gap-1 px-2.5 py-1 bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] border rounded text-xs font-bold shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer" title="Hide Preview Panel (Form Only Mode)">
                  <EyeOff className="w-3 h-3 text-cyan-400" />
                  <span className="hidden sm:inline">Hide Preview</span>
                </button>
              </div>
            </div>
          </div>

          {/* Live Placard Sheet Preview */}
          <div className="w-full max-w-4xl flex items-center justify-center">
            {previewSide === 'front' ? (
              <PlacardPreview
                mode={currentMode}
                state={paginatedState}
                settings={stylingSettings}
                isEnlarged={isEnlargedPreview}
                pageNumber={activePageNum}
                totalPages={maxAssignedPageNum}
                destinationStartIndex={firstOrigIdx + 1}
                isPrintVersion={false}
                liveFlights={liveFlights}
              />
            ) : (
              <PlacardNotesBackSide
                state={paginatedState}
                pageNumber={activePageNum}
                totalPages={maxAssignedPageNum}
                isPrintVersion={false}
              />
            )}
          </div>
        </div>
    );
  };

  return (
    <div
      ref={containerRef}
      data-placard-root="true"
      className="flex flex-col h-full w-full bg-[var(--theme-bg)] text-[var(--theme-text)] overflow-hidden select-text relative transition-all duration-200 ease-in-out"
    >
      {/* Top Mode Selector Bar with Saved Arrangements Pinned next to Auto Placard Live Feed */}
      {isWindowMaximized && (
        <PlacardModeSelector
          currentMode={currentMode}
          onSelectMode={(mode) => {
            setCurrentMode(mode);
            setMobileTab('form');
          }}
          savedArrangements={savedArrangements}
          onSelectSavedArrangement={(arr) => {
            updateActiveState({
              ...activeState,
              flights: arr.flights,
            });
          }}
        />
      )}

      {isWindowMaximized && (
        <div className="flex flex-col bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] shrink-0 text-xs font-mono select-none overflow-hidden">
          {/* Row 1: Styling & Positioning Controls (FLT Scale | DEST Scale | Form Left | Portrait | Print Notes On Back Side | Preview) */}
          <div className="flex items-center gap-4 px-3 py-2 border-b border-[var(--theme-border)]/50 flex-nowrap overflow-x-auto no-scrollbar">
            {/* Panel Tabs Switcher */}
            <div className="flex items-center gap-1 bg-[var(--theme-card-secondary)] p-1 rounded-xl border border-[var(--theme-border)] shrink-0">
              <button
                type="button"
                onClick={() => {
                  setActivePanelTab('form');
                  setMobileTab('form');
                }}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg font-bold text-xs transition-all cursor-pointer whitespace-nowrap ${
                  activePanelTab === 'form'
                    ? 'bg-amber-500 text-[var(--theme-on-warning)] font-black shadow-sm'
                    : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Flight Form</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActivePanelTab('settings');
                  setMobileTab('form');
                }}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg font-bold text-xs transition-all cursor-pointer whitespace-nowrap ${
                  activePanelTab === 'settings'
                    ? 'bg-gradient-to-r from-cyan-600 to-blue-600 text-[var(--theme-on-accent)] font-black shadow-sm border border-cyan-400/50'
                    : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                }`}
              >
                <Settings className="w-3.5 h-3.5 text-cyan-400" />
                <span>Settings & Positioning</span>
              </button>
            </div>

            {/* FLT Scale Control Group */}
            <div className="flex items-center gap-2 shrink-0 bg-[var(--theme-card-secondary)] px-2 py-1 rounded-lg border border-[var(--theme-border)]">
              <span className="text-[10px] text-[var(--theme-text-secondary)] font-bold uppercase whitespace-nowrap">FLT:</span>
              <div className="flex items-center gap-0.5">
                {(['sm', 'md', 'lg', 'xl', 'jumbo'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => {
                      const updated = { ...stylingSettings, flightFontSize: sz };
                      setStylingSettings(updated);
                      WorkspaceSettingsService.savePlacardStyling(updated);
                    }}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold uppercase transition-all cursor-pointer ${
                      stylingSettings.flightFontSize === sz
                        ? 'bg-amber-500 text-[var(--theme-on-warning)] font-black'
                        : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                    }`}
                  >
                    {sz === 'jumbo' ? 'MAX' : sz}
                  </button>
                ))}
              </div>
              <div className="w-px h-3 bg-[var(--theme-border)] mx-1" />
              <button
                type="button"
                onClick={() => handleScaleDelta(-5)}
                className="p-1 rounded hover:bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] transition-colors"
              >
                <Minus className="w-3 h-3" />
              </button>
              <span className="text-amber-300 font-bold font-mono text-[11px] min-w-[32px] text-center">
                {stylingSettings.flightFontScale ?? 100}%
              </span>
              <button
                type="button"
                onClick={() => handleScaleDelta(5)}
                className="p-1 rounded hover:bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] transition-colors"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>

            {/* DEST Scale Control Group */}
            <div className="flex items-center gap-2 shrink-0 bg-[var(--theme-card-secondary)] px-2 py-1 rounded-lg border border-[var(--theme-border)]">
              <span className="text-[10px] text-[var(--theme-text-secondary)] font-bold uppercase whitespace-nowrap">DEST:</span>
              <div className="flex items-center gap-0.5">
                {(['sm', 'md', 'lg', 'xl', 'jumbo'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => {
                      const updated = { ...stylingSettings, destFontSize: sz };
                      setStylingSettings(updated);
                      WorkspaceSettingsService.savePlacardStyling(updated);
                    }}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold uppercase transition-all cursor-pointer ${
                      stylingSettings.destFontSize === sz
                        ? 'bg-cyan-600 text-[var(--theme-on-accent)] font-black'
                        : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                    }`}
                  >
                    {sz === 'jumbo' ? 'MAX' : sz}
                  </button>
                ))}
              </div>
              <div className="w-px h-3 bg-[var(--theme-border)] mx-1" />
              <button
                type="button"
                onClick={() => {
                  setStylingSettings((prev) => {
                    const nextDestScale = Math.min(200, Math.max(75, (prev.destFontScale ?? 100) - 5));
                    const updated = { ...prev, destFontScale: nextDestScale };
                    WorkspaceSettingsService.savePlacardStyling(updated);
                    return updated;
                  });
                }}
                className="p-1 rounded hover:bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] transition-colors"
              >
                <Minus className="w-3 h-3" />
              </button>
              <span className="text-cyan-300 font-bold font-mono text-[11px] min-w-[32px] text-center">
                {stylingSettings.destFontScale ?? 100}%
              </span>
              <button
                type="button"
                onClick={() => {
                  setStylingSettings((prev) => {
                    const nextDestScale = Math.min(200, Math.max(75, (prev.destFontScale ?? 100) + 5));
                    const updated = { ...prev, destFontScale: nextDestScale };
                    WorkspaceSettingsService.savePlacardStyling(updated);
                    return updated;
                  });
                }}
                className="p-1 rounded hover:bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] transition-colors"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>

            {/* Layout Toggles Group */}
            <div className="flex items-center gap-1.5 shrink-0 bg-[var(--theme-card-secondary)] px-2 py-1 rounded-lg border border-[var(--theme-border)]">
              <button
                type="button"
                onClick={handleSwapPanels}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[var(--theme-card)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[var(--theme-text-secondary)] text-[10px] font-bold transition-colors whitespace-nowrap"
              >
                <ArrowLeftRight className="w-3 h-3 text-cyan-500" />
                <span>
                  {stylingSettings.splitLayout === 'left-right' ? 'Form Left' : 'Preview Left'}
                </span>
              </button>
              <button
                type="button"
                onClick={handleToggleOrientation}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--theme-card)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[var(--theme-text-secondary)] text-[10px] font-bold transition-colors whitespace-nowrap"
              >
                <Layout className="w-3 h-3 text-emerald-500" />
                <span>
                  {stylingSettings.layoutOrientation === 'portrait' ? 'Portrait' : 'Landscape'}
                </span>
              </button>
              <label className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[var(--theme-card)] border border-amber-500/30 text-[var(--theme-text-secondary)] text-[10px] font-bold cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={stylingSettings.printNotesOnBack !== false}
                  onChange={(e) => {
                    const updated = { ...stylingSettings, printNotesOnBack: e.target.checked };
                    setStylingSettings(updated);
                    WorkspaceSettingsService.savePlacardStyling(updated);
                  }}
                  className="w-3 h-3 accent-amber-500"
                />
                <span className="text-amber-500">Print Notes On Back Side</span>
              </label>
              <label className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[var(--theme-card)] border border-cyan-500/30 text-[var(--theme-text-secondary)] text-[10px] font-bold cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={Boolean(stylingSettings.rotateFrontPage180)}
                  onChange={(e) => {
                    const updated = {
                      ...stylingSettings,
                      rotateFrontPage180: e.target.checked,
                      userExplicitlyEnabled180: e.target.checked,
                    };
                    setStylingSettings(updated);
                    WorkspaceSettingsService.savePlacardStyling(updated);
                  }}
                  className="w-3 h-3 accent-cyan-500"
                />
                <span className="text-cyan-500">
                  {stylingSettings.rotateFrontPage180 ? 'Machine 180° Rotate: ON' : 'Preview: 0° View'}
                </span>
              </label>
            </div>
          </div>

          {/* Row 2: Action Row (Settings Modal | Clear | Preview | Print) */}
          <div className="flex items-center justify-between gap-4 px-3 py-2 flex-nowrap overflow-x-auto no-scrollbar">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsSettingsModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-cyan-500 border border-cyan-500/40 font-bold transition-all shadow-sm whitespace-nowrap"
              >
                <Settings className="w-3.5 h-3.5 text-cyan-500" />
                <span>Settings Modal</span>
              </button>
              <button
                type="button"
                onClick={handleClearClick}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] border border-[var(--theme-border)] font-bold transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
              <button
                type="button"
                onClick={() => setIsPreviewVisible((prev) => !prev)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-bold transition-all whitespace-nowrap ${
                  isPreviewVisible
                    ? 'bg-cyan-500/15 text-cyan-500 border-cyan-500/50 hover:bg-cyan-500/25'
                    : 'bg-cyan-600 text-[var(--theme-on-accent)] border-cyan-400/60 animate-pulse'
                }`}
              >
                {isPreviewVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{isPreviewVisible ? 'Hide Preview' : '👁 Show Preview'}</span>
              </button>
              {isPreviewVisible && (
                <button
                  type="button"
                  onClick={() => setIsEnlargedPreview((prev) => !prev)}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] border border-[var(--theme-border)] font-bold transition-colors whitespace-nowrap"
                >
                  {isEnlargedPreview ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  <span>{isEnlargedPreview ? 'Split' : 'Preview'}</span>
                </button>
              )}
            </div>

            {/* Flight Content Alignment Controls */}
            <div className="flex items-center gap-1 bg-[var(--theme-card-secondary)] p-1 rounded-lg border border-[var(--theme-border)] shrink-0">
              <span className="text-[10px] text-[var(--theme-text-secondary)] font-bold uppercase px-2 whitespace-nowrap">Alignment:</span>
              <button
                type="button"
                onClick={() => {
                  const updated: PlacardStylingSettings = { ...stylingSettings, contentAlignment: 'left' };
                  setStylingSettings(updated);
                  WorkspaceSettingsService.savePlacardStyling(updated);
                }}
                className={`px-3 py-1 rounded font-mono text-[10px] font-bold flex items-center gap-1.5 transition-colors ${
                  stylingSettings.contentAlignment === 'left'
                    ? 'bg-cyan-600 text-[var(--theme-on-accent)] font-black'
                    : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                }`}
              >
                <AlignLeft className="w-3 h-3" />
                <span>Left</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const updated: PlacardStylingSettings = { ...stylingSettings, contentAlignment: 'center' };
                  setStylingSettings(updated);
                  WorkspaceSettingsService.savePlacardStyling(updated);
                }}
                className={`px-3 py-1 rounded font-mono text-[10px] font-bold flex items-center gap-1.5 transition-colors ${
                  stylingSettings.contentAlignment === 'center'
                    ? 'bg-cyan-600 text-[var(--theme-on-accent)] font-black'
                    : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                }`}
              >
                <AlignCenter className="w-3 h-3" />
                <span>Center</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-2 px-6 py-2 rounded-lg bg-gradient-to-r from-amber-500 to-orange-600 text-[var(--theme-on-warning)] font-black shadow-[0_0_15px_rgba(245,158,11,0.3)] hover:from-amber-400 hover:to-orange-500 transition-all ml-auto whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              <span>Print ({totalPages} {totalPages === 1 ? 'Page' : 'Pages'})</span>
            </button>
          </div>
        </div>
      )}

      {/* 3. PREVIEW COLLAPSE MODE: Compact Preview Header when preview is collapsed */}
      {!isPreviewVisible && isWindowMaximized && (
        <div className="w-full bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] px-3.5 py-2 flex items-center justify-between flex-wrap gap-2 text-xs font-mono shrink-0 shadow-lg">
          {/* PREVIEW: PAGE X / Y */}
          <div className="flex items-center gap-2">
            <span className="font-bold text-amber-500 uppercase tracking-wider flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-amber-500" />
              PREVIEW: PAGE {currentPage} / {totalPages}
            </span>
            <span className="text-[11px] text-[var(--theme-text-secondary)] font-sans hidden sm:inline">
              ({totalFlights} destination{totalFlights !== 1 ? 's' : ''} · {totalPages} page{totalPages > 1 ? 's' : ''})
            </span>
          </div>

          {/* Navigation Controls: [Prev] [Current Page] [Next] and 👁 Show Preview */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1}
                className="px-2.5 py-1 bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] disabled:opacity-40 disabled:pointer-events-none rounded text-[var(--theme-text)] text-xs font-bold transition-colors cursor-pointer"
                title="Previous Page"
              >
                ◀ Prev
              </button>

              {/* Direct Current Page Buttons */}
              <div className="flex items-center gap-1">
                {Array.from({ length: totalPages }).map((_, idx) => {
                  const pNum = idx + 1;
                  const isCurrent = currentPage === pNum;
                  return (
                    <button
                      key={pNum}
                      type="button"
                      onClick={() => setCurrentPage(pNum)}
                      className={`min-w-[28px] h-7 px-1.5 rounded font-mono font-bold text-xs transition-all cursor-pointer ${
                        isCurrent
                          ? 'bg-amber-500 text-[var(--theme-on-warning)] font-black shadow-sm ring-1 ring-amber-400'
                          : 'bg-[var(--theme-card)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)] border border-[var(--theme-border)]'
                      }`}
                      title={`Go to Page ${pNum}`}
                    >
                      {pNum}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages}
                className="px-2.5 py-1 bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] disabled:opacity-40 disabled:pointer-events-none rounded text-[var(--theme-text)] text-xs font-bold transition-colors cursor-pointer"
                title="Next Page"
              >
                Next ▶
              </button>
            </div>

            {/* 👁 Show Preview button to restore preview panel */}
            <button
              type="button"
              onClick={() => setIsPreviewVisible(true)}
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-[var(--theme-on-accent)] font-mono font-bold text-xs transition-all shadow-md cursor-pointer border border-cyan-400/50 hover:border-cyan-300"
              title="Restore Live Preview Panel"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>👁 Show Preview</span>
            </button>
          </div>
        </div>
      )}

      {/* Mobile Only: Form / Live Preview Switcher (Prevents cramped 50/50 split on < 640px) */}
      {isPreviewVisible && !isEnlargedPreview && (
        <div className="sm:hidden flex items-center gap-1.5 px-3 py-1.5 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] shrink-0">
          <button
            type="button"
            onClick={() => setMobileTab('form')}
            className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-mono font-bold transition-colors cursor-pointer ${
              mobileTab === 'form'
                ? 'bg-amber-500 text-[var(--theme-on-warning)] shadow-sm'
                : 'bg-[var(--theme-card)] text-[var(--theme-text-secondary)] border border-[var(--theme-border)]'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Edit Form</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('preview')}
            className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-mono font-bold transition-colors cursor-pointer ${
              mobileTab === 'preview'
                ? 'bg-cyan-600 text-[var(--theme-on-accent)] shadow-sm'
                : 'bg-[var(--theme-card)] text-[var(--theme-text-secondary)] border border-[var(--theme-border)]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Live Preview</span>
          </button>
        </div>
      )}

      {/* Main Body: Arranged dynamically based on user's positioning settings */}
      <div
        className={`flex-1 min-h-0 flex ${
          stylingSettings.splitLayout === 'top-bottom'
            ? 'flex-col'
            : stylingSettings.splitLayout === 'right-left'
            ? 'flex-col sm:flex-row-reverse'
            : 'flex-col sm:flex-row'
        } overflow-hidden`}
      >
        <div
          className={`h-full min-w-0 flex-col ${
            isPreviewVisible
              ? mobileTab === 'form' || isEnlargedPreview
                ? `flex w-full ${ratioClasses.form}`
                : `hidden sm:flex ${ratioClasses.form}`
              : 'flex w-full flex-1'
          }`}
        >
          {renderFormSection()}
        </div>
        {isPreviewVisible && (
          <div
            className={`h-full min-w-0 flex-col ${
              mobileTab === 'preview' || isEnlargedPreview
                ? `flex w-full ${ratioClasses.preview}`
                : `hidden sm:flex ${ratioClasses.preview}`
            }`}
          >
            {renderPreviewSection()}
          </div>
        )}
      </div>

      {/* Print Root handled globally by GlobalPrintPortal */}

      {/* Clear Confirmation Modal */}
      {showClearConfirm && (
        <div className="fixed inset-0 z-[999999] flex items-center justify-center p-4 bg-[var(--theme-overlay)] backdrop-blur-sm animate-in fade-in duration-150">
          <div data-placard-modal="true" className="placard-card-container w-full max-w-md bg-[var(--theme-modal)] border-2 border-amber-500/80 rounded-2xl p-6 shadow-2xl text-[var(--theme-text)]">
            <h3 className="text-base font-bold text-amber-500 font-mono flex items-center gap-2">
              <span className="text-lg">⚠️</span> Clear Form Fields?
            </h3>
            <p className="text-xs sm:text-sm text-[var(--theme-text-secondary)] mt-2 font-sans leading-relaxed">
              Are you sure you want to reset all input fields in this form? Any entered flight, gate,
              or passenger information will be erased.
            </p>
            <div className="flex items-center justify-end gap-3 mt-6">
              <button
                type="button"
                onClick={() => setShowClearConfirm(false)}
                className="px-4 py-2 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text)] border border-[var(--theme-border)] text-xs font-mono font-bold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={performClear}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-[var(--theme-on-accent)] text-xs font-mono font-bold transition-colors shadow-lg shadow-rose-600/30 cursor-pointer"
              >
                Clear All Fields
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dedicated Placard Settings & Positioning Modal (With Side-by-Side Live Preview) */}
      <PlacardSettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        settings={stylingSettings}
        onChange={setStylingSettings}
        mode={currentMode}
        state={activeState}
        flightCount={layoutFlightCount}
      />
    </div>
  );
};
