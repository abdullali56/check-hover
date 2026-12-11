/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Badge,
  Bus,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  FileSpreadsheet,
  Layers,
  MapPin,
  PlaneLanding,
  PlaneTakeoff,
  Square,
  Users,
} from 'lucide-react';
import {
  MatchedActionPlanConnection,
  buildConnectionTeamsMessage,
  formatClockOrPlaceholder,
} from '../../utils/flightActionPlanSelector';
import { useDXBTheme } from '../../utils/themeSystem';
import { InboundArrivalTimingBlock } from './InboundArrivalTimingBlock';
import {
  ACTION_PLAN_TOOL_ID,
  ITT_BUS_TEAMS_CONVERTER_TOOL_ID,
  OPERATIONS_FOLLOW_UP_TOOL_ID,
} from '../floating/ToolRegistry';

export interface ActionPlanConnectionDetailViewProps {
  connections: MatchedActionPlanConnection[];
  activeConnectionId: string;
  onSelectActiveConnection: (connectionId: string) => void;
  selectedIds: Set<string>;
  onToggleCheck: (connectionId: string) => void;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onOpenTool?: (toolId: string) => void;
  onOpenPagingPlacard?: (records: MatchedActionPlanConnection[]) => void;
  canOpenWorkspaceTools?: boolean;
  hideFollowUpShortcut?: boolean;
  isDetailsExpanded?: boolean;
  onToggleDetailsExpanded?: () => void;
}

function getInboundToneClasses(
  tone: MatchedActionPlanConnection['inbound']['statusTone'],
  isLight: boolean
): string {
  switch (tone) {
    case 'arrived':
      return isLight
        ? 'bg-emerald-50 text-emerald-700 border-emerald-600/35'
        : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35';
    case 'delayed':
      return isLight
        ? 'bg-amber-50 text-amber-800 border-amber-500/40'
        : 'bg-amber-500/15 text-amber-400 border-amber-500/35';
    case 'early':
      return isLight
        ? 'bg-teal-50 text-teal-700 border-teal-600/35'
        : 'bg-teal-500/15 text-teal-400 border-teal-500/35';
    case 'cancelled':
    case 'missing':
      return isLight
        ? 'bg-amber-100/80 text-rose-700 border-rose-600/40'
        : 'bg-rose-500/15 text-rose-400 border-rose-500/35';
    default:
      return isLight
        ? 'bg-sky-50 text-sky-700 border-sky-600/35'
        : 'bg-sky-500/15 text-sky-400 border-sky-500/35';
  }
}

function getOutboundToneClasses(
  tone: MatchedActionPlanConnection['outbound']['statusTone'],
  isLight: boolean
): string {
  switch (tone) {
    case 'departed':
      return isLight
        ? 'bg-emerald-50 text-emerald-700 border-emerald-600/35'
        : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35';
    case 'final_call':
    case 'cancelled':
    case 'missing':
      return isLight
        ? 'bg-amber-100/80 text-rose-700 border-rose-600/40'
        : 'bg-rose-500/15 text-rose-400 border-rose-500/35';
    case 'boarding':
    case 'delayed':
      return isLight
        ? 'bg-amber-50 text-amber-800 border-amber-500/40'
        : 'bg-amber-500/15 text-amber-400 border-amber-500/35';
    default:
      return isLight
        ? 'bg-sky-50 text-sky-700 border-sky-600/35'
        : 'bg-sky-500/15 text-sky-400 border-sky-500/35';
  }
}

function getPriorityClasses(
  priority: 'URGENT' | 'HIGH' | 'STANDARD',
  isLight: boolean
): string {
  switch (priority) {
    case 'URGENT':
      return isLight
        ? 'bg-amber-200/80 text-amber-950 border-amber-500/60 font-extrabold'
        : 'bg-rose-500/15 text-rose-400 border-rose-500/35';
    case 'HIGH':
      return isLight
        ? 'bg-amber-100 text-amber-800 border-amber-400/50'
        : 'bg-amber-500/15 text-amber-400 border-amber-500/35';
    default:
      return 'bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] border-[var(--theme-border)]';
  }
}

export const ActionPlanConnectionDetailView: React.FC<ActionPlanConnectionDetailViewProps> = ({
  connections,
  activeConnectionId,
  onSelectActiveConnection,
  selectedIds,
  onToggleCheck,
  onSelectAll,
  onDeselectAll,
  onOpenTool,
  onOpenPagingPlacard,
  canOpenWorkspaceTools = false,
  hideFollowUpShortcut = false,
  isDetailsExpanded: controlledExpanded,
  onToggleDetailsExpanded,
}) => {
  const { isLight } = useDXBTheme();
  const [uncontrolledExpanded, setUncontrolledExpanded] = useState(false);
  const isDetailsExpanded =
    controlledExpanded !== undefined ? controlledExpanded : uncontrolledExpanded;
  const handleToggleDetailsExpanded = () => {
    if (onToggleDetailsExpanded) {
      onToggleDetailsExpanded();
    } else {
      setUncontrolledExpanded((prev) => !prev);
    }
  };
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyFeedbackMsg, setCopyFeedbackMsg] = useState<string | null>(null);

  const activeRecord = useMemo(
    () => connections.find((c) => c.id === activeConnectionId) || connections[0] || null,
    [connections, activeConnectionId]
  );

  const totalPassengers = useMemo(
    () => connections.reduce((sum, item) => sum + (item.connection.totalPax || 0), 0),
    [connections]
  );

  const checkedConnections = useMemo(
    () => connections.filter((item) => selectedIds.has(item.id)),
    [connections, selectedIds]
  );

  const checkedPassengers = useMemo(
    () => checkedConnections.reduce((sum, item) => sum + (item.connection.totalPax || 0), 0),
    [checkedConnections]
  );

  const urgentCount = useMemo(
    () => connections.filter((item) => item.connection.priorityLabel === 'URGENT').length,
    [connections]
  );

  if (!activeRecord) return null;

  const { inbound, outbound, connection } = activeRecord;
  const stdClock = formatClockOrPlaceholder(outbound.stdDisplay);
  const etdClock = formatClockOrPlaceholder(outbound.etdDisplay);
  const atdClock = formatClockOrPlaceholder(outbound.atdDisplay);
  const hasEtd = etdClock !== '--:--';
  const hasAtd = atdClock !== '--:--';

  const cabinBreakdown = [
    connection.classF > 0 ? `F${connection.classF}` : null,
    connection.classJ > 0 ? `J${connection.classJ}` : null,
    connection.classW > 0 ? `W${connection.classW}` : null,
    connection.classY > 0 ? `Y${connection.classY}` : null,
  ]
    .filter(Boolean)
    .join(' ');

  const allChecked = connections.length > 0 && checkedConnections.length === connections.length;

  const handleCopyTeamsMessage = async (record: MatchedActionPlanConnection) => {
    const message = buildConnectionTeamsMessage(record);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(message);
        setCopiedId(record.id);
        setCopyFeedbackMsg(null);
      } else {
        setCopiedId(record.id);
        setCopyFeedbackMsg('Teams summary prepared (clipboard API unavailable in this context).');
      }
    } catch {
      setCopiedId(record.id);
      setCopyFeedbackMsg('Clipboard permission blocked; summary formatting completed.');
    }
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === record.id ? null : prev));
    }, 2500);
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* Side-by-side on desktop (md:grid-cols-2), vertically stacked on mobile */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch min-w-0">
        {/* SECTION A: INBOUND FLIGHT */}
        <section
          aria-label="INBOUND FLIGHT"
          data-testid="detail-inbound-flight"
          className="rounded-xl border border-[var(--theme-border)] bg-[var(--theme-bg)] p-4 space-y-3 min-w-0 flex flex-col justify-between"
        >
          <div className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-500 flex items-center gap-1.5">
                  <PlaneLanding className="w-3.5 h-3.5 shrink-0" />
                  <span>INBOUND FLIGHT</span>
                </div>
                <div className="mt-1 flex flex-wrap items-baseline gap-2">
                  <span className="text-lg font-bold font-mono tracking-wide text-[var(--theme-text)] tabular-nums">
                    {inbound.displayFlight}
                  </span>
                  <span className="text-xs font-medium text-[var(--theme-text-secondary)] break-words">
                    Origin: <strong className="text-[var(--theme-text)]">{inbound.originName} ({inbound.originCode})</strong>
                  </span>
                </div>
              </div>

              <div className="flex flex-col items-start sm:items-end gap-1 min-w-0">
                <span
                  aria-label={inbound.ariaStatusLabel}
                  className={`px-2.5 py-0.5 rounded text-[11px] font-mono font-bold border ${getInboundToneClasses(
                    inbound.statusTone,
                    isLight
                  )}`}
                >
                  {inbound.primaryHeadline}
                </span>
                <span
                  aria-label={inbound.ariaCountdownLabel}
                  className={`text-xs font-mono font-bold tabular-nums ${
                    inbound.isArrived
                      ? 'text-emerald-500'
                      : inbound.statusTone === 'missing' || inbound.statusTone === 'cancelled'
                      ? 'text-rose-500'
                      : isLight
                      ? 'text-sky-700'
                      : 'text-sky-400'
                  }`}
                >
                  {inbound.countdownLabel}
                </span>
              </div>
            </div>

            {/* Redesigned STA / ETA / ATA timing grid */}
            <InboundArrivalTimingBlock
              sta={inbound.staDisplay}
              eta={inbound.etaDisplay}
              ata={inbound.ataDisplay}
              variant="panel"
            />

            {/* Gate, Stand, Arrival Area */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
              <div className="p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] min-w-0">
                <span className="block text-[10px] text-[var(--theme-text-secondary)] uppercase">Arrival Gate</span>
                <span className="font-bold text-[var(--theme-text)] break-words">
                  {inbound.gateDisplay}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] min-w-0">
                <span className="block text-[10px] text-[var(--theme-text-secondary)] uppercase">Arrival Stand</span>
                <span className="font-bold text-[var(--theme-text)] break-words">
                  {inbound.standDisplay}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] min-w-0 col-span-2 sm:col-span-1">
                <span className="block text-[10px] text-[var(--theme-text-secondary)] uppercase">Arrival Area</span>
                <span className="font-bold text-emerald-500 break-words inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3 shrink-0" />
                  <span>{inbound.areaDisplay}</span>
                </span>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-[var(--theme-border)]/60 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[var(--theme-text-secondary)]">
            <span>Op Date: <strong className="text-[var(--theme-text)]">{inbound.operationalDateLabel}</strong></span>
            <span>Terminal: <strong className="text-[var(--theme-text)]">{inbound.terminalDisplay}</strong></span>
          </div>
        </section>

        {/* SECTION B: OUTBOUND FLIGHT (updates cleanly when switching active outbound connection) */}
        <section
          aria-label="OUTBOUND FLIGHT"
          data-testid="detail-outbound-flight"
          className="rounded-xl border border-[var(--theme-border)] bg-[var(--theme-bg)] p-4 space-y-3 min-w-0 flex flex-col justify-between"
        >
          <div className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-sky-500 flex items-center gap-1.5">
                  <PlaneTakeoff className="w-3.5 h-3.5 shrink-0" />
                  <span>OUTBOUND FLIGHT</span>
                </div>
                <div className="mt-1 flex flex-wrap items-baseline gap-2">
                  <span className="text-lg font-bold font-mono tracking-wide text-[var(--theme-text)] tabular-nums">
                    {outbound.displayFlight}
                  </span>
                  <span className="text-xs font-mono font-bold text-amber-500 break-words">
                    <ArrowRight className="w-3 h-3 inline mr-1" />
                    {outbound.routingCode}
                  </span>
                </div>
                <div className="text-xs text-[var(--theme-text-secondary)] break-words mt-0.5">
                  Destination: <strong className="text-[var(--theme-text)]">{outbound.fullDestinationDisplay}</strong>
                </div>
              </div>

              <div className="flex flex-col items-start sm:items-end gap-1 min-w-0">
                <span
                  aria-label={outbound.ariaStatusLabel}
                  className={`px-2.5 py-0.5 rounded text-[11px] font-mono font-bold border ${getOutboundToneClasses(
                    outbound.statusTone,
                    isLight
                  )}`}
                >
                  {outbound.primaryHeadline}
                </span>
                <span
                  aria-label={outbound.ariaCountdownLabel}
                  className={`text-xs font-mono font-bold tabular-nums ${
                    outbound.isDeparted
                      ? 'text-emerald-500'
                      : outbound.statusTone === 'missing' || outbound.statusTone === 'cancelled'
                      ? 'text-rose-500'
                      : 'text-amber-500'
                  }`}
                >
                  {outbound.countdownLabel}
                </span>
              </div>
            </div>

            {/* Aligned STD / ETD / ATD timing grid */}
            <div
              className="grid grid-cols-3 gap-2 font-mono tabular-nums"
              aria-label={`Outbound Departure Timings: STD ${stdClock}, ETD ${etdClock}, ATD ${atdClock}`}
            >
              <div className="p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-secondary)]">
                    STD
                  </span>
                  <span className="text-[9px] uppercase text-[var(--theme-text-secondary)] truncate">
                    Sched
                  </span>
                </div>
                <div className="mt-1 text-sm font-bold text-[var(--theme-text)] leading-tight">
                  {stdClock}
                </div>
              </div>

              <div
                className={`p-2.5 rounded-lg bg-[var(--theme-card)] border min-w-0 ${
                  hasEtd
                    ? isLight
                      ? 'border-sky-600/45 border-l-[3px] border-l-sky-600'
                      : 'border-sky-400/45 border-l-[3px] border-l-sky-400'
                    : 'border-[var(--theme-border)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider ${
                      hasEtd
                        ? isLight
                          ? 'text-sky-700'
                          : 'text-sky-300'
                        : 'text-[var(--theme-text-secondary)]'
                    }`}
                  >
                    ETD
                  </span>
                  <span
                    className={`text-[9px] font-semibold uppercase truncate ${
                      hasEtd
                        ? isLight
                          ? 'text-sky-700'
                          : 'text-sky-300'
                        : 'text-[var(--theme-text-secondary)]'
                    }`}
                  >
                    Est
                  </span>
                </div>
                <div
                  className={`mt-1 text-sm font-bold leading-tight ${
                    hasEtd
                      ? isLight
                        ? 'text-sky-700'
                        : 'text-sky-300'
                      : 'text-[var(--theme-text-secondary)]'
                  }`}
                >
                  {etdClock}
                </div>
              </div>

              <div
                className={`p-2.5 rounded-lg border min-w-0 ${
                  hasAtd
                    ? isLight
                      ? 'bg-emerald-50 border-emerald-600/45 border-l-[3px] border-l-emerald-600'
                      : 'bg-emerald-500/10 border-emerald-400/45 border-l-[3px] border-l-emerald-400'
                    : 'bg-[var(--theme-card)] border-[var(--theme-border)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider ${
                      hasAtd
                        ? isLight
                          ? 'text-emerald-700'
                          : 'text-emerald-400'
                        : 'text-[var(--theme-text-secondary)]'
                    }`}
                  >
                    ATD
                  </span>
                  <span
                    className={`text-[9px] font-semibold uppercase truncate ${
                      hasAtd
                        ? isLight
                          ? 'text-emerald-700'
                          : 'text-emerald-400'
                        : 'text-[var(--theme-text-secondary)]'
                    }`}
                  >
                    Actual
                  </span>
                </div>
                <div
                  className={`mt-1 text-sm font-bold leading-tight ${
                    hasAtd
                      ? isLight
                        ? 'text-emerald-700'
                        : 'text-emerald-400'
                      : 'text-[var(--theme-text-secondary)]'
                  }`}
                >
                  {atdClock}
                </div>
              </div>
            </div>

            {/* Gate, Stand, Departure Concourse */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
              <div className="p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] min-w-0">
                <span className="block text-[10px] text-[var(--theme-text-secondary)] uppercase">Departure Gate</span>
                <span className={`font-bold break-words ${outbound.gateAssigned ? 'text-sky-500' : 'text-amber-500'}`}>
                  {outbound.gateDisplay}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] min-w-0">
                <span className="block text-[10px] text-[var(--theme-text-secondary)] uppercase">Departure Stand</span>
                <span className="font-bold text-[var(--theme-text)] break-words">
                  {outbound.standDisplay}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] min-w-0 col-span-2 sm:col-span-1">
                <span className="block text-[10px] text-[var(--theme-text-secondary)] uppercase">Concourse</span>
                <span className="font-bold text-[var(--theme-text)] break-words">
                  {outbound.concourseDisplay}
                </span>
              </div>
            </div>

            {(outbound.routingWarning || outbound.gateConflictWarning) && (
              <div className="space-y-1.5">
                {outbound.routingWarning && (
                  <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/35 text-[11px] font-mono text-amber-600 flex items-start gap-2 break-words">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-500" />
                    <span className="min-w-0 break-words">{outbound.routingWarning}</span>
                  </div>
                )}
                {outbound.gateConflictWarning && (
                  <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/35 text-[11px] font-mono text-rose-500 flex items-start gap-2 break-words">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span className="min-w-0 break-words">Gate Conflict: {outbound.gateConflictWarning}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-[var(--theme-border)]/60 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[var(--theme-text-secondary)]">
            <span>Op Date: <strong className="text-[var(--theme-text)]">{outbound.operationalDateLabel}</strong></span>
            <span>Terminal: <strong className="text-[var(--theme-text)]">{outbound.terminalDisplay}</strong></span>
          </div>
        </section>
      </div>

      {/* ACTIVE CONNECTION DETAILS & ACTIONS */}
      <section
        aria-label="Inspected Connection Summary"
        className="rounded-xl border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] p-3.5 space-y-3 min-w-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--theme-text-secondary)] flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span>Inspected Connection: {inbound.displayFlight} → {outbound.displayFlight}</span>
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${getPriorityClasses(
                connection.priorityLabel,
                isLight
              )}`}
            >
              Priority: {connection.priorityLabel}
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                connection.lifecycleStatus === 'COMPLETED'
                  ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/35'
                  : 'bg-amber-500/15 text-amber-500 border-amber-500/35'
              }`}
            >
              {connection.lifecycleStatus}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
            <span className="px-2 py-0.5 rounded bg-[var(--theme-bg)] border border-[var(--theme-border)] text-[var(--theme-text)] font-bold">
              {connection.statusText}
            </span>
            {connection.isIttEligible && (
              <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-500 border border-sky-500/35 font-bold">
                ITT Eligible{connection.ittDirection ? ` (${connection.ittDirection})` : ''}
              </span>
            )}
            {connection.isEscortEligible && (
              <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-500 border border-amber-500/35 font-bold">
                Escort Eligible
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px] tabular-nums">
          <div className="p-2 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)]">
            <span className="block text-[10px] text-[var(--theme-text-secondary)]">Passengers</span>
            <span className="font-bold text-[var(--theme-text)]">{connection.totalPax} PAX</span>
          </div>
          <div className="p-2 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)]">
            <span className="block text-[10px] text-[var(--theme-text-secondary)]">Cabin Split</span>
            <span className="font-bold text-[var(--theme-text)] break-words">
              {cabinBreakdown || 'Standard'}
            </span>
          </div>
          <div className="p-2 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)]">
            <span className="block text-[10px] text-[var(--theme-text-secondary)]">Conn Time</span>
            <span className="font-bold text-amber-500">{connection.connTime}</span>
          </div>
          <div className="p-2 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)]">
            <span className="block text-[10px] text-[var(--theme-text-secondary)]">Bags</span>
            <span className="font-bold text-[var(--theme-text)]">{connection.bags}</span>
          </div>
        </div>

        {isDetailsExpanded && (
          <div className="pt-2 border-t border-[var(--theme-border)] space-y-2 font-mono text-[11px]">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="p-2 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)]">
                <span className="block text-[10px] text-[var(--theme-text-secondary)]">
                  Inbound Telemetry Source
                </span>
                <span className="font-bold text-[var(--theme-text)]">
                  {inbound.terminalDisplay} · {inbound.timingSource} ·{' '}
                  {inbound.liveInboundFound ? 'Authorized Live AODB' : 'Action Plan Reference'}
                </span>
              </div>
              <div className="p-2 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)]">
                <span className="block text-[10px] text-[var(--theme-text-secondary)]">
                  Outbound Routing Source
                </span>
                <span className="font-bold text-[var(--theme-text)] break-words">
                  {outbound.terminalDisplay} · {outbound.routingSource}
                </span>
              </div>
              <div className="p-2 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)]">
                <span className="block text-[10px] text-[var(--theme-text-secondary)]">
                  Rush Pax / Special Assistance
                </span>
                <span className="font-bold text-[var(--theme-text)] break-words">
                  Rush: {connection.rushPax} · Assist: {connection.specialAssistance}
                </span>
              </div>
              <div className="p-2 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)]">
                <span className="block text-[10px] text-[var(--theme-text-secondary)]">
                  Staff Assigned / Source
                </span>
                <span className="font-bold text-[var(--theme-text)] break-words">
                  {connection.staffAssigned || 'Unassigned'} · {connection.sourceLabel}
                </span>
              </div>
            </div>

            {(connection.remarks || connection.followUpRemarks) && (
              <div className="p-2.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] space-y-1">
                {connection.remarks && (
                  <div className="break-words">
                    <span className="text-[var(--theme-text-secondary)]">Remarks: </span>
                    <span className="font-semibold text-[var(--theme-text)]">{connection.remarks}</span>
                  </div>
                )}
                {connection.followUpRemarks && (
                  <div className="break-words">
                    <span className="text-[var(--theme-text-secondary)]">Follow-Up Note: </span>
                    <span className="font-semibold text-[var(--theme-text)]">{connection.followUpRemarks}</span>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--theme-text-secondary)]">
              <span>Record ID: {activeRecord.recordId}</span>
              <span>Updated GST: {connection.updatedAtGst || 'N/A'}</span>
            </div>
          </div>
        )}

        {copyFeedbackMsg && (
          <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)] px-3 py-1.5 text-[11px] font-mono text-[var(--theme-text-secondary)]">
            {copyFeedbackMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1 print:hidden">
          <button
            type="button"
            aria-expanded={isDetailsExpanded}
            onClick={handleToggleDetailsExpanded}
            className="min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-mono font-bold border border-[var(--theme-border)] bg-[var(--theme-card)] hover:bg-[var(--theme-hover)] text-[var(--theme-text)] transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            {isDetailsExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>{isDetailsExpanded ? 'Collapse Details' : 'Expand Details'}</span>
          </button>

          {canOpenWorkspaceTools && onOpenTool && (
            <>
              <button
                type="button"
                onClick={() => onOpenTool(ACTION_PLAN_TOOL_ID)}
                className="min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-mono font-bold border border-[var(--theme-border)] bg-[var(--theme-card)] hover:bg-[var(--theme-hover)] text-[var(--theme-text)] transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-amber-500" />
                <span>Open Full Action Plan</span>
              </button>
              {!hideFollowUpShortcut && (
                <button
                  type="button"
                  onClick={() => onOpenTool(OPERATIONS_FOLLOW_UP_TOOL_ID)}
                  className="min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-mono font-bold border border-[var(--theme-border)] bg-[var(--theme-card)] hover:bg-[var(--theme-hover)] text-[var(--theme-text)] transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5 text-sky-500" />
                  <span>Open in Operations Follow-Up</span>
                </button>
              )}
              {connection.isIttEligible && (
                <button
                  type="button"
                  onClick={() => onOpenTool(ITT_BUS_TEAMS_CONVERTER_TOOL_ID)}
                  className="min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-mono font-bold border border-sky-500/35 bg-sky-500/15 hover:bg-sky-500/25 text-sky-500 transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Bus className="w-3.5 h-3.5" />
                  <span>Open ITT Bus to Teams</span>
                </button>
              )}
            </>
          )}

          {onOpenPagingPlacard && (
            <button
              type="button"
              onClick={() =>
                onOpenPagingPlacard(checkedConnections.length > 0 ? checkedConnections : [activeRecord])
              }
              className="min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-mono font-bold border border-amber-500/35 bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Badge className="w-3.5 h-3.5" />
              <span>
                Open in Paging Placard
                {checkedConnections.length > 0 ? ` (${checkedConnections.length})` : ''}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => handleCopyTeamsMessage(activeRecord)}
            className="min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-mono font-bold border border-[var(--theme-border)] bg-[var(--theme-card)] hover:bg-[var(--theme-hover)] text-[var(--theme-text)] transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            {copiedId === activeRecord.id ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-[var(--theme-text-secondary)]" />
            )}
            <span>{copiedId === activeRecord.id ? 'Copied' : 'Copy Teams Message'}</span>
          </button>
        </div>
      </section>

      {/* SECTION: ALL OUTBOUND CONNECTIONS */}
      <section
        aria-label="ALL OUTBOUND CONNECTIONS"
        data-testid="all-outbound-connections-section"
        className="rounded-xl border border-[var(--theme-border)] bg-[var(--theme-card)] overflow-hidden"
      >
        <div className="px-4 py-3 bg-[var(--theme-card-secondary)] border-b border-[var(--theme-border)] flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-[var(--theme-text)]">
                ALL OUTBOUND CONNECTIONS
              </h4>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-[var(--theme-bg)] border border-[var(--theme-border)] text-[var(--theme-text)] tabular-nums">
                {connections.length} {connections.length === 1 ? 'Connection' : 'Connections'}
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-500/15 text-amber-500 border border-amber-500/35 tabular-nums">
                {totalPassengers} Total PAX
              </span>
              {urgentCount > 0 && (
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border tabular-nums ${
                    isLight
                      ? 'bg-amber-200 text-amber-950 border-amber-500/60'
                      : 'bg-rose-500/15 text-rose-400 border-rose-500/35'
                  }`}
                >
                  {urgentCount} Urgent
                </span>
              )}
            </div>
            <div className="text-[11px] font-mono text-[var(--theme-text-secondary)] tabular-nums">
              Selected: <strong className="text-[var(--theme-text)]">{checkedConnections.length}</strong> of{' '}
              {connections.length} connections ({checkedPassengers} PAX) · Click any connection row to inspect without losing the list
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 print:hidden">
            <button
              type="button"
              onClick={onSelectAll}
              disabled={allChecked || connections.length === 0}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold border border-[var(--theme-border)] bg-[var(--theme-card)] hover:bg-[var(--theme-hover)] disabled:opacity-45 text-[var(--theme-text)] transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <CheckSquare className="w-3.5 h-3.5 text-emerald-500" />
              <span>Select All</span>
            </button>
            <button
              type="button"
              onClick={onDeselectAll}
              disabled={checkedConnections.length === 0}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold border border-[var(--theme-border)] bg-[var(--theme-card)] hover:bg-[var(--theme-hover)] disabled:opacity-45 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" />
              <span>Deselect All</span>
            </button>
          </div>
        </div>

        <div className="divide-y divide-[var(--theme-border)]">
          {connections.map((rec) => {
            const isActive = rec.id === activeRecord.id;
            const isChecked = selectedIds.has(rec.id);
            const isUrgent = rec.connection.priorityLabel === 'URGENT';
            const depClock =
              formatClockOrPlaceholder(rec.outbound.atdDisplay) !== '--:--'
                ? formatClockOrPlaceholder(rec.outbound.atdDisplay)
                : formatClockOrPlaceholder(rec.outbound.etdDisplay) !== '--:--'
                ? formatClockOrPlaceholder(rec.outbound.etdDisplay)
                : formatClockOrPlaceholder(rec.outbound.stdDisplay);

            const rowHighlightClass = isActive
              ? 'bg-[var(--theme-selected)]/40 border-l-4 border-l-sky-500'
              : isUrgent
              ? isLight
                ? 'bg-amber-100/75 hover:bg-amber-200/70 border-l-4 border-l-amber-500'
                : 'bg-rose-500/10 hover:bg-rose-500/15 border-l-4 border-l-rose-500'
              : 'hover:bg-[var(--theme-hover)] border-l-4 border-l-transparent';

            return (
              <div
                key={rec.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectActiveConnection(rec.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectActiveConnection(rec.id);
                  }
                }}
                aria-current={isActive ? 'true' : undefined}
                data-testid={`outbound-connection-item-${rec.recordId}`}
                className={`px-3.5 py-2.5 transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 font-mono text-xs ${rowHighlightClass}`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => onToggleCheck(rec.id)}
                    aria-label={`Select outbound connection ${rec.outbound.displayFlight} to ${rec.outbound.routingCode}`}
                    className="w-4 h-4 rounded border-[var(--theme-border)] accent-amber-500 cursor-pointer shrink-0"
                  />

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-[var(--theme-text)] tabular-nums">
                        {rec.outbound.displayFlight}
                      </span>
                      <span className="font-bold text-amber-500">
                        → {rec.outbound.routingCode}
                      </span>
                      {isUrgent && (
                        <span
                          className={`px-1.5 py-0.2 rounded text-[9px] font-black uppercase border ${getPriorityClasses(
                            'URGENT',
                            isLight
                          )}`}
                        >
                          URGENT
                        </span>
                      )}
                      {isActive && (
                        <span className="px-1.5 py-0.2 rounded text-[9px] font-bold uppercase bg-sky-500/15 text-sky-500 border border-sky-500/35">
                          Inspecting
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-[var(--theme-text-secondary)] truncate">
                      {rec.outbound.fullDestinationDisplay}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] tabular-nums pl-6 sm:pl-0">
                  <div>
                    <span className="block text-[9px] uppercase text-[var(--theme-text-secondary)]">Gate</span>
                    <span className={`font-bold ${rec.outbound.gateAssigned ? 'text-sky-500' : 'text-amber-500'}`}>
                      {rec.outbound.gateDisplay}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[9px] uppercase text-[var(--theme-text-secondary)]">
                      {rec.outbound.isDeparted && formatClockOrPlaceholder(rec.outbound.atdDisplay) !== '--:--'
                        ? 'ATD'
                        : formatClockOrPlaceholder(rec.outbound.etdDisplay) !== '--:--'
                        ? 'ETD'
                        : 'STD'}
                    </span>
                    <span className="font-bold text-[var(--theme-text)]">{depClock}</span>
                  </div>
                  <div>
                    <span className="block text-[9px] uppercase text-[var(--theme-text-secondary)]">Pax</span>
                    <span className="font-bold text-[var(--theme-text)]">{rec.connection.totalPax} PAX</span>
                  </div>
                  <div>
                    <span className="block text-[9px] uppercase text-[var(--theme-text-secondary)]">Conn Time</span>
                    <span className={`font-bold ${isUrgent ? 'text-amber-500' : 'text-[var(--theme-text)]'}`}>
                      {rec.connection.connTime}
                    </span>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <span className="block text-[9px] uppercase text-[var(--theme-text-secondary)]">Status</span>
                    <span className="font-bold text-[var(--theme-text)]">
                      {rec.connection.statusText} · {rec.outbound.primaryHeadline}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
