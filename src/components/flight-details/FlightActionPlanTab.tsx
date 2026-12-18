/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  ShieldCheck,
} from 'lucide-react';
import { DxbRawFlight } from '../../types/flight';
import {
  MatchedActionPlanConnection,
  SelectedFlightActionPlanResult,
  buildPlacardArrangementFromActionPlan,
  selectFlightActionPlanRecords,
} from '../../utils/flightActionPlanSelector';
import { getFlightAfterShiftStatus } from '../../utils/flightUtils';
import { useDXBTheme } from '../../utils/themeSystem';
import { useMobileFontScale } from '../../utils/useMobileFontScale';
import { MobileFontScaleControl } from '../MobileFontScaleControl';
import { useOptionalFloatingWorkspace } from '../floating/FloatingWindowManager';
import {
  ACTION_PLAN_TOOL_ID,
  PAGING_PLACARD_TOOL_ID,
} from '../floating/ToolRegistry';
import { setPlacardPrefillArrangement } from '../../utils/liveFlightsStore';
import { ActionPlanConnectionDetailView } from './ActionPlanConnectionDetailView';

export interface FlightActionPlanTabProps {
  flight: DxbRawFlight;
  allFlights: DxbRawFlight[];
  storeRevision?: number;
  expandedIds: Record<string, boolean>;
  onToggleExpand: (recordId: string) => void;
  onOpenTool?: (toolId: string) => void;
  precomputedResult?: SelectedFlightActionPlanResult;
}

export const FlightActionPlanTab: React.FC<FlightActionPlanTabProps> = ({
  flight,
  allFlights,
  storeRevision = 0,
  expandedIds,
  onToggleExpand,
  onOpenTool,
  precomputedResult,
}) => {
  useDXBTheme();
  const [fontScale] = useMobileFontScale();
  const floatingWorkspace = useOptionalFloatingWorkspace();

  // Single shared live clock ticker across the entire Action Plan tab (zero per-card timers)
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15000);
    return () => window.clearInterval(id);
  }, []);

  const result = useMemo(
    () => precomputedResult || selectFlightActionPlanRecords(flight, allFlights, nowMs),
    [precomputedResult, flight, allFlights, storeRevision, nowMs]
  );

  const afterShiftNotice = useMemo(
    () => getFlightAfterShiftStatus(flight, 'CURRENT'),
    [flight, nowMs]
  );

  // Group all matched connections by canonical inbound flight + operational date
  const inboundGroups = useMemo(() => {
    const groupMap = new Map<string, MatchedActionPlanConnection[]>();
    for (const rec of result.allDisplayedRecords) {
      const key = `${rec.inbound.inboundFlight}|${rec.inbound.operationalDateIso}`;
      const existing = groupMap.get(key);
      if (existing) {
        existing.push(rec);
      } else {
        groupMap.set(key, [rec]);
      }
    }
    return Array.from(groupMap.entries()).map(([groupKey, records]) => ({
      groupKey,
      records,
    }));
  }, [result.allDisplayedRecords]);

  // Active inspected connection ID and checked checkboxes per inbound group
  const [activeByGroup, setActiveByGroup] = useState<Record<string, string>>({});
  const [selectedIdsByGroup, setSelectedIdsByGroup] = useState<Record<string, Set<string>>>({});

  useEffect(() => {
    setActiveByGroup((prev) => {
      const next: Record<string, string> = {};
      for (const { groupKey, records } of inboundGroups) {
        const currentActive = prev[groupKey];
        if (currentActive && records.some((r) => r.id === currentActive)) {
          next[groupKey] = currentActive;
        } else {
          const primary = records.find((r) => r.isPrimarySelection) || records[0];
          if (primary) next[groupKey] = primary.id;
        }
      }
      return next;
    });

    setSelectedIdsByGroup((prev) => {
      const next: Record<string, Set<string>> = {};
      for (const { groupKey, records } of inboundGroups) {
        const validIds = new Set(records.map((r) => r.id));
        const existingSet = prev[groupKey];
        if (existingSet) {
          const retained = new Set<string>();
          existingSet.forEach((id) => {
            if (validIds.has(id)) retained.add(id);
          });
          next[groupKey] = retained;
        } else {
          const primary = records.find((r) => r.isPrimarySelection);
          next[groupKey] = new Set(primary ? [primary.id] : []);
        }
      }
      return next;
    });
  }, [inboundGroups]);

  // Screen-reader polite status announcement strictly for meaningful arrival state transitions
  const prevArrivedByRecordRef = useRef<Record<string, boolean>>({});
  const [politeAnnouncement, setPoliteAnnouncement] = useState<string>('');

  useEffect(() => {
    const nextMap: Record<string, boolean> = {};
    let transitionMessage = '';
    for (const rec of result.allDisplayedRecords) {
      const wasArrived = prevArrivedByRecordRef.current[rec.id];
      const isNowArrived = rec.inbound.isArrived;
      nextMap[rec.id] = isNowArrived;
      if (wasArrived === false && isNowArrived === true && !transitionMessage) {
        transitionMessage = rec.inbound.ataDisplay
          ? `Inbound flight ${rec.inbound.displayFlight} arrived at ${rec.inbound.ataDisplay}.`
          : `Inbound flight ${rec.inbound.displayFlight} arrived.`;
      }
    }
    prevArrivedByRecordRef.current = nextMap;
    if (transitionMessage) {
      setPoliteAnnouncement(transitionMessage);
    }
  }, [result.allDisplayedRecords]);

  const openExistingTool = (toolId: string) => {
    if (onOpenTool) {
      onOpenTool(toolId);
      return;
    }
    floatingWorkspace?.openTool(toolId);
  };

  const handleOpenPagingPlacard = (records: MatchedActionPlanConnection[]) => {
    const arrangement = buildPlacardArrangementFromActionPlan(records);
    if (!arrangement) return;
    setPlacardPrefillArrangement(arrangement);
    openExistingTool(PAGING_PLACARD_TOOL_ID);
  };

  const textSizeClass =
    fontScale === 'lg' ? 'text-sm' : fontScale === 'sm' ? 'text-[11px]' : 'text-xs';

  const canOpenWorkspaceTools = Boolean(onOpenTool || floatingWorkspace);

  return (
    <div className={`p-4 sm:p-6 space-y-4 ${textSizeClass} min-w-0`}>
      {/* Polite Live Region strictly for meaningful arrival transitions */}
      <div role="status" aria-live="polite" className="sr-only">
        {politeAnnouncement}
      </div>

      {afterShiftNotice.isAfterShift && (
        <div
          role="status"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex items-start gap-2.5 text-amber-500 font-mono text-xs print:hidden"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
          <div className="min-w-0 space-y-0.5">
            <div className="font-bold uppercase">
              {flight.arrivalDepartureFlag === 'A' || flight.aviation === 'arrival'
                ? `ARRIVES AFTER ${afterShiftNotice.boundaryClock}`
                : `DEPARTS AFTER ${afterShiftNotice.boundaryClock}`}
            </div>
            <div className="text-[11px] text-[var(--theme-text)]">
              {afterShiftNotice.message} Action Plan information is still shown for this flight.
            </div>
          </div>
        </div>
      )}

      {/* Action Plan Tab Header */}
      <div className="rounded-xl border border-[var(--theme-border)] bg-[var(--theme-card)] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-mono font-bold uppercase tracking-wider text-[var(--theme-text)]">
              ACTION PLAN
            </h3>
            <span className="print:hidden px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-500 text-[var(--theme-on-warning)]">
              NEW
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-[var(--theme-text-secondary)] tabular-nums">
            <span>
              Selected Flight:{' '}
              <strong className="text-[var(--theme-text)]">
                {result.selectedIdentity?.displayFlight || flight.flightNumber}
              </strong>
            </span>
            <span>·</span>
            <span>
              Operational Date:{' '}
              <strong className="text-[var(--theme-text)]">
                {result.selectedOperationalDateLabel}
              </strong>
            </span>
            <span>·</span>
            <span className="font-bold text-amber-500">
              {result.allDisplayedRecords.length} Connection Record(s)
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 print:hidden">
          <MobileFontScaleControl />
        </div>
      </div>

      {/* Shared Sync Warning Banner (non-blocking: shows last server-verified data) */}
      {result.syncState.syncWarning && !result.syncState.dataUnavailable && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 flex items-start gap-2.5 text-amber-500 font-mono text-xs"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="min-w-0 space-y-0.5">
            <div className="font-bold uppercase">ACTION PLAN SYNCHRONIZATION UNAVAILABLE</div>
            <div className="text-[11px] text-[var(--theme-text)]">
              Showing last server-verified information.
              {result.syncState.lastSyncedAt ? ` (Last synced: ${result.syncState.lastSyncedAt})` : ''}
            </div>
          </div>
        </div>
      )}

      {/* Data Unavailable Empty Error State */}
      {result.syncState.dataUnavailable ? (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-6 text-center space-y-3 font-mono">
          <AlertTriangle className="w-7 h-7 text-rose-500 mx-auto" />
          <div className="text-sm font-bold text-rose-500 uppercase">
            ACTION PLAN DATA UNAVAILABLE
          </div>
          <p className="text-xs text-[var(--theme-text-secondary)] max-w-md mx-auto">
            Unable to read Action Plan records right now. Live Flight Overview and Flight History remain unaffected.
          </p>
          {canOpenWorkspaceTools && (
            <button
              type="button"
              onClick={() => openExistingTool(ACTION_PLAN_TOOL_ID)}
              className="min-h-[36px] px-4 py-2 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] inline-flex items-center gap-1.5 cursor-pointer print:hidden"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open Action Plan</span>
            </button>
          )}
        </div>
      ) : inboundGroups.length === 0 ? (
        /* No Matching Record Empty State */
        <div className="rounded-xl border border-[var(--theme-border)] bg-[var(--theme-card)] p-6 text-center space-y-3 font-mono">
          <ShieldCheck className="w-7 h-7 text-[var(--theme-text-secondary)] mx-auto" />
          <div className="text-sm font-bold text-[var(--theme-text)] uppercase">
            NO ACTION PLAN RECORD AVAILABLE FOR THIS FLIGHT
          </div>
          <p className="text-xs text-[var(--theme-text-secondary)] max-w-md mx-auto">
            This flight is not present in the currently imported Action Plan records for {result.selectedOperationalDateLabel}.
          </p>
          {canOpenWorkspaceTools && (
            <button
              type="button"
              onClick={() => openExistingTool(ACTION_PLAN_TOOL_ID)}
              className="min-h-[36px] px-4 py-2 rounded-lg text-xs font-bold border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text)] inline-flex items-center gap-1.5 cursor-pointer print:hidden"
            >
              <ExternalLink className="w-3.5 h-3.5 text-amber-500" />
              <span>Open Action Plan</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {inboundGroups.map(({ groupKey, records }) => {
            const activeId =
              activeByGroup[groupKey] ||
              (records.find((r) => r.isPrimarySelection) || records[0]).id;
            const selectedIds = selectedIdsByGroup[groupKey] || new Set<string>();

            return (
              <ActionPlanConnectionDetailView
                key={groupKey}
                connections={records}
                activeConnectionId={activeId}
                onSelectActiveConnection={(id) =>
                  setActiveByGroup((prev) => ({ ...prev, [groupKey]: id }))
                }
                selectedIds={selectedIds}
                onToggleCheck={(id) =>
                  setSelectedIdsByGroup((prev) => {
                    const current = new Set(prev[groupKey] || []);
                    if (current.has(id)) current.delete(id);
                    else current.add(id);
                    return { ...prev, [groupKey]: current };
                  })
                }
                onSelectAll={() =>
                  setSelectedIdsByGroup((prev) => ({
                    ...prev,
                    [groupKey]: new Set(records.map((r) => r.id)),
                  }))
                }
                onDeselectAll={() =>
                  setSelectedIdsByGroup((prev) => ({
                    ...prev,
                    [groupKey]: new Set(),
                  }))
                }
                onOpenTool={openExistingTool}
                onOpenPagingPlacard={canOpenWorkspaceTools ? handleOpenPagingPlacard : undefined}
                canOpenWorkspaceTools={canOpenWorkspaceTools}
                isDetailsExpanded={Boolean(expandedIds[activeId])}
                onToggleDetailsExpanded={() => onToggleExpand(activeId)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
};
