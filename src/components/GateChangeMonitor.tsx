import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  BellRing,
  Check,
  Download,
  RefreshCw,
  Search,
  X,
  AlertTriangle,
  History,
} from 'lucide-react';
import { resolveArrivalMapping, resolveDepartureMapping } from '../utils/standGateMapping';
import { useActiveUserId } from '../utils/userPreferencesStore';
import { AirlineFilter, TerminalFilter, ShiftType } from '../types/flight';
import {
  consolidateActiveGateAlerts,
  describeGateMonitorScope,
  describeShiftScope,
  eventMatchesGateMonitorScope,
  isActiveGateChangeAlert,
  type ConsolidatedGateAlert,
} from '../utils/gateChangeScopeFilter';

export interface GateChangeMonitorProps {
  currentUser?: { id?: string; name?: string; email?: string } | null;
  airlineFilter?: AirlineFilter;
  terminalFilter?: TerminalFilter;
  shiftFilter?: ShiftType;
}

interface GateChangeAck {
  ackId: string;
  eventId: string;
  userId: string;
  userName: string;
  acknowledgedAt: string;
}

interface GateChangeEvent {
  eventId: string;
  identityKey: string;
  flightNumber: string;
  operation: 'ARRIVAL' | 'DEPARTURE';
  operationalDate: string;
  origin: string;
  destination: string;
  previousGate: string;
  newGate: string;
  previousStand: string;
  newStand: string;
  terminal: string;
  sourceEventTime: string;
  detectedAt: string;
  scheduledTime?: string;
  sourceSystem: string;
  sourceRecordId: string;
  sourceVersion: string;
  flightStatus?: string;
  lifecycle?: 'ACTIVE' | 'ACKNOWLEDGED' | 'SUPERSEDED' | 'EXPIRED' | 'ARCHIVED';
  changeSequence: number;
  notificationStatus: 'PENDING' | 'ACKNOWLEDGED';
  acknowledgements: GateChangeAck[];
}

interface GateMonitorSummary {
  totalMonitored: number;
  arrivalsMonitored: number;
  departuresMonitored: number;
  gateChangesDetected: number;
  pendingAcknowledgements: number;
  acknowledgedChanges: number;
  lastFeedAt: string;
  lastSaveAt: string;
  lastExcelExportAt: string;
  monitoringStatus: 'ACTIVE' | 'UNAVAILABLE';
  storageStatus: 'OK' | 'ERROR';
  lastProcessingError: string;
  lifecycleCounts?: {
    ACTIVE: number;
    ACKNOWLEDGED: number;
    SUPERSEDED: number;
    EXPIRED: number;
    ARCHIVED: number;
  };
  serverTime: string;
}

type MonitorFilter = 'ALL' | 'ARRIVALS' | 'DEPARTURES' | 'UNACKNOWLEDGED' | 'ACKNOWLEDGED' | 'TODAY';
type LifecycleFilter = 'ALL' | 'ACTIVE' | 'ACKNOWLEDGED' | 'SUPERSEDED' | 'EXPIRED' | 'ARCHIVED';
const LIFECYCLE_OPTIONS: LifecycleFilter[] = ['ALL', 'ACTIVE', 'ACKNOWLEDGED', 'SUPERSEDED', 'EXPIRED', 'ARCHIVED'];

function dxbDateString(iso?: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + 4 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function formatDxbTime(iso?: string): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dubai',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(ms)) + ' GST';
  } catch {
    return iso;
  }
}

function resolveEventArea(event: GateChangeEvent, gate: string, stand: string): string {
  try {
    if (event.operation === 'ARRIVAL') {
      const mapping = resolveArrivalMapping(stand, gate, event.terminal);
      return mapping.arrivalArea || '—';
    }
    const mapping = resolveDepartureMapping(gate, stand);
    return mapping.departureConcourse || '—';
  } catch {
    return '—';
  }
}

type EventChangeKind = 'GATE' | 'STAND' | 'GATE_AND_STAND';

function getChangeKind(event: GateChangeEvent): EventChangeKind {
  const gateChanged = (event.previousGate || '') !== (event.newGate || '');
  const standChanged = (event.previousStand || '') !== (event.newStand || '');
  if (gateChanged && standChanged) return 'GATE_AND_STAND';
  if (standChanged) return 'STAND';
  return 'GATE';
}

function changeHeadline(kind: EventChangeKind): string {
  if (kind === 'STAND') return 'STAND CHANGED';
  if (kind === 'GATE_AND_STAND') return 'GATE + STAND CHANGED';
  return 'GATE CHANGED';
}

function primaryPreviousLabel(event: GateChangeEvent, kind: EventChangeKind): string {
  const value = kind === 'STAND' ? event.previousStand : event.previousGate;
  return value || 'Unassigned';
}

function primaryNewLabel(event: GateChangeEvent, kind: EventChangeKind): string {
  const value = kind === 'STAND' ? event.newStand : event.newGate;
  return value || 'Unassigned';
}

function isAcknowledgedBy(event: GateChangeEvent, userId: string): boolean {
  return event.acknowledgements.some((a) => a.userId === userId);
}

const EventCard: React.FC<{
  event: GateChangeEvent;
  userId: string;
  compact?: boolean;
  acking: boolean;
  onAcknowledge: (eventId: string) => void;
  consolidation?: ConsolidatedGateAlert<GateChangeEvent>;
  onAcknowledgeMany?: (eventIds: string[]) => void;
}> = ({ event, userId, compact = false, acking, onAcknowledge, consolidation, onAcknowledgeMany }) => {
  const acked = isAcknowledgedBy(event, userId);
  const previousArea = resolveEventArea(event, event.previousGate, event.previousStand);
  const newArea = resolveEventArea(event, event.newGate, event.newStand);
  const changeKind = getChangeKind(event);
  const gateChanged = (event.previousGate || '') !== (event.newGate || '');
  const standChanged = (event.previousStand || '') !== (event.newStand || '');
  const operationLabel = event.operation === 'ARRIVAL' ? 'ARRIVAL' : 'DEPARTURE';
  const primaryFieldLabel = changeKind === 'STAND' && !consolidation ? 'STAND' : 'GATE';

  if (compact) {
    const originalGate = consolidation ? consolidation.originalGate : primaryPreviousLabel(event, changeKind);
    const latestGate = consolidation ? consolidation.latestGate : primaryNewLabel(event, changeKind);
    const changeCount = consolidation ? consolidation.changeCount : 1;
    const lastUpdatedAt = consolidation ? consolidation.lastDetectedAt : event.detectedAt;
    const headline = consolidation ? 'GATE CHANGED' : changeHeadline(changeKind);
    const originalArea = consolidation
      ? resolveEventArea(consolidation.events[0], consolidation.events[0].previousGate, consolidation.events[0].previousStand)
      : previousArea;
    return (
      <div className="w-full bg-[var(--theme-card)] border-2 border-rose-500 rounded-2xl shadow-xl p-4 text-[var(--theme-text)]">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 text-rose-400 font-mono text-xs font-bold">
            <BellRing className="w-4 h-4 animate-pulse" />
            <span>{operationLabel} {headline}</span>
          </div>
          <span className="text-[10px] font-mono text-[var(--theme-text-secondary)]">{formatDxbTime(lastUpdatedAt)}</span>
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-3">
          <div className="text-xl font-black font-mono">{event.flightNumber}</div>
          <div className="text-xs font-mono text-[var(--theme-text-secondary)]">{event.operationalDate}</div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-lg bg-[var(--theme-card-secondary)] p-2">
            <div className="text-[10px] font-mono text-[var(--theme-text-secondary)]">{consolidation ? 'ORIGINAL' : 'PREVIOUS'} {primaryFieldLabel}</div>
            <div className="font-mono font-bold text-lg">{originalGate}</div>
            <div className="text-[10px] text-[var(--theme-text-secondary)]">{originalArea}</div>
          </div>
          <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 p-2">
            <div className="text-[10px] font-mono text-rose-400">LATEST {primaryFieldLabel}</div>
            <div className="font-mono font-black text-lg text-rose-400">{latestGate}</div>
            <div className="text-[10px] text-[var(--theme-text-secondary)]">{newArea}</div>
          </div>
        </div>
        {consolidation && (
          <div className="mt-2 text-xs text-[var(--theme-text-secondary)] font-mono">
            Changes recorded: {changeCount} · Last updated: {formatDxbTime(lastUpdatedAt)}
          </div>
        )}
        {!consolidation && changeKind === 'GATE_AND_STAND' && (
          <div className="mt-2 text-xs text-[var(--theme-text-secondary)] font-mono">
            Stand: {event.previousStand || 'Unassigned'} → {event.newStand || 'Unassigned'}
          </div>
        )}
        {!consolidation && changeCount === 1 && (
          <div className="mt-2 text-[10px] font-mono text-[var(--theme-text-secondary)]">Changes recorded: 1 · Last updated: {formatDxbTime(lastUpdatedAt)}</div>
        )}
        <div className="mt-2 text-[10px] font-mono text-amber-400">
          {acked ? 'ACKNOWLEDGED' : 'AWAITING ACKNOWLEDGEMENT'}
        </div>
        <button
          type="button"
          disabled={acking || acked}
          onClick={() => {
            if (consolidation && onAcknowledgeMany) onAcknowledgeMany(consolidation.events.map((e) => e.eventId));
            else onAcknowledge(event.eventId);
          }}
          className="mt-3 w-full min-h-[40px] scroll-mb-24 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Check className="w-4 h-4" />
          {acked ? 'ACKNOWLEDGED' : acking ? 'Saving…' : 'ACKNOWLEDGE'}
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono font-black text-sm">{event.flightNumber}</span>
            <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${event.operation === 'ARRIVAL' ? 'text-emerald-400 border-emerald-500/40 bg-emerald-500/10' : 'text-sky-400 border-sky-500/40 bg-sky-500/10'}`}>
              {event.operation}
            </span>
            <span className="text-[10px] font-mono text-[var(--theme-text-secondary)]">{event.operationalDate}</span>
            <span className="text-[10px] font-mono text-[var(--theme-text-secondary)]">Change #{event.changeSequence}</span>
            {event.lifecycle && (
              <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border border-[var(--theme-border)] bg-[var(--theme-badge-bg)] text-[var(--theme-text-secondary)]">
                {event.lifecycle}
              </span>
            )}
          </div>
          <div className="mt-1 text-xs text-[var(--theme-text-secondary)] font-mono">
            {event.operation === 'ARRIVAL' ? `From ${event.origin || '—'}` : `To ${event.destination || '—'}`}
          </div>
        </div>
        <div className="text-[10px] font-mono text-[var(--theme-text-secondary)]">{formatDxbTime(event.detectedAt)}</div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-mono">
        <span className="px-2 py-1 rounded bg-[var(--theme-badge-bg)] border border-[var(--theme-border)]">
          {changeKind === 'STAND' ? 'Stand' : 'Gate'}: <strong>{gateChanged ? (event.previousGate || 'Unassigned') : (event.previousStand || 'Unassigned')}</strong>
          {' → '}
          <strong className="text-rose-400">{gateChanged ? (event.newGate || 'Unassigned') : (event.newStand || 'Unassigned')}</strong>
        </span>
        <span className="px-2 py-1 rounded bg-[var(--theme-badge-bg)] border border-[var(--theme-border)]">
          Area: <strong>{previousArea}</strong> → <strong className="text-rose-400">{newArea}</strong>
        </span>
        {gateChanged && standChanged && (
          <span className="px-2 py-1 rounded bg-[var(--theme-badge-bg)] border border-[var(--theme-border)]">
            Stand: <strong>{event.previousStand || 'Unassigned'}</strong> → <strong>{event.newStand || 'Unassigned'}</strong>
          </span>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-[10px] font-mono text-[var(--theme-text-secondary)]">
          {event.lifecycle === 'ARCHIVED' ? (
            <span>ARCHIVED RECORD</span>
          ) : acked ? (
            <span className="text-emerald-400">
              ACKNOWLEDGED by {event.acknowledgements.find((a) => a.userId === userId)?.userName || 'Operator'} at{' '}
              {formatDxbTime(event.acknowledgements.find((a) => a.userId === userId)?.acknowledgedAt)}
            </span>
          ) : (
            <span className="text-amber-400">AWAITING ACKNOWLEDGEMENT</span>
          )}
          {event.acknowledgements.length > 0 && (
            <span className="ml-2">
              ({event.acknowledgements.length} acknowledgement{event.acknowledgements.length === 1 ? '' : 's'})
            </span>
          )}
        </div>
        {!acked && event.lifecycle !== 'ARCHIVED' && (
          <button
            type="button"
            disabled={acking}
            onClick={() => onAcknowledge(event.eventId)}
            className="min-h-[32px] px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            {acking ? 'Saving…' : 'ACKNOWLEDGE'}
          </button>
        )}
      </div>
    </div>
  );
};

export const GateChangeMonitor: React.FC<GateChangeMonitorProps> = ({
  currentUser,
  airlineFilter = 'ALL',
  terminalFilter = 'ALL',
  shiftFilter = 'CURRENT',
}) => {
  const activeUserId = useActiveUserId();
  const userId = String(currentUser?.id || activeUserId || 'operator').trim() || 'operator';
  const userName = String(currentUser?.name || currentUser?.email || 'Operator').trim() || 'Operator';

  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState<GateMonitorSummary | null>(null);
  const [events, setEvents] = useState<GateChangeEvent[]>([]);
  const [filter, setFilter] = useState<MonitorFilter>('ALL');
  const [lifecycleFilter, setLifecycleFilter] = useState<LifecycleFilter>('ALL');
  const [lifecycleRecords, setLifecycleRecords] = useState<GateChangeEvent[]>([]);
  const [lifecycleLoading, setLifecycleLoading] = useState(false);
  const [refreshCounter, setRefreshCounter] = useState(0);
  const [searchText, setSearchText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [ackingId, setAckingId] = useState<string | null>(null);
  const [ackingGroupKey, setAckingGroupKey] = useState<string | null>(null);
  const [ackingAll, setAckingAll] = useState(false);
  const [dismissedAlertIds, setDismissedAlertIds] = useState<string[]>([]);
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  const [alertSlot, setAlertSlot] = useState<HTMLElement | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const lastSyncRef = useRef<string>('');

  useEffect(() => {
    setHeaderSlot(document.getElementById('gate-monitor-header-slot'));
    setAlertSlot(document.getElementById('gate-monitor-alert-slot'));
  }, []);

  // Full load replaces the list; incremental load asks only for events changed since the last server time.
  const loadData = useCallback(async (full = false) => {
    try {
      setRefreshing(true);
      const sinceIso = !full && lastSyncRef.current ? lastSyncRef.current : '';
      let eventsUrl = `/api/gate-monitor/events?userId=${encodeURIComponent(userId)}&limit=${sinceIso ? 300 : 1000}`;
      if (sinceIso) {
        const sinceMs = Date.parse(sinceIso);
        const overlapIso = Number.isFinite(sinceMs) ? new Date(Math.max(0, sinceMs - 2000)).toISOString() : sinceIso;
        eventsUrl += `&since=${encodeURIComponent(overlapIso)}`;
      }
      const scopeQuery =
        `userId=${encodeURIComponent(userId)}` +
        `&airline=${encodeURIComponent(String(airlineFilter))}` +
        `&terminal=${encodeURIComponent(String(terminalFilter))}` +
        `&shift=${encodeURIComponent(String(shiftFilter))}`;
      const activeUrl = `/api/gate-monitor/events?active=1&limit=200&${scopeQuery}`;
      // Scope history and acknowledged entries keep older records visible after a reload.
      const scopedHistoryUrl = `/api/gate-monitor/events?limit=1000&${scopeQuery}`;
      const acknowledgedHistoryUrl = `/api/gate-monitor/events?status=ACKNOWLEDGED&limit=1000&${scopeQuery}`;
      const [summaryRes, eventsRes, activeRes, scopedRes, acknowledgedRes] = await Promise.all([
        fetch(`/api/gate-monitor/summary?${scopeQuery}`, { cache: 'no-store' }),
        fetch(eventsUrl, { cache: 'no-store' }),
        sinceIso ? Promise.resolve(null) : fetch(activeUrl, { cache: 'no-store' }),
        sinceIso ? Promise.resolve(null) : fetch(scopedHistoryUrl, { cache: 'no-store' }),
        sinceIso ? Promise.resolve(null) : fetch(acknowledgedHistoryUrl, { cache: 'no-store' }),
      ]);
      if (!summaryRes.ok || !eventsRes.ok || (activeRes && !activeRes.ok) || (scopedRes && !scopedRes.ok) || (acknowledgedRes && !acknowledgedRes.ok)) throw new Error('Gate monitor API unavailable');
      const summaryJson = await summaryRes.json();
      const eventsJson = await eventsRes.json();
      const activeJson = activeRes ? await activeRes.json() : { events: [] };
      const scopedJson = scopedRes ? await scopedRes.json() : { events: [] };
      const acknowledgedJson = acknowledgedRes ? await acknowledgedRes.json() : { events: [] };
      const historyEvents: GateChangeEvent[] = Array.isArray(eventsJson.events) ? eventsJson.events : [];
      const activeEvents: GateChangeEvent[] = Array.isArray(activeJson.events) ? activeJson.events : [];
      const scopedHistoryEvents: GateChangeEvent[] = Array.isArray(scopedJson.events) ? scopedJson.events : [];
      const acknowledgedHistoryEvents: GateChangeEvent[] = Array.isArray(acknowledgedJson.events) ? acknowledgedJson.events : [];
      setSummary(summaryJson);
      if (!sinceIso) {
        // Active and acknowledged events can be older than the newest global history page, so merge them explicitly.
        const byId = new Map<string, GateChangeEvent>();
        for (const e of historyEvents) byId.set(e.eventId, e);
        for (const e of scopedHistoryEvents) byId.set(e.eventId, e);
        for (const e of acknowledgedHistoryEvents) byId.set(e.eventId, e);
        for (const e of activeEvents) byId.set(e.eventId, e);
        const merged = Array.from(byId.values())
          .sort((a, b) => (Date.parse(b.detectedAt) || 0) - (Date.parse(a.detectedAt) || 0));
        setEvents(merged);
        setDismissedAlertIds([]);
      } else {
        const incoming = historyEvents;
        setEvents((prev) => {
          const byId = new Map(prev.map((e) => [e.eventId, e]));
          for (const e of incoming) byId.set(e.eventId, e);
          return Array.from(byId.values())
            .sort((a, b) => (Date.parse(b.detectedAt) || 0) - (Date.parse(a.detectedAt) || 0))
            .slice(0, 5000);
        });
      }
      lastSyncRef.current = typeof summaryJson?.serverTime === 'string' && summaryJson.serverTime
        ? summaryJson.serverTime
        : new Date().toISOString();
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Could not load gate monitor');
    } finally {
      setRefreshing(false);
    }
  }, [userId, airlineFilter, terminalFilter, shiftFilter]);

  useEffect(() => {
    lastSyncRef.current = '';
    loadData(true);
    // WebSocket gate_change:update drives live refresh; this timer is a reconciliation fallback.
    const timer = setInterval(() => loadData(false), 30000);
    const clock = setInterval(() => setNowMs(Date.now()), 30000);
    const onWs = () => loadData(false);
    window.addEventListener('dxb:gate-change-ws', onWs);
    return () => {
      clearInterval(timer);
      clearInterval(clock);
      window.removeEventListener('dxb:gate-change-ws', onWs);
    };
  }, [loadData]);

  useEffect(() => {
    if (open) loadData(true);
  }, [open, loadData]);

  // Gate change alerts follow Airline/Terminal/Shift filters and only active flights inside the operational window.
  const scopedEvents = useMemo(() => {
    const now = nowMs;
    const fourHoursMs = 4 * 60 * 60 * 1000;
    const oneHourMs = 60 * 60 * 1000;
    return events.filter((e) => {
      if (!eventMatchesGateMonitorScope(e, airlineFilter, terminalFilter, shiftFilter, now)) return false;
      const scheduledRaw = String(e.scheduledTime || '').trim();
      const scheduledMs = scheduledRaw ? Date.parse(scheduledRaw) : NaN;
      if (Number.isFinite(scheduledMs)) {
        return scheduledMs >= now - oneHourMs && scheduledMs <= now + fourHoursMs;
      }
      const detectedMs = Date.parse(e.detectedAt);
      if (!Number.isFinite(detectedMs)) return false;
      return detectedMs >= now - fourHoursMs && detectedMs <= now + fourHoursMs;
    });
  }, [events, airlineFilter, terminalFilter, shiftFilter, nowMs]);

  const scopeLabel = useMemo(
    () => `${describeGateMonitorScope(airlineFilter, terminalFilter)} · ${describeShiftScope(shiftFilter, nowMs)} · Next 4 hours`,
    [airlineFilter, terminalFilter, shiftFilter, nowMs]
  );

  // Active alerts: genuine gate changes only, no terminal flights, no stand-only rows.
  const pendingEvents = useMemo(
    () => scopedEvents.filter((e) => !isAcknowledgedBy(e, userId) && isActiveGateChangeAlert(e, nowMs)),
    [scopedEvents, userId, nowMs]
  );

  // One active notification per flight. Every transition stays in history and in the group's event list.
  const alertGroups = useMemo(() => {
    const visiblePending = pendingEvents.filter((e) => !dismissedAlertIds.includes(e.eventId));
    return consolidateActiveGateAlerts(visiblePending);
  }, [pendingEvents, dismissedAlertIds]);

  const visibleAlertGroups = useMemo(() => alertGroups.slice(0, 2), [alertGroups]);
  const pendingFlightCount = alertGroups.length;

  // History source: lifecycle filter loads matching records from the server, including archived history.
  useEffect(() => {
    if (!open || lifecycleFilter === 'ALL') {
      setLifecycleRecords([]);
      setLifecycleLoading(false);
      return;
    }
    let cancelled = false;
    const run = async () => {
      try {
        setLifecycleLoading(true);
        const q =
          `lifecycle=${encodeURIComponent(lifecycleFilter)}&limit=500` +
          `&airline=${encodeURIComponent(String(airlineFilter))}` +
          `&terminal=${encodeURIComponent(String(terminalFilter))}` +
          `&shift=${encodeURIComponent(String(shiftFilter))}`;
        const res = await fetch(`/api/gate-monitor/events?${q}`, { cache: 'no-store' });
        if (!res.ok) throw new Error('Could not load lifecycle history');
        const json = await res.json();
        if (!cancelled) setLifecycleRecords(Array.isArray(json.events) ? json.events : []);
      } catch (err: any) {
        if (!cancelled) setError(err?.message || 'Could not load lifecycle history');
      } finally {
        if (!cancelled) setLifecycleLoading(false);
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [open, lifecycleFilter, airlineFilter, terminalFilter, shiftFilter, refreshCounter]);

  const historyEvents = useMemo(() => {
    if (lifecycleFilter === 'ALL') return scopedEvents;
    return lifecycleRecords.filter((e) =>
      eventMatchesGateMonitorScope(e, airlineFilter, terminalFilter, shiftFilter, nowMs)
    );
  }, [scopedEvents, lifecycleFilter, lifecycleRecords, airlineFilter, terminalFilter, shiftFilter, nowMs]);

  const visibleEvents = useMemo(() => {
    const q = searchText.trim().toUpperCase().replace(/\s+/g, '');
    const today = dxbDateString(new Date(nowMs).toISOString());
    return historyEvents.filter((e) => {
      if (lifecycleFilter !== 'ALL' && e.lifecycle !== lifecycleFilter) return false;
      if (filter === 'ARRIVALS' && e.operation !== 'ARRIVAL') return false;
      if (filter === 'DEPARTURES' && e.operation !== 'DEPARTURE') return false;
      if (filter === 'UNACKNOWLEDGED' && isAcknowledgedBy(e, userId)) return false;
      if (filter === 'ACKNOWLEDGED' && !isAcknowledgedBy(e, userId)) return false;
      if (filter === 'TODAY' && dxbDateString(e.detectedAt) !== today && e.operationalDate !== today) return false;
      if (q) {
        const haystack = [
          e.flightNumber,
          e.previousGate,
          e.newGate,
          e.previousStand,
          e.newStand,
          e.origin,
          e.destination,
        ].join('|').toUpperCase().replace(/\s+/g, '');
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [historyEvents, lifecycleFilter, filter, searchText, userId, nowMs]);

  // One acknowledgement path for single, grouped, and bulk actions. Only accepted events are dismissed.
  const acknowledgeEventIds = useCallback(async (eventIds: string[]) => {
    if (eventIds.length === 0) return;
    const results = await Promise.all(eventIds.map(async (eventId) => {
      try {
        const res = await fetch('/api/gate-monitor/acknowledge', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(currentUser?.id ? { 'x-operator-id': currentUser.id } : {}),
          },
          body: JSON.stringify({ eventId, userId, userName }),
        });
        let json: any = null;
        try {
          json = await res.json();
        } catch {
          json = null;
        }
        if (!res.ok || !json?.success) {
          return { eventId, ok: false, error: json?.error || `Server returned ${res.status}` };
        }
        return { eventId, ok: true, error: '' };
      } catch (err: any) {
        return { eventId, ok: false, error: err?.message || 'Network error' };
      }
    }));
    const succeededIds = results.filter((r) => r.ok).map((r) => r.eventId);
    const failed = results.filter((r) => !r.ok);
    if (succeededIds.length > 0) {
      setDismissedAlertIds((prev) => Array.from(new Set([...prev, ...succeededIds])));
    }
    await loadData(true);
    setRefreshCounter((c) => c + 1);
    if (failed.length > 0) {
      setError(eventIds.length === 1
        ? `Acknowledgement failed: ${failed[0].error}`
        : `${failed.length} of ${eventIds.length} acknowledgements failed: ${failed[0].error}`);
    } else {
      setError(null);
    }
  }, [currentUser?.id, loadData, userId, userName]);

  const handleAcknowledge = useCallback(async (eventId: string) => {
    setAckingId(eventId);
    try {
      await acknowledgeEventIds([eventId]);
    } finally {
      setAckingId(null);
    }
  }, [acknowledgeEventIds]);

  const handleAcknowledgeGroup = useCallback(async (groupKey: string, eventIds: string[]) => {
    if (eventIds.length === 0) return;
    setAckingGroupKey(groupKey);
    try {
      await acknowledgeEventIds(eventIds);
    } finally {
      setAckingGroupKey(null);
    }
  }, [acknowledgeEventIds]);

  const handleAcknowledgeAll = useCallback(async () => {
    const eventIds = pendingEvents.map((e) => e.eventId);
    if (eventIds.length === 0) return;
    setAckingAll(true);
    try {
      await acknowledgeEventIds(eventIds);
    } finally {
      setAckingAll(false);
    }
  }, [acknowledgeEventIds, pendingEvents]);

  const pendingCount = pendingEvents.length;

  const alertContent = visibleAlertGroups.length > 0 ? (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
      {visibleAlertGroups.map((group) => (
        <EventCard
          key={group.key}
          event={group.latestEvent}
          userId={userId}
          compact
          consolidation={group}
          acking={ackingGroupKey === group.key || group.events.some((e) => ackingId === e.eventId)}
          onAcknowledge={handleAcknowledge}
          onAcknowledgeMany={(ids) => handleAcknowledgeGroup(group.key, ids)}
        />
      ))}
      {pendingFlightCount > visibleAlertGroups.length && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="lg:col-span-2 justify-self-start text-xs font-mono font-bold px-3 py-1.5 scroll-mb-24 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] text-amber-400 cursor-pointer"
        >
          +{pendingFlightCount - visibleAlertGroups.length} more pending flight{pendingFlightCount - visibleAlertGroups.length === 1 ? '' : 's'}
        </button>
      )}
      {pendingEvents.length > 0 && (
        <button
          type="button"
          disabled={ackingAll}
          onClick={handleAcknowledgeAll}
          className="lg:col-span-2 justify-self-start text-xs font-mono font-bold px-3 py-1.5 scroll-mb-24 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white cursor-pointer"
        >
          {ackingAll ? 'Saving…' : `Acknowledge All (${pendingEvents.length})`}
        </button>
      )}
    </div>
  ) : null;

  const launcherButton = (
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-label={`Open Gate Change Monitor — ${pendingCount} pending acknowledgement${pendingCount === 1 ? '' : 's'}`}
      title={`Gate Change Monitor — ${pendingCount} pending`}
      className={`relative flex items-center justify-center p-2 sm:p-2.5 rounded-lg sm:rounded-xl border transition-all cursor-pointer shrink-0 ${
        pendingCount > 0
          ? 'bg-rose-600 hover:bg-rose-500 border-rose-400 text-white shadow-md shadow-rose-600/30'
          : 'bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border-[var(--theme-border)] text-[var(--theme-text)]'
      }`}
    >
      {pendingCount > 0 ? <BellRing className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-pulse" /> : <Bell className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
      <span className={`absolute -top-1 -right-1 sm:-top-1.5 sm:-right-1.5 min-w-[16px] h-[16px] sm:min-w-[18px] sm:h-[18px] px-1 rounded-full text-[9px] sm:text-[10px] font-mono font-bold leading-[16px] sm:leading-[18px] text-center ${
        pendingCount > 0 ? 'bg-white text-rose-600 shadow-sm' : 'bg-[var(--theme-badge-bg)] text-[var(--theme-text-secondary)]'
      }`}>
        {pendingCount}
      </span>
    </button>
  );

  return (
    <>
      {/* Pending gate-change alerts render inline above the panels, so they do not cover controls. */}
      {alertSlot && alertContent ? createPortal(<div className="mb-3 pb-24 sm:pb-4">{alertContent}</div>, alertSlot) : null}

      {/* Header launcher (renders only into the header slot; no floating fallback). */}
      {headerSlot ? createPortal(launcherButton, headerSlot) : null}

      {open && (
        <div className="fixed bottom-4 right-4 z-[95] w-[min(960px,calc(100vw-2rem))] h-[80vh] bg-[var(--theme-modal)] border border-[var(--theme-border)] rounded-2xl shadow-2xl flex flex-col overflow-hidden text-[var(--theme-text)]">
            {/* Header */}
            <div className="px-4 py-3 border-b border-[var(--theme-border)] bg-[var(--theme-toolbar)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <BellRing className="w-4 h-4 text-rose-400 shrink-0" />
                <h2 className="text-sm font-black font-mono truncate min-w-0">GATE CHANGE MONITOR</h2>
                {summary && (
                  <span className={`hidden sm:inline text-[10px] font-mono font-bold px-2 py-0.5 rounded border shrink-0 ${
                    summary.monitoringStatus === 'ACTIVE'
                      ? 'text-emerald-400 border-emerald-500/40 bg-emerald-500/10'
                      : 'text-rose-400 border-rose-500/40 bg-rose-500/10'
                  }`}>
                    {summary.monitoringStatus === 'ACTIVE' ? 'MONITORING ACTIVE' : 'GATE MONITORING UNAVAILABLE'}
                  </span>
                )}
                <span className="hidden md:inline text-[10px] font-mono font-bold px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-500 truncate" title={`Alerts follow main filters: ${scopeLabel}`}>
                  Scope: {scopeLabel}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setRefreshCounter((c) => c + 1);
                    loadData(true);
                  }}
                  className="min-h-[32px] px-2.5 rounded-lg bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">Refresh</span>
                </button>
                <button
                  type="button"
                  disabled={ackingAll || pendingEvents.length === 0}
                  onClick={handleAcknowledgeAll}
                  className="min-h-[32px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{ackingAll ? 'Saving…' : 'Acknowledge All'}</span>
                </button>
                <a
                  href="/api/gate-monitor/export"
                  download
                  className="min-h-[32px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Export Excel</span>
                </a>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close Gate Change Monitor"
                  className="min-h-[32px] min-w-[32px] rounded-lg hover:bg-[var(--theme-hover)] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {error && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-400 font-mono flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  {error}
                </div>
              )}

              {summary && summary.monitoringStatus === 'UNAVAILABLE' && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-400 font-mono">
                  GATE MONITORING UNAVAILABLE — no authorized feed update was received in the last 5 minutes. No changes are invented.
                </div>
              )}

              {/* Stats */}
              {summary && (
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                  {[
                    ['Monitored', summary.totalMonitored],
                    ['Arrivals', summary.arrivalsMonitored],
                    ['Departures', summary.departuresMonitored],
                    ['Gate / Stand Changes', scopedEvents.length],
                    ['Pending (Scope)', pendingCount],
                    ['Pending (All)', summary.pendingAcknowledgements],
                    ['Acknowledged', scopedEvents.filter((e) => isAcknowledgedBy(e, userId)).length],
                    ['Saved', summary.storageStatus],
                  ].map(([label, value]) => (
                    <div key={String(label)} className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)] p-2">
                      <div className="text-[10px] font-mono uppercase text-[var(--theme-text-secondary)]">{label}</div>
                      <div className="text-lg font-black font-mono">{value}</div>
                    </div>
                  ))}
                </div>
              )}

              {summary && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono text-[var(--theme-text-secondary)]">
                  <div>Last feed update: <strong className="text-[var(--theme-text)]">{formatDxbTime(summary.lastFeedAt)}</strong></div>
                  <div>Last database save: <strong className="text-[var(--theme-text)]">{formatDxbTime(summary.lastSaveAt)}</strong></div>
                  <div>Excel export: <strong className="text-[var(--theme-text)]">{summary.lastExcelExportAt ? formatDxbTime(summary.lastExcelExportAt) : 'On demand'}</strong></div>
                </div>
              )}

              {/* Filters */}
              <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                <div className="flex flex-wrap gap-1.5">
                  {(['ALL', 'ARRIVALS', 'DEPARTURES', 'UNACKNOWLEDGED', 'ACKNOWLEDGED', 'TODAY'] as MonitorFilter[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setFilter(f)}
                      className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-[11px] font-mono font-bold cursor-pointer ${
                        filter === f
                          ? 'bg-amber-500 text-[var(--theme-on-warning)] border-amber-400'
                          : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5 min-w-0 w-full sm:w-auto">
                  <select
                    aria-label="Filter history by lifecycle"
                    value={lifecycleFilter}
                    onChange={(e) => setLifecycleFilter(e.target.value as LifecycleFilter)}
                    className="flex-1 min-w-0 min-h-[34px] px-2 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)] text-xs font-mono font-bold text-[var(--theme-text)] cursor-pointer"
                  >
                    {LIFECYCLE_OPTIONS.map((state) => (
                      <option key={state} value={state}>
                        {state === 'ALL' ? 'All Lifecycles' : state}
                      </option>
                    ))}
                  </select>
                  <span
                    aria-label="Archived lifecycle count"
                    title="Archived records in the archive file"
                    className="shrink-0 inline-flex items-center min-h-[34px] px-2 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)] text-[10px] font-mono font-bold text-[var(--theme-text-secondary)] whitespace-nowrap"
                  >
                    ARCHIVED: {summary?.lifecycleCounts?.ARCHIVED ?? 0}
                  </span>
                </div>
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--theme-text-secondary)]" />
                  <input
                    type="text"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="Search flight or gate (e.g. EK38, B24)"
                    className="w-full min-h-[34px] pl-8 pr-2 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)] text-xs font-mono text-[var(--theme-text)]"
                  />
                </div>
              </div>

              {/* History list */}
              <div className="flex items-center gap-2 text-xs font-mono font-bold text-[var(--theme-text-secondary)]">
                <History className="w-4 h-4" />
                <span>
                  GATE CHANGE HISTORY ({visibleEvents.length})
                  {lifecycleFilter !== 'ALL' ? ` · ${lifecycleFilter}` : ''}
                  {lifecycleLoading ? ' · loading…' : ''}
                </span>
              </div>
              {visibleEvents.length === 0 ? (
                <div className="rounded-xl border border-[var(--theme-border)] p-8 text-center text-sm text-[var(--theme-text-secondary)]">
                  No {lifecycleFilter === 'ALL' ? 'gate changes' : lifecycleFilter.toLowerCase()} records match this filter or the selected scope ({scopeLabel}).
                </div>
              ) : (
                <div className="space-y-2">
                  {visibleEvents.map((event) => (
                    <EventCard
                      key={event.eventId}
                      event={event}
                      userId={userId}
                      acking={ackingId === event.eventId}
                      onAcknowledge={handleAcknowledge}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
      )}
    </>
  );
};
