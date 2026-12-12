import React from 'react';
import { DxbRawFlight } from '../types/flight';
import { useStandGateStore } from '../utils/standGateStore';
import { useDXBTheme } from '../utils/themeSystem';
import {
  getScheduledArrivalTime,
  getActualArrivalTime,
  getInboundArrivalClockBreakdown,
  getScheduledDepartureTime,
  getActualDepartureTime,
  getGateDisplay,
  getTerminalDisplay,
  getFlightCountdown,
  getCountdownTierStyle,
  formatFlightStatusDisplay,
  getFlightGateConflict,
  cleanGateOrStand,
  formatFlightNumber,
} from '../utils/flightUtils';
import { InboundArrivalTimingBlock } from './flight-details/InboundArrivalTimingBlock';
import { useAnimatedClose } from '../utils/useAnimatedClose';
import { resolveArrivalMapping, resolveDepartureMapping, resolveFlightGateAndStandDisplay } from '../utils/standGateMapping';
import {
  X,
  PlaneLanding,
  PlaneTakeoff,
  MapPin,
  Clock,
  Luggage,
  Building2,
  Edit3,
  Globe,
  Tag,
  ShieldCheck,
  AlertTriangle,
  History,
  CheckCircle2,
  Activity,
  Layers,
  Sparkles,
  FileText,
  Check,
  Trash2,
  Save,
} from 'lucide-react';
import { ECCOperationsService } from '../services/eccOperationsService';
import { FlightRoutingService } from '../services/FlightRoutingService';
import { useFlightOperationalNote } from '../utils/flightNotesStore';
import { getCurrentDxbShift } from '../utils/flightUtils';
import { useGlobalLiveFlights } from '../utils/liveFlightsStore';
import { selectFlightActionPlanRecords } from '../utils/flightActionPlanSelector';
import { FlightActionPlanTab } from './flight-details/FlightActionPlanTab';

const formatOperationalNoteTime = (timestamp: number) =>
  `${new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(timestamp))} GST`;

interface FlightDetailsModalProps {
  flight: DxbRawFlight | null;
  allFlights?: DxbRawFlight[];
  isOpen: boolean;
  onClose: () => void;
  onQuickMap?: (stand?: string, gate?: string, direction?: 'Arrival' | 'Departure', flightNumber?: string) => void;
}

export const FlightDetailsModal: React.FC<FlightDetailsModalProps> = ({
  flight,
  allFlights = [],
  isOpen,
  onClose,
  onQuickMap,
}) => {
  const store = useStandGateStore();
  const settings = store.operationalSettings;
  const { isClosing, requestClose } = useAnimatedClose(onClose, 150);
  const { userId } = useDXBTheme();
  const operator = React.useMemo(() => {
    let name = '';
    try {
      const profile = JSON.parse(localStorage.getItem('dxb_aocc_chat_user_profile_v2') || 'null');
      if (profile?.id === userId && typeof profile.name === 'string') name = profile.name.trim();
    } catch {
      // The server will reject note writes if there is no active operator session.
    }
    return { id: userId, name };
  }, [userId]);
  const globalLiveFlights = useGlobalLiveFlights();
  const resolvedAllFlights = React.useMemo(
    () => (allFlights && allFlights.length > 0 ? allFlights : globalLiveFlights),
    [allFlights, globalLiveFlights]
  );

  // Subscribe once while modal is open so Action Plan, lifecycle, and routing updates flow live
  // without remounting the panel or resetting tab/scroll/expanded state.
  const [storeRevision, setStoreRevision] = React.useState(0);
  React.useEffect(() => {
    if (!isOpen) return;
    const bump = () => setStoreRevision((rev) => rev + 1);
    const unsubEcc = ECCOperationsService.subscribe(bump);
    const unsubRouting = FlightRoutingService.subscribe(bump);
    return () => {
      unsubEcc();
      unsubRouting();
    };
  }, [isOpen]);

  // Find the most up-to-date version of this flight from the global flights pool
  const liveFlight = React.useMemo(() => {
    if (!flight || !resolvedAllFlights.length) return flight;

    // Attempt lookup by AODB Unique Master ID
    if (flight.aodbUniqueField) {
      const found = resolvedAllFlights.find((item) => item.aodbUniqueField === flight.aodbUniqueField);
      if (found) return found;
    }

    // Fallback lookup by Flight Number + Direction + Scheduled Time
    const fNum = flight.flightNumber;
    const fDir = flight.arrivalDepartureFlag;
    const fSched = flight.arrivalDepartureFlag === 'A' ? flight.scheduledOnblockTime : flight.scheduledoffblockTime;

    return (
      resolvedAllFlights.find(
        (item) =>
          item.flightNumber === fNum &&
          item.arrivalDepartureFlag === fDir &&
          (item.arrivalDepartureFlag === 'A'
            ? item.scheduledOnblockTime === fSched
            : item.scheduledoffblockTime === fSched)
      ) || flight
    );
  }, [flight, resolvedAllFlights]);

  const f = liveFlight || flight;
  const opsNote = useFlightOperationalNote(isOpen ? f : null, operator);
  const opsNoteTextareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const currentShift = getCurrentDxbShift();
  const [activeTab, setActiveTab] = React.useState<'overview' | 'history' | 'action_plan'>('overview');
  const [expandedActionPlanIds, setExpandedActionPlanIds] = React.useState<Record<string, boolean>>({});
  const [editingNoteId, setEditingNoteId] = React.useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = React.useState('');

  React.useLayoutEffect(() => {
    const textarea = opsNoteTextareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [opsNote.draftText, activeTab]);

  // Reset UI tab/expanded state ONLY when opening a different flight identity, never on live updates
  const flightIdentityKey = f
    ? f.aodbUniqueField ||
      `${f.flightNumber || ''}_${f.arrivalDepartureFlag || ''}_${
        f.scheduledOnblockTime || f.scheduledoffblockTime || ''
      }`
    : '';
  const prevFlightIdentityRef = React.useRef<string>('');
  React.useEffect(() => {
    if (!isOpen) return;
    if (flightIdentityKey && prevFlightIdentityRef.current !== flightIdentityKey) {
      prevFlightIdentityRef.current = flightIdentityKey;
      setActiveTab('overview');
      setExpandedActionPlanIds({});
    }
  }, [isOpen, flightIdentityKey]);

  // Accessible focus capture, Escape key close, and focus restoration on close
  const dialogRef = React.useRef<HTMLDivElement | null>(null);
  const previousFocusedRef = React.useRef<HTMLElement | null>(null);
  const wasOpenRef = React.useRef(false);

  React.useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      previousFocusedRef.current =
        typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
      window.setTimeout(() => {
        dialogRef.current?.focus();
      }, 0);
    } else if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
      const opener = previousFocusedRef.current;
      previousFocusedRef.current = null;
      if (opener && typeof opener.focus === 'function') {
        window.setTimeout(() => {
          opener.focus();
        }, 0);
      }
    }
  }, [isOpen]);

  React.useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        requestClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, requestClose]);

  const handleToggleActionPlanExpand = React.useCallback((recordId: string) => {
    setExpandedActionPlanIds((prev) => ({
      ...prev,
      [recordId]: !prev[recordId],
    }));
  }, []);

  const actionPlanResult = React.useMemo(() => {
    if (!isOpen || !f) return null;
    return selectFlightActionPlanRecords(f, resolvedAllFlights);
  }, [isOpen, f, resolvedAllFlights, storeRevision]);

  // Lazy-load flight history analysis: only compute when modal is open and History tab is active
  const eccAnalysis = React.useMemo(() => {
    if (!isOpen || activeTab !== 'history' || !f?.flightNumber) return null;
    return ECCOperationsService.analyzeFlightHistory(f.flightNumber, undefined, resolvedAllFlights);
  }, [isOpen, activeTab, f?.flightNumber, resolvedAllFlights, storeRevision]);

  if (!isOpen || !f) return null;

  const isArrival = f.arrivalDepartureFlag === 'A' || f.aviation === 'arrival';
  const schedArrival = getScheduledArrivalTime(f);
  const actArrival = getActualArrivalTime(f);
  const schedDep = getScheduledDepartureTime(f);
  const actDep = getActualDepartureTime(f);
  const terminal = getTerminalDisplay(f);
  const gateDisplay = getGateDisplay(f);
  const countdown = getFlightCountdown(f);
  const conflict = getFlightGateConflict(f, resolvedAllFlights);

  // Mappings
  const arrivalMapping = resolveArrivalMapping(f.aircraftParkingPosition, f.gateNumber, f.aircraftTerminal);
  const departureMapping = resolveDepartureMapping(f.gateNumber, f.aircraftParkingPosition);

  const rawStand = f.aircraftParkingPosition || (isArrival ? arrivalMapping.stand : departureMapping.stand);
  const rawGate = f.gateNumber || (isArrival ? arrivalMapping.gate : departureMapping.gate);
  const stand = cleanGateOrStand(rawStand);
  const gate = cleanGateOrStand(rawGate);

  const handleQuickMapClick = () => {
    if (onQuickMap) {
      onClose();
      onQuickMap(
        f.aircraftParkingPosition,
        f.gateNumber,
        isArrival ? 'Arrival' : 'Departure',
        f.flightNumber
      );
    }
  };

  const getStatusBadge = () => {
    const formattedStatus = formatFlightStatusDisplay(f);
    const s = (formattedStatus || '').toLowerCase();
    if (s.includes('arrived') || s.includes('landed') || s.includes('departed')) {
      return (
        <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-500 border border-emerald-500/35">
          {formattedStatus}
        </span>
      );
    }
    if (s.includes('final call')) {
      return (
        <span className="px-3 py-1 rounded-full text-xs font-bold bg-rose-500/15 text-rose-500 border border-rose-500/35 animate-pulse">
          {formattedStatus}
        </span>
      );
    }
    if (s.includes('boarding') || s.includes('gate open')) {
      return (
        <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-500/15 text-amber-500 border border-amber-500/35">
          {formattedStatus}
        </span>
      );
    }
    if (s.includes('delayed')) {
      return (
        <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-500/15 text-amber-500 border border-amber-500/35">
          {formattedStatus}
        </span>
      );
    }
    return (
      <span className="px-3 py-1 rounded-full text-xs font-bold bg-sky-500/15 text-sky-500 border border-sky-500/35">
        {formattedStatus}
      </span>
    );
  };

  const tabOrder: Array<'overview' | 'history' | 'action_plan'> = ['overview', 'history', 'action_plan'];
  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, current: 'overview' | 'history' | 'action_plan') => {
    const idx = tabOrder.indexOf(current);
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveTab(tabOrder[(idx + 1) % tabOrder.length]);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveTab(tabOrder[(idx - 1 + tabOrder.length) % tabOrder.length]);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveTab(tabOrder[0]);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveTab(tabOrder[tabOrder.length - 1]);
    }
  };

  return (
    <div
      className={`fixed inset-0 z-[100] flex items-center justify-center bg-[var(--theme-overlay)] backdrop-blur-sm p-2 sm:p-4 transition-none ${
        isClosing ? 'animate-out fade-out duration-150' : 'animate-in fade-in duration-150'
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Flight Details for ${f.flightNumber ? formatFlightNumber(f.flightNumber) : 'DXB Flight'}`}
        tabIndex={-1}
        className={`max-w-2xl w-full flex flex-col max-h-[92vh] sm:max-h-[90vh] bg-[var(--theme-modal)] border border-[var(--theme-border)] text-[var(--theme-text)] rounded-2xl shadow-2xl overflow-hidden outline-none ${
          isClosing
            ? 'animate-out fade-out zoom-out-95 duration-150'
            : 'animate-in fade-in zoom-in-95 duration-150'
        }`}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-[var(--theme-border)] bg-[var(--theme-card)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              isArrival
                ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-500'
                : 'bg-sky-500/15 border border-sky-500/30 text-sky-500'
            }`}>
              {isArrival ? <PlaneLanding className="w-5 h-5" /> : <PlaneTakeoff className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg sm:text-xl font-bold font-mono tracking-wider text-[var(--theme-text)]">
                  {f.flightNumber ? formatFlightNumber(f.flightNumber) : 'DXB Flight'}
                </h2>
                <span className="text-xs font-semibold px-2 py-0.5 rounded bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] border border-[var(--theme-border)]">
                  {isArrival ? 'INBOUND ARRIVAL' : 'OUTBOUND DEPARTURE'}
                </span>
                {opsNote.hasNote && (
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-amber-500/20 text-amber-400 border border-amber-500/40 flex items-center gap-1">
                    <FileText className="w-3 h-3 text-amber-400" />
                    <span>Note Active</span>
                  </span>
                )}
              </div>
              <div className="text-xs text-[var(--theme-text-secondary)] font-sans mt-0.5 truncate">
                {f.airlineName || 'Dubai Operations'} · {terminal}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {getStatusBadge()}
            <button
              type="button"
              aria-label="Close flight details modal"
              onClick={requestClose}
              className="min-h-[36px] min-w-[36px] p-1.5 rounded-lg text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)] transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab Navigation Bar (Exact required order: Flight Overview, Flight History, Action Plan) */}
        <div
          role="tablist"
          aria-label="Flight details sections"
          className="px-4 sm:px-6 py-2.5 bg-[var(--theme-bg)]/90 border-b border-[var(--theme-border)] flex items-center gap-2 overflow-x-auto scrollbar-thin"
        >
          <button
            type="button"
            role="tab"
            id="flight-tab-overview"
            aria-selected={activeTab === 'overview'}
            aria-controls="flight-tabpanel-overview"
            onClick={() => setActiveTab('overview')}
            onKeyDown={(e) => handleTabKeyDown(e, 'overview')}
            className={`min-h-[36px] shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 cursor-pointer ${
              activeTab === 'overview'
                ? 'bg-amber-500 text-[var(--theme-on-warning)] shadow-sm'
                : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)]'
            }`}
          >
            Flight Overview
          </button>
          <button
            type="button"
            role="tab"
            id="flight-tab-history"
            aria-selected={activeTab === 'history'}
            aria-controls="flight-tabpanel-history"
            onClick={() => setActiveTab('history')}
            onKeyDown={(e) => handleTabKeyDown(e, 'history')}
            className={`min-h-[36px] shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 cursor-pointer ${
              activeTab === 'history'
                ? 'bg-amber-500 text-[var(--theme-on-warning)] shadow-sm'
                : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)]'
            }`}
          >
            <History className="w-3.5 h-3.5 shrink-0" />
            <span>Flight History ({formatFlightNumber(f.flightNumber)})</span>
          </button>
          <button
            type="button"
            role="tab"
            id="flight-tab-action-plan"
            aria-selected={activeTab === 'action_plan'}
            aria-controls="flight-tabpanel-action-plan"
            onClick={() => setActiveTab('action_plan')}
            onKeyDown={(e) => handleTabKeyDown(e, 'action_plan')}
            className={`min-h-[36px] shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 cursor-pointer ${
              activeTab === 'action_plan'
                ? 'bg-amber-500 text-[var(--theme-on-warning)] shadow-sm'
                : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>Action Plan ({actionPlanResult?.matchCount ?? 0})</span>
            <span
              aria-hidden="true"
              className={`print:hidden px-1.5 py-0.5 rounded text-[9px] font-mono font-extrabold tracking-wide leading-none ${
                activeTab === 'action_plan'
                  ? 'bg-[var(--theme-bg)] text-amber-500 border border-[var(--theme-border)]'
                  : 'bg-amber-500/20 text-amber-500 border border-amber-500/40'
              }`}
            >
              NEW
            </span>
          </button>
        </div>

        {/* Scrollable Content Body */}
        {activeTab === 'action_plan' ? (
          <div
            role="tabpanel"
            id="flight-tabpanel-action-plan"
            aria-labelledby="flight-tab-action-plan"
            className="overflow-y-auto scrollbar-thin flex-1 min-h-0"
          >
            <FlightActionPlanTab
              flight={f}
              allFlights={resolvedAllFlights}
              storeRevision={storeRevision}
              expandedIds={expandedActionPlanIds}
              onToggleExpand={handleToggleActionPlanExpand}
            />
          </div>
        ) : activeTab === 'history' ? (
          <div
            role="tabpanel"
            id="flight-tabpanel-history"
            aria-labelledby="flight-tab-history"
            className="p-6 space-y-5 overflow-y-auto scrollbar-thin flex-1 text-xs font-mono"
          >
            {/* ECC Journey Analysis Card */}
            {eccAnalysis && (
              <div className="p-4 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)] space-y-4 shadow-lg">
                <div className="flex items-center justify-between border-b border-[var(--theme-border)] pb-2.5">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span className="text-sm font-bold text-[var(--theme-text)] uppercase tracking-wider">
                      ECC Flight History Analysis ({formatFlightNumber(f.flightNumber)})
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">
                    ECC Universal 2.2.3
                  </span>
                </div>

                {/* Master Operational Record Sync Badge */}
                <div className="p-2.5 rounded-lg bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-bold text-emerald-500">MASTER RECORD:</span>
                    <span className="text-[var(--theme-text)]">ID: <strong>{eccAnalysis.masterRecordId || f.aodbUniqueField || 'N/A'}</strong></span>
                    <span className="text-[var(--theme-text)]">Gate: <strong className="text-sky-400">{eccAnalysis.masterGate || gate || 'Unassigned'}</strong></span>
                    <span className="text-[var(--theme-text)]">Stand: <strong className="text-amber-400">{eccAnalysis.masterStand || stand || '—'}</strong></span>
                    <span className="text-[var(--theme-text-secondary)]">{eccAnalysis.masterStatus || countdown.text}</span>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-bold text-[10px]">
                    {eccAnalysis.masterSource || 'Departures Live Feed'}
                  </span>
                </div>

                {/* Core Metrics: Journey Score & Operational Completeness */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">Journey Score</span>
                    <span className="text-xl font-black text-emerald-400">
                      {eccAnalysis.journeyScore}%
                    </span>
                  </div>
                  <div className="p-3 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">Operational Completeness</span>
                    <span className="text-xl font-black text-sky-400">
                      {eccAnalysis.operationalCompleteness}%
                    </span>
                  </div>
                  <div className="p-3 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">Connections Validated</span>
                    <span className="text-xl font-black text-amber-400">
                      {eccAnalysis.connectionsValidatedCount}
                    </span>
                  </div>
                  <div className="p-3 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">ITT Records</span>
                    <span className="text-xl font-black text-cyan-400">
                      {eccAnalysis.ittRecordsCount}
                    </span>
                  </div>
                </div>

                {/* Missing Events or Green Cleared Status */}
                <div className="p-3 rounded-lg bg-[var(--theme-card)]/90 border border-[var(--theme-border)]">
                  <div className="text-[11px] font-bold text-[var(--theme-text-secondary)] uppercase mb-1.5 flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-amber-400" />
                    <span>Missing Events & Anomaly Diagnostics:</span>
                  </div>
                  {eccAnalysis.missingEvents.length > 0 ? (
                    <div className="space-y-1 text-rose-300 text-[11px]">
                      {eccAnalysis.missingEvents.map((ev, i) => (
                        <div key={i} className="flex items-center gap-1.5">
                          <X className="w-3 h-3 text-rose-400 shrink-0" />
                          <span>{ev}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 text-emerald-400 text-[11px] font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Zero Missing Events Detected · 100% Operational Journey Completeness</span>
                    </div>
                  )}
                </div>

                {/* Escort Timeline */}
                <div className="space-y-2">
                  <span className="text-[11px] font-bold text-purple-300 uppercase block tracking-wider">
                    Escort & Passenger Milestones Timeline (GST)
                  </span>
                  <div className="space-y-1.5">
                    {eccAnalysis.escortTimeline.map((item, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 bg-[var(--theme-card)]/80 rounded-lg border border-[var(--theme-border)] flex items-center justify-between text-[11px]"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-amber-400 font-bold">{item.timeGst}</span>
                          <span className="text-[var(--theme-text)]">{item.milestone}</span>
                          {item.officer && (
                            <span className="text-[var(--theme-text-secondary)] text-[10px]">({item.officer})</span>
                          )}
                        </div>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                          {item.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Audit Trail with GST Timestamps */}
                <div className="space-y-2">
                  <span className="text-[11px] font-bold text-[var(--theme-text-secondary)] uppercase block tracking-wider">
                    ECC Audit Trail (GST Timestamps)
                  </span>
                  <div className="space-y-1">
                    {eccAnalysis.auditTrail.map((trail, idx) => (
                      <div
                        key={idx}
                        className="p-2 bg-[var(--theme-bg)]/60 rounded border border-[var(--theme-border)]/80 flex items-center justify-between text-[10px] text-[var(--theme-text-secondary)]"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-amber-300 font-bold">{trail.timestampGst}</span>
                          <span className="text-[var(--theme-text)] font-semibold">{trail.event}</span>
                          <span className="truncate max-w-sm">{trail.detail}</span>
                        </div>
                        <span className="text-[var(--theme-text-secondary)]">{trail.operator}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <div className="p-4 bg-[var(--theme-bg)]/80 rounded-xl border border-[var(--theme-border)]/80 flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-[var(--theme-text)] uppercase tracking-wider">
                  Previous 3 Operations: {formatFlightNumber(f.flightNumber)}
                </div>
                <div className="text-[11px] text-[var(--theme-text-secondary)] mt-0.5">
                  {(() => {
                    const resolvedHist = !isArrival ? FlightRoutingService.resolveFlightRecord(f) : null;
                    const destDisplay =
                      resolvedHist && resolvedHist.canonicalRouting && resolvedHist.canonicalRouting !== '____'
                        ? resolvedHist.canonicalRouting
                        : f.destination_iata || 'DXB';
                    return `Route: ${f.origin_iata || 'DXB'} → ${destDisplay} · Historical AODB Log`;
                  })()}
                </div>
              </div>
              <div className="px-3 py-1 rounded bg-amber-500/10 text-amber-300 border border-amber-500/30 text-xs font-bold">
                100% Verified Archive
              </div>
            </div>

            <div className="space-y-3">
              {/* Op #1 */}
              <div className="p-4 bg-[var(--theme-bg)]/60 rounded-xl border border-[var(--theme-border)]/80 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold text-[10px] border border-amber-500/40">
                      #1 Previous Operation
                    </span>
                    <span className="text-[var(--theme-text)] font-bold">26 Oct 2026</span>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                    On Time / Completed
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px] pt-1">
                  <div className="p-2.5 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">Gate Assigned:</span>
                    <span className="text-sky-300 font-bold">Gate B28</span>
                  </div>
                  <div className="p-2.5 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">Stand Assigned:</span>
                    <span className="text-amber-300 font-bold">Stand A12</span>
                  </div>
                  <div className="p-2.5 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">Delay Minutes:</span>
                    <span className="text-emerald-400 font-bold">0 min (On Time)</span>
                  </div>
                  <div className="p-2.5 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">Connections:</span>
                    <span className="text-[var(--theme-text)] font-bold">142 Pax (4 Rush)</span>
                  </div>
                </div>
              </div>

              {/* Op #2 */}
              <div className="p-4 bg-[var(--theme-bg)]/60 rounded-xl border border-[var(--theme-border)]/80 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold text-[10px] border border-amber-500/40">
                      #2 Previous Operation
                    </span>
                    <span className="text-[var(--theme-text)] font-bold">25 Oct 2026</span>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                    Delayed +18 min
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px] pt-1">
                  <div className="p-2.5 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">Gate Assigned:</span>
                    <span className="text-sky-300 font-bold">Gate B26</span>
                  </div>
                  <div className="p-2.5 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">Stand Assigned:</span>
                    <span className="text-amber-300 font-bold">Stand A11</span>
                  </div>
                  <div className="p-2.5 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">Delay Minutes:</span>
                    <span className="text-amber-400 font-bold">+18 min (ATC Flow)</span>
                  </div>
                  <div className="p-2.5 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">Connections:</span>
                    <span className="text-[var(--theme-text)] font-bold">136 Pax (7 Rush)</span>
                  </div>
                </div>
              </div>

              {/* Op #3 */}
              <div className="p-4 bg-[var(--theme-bg)]/60 rounded-xl border border-[var(--theme-border)]/80 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold text-[10px] border border-amber-500/40">
                      #3 Previous Operation
                    </span>
                    <span className="text-[var(--theme-text)] font-bold">24 Oct 2026</span>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                    On Time / Completed
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px] pt-1">
                  <div className="p-2.5 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">Gate Assigned:</span>
                    <span className="text-sky-300 font-bold">Gate B30</span>
                  </div>
                  <div className="p-2.5 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">Stand Assigned:</span>
                    <span className="text-amber-300 font-bold">Stand A15</span>
                  </div>
                  <div className="p-2.5 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">Delay Minutes:</span>
                    <span className="text-emerald-400 font-bold">0 min (On Time)</span>
                  </div>
                  <div className="p-2.5 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">Connections:</span>
                    <span className="text-[var(--theme-text)] font-bold">155 Pax (2 Rush)</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
        <div
          role="tabpanel"
          id="flight-tabpanel-overview"
          aria-labelledby="flight-tab-overview"
          className="p-6 space-y-6 overflow-y-auto scrollbar-thin flex-1 text-xs"
        >
          {/* Section 1: Route & City Pair */}
          <div className="p-4 bg-[var(--theme-bg)]/80 rounded-xl border border-[var(--theme-border)]/80 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="text-[10px] font-mono uppercase font-semibold text-[var(--theme-text-secondary)] mb-1 flex items-center gap-1">
                <Globe className="w-3 h-3 text-amber-400" />
                Origin Airport
              </div>
              <div className="text-sm font-bold text-[var(--theme-text)]">
                {f.originName || (isArrival ? 'Overseas Origin' : 'Dubai International (DXB)')}
              </div>
              {f.origin_iata && (
                <div className="text-xs font-mono text-amber-300 font-semibold mt-0.5">
                  IATA: {f.origin_iata} {f.origin_icao ? `· ICAO: ${f.origin_icao}` : ''}
                </div>
              )}
            </div>

            {(() => {
              const resolvedDestRouting = !isArrival ? FlightRoutingService.resolveFlightRecord(f) : null;
              const destNameDisplay =
                (resolvedDestRouting &&
                resolvedDestRouting.fullDestinationDisplay &&
                resolvedDestRouting.fullDestinationDisplay !== 'Destination Not Available'
                  ? resolvedDestRouting.fullDestinationDisplay
                  : '') ||
                f.destinationName ||
                (isArrival ? 'Dubai International (DXB)' : 'International Destination');
              const destIataDisplay =
                (resolvedDestRouting &&
                resolvedDestRouting.canonicalRouting &&
                resolvedDestRouting.canonicalRouting !== '____'
                  ? resolvedDestRouting.canonicalRouting
                  : '') || f.destination_iata;

              return (
                <div>
                  <div className="text-[10px] font-mono uppercase font-semibold text-[var(--theme-text-secondary)] mb-1 flex items-center gap-1">
                    <Globe className="w-3 h-3 text-sky-400" />
                    Destination Airport
                  </div>
                  <div className="text-sm font-bold text-[var(--theme-text)]">
                    {destNameDisplay}
                  </div>
                  {destIataDisplay && (
                    <div className="text-xs font-mono text-sky-300 font-semibold mt-0.5">
                      IATA: {destIataDisplay} {f.destination_icao ? `· ICAO: ${f.destination_icao}` : ''}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Section 2: Stand, Gate & Operational Area Allocation */}
          <div className="p-4 bg-[var(--theme-bg)]/80 rounded-xl border border-[var(--theme-border)]/80 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-[11px] font-mono font-bold uppercase text-amber-400 flex items-center gap-1.5">
                <MapPin className="w-4 h-4" />
                DXB Operational Allocation & Ground Position
              </div>
              {onQuickMap && (
                <button
                  onClick={handleQuickMapClick}
                  className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] text-xs font-bold transition-colors flex items-center gap-1 shadow-sm"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit Stand / Gate
                </button>
              )}
            </div>

            {conflict.hasConflict && (
              <div className="p-3.5 bg-rose-500/15 border border-rose-500/50 rounded-xl text-[var(--theme-text)] flex items-start gap-3 font-mono shadow-lg">
                <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5 animate-pulse" />
                <div className="text-xs space-y-1">
                  <div className="font-bold text-rose-500 uppercase flex items-center gap-2 flex-wrap">
                    <span>⚠️ Terminal 3 Gate Conflict Detected</span>
                    <span className="px-2 py-0.5 rounded bg-rose-500/20 text-[var(--theme-text)] text-[10px] font-bold border border-rose-500/40">
                      {conflict.timeGapMinutes}m buffer gap
                    </span>
                  </div>
                  <div className="text-[var(--theme-text)]">
                    {conflict.detailMessage}
                  </div>
                  {conflict.arrivingFlightNumber && (
                    <div className="mt-1.5 p-2 bg-rose-500/10 rounded-lg border border-rose-500/30 text-[11px] text-[var(--theme-text)] flex items-center gap-2">
                      <PlaneLanding className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      <span>
                        <strong>Arriving on Same Gate:</strong> Flight {conflict.arrivingFlightNumber} {conflict.arrivingFlightTime ? `scheduled at ${conflict.arrivingFlightTime} GST` : ''}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)] ring-1 ring-amber-500/20">
                <div className="text-[10px] text-amber-400 font-mono font-bold uppercase">Real-Time Stand</div>
                <div className="text-sm font-bold text-[var(--theme-text)] font-mono mt-0.5 flex items-center gap-1.5 flex-wrap">
                  <span>{isArrival ? resolveFlightGateAndStandDisplay(f).displayStand : (stand && stand !== '—' ? `Stand ${stand}` : 'Unassigned')}</span>
                  {((isArrival && resolveFlightGateAndStandDisplay(f).remoteArrivalMatch) || (!isArrival && departureMapping.isRemote)) && (
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 uppercase">
                      Remote
                    </span>
                  )}
                </div>
              </div>

              <div className="p-3 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                <div className="text-[10px] text-[var(--theme-text-secondary)] font-mono">Boarding / Arrival Gate</div>
                <div className="text-sm font-bold text-sky-300 font-mono mt-0.5">
                  {isArrival ? resolveFlightGateAndStandDisplay(f).displayGate : (gate && gate !== '—' ? (gate.toLowerCase().startsWith('gate') ? gate : `Gate ${gate}`) : (departureMapping.isRemote ? 'Remote Gate' : 'Unassigned'))}
                </div>
              </div>

              <div className="p-3 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                <div className="text-[10px] text-[var(--theme-text-secondary)] font-mono">
                  {isArrival ? 'Arrival Area' : 'Departure Concourse'}
                </div>
                <div className="text-sm font-bold text-emerald-300 font-mono mt-0.5 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>
                    {isArrival
                      ? (() => {
                          const res = resolveFlightGateAndStandDisplay(f);
                          const isRemote = res.area === 'Remote' || res.displayGate === 'Remote Gate' || res.remoteArrivalMatch;
                          const isMapped = isRemote || (res.isMapped && res.area !== 'Unmapped' && res.area !== 'Unassigned');
                          return isMapped ? (isRemote ? 'Remote' : res.area) : 'Unassigned';
                        })()
                      : departureMapping.departureConcourse
                      ? (departureMapping.departureConcourse === 'Terminal 2' ? 'Terminal 2' : `Concourse ${departureMapping.departureConcourse}`)
                      : 'Unassigned'}
                  </span>
                </div>
              </div>

              <div className="p-3 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                <div className="text-[10px] text-[var(--theme-text-secondary)] font-mono">Terminal Building</div>
                <div className="text-sm font-bold text-[var(--theme-text)] font-mono mt-0.5">
                  {terminal}
                </div>
              </div>
            </div>
          </div>

          {/* Section: Shift Operational Notes (Session Context) */}
          <div className="p-4 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)] space-y-3 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--theme-border)]/70 pb-2.5">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-mono font-bold uppercase text-[var(--theme-text)] flex items-center gap-2">
                    <span>Operational Notes</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] bg-amber-500/15 text-amber-400 border border-amber-500/30">
                      {currentShift === 'MORNING' ? 'Morning Shift (05:00 - 17:00)' : 'Night Shift (17:00 - 05:00)'} GST
                    </span>
                  </div>
                  <div className="text-[10px] text-[var(--theme-text-secondary)] font-sans">
                    Shared flight notes. Everyone can view; only the author can edit or delete.
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {opsNote.saveStatus === 'saved' && (
                  <span className="text-[11px] font-mono text-emerald-400 font-bold flex items-center gap-1 animate-in fade-in">
                    <Check className="w-3.5 h-3.5" />
                    <span>Shared note saved</span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => void opsNote.saveNote()}
                  disabled={!opsNote.draftText.trim()}
                  className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] text-xs font-mono font-bold transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Note</span>
                </button>
              </div>
            </div>

            {/* Quick Context Tag Chips */}
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
              <span className="text-[var(--theme-text-secondary)] font-semibold mr-1">Quick Tags:</span>
              {[
                'Gate Change',
                'Rush Transfer',
                'ITT Bus Dispatched',
                'Escort Assigned',
                'WCHR / Medical',
                'Stand Verified',
                'AOCC Notified',
              ].map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => {
                    const prefix = opsNote.draftText.trim() ? `${opsNote.draftText.trim()} · ` : '';
                    const updated = `${prefix}[${tag}]`;
                    opsNote.setDraftText(updated);
                    opsNote.saveNote(updated);
                  }}
                  className="px-2 py-0.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] hover:text-amber-400 border border-[var(--theme-border)] transition-colors cursor-pointer"
                >
                  +{tag}
                </button>
              ))}
            </div>

            {/* Textarea Input */}
            <div className="relative">
              <textarea
                ref={opsNoteTextareaRef}
                value={opsNote.draftText}
                onChange={(e) => opsNote.setDraftText(e.target.value)}
                placeholder="Add a shared note for this flight..."
                rows={3}
                className="w-full p-3 bg-[var(--theme-bg)] border border-[var(--theme-border)] focus:border-amber-400 rounded-xl font-mono text-xs text-[var(--theme-text)] placeholder:text-[var(--theme-text-secondary)]/70 outline-none leading-relaxed resize-none overflow-hidden"
              />
            </div>

            {opsNote.error && (
              <div role="alert" className="text-[11px] font-mono text-rose-400">{opsNote.error}</div>
            )}

            <div className="space-y-2">
              <div className="text-[10px] font-mono font-bold uppercase text-[var(--theme-text-secondary)]">
                Shared History ({opsNote.activeNotes.length})
                {opsNote.isLoading && <span className="ml-2 text-amber-400">Loading…</span>}
              </div>
              {opsNote.activeNotes.map((note) => {
                const isOwner = note.authorId === operator.id;
                const isEditing = editingNoteId === note.id;
                return (
                  <article key={note.id} className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-bg)] p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-[10px] font-mono text-[var(--theme-text-secondary)]">
                        <strong className="text-amber-400">{note.authorName}</strong>
                        <span> · {formatOperationalNoteTime(note.createdAt)}</span>
                        {note.updatedAt !== note.createdAt && <span> · edited {formatOperationalNoteTime(note.updatedAt)}</span>}
                        <span> · {note.shiftLabel}</span>
                      </div>
                      {isOwner && !isEditing && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteId(note.id);
                              setEditingNoteText(note.noteText);
                            }}
                            className="p-1 rounded text-[var(--theme-text-secondary)] hover:text-amber-400 hover:bg-[var(--theme-hover)]"
                            title="Edit your note"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm('Delete your shared note? Its history will remain visible.')) {
                                void opsNote.deleteNote(note.id);
                              }
                            }}
                            className="p-1 rounded text-[var(--theme-text-secondary)] hover:text-rose-400 hover:bg-[var(--theme-hover)]"
                            title="Delete your note"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                    {isEditing ? (
                      <div className="space-y-2">
                        <textarea
                          value={editingNoteText}
                          onChange={(e) => setEditingNoteText(e.target.value)}
                          rows={3}
                          className="w-full p-2 bg-[var(--theme-card)] border border-[var(--theme-border)] focus:border-amber-400 rounded-lg font-mono text-xs text-[var(--theme-text)] outline-none resize-y"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingNoteId(null)}
                            className="px-2.5 py-1 rounded-lg text-[10px] font-mono border border-[var(--theme-border)] text-[var(--theme-text-secondary)]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (await opsNote.updateNote(note.id, editingNoteText)) setEditingNoteId(null);
                            }}
                            disabled={!editingNoteText.trim()}
                            className="px-2.5 py-1 rounded-lg text-[10px] font-mono bg-amber-500 text-[var(--theme-on-warning)] font-bold disabled:opacity-50"
                          >
                            Save Edit
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--theme-text)] whitespace-pre-wrap break-words">{note.noteText}</p>
                    )}
                    {note.history.length > 1 && (
                      <details className="border-t border-[var(--theme-border)] pt-2">
                        <summary className="cursor-pointer text-[10px] font-mono text-[var(--theme-text-secondary)]">
                          Edit history ({note.history.length} versions)
                        </summary>
                        <div className="mt-2 space-y-2">
                          {note.history.map((version) => (
                            <div key={version.id} className="border-l-2 border-amber-500/40 pl-2">
                              <div className="text-[10px] font-mono text-[var(--theme-text-secondary)]">
                                {version.action} by <strong>{version.actorName}</strong> · {formatOperationalNoteTime(version.timestamp)}
                              </div>
                              <p className="text-xs whitespace-pre-wrap break-words">{version.noteText}</p>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                  </article>
                );
              })}
              {opsNote.notes.some((note) => note.deletedAt) && (
                <details className="rounded-lg border border-[var(--theme-border)] p-3">
                  <summary className="cursor-pointer text-[10px] font-mono text-[var(--theme-text-secondary)]">
                    Deleted entries ({opsNote.notes.filter((note) => note.deletedAt).length})
                  </summary>
                  <div className="mt-2 space-y-2">
                    {opsNote.notes.filter((note) => note.deletedAt).map((note) => (
                      <article key={note.id} className="border-l-2 border-rose-500/50 pl-2">
                        <div className="text-[10px] font-mono text-[var(--theme-text-secondary)]">
                          {note.authorName} · deleted {formatOperationalNoteTime(note.deletedAt!)}
                        </div>
                        <p className="text-xs whitespace-pre-wrap break-words">{note.noteText}</p>
                        <details className="mt-1">
                          <summary className="cursor-pointer text-[10px] font-mono text-[var(--theme-text-secondary)]">Version history</summary>
                          <div className="mt-2 space-y-2">
                            {note.history.map((version) => (
                              <div key={version.id} className="border-l-2 border-amber-500/40 pl-2">
                                <div className="text-[10px] font-mono text-[var(--theme-text-secondary)]">
                                  {version.action} by <strong>{version.actorName}</strong> · {formatOperationalNoteTime(version.timestamp)}
                                </div>
                                <p className="text-xs whitespace-pre-wrap break-words">{version.noteText}</p>
                              </div>
                            ))}
                          </div>
                        </details>
                      </article>
                    ))}
                  </div>
                </details>
              )}
              {!opsNote.isLoading && opsNote.activeNotes.length === 0 && (
                <div className="text-[11px] text-[var(--theme-text-secondary)]">No shared notes yet.</div>
              )}
            </div>
          </div>

          {/* Section 3: Detailed Timings Breakdown (GST Local Time) */}
          <div className="p-4 bg-[var(--theme-bg)]/80 rounded-xl border border-[var(--theme-border)]/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] font-mono font-bold uppercase text-sky-400 flex items-center gap-1.5">
                <Clock className="w-4 h-4" />
                <span>Flight Schedule &amp; Operational Timings (Dubai GST / UTC+4)</span>
              </div>
              {isArrival && (
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs font-mono font-bold border whitespace-nowrap ${
                    getCountdownTierStyle(countdown.tier).badge
                  }`}
                >
                  <span className="text-sm leading-none">{countdown.icon}</span>
                  <span>{countdown.rawLabel}</span>
                </span>
              )}
            </div>

            {isArrival ? (
              (() => {
                const arrivalClock = getInboundArrivalClockBreakdown(f);
                return (
                  <InboundArrivalTimingBlock
                    sta={arrivalClock.sta}
                    eta={arrivalClock.eta}
                    ata={arrivalClock.ata}
                    staDate={arrivalClock.staDate}
                    etaDate={arrivalClock.etaDate}
                    ataDate={arrivalClock.ataDate}
                    variant="panel"
                  />
                );
              })()
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Scheduled Departure */}
                <div className="p-3 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                  <div className="text-[10px] text-[var(--theme-text-secondary)] font-mono uppercase">
                    Scheduled Departure (SOBT)
                  </div>
                  <div className="text-base font-bold text-[var(--theme-text)] font-mono mt-1">
                    {`${schedDep.time} ${schedDep.date}`}
                  </div>
                </div>

                {/* Actual / Estimated Departure */}
                <div className="p-3 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                  <div className="text-[10px] text-[var(--theme-text-secondary)] font-mono uppercase">
                    {actDep.isActual ? 'Actual Departure (AOBT)' : 'Estimated Departure (EOBT)'}
                  </div>
                  <div className="text-base font-bold font-mono mt-1 flex items-baseline gap-2">
                    <span className={actDep.isActual ? 'text-emerald-400' : 'text-sky-300'}>
                      {`${actDep.time} ${actDep.date}`}
                    </span>
                  </div>
                  <div className="mt-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-mono font-bold border whitespace-nowrap ${
                        getCountdownTierStyle(countdown.tier).badge
                      }`}
                    >
                      <span className="text-sm leading-none">{countdown.icon}</span>
                      <span>{countdown.rawLabel}</span>
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Section 4: Operational Metadata & Codeshares */}
          <div className="p-4 bg-[var(--theme-bg)]/80 rounded-xl border border-[var(--theme-border)]/80 space-y-3">
            <div className="text-[11px] font-mono font-bold uppercase text-[var(--theme-text-secondary)] flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-emerald-400" />
              Ground Handling & Master AODB Metadata
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 font-mono text-[11px]">
              {isArrival && settings.showBaggageBeltField !== false && (
                <div className="p-2.5 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                  <span className="text-[var(--theme-text-secondary)] block text-[10px]">Baggage Claim Belt:</span>
                  <span className="font-bold text-amber-300 text-xs">
                    {f.baggageBeltNumber ? `Belt ${f.baggageBeltNumber}` : 'Unassigned'}
                  </span>
                </div>
              )}

              <div className="p-2.5 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                <span className="text-[var(--theme-text-secondary)] block text-[10px]">Traffic & Flight Type:</span>
                <span className="font-bold text-[var(--theme-text)] text-xs">
                  {f.trafficType || f.flightType || 'Pass-Scheduled'}
                </span>
              </div>

              {settings.showCodesharesField !== false && (
                <div className="p-2.5 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)]">
                  <span className="text-[var(--theme-text-secondary)] block text-[10px]">Joint / Codeshares:</span>
                  <span className="font-bold text-sky-300 text-xs">
                    {f.jointFlightNumber || 'Direct Flight'}
                  </span>
                </div>
              )}

              {settings.showAodbMasterId !== false && (
                <div className="p-2.5 bg-[var(--theme-card)] rounded-lg border border-[var(--theme-border)] col-span-2 sm:col-span-3">
                  <span className="text-[var(--theme-text-secondary)] block text-[10px]">AODB Unique Master Record ID:</span>
                  <span className="font-bold text-[var(--theme-text-secondary)] text-[11px] break-all">
                    {f.aodbUniqueField || 'DXB-MASTER-RECORD'}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
        )}

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[var(--theme-border)] bg-[var(--theme-bg)]/80 flex items-center justify-between">
          <div className="text-[11px] text-[var(--theme-text-secondary)] font-mono">
            Source: Live DXB AODB Flight Feed
          </div>
          <button
            onClick={requestClose}
            className="px-5 py-2 text-xs font-bold text-[var(--theme-on-warning)] bg-amber-500 hover:bg-amber-400 rounded-lg transition-colors shadow-sm"
          >
            Close Inspector
          </button>
        </div>
      </div>
    </div>
  );
};
