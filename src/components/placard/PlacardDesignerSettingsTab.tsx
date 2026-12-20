/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  FlightPlacardEntry,
  PlacardFormState,
  PlacardType,
  PlacardStylingSettings,
  DEFAULT_PLACARD_STYLING,
  SavedArrangement,
  PLACARD_FLIGHT_COUNT_FONT_MAX_DEFAULTS,
  getPlacardFontMaxDefaults,
} from '../../types/placard';
import { PlacardPreview } from './PlacardPreview';
import { DestinationLookupService } from '../../services/DestinationLookupService';
import { WorkspaceSettingsService } from '../../services/WorkspaceSettingsService';
import {
  setPlacardPrefillArrangement,
  setPlacardLayoutOverride,
  usePlacardActiveFlights,
  useActivePlacardState,
} from '../../utils/liveFlightsStore';
import { PlacardPrintService } from '../../services/PlacardPrintService';
import {
  IdCard,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Sparkles,
  ExternalLink,
  Printer,
  Save,
  RotateCcw,
  Check,
  FileText,
  Sliders,
  Eye,
  Layers,
  ChevronLeft,
  ChevronRight,
  Bookmark,
  ToggleLeft,
  ToggleRight,
  Radio,
  Maximize2,
  ShieldCheck,
  Plane,
} from 'lucide-react';

interface PlacardDesignerSettingsTabProps {
  onOpenPlacardTool?: () => void;
  showStatusBanner?: (msg: string, isError?: boolean) => void;
}

// ----------------------------------------------------
// FACTORY PRESET LAYOUT PROFILES (1, 2, 3, 4, 5+ DESTINATIONS)
// ----------------------------------------------------
interface PresetLayoutProfile {
  id: string;
  count: number;
  label: string;
  badge: string;
  subtitle: string;
  autoScaleDescription: string;
  recommendedStyling: Partial<PlacardStylingSettings>;
  exampleFlights: FlightPlacardEntry[];
  exampleInbound: string;
  exampleRemarks: string;
  examplePlacardType: PlacardType;
}

export const PRESET_LAYOUT_PROFILES: PresetLayoutProfile[] = [
  {
    id: 'profile-1',
    count: 1,
    label: '1 Destination',
    badge: '1 Page · VIP Intercept',
    subtitle: 'Ultra-Prominent Single Destination (Auto-Centered, +35% Font Boost)',
    autoScaleDescription: 'Auto-adjusts typography to jumbo prominence (+35%), centers flight and gate for immediate visual recognition at arrival airbridge.',
    recommendedStyling: {
      ...PLACARD_FLIGHT_COUNT_FONT_MAX_DEFAULTS[1],
      fontScale: 125,
      contentAlignment: 'center',
      autoCenterSingleDest: true,
      contentSpacing: 'spacious',
      paxBadgePosition: 'top-right',
      autoAdjustProfile: '1-dest',
      flightFontSize: 'jumbo',
      destFontSize: 'jumbo',
    },
    exampleInbound: 'EK184',
    examplePlacardType: 'INTERCEPT',
    exampleRemarks: 'MEET AT ARRIVAL CHUTE · FIRST CLASS ESCORT',
    exampleFlights: [
      {
        airlineCode: 'EK',
        flightNumber: '318',
        destinationCode: 'NRT',
        fullDestination: 'TOKYO, NARITA',
        gate: 'B14',
        passengerInfo: 'VIP - FIRST CLASS',
      },
    ],
  },
  {
    id: 'profile-2',
    count: 2,
    label: '2 Destinations',
    badge: '1 Page · Dual Split',
    subtitle: 'Dual-Sector Hub Transfer (Balanced 2-Tier Layout, +15% Font Boost)',
    autoScaleDescription: 'Auto-adjusts typography to high prominence (+15%), partitions upper and lower halves with solid separation line for dual-sector clarity.',
    recommendedStyling: {
      ...PLACARD_FLIGHT_COUNT_FONT_MAX_DEFAULTS[2],
      fontScale: 115,
      contentAlignment: 'left',
      autoCenterSingleDest: false,
      contentSpacing: 'normal',
      paxBadgePosition: 'top-right',
      autoAdjustProfile: '2-dest',
      flightFontSize: 'xl',
      destFontSize: 'xl',
    },
    exampleInbound: 'EK002',
    examplePlacardType: 'CONNECTIONS',
    exampleRemarks: 'REPORT TO CONCOURSE B TRANSFER DESK',
    exampleFlights: [
      {
        airlineCode: 'EK',
        flightNumber: '384',
        destinationCode: 'BKK',
        fullDestination: 'BANGKOK',
        gate: 'B22',
        passengerInfo: 'Y12',
      },
      {
        airlineCode: 'EK',
        flightNumber: '384',
        destinationCode: 'HKG',
        fullDestination: 'HONG KONG',
        gate: 'B22',
        passengerInfo: 'Y8',
      },
    ],
  },
  {
    id: 'profile-3',
    count: 3,
    label: '3 Destinations',
    badge: '1 Page · 3-Tier Fit',
    subtitle: 'Regional / GCC Express Transfers (Optimal 3-Row Page Fit)',
    autoScaleDescription: 'Auto-adjusts row spacing and typography (100% standard baseline) to fit 3 distinct connecting destinations cleanly on 1 single page.',
    recommendedStyling: {
      ...PLACARD_FLIGHT_COUNT_FONT_MAX_DEFAULTS[3],
      fontScale: 105,
      contentAlignment: 'left',
      autoCenterSingleDest: false,
      contentSpacing: 'normal',
      paxBadgePosition: 'top-right',
      autoAdjustProfile: '3-dest',
      flightFontSize: 'lg',
      destFontSize: 'lg',
    },
    exampleInbound: 'EK202',
    examplePlacardType: 'RUSH CONNECTIONS',
    exampleRemarks: 'EXPEDITE SECURITY TRANSFERS CONCOURSE A',
    exampleFlights: [
      {
        airlineCode: 'EK',
        flightNumber: '855',
        destinationCode: 'KWI',
        fullDestination: 'KUWAIT',
        gate: 'A04',
        passengerInfo: 'C4 / Y18',
      },
      {
        airlineCode: 'EK',
        flightNumber: '819',
        destinationCode: 'RUH',
        fullDestination: 'RIYADH',
        gate: 'A08',
        passengerInfo: 'Y25',
      },
      {
        airlineCode: 'EK',
        flightNumber: '839',
        destinationCode: 'BAH',
        fullDestination: 'BAHRAIN',
        gate: 'A12',
        passengerInfo: 'Y14',
      },
    ],
  },
  {
    id: 'profile-4',
    count: 4,
    label: '4 Destinations',
    badge: '1 Page · Full Capacity',
    subtitle: 'Full 4-Destination Manifest (Guaranteed 1-Page Maximum Fill)',
    autoScaleDescription: 'Auto-adjusts typography to 90% and content spacing to standard, ensuring exactly 4 destinations fit cleanly without any page overflow.',
    recommendedStyling: {
      ...PLACARD_FLIGHT_COUNT_FONT_MAX_DEFAULTS[4],
      fontScale: 95,
      contentAlignment: 'left',
      autoCenterSingleDest: false,
      contentSpacing: 'compact',
      paxBadgePosition: 'top-right',
      autoAdjustProfile: '4-dest',
      flightFontSize: 'md',
      destFontSize: 'md',
    },
    exampleInbound: 'EK385',
    examplePlacardType: 'CONNECTIONS',
    exampleRemarks: 'DEPARTURES CONCOURSE B GATES',
    exampleFlights: [
      {
        airlineCode: 'EK',
        flightNumber: '001',
        destinationCode: 'LHR',
        fullDestination: 'LONDON, HEATHROW',
        gate: 'B02',
        passengerInfo: 'Y15',
      },
      {
        airlineCode: 'EK',
        flightNumber: '073',
        destinationCode: 'CDG',
        fullDestination: 'PARIS, CHARLES DE GAULLE',
        gate: 'B06',
        passengerInfo: 'Y20',
      },
      {
        airlineCode: 'EK',
        flightNumber: '049',
        destinationCode: 'MUC',
        fullDestination: 'MUNICH',
        gate: 'B10',
        passengerInfo: 'C2 / Y9',
      },
      {
        airlineCode: 'EK',
        flightNumber: '097',
        destinationCode: 'FCO',
        fullDestination: 'ROME, FIUMICINO',
        gate: 'B18',
        passengerInfo: 'Y11',
      },
    ],
  },
  {
    id: 'profile-5',
    count: 5,
    label: '5+ Destinations',
    badge: 'Multi-Page Overflow',
    subtitle: 'Overflow Multi-Page Pagination (Strict 4/Page Split: Page 1 + Page 2)',
    autoScaleDescription: 'Enforces the strict 4 destinations per page rule. Items 1-4 format on Page 1, items 5+ automatically paginate onto Page 2 with synced page headers.',
    recommendedStyling: {
      fontScale: 90,
      contentAlignment: 'left',
      autoCenterSingleDest: false,
      contentSpacing: 'compact',
      paxBadgePosition: 'top-right',
      autoAdjustProfile: '5-dest',
      flightFontSize: 'md',
      destFontSize: 'md',
    },
    exampleInbound: 'EK184',
    examplePlacardType: 'RUSH CONNECTIONS',
    exampleRemarks: 'CRITICAL MCT SHORT-CONNECTION TRANSIT',
    exampleFlights: [
      {
        airlineCode: 'EK',
        flightNumber: '302',
        destinationCode: 'PVG',
        fullDestination: 'SHANGHAI',
        gate: 'C13',
        passengerInfo: 'Y20',
      },
      {
        airlineCode: 'EK',
        flightNumber: '538',
        destinationCode: 'AMD',
        fullDestination: 'AHMEDABAD',
        gate: 'B20',
        passengerInfo: 'Y1',
      },
      {
        airlineCode: 'EK',
        flightNumber: '717',
        destinationCode: 'NBO',
        fullDestination: 'NAIROBI',
        gate: 'C20',
        passengerInfo: 'Y13',
      },
      {
        airlineCode: 'EK',
        flightNumber: '414',
        destinationCode: 'SYD/CHC',
        fullDestination: 'SYDNEY, CHRISTCHURCH',
        gate: 'A20',
        passengerInfo: 'Y18',
      },
      {
        airlineCode: 'EK',
        flightNumber: '652',
        destinationCode: 'MLE',
        fullDestination: 'MALE, MALDIVES',
        gate: 'B15',
        passengerInfo: 'C6 / Y14',
      },
    ],
  },
];

export const PlacardDesignerSettingsTab: React.FC<PlacardDesignerSettingsTabProps> = ({
  onOpenPlacardTool,
  showStatusBanner,
}) => {
  // Live flights actively typed by operator in Floating Paging Placard
  const liveActivePlacardFlights = usePlacardActiveFlights();
  const [liveActivePlacardState] = useActivePlacardState();

  // Active Layout Profile State (restored from the active flight-count layout when available)
  const [activeProfileId, setActiveProfileId] = useState<string>(() => {
    const loaded = WorkspaceSettingsService.loadPlacardStyling();
    const layout = loaded.fontMaxDefaultsLayout;
    if (layout === 1 || layout === 2 || layout === 3 || layout === 4) return `profile-${layout}`;
    return 'profile-4';
  });

  // Preview Mode: Whether to preview the layout using user's real flights or example flights
  const [previewDataSource, setPreviewDataSource] = useState<'live' | 'example'>(() => {
    return liveActivePlacardFlights.length > 0 ? 'live' : 'example';
  });

  // Active Layout & Styling Settings
  const [styling, setStyling] = useState<PlacardStylingSettings>(() => {
    const loaded = WorkspaceSettingsService.loadPlacardStyling();
    const merged: PlacardStylingSettings = {
      ...DEFAULT_PLACARD_STYLING,
      ...loaded,
      autoAdjustLayout: true,
      autoCenterSingleDest: true,
    };
    if (merged.fontMaxDefaultsLayout === undefined) {
      const fourFlightDefaults = getPlacardFontMaxDefaults(4);
      if (fourFlightDefaults) {
        return { ...merged, ...fourFlightDefaults, fontMaxDefaultsLayout: 4 };
      }
    }
    return merged;
  });

  // Example Flights buffer for when previewDataSource === 'example' or for manual editing
  const [exampleFlights, setExampleFlights] = useState<FlightPlacardEntry[]>(
    PRESET_LAYOUT_PROFILES[3].exampleFlights
  );
  const [inboundFlight, setInboundFlight] = useState<string>('EK385');
  const [placardType, setPlacardType] = useState<PlacardType>('CONNECTIONS');
  const [remarks, setRemarks] = useState<string>('DEPARTURES CONCOURSE B GATES');

  const [previewPage, setPreviewPage] = useState<number>(1);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimeoutRef = useRef<any>(null);

  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
      }
    };
  }, []);

  // Saved Custom Presets Library
  const [savedPresets, setSavedPresets] = useState<SavedArrangement[]>(() =>
    WorkspaceSettingsService.loadSavedArrangements()
  );
  const [customPresetName, setCustomPresetName] = useState<string>('');
  const [showSaveModal, setShowSaveModal] = useState<boolean>(false);

  // Determine which flights are currently being previewed
  const currentPreviewSourceFlights =
    previewDataSource === 'live' && liveActivePlacardFlights.length > 0
      ? liveActivePlacardFlights
      : exampleFlights;

  const validPreviewFlights = currentPreviewSourceFlights.filter(
    (f) => f.destinationCode?.trim() || f.flightNumber?.trim() || f.fullDestination?.trim()
  );
  const totalDisplayCount =
    validPreviewFlights.length > 0 ? validPreviewFlights.length : currentPreviewSourceFlights.length;

  // PRINT FOOTER PROTECTION LOGIC:
  // Keep all destination blocks on the current page without page breaks or splitting
  const totalPages = 1;

  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (showStatusBanner) showStatusBanner(msg);
    if (toastTimeoutRef.current) {
      clearTimeout(toastTimeoutRef.current);
    }
    toastTimeoutRef.current = setTimeout(() => setToastMessage(null), 4000);
  };

  // ----------------------------------------------------
  // PROFILE SELECTION (AUTO-ADJUSTING LAYOUT CONFIG)
  // ----------------------------------------------------
  const handleSelectProfile = (profile: PresetLayoutProfile) => {
    setActiveProfileId(profile.id);

    // Apply recommended layout styling rules (includes FLT MAX / DEST MAX defaults)
    const nextStyling: PlacardStylingSettings = {
      ...styling,
      ...profile.recommendedStyling,
      autoAdjustLayout: true,
      fontMaxDefaultsLayout: profile.count,
    };
    setStyling(nextStyling);

    // Also update example flights buffer for example mode
    setExampleFlights(JSON.parse(JSON.stringify(profile.exampleFlights)));
    setInboundFlight(profile.exampleInbound);
    setPlacardType(profile.examplePlacardType);
    setRemarks(profile.exampleRemarks);
    setPreviewPage(1);

    showToast(
      `Selected ${profile.label} Auto-Adjusting Layout (${profile.badge}). Ready to apply to Floating Placard!`
    );
  };

  // ----------------------------------------------------
  // APPLY AUTO-ADJUSTING LAYOUT TO FLOATING PAGING PLACARD
  // (CRITICAL: Preserves User's Real Flights, Only Updates Layout Rules)
  // ----------------------------------------------------
  const handleApplyLayoutOnly = () => {
    // 1. Save styling configuration to persistence
    WorkspaceSettingsService.savePlacardStyling(styling);

    // 2. Dispatch layout override directly to the live Paging Placard tool
    // (This updates font scaling, orientation, badge positions, auto-centering WITHOUT touching flights)
    setPlacardLayoutOverride(styling);

    // 3. Open floating window if closed
    if (onOpenPlacardTool) {
      onOpenPlacardTool();
    }

    showToast(
      `✓ Auto-Adjusting Layout applied to Floating Paging Placard! (Your flights remain 100% preserved)`
    );
  };

  // ----------------------------------------------------
  // OPTIONAL: LOAD SAMPLE FLIGHT RECORDS
  // (Only if user explicitly wants to load the demo flight data)
  // ----------------------------------------------------
  const handleLoadSampleFlightsExplicitly = () => {
    const rawFlightsToApply = exampleFlights;

    // Save to persistent layout
    WorkspaceSettingsService.savePlacardLayout(rawFlightsToApply);

    // Build arrangement packet
    const arrangementPacket: SavedArrangement = {
      id: `designer-${Date.now()}`,
      name: `I/B ${inboundFlight || 'EK'} TO ${rawFlightsToApply.map((f) => f.destinationCode).filter(Boolean).join(', ') || 'DESTINATIONS'}`,
      placardType,
      inboundFlight,
      remarks,
      flights: rawFlightsToApply,
      updatedAt: Date.now(),
    };

    setPlacardPrefillArrangement(arrangementPacket);
    WorkspaceSettingsService.savePlacardStyling(styling);

    if (onOpenPlacardTool) {
      onOpenPlacardTool();
    }

    showToast(
      `✓ Loaded ${rawFlightsToApply.length} sample flight records into Floating Paging Placard.`
    );
  };

  // ----------------------------------------------------
  // SAVE CUSTOM LAYOUT AS PRESET
  // ----------------------------------------------------
  const handleSaveCustomPreset = () => {
    const name =
      customPresetName.trim() ||
      `Auto-Layout ${styling.fontScale}% (${styling.layoutOrientation})`;
    const updated = WorkspaceSettingsService.addSavedArrangement(
      exampleFlights,
      placardType,
      inboundFlight,
      name
    );
    setSavedPresets(updated);
    setShowSaveModal(false);
    setCustomPresetName('');
    showToast(`✓ Saved "${name}" to Placard Presets Library!`);
  };

  // All destination blocks kept on current page without moving to another page
  const paginatedPreviewFlights =
    validPreviewFlights.length > 0 ? validPreviewFlights : currentPreviewSourceFlights;

  const previewFormState: PlacardFormState = {
    inboundFlight:
      previewDataSource === 'live' ? (liveActivePlacardState.inboundFlight || inboundFlight) : inboundFlight,
    placardType:
      previewDataSource === 'live' ? (liveActivePlacardState.placardType || placardType) : placardType,
    remarks:
      previewDataSource === 'live'
        ? (liveActivePlacardState.remarks ?? 'OPERATIONAL TRANSFER PASSENGERS')
        : remarks,
    flights: paginatedPreviewFlights,
    passengerName: '',
    passengerTitle: '',
  };

  const handlePrint = () => {
    PlacardPrintService.printPlacard(previewFormState, styling);
  };

  return (
    <div data-placard-designer="true" className="space-y-6">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="bg-emerald-600 text-[var(--theme-text)] text-xs font-mono font-bold px-4 py-2.5 rounded-xl shadow-xl flex items-center justify-between animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-200" />
            <span>{toastMessage}</span>
          </div>
          <button
            onClick={() => setToastMessage(null)}
            className="text-xs text-emerald-200 hover:text-[var(--theme-text)]"
          >
            ✕
          </button>
        </div>
      )}

      {/* Header Banner: Auto-Adjusting Layouts Engine */}
      <div className="placard-card-container bg-[var(--theme-card)] border-2 border-amber-500/40 rounded-2xl p-5 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out relative overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 font-mono text-[10px] font-bold border border-amber-500/30">
                LAYOUT BLUEPRINT STUDIO
              </span>
              <span className="text-[10px] text-emerald-400 font-mono flex items-center gap-1 font-bold">
                <ShieldCheck className="w-3 h-3" />
                Preserves Floating Placard Flights (Auto-Adjusts Layout & Font Sizes)
              </span>
            </div>
            <h3 className="text-lg font-bold text-[var(--theme-text)] tracking-tight flex items-center gap-2">
              <IdCard className="w-5 h-5 text-amber-400" />
              <span>Paging Placard Auto-Adjusting Layouts & Blueprints</span>
            </h3>
            <p className="text-xs text-[var(--theme-text-secondary)] max-w-2xl mt-1">
              Use these layout profiles to <strong>dynamically auto-adjust typography, font scaling, row spacing, and pagination rules</strong> for your floating Paging Placard. Selecting a profile adjusts your visual presentation <strong>without replacing or overwriting your active flights</strong>.
            </p>
          </div>

          {/* Primary Action Button */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={handleApplyLayoutOnly}
              className="placard-interactive flex items-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-[var(--theme-on-warning)] font-extrabold text-xs font-mono shadow-lg hover:shadow-xl shadow-amber-500/25 transition-all duration-200 ease-in-out cursor-pointer hover:scale-105"
              title="Apply auto-adjusting layout rules directly to floating Paging Placard without overwriting user flights"
            >
              <Sparkles className="w-4 h-4 text-[var(--theme-on-warning)]" />
              <span>Apply Auto-Adjusting Layout to Placard</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-3 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text)] border border-[var(--theme-border)] font-mono font-bold text-xs transition-colors cursor-pointer"
              title="Print preview directly"
            >
              <Printer className="w-4 h-4 text-cyan-400" />
              <span>Print Sheet</span>
            </button>
          </div>
        </div>

        {/* 1, 2, 3, 4, 5+ DESTINATION AUTO-ADJUSTING PROFILES BAR */}
        <div className="mt-5 pt-4 border-t border-[var(--theme-border)]/80">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[11px] font-mono font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5" />
              <span>Auto-Adjusting Layout Profiles (Select One, Two, Three, Four, Five+)</span>
            </span>
            <span className="text-[10px] text-[var(--theme-text-secondary)] font-mono">
              Sets intelligent typography & fit rules
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {PRESET_LAYOUT_PROFILES.map((profile) => {
              const isActive = activeProfileId === profile.id;
              return (
                <button
                  key={profile.id}
                  type="button"
                  onClick={() => handleSelectProfile(profile)}
                  className={`placard-card-item p-3 rounded-xl border text-left transition-all duration-200 ease-in-out hover:scale-105 hover:shadow-xl cursor-pointer relative overflow-hidden group ${
                    isActive
                      ? 'bg-amber-500/15 border-amber-500 shadow-lg ring-1 ring-amber-500/50'
                      : 'bg-[var(--theme-card)]/80 border-[var(--theme-border)] hover:border-[var(--theme-border)] hover:bg-[var(--theme-card)] shadow-lg'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span
                      className={`text-xs font-mono font-extrabold ${
                        isActive ? 'text-amber-300' : 'text-[var(--theme-text)] group-hover:text-amber-400'
                      }`}
                    >
                      {profile.label}
                    </span>
                    <span
                      className={`text-[9px] px-1.5 py-0.5 rounded font-mono font-bold ${
                        profile.count <= 4
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                      }`}
                    >
                      {profile.count <= 4 ? '1 Page' : '2 Pages'}
                    </span>
                  </div>
                  <div className="text-[10px] text-[var(--theme-text-secondary)] line-clamp-2 leading-relaxed">
                    {profile.subtitle}
                  </div>
                  {(() => {
                    const defaults = getPlacardFontMaxDefaults(profile.count);
                    return (
                      <div className="mt-2 text-[10px] font-mono font-bold text-amber-400/90 truncate">
                        {defaults
                          ? `FLT MAX: ${defaults.flightFontScale}% · DEST MAX: ${defaults.destFontScale}%`
                          : 'Manual FLT / DEST scale'}
                      </div>
                    );
                  })()}
                  <div className="text-[10px] font-mono text-[var(--theme-text-secondary)] truncate">
                    Font Scale: {profile.recommendedStyling.fontScale}% · {profile.recommendedStyling.contentSpacing}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Designer & Live Preview Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* LEFT COLUMN: AUTO-ADJUSTING RULES & TYPOGRAPHY SETTINGS (7 Columns) */}
        <div className="xl:col-span-7 space-y-4">
          {/* Active Profile Operational Details */}
          <div className="placard-card-container bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-2xl p-4 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out space-y-3">
            <div className="flex items-center justify-between border-b border-[var(--theme-border)]/80 pb-2">
              <span className="text-xs font-mono font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Active Profile Behavior & Auto-Scaling Spec</span>
              </span>
              <span className="text-[10px] text-emerald-400 font-mono font-bold">
                Dynamic Auto-Fit
              </span>
            </div>

            {(() => {
              const activeProfile =
                PRESET_LAYOUT_PROFILES.find((p) => p.id === activeProfileId) ||
                PRESET_LAYOUT_PROFILES[3];
              return (
                <div className="bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] rounded-xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-[var(--theme-text)] font-mono">
                      {activeProfile.label} ({activeProfile.badge})
                    </span>
                    <span className="text-xs font-mono font-bold text-amber-400">
                      Recommended: {activeProfile.recommendedStyling.fontScale}% Font Scale
                    </span>
                  </div>
                  {(() => {
                    const defaults = getPlacardFontMaxDefaults(activeProfile.count);
                    return defaults ? (
                      <div className="text-[11px] font-mono font-bold text-amber-300">
                        FLT MAX: {defaults.flightFontScale}% · DEST MAX: {defaults.destFontScale}%
                      </div>
                    ) : null;
                  })()}
                  <p className="text-xs text-[var(--theme-text-secondary)] leading-relaxed font-sans">
                    {activeProfile.autoScaleDescription}
                  </p>
                </div>
              );
            })()}
          </div>

          {/* Auto-Adjusting Layout Engine Toggles & Parameters */}
          <div className="placard-card-container bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-2xl p-4 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--theme-border)]/80 pb-2">
              <span className="text-xs font-mono font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5" />
                <span>Auto-Adjusting Layout Engine Settings</span>
              </span>
              <span className="text-[11px] font-mono text-[var(--theme-text-secondary)]">
                Live Parameters
              </span>
            </div>

            {/* Smart Toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="placard-card-container bg-[var(--theme-card-secondary)] p-3 rounded-xl border border-[var(--theme-border)] flex items-center justify-between shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
                <div>
                  <span className="text-xs font-bold text-[var(--theme-text)] font-mono block">
                    Auto-Center Single Destination
                  </span>
                  <span className="text-[10px] text-[var(--theme-text-secondary)]">
                    Centers flight & gate when only 1 destination is present
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setStyling((prev) => ({
                      ...prev,
                      autoCenterSingleDest: !prev.autoCenterSingleDest,
                    }))
                  }
                  className="cursor-pointer text-amber-400"
                >
                  {styling.autoCenterSingleDest !== false ? (
                    <ToggleRight className="w-7 h-7 text-amber-400" />
                  ) : (
                    <ToggleLeft className="w-7 h-7 text-[var(--theme-text-secondary)]" />
                  )}
                </button>
              </div>

              <div className="placard-card-container bg-[var(--theme-card-secondary)] p-3 rounded-xl border border-[var(--theme-border)] flex items-center justify-between shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
                <div>
                  <span className="text-xs font-bold text-[var(--theme-text)] font-mono block">
                    Auto Font Size Multiplier
                  </span>
                  <span className="text-[10px] text-[var(--theme-text-secondary)]">
                    Automatically expands font when fewer destinations exist
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setStyling((prev) => ({
                      ...prev,
                      autoAdjustLayout: !prev.autoAdjustLayout,
                    }))
                  }
                  className="cursor-pointer text-amber-400"
                >
                  {styling.autoAdjustLayout !== false ? (
                    <ToggleRight className="w-7 h-7 text-amber-400" />
                  ) : (
                    <ToggleLeft className="w-7 h-7 text-[var(--theme-text-secondary)]" />
                  )}
                </button>
              </div>
            </div>

            {/* Manual Sizing Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <div title="Adjusts placard content size only. Page size remains locked to A4 Landscape.">
                <label
                  className="flex items-center justify-between text-[11px] text-[var(--theme-text-secondary)] font-mono mb-1"
                  title="Adjusts placard content size only. Page size remains locked to A4 Landscape."
                >
                  <span>Base Content Scale</span>
                  <span className="text-amber-400 font-bold">{styling.fontScale || 100}%</span>
                </label>
                <input
                  type="range"
                  min={50}
                  max={200}
                  step={5}
                  value={styling.fontScale || 100}
                  title="Adjusts placard content size only. Page size remains locked to A4 Landscape."
                  onChange={(e) => {
                    const next = { ...styling, fontScale: Number(e.target.value) };
                    setStyling(next);
                  }}
                  className="w-full accent-amber-500 cursor-pointer h-1.5 bg-[var(--theme-card-secondary)] rounded-lg"
                />
              </div>

              <div>
                <label className="block text-[11px] text-[var(--theme-text-secondary)] font-mono mb-1">
                  Orientation
                </label>
                <div className="grid grid-cols-2 gap-1 bg-[var(--theme-card-secondary)] p-1 rounded-lg border border-[var(--theme-border)]">
                  <button
                    type="button"
                    onClick={() => setStyling((prev) => ({ ...prev, layoutOrientation: 'portrait' }))}
                    className={`px-2 py-1 rounded text-xs font-mono font-bold cursor-pointer transition-colors ${
                      styling.layoutOrientation !== 'landscape'
                        ? 'bg-amber-500 text-[var(--theme-on-warning)]'
                        : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                    }`}
                  >
                    Portrait
                  </button>
                  <button
                    type="button"
                    onClick={() => setStyling((prev) => ({ ...prev, layoutOrientation: 'landscape' }))}
                    className={`px-2 py-1 rounded text-xs font-mono font-bold cursor-pointer transition-colors ${
                      styling.layoutOrientation === 'landscape'
                        ? 'bg-amber-500 text-[var(--theme-on-warning)]'
                        : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                    }`}
                  >
                    Landscape
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-[var(--theme-text-secondary)] font-mono mb-1">
                  PAX Badge Position
                </label>
                <select
                  value={styling.paxBadgePosition || 'top-right'}
                  onChange={(e) =>
                    setStyling((prev) => ({ ...prev, paxBadgePosition: e.target.value as any }))
                  }
                  className="w-full bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-[var(--theme-text)] focus:outline-none focus:border-amber-400"
                >
                  <option value="top-right">Top-Right Corner</option>
                  <option value="inline">Inline with Flight</option>
                  <option value="below">Below Flight Line</option>
                  <option value="below-left">Below Left</option>
                </select>
              </div>
            </div>

            {/* Manual FLT MAX & DEST MAX Controls (Auto-Adjusting Engine Maximums) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label
                  className="flex items-center justify-between text-[11px] text-[var(--theme-text-secondary)] font-mono mb-1"
                  title="Maximum FLT & Gate font scaling. Auto-fit reduces below this value when needed."
                >
                  <span>FLT MAX</span>
                  <span className="text-amber-400 font-bold">{styling.flightFontScale ?? 100}%</span>
                </label>
                <input
                  type="range"
                  min={100}
                  max={200}
                  step={5}
                  value={styling.flightFontScale ?? 100}
                  title="Maximum FLT & Gate font scaling"
                  onChange={(e) => {
                    const next = { ...styling, flightFontScale: Number(e.target.value) };
                    setStyling(next);
                  }}
                  className="w-full accent-amber-500 cursor-pointer h-1.5 bg-[var(--theme-card-secondary)] rounded-lg"
                />
              </div>

              <div>
                <label
                  className="flex items-center justify-between text-[11px] text-[var(--theme-text-secondary)] font-mono mb-1"
                  title="Maximum destination font scaling. Auto-fit reduces below this value when needed."
                >
                  <span>DEST MAX</span>
                  <span className="text-amber-400 font-bold">{styling.destFontScale ?? 100}%</span>
                </label>
                <input
                  type="range"
                  min={75}
                  max={200}
                  step={5}
                  value={styling.destFontScale ?? 100}
                  title="Maximum destination font scaling"
                  onChange={(e) => {
                    const next = { ...styling, destFontScale: Number(e.target.value) };
                    setStyling(next);
                  }}
                  className="w-full accent-amber-500 cursor-pointer h-1.5 bg-[var(--theme-card-secondary)] rounded-lg"
                />
              </div>
            </div>

            {/* Spacing & Content Alignment */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-[11px] text-[var(--theme-text-secondary)] font-mono mb-1">
                  Content Spacing
                </label>
                <select
                  value={styling.contentSpacing || 'normal'}
                  onChange={(e) =>
                    setStyling((prev) => ({ ...prev, contentSpacing: e.target.value as any }))
                  }
                  className="w-full bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-[var(--theme-text)] focus:outline-none focus:border-amber-400"
                >
                  <option value="compact">Compact (Fitted)</option>
                  <option value="normal">Normal (Balanced)</option>
                  <option value="spacious">Spacious (Expanded)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-[var(--theme-text-secondary)] font-mono mb-1">
                  Content Alignment
                </label>
                <select
                  value={styling.contentAlignment || 'left'}
                  onChange={(e) =>
                    setStyling((prev) => ({ ...prev, contentAlignment: e.target.value as any }))
                  }
                  className="w-full bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-[var(--theme-text)] focus:outline-none focus:border-amber-400"
                >
                  <option value="left">Left Aligned (Operational Standard)</option>
                  <option value="center">Center Aligned (Prominent VIP)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Explicit Option: Load Sample Flight Data if desired */}
          <div className="placard-card-container bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-2xl p-4 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out space-y-2.5">
            <div className="flex items-center justify-between border-b border-[var(--theme-border)]/80 pb-2">
              <span className="text-xs font-mono font-bold text-[var(--theme-text-secondary)] flex items-center gap-1.5">
                <Plane className="w-3.5 h-3.5 text-amber-400" />
                <span>Explicit Data Options</span>
              </span>
              <span className="text-[10px] text-[var(--theme-text-secondary)] font-mono">
                Optional
              </span>
            </div>
            <p className="text-xs text-[var(--theme-text-secondary)] leading-relaxed">
              Applying the layout above preserves your active flights. If you want to explicitly overwrite your active placard with this profile's sample flight records, click below:
            </p>
            <button
              type="button"
              onClick={handleLoadSampleFlightsExplicitly}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-amber-300 border border-[var(--theme-border)] font-mono text-xs font-bold transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Load This Profile's Sample Flights into Placard</span>
            </button>
          </div>
        </div>

        {/* RIGHT COLUMN: LIVE CANVAS PREVIEW & DATA TOGGLE (5 Columns) */}
        <div className="xl:col-span-5 space-y-4">
          <div className="placard-card-container bg-[var(--theme-card)] border-2 border-[var(--theme-border)] rounded-2xl p-4 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out flex flex-col items-center">
            {/* Preview Toolbar with Live vs Example Toggle */}
            <div className="w-full flex flex-col gap-2 mb-3 bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] rounded-xl p-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Eye className="w-4 h-4 text-amber-400" />
                  <span className="text-xs font-mono font-bold text-[var(--theme-text)]">
                    Live Layout Preview
                  </span>
                  <span className="text-[10px] text-amber-400 font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/30">
                    Page {previewPage} of {totalPages}
                  </span>
                </div>

                {/* Page Switcher for Multi-page Placards */}
                {totalPages > 1 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                      disabled={previewPage <= 1}
                      className="p-1 rounded bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] disabled:opacity-30 text-[var(--theme-text)] cursor-pointer"
                      title="Previous Page"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-xs font-mono font-bold text-[var(--theme-text-secondary)]">
                      {previewPage}/{totalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreviewPage((p) => Math.min(totalPages, p + 1))}
                      disabled={previewPage >= totalPages}
                      className="p-1 rounded bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] disabled:opacity-30 text-[var(--theme-text)] cursor-pointer"
                      title="Next Page"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {/* Data Source Switcher: Live Active Flights vs Example Profile Flights */}
              <div className="flex items-center gap-1 bg-[var(--theme-card)] p-1 rounded-lg border border-[var(--theme-border)] text-[11px] font-mono">
                <button
                  type="button"
                  onClick={() => setPreviewDataSource('live')}
                  className={`flex-1 py-1 px-2 rounded font-bold transition-colors cursor-pointer text-center ${
                    previewDataSource === 'live'
                      ? 'bg-amber-500 text-[var(--theme-on-warning)] shadow-sm'
                      : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                  }`}
                  title="Preview layout with the actual flights typed in your floating Paging Placard"
                >
                  My Active Placard Flights ({liveActivePlacardFlights.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDataSource('example')}
                  className={`flex-1 py-1 px-2 rounded font-bold transition-colors cursor-pointer text-center ${
                    previewDataSource === 'example'
                      ? 'bg-amber-500 text-[var(--theme-on-warning)] shadow-sm'
                      : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                  }`}
                  title="Preview layout with the factory preset flight examples"
                >
                  Factory Example Flights ({exampleFlights.length})
                </button>
              </div>
            </div>

            {/* Placard Preview Component */}
            <div className="w-full flex items-center justify-center p-2 bg-[var(--theme-bg)]/80 rounded-xl border border-[var(--theme-border)]/80 overflow-hidden shadow-inner">
              <div className="w-full max-w-[560px] transform transition-transform">
                <PlacardPreview
                  mode="GRID_TABLE"
                  state={previewFormState}
                  settings={styling}
                  pageNumber={1}
                  totalPages={1}
                  destinationStartIndex={1}
                />
              </div>
            </div>

            {/* Apply & Use Callout Footer */}
            <div className="w-full mt-4 pt-3 border-t border-[var(--theme-border)] flex flex-col gap-2">
              <button
                type="button"
                onClick={handleApplyLayoutOnly}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] font-mono font-extrabold text-xs shadow-lg shadow-amber-500/25 transition-all cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>Apply this Auto-Adjusting Layout to Placard</span>
              </button>
              <div className="text-[10px] text-emerald-400 font-mono text-center flex items-center justify-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Guaranteed: Preserves all entered flight rows in floating tools</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
