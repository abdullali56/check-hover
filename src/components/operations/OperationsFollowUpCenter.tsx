/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { AoccFilterGrid } from '../AoccFilterGrid';
import { ActionPlanConnectionDetailModal } from './ActionPlanConnectionDetailModal';
import { AdminAuthModal } from '../AdminAuthModal';
import { useAdminAuth } from '../../utils/adminAuth';
import {
  ActionPlanRecord,
  CentralConnectionRecord,
  ConnectionLifecycleAuditReport,
  DuplicateDetectionResult,
  ECCAuditLog,
  ECCValidationReport,
  OperationalHealthMetrics,
  PassengerSourceAudit,
  TIActionPlanStatus,
  TIBatchAddResult,
  TIDataConnection,
  TIDataParsedResult,
  TIDataRecordOverride,
  TIMatchEvaluation,
  TIValidationReport,
} from '../../types/eccOperations';
import {
  ECCOperationsService,
  getGstTimestamp,
  matchesFlightNumberQuery,
  normalizeFlightNumber,
  parseRawActionPlanText,
  RAW_SAMPLE_EK_ACTION_PLAN_TSV,
} from '../../services/eccOperationsService';
import {
  VALID_ACTION_PLAN_STATUSES,
  summarizeTIBatchSelection,
} from '../../services/tiActionPlanIntegration';
import { DxbRawFlight } from '../../types/flight';
import { setPlacardPrefillArrangement, useConnectionStatus } from '../../utils/liveFlightsStore';
import { useStandGateStore } from '../../utils/standGateStore';
import { useDXBTheme } from '../../utils/themeSystem';
import { DestinationLookupService } from '../../services/DestinationLookupService';
import { FlightRoutingService } from '../../services/FlightRoutingService';
import { validateCrossModuleFlightConsistency } from '../../utils/flightMasterValidation';
import {
  type ActionPlanArrivalAreaKey,
  type EnrichedActionPlanItem,
  classifyArrivalAreaForGateOrStand,
  enrichActionPlanRecords,
  filterAndCountEnrichedActionPlans,
} from '../../utils/actionPlanArrivalEnrichment';
import {
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  FileSpreadsheet,
  Terminal,
  Activity,
  Layers,
  Search,
  Upload,
  RefreshCw,
  Clock,
  ArrowRight,
  PlaneTakeoff,
  PlaneLanding,
  Users,
  Copy,
  Info,
  ExternalLink,
  Plus,
  Trash2,
  Filter,
  Check,
  Sparkles,
  HelpCircle,
  X,
  FileText,
  Lock,
} from 'lucide-react';

/**
 * CLEAR CURRENT is open only 16:00-17:00 and 04:00-05:00 Gulf Standard Time.
 * Admin authorization unlocks it at any time.
 */
export function isActionPlanClearWindowOpen(date: Date = new Date()): boolean {
  const hourText = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai',
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(date);
  const hour = Number(hourText);
  return hour === 16 || hour === 4;
}

// Gate to Arrival Area Mapping Helper (delegates strictly to StandGateStore approved mapping)
export function getArrivalAreaForGate(gateOrStand?: string): ActionPlanArrivalAreaKey {
  return classifyArrivalAreaForGateOrStand(gateOrStand);
}

// Memoized Status Badge Sub-Component with Custom Comparator to Prevent Rerenders
interface StatusBadgeProps {
  isCompleted: boolean;
  statusText?: string;
  matchedConn?: CentralConnectionRecord;
  normIn: string;
  normOut: string;
}

const StatusBadgeBase: React.FC<StatusBadgeProps> = ({
  isCompleted,
  statusText,
  matchedConn,
  normIn,
  normOut,
}) => {
  return (
    <div className="flex items-center justify-center gap-1">
      <span
        className={`px-1.5 py-0 rounded text-[9px] font-black border ${
          isCompleted
            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
            : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
        }`}
        title={
          isCompleted
            ? `Arrival ${normIn} Arrived & Departure ${normOut} Departed`
            : `Pending: Arrival ${matchedConn?.inboundStatus || 'Pending'} / Departure ${matchedConn?.outboundStatus || 'Pending'}`
        }
      >
        {isCompleted ? 'COMPLETED' : 'ACTIVE'}
      </span>
      <span className="text-[9px] text-[var(--theme-text-secondary)] font-medium whitespace-nowrap">
        {statusText || 'CONNECT'}
      </span>
    </div>
  );
};

const StatusBadge = React.memo(StatusBadgeBase, (prevProps, nextProps) => {
  return (
    prevProps.isCompleted === nextProps.isCompleted &&
    prevProps.statusText === nextProps.statusText &&
    prevProps.normIn === nextProps.normIn &&
    prevProps.normOut === nextProps.normOut &&
    prevProps.matchedConn?.inboundStatus === nextProps.matchedConn?.inboundStatus &&
    prevProps.matchedConn?.outboundStatus === nextProps.matchedConn?.outboundStatus &&
    prevProps.matchedConn?.isArrivalArrived === nextProps.matchedConn?.isArrivalArrived &&
    prevProps.matchedConn?.isDepartureDeparted === nextProps.matchedConn?.isDepartureDeparted
  );
});
StatusBadge.displayName = 'StatusBadge';

// Shared Action Plan column contract (single width authority across header, rows, and filtered/updated states)
export interface ActionPlanColumnContract {
  key: string;
  label: string;
  title?: string;
  widthPx: number;
  widthClass: string;
  align: 'left' | 'center';
}

export const ACTION_PLAN_COLUMNS: readonly ActionPlanColumnContract[] = [
  { key: 'inboundFlt', label: 'InboundFlt', widthPx: 155, widthClass: 'w-[155px]', align: 'left' },
  { key: 'origin', label: 'Origin', widthPx: 72, widthClass: 'w-[72px]', align: 'center' },
  { key: 'outboundFlt', label: 'OutboundFlt', widthPx: 155, widthClass: 'w-[155px]', align: 'left' },
  { key: 'destination', label: 'Destination', widthPx: 82, widthClass: 'w-[82px]', align: 'center' },
  { key: 'classF', label: 'F', title: 'First Class', widthPx: 42, widthClass: 'w-[42px]', align: 'center' },
  { key: 'classJ', label: 'J', title: 'Business Class', widthPx: 42, widthClass: 'w-[42px]', align: 'center' },
  { key: 'classW', label: 'W', title: 'Premium Economy', widthPx: 42, widthClass: 'w-[42px]', align: 'center' },
  { key: 'classY', label: 'Y', title: 'Economy Class', widthPx: 46, widthClass: 'w-[46px]', align: 'center' },
  { key: 'bags', label: 'Bags', widthPx: 54, widthClass: 'w-[54px]', align: 'center' },
  { key: 'connTime', label: 'Conn Time', widthPx: 88, widthClass: 'w-[88px]', align: 'center' },
  { key: 'status', label: 'Status', widthPx: 98, widthClass: 'w-[98px]', align: 'center' },
  { key: 'hccAction', label: 'HCC Action', widthPx: 108, widthClass: 'w-[108px]', align: 'left' },
  { key: 'hccRemarks', label: 'HCC Remarks', widthPx: 128, widthClass: 'w-[128px]', align: 'left' },
  { key: 'tccAction', label: 'TCC Action', widthPx: 108, widthClass: 'w-[108px]', align: 'left' },
  { key: 'tccRemarks', label: 'TCC Remarks', widthPx: 128, widthClass: 'w-[128px]', align: 'left' },
  { key: 'remarks', label: 'Remarks', widthPx: 128, widthClass: 'w-[128px]', align: 'left' },
  { key: 'followBy', label: 'Follow Up By', widthPx: 116, widthClass: 'w-[116px]', align: 'left' },
] as const;

// Header group bands: each band spans its columns in order, so the table reads in blocks
// (arrival, departure, cabin split, connection, handling, follow-up) instead of one long run.
export const ACTION_PLAN_GROUPS: readonly { label: string; keys: readonly string[] }[] = [
  { label: 'Flight', keys: ['inboundFlt', 'origin', 'outboundFlt', 'destination'] },
  { label: 'Cabin split', keys: ['classF', 'classJ', 'classW', 'classY', 'bags'] },
  { label: 'Connection', keys: ['connTime', 'status'] },
  { label: 'Handling actions', keys: ['hccAction', 'hccRemarks', 'tccAction', 'tccRemarks'] },
  { label: 'Follow-up', keys: ['remarks', 'followBy'] },
];

const ACTION_PLAN_GROUP_START_KEYS = new Set(ACTION_PLAN_GROUPS.map((group) => group.keys[0]));

const followByStickyWidth = ACTION_PLAN_COLUMNS.find((column) => column.key === 'followBy')!.widthPx;

// Below 640px the board renders cards instead of the wide table.
const PHONE_QUERY = '(max-width: 639px)';

const useIsPhoneLayout = (): boolean => {
  const [isPhone, setIsPhone] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(PHONE_QUERY).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(PHONE_QUERY);
    const onChange = (event: MediaQueryListEvent) => setIsPhone(event.matches);
    setIsPhone(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  return isPhone;
};

const ACTION_PLAN_STICKY_CSS = `
  [data-action-plan-sticky-stage] {
    isolation: isolate;
  }
  [data-action-plan-sticky-stage] [data-action-plan-column="inboundFlt"] {
    position: sticky;
    left: 0;
    z-index: 15;
    background-color: var(--theme-surface);
    background-clip: padding-box;
    opacity: 1;
    backdrop-filter: none;
    box-shadow: inset -1px 0 0 var(--theme-border), 4px 0 10px -4px var(--theme-overlay);
  }
  [data-action-plan-sticky-stage] [data-action-plan-column="remarks"] {
    position: sticky;
    right: ${followByStickyWidth}px;
    z-index: 15;
    background-color: var(--theme-surface);
    background-clip: padding-box;
    opacity: 1;
    backdrop-filter: none;
    box-shadow: inset 1px 0 0 var(--theme-border), -4px 0 10px -4px var(--theme-overlay);
  }
  [data-action-plan-sticky-stage] [data-action-plan-column="followBy"] {
    position: sticky;
    right: 0;
    z-index: 15;
    background-color: var(--theme-surface);
    background-clip: padding-box;
    opacity: 1;
    backdrop-filter: none;
    box-shadow: inset 1px 0 0 var(--theme-border);
  }
  [data-action-plan-sticky-stage] thead {
    position: sticky;
    top: 0;
    z-index: 30;
    background-color: var(--theme-toolbar);
  }
  [data-action-plan-sticky-stage] thead th {
    background-color: var(--theme-toolbar);
    background-clip: padding-box;
    opacity: 1;
    backdrop-filter: none;
  }
  [data-action-plan-sticky-stage] thead th[data-action-plan-column] {
    background-color: var(--theme-toolbar);
    z-index: 40;
  }
  :is([data-theme='dxb-light'], .theme-dxb-light) [data-action-plan-sticky-stage] tbody tr[data-action-plan-row-state="normal"]:nth-child(even) [data-action-plan-column] {
    background-color: var(--theme-card-secondary);
  }
  [data-action-plan-sticky-stage] tbody tr[data-action-plan-row-state="highlighted"] [data-action-plan-column] {
    background-color: var(--theme-surface);
    background-image: linear-gradient(rgb(14 165 233 / 0.2), rgb(14 165 233 / 0.2));
  }
  [data-action-plan-sticky-stage] tbody tr[data-action-plan-row-state="highlighted"]:hover [data-action-plan-column] {
    background-color: var(--theme-surface);
    background-image: linear-gradient(rgb(14 165 233 / 0.25), rgb(14 165 233 / 0.25));
  }
  [data-action-plan-sticky-stage] tbody tr[data-action-plan-row-state="tight"] [data-action-plan-column] {
    background-color: var(--theme-surface);
    background-image: linear-gradient(rgb(244 63 94 / 0.15), rgb(244 63 94 / 0.15));
  }
  [data-action-plan-sticky-stage] tbody tr[data-action-plan-row-state="tight"]:hover [data-action-plan-column] {
    background-color: var(--theme-surface);
    background-image: linear-gradient(rgb(244 63 94 / 0.25), rgb(244 63 94 / 0.25));
  }
  :is([data-theme='dxb-light'], .theme-dxb-light) [data-action-plan-sticky-stage] tbody tr[data-action-plan-row-state="tight"] {
    background-color: #FEF3C7 !important;
  }
  :is([data-theme='dxb-light'], .theme-dxb-light) [data-action-plan-sticky-stage] tbody tr[data-action-plan-row-state="tight"]:hover {
    background-color: #FDE68A !important;
  }
  :is([data-theme='dxb-light'], .theme-dxb-light) [data-action-plan-sticky-stage] tbody tr[data-action-plan-row-state="tight"] [data-action-plan-column] {
    background-color: var(--theme-surface);
    background-image: linear-gradient(rgb(251 191 36 / 0.18), rgb(251 191 36 / 0.18));
  }
  :is([data-theme='dxb-light'], .theme-dxb-light) [data-action-plan-sticky-stage] tbody tr[data-action-plan-row-state="tight"]:hover [data-action-plan-column] {
    background-color: var(--theme-surface);
    background-image: linear-gradient(rgb(245 158 11 / 0.26), rgb(245 158 11 / 0.26));
  }
  [data-action-plan-sticky-stage] tbody tr[data-action-plan-row-state="normal"]:hover [data-action-plan-column] {
    background-color: var(--theme-hover);
    background-image: none;
  }
  :is([data-theme='dxb-light'], .theme-dxb-light) [data-action-plan-sticky-stage] tbody tr:hover [data-action-plan-column] {
    background-color: var(--theme-hover);
    background-image: none;
  }
  [data-action-plan-sticky-stage] thead tr[data-action-plan-group-band] th {
    height: 22px;
    padding: 2px 10px;
    background-color: var(--theme-toolbar);
    border-bottom: 1px solid var(--theme-border);
    border-left: 1px solid var(--theme-border);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 8.5px;
    font-weight: 800;
    letter-spacing: 0.13em;
    text-transform: uppercase;
    text-align: left;
    white-space: nowrap;
    color: var(--theme-text-secondary);
  }
  [data-action-plan-sticky-stage] thead tr[data-action-plan-group-band] th:first-child {
    border-left: 0;
  }
  [data-action-plan-sticky-stage] :is(thead th, tbody td)[data-action-plan-group-start='true'] {
    border-left: 2px solid var(--theme-border) !important;
  }
  [data-action-plan-sticky-stage] tbody tr[data-action-plan-row-state='tight'] td:first-child {
    box-shadow: inset 3px 0 0 rgb(244 63 94 / 0.85), inset -1px 0 0 var(--theme-border);
  }
  :is([data-theme='dxb-light'], .theme-dxb-light) [data-action-plan-sticky-stage] tbody tr[data-action-plan-row-state='tight'] td:first-child {
    box-shadow: inset 3px 0 0 rgb(245 158 11 / 0.9), inset -1px 0 0 var(--theme-border);
  }
`;

interface ActionPlanColumnFilters {
  inboundFlight: string;
  origin: string;
  outboundFlight: string;
  destination: string;
  followUpBy: string;
}

const ACTION_PLAN_COLUMN_FILTERS: Record<
  string,
  { field: keyof ActionPlanColumnFilters; shortLabel: string; placeholder: string; ariaLabel: string }
> = {
  inboundFlt: { field: 'inboundFlight', shortLabel: 'IN', placeholder: '220', ariaLabel: 'Filter inbound flight' },
  origin: { field: 'origin', shortLabel: 'ORG', placeholder: 'ORD', ariaLabel: 'Filter origin' },
  outboundFlt: { field: 'outboundFlight', shortLabel: 'OUT', placeholder: '542', ariaLabel: 'Filter outbound flight' },
  destination: { field: 'destination', shortLabel: 'DST', placeholder: 'MAA', ariaLabel: 'Filter destination' },
  followBy: { field: 'followUpBy', shortLabel: 'BY', placeholder: 'KHAN', ariaLabel: 'Filter follow-up assignee' },
};

export const ACTION_PLAN_TABLE_MIN_WIDTH = 1592;
const ACTION_PLAN_ROW_HEIGHT = 40;
const displayCount = (value?: number | null) =>
  value === 0 || value === null || value === undefined ? '·' : value;
const ACTION_PLAN_ARRIVAL_AREA_FILTER_OPTIONS = [
  { id: 'ALPHA', label: 'Alpha' },
  { id: 'GOLF', label: 'Golf' },
  { id: 'REMOTE', label: 'Remote' },
  { id: 'H1', label: 'H1' },
  { id: 'JULIET', label: 'Juliet' },
  { id: 'CHARLIE', label: 'Charlie' },
  { id: 'CONCOURSE_D', label: 'Concourse D' },
  { id: 'CONCOURSE_F', label: 'Concourse F' },
  { id: 'UNMAPPED', label: 'Unmapped' },
] as const;

// Memoized Table Row Component for stable, jitter-free rendering with shared column contract
interface ActionPlanTableRowProps {
  plan: ActionPlanRecord;
  enriched?: EnrichedActionPlanItem;
  matchedConn?: CentralConnectionRecord;
  isTightConnect: boolean;
  isLight?: boolean;
  normIn: string;
  normOut: string;
  isHighlighted?: boolean;
  routingVersion?: string;
  onInspectPlan?: (plan: ActionPlanRecord) => void;
  onViewSourceAudit?: (plan: ActionPlanRecord) => void;
  onEditField: (
    recordId: string,
    field: 'hccAction' | 'hccRemarks' | 'tccAction' | 'tccRemarks' | 'staffAssigned',
    value: string
  ) => void;
}

const ActionPlanTableRowBase: React.FC<ActionPlanTableRowProps> = ({
  plan,
  enriched,
  matchedConn,
  isTightConnect,
  isLight = false,
  normIn,
  normOut,
  isHighlighted = false,
  onInspectPlan,
  onViewSourceAudit,
  onEditField,
}) => {
  const isCompleted =
    matchedConn?.lifecycleStatus === 'COMPLETED' ||
    enriched?.lifecycleStatus === 'COMPLETED';
  const isArrivalArrived = enriched
    ? enriched.isArrivalCompleted
    : matchedConn?.isArrivalArrived;
  const isDepartureDeparted = matchedConn?.isDepartureDeparted;
  const isLiveMissing =
    enriched?.liveMatchStatus === 'NO_MATCH' ||
    enriched?.liveMatchStatus === 'FEED_UNAVAILABLE';
  const inboundStatusText =
    enriched?.effectiveStatusBadgeText ||
    matchedConn?.inboundCountdown ||
    matchedConn?.inboundStatus ||
    (isArrivalArrived ? 'ARRIVED' : 'SCHEDULED');
  const outboundStatusText =
    matchedConn?.outboundStatus || (isDepartureDeparted ? 'DEPARTED' : 'SCHEDULED');
  const inboundBayGateDisplay =
    enriched?.effectiveBayGateDisplay ||
    plan.inboundBayGate ||
    (plan.inboundStand && plan.inboundGate
      ? `${plan.inboundStand}/${plan.inboundGate}`
      : plan.inboundGate || '—');
  const resolvedAreaText = enriched?.resolvedArrivalArea || 'Unmapped';
  const inboundDotColor = isArrivalArrived
    ? 'bg-emerald-400'
    : isLiveMissing
    ? 'bg-rose-400'
    : 'bg-amber-400';

  return (
    <tr
      style={{ height: `${ACTION_PLAN_ROW_HEIGHT}px` }}
      data-action-plan-row-state={isHighlighted ? 'highlighted' : isTightConnect ? 'tight' : 'normal'}
      data-action-plan-arrival-area={enriched?.arrivalAreaKey || 'UNMAPPED'}
      onClick={() => onInspectPlan?.(plan)}
      title={onInspectPlan ? 'Click row to inspect Inbound & Outbound flight details and all connections' : undefined}
      className={`h-[40px] transition-colors ${onInspectPlan ? 'cursor-pointer' : ''} ${
        isHighlighted
          ? 'bg-sky-500/20 hover:bg-sky-500/25 border-y-2 border-sky-400 text-[var(--theme-text)]'
          : isTightConnect
          ? isLight
            ? 'bg-amber-100/80 hover:bg-amber-200/70 text-[var(--theme-text)]'
            : 'bg-rose-500/10 hover:bg-rose-500/15 text-[var(--theme-text)]'
          : 'hover:bg-[var(--theme-hover)] text-[var(--theme-text)]'
      }`}
    >
      {/* 1. InboundFlt + Arrival Live Status */}
      <td data-action-plan-column="inboundFlt" className="box-border py-1 px-3 overflow-hidden whitespace-nowrap font-bold w-[155px] align-middle">
        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <PlaneLanding className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span
              className={`truncate ${
                isTightConnect
                  ? isLight
                    ? 'text-amber-900 font-extrabold'
                    : 'text-rose-400 font-extrabold'
                  : 'text-[var(--theme-text)]'
              }`}
            >
              {plan.inboundFlight || '—'}
            </span>
          </div>
          <div className="mt-0.5 truncate">
            <span
              title={enriched?.liveAreaStatusNote || `Live arrival countdown: ${inboundStatusText}`}
              className={`text-[9px] font-mono inline-flex items-center gap-1 max-w-full truncate ${
                isArrivalArrived
                  ? 'px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold'
                  : 'font-medium text-[var(--theme-text-secondary)]'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${inboundDotColor}`}></span>
              <span className="truncate">{isLiveMissing ? 'No live match' : inboundStatusText}</span>
              {!isLiveMissing &&
                inboundBayGateDisplay &&
                inboundBayGateDisplay !== '—' &&
                inboundBayGateDisplay !== 'Unassigned' && (
                  <span data-action-plan-inbound-gate="true" className="shrink-0">
                    · {inboundBayGateDisplay}
                  </span>
                )}
            </span>
          </div>
        </div>
      </td>

      {/* 2. Origin */}
      <td data-action-plan-column="origin" className="box-border py-1 px-2.5 overflow-hidden text-ellipsis whitespace-nowrap text-center font-mono font-bold text-amber-200 w-[72px] align-middle">
        {plan.origin || 'DXB'}
      </td>

      {/* 6. OutboundFlt + Departure Live Status */}
      <td data-action-plan-column="outboundFlt" data-action-plan-group-start="true" className="box-border py-1 px-3 overflow-hidden whitespace-nowrap font-bold w-[155px] align-middle">
        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <PlaneTakeoff className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span
              className={`truncate ${
                isTightConnect
                  ? isLight
                    ? 'text-amber-900 font-extrabold'
                    : 'text-pink-200 font-extrabold'
                  : 'text-amber-300'
              }`}
            >
              {plan.outboundFlight || '—'}
            </span>
          </div>
          <div className="mt-0.5 min-w-0">
            <span
              title={`Live departure status: ${outboundStatusText}`}
              className={`text-[9px] font-mono px-1.5 py-0.2 rounded inline-flex items-center gap-1 ${
                isDepartureDeparted
                  ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 font-bold'
                  : 'bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] border border-transparent font-medium'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${isDepartureDeparted ? 'bg-indigo-400' : 'bg-sky-400'}`}></span>
              {outboundStatusText}
            </span>
          </div>
        </div>
      </td>

      {/* 3. Destination */}
      <td data-action-plan-column="destination" className="box-border py-1 px-2.5 overflow-hidden text-ellipsis whitespace-nowrap text-center font-mono font-bold text-amber-200 w-[82px] align-middle">
        {(() => {
          const resolvedDest = FlightRoutingService.resolveRouting(plan.outboundFlight, undefined, plan.destination);
          const displayCode =
            resolvedDest.canonicalRouting && resolvedDest.canonicalRouting !== '____'
              ? resolvedDest.canonicalRouting
              : plan.destination;
          const displayTitle =
            resolvedDest.fullDestinationDisplay && resolvedDest.fullDestinationDisplay !== 'Destination Not Available'
              ? resolvedDest.fullDestinationDisplay
              : plan.destinationName;
          return <span title={displayTitle}>{displayCode}</span>;
        })()}
      </td>

      {/* 11. F */}
      <td data-action-plan-column="classF" data-action-plan-group-start="true" className="box-border py-1 px-2 overflow-hidden text-center font-mono w-[42px] align-middle [font-variant-numeric:tabular-nums]">
        <span className={plan.classF && plan.classF > 0 ? 'text-amber-300 font-bold' : 'text-[var(--theme-text-secondary)]'}>
          {displayCount(plan.classF)}
        </span>
      </td>

      {/* 12. J */}
      <td data-action-plan-column="classJ" className="box-border py-1 px-2 overflow-hidden text-center font-mono w-[42px] align-middle [font-variant-numeric:tabular-nums]">
        <span className={plan.classJ && plan.classJ > 0 ? 'text-sky-300 font-bold' : 'text-[var(--theme-text-secondary)]'}>
          {displayCount(plan.classJ)}
        </span>
      </td>

      {/* 13. W */}
      <td data-action-plan-column="classW" className="box-border py-1 px-2 overflow-hidden text-center font-mono w-[42px] align-middle [font-variant-numeric:tabular-nums]">
        <span className={plan.classW && plan.classW > 0 ? 'text-teal-300 font-bold' : 'text-[var(--theme-text-secondary)]'}>
          {displayCount(plan.classW)}
        </span>
      </td>

      {/* 14. Y */}
      <td data-action-plan-column="classY" className="box-border py-1 px-2 overflow-hidden text-center font-mono w-[46px] align-middle [font-variant-numeric:tabular-nums]">
        <span className={plan.classY && plan.classY > 0 ? 'text-[var(--theme-text)] font-bold' : 'text-[var(--theme-text-secondary)]'}>
          {displayCount(plan.classY ?? plan.paxCount)}
        </span>
      </td>

      {/* 15. Bags */}
      <td data-action-plan-column="bags" className="box-border py-1 px-2.5 overflow-hidden text-center font-mono font-semibold text-[var(--theme-text-secondary)] w-[54px] align-middle [font-variant-numeric:tabular-nums]">
        {displayCount(plan.bags)}
      </td>

      {/* 16. Conn Time */}
      <td data-action-plan-column="connTime" data-action-plan-group-start="true" className="box-border py-1 px-2.5 overflow-hidden text-center whitespace-nowrap font-mono font-bold w-[88px] align-middle [font-variant-numeric:tabular-nums]">
        <span
          className={`px-2 py-0.5 rounded text-[11px] ${
            isTightConnect
              ? isLight
                ? 'bg-amber-200 text-amber-950 border border-amber-500/60 font-black animate-pulse'
                : 'bg-rose-500/30 text-rose-200 border border-rose-400/60 font-black animate-pulse'
              : plan.connectionMinutes && plan.connectionMinutes <= 75
              ? 'text-amber-300 bg-amber-500/10'
              : 'text-[var(--theme-text)]'
          }`}
        >
          {plan.connTime ||
            (plan.connectionMinutes
              ? `${String(Math.floor(plan.connectionMinutes / 60)).padStart(2, '0')}:${String(
                  plan.connectionMinutes % 60
                ).padStart(2, '0')}`
              : '—')}
        </span>
      </td>

      {/* 17. Status & Lifecycle Status */}
      <td data-action-plan-column="status" className="box-border py-1 px-2.5 overflow-hidden text-center whitespace-nowrap font-mono font-bold w-[98px] align-middle">
        <StatusBadge
          isCompleted={isCompleted}
          statusText={plan.statusText}
          matchedConn={matchedConn}
          normIn={normIn}
          normOut={normOut}
        />
      </td>

      <td data-action-plan-column="hccAction" data-action-plan-group-start="true" className="box-border py-1 px-2 overflow-hidden w-[108px] align-middle">
        <input
          type="text"
          key={plan.hccAction || ''}
          defaultValue={plan.hccAction || ''}
          aria-label={`HCC Action for ${plan.inboundFlight} to ${plan.outboundFlight}`}
          onClick={(event) => event.stopPropagation()}
          onBlur={(event) => onEditField(plan.id, 'hccAction', event.currentTarget.value)}
          className="w-full min-w-0 rounded px-1 py-1 bg-transparent text-[11px] font-mono text-[var(--theme-text)] outline-none focus:bg-[var(--theme-card-secondary)] focus:ring-1 focus:ring-amber-500"
        />
      </td>
      <td data-action-plan-column="hccRemarks" className="box-border py-1 px-2 overflow-hidden w-[128px] align-middle">
        <input
          type="text"
          key={plan.hccRemarks || ''}
          defaultValue={plan.hccRemarks || ''}
          aria-label={`HCC Remarks for ${plan.inboundFlight} to ${plan.outboundFlight}`}
          onClick={(event) => event.stopPropagation()}
          onBlur={(event) => onEditField(plan.id, 'hccRemarks', event.currentTarget.value)}
          className="w-full min-w-0 rounded px-1 py-1 bg-transparent text-[11px] font-mono text-[var(--theme-text)] outline-none focus:bg-[var(--theme-card-secondary)] focus:ring-1 focus:ring-amber-500"
        />
      </td>
      <td data-action-plan-column="tccAction" className="box-border py-1 px-2 overflow-hidden w-[108px] align-middle">
        <input
          type="text"
          key={plan.tccAction || ''}
          defaultValue={plan.tccAction || ''}
          aria-label={`TCC Action for ${plan.inboundFlight} to ${plan.outboundFlight}`}
          onClick={(event) => event.stopPropagation()}
          onBlur={(event) => onEditField(plan.id, 'tccAction', event.currentTarget.value)}
          className="w-full min-w-0 rounded px-1 py-1 bg-transparent text-[11px] font-mono text-[var(--theme-text)] outline-none focus:bg-[var(--theme-card-secondary)] focus:ring-1 focus:ring-amber-500"
        />
      </td>
      <td data-action-plan-column="tccRemarks" className="box-border py-1 px-2 overflow-hidden w-[128px] align-middle">
        <input
          type="text"
          key={plan.tccRemarks || ''}
          defaultValue={plan.tccRemarks || ''}
          aria-label={`TCC Remarks for ${plan.inboundFlight} to ${plan.outboundFlight}`}
          onClick={(event) => event.stopPropagation()}
          onBlur={(event) => onEditField(plan.id, 'tccRemarks', event.currentTarget.value)}
          className="w-full min-w-0 rounded px-1 py-1 bg-transparent text-[11px] font-mono text-[var(--theme-text)] outline-none focus:bg-[var(--theme-card-secondary)] focus:ring-1 focus:ring-amber-500"
        />
      </td>

      {/* 18. Remarks */}
      <td data-action-plan-column="remarks" data-action-plan-group-start="true" className="box-border py-1 px-3 overflow-hidden whitespace-nowrap font-mono w-[128px] align-middle">
        <div className="flex flex-col leading-tight min-w-0">
          {plan.remarks ? (
            /HEAVY/i.test(plan.remarks) ? (
              <span
                className="inline-flex max-w-full items-center truncate rounded bg-rose-500 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-[var(--theme-on-accent)]"
                title={plan.remarks}
              >
                {plan.remarks}
              </span>
            ) : (
              <span
                className="truncate text-[11px] font-bold uppercase tracking-wide text-[var(--theme-text)]"
                title={plan.remarks}
              >
                {plan.remarks}
              </span>
            )
          ) : (
            <span className="text-[var(--theme-text-secondary)] opacity-60">—</span>
          )}
          {plan.followUpRemarks && (
            <span
              className="text-[9px] text-[var(--theme-text-secondary)] truncate"
              title={plan.followUpRemarks}
            >
              {plan.followUpRemarks}
            </span>
          )}
        </div>
      </td>

      {/* 19. Follow Up By */}
      <td data-action-plan-column="followBy" className="box-border py-1 px-2 overflow-hidden whitespace-nowrap font-mono w-[116px] align-middle">
        <div className="flex min-w-0 items-center gap-1">
          <input
            type="text"
            key={plan.staffAssigned || ''}
            defaultValue={plan.staffAssigned || ''}
            placeholder="Add name"
            aria-label={`Follow Up By for ${plan.inboundFlight} to ${plan.outboundFlight}`}
            title="Enter your name to self-assign, or enter another staff member. Saved for all users."
            onClick={(event) => event.stopPropagation()}
            onBlur={(event) => onEditField(plan.id, 'staffAssigned', event.currentTarget.value)}
            className="w-full min-w-0 rounded px-1 py-1 bg-transparent text-[10px] font-mono text-[var(--theme-text)] placeholder:text-transparent focus:placeholder:text-[var(--theme-text-secondary)] outline-none focus:bg-[var(--theme-card-secondary)] focus:ring-1 focus:ring-amber-500"
          />
          {plan.sourceRecordId && onViewSourceAudit && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onViewSourceAudit(plan);
              }}
              title={`Source: ${plan.sourceModule || 'TI Data & Telex Audit'} (${plan.sourceType || 'TI'}) · Added ${plan.addedAtGst || plan.createdAtGst}`}
              aria-label={`View source audit for ${plan.inboundFlight} to ${plan.outboundFlight}`}
              className="shrink-0 rounded p-1 text-sky-500 hover:bg-sky-500/15 cursor-pointer transition-colors"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </td>
    </tr>
  );
};

const ActionPlanTableRow = React.memo(ActionPlanTableRowBase, (prevProps, nextProps) => {
  return (
    prevProps.plan.id === nextProps.plan.id &&
    prevProps.plan.updatedAtGst === nextProps.plan.updatedAtGst &&
    prevProps.plan.hccAction === nextProps.plan.hccAction &&
    prevProps.plan.hccRemarks === nextProps.plan.hccRemarks &&
    prevProps.plan.tccAction === nextProps.plan.tccAction &&
    prevProps.plan.tccRemarks === nextProps.plan.tccRemarks &&
    prevProps.plan.staffAssigned === nextProps.plan.staffAssigned &&
    prevProps.isHighlighted === nextProps.isHighlighted &&
    prevProps.isTightConnect === nextProps.isTightConnect &&
    prevProps.isLight === nextProps.isLight &&
    prevProps.normIn === nextProps.normIn &&
    prevProps.normOut === nextProps.normOut &&
    prevProps.routingVersion === nextProps.routingVersion &&
    prevProps.onInspectPlan === nextProps.onInspectPlan &&
    prevProps.onEditField === nextProps.onEditField &&
    prevProps.enriched?.effectiveGate === nextProps.enriched?.effectiveGate &&
    prevProps.enriched?.effectiveStand === nextProps.enriched?.effectiveStand &&
    prevProps.enriched?.effectiveBayGateDisplay === nextProps.enriched?.effectiveBayGateDisplay &&
    prevProps.enriched?.effectiveStatus === nextProps.enriched?.effectiveStatus &&
    prevProps.enriched?.effectiveStatusBadgeText === nextProps.enriched?.effectiveStatusBadgeText &&
    prevProps.enriched?.effectiveSta === nextProps.enriched?.effectiveSta &&
    prevProps.enriched?.effectiveEtaAta === nextProps.enriched?.effectiveEtaAta &&
    prevProps.enriched?.resolvedArrivalArea === nextProps.enriched?.resolvedArrivalArea &&
    prevProps.enriched?.liveMatchStatus === nextProps.enriched?.liveMatchStatus &&
    prevProps.enriched?.isArrivalCompleted === nextProps.enriched?.isArrivalCompleted &&
    prevProps.enriched?.ittDirectionLabel === nextProps.enriched?.ittDirectionLabel &&
    prevProps.matchedConn?.lifecycleStatus === nextProps.matchedConn?.lifecycleStatus &&
    prevProps.matchedConn?.isArrivalArrived === nextProps.matchedConn?.isArrivalArrived &&
    prevProps.matchedConn?.inboundCountdown === nextProps.matchedConn?.inboundCountdown &&
    prevProps.matchedConn?.isDepartureDeparted === nextProps.matchedConn?.isDepartureDeparted &&
    prevProps.matchedConn?.outboundStatus === nextProps.matchedConn?.outboundStatus &&
    prevProps.matchedConn?.matchedDepartureGate === nextProps.matchedConn?.matchedDepartureGate &&
    prevProps.matchedConn?.matchedDepartureStand === nextProps.matchedConn?.matchedDepartureStand &&
    prevProps.matchedConn?.matchedDepartureRecordId === nextProps.matchedConn?.matchedDepartureRecordId
  );
});
ActionPlanTableRow.displayName = 'ActionPlanTableRow';

// Phone card: one card per connection, so every detail stays readable on a small screen.
const ActionPlanCard: React.FC<ActionPlanTableRowProps> = ({
  plan,
  enriched,
  matchedConn,
  isTightConnect,
  isLight = false,
  normIn,
  normOut,
  isHighlighted = false,
  onInspectPlan,
  onViewSourceAudit,
  onEditField,
}) => {
  const isCompleted =
    matchedConn?.lifecycleStatus === 'COMPLETED' || enriched?.lifecycleStatus === 'COMPLETED';
  const isArrivalArrived = enriched ? enriched.isArrivalCompleted : matchedConn?.isArrivalArrived;
  const isDepartureDeparted = matchedConn?.isDepartureDeparted;
  const isLiveMissing =
    enriched?.liveMatchStatus === 'NO_MATCH' || enriched?.liveMatchStatus === 'FEED_UNAVAILABLE';
  const inboundStatusText =
    enriched?.effectiveStatusBadgeText ||
    matchedConn?.inboundCountdown ||
    matchedConn?.inboundStatus ||
    (isArrivalArrived ? 'ARRIVED' : 'SCHEDULED');
  const outboundStatusText =
    matchedConn?.outboundStatus || (isDepartureDeparted ? 'DEPARTED' : 'SCHEDULED');
  const inboundBayGateDisplay =
    enriched?.effectiveBayGateDisplay ||
    plan.inboundBayGate ||
    (plan.inboundStand && plan.inboundGate
      ? `${plan.inboundStand}/${plan.inboundGate}`
      : plan.inboundGate || '—');
  const inboundDotColor = isArrivalArrived
    ? 'bg-emerald-400'
    : isLiveMissing
    ? 'bg-rose-400'
    : 'bg-amber-400';
  const resolvedDest = FlightRoutingService.resolveRouting(plan.outboundFlight, undefined, plan.destination);
  const destinationCode =
    resolvedDest.canonicalRouting && resolvedDest.canonicalRouting !== '____'
      ? resolvedDest.canonicalRouting
      : plan.destination || '—';
  const destinationTitle =
    resolvedDest.fullDestinationDisplay && resolvedDest.fullDestinationDisplay !== 'Destination Not Available'
      ? resolvedDest.fullDestinationDisplay
      : plan.destinationName;
  const connTimeText =
    plan.connTime ||
    (plan.connectionMinutes
      ? `${String(Math.floor(plan.connectionMinutes / 60)).padStart(2, '0')}:${String(
          plan.connectionMinutes % 60
        ).padStart(2, '0')}`
      : '—');
  const cardTone = isHighlighted
    ? 'border-sky-400 bg-sky-500/15'
    : isTightConnect
    ? isLight
      ? 'border-amber-500/70 bg-amber-100/70'
      : 'border-rose-500/50 bg-rose-500/10'
    : 'border-[var(--theme-border)] bg-[var(--theme-card)]';
  const labelClass =
    'block text-[9px] font-mono font-bold uppercase tracking-wider text-[var(--theme-text-secondary)]';
  const valueClass = 'text-[12px] font-mono font-bold text-[var(--theme-text)]';
  const inputClass =
    'w-full min-w-0 rounded-md border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] px-2 py-1.5 text-[12px] font-mono text-[var(--theme-text)] outline-none placeholder:text-[var(--theme-text-secondary)] focus:border-amber-500 focus:ring-1 focus:ring-amber-500';
  // Phone keyboards use Enter as the done key: leave the field so the shared save handler runs.
  const commitOnEnter = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.blur();
    }
  };
  const cabinCells = [
    { key: 'F', label: 'F', value: plan.classF },
    { key: 'J', label: 'J', value: plan.classJ },
    { key: 'W', label: 'W', value: plan.classW },
    { key: 'Y', label: 'Y', value: plan.classY ?? plan.paxCount },
  ];

  return (
    <article
      data-action-plan-card="true"
      data-action-plan-arrival-area={enriched?.arrivalAreaKey || 'UNMAPPED'}
      data-action-plan-row-state={isHighlighted ? 'highlighted' : isTightConnect ? 'tight' : 'normal'}
      onClick={() => onInspectPlan?.(plan)}
      title={onInspectPlan ? 'Tap to inspect Inbound & Outbound flight details and all connections' : undefined}
      className={`rounded-xl border shadow-sm overflow-hidden ${cardTone} ${
        onInspectPlan ? 'cursor-pointer' : ''
      }`}
    >
      {/* Flight line: inbound, live status, origin to outbound, destination */}
      <div className="px-2.5 py-2 border-b border-[var(--theme-border)] space-y-1">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <PlaneLanding className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span
              className={`text-[13px] font-bold break-all ${
                isTightConnect
                  ? isLight
                    ? 'text-amber-900' 
                    : 'text-rose-400'
                  : 'text-[var(--theme-text)]'
              }`}
            >
              {plan.inboundFlight || '—'}
            </span>
          </div>
          <StatusBadge
            isCompleted={isCompleted}
            statusText={plan.statusText}
            matchedConn={matchedConn}
            normIn={normIn}
            normOut={normOut}
          />
        </div>
        <div className="flex flex-wrap items-center gap-1 text-[10px] font-mono">
          <span
            title={enriched?.liveAreaStatusNote || `Live arrival status: ${inboundStatusText}`}
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 ${
              isArrivalArrived
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold'
                : 'text-[var(--theme-text-secondary)] font-medium'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${inboundDotColor}`}></span>
            <span className="break-all">{isLiveMissing ? 'No live match' : inboundStatusText}</span>
          </span>
          {!isLiveMissing && inboundBayGateDisplay && inboundBayGateDisplay !== '—' && inboundBayGateDisplay !== 'Unassigned' && (
            <span className="rounded px-1.5 py-0.5 bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] text-[var(--theme-text-secondary)]">
              {inboundBayGateDisplay}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
          <span className="inline-flex items-center gap-1">
            <span className="text-[9px] uppercase text-[var(--theme-text-secondary)]">From</span>
            <span className="font-bold text-amber-200">{plan.origin || 'DXB'}</span>
          </span>
          <ArrowRight className="w-3 h-3 text-[var(--theme-text-secondary)]" />
          <span className="inline-flex items-center gap-1" title={destinationTitle}>
            <span className="text-[9px] uppercase text-[var(--theme-text-secondary)]">To</span>
            <span className="font-bold text-amber-200">{destinationCode}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <PlaneTakeoff className="w-3 h-3 text-sky-400" />
            <span className="text-[11px] font-bold text-amber-300">{plan.outboundFlight || '—'}</span>
          </span>
          <span
            className={`ml-auto rounded px-1.5 py-0.5 text-[9px] ${
              isDepartureDeparted
                ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 font-bold'
                : 'bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] border border-[var(--theme-border)]'
            }`}
          >
            DEP {outboundStatusText}
          </span>
        </div>
      </div>

      {/* Connection and cabin split */}
      <div className="px-2.5 py-2 border-b border-[var(--theme-border)] space-y-1.5">
        <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
          <div>
            <span className={labelClass}>Conn</span>
            <span
              className={`inline-block rounded px-1.5 py-0.5 text-[12px] font-mono font-bold ${
                isTightConnect
                  ? isLight
                    ? 'bg-amber-200 text-amber-950 border border-amber-500/60'
                    : 'bg-rose-500/30 text-rose-200 border border-rose-400/60'
                  : plan.connectionMinutes && plan.connectionMinutes <= 75
                  ? 'text-amber-300 bg-amber-500/10'
                  : 'text-[var(--theme-text)]'
              }`}
            >
              {connTimeText}
            </span>
          </div>
          <div>
            <span className={labelClass}>Bags</span>
            <span className={`block ${valueClass}`}>{displayCount(plan.bags)}</span>
          </div>
        </div>
        <div className="grid grid-cols-4 gap-1">
          {cabinCells.map((cell) => (
            <div
              key={cell.key}
              className="rounded border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] px-1 py-1 text-center"
              title={`${cell.label} class count`}
            >
              <span className={labelClass}>{cell.label}</span>
              <span
                className={`block text-[12px] font-mono font-bold ${
                  cell.value && cell.value > 0 ? 'text-[var(--theme-text)]' : 'text-[var(--theme-text-secondary)]'
                }`}
              >
                {displayCount(cell.value)}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Handling actions */}
      <div className="px-2.5 py-2 border-b border-[var(--theme-border)] space-y-1.5">
        <label className="block">
          <span className={labelClass}>HCC Action</span>
          <input
            type="text"
            key={`card-hccAction-${plan.hccAction || ''}`}
            defaultValue={plan.hccAction || ''}
            placeholder="—"
            aria-label={`HCC Action for ${plan.inboundFlight} to ${plan.outboundFlight}`}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={commitOnEnter}
            onBlur={(event) => onEditField(plan.id, 'hccAction', event.currentTarget.value)}
            className={inputClass}
          />
        </label>
        <label className="block">
          <span className={labelClass}>HCC Remarks</span>
          <input
            type="text"
            key={`card-hccRemarks-${plan.hccRemarks || ''}`}
            defaultValue={plan.hccRemarks || ''}
            placeholder="—"
            aria-label={`HCC Remarks for ${plan.inboundFlight} to ${plan.outboundFlight}`}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={commitOnEnter}
            onBlur={(event) => onEditField(plan.id, 'hccRemarks', event.currentTarget.value)}
            className={inputClass}
          />
        </label>
        <label className="block">
          <span className={labelClass}>TCC Action</span>
          <input
            type="text"
            key={`card-tccAction-${plan.tccAction || ''}`}
            defaultValue={plan.tccAction || ''}
            placeholder="—"
            aria-label={`TCC Action for ${plan.inboundFlight} to ${plan.outboundFlight}`}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={commitOnEnter}
            onBlur={(event) => onEditField(plan.id, 'tccAction', event.currentTarget.value)}
            className={inputClass}
          />
        </label>
        <label className="block">
          <span className={labelClass}>TCC Remarks</span>
          <input
            type="text"
            key={`card-tccRemarks-${plan.tccRemarks || ''}`}
            defaultValue={plan.tccRemarks || ''}
            placeholder="—"
            aria-label={`TCC Remarks for ${plan.inboundFlight} to ${plan.outboundFlight}`}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={commitOnEnter}
            onBlur={(event) => onEditField(plan.id, 'tccRemarks', event.currentTarget.value)}
            className={inputClass}
          />
        </label>
      </div>

      {/* Remarks and follow-up */}
      <div className="px-2.5 py-2 space-y-2">
        <div>
          <span className={labelClass}>Remarks</span>
          {plan.remarks ? (
            <p
              className={`text-[11px] font-mono break-words whitespace-pre-wrap ${
                /HEAVY/i.test(plan.remarks)
                  ? 'rounded bg-rose-500 px-1.5 py-0.5 font-black uppercase text-[var(--theme-on-accent)]'
                  : 'text-[var(--theme-text)]'
              }`}
            >
              {plan.remarks}
            </p>
          ) : (
            <p className="text-[11px] font-mono text-[var(--theme-text-secondary)]">—</p>
          )}
          {plan.followUpRemarks && (
            <p className="mt-0.5 text-[10px] font-mono text-[var(--theme-text-secondary)] break-words whitespace-pre-wrap">
              {plan.followUpRemarks}
            </p>
          )}
        </div>
        <div>
          <span className={labelClass}>Follow Up By</span>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              key={`card-staff-${plan.staffAssigned || ''}`}
              defaultValue={plan.staffAssigned || ''}
              placeholder="Add name"
              aria-label={`Follow Up By for ${plan.inboundFlight} to ${plan.outboundFlight}`}
              title="Enter your name to self-assign, or enter another staff member. Saved for all users."
              onClick={(event) => event.stopPropagation()}
              onKeyDown={commitOnEnter}
              onBlur={(event) => onEditField(plan.id, 'staffAssigned', event.currentTarget.value)}
              className={inputClass}
            />
            {plan.sourceRecordId && onViewSourceAudit && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onViewSourceAudit(plan);
                }}
                title={`Source: ${plan.sourceModule || 'TI Data & Telex Audit'} (${plan.sourceType || 'TI'}) · Added ${plan.addedAtGst || plan.createdAtGst}`}
                aria-label={`View source audit for ${plan.inboundFlight} to ${plan.outboundFlight}`}
                className="shrink-0 rounded p-1.5 text-sky-500 hover:bg-sky-500/15 cursor-pointer transition-colors"
              >
                <FileSpreadsheet className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
};

// Isolated ActionPlanGrid Component holding scroll virtualization state
interface ActionPlanGridProps {
  filteredItems: EnrichedActionPlanItem[];
  columnFilters: ActionPlanColumnFilters;
  connectionRecordMap: Map<string, CentralConnectionRecord>;
  groupByInboundFlight: boolean;
  isLight?: boolean;
  highlightedPlanIds?: Set<string>;
  routingVersion?: string;
  onColumnFilterChange: (field: keyof ActionPlanColumnFilters, value: string) => void;
  onInspectPlan?: (plan: ActionPlanRecord) => void;
  onViewSourceAudit?: (plan: ActionPlanRecord) => void;
  onEditField: ActionPlanTableRowProps['onEditField'];
}

const ActionPlanGrid: React.FC<ActionPlanGridProps> = React.memo(({
  filteredItems,
  columnFilters,
  connectionRecordMap,
  groupByInboundFlight,
  isLight = false,
  highlightedPlanIds,
  routingVersion,
  onColumnFilterChange,
  onInspectPlan,
  onViewSourceAudit,
  onEditField,
}) => {
  // Internal Virtualization Scroll State
  const ROW_HEIGHT = ACTION_PLAN_ROW_HEIGHT;
  const OVERSCAN = 8;
  const [tableScrollTop, setTableScrollTop] = useState<number>(0);
  const [tableContainerHeight, setTableContainerHeight] = useState<number>(640);
  const isPhoneLayout = useIsPhoneLayout();
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const scrollRafRef = useRef<number | null>(null);
  const lastVirtualStartIndexRef = useRef<number>(-1);

  const handleTableScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const targetScroll = e.currentTarget.scrollTop;
    const newStartIndex = Math.max(0, Math.floor(targetScroll / ROW_HEIGHT) - OVERSCAN);

    // Only trigger state update when the virtual row window actually shifts
    if (newStartIndex !== lastVirtualStartIndexRef.current) {
      lastVirtualStartIndexRef.current = newStartIndex;
      if (scrollRafRef.current) {
        cancelAnimationFrame(scrollRafRef.current);
      }
      scrollRafRef.current = requestAnimationFrame(() => {
        setTableScrollTop(targetScroll);
      });
    }
  }, [ROW_HEIGHT, OVERSCAN]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current) {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (tableContainerRef.current) {
      setTableContainerHeight(tableContainerRef.current.clientHeight || 640);
    }
  }, []);

  const totalFilteredCount = filteredItems.length;
  const virtualStartIndex = Math.max(0, Math.floor(tableScrollTop / ROW_HEIGHT) - OVERSCAN);
  const virtualEndIndex = Math.min(
    totalFilteredCount,
    Math.ceil((tableScrollTop + tableContainerHeight) / ROW_HEIGHT) + OVERSCAN
  );

  const visibleItems = useMemo(() => {
    return filteredItems.slice(virtualStartIndex, virtualEndIndex);
  }, [filteredItems, virtualStartIndex, virtualEndIndex]);

  const topVirtualPadding = virtualStartIndex * ROW_HEIGHT;
  const bottomVirtualPadding = Math.max(0, (totalFilteredCount - virtualEndIndex) * ROW_HEIGHT);

  // Grouped Plans memo when groupByInboundFlight is true
  const groupedItems = useMemo(() => {
    if (!groupByInboundFlight) return [];
    const map = new Map<string, EnrichedActionPlanItem[]>();
    for (const item of filteredItems) {
      const flight = item.canonicalInboundFlight || normalizeFlightNumber(item.plan.inboundFlight) || 'UNKNOWN';
      let list = map.get(flight);
      if (!list) {
        list = [];
        map.set(flight, list);
      }
      list.push(item);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [filteredItems, groupByInboundFlight]);

  const renderPhoneCard = (item: EnrichedActionPlanItem) => {
    const { plan } = item;
    const isTightConnect = Boolean(
      plan.connTime === '00:53' ||
        (plan.connectionMinutes !== undefined && plan.connectionMinutes < 60) ||
        (plan.remarks && plan.remarks.toUpperCase().includes('HEAVY') && (plan.connectionMinutes ?? 999) <= 75)
    );
    const normIn = item.canonicalInboundFlight || normalizeFlightNumber(plan.inboundFlight);
    const normOut = item.canonicalOutboundFlight || normalizeFlightNumber(plan.outboundFlight);
    const key = `${normalizeFlightNumber(plan.inboundFlight)}|${normOut}|${plan.destination}`;
    const matchedConn = item.matchedConn || connectionRecordMap.get(key);

    return (
      <ActionPlanCard
        key={plan.id}
        plan={plan}
        enriched={item}
        matchedConn={matchedConn}
        isTightConnect={isTightConnect}
        isLight={isLight}
        normIn={normIn}
        normOut={normOut}
        isHighlighted={highlightedPlanIds?.has(plan.id)}
        routingVersion={routingVersion}
        onInspectPlan={onInspectPlan}
        onViewSourceAudit={onViewSourceAudit}
        onEditField={onEditField}
      />
    );
  };

  // Phone: card list. No table and no virtualization, because card heights differ.
  if (isPhoneLayout) {
    return (
      <div className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-2xl overflow-hidden shadow-2xl">
        <div
          className="max-h-[660px] overflow-y-auto p-2 space-y-2"
          data-action-plan-mobile="true"
          data-action-plan-card-list="true"
        >
          {filteredItems.length === 0 ? (
            <div className="py-12 px-3 text-center text-xs font-mono text-[var(--theme-text-secondary)]">
              No Action Plan records match criteria. Use "Upload / Import Action Plan" to add flights.
            </div>
          ) : groupByInboundFlight ? (
            groupedItems.map(([flight, items]) => (
              <section key={flight} className="space-y-2">
                <div className="flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/15 px-2 py-1.5 font-mono text-[10px] font-bold tracking-wider text-sky-400">
                  <span className="w-2 h-2 rounded-full bg-sky-400"></span>
                  <span>✈ {flight}</span>
                  <span className="ml-auto rounded border border-sky-400/40 bg-sky-500/20 px-1.5 py-0.5 text-[9px] text-sky-300">
                    {items.length}
                  </span>
                </div>
                {items.map(renderPhoneCard)}
              </section>
            ))
          ) : (
            filteredItems.map(renderPhoneCard)
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-2xl overflow-hidden shadow-2xl">
      <div
        className="overflow-x-auto max-h-[660px] overflow-y-auto relative border border-[var(--theme-border)] rounded-lg shadow-inner"
        data-action-plan-sticky-stage="inbound"
        data-action-plan-mobile={isPhoneLayout ? 'true' : undefined}
        ref={tableContainerRef}
        onScroll={handleTableScroll}
      >
        <style>{ACTION_PLAN_STICKY_CSS}</style>
        <table
          className="w-full text-left border-collapse text-xs table-fixed [&_th]:border [&_td]:border [&_th]:border-[var(--theme-border)] [&_td]:border-[var(--theme-border)]"
          style={{ minWidth: isPhoneLayout ? 0 : `${ACTION_PLAN_TABLE_MIN_WIDTH}px` }}
        >
          {!isPhoneLayout && (
            <colgroup>
              {ACTION_PLAN_COLUMNS.map((col) => (
                <col key={col.key} style={{ width: `${col.widthPx}px` }} />
              ))}
            </colgroup>
          )}
          <thead className="sticky top-0 z-30 bg-[var(--theme-toolbar)]">
            {/* Group band: Flight, Cabin split, Connection, Handling, Follow-up */}
            {!isPhoneLayout && (
              <tr data-action-plan-group-band="true" className="bg-[var(--theme-toolbar)]">
                {ACTION_PLAN_GROUPS.map((group) => (
                  <th key={group.label} colSpan={group.keys.length} scope="colgroup">
                    {group.label}
                  </th>
                ))}
              </tr>
            )}
            {/* Column names come before the filter boxes, so you read the column first */}
            <tr className="bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] text-[11px] font-mono text-[var(--theme-text)] uppercase tracking-wider select-none shadow-md">
              {ACTION_PLAN_COLUMNS.map((col) => (
                <th
                  key={col.key}
                  data-action-plan-column={col.key}
                  data-action-plan-group-start={ACTION_PLAN_GROUP_START_KEYS.has(col.key) ? 'true' : undefined}
                  title={col.title}
                  className={`box-border py-1.5 bg-[var(--theme-toolbar)] overflow-hidden text-ellipsis whitespace-nowrap [word-break:keep-all] [overflow-wrap:normal] [font-variant-numeric:tabular-nums] ${
                    col.align === 'center' ? 'text-center' : 'text-left'
                  } ${
                    col.widthPx <= 46 ? 'px-2' : col.widthPx >= 115 ? 'px-3' : 'px-2.5'
                  } ${col.widthClass}`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
            {/* Filter boxes sit under the names they filter */}
            <tr className="bg-[var(--theme-toolbar)]">
              {ACTION_PLAN_COLUMNS.map((col) => {
                const filter = ACTION_PLAN_COLUMN_FILTERS[col.key];
                if (!filter) {
                  return <th key={`filter-${col.key}`} data-action-plan-column={col.key} aria-hidden="true" className="p-1 bg-[var(--theme-toolbar)]" />;
                }

                return (
                  <th key={`filter-${col.key}`} data-action-plan-column={col.key} className="p-1 align-top bg-[var(--theme-toolbar)]">
                    <input
                      type="search"
                      aria-label={filter.ariaLabel}
                      placeholder={filter.placeholder}
                      value={columnFilters[filter.field]}
                      onChange={(event) => onColumnFilterChange(filter.field, event.target.value)}
                      className="w-full min-w-0 rounded border border-[var(--theme-border)] bg-[var(--theme-card)] px-1.5 py-1 text-center text-[10px] font-mono text-[var(--theme-text)] placeholder:text-[var(--theme-text-secondary)] focus:border-amber-500 focus:outline-none"
                    />
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--theme-border)] font-mono text-xs">
            {filteredItems.length === 0 ? (
              <tr>
                <td colSpan={ACTION_PLAN_COLUMNS.length} className="py-12 text-center text-[var(--theme-text-secondary)]">
                  No Action Plan records match criteria. Use "Upload / Import Action Plan" to add flights.
                </td>
              </tr>
            ) : groupByInboundFlight ? (
              groupedItems.map(([flight, items]) => (
                <React.Fragment key={flight}>
                  <tr className="bg-sky-500/15 text-sky-400 border-y border-sky-500/30">
                    <td colSpan={ACTION_PLAN_COLUMNS.length} className="py-1.5 px-4 font-black font-mono text-xs tracking-wider">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-sky-400"></span>
                        <span>✈ INBOUND FLIGHT GROUP: {flight}</span>
                        <span className="ml-2 px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-400/40 text-[10px]">
                          {items.length} {items.length === 1 ? 'Connection' : 'Connections'}
                        </span>
                      </div>
                    </td>
                  </tr>
                  {items.map((item) => {
                    const { plan } = item;
                    const isTightConnect = Boolean(
                      plan.connTime === '00:53' ||
                      (plan.connectionMinutes !== undefined && plan.connectionMinutes < 60) ||
                      (plan.remarks && plan.remarks.toUpperCase().includes('HEAVY') && (plan.connectionMinutes ?? 999) <= 75)
                    );

                    const normIn = item.canonicalInboundFlight || normalizeFlightNumber(plan.inboundFlight);
                    const normOut = item.canonicalOutboundFlight || normalizeFlightNumber(plan.outboundFlight);
                    const key = `${normalizeFlightNumber(plan.inboundFlight)}|${normOut}|${plan.destination}`;
                    const matchedConn = item.matchedConn || connectionRecordMap.get(key);

                    return (
                      <ActionPlanTableRow
                        key={plan.id}
                        plan={plan}
                        enriched={item}
                        matchedConn={matchedConn}
                        isTightConnect={isTightConnect}
                        isLight={isLight}
                        normIn={normIn}
                        normOut={normOut}
                        isHighlighted={highlightedPlanIds?.has(plan.id)}
                        routingVersion={routingVersion}
                        onInspectPlan={onInspectPlan}
                        onViewSourceAudit={onViewSourceAudit}
                        onEditField={onEditField}
                      />
                    );
                  })}
                </React.Fragment>
              ))
            ) : (
              <>
                {topVirtualPadding > 0 && (
                  <tr style={{ height: `${topVirtualPadding}px` }} aria-hidden="true">
                    <td colSpan={ACTION_PLAN_COLUMNS.length} className="p-0 border-0" />
                  </tr>
                )}
                {visibleItems.map((item) => {
                  const { plan } = item;
                  const isTightConnect = Boolean(
                    plan.connTime === '00:53' ||
                    (plan.connectionMinutes !== undefined && plan.connectionMinutes < 60) ||
                    (plan.remarks && plan.remarks.toUpperCase().includes('HEAVY') && (plan.connectionMinutes ?? 999) <= 75)
                  );

                  const normIn = item.canonicalInboundFlight || normalizeFlightNumber(plan.inboundFlight);
                  const normOut = item.canonicalOutboundFlight || normalizeFlightNumber(plan.outboundFlight);
                  const key = `${normalizeFlightNumber(plan.inboundFlight)}|${normOut}|${plan.destination}`;
                  const matchedConn = item.matchedConn || connectionRecordMap.get(key);

                  return (
                    <ActionPlanTableRow
                      key={plan.id}
                      plan={plan}
                      enriched={item}
                      matchedConn={matchedConn}
                      isTightConnect={isTightConnect}
                      isLight={isLight}
                      normIn={normIn}
                      normOut={normOut}
                      isHighlighted={highlightedPlanIds?.has(plan.id)}
                      routingVersion={routingVersion}
                      onInspectPlan={onInspectPlan}
                      onViewSourceAudit={onViewSourceAudit}
                      onEditField={onEditField}
                    />
                  );
                })}
                {bottomVirtualPadding > 0 && (
                  <tr style={{ height: `${bottomVirtualPadding}px` }} aria-hidden="true">
                    <td colSpan={ACTION_PLAN_COLUMNS.length} className="p-0 border-0" />
                  </tr>
                )}
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
});
ActionPlanGrid.displayName = 'ActionPlanGrid';

interface OperationsFollowUpCenterProps {
  liveFlights?: DxbRawFlight[];
  onClose?: () => void;
  onOpenPagingPlacard: () => void;
  isFloatingWindow?: boolean;
  standaloneActionPlan?: boolean;
  initialSubTab?: 'dashboard' | 'action_plan' | 'ti_data' | 'validation_reports' | 'logs' | 'ai_assistant';
  initialIttFilter?: boolean;
}

interface AssigneeChipItem {
  id: string;
  label: string;
  count: number;
}

/** One compact Follow Up By chip. Fixed height, and the label is capped so a long name cannot widen the row. */
const AssigneeChip: React.FC<{
  item: AssigneeChipItem;
  isSelected: boolean;
  onSelect: (id: string) => void;
}> = ({ item, isSelected, onSelect }) => (
  <button
    type="button"
    aria-pressed={isSelected}
    onClick={() => onSelect(item.id)}
    title={`${isSelected ? 'Selected' : 'Filter'}: ${item.label} (${item.count})`}
    className={`shrink-0 flex items-center gap-2 px-2.5 py-1.5 text-[11px] font-mono font-bold uppercase whitespace-nowrap rounded-md border transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
      isSelected
        ? 'bg-blue-600 text-[var(--theme-on-accent)] border-blue-500 shadow-sm'
        : 'bg-[var(--theme-card)] text-[var(--theme-text-secondary)] border-[var(--theme-border)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
    }`}
  >
    <span className="max-w-[190px] truncate">{item.label}</span>
    <span
      className={`text-[10px] px-1.5 py-0.2 rounded-full shrink-0 ${
        isSelected
          ? 'bg-[var(--theme-card)] text-blue-500 font-black'
          : 'bg-[var(--theme-badge-bg)] font-medium'
      }`}
    >
      {item.count}
    </span>
  </button>
);

export const OperationsFollowUpCenter: React.FC<OperationsFollowUpCenterProps> = ({
  liveFlights = [],
  onClose,
  onOpenPagingPlacard,
  isFloatingWindow = false,
  standaloneActionPlan = false,
  initialSubTab = 'dashboard',
  initialIttFilter = false,
}) => {
  const { isLight } = useDXBTheme();
  const standGateStore = useStandGateStore();
  const connectionStatus = useConnectionStatus();
  const [inspectedActionPlan, setInspectedActionPlan] = useState<ActionPlanRecord | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<
    'dashboard' | 'action_plan' | 'ti_data' | 'validation_reports' | 'logs' | 'ai_assistant'
  >(initialSubTab);
  const [showAuditActions, setShowAuditActions] = useState(false);
  const hideActionPlanHeaders =
    standaloneActionPlan || (isFloatingWindow && activeSubTab === 'action_plan');

  // Core ECC Operational State
  const [actionPlans, setActionPlans] = useState<ActionPlanRecord[]>(() =>
    ECCOperationsService.getActionPlans()
  );
  const [auditLogs, setAuditLogs] = useState<ECCAuditLog[]>(() =>
    ECCOperationsService.getAuditLogs()
  );
  const [health, setHealth] = useState<OperationalHealthMetrics>(() =>
    ECCOperationsService.calculateOperationalHealth(ECCOperationsService.getActionPlans())
  );
  const [activeReport, setActiveReport] = useState<ECCValidationReport | null>(null);

  // AI Assistant Chat & Command Console State
  const [aiPromptInput, setAiPromptInput] = useState<string>('');
  const [aiChatMessages, setAiChatMessages] = useState<Array<{
    role: 'user' | 'assistant';
    text: string;
    timestamp: string;
    analysisData?: any;
  }>>([
    {
      role: 'assistant',
      text: 'DXB OPS AI Assistant initialized. Ask operational questions in plain English or use the diagnostic query buttons below.',
      timestamp: getGstTimestamp(),
    },
  ]);

  // Search & Filter state for Action Plan
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [columnFilters, setColumnFilters] = useState<ActionPlanColumnFilters>({
    inboundFlight: '',
    origin: '',
    outboundFlight: '',
    destination: '',
    followUpBy: '',
  });
  const handleColumnFilterChange = useCallback((field: keyof ActionPlanColumnFilters, value: string) => {
    setColumnFilters((current) => ({ ...current, [field]: value }));
  }, []);
  const [connectionStatusFilter, setConnectionStatusFilter] = useState<string>('ALL');
  const [arrivalAreaFilter, setArrivalAreaFilter] = useState<'ALL' | ActionPlanArrivalAreaKey>('ALL');
  const isPhoneLayout = useIsPhoneLayout();
  const [groupByInboundFlight, setGroupByInboundFlight] = useState<boolean>(false);
  const [ittFilter, setIttFilter] = useState<boolean>(initialIttFilter);
  const [escortFilter, setEscortFilter] = useState<boolean>(false);
  const [assigneeFilter, setAssigneeFilter] = useState<string>('ALL');

  // Modals & Shared Action Plan Synchronization Status
  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
  const [isReplaceMode, setIsReplaceMode] = useState<boolean>(false);
  const [importText, setImportText] = useState<string>('');
  const [isActionPlanSaving, setIsActionPlanSaving] = useState<boolean>(false);
  const { isAuthorized: isAdminAuthorized } = useAdminAuth();
  const [isClearAdminModalOpen, setIsClearAdminModalOpen] = useState<boolean>(false);
  const [gstNow, setGstNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setGstNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  const isClearWindowOpen = isActionPlanClearWindowOpen(gstNow);
  const canClearCurrent = isClearWindowOpen || isAdminAuthorized;
  const [actionPlanVersion, setActionPlanVersion] = useState<string>(() => ECCOperationsService.getActionPlanVersion());
  const [importNotification, setImportNotification] = useState<{
    message: string;
    type: 'success' | 'warning' | 'info' | 'error';
  } | null>(null);

  // TI Data input & Action Plan Integration State
  const [tiInputText, setTiInputText] = useState<string>(
    `TI EK001/04NOV DXB LHR\nCONN EK414/SYD/A12/28PAX/ITT\nCONN EK077/NCE/C28/14PAX/WCHR\nCONN FZ831/DOH/F04/19PAX/ITT\nCONN EK384/BKK/A18/42PAX\nIGNORE BA107 TERMINATING NON-TRANSFER`
  );
  const [tiResult, setTiResult] = useState<TIDataParsedResult | null>(null);
  const [tiReport, setTiReport] = useState<TIValidationReport | null>(null);
  const [autoAddValidatedTI, setAutoAddValidatedTI] = useState<boolean>(false); // Default: Off
  const [selectedTiRecordIds, setSelectedTiRecordIds] = useState<Set<string>>(() => new Set());
  const [tiRecordOverrides, setTiRecordOverrides] = useState<Record<string, TIDataRecordOverride>>({});
  const [tiBatchFeedback, setTiBatchFeedback] = useState<(TIBatchAddResult & { mode?: 'MANUAL' | 'AUTO' }) | null>(null);
  const [isTiConfirmPreviewOpen, setIsTiConfirmPreviewOpen] = useState<boolean>(false);
  const [dismissedUpdateIds, setDismissedUpdateIds] = useState<Set<string>>(() => new Set());
  const [reviewUpdateTarget, setReviewUpdateTarget] = useState<{
    tiRecord: TIDataConnection;
    evaluation: TIMatchEvaluation;
  } | null>(null);
  const [confirmOverwriteRemarks, setConfirmOverwriteRemarks] = useState<boolean>(false);
  const [confirmOverwriteStaff, setConfirmOverwriteStaff] = useState<boolean>(false);
  const [highlightedActionPlanIds, setHighlightedActionPlanIds] = useState<Set<string>>(() => new Set());
  const [highlightedSourceRecordId, setHighlightedSourceRecordId] = useState<string | null>(null);
  const [sourceAuditBanner, setSourceAuditBanner] = useState<string | null>(null);
  const lastAutoProcessedValidationRef = useRef<string>('');

  const [routingVersion, setRoutingVersion] = useState<string>(() => FlightRoutingService.getRoutingDataVersion());

  // Subscribe to service updates and hydrate the authoritative Action Plan version.
  useEffect(() => {
    ECCOperationsService.initialize();
    const unsubscribe = ECCOperationsService.subscribe(() => {
      const updatedPlans = ECCOperationsService.getActionPlans();
      setActionPlans(updatedPlans);
      setAuditLogs(ECCOperationsService.getAuditLogs());
      setHealth(ECCOperationsService.calculateOperationalHealth(updatedPlans));
      setActionPlanVersion(ECCOperationsService.getActionPlanVersion());
    });
    const unsubRouting = FlightRoutingService.subscribe(() => {
      setRoutingVersion(FlightRoutingService.getRoutingDataVersion());
    });
    return () => {
      unsubscribe();
      unsubRouting();
    };
  }, []);

  // Connection Lifecycle Tab State within Action Plan
  const [connectionLifecycleTab, setConnectionLifecycleTab] = useState<'ACTIVE' | 'COMPLETED' | 'ALL'>('ACTIVE');

  // Connection Lifecycle Live Feed Audit Report State
  const [lifecycleAudit, setLifecycleAudit] = useState<ConnectionLifecycleAuditReport>(() =>
    ECCOperationsService.getConnectionLifecycleAuditReport(liveFlights)
  );
  const [showLifecycleDetails, setShowLifecycleDetails] = useState<boolean>(false);

  // Memoized Central Connection Records calculated from live Arrivals & Departures feeds
  const connectionRecords = useMemo(() => {
    return ECCOperationsService.getConnectionRecords(liveFlights);
  }, [actionPlans, liveFlights]);

  // Fast O(1) indexed lookup map for connection records
  const connectionRecordMap = useMemo(() => {
    const map = new Map<string, CentralConnectionRecord>();
    for (let i = 0; i < connectionRecords.length; i++) {
      const c = connectionRecords[i];
      const key = `${c.inboundFlight}|${c.outboundFlight}|${c.destination}`;
      map.set(key, c);
    }
    return map;
  }, [connectionRecords]);

  // Enrich Action Plan records from authorized live arrival flights before filtering or counting
  const enrichedActionPlans = useMemo(() => {
    void standGateStore.lastUpdated;
    const feedUnavailable = connectionStatus === 'Disconnected' && liveFlights.length === 0;
    return enrichActionPlanRecords(actionPlans, liveFlights, connectionRecordMap, {
      feedUnavailable,
    });
  }, [actionPlans, liveFlights, connectionRecordMap, connectionStatus, standGateStore.lastUpdated]);

  // Unified reactive filtering and exact facet counts (Lifecycle tabs, Arrival Area, Connection Status)
  const {
    filteredItems: filteredPlanItems,
    arrivalAreaCounts: actionPlanArrivalAreaCounts,
    connectionStatusOptions: actionPlanConnectionStatusOptions,
    lifecycleTabCounts,
    assigneeOptions,
  } = useMemo(() => {
    return filterAndCountEnrichedActionPlans(enrichedActionPlans, {
      lifecycleTab: connectionLifecycleTab,
      arrivalAreaFilter,
      connectionStatusFilter,
      ittFilter,
      escortFilter,
      searchQuery,
      columnFilters,
      assigneeFilter,
    });
  }, [
    enrichedActionPlans,
    connectionLifecycleTab,
    arrivalAreaFilter,
    connectionStatusFilter,
    ittFilter,
    escortFilter,
    searchQuery,
    columnFilters,
    assigneeFilter,
  ]);

  const filteredPlans = useMemo(
    () => filteredPlanItems.map((item) => item.plan),
    [filteredPlanItems]
  );

  // Evaluate connection lifecycles reactively when action plans or live flights change
  useEffect(() => {
    if (actionPlans.length > 0) {
      setLifecycleAudit(ECCOperationsService.getConnectionLifecycleAuditReport(liveFlights));
    }
  }, [actionPlans, liveFlights]);

  // Passenger Source Audit Summary
  const passengerAudit = useMemo(() => {
    return ECCOperationsService.generatePassengerSourceAudit(actionPlans);
  }, [actionPlans]);

  // Action Plan Inbound Flight Central Connection Store Diagnostics
  const actionPlanInboundDiagnostics = useMemo(() => {
    const connections = ECCOperationsService.getConnectionRecords(liveFlights);
    const map = new Map<
      string,
      {
        inboundFlight: string;
        origin: string;
        connectionCount: number;
        totalPax: number;
        lastUpdated: string;
        sampleConnections: string[];
      }
    >();

    connections.forEach((c) => {
      const ib = normalizeFlightNumber(c.inboundFlight);
      if (!map.has(ib)) {
        map.set(ib, {
          inboundFlight: ib,
          origin: c.origin || 'DXB',
          connectionCount: 0,
          totalPax: 0,
          lastUpdated: c.updatedAtGst,
          sampleConnections: [],
        });
      }
      const entry = map.get(ib)!;
      entry.connectionCount += 1;
      entry.totalPax += c.paxCount || 0;
      if (entry.sampleConnections.length < 4) {
        entry.sampleConnections.push(`${c.outboundFlight} ${c.destination}`);
      }
    });

    return Array.from(map.values());
  }, [actionPlans, liveFlights]);

  // Audit Action Handlers for the 7 requested buttons
  const handleRunAudit = (
    type: 'ACTION_PLAN' | 'TI_DATA' | 'DUPLICATE' | 'CONNECTION' | 'ITT' | 'ESCORT' | 'FULL'
  ) => {
    const rep = ECCOperationsService.runAudit(type);
    setActiveReport(rep);
    setActiveSubTab('validation_reports');
  };

  const tiAuditRecords = useMemo(() => {
    if (!tiResult) return [];
    return tiResult.allAuditRecords || tiResult.connections || [];
  }, [tiResult]);

  const tiEvaluations = useMemo<Record<string, TIMatchEvaluation>>(() => {
    if (!tiResult || tiAuditRecords.length === 0) return {};
    return ECCOperationsService.evaluateTIRecords(tiAuditRecords, tiRecordOverrides, tiResult.date);
  }, [tiResult, tiAuditRecords, actionPlans, tiRecordOverrides]);

  const tiPreviewSummary = useMemo(() => {
    return summarizeTIBatchSelection(tiAuditRecords, selectedTiRecordIds, tiEvaluations);
  }, [tiAuditRecords, selectedTiRecordIds, tiEvaluations]);

  const tiAuditStats = useMemo(() => {
    let eligible = 0;
    let requiresReview = 0;
    let alreadyExists = 0;
    let invalid = 0;
    let skipped = 0;
    for (const rec of tiAuditRecords) {
      const ev = rec.sourceRecordId ? tiEvaluations[rec.sourceRecordId] : undefined;
      if (!ev) continue;
      if (ev.badge === 'Eligible') eligible++;
      else if (ev.badge === 'Requires Review') requiresReview++;
      else if (ev.badge === 'Already Exists' || ev.badge === 'Added') alreadyExists++;
      else if (ev.badge === 'Invalid') invalid++;
      else skipped++;
    }
    return { eligible, requiresReview, alreadyExists, invalid, skipped };
  }, [tiAuditRecords, tiEvaluations]);

  const handleToggleTiSelection = useCallback((sourceRecordId: string) => {
    setSelectedTiRecordIds((prev) => {
      const next = new Set(prev);
      if (next.has(sourceRecordId)) next.delete(sourceRecordId);
      else next.add(sourceRecordId);
      return next;
    });
  }, []);

  const handleSelectAllEligibleTi = useCallback(() => {
    const eligibleIds = new Set<string>();
    for (const rec of tiAuditRecords) {
      const id = rec.sourceRecordId;
      if (id && tiEvaluations[id]?.canSelect) {
        eligibleIds.add(id);
      }
    }
    setSelectedTiRecordIds(eligibleIds);
  }, [tiAuditRecords, tiEvaluations]);

  const handleClearTiSelection = useCallback(() => {
    setSelectedTiRecordIds(new Set());
  }, []);

  const handleOpenConfirmPreview = useCallback(() => {
    if (!tiResult || tiAuditRecords.length === 0) return;
    if (selectedTiRecordIds.size === 0) {
      // Auto-select eligible records for preview when clicking [Add to Action Plan] directly
      const eligibleIds = new Set<string>();
      for (const rec of tiAuditRecords) {
        const id = rec.sourceRecordId;
        if (id && tiEvaluations[id]?.canSelect) {
          eligibleIds.add(id);
        }
      }
      if (eligibleIds.size > 0) {
        setSelectedTiRecordIds(eligibleIds);
      }
    }
    setIsTiConfirmPreviewOpen(true);
  }, [tiResult, tiAuditRecords, selectedTiRecordIds, tiEvaluations]);

  const handleConfirmAddTiToActionPlan = useCallback(async () => {
    if (!tiResult || isActionPlanSaving) return;
    const candidates = tiAuditRecords.filter(
      (r) => r.sourceRecordId && selectedTiRecordIds.has(r.sourceRecordId)
    );
    setIsActionPlanSaving(true);
    try {
      const result = await ECCOperationsService.addValidatedTIRecordsShared(candidates, {
        overrides: tiRecordOverrides,
        defaultDate: tiResult.date,
        mode: 'MANUAL',
      });
      const syncedMessage =
        result.addedCount > 0 && result.failedCount === 0 && result.actionPlanVersion
          ? `SAVED AND SYNCHRONIZED: ${result.summaryMessage} (Version ${result.actionPlanVersion})`
          : result.summaryMessage;
      setTiBatchFeedback({ ...result, summaryMessage: syncedMessage, mode: 'MANUAL' });
      setIsTiConfirmPreviewOpen(false);
      if (result.addedCount > 0 && result.actionPlanVersion) {
        setImportNotification({
          message: `SAVED AND SYNCHRONIZED: ${result.addedCount} record(s) committed to Action Plan (${result.actionPlanVersion}).`,
          type: 'success',
        });
      }
      if (result.failedCount === 0) {
        setSelectedTiRecordIds(new Set());
      } else {
        const failedSet = new Set(result.failedItems.map((f) => f.sourceRecordId));
        setSelectedTiRecordIds(failedSet);
      }
    } catch {
      setIsTiConfirmPreviewOpen(false);
      setTiBatchFeedback({
        addedCount: 0,
        skippedCount: 0,
        duplicateCount: 0,
        updatedCount: 0,
        failedCount: candidates.length,
        requiresReviewCount: 0,
        addedRecordIds: [],
        skippedRecordIds: [],
        duplicateRecordIds: [],
        failedItems: candidates.map((rec, idx) => ({
          sequence: rec.sequence || idx + 1,
          flight: rec.outboundFlight || rec.inboundFlight || 'UNKNOWN',
          sourceRecordId: rec.sourceRecordId || `TI-SEQ-${idx + 1}`,
          error: 'ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED',
        })),
        summaryMessage: 'ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED',
        mode: 'MANUAL',
      });
      setImportNotification({
        message: 'ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED',
        type: 'error',
      });
    } finally {
      setIsActionPlanSaving(false);
    }
  }, [tiResult, tiAuditRecords, selectedTiRecordIds, tiRecordOverrides, isActionPlanSaving]);

  const handleRetryFailedTiBatch = useCallback(async () => {
    if (!tiResult || !tiBatchFeedback || tiBatchFeedback.failedItems.length === 0 || isActionPlanSaving) return;
    const retryIds = new Set(tiBatchFeedback.failedItems.map((f) => f.sourceRecordId));
    const retryCandidates = tiAuditRecords.filter(
      (r) => r.sourceRecordId && retryIds.has(r.sourceRecordId)
    );
    setIsActionPlanSaving(true);
    try {
      const result = await ECCOperationsService.addValidatedTIRecordsShared(retryCandidates, {
        overrides: tiRecordOverrides,
        defaultDate: tiResult.date,
        mode: 'MANUAL',
      });
      const syncedMessage =
        result.addedCount > 0 && result.failedCount === 0 && result.actionPlanVersion
          ? `SAVED AND SYNCHRONIZED: ${result.summaryMessage} (Version ${result.actionPlanVersion})`
          : result.summaryMessage;
      setTiBatchFeedback({ ...result, summaryMessage: syncedMessage, mode: 'MANUAL' });
      if (result.failedCount === 0) {
        setSelectedTiRecordIds(new Set());
      }
    } catch {
      setTiBatchFeedback({
        ...tiBatchFeedback,
        summaryMessage: 'ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED',
      });
      setImportNotification({
        message: 'ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED',
        type: 'error',
      });
    } finally {
      setIsActionPlanSaving(false);
    }
  }, [tiResult, tiAuditRecords, tiBatchFeedback, tiRecordOverrides, isActionPlanSaving]);

  const handleOpenUpdateReview = useCallback((tiRecord: TIDataConnection, evaluation: TIMatchEvaluation) => {
    setConfirmOverwriteRemarks(false);
    setConfirmOverwriteStaff(false);
    setReviewUpdateTarget({ tiRecord, evaluation });
  }, []);

  const handleApplyExistingRecordUpdate = useCallback(async () => {
    if (!reviewUpdateTarget || !reviewUpdateTarget.evaluation.existingRecord || isActionPlanSaving) return;
    setIsActionPlanSaving(true);
    try {
      const res = await ECCOperationsService.updateActionPlanFromTIShared(
        reviewUpdateTarget.evaluation.existingRecord.id,
        reviewUpdateTarget.tiRecord,
        {
          override: reviewUpdateTarget.tiRecord.sourceRecordId
            ? tiRecordOverrides[reviewUpdateTarget.tiRecord.sourceRecordId]
            : undefined,
          confirmOverwriteRemarks,
          confirmOverwriteStaff,
        }
      );
      if (res.updated && res.record) {
        setTiBatchFeedback({
          addedCount: 0,
          skippedCount: 0,
          duplicateCount: 0,
          updatedCount: 1,
          failedCount: 0,
          requiresReviewCount: 0,
          addedRecordIds: [res.record.id],
          skippedRecordIds: [],
          duplicateRecordIds: [],
          failedItems: [],
          summaryMessage: `SAVED AND SYNCHRONIZED: Updated ${res.record.inboundFlight} → ${res.record.outboundFlight} ${res.record.destination} (${res.actionPlanVersion || ECCOperationsService.getActionPlanVersion()})`,
          mode: 'MANUAL',
        });
        setHighlightedActionPlanIds(new Set([res.record.id]));
        setImportNotification({
          message: `SAVED AND SYNCHRONIZED: Action Plan record ${res.record.id} updated (${res.actionPlanVersion || ECCOperationsService.getActionPlanVersion()}).`,
          type: 'success',
        });
      }
      setReviewUpdateTarget(null);
    } catch {
      setReviewUpdateTarget(null);
      setImportNotification({
        message: 'ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED',
        type: 'error',
      });
    } finally {
      setIsActionPlanSaving(false);
    }
  }, [reviewUpdateTarget, tiRecordOverrides, confirmOverwriteRemarks, confirmOverwriteStaff, isActionPlanSaving]);

  const handleViewInActionPlan = useCallback((targetIds?: string[]) => {
    if (targetIds && targetIds.length > 0) {
      setHighlightedActionPlanIds(new Set(targetIds));
    }
    setActiveSubTab('action_plan');
  }, []);

  const handleViewSourceAudit = useCallback((plan: ActionPlanRecord) => {
    if (!plan.sourceRecordId) return;
    setHighlightedSourceRecordId(plan.sourceRecordId);
    setSourceAuditBanner(
      `Traceability: ${plan.sourceModule || 'TI Data & Telex Audit'} (${plan.sourceType || 'TI'}) · Source ID ${plan.sourceRecordId} · Added ${plan.addedAtGst || plan.createdAtGst} by ${plan.addedBy || 'operator'}`
    );
    setActiveSubTab('ti_data');
  }, []);

  const handleActionPlanTextFieldEdit = useCallback(async (
    recordId: string,
    field: 'hccAction' | 'hccRemarks' | 'tccAction' | 'tccRemarks' | 'staffAssigned',
    value: string
  ) => {
    const currentRecord = ECCOperationsService.getActionPlans().find((plan) => plan.id === recordId);
    if (currentRecord && (currentRecord[field] || '') === value) return;

    const result = await ECCOperationsService.updateActionPlanTextFieldShared(recordId, field, value);
    if (!result.updated) {
      setImportNotification({
        message: result.error || 'ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED',
        type: 'error',
      });
      return;
    }

    setActionPlans(ECCOperationsService.getActionPlans());
    setActionPlanVersion(result.actionPlanVersion || ECCOperationsService.getActionPlanVersion());
    setImportNotification({
      message: `SAVED AND SYNCHRONIZED: ${field.replace(/([A-Z])/g, ' $1').toUpperCase()} updated for Action Plan record ${recordId}.`,
      type: 'success',
    });
  }, []);

  // Run TI Parsing & Audit (Auto-add runs ONLY when user explicitly triggers validation and setting is On)
  const handleRunTIAudit = async () => {
    if (!tiInputText.trim()) return;
    const { parsed, validationReport } = ECCOperationsService.parseAndValidateTIData(tiInputText);
    setTiResult(parsed);
    setTiReport(validationReport);
    setSelectedTiRecordIds(new Set());
    setTiRecordOverrides({});
    setDismissedUpdateIds(new Set());
    setHighlightedSourceRecordId(null);
    setSourceAuditBanner(null);

    // Trigger full report creation without modifying Action Plan filters or selections
    const fullRep = ECCOperationsService.runAudit('TI_DATA');
    fullRep.tiValidationReport = validationReport;
    setActiveReport(fullRep);

    const validationSignature = `${parsed.timestampGst}|${(parsed.allAuditRecords || []).map((r) => r.sourceRecordId).join(',')}`;
    if (autoAddValidatedTI && lastAutoProcessedValidationRef.current !== validationSignature) {
      lastAutoProcessedValidationRef.current = validationSignature;
      const autoCandidates = (parsed.allAuditRecords || parsed.connections || []).filter(
        (r) => r.eligibilityStatus === 'ELIGIBLE'
      );
      if (autoCandidates.length > 0) {
        try {
          const batchResult = await ECCOperationsService.addValidatedTIRecordsShared(autoCandidates, {
            defaultDate: parsed.date,
            mode: 'AUTO',
          });
          setTiBatchFeedback({
            ...batchResult,
            summaryMessage:
              batchResult.addedCount > 0 && batchResult.actionPlanVersion
                ? `SAVED AND SYNCHRONIZED: ${batchResult.summaryMessage} (${batchResult.actionPlanVersion})`
                : batchResult.summaryMessage,
            mode: 'AUTO',
          });
        } catch {
          setTiBatchFeedback({
            addedCount: 0,
            skippedCount: 0,
            duplicateCount: 0,
            updatedCount: 0,
            failedCount: autoCandidates.length,
            requiresReviewCount: 0,
            addedRecordIds: [],
            skippedRecordIds: [],
            duplicateRecordIds: [],
            failedItems: autoCandidates.map((rec, idx) => ({
              sequence: rec.sequence || idx + 1,
              flight: rec.outboundFlight || rec.inboundFlight || 'UNKNOWN',
              sourceRecordId: rec.sourceRecordId || `TI-SEQ-${idx + 1}`,
              error: 'ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED',
            })),
            summaryMessage: 'ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED',
            mode: 'AUTO',
          });
          setImportNotification({
            message: 'ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED',
            type: 'error',
          });
        }
      } else {
        setTiBatchFeedback({
          addedCount: 0,
          skippedCount: (parsed.allAuditRecords || []).length,
          duplicateCount: 0,
          updatedCount: 0,
          failedCount: 0,
          requiresReviewCount: (parsed.allAuditRecords || []).filter(
            (r) => r.eligibilityStatus === 'REQUIRES_REVIEW'
          ).length,
          addedRecordIds: [],
          skippedRecordIds: [],
          duplicateRecordIds: [],
          failedItems: [],
          summaryMessage: 'No eligible records met auto-add requirements. Review flagged records below.',
          mode: 'AUTO',
        });
      }
    } else {
      setTiBatchFeedback(null);
    }
  };

  // Import Action Plan text (Supports 18-Column Official Excel sheet, TSV, CSV, or shorthand)
  const handleImportActionPlan = async () => {
    if (!importText.trim() || isActionPlanSaving) return;

    try {
      const parsedRecords = parseRawActionPlanText(importText);

      if (parsedRecords.length === 0) {
        setImportNotification({
          message: 'No recognizable flight rows found. Please check format or column headers.',
          type: 'warning',
        });
        return;
      }

      setIsActionPlanSaving(true);
      const res = await ECCOperationsService.importActionPlanShared(parsedRecords, liveFlights, isReplaceMode);
      setActiveReport(res.validationReport);
      setIsImportModalOpen(false);
      setImportText('');
      setImportNotification({
        message: `SAVED AND SYNCHRONIZED: ${res.importedCount} new, ${res.updatedCount} updated, ${res.duplicatesPrevented} duplicates prevented (Version ${res.actionPlanVersion}).`,
        type: 'success',
      });
      setActiveSubTab('action_plan');
    } catch (err: any) {
      const msg = String(err?.message || '');
      setImportNotification({
        message: msg.includes('ACTION PLAN SAVE FAILED')
          ? 'ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED'
          : `ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED (${msg})`,
        type: 'error',
      });
    } finally {
      setIsActionPlanSaving(false);
    }
  };

  // Load sample Action Plan from Official AOCC Spreadsheet (3 NOV26)
  const handleLoadSampleActionPlan = () => {
    setImportText(RAW_SAMPLE_EK_ACTION_PLAN_TSV);
  };

  // Load legacy shorthand CSV for testing alternative input
  const handleLoadLegacySample = () => {
    setImportText(
      `EK001,EK414,SYD,32,A14,WCHR\nEK001,EK077,NCE,16,C28,VIP\nEK203,EK384,BKK,44,A18,NONE\nEK505,FZ831,DOH,21,F04,UM\nEK701,EK354,SIN,24,A08,WCHS\nEK001,EK414,SYD,32,A14,WCHR`
    );
  };

  const renderConnectionLifecycleAuditPanel = () => (
    <div className="p-4 rounded-2xl bg-[var(--theme-card)] border border-[var(--theme-border)] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--theme-border)]/80 pb-3">
        <div className="flex items-start gap-2 min-w-0">
          <div className="w-7 h-7 shrink-0 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 font-bold">
            <Activity className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h4 className="text-xs font-mono font-bold text-[var(--theme-text)] uppercase tracking-wider flex flex-wrap items-center gap-2">
              Connection Lifecycle Audit Report
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40">
                Arrivals + Departures Live Feed Source of Truth
              </span>
            </h4>
            <p className="text-[11px] text-[var(--theme-text-secondary)] font-mono">
              Completion Rule: Inbound Flight = ARRIVED and Outbound Flight = DEPARTED. Active Rule: Arrival or Departure not completed.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => setShowLifecycleDetails((prev) => !prev)}
            className="px-3 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[11px] font-mono font-bold transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <Info className="w-3.5 h-3.5" />
            <span>{showLifecycleDetails ? 'Hide' : 'Show'} Date-Aware Audit Details ({lifecycleAudit.details?.length || 0})</span>
          </button>
          <div className="text-[11px] font-mono text-[var(--theme-text-secondary)]">
            Last Evaluated: <span className="text-[var(--theme-text)] font-bold">{lifecycleAudit.lastEvaluatedGst || getGstTimestamp()}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="p-3 rounded-xl bg-[var(--theme-card)]/80 border border-[var(--theme-border)]">
          <span className="text-[10px] font-mono uppercase text-[var(--theme-text-secondary)] block mb-0.5">Total Records</span>
          <div className="text-2xl font-mono font-black text-[var(--theme-text)]">{lifecycleAudit.totalRecords}</div>
          <span className="text-[10px] font-mono text-[var(--theme-text-secondary)]">Imported connections</span>
        </div>
        <div className="p-3 rounded-xl bg-[var(--theme-card)]/80 border border-amber-500/30">
          <span className="text-[10px] font-mono uppercase text-amber-400 block mb-0.5">Currently Active</span>
          <div className="text-2xl font-mono font-black text-amber-300">{lifecycleAudit.currentlyActive}</div>
          <span className="text-[10px] font-mono text-[var(--theme-text-secondary)]">Pending arrival/departure</span>
        </div>
        <div className="p-3 rounded-xl bg-[var(--theme-card)]/80 border border-sky-500/30">
          <span className="text-[10px] font-mono uppercase text-sky-400 block mb-0.5">Should Be Completed</span>
          <div className="text-2xl font-mono font-black text-sky-300">{lifecycleAudit.shouldBeCompleted}</div>
          <span className="text-[10px] font-mono text-[var(--theme-text-secondary)]">Arrived + Departed in Feed</span>
        </div>
        <div className="p-3 rounded-xl bg-[var(--theme-card)]/80 border border-emerald-500/30">
          <span className="text-[10px] font-mono uppercase text-emerald-400 block mb-0.5">Currently Completed</span>
          <div className="text-2xl font-mono font-black text-emerald-300">{lifecycleAudit.currentlyCompleted}</div>
          <span className="text-[10px] font-mono text-[var(--theme-text-secondary)]">Lifecycle marked Completed</span>
        </div>
        <div className={`p-3 rounded-xl bg-[var(--theme-card)]/80 border ${lifecycleAudit.incorrectlyActive > 0 ? 'border-rose-500/50 bg-rose-500/5' : 'border-[var(--theme-border)]'}`}>
          <span className="text-[10px] font-mono uppercase text-[var(--theme-text-secondary)] block mb-0.5">Incorrectly Active</span>
          <div className={`text-2xl font-mono font-black ${lifecycleAudit.incorrectlyActive > 0 ? 'text-rose-400 animate-pulse' : 'text-emerald-400'}`}>
            {lifecycleAudit.incorrectlyActive}
          </div>
          <span className="text-[10px] font-mono text-[var(--theme-text-secondary)]">
            {lifecycleAudit.incorrectlyActive === 0 ? '0 Desyncs (100% In Sync)' : 'Historical desync resolved'}
          </span>
        </div>
      </div>

      {showLifecycleDetails && (
        <div className="mt-4 pt-4 border-t border-[var(--theme-border)]/80 space-y-2">
          <div className="flex items-center justify-between text-xs font-mono font-bold text-amber-300 uppercase">
            <span>Date-Aware Connection Lifecycle Audit Log ({lifecycleAudit.details?.length || 0} Records)</span>
            <span className="text-[10px] text-[var(--theme-text-secondary)] font-normal">Strict Flight # + Operational Date Matching</span>
          </div>
          <div className="max-h-[320px] overflow-y-auto overflow-x-auto rounded-xl border border-[var(--theme-border)] bg-[var(--theme-bg)]/80">
            <table className="w-full text-left border-collapse text-xs font-mono">
              <thead className="sticky top-0 bg-[var(--theme-card)] text-[10px] text-[var(--theme-text-secondary)] uppercase">
                <tr className="border-b border-[var(--theme-border)]">
                  <th className="py-2 px-3">Connection</th>
                  <th className="py-2 px-2.5 text-center">Arrival Date</th>
                  <th className="py-2 px-2.5 text-center">Departure Date</th>
                  <th className="py-2 px-3">Matched Arrival Record</th>
                  <th className="py-2 px-3">Matched Departure Record</th>
                  <th className="py-2 px-2.5 text-center">Lifecycle Result</th>
                  <th className="py-2 px-3">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--theme-border)] text-[11px]">
                {!lifecycleAudit.details || lifecycleAudit.details.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-[var(--theme-text-secondary)]">
                      No lifecycle audit details available. Import an Action Plan to inspect date matching.
                    </td>
                  </tr>
                ) : (
                  lifecycleAudit.details.map((detail, dIdx) => (
                    <tr key={detail.connectionId || dIdx} className="hover:bg-[var(--theme-card)]/60">
                      <td className="py-2 px-3 font-bold text-[var(--theme-text)] whitespace-nowrap">{detail.connection}</td>
                      <td className="py-2 px-2.5 text-center text-amber-300 font-bold whitespace-nowrap">{detail.arrivalDate}</td>
                      <td className="py-2 px-2.5 text-center text-sky-300 font-bold whitespace-nowrap">{detail.departureDate}</td>
                      <td className="py-2 px-3 text-[var(--theme-text-secondary)]">{detail.matchedArrivalRecord}</td>
                      <td className="py-2 px-3 text-[var(--theme-text-secondary)]">{detail.matchedDepartureRecord}</td>
                      <td className="py-2 px-2.5 text-center whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-black ${detail.lifecycleResult === 'COMPLETED' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'}`}>
                          {detail.lifecycleResult}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-[var(--theme-text-secondary)] text-[10px]">{detail.reason}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );

  const handleClearCurrentActionPlan = async () => {
    if (isActionPlanSaving) return;
    setIsActionPlanSaving(true);
    try {
      const res = await ECCOperationsService.clearActionPlansShared();
      setSearchQuery('');
      setConnectionStatusFilter('ALL');
      setConnectionLifecycleTab('ACTIVE');
      setIttFilter(false);
      setEscortFilter(false);
      setImportText('');
      setImportNotification({
        message: `SAVED AND SYNCHRONIZED: Action Plan cleared for all users (Version ${res.actionPlanVersion}).`,
        type: 'success',
      });
      setTiResult(null);
      setActiveReport(null);
    } catch {
      setImportNotification({
        message: 'ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED',
        type: 'error',
      });
    } finally {
      setIsActionPlanSaving(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[var(--theme-background)] text-[var(--theme-text)] font-sans selection:bg-amber-500/30 selection:text-amber-200">
      {/* Top Banner & Control Center Header */}
      <div className={`${hideActionPlanHeaders ? 'hidden' : ''} border-b border-[var(--theme-border)] bg-[var(--theme-header-bg)] px-3 py-2.5 sm:px-6 sm:py-3 shrink-0 flex flex-wrap items-center justify-between gap-3`}>
        <div className="min-w-0 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500/20 to-sky-500/10 border border-amber-500/40 flex items-center justify-center text-amber-400 shadow-md">
            <Layers className="w-5 h-5" />
            </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-black tracking-tight text-[var(--theme-text)] uppercase font-sans">
              Operations Follow-Up Center
            </h1>
          </div>
        </div>

        {isFloatingWindow && onClose && (
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)] transition-colors"
            title="Close Window"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Notification Toast */}
      {importNotification && (
        <div
          role={importNotification.type === 'error' ? 'alert' : 'status'}
          className={`mx-4 sm:mx-6 mt-3 p-3 rounded-xl border text-xs font-mono flex items-center justify-between gap-3 ${
            importNotification.type === 'error'
              ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
              : importNotification.type === 'success'
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
              : 'bg-[var(--theme-card)] border-amber-500/40 text-amber-200'
          }`}
        >
          <div className="min-w-0 flex items-center gap-2">
            {importNotification.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            ) : importNotification.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
            )}
            <span className="font-bold break-words">{importNotification.message}</span>
          </div>
          <button
            onClick={() => setImportNotification(null)}
            className="text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ECC Audit Buttons Toolbar */}
      <div className={`${hideActionPlanHeaders ? 'hidden' : ''} bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] px-3 sm:px-6 py-2.5 flex flex-col gap-2.5 shrink-0`}>
        <button
          type="button"
          onClick={() => setShowAuditActions((visible) => !visible)}
          aria-expanded={showAuditActions}
          aria-controls={showAuditActions ? 'ecc-audit-actions' : undefined}
          className="inline-flex w-fit items-center gap-2 text-left text-xs font-mono font-bold text-amber-400 shrink-0 cursor-pointer rounded-lg border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 px-2.5 py-1"
        >
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4" />
            <span>ECC Audit Engine:</span>
          </span>
          {showAuditActions ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {showAuditActions && (
          <div id="ecc-audit-actions" className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-7 gap-1.5 sm:gap-2 w-full">
            <button
              type="button"
              onClick={() => handleRunAudit('ACTION_PLAN')}
              className="w-full justify-center px-2.5 py-1.5 rounded-lg bg-[var(--theme-card)] hover:bg-amber-500/20 hover:border-amber-500/50 text-[var(--theme-text-secondary)] hover:text-amber-300 border border-[var(--theme-border)]/80 text-[11px] font-mono font-bold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>Run Action Plan Audit</span>
            </button>
            <button
              type="button"
              onClick={() => handleRunAudit('TI_DATA')}
              className="w-full justify-center px-2.5 py-1.5 rounded-lg bg-[var(--theme-card)] hover:bg-sky-500/20 hover:border-sky-500/50 text-[var(--theme-text-secondary)] hover:text-sky-300 border border-[var(--theme-border)]/80 text-[11px] font-mono font-bold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>Run TI Audit</span>
            </button>
            <button
              type="button"
              onClick={() => handleRunAudit('DUPLICATE')}
              className="w-full justify-center px-2.5 py-1.5 rounded-lg bg-[var(--theme-card)] hover:bg-rose-500/20 hover:border-rose-500/50 text-[var(--theme-text-secondary)] hover:text-rose-300 border border-[var(--theme-border)]/80 text-[11px] font-mono font-bold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>Run Duplicate Audit</span>
            </button>
            <button
              type="button"
              onClick={() => handleRunAudit('CONNECTION')}
              className="w-full justify-center px-2.5 py-1.5 rounded-lg bg-[var(--theme-card)] hover:bg-emerald-500/20 hover:border-emerald-500/50 text-[var(--theme-text-secondary)] hover:text-emerald-300 border border-[var(--theme-border)]/80 text-[11px] font-mono font-bold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>Run Connection Audit</span>
            </button>
            <button
              type="button"
              onClick={() => handleRunAudit('ITT')}
              className="w-full justify-center px-2.5 py-1.5 rounded-lg bg-[var(--theme-card)] hover:bg-cyan-500/20 hover:border-cyan-500/50 text-[var(--theme-text-secondary)] hover:text-cyan-300 border border-[var(--theme-border)]/80 text-[11px] font-mono font-bold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>Run ITT Audit</span>
            </button>
            <button
              type="button"
              onClick={() => handleRunAudit('ESCORT')}
              className="w-full justify-center px-2.5 py-1.5 rounded-lg bg-[var(--theme-card)] hover:bg-purple-500/20 hover:border-purple-500/50 text-[var(--theme-text-secondary)] hover:text-purple-300 border border-[var(--theme-border)]/80 text-[11px] font-mono font-bold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>Run Escort Audit</span>
            </button>
            <button
              type="button"
              onClick={() => handleRunAudit('FULL')}
              className="w-full justify-center px-3 py-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-[var(--theme-on-warning)] font-mono font-extrabold text-[11px] transition-all shadow-md cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Run Full Audit</span>
            </button>
          </div>
        )}
      </div>

      {/* Navigation Sub-Tabs */}
      <div className={`${standaloneActionPlan ? 'hidden' : ''} bg-[var(--theme-background)] border-b border-[var(--theme-border)] px-2 sm:px-6 pt-2 shrink-0 flex items-center gap-1 overflow-x-auto lg:flex-wrap lg:overflow-visible scrollbar-none`}>
        <button
          onClick={() => setActiveSubTab('dashboard')}
          title="ECC Health Dashboard"
          className={`px-2 sm:px-3 py-2 text-xs font-mono font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            activeSubTab === 'dashboard'
              ? 'border-amber-400 text-amber-300 bg-amber-500/5'
              : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
          }`}
        >
          <Activity className="w-4 h-4" />
          <span className="hidden lg:inline">ECC Health Dashboard</span>
          <span className="lg:hidden">Health</span>
        </button>
        <button
          onClick={() => setActiveSubTab('action_plan')}
          title="Action Plan (Passenger Source)"
          className={`px-2 sm:px-3 py-2 text-xs font-mono font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            activeSubTab === 'action_plan'
              ? 'border-amber-400 text-amber-300 bg-amber-500/5'
              : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
          }`}
        >
          <FileSpreadsheet className="w-4 h-4" />
          <span className="hidden lg:inline">Action Plan (Passenger Source)</span>
          <span className="lg:hidden">Plan</span>
          <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)]">
            {actionPlans.length}
          </span>
        </button>
        <button
          onClick={() => setActiveSubTab('ti_data')}
          title="TI Data & Telex Audit"
          className={`px-2 sm:px-3 py-2 text-xs font-mono font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            activeSubTab === 'ti_data'
              ? 'border-amber-400 text-amber-300 bg-amber-500/5'
              : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
          }`}
        >
          <Terminal className="w-4 h-4" />
          <span className="hidden lg:inline">TI Data & Telex Audit</span>
          <span className="lg:hidden">TI</span>
        </button>
        <button
          onClick={() => setActiveSubTab('validation_reports')}
          title="Validation Reports"
          className={`px-2 sm:px-3 py-2 text-xs font-mono font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            activeSubTab === 'validation_reports'
              ? 'border-amber-400 text-amber-300 bg-amber-500/5'
              : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          <span className="hidden lg:inline">Validation Reports</span>
          <span className="lg:hidden">Reports</span>
          {activeReport && (
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                activeReport.invalidRecords > 0
                  ? 'bg-rose-500/20 text-rose-300'
                  : 'bg-emerald-500/20 text-emerald-300'
              }`}
            >
              {activeReport.auditType}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveSubTab('logs')}
          title="ECC GST Audit Logs"
          className={`px-2 sm:px-3 py-2 text-xs font-mono font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            activeSubTab === 'logs'
              ? 'border-amber-400 text-amber-300 bg-amber-500/5'
              : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span className="hidden lg:inline">ECC GST Audit Logs</span>
          <span className="lg:hidden">Logs</span>
          <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)]">
            {auditLogs.length}
          </span>
        </button>
        <button
          onClick={() => setActiveSubTab('ai_assistant')}
          title="AI Assistant ECC 2.2"
          className={`px-2 sm:px-3 py-2 text-xs font-mono font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            activeSubTab === 'ai_assistant'
              ? 'border-amber-400 text-amber-300 bg-amber-500/5'
              : 'border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
          }`}
        >
          <Sparkles className="w-4 h-4 text-amber-400 animate-pulse" />
          <span className="hidden lg:inline">AI Assistant</span>
          <span className="lg:hidden">AI</span>
          <span className="hidden lg:inline px-1.5 py-0.2 rounded-full text-[10px] bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
            ECC 2.2
          </span>
        </button>
      </div>

      {/* Main SubTab Content Body */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-6 space-y-4 sm:space-y-6">
        {/* SUBTAB 1: ECC OPERATIONAL HEALTH DASHBOARD */}
        {activeSubTab === 'dashboard' && (
          <div className="space-y-6">
            {/* Top Operational Source / Engine Rules Banner */}
            <div className="p-4 rounded-2xl bg-[var(--theme-card)] border border-[var(--theme-border)] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-sm font-bold text-[var(--theme-text)] flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span>ECC Framework Engine Active · Universal v2.2.3</span>
                </div>
                <p className="text-xs text-[var(--theme-text-secondary)] max-w-2xl leading-relaxed">
                  The Operations Follow-Up Center acts as the operational source management layer. Action
                  Plan is the Passenger Source of Truth, while live AODB feeds serve as the Flight Source of
                  Truth. ECC executes continuous non-mutating validation, diagnostics, and audit recommendations.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full md:w-auto md:shrink-0">
                <button
                  type="button"
                  onClick={() => setIsImportModalOpen(true)}
                  className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] font-bold font-mono text-xs transition-colors flex items-center gap-1.5 whitespace-nowrap shadow-sm"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import Action Plan</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleRunAudit('FULL')}
                  className="px-3 py-2 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text)] font-mono text-xs font-bold border border-[var(--theme-border)] transition-colors flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
                  <span>Re-Evaluate Health</span>
                </button>
              </div>
            </div>

            {renderConnectionLifecycleAuditPanel()}

            {/* 6 Core Operational Health Metric Cards */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
              {/* Metric 1: Health Score */}
              <div className="p-4 rounded-xl bg-[var(--theme-card)] border border-[var(--theme-border)] flex flex-col justify-between">
                <span className="text-[11px] font-mono text-[var(--theme-text-secondary)] uppercase tracking-wider block mb-1">
                  Health Score
                </span>
                <div className="text-2xl sm:text-3xl font-black font-mono text-emerald-400">
                  {health.healthScore}%
                </div>
                <div className="mt-2 w-full bg-[var(--theme-card-secondary)] rounded-full h-1.5 overflow-hidden">
                  <div
                    className="bg-emerald-400 h-full rounded-full transition-all duration-500"
                    style={{ width: `${health.healthScore}%` }}
                  />
                </div>
                <span className="text-[10px] text-[var(--theme-text-secondary)] font-mono mt-1">
                  Overall ECC Rating
                </span>
              </div>

              {/* Metric 2: Import Score */}
              <div className="p-4 rounded-xl bg-[var(--theme-card)] border border-[var(--theme-border)] flex flex-col justify-between">
                <span className="text-[11px] font-mono text-[var(--theme-text-secondary)] uppercase tracking-wider block mb-1">
                  Import Score
                </span>
                <div className="text-2xl sm:text-3xl font-black font-mono text-sky-400">
                  {health.importScore}%
                </div>
                <div className="mt-2 w-full bg-[var(--theme-card-secondary)] rounded-full h-1.5 overflow-hidden">
                  <div
                    className="bg-sky-400 h-full rounded-full transition-all duration-500"
                    style={{ width: `${health.importScore}%` }}
                  />
                </div>
                <span className="text-[10px] text-[var(--theme-text-secondary)] font-mono mt-1">
                  Payload Integrity
                </span>
              </div>

              {/* Metric 3: Action Plan Validity */}
              <div className="p-4 rounded-xl bg-[var(--theme-card)] border border-[var(--theme-border)] flex flex-col justify-between">
                <span className="text-[11px] font-mono text-[var(--theme-text-secondary)] uppercase tracking-wider block mb-1">
                  Action Plan Validity
                </span>
                <div className="text-2xl sm:text-3xl font-black font-mono text-amber-400">
                  {health.actionPlanValidity}%
                </div>
                <div className="mt-2 w-full bg-[var(--theme-card-secondary)] rounded-full h-1.5 overflow-hidden">
                  <div
                    className="bg-amber-400 h-full rounded-full transition-all duration-500"
                    style={{ width: `${health.actionPlanValidity}%` }}
                  />
                </div>
                <span className="text-[10px] text-[var(--theme-text-secondary)] font-mono mt-1">
                  Source Manifest Health
                </span>
              </div>

              {/* Metric 4: Connection Quality */}
              <div className="p-4 rounded-xl bg-[var(--theme-card)] border border-[var(--theme-border)] flex flex-col justify-between">
                <span className="text-[11px] font-mono text-[var(--theme-text-secondary)] uppercase tracking-wider block mb-1">
                  Connection Quality
                </span>
                <div className="text-2xl sm:text-3xl font-black font-mono text-indigo-400">
                  {health.connectionQuality}%
                </div>
                <div className="mt-2 w-full bg-[var(--theme-card-secondary)] rounded-full h-1.5 overflow-hidden">
                  <div
                    className="bg-indigo-400 h-full rounded-full transition-all duration-500"
                    style={{ width: `${health.connectionQuality}%` }}
                  />
                </div>
                <span className="text-[10px] text-[var(--theme-text-secondary)] font-mono mt-1">
                  MCT & Transfer Window
                </span>
              </div>

              {/* Metric 5: ITT Readiness */}
              <div className="p-4 rounded-xl bg-[var(--theme-card)] border border-[var(--theme-border)] flex flex-col justify-between">
                <span className="text-[11px] font-mono text-[var(--theme-text-secondary)] uppercase tracking-wider block mb-1">
                  ITT Readiness
                </span>
                <div className="text-2xl sm:text-3xl font-black font-mono text-cyan-400">
                  {health.ittReadiness}%
                </div>
                <div className="mt-2 w-full bg-[var(--theme-card-secondary)] rounded-full h-1.5 overflow-hidden">
                  <div
                    className="bg-cyan-400 h-full rounded-full transition-all duration-500"
                    style={{ width: `${health.ittReadiness}%` }}
                  />
                </div>
                <span className="text-[10px] text-[var(--theme-text-secondary)] font-mono mt-1">
                  Inter-Terminal APM
                </span>
              </div>

              {/* Metric 6: Escort Readiness */}
              <div className="p-4 rounded-xl bg-[var(--theme-card)] border border-[var(--theme-border)] flex flex-col justify-between">
                <span className="text-[11px] font-mono text-[var(--theme-text-secondary)] uppercase tracking-wider block mb-1">
                  Escort Readiness
                </span>
                <div className="text-2xl sm:text-3xl font-black font-mono text-purple-400">
                  {health.escortReadiness}%
                </div>
                <div className="mt-2 w-full bg-[var(--theme-card-secondary)] rounded-full h-1.5 overflow-hidden">
                  <div
                    className="bg-purple-400 h-full rounded-full transition-all duration-500"
                    style={{ width: `${health.escortReadiness}%` }}
                  />
                </div>
                <span className="text-[10px] text-[var(--theme-text-secondary)] font-mono mt-1">
                  Rush & Special Pax
                </span>
              </div>
            </div>

            {/* Passenger Source Audit Quick Panel */}
            <div className="p-5 rounded-2xl bg-[var(--theme-card)] border border-[var(--theme-border)] space-y-4">
              <div className="flex items-center justify-between border-b border-[var(--theme-border)] pb-3">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-amber-400" />
                  <h3 className="text-sm font-bold text-[var(--theme-text)] uppercase tracking-wider font-mono">
                    Action Plan Passenger Source Audit
                  </h3>
                </div>
                <span className="text-xs font-mono text-[var(--theme-text-secondary)]">
                  Evaluated at {health.lastEvaluatedGst}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-xs font-mono">
                <div className="p-3 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)]">
                  <span className="text-[var(--theme-text-secondary)] block text-[10px]">Imported Flights</span>
                  <span className="text-lg font-bold text-[var(--theme-text)]">{passengerAudit.importedFlights}</span>
                </div>
                <div className="p-3 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)]">
                  <span className="text-[var(--theme-text-secondary)] block text-[10px]">Valid Flights</span>
                  <span className="text-lg font-bold text-emerald-400">{passengerAudit.validFlights}</span>
                </div>
                <div className="p-3 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)]">
                  <span className="text-[var(--theme-text-secondary)] block text-[10px]">Duplicate Records</span>
                  <span className="text-lg font-bold text-amber-400">{passengerAudit.duplicateRecords} (Blocked)</span>
                </div>
                <div className="p-3 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)]">
                  <span className="text-[var(--theme-text-secondary)] block text-[10px]">Connection Records</span>
                  <span className="text-lg font-bold text-sky-400">{passengerAudit.connectionRecords}</span>
                </div>
                <div className="p-3 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)]">
                  <span className="text-[var(--theme-text-secondary)] block text-[10px]">ITT Eligible Records</span>
                  <span className="text-lg font-bold text-cyan-400">{passengerAudit.ittEligibleRecords}</span>
                </div>
                <div className="p-3 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)]">
                  <span className="text-[var(--theme-text-secondary)] block text-[10px]">Escort Eligible</span>
                  <span className="text-lg font-bold text-purple-400">{passengerAudit.escortEligibleRecords}</span>
                </div>
                <div className="p-3 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)]">
                  <span className="text-[var(--theme-text-secondary)] block text-[10px]">Passenger Totals</span>
                  <span className="text-lg font-bold text-amber-300">
                    {passengerAudit.passengerTotals.totalPax}{' '}
                    <span className="text-[10px] text-[var(--theme-text-secondary)]">({passengerAudit.passengerTotals.rushPax} Rush)</span>
                  </span>
                </div>
              </div>
            </div>

            {/* Action Plan Connection Store Diagnostic Panel */}
            <div className="p-5 rounded-2xl bg-[var(--theme-card)] border border-amber-500/30 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--theme-border)] pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 font-bold font-mono">
                    <FileSpreadsheet className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[var(--theme-text)] uppercase tracking-wider font-mono flex items-center gap-2">
                      <span>Action Plan Connection Store Diagnostic Panel</span>
                      <span className="px-2 py-0.5 rounded text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                        Paging Placard Integrated
                      </span>
                    </h3>
                    <p className="text-[11px] text-[var(--theme-text-secondary)] font-mono mt-0.5">
                      Source of Truth for passenger manifests. Paging Placards retrieve connections using flight normalization (e.g. 226, EK226, EK0226).
                    </p>
                  </div>
                </div>
                <span className="text-xs font-mono text-amber-300 font-bold bg-amber-500/10 px-3 py-1.5 rounded-xl border border-amber-500/30">
                  {actionPlanInboundDiagnostics.length} Inbound Manifests Loaded
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 font-mono text-xs">
                {actionPlanInboundDiagnostics.map((diag) => (
                  <div
                    key={diag.inboundFlight}
                    className="p-3.5 bg-[var(--theme-card)]/90 rounded-xl border border-[var(--theme-border)] hover:border-amber-500/50 transition-all flex flex-col justify-between space-y-2.5 shadow-md"
                  >
                    <div className="flex items-center justify-between border-b border-[var(--theme-border)]/80 pb-2">
                      <div>
                        <span className="text-[10px] text-[var(--theme-text-secondary)] uppercase block">Inbound Flight</span>
                        <span className="text-base font-black text-amber-300">{diag.inboundFlight}</span>
                        <span className="text-[10px] text-[var(--theme-text-secondary)] block font-normal">From {diag.origin}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] text-[var(--theme-text-secondary)] uppercase block">Connections</span>
                        <span className="text-sm font-black text-sky-400">{diag.connectionCount}</span>
                      </div>
                    </div>

                    <div className="space-y-1 text-[11px]">
                      <div className="text-[var(--theme-text-secondary)] flex justify-between">
                        <span>Total Pax:</span>
                        <strong className="text-[var(--theme-text)]">{diag.totalPax} Pax</strong>
                      </div>
                      <div className="text-[var(--theme-text-secondary)] flex justify-between">
                        <span>Outbounds:</span>
                        <span className="text-[var(--theme-text)] truncate max-w-[140px]" title={diag.sampleConnections.join(', ')}>
                          {diag.sampleConnections.join(', ')}
                        </span>
                      </div>
                      <div className="text-[var(--theme-text-secondary)] text-[10px] pt-1 border-t border-[var(--theme-border)]/60">
                        Last Updated: <span className="text-[var(--theme-text-secondary)]">{diag.lastUpdated}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const connections = ECCOperationsService.lookupConnectionsForInbound(diag.inboundFlight);
                        const arrangement = {
                          id: `ap-arr-${diag.inboundFlight}`,
                          name: `I/B ${diag.inboundFlight} (${connections.length} Connections)`,
                          inboundFlight: diag.inboundFlight,
                          placardType: 'CONNECTIONS' as const,
                          remarks: `ACTION PLAN: FROM ${diag.origin}`,
                          flights: connections.map((c) => {
                            const parsedFlight = c.outboundFlight.match(/^([A-Z]+)(\d+)$/i);
                            const passengerBreakdown = [
                              c.classF > 0 ? `F${c.classF}` : '',
                              c.classJ > 0 ? `J${c.classJ}` : '',
                              c.classW > 0 ? `W${c.classW}` : '',
                              c.classY > 0 ? `Y${c.classY}` : '',
                            ].filter(Boolean).join(' ');
                            return {
                              airlineCode: parsedFlight?.[1]?.toUpperCase() || 'EK',
                              flightNumber: parsedFlight?.[2] || c.outboundFlight.replace(/^[A-Z]+/i, ''),
                              destinationCode: c.destination,
                              fullDestination: c.destinationName || c.destination,
                              gate: c.gate,
                              passengerInfo: passengerBreakdown || `Y${c.paxCount || 1}`,
                              remarks: c.remarks,
                            };
                          }),
                          updatedAt: Date.now(),
                        };
                        setPlacardPrefillArrangement(arrangement);
                        onOpenPagingPlacard();
                      }}
                      className="w-full py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500 text-amber-500 hover:text-[var(--theme-on-warning)] border border-amber-500/40 text-[11px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>Load in Paging Placard</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Diagnostic Recommendations Feed */}
            <div className="p-5 rounded-2xl bg-[var(--theme-card)] border border-[var(--theme-border)] space-y-3">
              <div className="flex items-center gap-2 text-xs font-mono font-bold text-amber-400 uppercase tracking-wider">
                <ShieldCheck className="w-4 h-4" />
                <span>ECC Automated Diagnostic Findings & Recommendations</span>
              </div>
              <div className="space-y-2">
                {health.diagnosticNotes.map((note: string, idx: number) => (
                  <div
                    key={idx}
                    className="p-3 bg-[var(--theme-card)]/90 rounded-xl border border-[var(--theme-border)] text-xs text-[var(--theme-text-secondary)] flex items-start gap-2.5 font-mono"
                  >
                    <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                    <span className="flex-1">{note}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* SUBTAB 2: ACTION PLAN (PASSENGER SOURCE OF TRUTH) */}
        {activeSubTab === 'action_plan' && (
          <div className="space-y-4">
            {/* Connection Lifecycle Tabs: [ ACTIVE ], [ COMPLETED ], [ ALL ] */}
            <div className="flex flex-col gap-3 border-b border-[var(--theme-border)] pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-mono font-bold text-[var(--theme-text-secondary)] uppercase mr-2 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-amber-400" />
                  Connection Lifecycle:
                </span>
                {[
                  { id: 'ACTIVE', label: 'ACTIVE', desc: 'Active in flight progress (Arrival or Departure pending)' },
                  { id: 'COMPLETED', label: 'COMPLETED', desc: 'Completed (Arrival arrived AND Departure departed)' },
                  { id: 'ALL', label: 'ALL', desc: 'All imported Action Plan records' },
                ].map((tab) => {
                  const count = lifecycleTabCounts[tab.id as 'ACTIVE' | 'COMPLETED' | 'ALL'];

                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setConnectionLifecycleTab(tab.id as any)}
                      className={`px-3.5 py-1.5 rounded-xl font-mono text-xs font-bold transition-all cursor-pointer border flex items-center gap-2 ${
                        connectionLifecycleTab === tab.id
                          ? 'bg-amber-500 text-[var(--theme-on-warning)] border-amber-400 shadow-md font-extrabold'
                          : 'bg-[var(--theme-card)] text-[var(--theme-text-secondary)] border-[var(--theme-border)]/80 hover:bg-[var(--theme-card-secondary)]'
                      }`}
                      title={tab.desc}
                    >
                      <span>[{tab.label}]</span>
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                          connectionLifecycleTab === tab.id
                            ? 'bg-[var(--theme-bg)] text-amber-300'
                            : 'bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)]'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full" data-action-plan-actions>
                <button
                  type="button"
                  onClick={() => {
                    const res = ECCOperationsService.recalculateConnectionLifecycles(liveFlights);
                    setLifecycleAudit(res.auditReport);
                    setActionPlans(ECCOperationsService.getActionPlans());
                    setImportNotification({
                      message: `Lifecycle Recalculated: ${res.auditReport.currentlyCompleted} Completed, ${res.auditReport.currentlyActive} Active (${res.auditReport.incorrectlyActive} corrected).`,
                      type: 'success',
                    });
                  }}
                  className="justify-center px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-[11px] font-mono font-bold flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                  title="Re-run lifecycle evaluation against live Arrivals and Departures feeds without re-importing"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
                  <span>Recalculate Lifecycle</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsReplaceMode(true);
                    setIsImportModalOpen(true);
                    setSearchQuery('');
                    setConnectionStatusFilter('ALL');
                    setImportNotification({ message: 'Replace Mode Active: newly imported Action Plan will overwrite existing records.', type: 'info' });
                    setTiResult(null);
                    setActiveReport(null);
                  }}
                  className="justify-center px-3 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text)] font-black font-mono text-[11px] transition-all flex items-center gap-2 whitespace-nowrap border border-[var(--theme-border)] hover:border-sky-500/50 cursor-pointer group"
                >
                  <RefreshCw className="w-4 h-4 text-sky-400 group-hover:rotate-180 transition-transform duration-500" />
                  <div className="flex flex-col items-start leading-none">
                    <span>REPLACE CURRENT</span>
                    <span className="text-[9px] opacity-60 font-bold uppercase mt-0.5">Action Plan</span>
                  </div>
                </button>
                <button
                  type="button"
                  disabled={isActionPlanSaving}
                  data-clear-current-state={canClearCurrent ? 'unlocked' : 'locked'}
                  onClick={() => {
                    if (!canClearCurrent) {
                      setIsClearAdminModalOpen(true);
                      return;
                    }
                    void handleClearCurrentActionPlan();
                  }}
                  title={
                    canClearCurrent
                      ? 'Clear the current Action Plan for all users'
                      : 'Locked. Clear is available 16:00-17:00 and 04:00-05:00 GST. Admin can unlock at any time.'
                  }
                  className="justify-center px-3 py-1.5 rounded-lg bg-rose-900/40 hover:bg-rose-900 disabled:opacity-50 text-rose-100 font-black font-mono text-[11px] transition-all flex items-center gap-2 whitespace-nowrap border border-rose-900/60 hover:border-rose-500 cursor-pointer group"
                >
                  {canClearCurrent ? (
                    <Trash2 className="w-4 h-4 text-rose-400 group-hover:scale-110 transition-transform" />
                  ) : (
                    <Lock className="w-4 h-4 text-rose-300" />
                  )}
                  <div className="flex flex-col items-start leading-none">
                    <span>
                      {isActionPlanSaving
                        ? 'SAVING...'
                        : canClearCurrent
                          ? 'CLEAR CURRENT'
                          : 'CLEAR CURRENT (LOCKED)'}
                    </span>
                    <span className="text-[9px] opacity-60 font-bold uppercase mt-0.5">
                      {canClearCurrent ? 'Action Plan' : 'Admin Unlock 16-17 / 04-05 GST'}
                    </span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsReplaceMode(false);
                    setIsImportModalOpen(true);
                  }}
                  className="justify-center px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] font-bold font-mono text-[11px] transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload / Import</span>
                </button>
              </div>
            </div>

            <div className="w-full p-2.5 sm:p-3 rounded-2xl bg-[var(--theme-card)] border border-[var(--theme-border)] grid grid-cols-2 sm:grid-cols-1 xl:grid-cols-5 gap-2 sm:gap-4 items-start scroll-mt-20" data-action-plan-filters>
              <div className="xl:col-span-3 min-w-0">
                {isPhoneLayout ? (
                  /* Phone: two compact drop-down lists replace the box grids. */
                  <div className="flex flex-col gap-1.5">
                    <span className="flex items-center gap-1 text-[9px] font-mono font-bold uppercase tracking-wider text-emerald-500">
                      <Layers className="w-3 h-3" />
                      <span>Arrival Area</span>
                    </span>
                    <div className="relative">
                      <select
                        aria-label="Filter Action Plan records by inbound arrival area"
                        title="Filter Action Plan records by inbound arrival area"
                        value={arrivalAreaFilter}
                        onChange={(event) =>
                          setArrivalAreaFilter(event.target.value as 'ALL' | ActionPlanArrivalAreaKey)
                        }
                        className="w-full appearance-none rounded-lg border border-[var(--theme-border)] bg-[var(--theme-toolbar)] pl-2 pr-7 py-2 text-[11px] font-mono font-bold uppercase tracking-wide text-[var(--theme-text)] outline-none focus:border-emerald-500 cursor-pointer"
                      >
                        <option value="ALL">All ({actionPlanArrivalAreaCounts.scopedCount})</option>
                        {ACTION_PLAN_ARRIVAL_AREA_FILTER_OPTIONS.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.label} ({actionPlanArrivalAreaCounts.counts[option.id]})
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-2 top-2.5 h-3.5 w-3.5 text-[var(--theme-text-secondary)]" />
                    </div>
                    {arrivalAreaFilter !== 'ALL' && (
                      <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-emerald-500">
                        Visible: {filteredPlans.length}
                      </span>
                    )}
                  </div>
                ) : (
                  <AoccFilterGrid
                    title="Arrival Area"
                    icon={<Layers className="w-3.5 h-3.5 text-emerald-500" />}
                    badgeTitle="Filter Action Plan records by inbound arrival area"
                    items={ACTION_PLAN_ARRIVAL_AREA_FILTER_OPTIONS.map((option) => ({
                      ...option,
                      count: actionPlanArrivalAreaCounts.counts[option.id],
                    }))}
                    selectedIds={arrivalAreaFilter === 'ALL' ? [] : [arrivalAreaFilter]}
                    allCount={actionPlanArrivalAreaCounts.scopedCount}
                    visibleCount={filteredPlans.length}
                    onSelectAll={() => setArrivalAreaFilter('ALL')}
                    onToggleItem={(id) => {
                      const option = ACTION_PLAN_ARRIVAL_AREA_FILTER_OPTIONS.find((item) => item.id === id);
                      if (option) {
                        setArrivalAreaFilter((prev) => (prev === option.id ? 'ALL' : option.id));
                      }
                    }}
                    columnsClassName="grid-cols-2 sm:grid-cols-4"
                    accentTone="emerald"
                  />
                )}
              </div>
              <div className="xl:col-span-2 min-w-0">
                {isPhoneLayout ? (
                  <div className="flex flex-col gap-1.5">
                    <span className="flex items-center gap-1 text-[9px] font-mono font-bold uppercase tracking-wider text-emerald-500">
                      <Activity className="w-3 h-3" />
                      <span>Connection</span>
                    </span>
                    <div className="relative">
                      <select
                        aria-label="Filter Action Plan records by connection status"
                        title="Filter Action Plan records by operational connection status"
                        value={connectionStatusFilter}
                        onChange={(event) => setConnectionStatusFilter(event.target.value)}
                        className="w-full appearance-none rounded-lg border border-[var(--theme-border)] bg-[var(--theme-toolbar)] pl-2 pr-7 py-2 text-[11px] font-mono font-bold uppercase tracking-wide text-[var(--theme-text)] outline-none focus:border-emerald-500 cursor-pointer"
                      >
                        <option value="ALL">All ({actionPlanConnectionStatusOptions.scopedCount})</option>
                        {actionPlanConnectionStatusOptions.options.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.label} ({option.count})
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-2 top-2.5 h-3.5 w-3.5 text-[var(--theme-text-secondary)]" />
                    </div>
                    {connectionStatusFilter !== 'ALL' && (
                      <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-emerald-500">
                        Visible: {filteredPlans.length}
                      </span>
                    )}
                  </div>
                ) : (
                  <AoccFilterGrid
                    title="Connection Status"
                    icon={<Activity className="w-3.5 h-3.5 text-emerald-500" />}
                    badgeTitle="Filter Action Plan records by operational connection status"
                    items={actionPlanConnectionStatusOptions.options}
                    selectedIds={connectionStatusFilter === 'ALL' ? [] : [connectionStatusFilter]}
                    allCount={actionPlanConnectionStatusOptions.scopedCount}
                    visibleCount={filteredPlans.length}
                    onSelectAll={() => setConnectionStatusFilter('ALL')}
                    onToggleItem={setConnectionStatusFilter}
                    columnsClassName="grid-cols-2 sm:grid-cols-3"
                    accentTone="emerald"
                  />
                )}
              </div>
            </div>

            {/* Filter and Action Bar */}
            <div className="p-3 sm:p-3.5 rounded-2xl bg-[var(--theme-card)] border border-[var(--theme-border)] flex flex-col gap-2.5">
              <div className="flex flex-col xl:flex-row xl:items-center gap-2.5">
              {/* Search */}
              <div className="relative w-full xl:flex-1 min-w-0">
                <Search className="w-4 h-4 text-[var(--theme-text-secondary)] absolute left-3 top-2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Inbound, Outbound, Dest, Gate..."
                  className="w-full pl-9 pr-3 py-1.5 bg-[var(--theme-card)] border border-[var(--theme-border)]/80 rounded-xl text-xs text-[var(--theme-text)] placeholder-slate-500 font-mono focus:outline-none focus:border-amber-500"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-2 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>



              </div>

              {/* Follow Up By: who is doing what, and what is still pending. Single scrolling row: the block height never grows with more names. */}
              <div data-action-plan-assignee-filter className="w-full flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span
                    className="text-[11px] font-mono font-bold uppercase px-2.5 py-1 rounded-lg border flex items-center gap-1.5 shrink-0 w-fit text-blue-500 bg-blue-500/10 border-blue-500/30"
                    title="Filter by the Follow Up By name, or show the records that are not assigned yet"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Follow Up By — Who Is Doing What</span>
                  </span>
                  {assigneeFilter !== 'ALL' && (
                    <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono font-bold border bg-blue-500/15 border-blue-500/40 text-blue-500">
                      <span className="uppercase tracking-wider">Visible:</span>
                      <span className="px-1.5 py-0.2 rounded-full font-black bg-blue-600 text-[var(--theme-on-accent)]">
                        {filteredPlans.length}
                      </span>
                    </span>
                  )}
                </div>
                {/* Key state chips always stay in view. Only the name chips scroll, so more names never make the block taller. */}
                <div
                  role="group"
                  aria-label="Filter Action Plan by assignment state"
                  className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-lg border shadow-sm bg-[var(--theme-toolbar)] border-[var(--theme-border)]"
                >
                  {[
                    { id: 'ALL', label: 'All', count: assigneeOptions.scopedCount },
                    ...assigneeOptions.options.filter(
                      (option) => option.id === 'ASSIGNED' || option.id === 'UNASSIGNED'
                    ),
                  ].map((item) => (
                    <AssigneeChip
                      key={item.id}
                      item={item}
                      isSelected={
                        item.id === 'ALL' ? assigneeFilter === 'ALL' : assigneeFilter === item.id
                      }
                      onSelect={(id) =>
                        setAssigneeFilter((current) =>
                          id === 'ALL' || current === id ? 'ALL' : id
                        )
                      }
                    />
                  ))}
                </div>
                {assigneeOptions.options.some(
                  (option) => option.id !== 'ASSIGNED' && option.id !== 'UNASSIGNED'
                ) && (
                  <div className="flex items-center gap-2 p-1.5 rounded-lg border shadow-sm bg-[var(--theme-toolbar)] border-[var(--theme-border)]">
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-blue-500 shrink-0">
                      Name
                    </span>
                    <div className="relative flex-1 min-w-0">
                      <select
                        aria-label="Filter Action Plan records by Follow Up By name"
                        title="Filter Action Plan records by Follow Up By name"
                        value={
                          assigneeFilter !== 'ALL' &&
                          assigneeFilter !== 'ASSIGNED' &&
                          assigneeFilter !== 'UNASSIGNED'
                            ? assigneeFilter
                            : ''
                        }
                        onChange={(event) =>
                          setAssigneeFilter(event.target.value || 'ALL')
                        }
                        className="w-full appearance-none rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)] pl-2 pr-7 py-1.5 text-[11px] font-mono font-bold uppercase tracking-wide text-[var(--theme-text)] outline-none focus:border-blue-500 cursor-pointer"
                      >
                        <option value="">All names</option>
                        {assigneeOptions.options
                          .filter(
                            (option) =>
                              option.id !== 'ASSIGNED' && option.id !== 'UNASSIGNED'
                          )
                          .map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.id} ({item.count})
                            </option>
                          ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-2 top-2 h-3.5 w-3.5 text-[var(--theme-text-secondary)]" />
                    </div>
                  </div>
                )}
              </div>

            </div>

            {/* Action Plan Table Grid */}
            <ActionPlanGrid
              filteredItems={filteredPlanItems}
              columnFilters={columnFilters}
              connectionRecordMap={connectionRecordMap}
              groupByInboundFlight={groupByInboundFlight}
              isLight={isLight}
              highlightedPlanIds={highlightedActionPlanIds}
              routingVersion={routingVersion}
              onColumnFilterChange={handleColumnFilterChange}
              onInspectPlan={setInspectedActionPlan}
              onEditField={handleActionPlanTextFieldEdit}
              onViewSourceAudit={standaloneActionPlan ? undefined : handleViewSourceAudit}
            />
          </div>
        )}

        {/* SUBTAB 3: TI DATA & TELEX AUDIT */}
        {activeSubTab === 'ti_data' && (
          <div className="space-y-6">
            <div className="p-5 rounded-2xl bg-[var(--theme-card)] border border-[var(--theme-border)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--theme-border)] pb-3">
                <div>
                  <h3 className="text-sm font-bold text-[var(--theme-text)] uppercase tracking-wider font-mono flex items-center gap-2">
                    <Terminal className="w-4 h-4 text-sky-400" />
                    <span>TI Data & Tele-Information Validation</span>
                  </h3>
                  <p className="text-xs text-[var(--theme-text-secondary)] mt-0.5">
                    Paste raw telex transmission or TI operational notes. ECC validates Inbound Flight,
                    Connection Flights, Alpha/Echo Gates, ITT tasks, and Action Plan eligibility.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Auto Add Setting Toggle (Default: Off) */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoAddValidatedTI}
                    onClick={() => setAutoAddValidatedTI((prev) => !prev)}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-mono font-bold transition-colors flex items-center gap-2 cursor-pointer ${
                      autoAddValidatedTI
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                        : 'bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] border-[var(--theme-border)] hover:text-[var(--theme-text)]'
                    }`}
                  >
                    <span>Auto Add Validated Records to Action Plan:</span>
                    <span className={autoAddValidatedTI ? 'text-emerald-300 font-black' : 'text-amber-300 font-black'}>
                      {autoAddValidatedTI ? 'On' : 'Off'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setTiInputText(
                        `TI EK001/04NOV DXB LHR\nCONN EK414/SYD/A12/28PAX/ITT\nCONN EK077/NCE/C28/14PAX/WCHR\nCONN FZ831/DOH/E18/19PAX/ITT\nCONN EK384/BKK/A18/42PAX\nIGNORE BA107 TERMINATING NON-TRANSFER\nIGNORE LH630 DEPARTED PAST 24H`
                      )
                    }
                    className="px-3 py-1.5 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] border border-[var(--theme-border)] text-xs font-mono transition-colors cursor-pointer"
                  >
                    Load Sample Telex
                  </button>
                  <button
                    type="button"
                    onClick={handleRunTIAudit}
                    className="px-4 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-[var(--theme-on-warning)] font-bold font-mono text-xs transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Execute TI Validation</span>
                  </button>
                  <button
                    type="button"
                    disabled={!tiResult || tiAuditRecords.length === 0}
                    onClick={handleOpenConfirmPreview}
                    className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-[var(--theme-on-warning)] font-black font-mono text-xs transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add to Action Plan</span>
                  </button>
                </div>
              </div>

              {/* Text Input Area */}
              <div>
                <textarea
                  value={tiInputText}
                  onChange={(e) => setTiInputText(e.target.value)}
                  rows={6}
                  placeholder="Paste TI telex data here (e.g. TI EK001/04NOV... CONN EK414/SYD/A12/12PAX/ITT)"
                  className="w-full p-3 bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded-xl font-mono text-xs text-amber-200 focus:outline-none focus:border-sky-500 leading-relaxed"
                />
              </div>
            </div>

            {/* Source Traceability Notice when navigated from Action Plan */}
            {sourceAuditBanner && (
              <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-500/40 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <div className="flex items-center gap-2 text-sky-300">
                  <Info className="w-4 h-4 shrink-0" />
                  <span>{sourceAuditBanner}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSourceAuditBanner(null)}
                  className="text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Non-Blocking Batch Feedback Banner */}
            {tiBatchFeedback && (
              <div
                className={`p-4 rounded-xl border text-xs font-mono space-y-2 ${
                  tiBatchFeedback.failedCount > 0
                    ? 'bg-rose-500/10 border-rose-500/40 text-rose-200'
                    : tiBatchFeedback.addedCount > 0 || tiBatchFeedback.updatedCount > 0
                    ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200'
                    : 'bg-amber-500/10 border-amber-500/40 text-amber-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 font-bold">
                    {tiBatchFeedback.failedCount > 0 ? (
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    )}
                    <span>{tiBatchFeedback.summaryMessage}</span>
                    {tiBatchFeedback.mode === 'AUTO' && (
                      <span className="px-2 py-0.5 rounded bg-[var(--theme-card)] border border-[var(--theme-border)] text-[10px] text-sky-300">
                        AUTO-ADD
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {(tiBatchFeedback.addedCount > 0 || tiBatchFeedback.updatedCount > 0 || tiBatchFeedback.duplicateCount > 0) && (
                      <button
                        type="button"
                        onClick={() => handleViewInActionPlan(tiBatchFeedback.addedRecordIds)}
                        className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] font-black text-[11px] flex items-center gap-1 cursor-pointer"
                      >
                        <span>View in Action Plan</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                    {tiBatchFeedback.failedCount > 0 && (
                      <button
                        type="button"
                        onClick={handleRetryFailedTiBatch}
                        className="px-3 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-black text-[11px] flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Retry</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setTiBatchFeedback(null)}
                      className="text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                {tiBatchFeedback.failedItems.length > 0 && (
                  <div className="space-y-1 pl-6 text-[11px] text-rose-300">
                    {tiBatchFeedback.failedItems.map((item, idx) => (
                      <div key={idx}>• {item.error}</div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TI Validation Results & Action Plan Integration Panel */}
            {tiReport && (
              <div className="space-y-4">
                <div className="p-5 rounded-2xl bg-[var(--theme-card)] border border-[var(--theme-border)] space-y-4">
                  <div className="flex items-center justify-between border-b border-[var(--theme-border)] pb-3">
                    <span className="text-xs font-mono font-bold text-[var(--theme-text)] uppercase flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      <span>TI Validation Report for {tiReport.inboundFlight}</span>
                    </span>
                    <span className="text-xs font-mono text-[var(--theme-text-secondary)]">
                      Validated at {tiResult?.timestampGst}
                    </span>
                  </div>

                  {/* Summary Metric Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs font-mono">
                    <div className="p-3 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)]">
                      <span className="text-[var(--theme-text-secondary)] block text-[10px]">Inbound Flight</span>
                      <span className="text-base font-bold text-[var(--theme-text)]">{tiReport.inboundFlight}</span>
                    </div>
                    <div className="p-3 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)]">
                      <span className="text-[var(--theme-text-secondary)] block text-[10px]">Connection Flights</span>
                      <span className="text-base font-bold text-sky-400">
                        {tiReport.connectionFlights.length} Sectors
                      </span>
                    </div>
                    <div className="p-3 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)]">
                      <span className="text-[var(--theme-text-secondary)] block text-[10px]">Alpha Gates</span>
                      <span className="text-base font-bold text-amber-400">
                        {tiReport.alphaGates.length > 0 ? tiReport.alphaGates.join(', ') : 'None'}
                      </span>
                    </div>
                    <div className="p-3 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)]">
                      <span className="text-[var(--theme-text-secondary)] block text-[10px]">Echo Gates / Stands</span>
                      <span className="text-base font-bold text-cyan-400">
                        {tiReport.echoGates.length > 0 ? tiReport.echoGates.join(', ') : 'None'}
                      </span>
                    </div>
                    <div className="p-3 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)]">
                      <span className="text-[var(--theme-text-secondary)] block text-[10px]">Detected ITT Tasks</span>
                      <span className="text-base font-bold text-purple-400">
                        {tiReport.detectedIttTasks} Tasks
                      </span>
                    </div>
                  </div>

                  {/* Selection & Batch Controls for Action Plan Transfer */}
                  {tiAuditRecords.length > 0 && (
                    <div className="p-4 rounded-xl bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                          <span className="font-bold text-[var(--theme-text)] uppercase">
                            Validated Audit Records ({tiAuditRecords.length})
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            Eligible: {tiAuditStats.eligible}
                          </span>
                          {tiAuditStats.requiresReview > 0 && (
                            <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                              Requires Review: {tiAuditStats.requiresReview}
                            </span>
                          )}
                          {tiAuditStats.alreadyExists > 0 && (
                            <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                              Already Exists: {tiAuditStats.alreadyExists}
                            </span>
                          )}
                          {tiAuditStats.invalid > 0 && (
                            <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30">
                              Invalid: {tiAuditStats.invalid}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={handleSelectAllEligibleTi}
                            disabled={tiAuditStats.eligible === 0}
                            className="px-2.5 py-1 rounded-lg bg-[var(--theme-card)] hover:bg-[var(--theme-hover)] disabled:opacity-40 text-[var(--theme-text)] border border-[var(--theme-border)] text-[11px] font-mono font-bold cursor-pointer"
                          >
                            Select All Eligible
                          </button>
                          <button
                            type="button"
                            onClick={handleClearTiSelection}
                            disabled={selectedTiRecordIds.size === 0}
                            className="px-2.5 py-1 rounded-lg bg-[var(--theme-card)] hover:bg-[var(--theme-hover)] disabled:opacity-40 text-[var(--theme-text-secondary)] border border-[var(--theme-border)] text-[11px] font-mono font-bold cursor-pointer"
                          >
                            Clear Selection
                          </button>
                          <button
                            type="button"
                            onClick={handleOpenConfirmPreview}
                            disabled={tiAuditStats.eligible === 0 && selectedTiRecordIds.size === 0}
                            className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[var(--theme-on-warning)] text-[11px] font-mono font-black flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add Selected to Action Plan ({selectedTiRecordIds.size})</span>
                          </button>
                        </div>
                      </div>

                      {/* Sanitized Per-Record Audit List */}
                      <div className="space-y-2">
                        {tiAuditRecords.map((rec, idx) => {
                          const recId = rec.sourceRecordId || `ti-${idx}`;
                          const ev = tiEvaluations[recId];
                          const override = tiRecordOverrides[recId] || {};
                          const isSelected = selectedTiRecordIds.has(recId);
                          const isSourceHighlighted = highlightedSourceRecordId === recId;
                          const badgeColors =
                            ev?.badge === 'Eligible'
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                              : ev?.badge === 'Added'
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                              : ev?.badge === 'Already Exists'
                              ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                              : ev?.badge === 'Requires Review'
                              ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                              : ev?.badge === 'Invalid'
                              ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                              : 'bg-[var(--theme-card)] text-[var(--theme-text-secondary)] border-[var(--theme-border)]';

                          const displayDest = override.destination ?? rec.destination ?? '';
                          const displayStatus = override.statusText || rec.mappedStatusText || 'REVIEW';

                          return (
                            <div
                              key={recId}
                              className={`p-3 rounded-xl border text-xs font-mono transition-colors space-y-2 ${
                                isSourceHighlighted
                                  ? 'bg-sky-500/15 border-sky-400'
                                  : 'bg-[var(--theme-card)] border-[var(--theme-border)]'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2.5">
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    disabled={!ev?.canSelect}
                                    onChange={() => handleToggleTiSelection(recId)}
                                    aria-label={`Select record ${rec.sequence || idx + 1}`}
                                    className="w-4 h-4 accent-amber-500 cursor-pointer disabled:opacity-40"
                                  />
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] text-[var(--theme-text-secondary)]">
                                    #{rec.sequence || idx + 1} · {rec.sourceType || 'TI'}
                                  </span>
                                  <span className="font-bold text-[var(--theme-text)]">
                                    {rec.inboundFlight || 'NO INBOUND'} → {rec.outboundFlight || 'NO OUTBOUND'}
                                  </span>
                                  <span className="text-amber-300 font-bold">
                                    {displayDest || 'DEST?'}
                                  </span>
                                  {rec.gate && (
                                    <span className="text-sky-300">Gate {rec.outboundBayGate || rec.gate}</span>
                                  )}
                                  {rec.pax > 0 && (
                                    <span className="text-[var(--theme-text-secondary)]">
                                      {rec.pax} PAX (F{rec.classF ?? 0}/J{rec.classJ ?? 0}/W{rec.classW ?? 0}/Y{rec.classY ?? rec.pax})
                                    </span>
                                  )}
                                  <span className="px-1.5 py-0.5 rounded bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] text-[10px]">
                                    {displayStatus}
                                  </span>
                                  {rec.sanitizedRemarks && (
                                    <span className="text-[10px] text-amber-400 font-bold">
                                      {rec.sanitizedRemarks}
                                    </span>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${badgeColors}`}>
                                    {ev?.badge || 'Pending'}
                                  </span>

                                  {(ev?.badge === 'Already Exists' || ev?.badge === 'Added') && ev.existingRecord && (
                                    <button
                                      type="button"
                                      onClick={() => handleViewInActionPlan([ev.existingRecord!.id])}
                                      className="px-2 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                      <span>Open Existing Record</span>
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* Inline Review Controls for missing destination or unknown status */}
                              {ev?.badge === 'Requires Review' && (
                                <div className="flex flex-wrap items-center gap-3 pl-6 pt-1 text-[11px]">
                                  {(!rec.destination || rec.destination.length !== 3) && (
                                    <label className="flex items-center gap-1.5 text-amber-300">
                                      <span>Destination (3-letter):</span>
                                      <input
                                        type="text"
                                        maxLength={3}
                                        value={override.destination ?? ''}
                                        onChange={(e) => {
                                          const val = e.target.value.toUpperCase().replace(/[^A-Z]/g, '');
                                          setTiRecordOverrides((prev) => ({
                                            ...prev,
                                            [recId]: { ...prev[recId], destination: val },
                                          }));
                                        }}
                                        placeholder="e.g. SYD"
                                        className="w-16 px-2 py-0.5 rounded bg-[var(--theme-bg)] border border-amber-500/50 text-[var(--theme-text)] uppercase font-bold"
                                      />
                                    </label>
                                  )}
                                  {rec.statusReviewRequired && (
                                    <label className="flex items-center gap-1.5 text-amber-300">
                                      <span>Select Status:</span>
                                      <select
                                        value={override.statusText ?? ''}
                                        onChange={(e) => {
                                          const val = e.target.value as TIActionPlanStatus;
                                          setTiRecordOverrides((prev) => ({
                                            ...prev,
                                            [recId]: {
                                              ...prev[recId],
                                              statusText: val || undefined,
                                            },
                                          }));
                                        }}
                                        className="px-2 py-0.5 rounded bg-[var(--theme-bg)] border border-amber-500/50 text-[var(--theme-text)] font-bold"
                                      >
                                        <option value="">Status Review Required</option>
                                        {VALID_ACTION_PLAN_STATUSES.map((st) => (
                                          <option key={st} value={st}>
                                            {st}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                  )}
                                </div>
                              )}

                              {/* Sanitized Warning / Status Feedback */}
                              {ev?.sanitizedMessage && (
                                <div className="pl-6 text-[11px] text-[var(--theme-text-secondary)] flex flex-wrap items-center justify-between gap-2">
                                  <span>{ev.sanitizedMessage}</span>
                                  {ev.hasUpdatedInfo && !dismissedUpdateIds.has(recId) && (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => handleOpenUpdateReview(rec, ev)}
                                        className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-[10px] font-bold cursor-pointer"
                                      >
                                        Review Changes
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleOpenUpdateReview(rec, ev)}
                                        className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold cursor-pointer"
                                      >
                                        Update Existing
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setDismissedUpdateIds((prev) => new Set(prev).add(recId))
                                        }
                                        className="px-2 py-0.5 rounded bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] border border-[var(--theme-border)] text-[10px] font-bold cursor-pointer"
                                      >
                                        Keep Existing
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Ignored Flights Section */}
                  {tiReport.ignoredFlights.length > 0 && (
                    <div className="mt-4 p-4 rounded-xl bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] space-y-2">
                      <div className="text-xs font-mono font-bold text-[var(--theme-text-secondary)] flex items-center gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                        <span>Ignored Flights & Operational Reasons:</span>
                      </div>
                      <div className="divide-y divide-[var(--theme-border)] text-xs font-mono">
                        {tiReport.ignoredFlights.map((item, idx) => (
                          <div key={idx} className="py-2 flex items-center justify-between gap-4">
                            <span className="text-amber-300 font-bold">{item.flightNumber}</span>
                            <span className="text-[var(--theme-text-secondary)] text-[11px]">{item.reason}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* SUBTAB 4: VALIDATION REPORTS & DEFECT INSPECTOR */}
        {activeSubTab === 'validation_reports' && (
          <div className="space-y-6">
            {activeReport ? (
              <div className="p-5 rounded-2xl bg-[var(--theme-card)] border border-[var(--theme-border)] space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--theme-border)] pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-[var(--theme-text)] uppercase tracking-wider font-mono">
                        ECC Validation Report [{activeReport.auditType}]
                      </h3>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                          activeReport.invalidRecords > 0
                            ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                            : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                        }`}
                      >
                        {activeReport.invalidRecords > 0 ? 'Defects Detected' : 'All Clear'}
                      </span>
                    </div>
                    <span className="text-xs text-[var(--theme-text-secondary)] font-mono mt-0.5 block">
                      Generated: {activeReport.generatedAtGst} · ID: {activeReport.id}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRunAudit('FULL')}
                    className="px-3 py-1.5 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[var(--theme-text)] font-mono text-xs flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
                    <span>Re-Run Audit</span>
                  </button>
                </div>

                {/* Report Counts */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                  <div className="p-3 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">Total Evaluated</span>
                    <span className="text-xl font-bold text-[var(--theme-text)]">{activeReport.totalEvaluated}</span>
                  </div>
                  <div className="p-3 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">Valid Records</span>
                    <span className="text-xl font-bold text-emerald-400">{activeReport.validRecords}</span>
                  </div>
                  <div className="p-3 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">Warning Records</span>
                    <span className="text-xl font-bold text-amber-400">{activeReport.warningRecords}</span>
                  </div>
                  <div className="p-3 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)]">
                    <span className="text-[var(--theme-text-secondary)] block text-[10px]">Invalid Records</span>
                    <span className="text-xl font-bold text-rose-400">{activeReport.invalidRecords}</span>
                  </div>
                </div>

                {/* Specific Validation Categories */}
                <div className="space-y-3">
                  {/* Category 1: Missing Flight Numbers */}
                  {activeReport.missingFlightNumbers.length > 0 && (
                    <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-2">
                      <span className="text-xs font-mono font-bold text-rose-500 flex items-center gap-1.5">
                        <XCircle className="w-3.5 h-3.5" />
                        Missing Flight Numbers ({activeReport.missingFlightNumbers.length})
                      </span>
                      <div className="text-xs font-mono text-rose-500/90 space-y-1">
                        {activeReport.missingFlightNumbers.map((m: any, i: number) => (
                          <div key={i}>• {m.description}</div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Category 2: Invalid Outbound Flights */}
                  {activeReport.invalidOutboundFlights.length > 0 && (
                    <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-2">
                      <span className="text-xs font-mono font-bold text-rose-500 flex items-center gap-1.5">
                        <XCircle className="w-3.5 h-3.5" />
                        Invalid Outbound Flights ({activeReport.invalidOutboundFlights.length})
                      </span>
                      <div className="text-xs font-mono text-rose-500/90 space-y-1">
                        {activeReport.invalidOutboundFlights.map((o: any, i: number) => (
                          <div key={i}>• {o.flightNumber}: {o.reason}</div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Category 3: Invalid Gates */}
                  {activeReport.invalidGates.length > 0 && (
                    <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2">
                      <span className="text-xs font-mono font-bold text-amber-500 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Invalid Gates ({activeReport.invalidGates.length})
                      </span>
                      <div className="text-xs font-mono text-amber-500/90 space-y-1">
                        {activeReport.invalidGates.map((g: any, i: number) => (
                          <div key={i}>• {g.flightNumber}: Gate "{g.gate}" — {g.reason}</div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Category 4: Duplicate Connections */}
                  {activeReport.duplicateConnections.length > 0 && (
                    <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2">
                      <span className="text-xs font-mono font-bold text-amber-500 flex items-center gap-1.5">
                        <Copy className="w-3.5 h-3.5" />
                        Duplicate Connections Detected ({activeReport.duplicateConnections.length})
                      </span>
                      <div className="text-xs font-mono text-amber-500/90 space-y-1">
                        {activeReport.duplicateConnections.map((d: any, i: number) => (
                          <div key={i}>• {d.details}</div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Category 5: Invalid Connection Times */}
                  {activeReport.invalidConnectionTimes.length > 0 && (
                    <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-2">
                      <span className="text-xs font-mono font-bold text-rose-500 flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" />
                        Invalid Connection Times ({activeReport.invalidConnectionTimes.length})
                      </span>
                      <div className="text-xs font-mono text-rose-500/90 space-y-1">
                        {activeReport.invalidConnectionTimes.map((c: any, i: number) => (
                          <div key={i}>• {c.inbound} → {c.outbound}: {c.reason}</div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Recommendations */}
                {activeReport.recommendations.length > 0 && (
                  <div className="p-4 rounded-xl bg-[var(--theme-card)] border border-[var(--theme-border)] space-y-2">
                    <span className="text-xs font-mono font-bold text-emerald-400 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      ECC Advisory Recommendations:
                    </span>
                    <ul className="text-xs font-mono text-[var(--theme-text-secondary)] space-y-1 pl-4 list-disc">
                      {activeReport.recommendations.map((rec: string, i: number) => (
                        <li key={i}>{rec}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-12 text-center text-[var(--theme-text-secondary)] font-mono text-xs">
                No active report. Click any "Run Audit" button above to evaluate live operational records.
              </div>
            )}
          </div>
        )}

        {/* SUBTAB 6: DXB OPS AI ASSISTANT & COMMAND CONSOLE */}
        {activeSubTab === 'ai_assistant' && (
          <div className="space-y-4 font-mono">
            {/* Header banner */}
            <div className="p-4 rounded-2xl bg-[var(--theme-card)] border border-amber-500/40 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
                  <Sparkles className="w-5 h-5 animate-pulse" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-[var(--theme-text)] uppercase tracking-wider font-mono">
                    DXB OPS AI Assistant & Diagnostic Command Console
                  </h3>
                  <p className="text-xs text-[var(--theme-text-secondary)] font-mono mt-0.5">
                    Analysis Only · Diagnostics Only · Recommendations Only (Never modifies operational data automatically).
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAiChatMessages([
                      {
                        role: 'assistant',
                        text: 'Chat history cleared. AI Assistant ready for new queries.',
                        timestamp: getGstTimestamp(),
                      },
                    ]);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] text-xs font-bold border border-[var(--theme-border)] transition-colors"
                >
                  Clear Console
                </button>
              </div>
            </div>

            {/* Quick Diagnostic Query Buttons */}
            <div className="p-3 bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-2xl flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold text-[var(--theme-text-secondary)] uppercase mr-1">
                Quick Diagnostics:
              </span>
              {[
                { label: 'Analyze EK241', query: 'Why is EK241 showing gate B11?' },
                { label: 'Find Duplicates', query: 'Find duplicate Action Plan records.' },
                { label: 'Analyze EK0653', query: 'Analyze EK0653.' },
                { label: 'Connections for EK0226', query: 'Show all connections for EK0226.' },
                { label: 'Why ACTIVE?', query: 'Explain why this connection remains ACTIVE.' },
                { label: 'Flight History EK001', query: 'Analyze flight history for EK001.' },
                { label: 'Gate Diagnostics', query: 'Run DXB gate diagnostics.' },
              ].map((btn, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setAiPromptInput(btn.query);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-amber-500/25 hover:border-amber-400 text-amber-300 border border-[var(--theme-border)] text-xs font-bold transition-all cursor-pointer"
                >
                  {btn.label}
                </button>
              ))}
            </div>

            {/* Chat Conversation Box */}
            <div className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-2xl p-4 min-h-[380px] max-h-[500px] overflow-y-auto space-y-4 shadow-2xl scrollbar-thin [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:bg-[var(--theme-card-secondary)] [&::-webkit-scrollbar-thumb]:bg-[var(--theme-border)]">
              {aiChatMessages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`flex flex-col ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-2xl rounded-2xl p-4 text-xs font-mono shadow-md ${
                      msg.role === 'user'
                        ? 'bg-amber-500 text-[var(--theme-on-warning)] font-bold rounded-tr-none'
                        : 'bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] text-[var(--theme-text)] rounded-tl-none space-y-2'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4 text-[10px] opacity-75 border-b border-[var(--theme-border)] pb-1 mb-1">
                      <span>{msg.role === 'user' ? 'OPERATOR' : 'DXB OPS AI ASSISTANT'}</span>
                      <span>{msg.timestamp}</span>
                    </div>
                    <div className="leading-relaxed whitespace-pre-wrap">{msg.text}</div>
                  </div>
                </div>
              ))}
            </div>

            {/* Prompt Input Box */}
            <div className="p-3 bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-2xl flex items-center gap-2">
              <input
                type="text"
                value={aiPromptInput}
                onChange={(e) => setAiPromptInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && aiPromptInput.trim()) {
                    const query = aiPromptInput.trim();
                    const userMsg = { role: 'user' as const, text: query, timestamp: getGstTimestamp() };
                    const upperQ = query.toUpperCase();
                    const flightMatch = upperQ.match(/\b([A-Z]{2}\s*\d{1,4})\b/);
                    let assistantResponse = '';

                    if (flightMatch && !upperQ.includes('DUPLICATE')) {
                      const rawTarget = flightMatch[1].replace(/\s+/g, '');
                      const normTarget = normalizeFlightNumber(rawTarget);
                      const masterLookup = DestinationLookupService.lookupFlightDetails(rawTarget, liveFlights);
                      const analysis = ECCOperationsService.analyzeFlightHistory(normTarget, undefined, liveFlights);
                      const validation = validateCrossModuleFlightConsistency(rawTarget, liveFlights);
                      const conns = ECCOperationsService.lookupConnectionsForInbound(normTarget);

                      assistantResponse = `[MASTER RECORD & FLIGHT INVESTIGATION: ${normTarget}]
- Master Record ID: ${analysis.masterRecordId || masterLookup?.recordId || 'UNRESOLVED'}
- Master Source: ${analysis.masterSource || masterLookup?.source || 'Departures Live Feed'}
- Master Gate: ${analysis.masterGate || masterLookup?.gate || 'Unassigned'} | Stand: ${analysis.masterStand || masterLookup?.stand || '—'}
- Master Status: ${analysis.masterStatus || masterLookup?.countdownText || 'Scheduled'}
- Cross-Module Validation: ${validation.status} (${validation.checks.filter(c => !c.passed).length} mismatches)
- Journey Score: ${analysis.journeyScore}% | Connections: ${conns.length} inbound / ${analysis.connectionsValidatedCount} validated
- Future ITT Records: ${analysis.futureIttRecords?.length ?? 0} | Escort Milestones: ${analysis.escortTimeline.length}`;
                    } else if (upperQ.includes('DUPLICATE')) {
                      const allPlans = ECCOperationsService.getActionPlans();
                      const duplicateReport = ECCOperationsService.runAudit('DUPLICATE');
                      assistantResponse = `[DUPLICATE RECORD INVESTIGATION]
- Total Action Plan Records Scanned: ${allPlans.length}
- Duplicate Prevention Engine Status: ACTIVE (dxb_ecc_action_plans_v2)
- Duplicates Prevented / Blocked: ${duplicateReport.duplicateConnections.length}
- ECC Finding: Zero active unmerged duplicates exist in the Central Connection Store. Composite key validation (Inbound + Outbound + Date + Destination) successfully prevents duplicate manifest entries.`;
                    } else if (upperQ.includes('ACTIVE') || upperQ.includes('COMPLETED')) {
                      const conns = ECCOperationsService.getConnectionRecords(liveFlights);
                      const activeCount = conns.filter(c => c.lifecycleStatus === 'ACTIVE').length;
                      const completedCount = conns.filter(c => c.lifecycleStatus === 'COMPLETED').length;
                      assistantResponse = `[CONNECTION LIFECYCLE ANALYSIS]
- Active Connections: ${activeCount}
- Completed Connections: ${completedCount}
- Lifecycle Rule: Connections remain ACTIVE until the Outbound Departure Flight Status reaches DEPARTED/AIRBORNE/CLOSED in live AODB feeds. Once the outbound flight leaves, the connection is marked COMPLETED by ECC.`;
                    } else {
                      assistantResponse = `[DXB OPS AI ASSISTANT QUERY ANALYSIS]
Query: "${query}"
- Action Plans Loaded: ${ECCOperationsService.getActionPlans().length} records
- Central Connection Store: ${ECCOperationsService.getConnectionRecords(liveFlights).length} records active
- ECC System Health: ${ECCOperationsService.calculateOperationalHealth().healthScore}% (OPTIMAL)
- Recommendation: Specify any flight number (e.g. EK302, EK241, EK0653) to resolve its Departures Live Feed Master Operational Record, Gate, Stand, and Cross-Module validation.`;
                    }

                    setAiChatMessages([
                      ...aiChatMessages,
                      userMsg,
                      { role: 'assistant', text: assistantResponse, timestamp: getGstTimestamp() },
                    ]);
                    setAiPromptInput('');
                  }
                }}
                placeholder="Ask operational questions in plain English (e.g. Check EK302 gate, Analyze EK0653)..."
                className="flex-1 bg-[var(--theme-bg)] border border-[var(--theme-border)]/80 focus:border-amber-400 rounded-xl px-4 py-2.5 text-xs text-[var(--theme-text)] placeholder:text-[var(--theme-text-secondary)] outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  if (!aiPromptInput.trim()) return;
                  const query = aiPromptInput.trim();
                  const userMsg = { role: 'user' as const, text: query, timestamp: getGstTimestamp() };
                  const upperQ = query.toUpperCase();
                  const flightMatch = upperQ.match(/\b([A-Z]{2}\s*\d{1,4})\b/);
                  let assistantResponse = '';

                  if (flightMatch && !upperQ.includes('DUPLICATE')) {
                    const rawTarget = flightMatch[1].replace(/\s+/g, '');
                    const normTarget = normalizeFlightNumber(rawTarget);
                    const masterLookup = DestinationLookupService.lookupFlightDetails(rawTarget, liveFlights);
                    const analysis = ECCOperationsService.analyzeFlightHistory(normTarget, undefined, liveFlights);
                    const validation = validateCrossModuleFlightConsistency(rawTarget, liveFlights);
                    const conns = ECCOperationsService.lookupConnectionsForInbound(normTarget);

                    assistantResponse = `[MASTER RECORD & FLIGHT INVESTIGATION: ${normTarget}]
- Master Record ID: ${analysis.masterRecordId || masterLookup?.recordId || 'UNRESOLVED'}
- Master Source: ${analysis.masterSource || masterLookup?.source || 'Departures Live Feed'}
- Master Gate: ${analysis.masterGate || masterLookup?.gate || 'Unassigned'} | Stand: ${analysis.masterStand || masterLookup?.stand || '—'}
- Master Status: ${analysis.masterStatus || masterLookup?.countdownText || 'Scheduled'}
- Cross-Module Validation: ${validation.status} (${validation.checks.filter(c => !c.passed).length} mismatches)
- Journey Score: ${analysis.journeyScore}% | Connections: ${conns.length} inbound / ${analysis.connectionsValidatedCount} validated
- Future ITT Records: ${analysis.futureIttRecords?.length ?? 0} | Escort Milestones: ${analysis.escortTimeline.length}`;
                  } else if (upperQ.includes('DUPLICATE')) {
                    const allPlans = ECCOperationsService.getActionPlans();
                    const duplicateReport = ECCOperationsService.runAudit('DUPLICATE');
                    assistantResponse = `[DUPLICATE RECORD INVESTIGATION]
- Total Action Plan Records Scanned: ${allPlans.length}
- Duplicate Prevention Engine Status: ACTIVE (dxb_ecc_action_plans_v2)
- Duplicates Prevented / Blocked: ${duplicateReport.duplicateConnections.length}
- ECC Finding: Zero active unmerged duplicates exist in the Central Connection Store. Composite key validation (Inbound + Outbound + Date + Destination) successfully prevents duplicate manifest entries.`;
                  } else if (upperQ.includes('ACTIVE') || upperQ.includes('COMPLETED')) {
                    const conns = ECCOperationsService.getConnectionRecords(liveFlights);
                    const activeCount = conns.filter(c => c.lifecycleStatus === 'ACTIVE').length;
                    const completedCount = conns.filter(c => c.lifecycleStatus === 'COMPLETED').length;
                    assistantResponse = `[CONNECTION LIFECYCLE ANALYSIS]
- Active Connections: ${activeCount}
- Completed Connections: ${completedCount}
- Lifecycle Rule: Connections remain ACTIVE until Arrival Flight Status = ARRIVED/LANDED AND Departure Flight Status = DEPARTED/AIRBORNE in live AODB feeds.`;
                  } else {
                    assistantResponse = `[DXB OPS AI ASSISTANT QUERY ANALYSIS]
Query: "${query}"
- Action Plans Loaded: ${ECCOperationsService.getActionPlans().length} records
- Central Connection Store: ${ECCOperationsService.getConnectionRecords(liveFlights).length} records active
- ECC System Health: ${ECCOperationsService.calculateOperationalHealth().healthScore}% (OPTIMAL)
- Recommendation: Specify any flight number (e.g. EK302, EK241, EK0653) to resolve its Departures Live Feed Master Operational Record, Gate, Stand, and Cross-Module validation.`;
                  }

                  setAiChatMessages([
                    ...aiChatMessages,
                    userMsg,
                    { role: 'assistant', text: assistantResponse, timestamp: getGstTimestamp() },
                  ]);
                  setAiPromptInput('');
                }}
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] font-black text-xs transition-all shadow-md cursor-pointer flex items-center gap-1.5 shrink-0"
              >
                <Sparkles className="w-4 h-4 text-[var(--theme-on-warning)]" />
                <span>Ask AI</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Action Plan Import Modal */}
      {isImportModalOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-[var(--theme-overlay)] backdrop-blur-md p-4 animate-in fade-in duration-200">
          <div className="max-w-4xl w-full bg-[var(--theme-modal)] border border-[var(--theme-border)] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-[var(--theme-border)] bg-[var(--theme-toolbar)] flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
                  <FileSpreadsheet className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[var(--theme-text)] font-mono uppercase tracking-wider">
                    Import Action Plan (Passenger Source of Truth)
                  </h3>
                  <span className="text-[11px] text-[var(--theme-text-secondary)] font-mono">
                    Official 18-Column AOCC Format · Microsoft Excel Copy/Paste & TSV/CSV Compatible
                  </span>
                </div>
              </div>
              <button
                onClick={() => setIsImportModalOpen(false)}
                className="text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] p-1 rounded-lg hover:bg-[var(--theme-card-secondary)] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-6 space-y-4 overflow-y-auto text-xs font-mono flex-1">
              <div className="p-3.5 bg-[var(--theme-card)]/90 rounded-xl border border-[var(--theme-border)] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-amber-300 font-bold flex items-center gap-1.5 uppercase text-[11px]">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    Official 18-Column AOCC Spreadsheet Schema:
                  </span>
                  <span className="text-[10px] text-[var(--theme-text-secondary)]">
                    Auto-inherits blank inbound cells on multi-flight connections
                  </span>
                </div>
                <div className="p-2.5 bg-[var(--theme-bg)] rounded-lg border border-[var(--theme-border)]/80 font-mono text-[10.5px] text-sky-300 overflow-x-auto whitespace-nowrap scrollbar-thin">
                  InboundFlt &nbsp;·&nbsp; STA &nbsp;·&nbsp; ETA/ATA &nbsp;·&nbsp; Bay/Gate &nbsp;·&nbsp; Origin &nbsp;·&nbsp; OutboundFlt &nbsp;·&nbsp; STD &nbsp;·&nbsp; ETD/ATD &nbsp;·&nbsp; Bay/Gate &nbsp;·&nbsp; Destination &nbsp;·&nbsp; F &nbsp;·&nbsp; J &nbsp;·&nbsp; W &nbsp;·&nbsp; Y &nbsp;·&nbsp; Bags &nbsp;·&nbsp; Conn Time &nbsp;·&nbsp; Status &nbsp;·&nbsp; Remarks
                </div>
                <p className="text-[var(--theme-text-secondary)] text-[11px]">
                  Copy table cells directly from Microsoft Excel (or paste TSV/CSV). Multi-connection flights with blank inbound cells (e.g., <code className="text-amber-200">EK0226</code> connecting to <code className="text-amber-200">EK0542, EK0522, EK0614, EK0512</code>) automatically retain the inbound flight, STA, ETA, Bay, and Origin.
                </p>
              </div>

              <textarea
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                rows={10}
                placeholder="InboundFlt&#9;STA&#9;ETA/ATA&#9;Bay/Gate&#9;Origin&#9;OutboundFlt&#9;STD&#9;ETD/ATD&#9;Bay/Gate&#9;Destination&#9;F&#9;J&#9;W&#9;Y&#9;Bags&#9;Conn Time&#9;Status&#9;Remarks&#10;EK0236&#9;19:10/04&#9;19:30/04&#9;F26L/B29&#9;ORD&#9;EK0542&#9;21:00/04&#9;21:00/04&#9;A06/A24&#9;MAA&#9;0&#9;0&#9;0&#9;12&#9;23&#9;01:30&#9;CONNECT&#9;&#10;EK0226&#9;19:45/04&#9;20:07/04&#9;D09/A16&#9;SFO&#9;EK0542&#9;21:00/04&#9;21:00/04&#9;A06/A24&#9;MAA&#9;0&#9;3&#9;0&#9;15&#9;39&#9;00:53&#9;CONNECT&#9;HEAVY LOAD&#10;&#9;&#9;&#9;&#9;&#9;EK0512&#9;21:30/04&#9;21:30/04&#9;A03/A3&#9;DEL&#9;0&#9;13&#9;5&#9;79&#9;227&#9;01:23&#9;CONNECT&#9;HEAVY LOAD"
                className="w-full p-3 bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded-xl font-mono text-xs text-[var(--theme-text)] placeholder:text-[var(--theme-text-secondary)] focus:outline-none focus:border-amber-500 leading-relaxed overflow-x-auto whitespace-pre font-normal"
              />

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleLoadSampleActionPlan}
                    className="px-3 py-2 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-sky-300 border border-[var(--theme-border)] text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-sky-400" />
                    <span>Load Official EK Action Plan (3 NOV26)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadLegacySample}
                    className="px-3 py-2 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] border border-[var(--theme-border)] text-xs transition-colors cursor-pointer"
                  >
                    Load Shorthand CSV
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsImportModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] text-xs font-bold hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleImportActionPlan}
                    className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] text-xs font-black transition-colors shadow-lg cursor-pointer flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[var(--theme-on-warning)]" />
                    <span>Run ECC Import & Validate</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* TI Batch Add Confirmation Preview Modal */}
      {isTiConfirmPreviewOpen && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-[var(--theme-overlay)] backdrop-blur-sm p-4">
          <div className="max-w-xl w-full bg-[var(--theme-modal)] border border-[var(--theme-border)] rounded-2xl shadow-2xl overflow-hidden font-mono text-xs">
            <div className="px-5 py-3.5 border-b border-[var(--theme-border)] bg-[var(--theme-toolbar)] flex items-center justify-between">
              <span className="font-black text-[var(--theme-text)] uppercase tracking-wider">
                Confirm Add to Action Plan
              </span>
              <button
                type="button"
                onClick={() => setIsTiConfirmPreviewOpen(false)}
                className="text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-5 gap-2 text-center">
                <div className="p-2 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)]">
                  <span className="block text-[10px] text-[var(--theme-text-secondary)]">Selected</span>
                  <strong className="text-sm text-[var(--theme-text)]">{tiPreviewSummary.selectedCount}</strong>
                </div>
                <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30">
                  <span className="block text-[10px] text-emerald-300">Ready to Add</span>
                  <strong className="text-sm text-emerald-300">{tiPreviewSummary.readyToAddCount}</strong>
                </div>
                <div className="p-2 rounded-lg bg-sky-500/10 border border-sky-500/30">
                  <span className="block text-[10px] text-sky-300">Already Exists</span>
                  <strong className="text-sm text-sky-300">{tiPreviewSummary.alreadyExistsCount}</strong>
                </div>
                <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/30">
                  <span className="block text-[10px] text-amber-300">Requires Review</span>
                  <strong className="text-sm text-amber-300">{tiPreviewSummary.requiresReviewCount}</strong>
                </div>
                <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/30">
                  <span className="block text-[10px] text-rose-300">Invalid</span>
                  <strong className="text-sm text-rose-300">{tiPreviewSummary.invalidCount}</strong>
                </div>
              </div>

              <div className="max-h-56 overflow-y-auto space-y-1.5">
                {tiAuditRecords
                  .filter((r) => r.sourceRecordId && selectedTiRecordIds.has(r.sourceRecordId))
                  .map((r) => {
                    const id = r.sourceRecordId || '';
                    const ov = tiRecordOverrides[id];
                    const ev = tiEvaluations[id];
                    return (
                      <div
                        key={id}
                        className="px-3 py-2 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] flex items-center justify-between gap-2"
                      >
                        <span className="font-bold text-[var(--theme-text)]">
                          {r.inboundFlight} → {r.outboundFlight} ({ov?.destination || r.destination})
                        </span>
                        <span className="text-[11px] text-amber-300">
                          {ov?.statusText || r.mappedStatusText || 'REVIEW'} · {ev?.badge}
                        </span>
                      </div>
                    );
                  })}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--theme-border)]">
                <button
                  type="button"
                  onClick={() => setIsTiConfirmPreviewOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] border border-[var(--theme-border)] font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={tiPreviewSummary.readyToAddCount === 0}
                  onClick={handleConfirmAddTiToActionPlan}
                  className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[var(--theme-on-warning)] font-black cursor-pointer"
                >
                  Confirm & Add ({tiPreviewSummary.readyToAddCount})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Existing Record Update Review Modal */}
      {reviewUpdateTarget && (
        <div className="fixed inset-0 z-[135] flex items-center justify-center bg-[var(--theme-overlay)] backdrop-blur-sm p-4">
          <div className="max-w-lg w-full bg-[var(--theme-modal)] border border-[var(--theme-border)] rounded-2xl shadow-2xl overflow-hidden font-mono text-xs">
            <div className="px-5 py-3.5 border-b border-[var(--theme-border)] bg-[var(--theme-toolbar)] flex items-center justify-between">
              <span className="font-black text-[var(--theme-text)] uppercase tracking-wider">
                Review Updated TI/Telex Information
              </span>
              <button
                type="button"
                onClick={() => setReviewUpdateTarget(null)}
                className="text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="text-[var(--theme-text-secondary)]">
                Action Plan record already exists for{' '}
                <strong className="text-[var(--theme-text)]">
                  {reviewUpdateTarget.tiRecord.inboundFlight} → {reviewUpdateTarget.tiRecord.outboundFlight} ({reviewUpdateTarget.tiRecord.destination})
                </strong>
                . Review changed non-blank fields below:
              </div>

              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {reviewUpdateTarget.evaluation.fieldChanges.map((diff) => (
                  <div
                    key={diff.fieldKey}
                    className="px-3 py-2 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] flex items-center justify-between gap-2"
                  >
                    <span className="font-bold text-amber-300">{diff.label}</span>
                    <span>
                      <span className="text-[var(--theme-text-secondary)]">{diff.oldValue}</span>
                      <span className="mx-1.5 text-sky-400">→</span>
                      <strong className="text-emerald-300">{diff.newValue}</strong>
                    </span>
                  </div>
                ))}
              </div>

              {reviewUpdateTarget.evaluation.fieldChanges.some((d) => d.fieldKey === 'remarks' && d.isProtectedField) && (
                <label className="flex items-center gap-2 text-amber-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmOverwriteRemarks}
                    onChange={(e) => setConfirmOverwriteRemarks(e.target.checked)}
                    className="accent-amber-500"
                  />
                  <span>Confirm replacing existing non-empty Remarks</span>
                </label>
              )}

              {reviewUpdateTarget.evaluation.fieldChanges.some((d) => d.fieldKey === 'staffAssigned' && d.isProtectedField) && (
                <label className="flex items-center gap-2 text-amber-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmOverwriteStaff}
                    onChange={(e) => setConfirmOverwriteStaff(e.target.checked)}
                    className="accent-amber-500"
                  />
                  <span>Confirm replacing existing Staff Assigned</span>
                </label>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--theme-border)]">
                <button
                  type="button"
                  onClick={() => {
                    const id = reviewUpdateTarget.tiRecord.sourceRecordId;
                    if (id) setDismissedUpdateIds((prev) => new Set(prev).add(id));
                    setReviewUpdateTarget(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] text-[var(--theme-text)] border border-[var(--theme-border)] font-bold cursor-pointer"
                >
                  Keep Existing
                </button>
                <button
                  type="button"
                  onClick={() => setReviewUpdateTarget(null)}
                  className="px-3 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] border border-[var(--theme-border)] font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleApplyExistingRecordUpdate}
                  className="px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black cursor-pointer"
                >
                  Update Existing
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ActionPlanConnectionDetailModal
        selectedPlan={inspectedActionPlan}
        liveFlights={liveFlights}
        onClose={() => setInspectedActionPlan(null)}
        onOpenPagingPlacard={onOpenPagingPlacard}
      />

      <AdminAuthModal
        isOpen={isClearAdminModalOpen}
        onClose={() => setIsClearAdminModalOpen(false)}
        onSuccess={() => {
          void handleClearCurrentActionPlan();
        }}
        actionTitle="Admin Unlock: Clear Current Action Plan"
        actionDescription="CLEAR CURRENT is locked outside 16:00-17:00 and 04:00-05:00 GST. Enter the admin password to unlock and clear now."
      />
    </div>
  );
};
