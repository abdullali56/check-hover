import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { describeGateMonitorScope, eventMatchesGateMonitorScope } from '../utils/gateChangeScopeFilter';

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
  serverTime: string;
}

type MonitorFilter = 'ALL' | 'ARRIVALS' | 'DEPARTURES' | 'UNACKNOWLEDGED' | 'ACKNOWLEDGED' | 'TODAY';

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

function primaryGateLabel(event: GateChangeEvent): string {
  return event.previousGate || event.previousStand || '—';
}

function primaryNewGateLabel(event: GateChangeEvent): string {
  return event.newGate || event.newStand || '—';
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
}> = ({ event, userId, compact = false, acking, onAcknowledge }) => {
  const acked = isAcknowledgedBy(event, userId);
  const previousArea = resolveEventArea(event, event.previousGate, event.previousStand);
  const newArea = resolveEventArea(event, event.newGate, event.newStand);
  const gateChanged = event.previousGate !== event.newGate;
  const standChanged = event.previousStand !== event.newStand;
  const operationLabel = event.operation === 'ARRIVAL' ? 'ARRIVAL' : 'DEPARTURE';

  if (compact) {
    return (
      <div className="w-full bg-[var(--theme-card)] border-2 border-rose-500 rounded-2xl shadow-xl p-4 text-[var(--theme-text)]">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 text-rose-400 font-mono text-xs font-bold">
            <BellRing className="w-4 h-4 animate-pulse" />
            <span>{operationLabel} GATE CHANGED</span>
          </div>
          <span className="text-[10px] font-mono text-[var(--theme-text-secondary)]">{formatDxbTime(event.detectedAt)}</span>
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-3">
          <div className="text-xl font-black font-mono">{event.flightNumber}</div>
          <div className="text-xs font-mono text-[var(--theme-text-secondary)]">{event.operationalDate}</div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-lg bg-[var(--theme-card-secondary)] p-2">
            <div className="text-[10px] font-mono text-[var(--theme-text-secondary)]">PREVIOUS GATE</div>
            <div className="font-mono font-bold text-lg">{primaryGateLabel(event)}</div>
            <div className="text-[10px] text-[var(--theme-text-secondary)]">{previousArea}</div>
          </div>
          <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 p-2">
            <div className="text-[10px] font-mono text-rose-400">NEW GATE</div>
            <div className="font-mono font-black text-lg text-rose-400">{primaryNewGateLabel(event)}</div>
            <div className="text-[10px] text-[var(--theme-text-secondary)]">{newArea}</div>
          </div>
        </div>
        {standChanged && event.previousStand !== event.newStand && (
          <div className="mt-2 text-xs text-[var(--theme-text-secondary)] font-mono">
            Stand: {event.previousStand || 'Unassigned'} → {event.newStand || 'Unassigned'}
          </div>
        )}
        <div className="mt-2 text-[10px] font-mono text-amber-400">
          {acked ? 'ACKNOWLEDGED' : 'AWAITING ACKNOWLEDGEMENT'}
        </div>
        <button
          type="button"
          disabled={acking || acked}
          onClick={() => onAcknowledge(event.eventId)}
          className="mt-3 w-full min-h-[40px] rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Check className="w-4 h-4" />
          {acked ? 'ACKNOWLEDGED' : acking ? 'Saving…' : 'ACKNOWLEDGED'}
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
          </div>
          <div className="mt-1 text-xs text-[var(--theme-text-secondary)] font-mono">
            {event.operation === 'ARRIVAL' ? `From ${event.origin || '—'}` : `To ${event.destination || '—'}`}
          </div>
        </div>
        <div className="text-[10px] font-mono text-[var(--theme-text-secondary)]">{formatDxbTime(event.detectedAt)}</div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-mono">
        <span className="px-2 py-1 rounded bg-[var(--theme-badge-bg)] border border-[var(--theme-border)]">
          {gateChanged ? 'Gate' : 'Stand'}: <strong>{gateChanged ? (event.previousGate || 'Unassigned') : (event.previousStand || 'Unassigned')}</strong>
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
          {acked ? (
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
        {!acked && (
          <button
            type="button"
            disabled={acking}
            onClick={() => onAcknowledge(event.eventId)}
            className="min-h-[32px] px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            {acking ? 'Saving…' : 'ACKNOWLEDGED'}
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
  const [searchText, setSearchText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [ackingId, setAckingId] = useState<string | null>(null);
  const [ackingAll, setAckingAll] = useState(false);
  const [dismissedAlertIds, setDismissedAlertIds] = useState<string[]>([]);
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  const [alertSlot, setAlertSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setHeaderSlot(document.getElementById('gate-monitor-header-slot'));
    setAlertSlot(document.getElementById('gate-monitor-alert-slot'));
  }, []);

  const loadData = useCallback(async () => {
    try {
      setRefreshing(true);
      const [summaryRes, eventsRes] = await Promise.all([
        fetch(`/api/gate-monitor/summary?userId=${encodeURIComponent(userId)}`, { cache: 'no-store' }),
        fetch(`/api/gate-monitor/events?userId=${encodeURIComponent(userId)}`, { cache: 'no-store' }),
      ]);
      if (!summaryRes.ok || !eventsRes.ok) throw new Error('Gate monitor API unavailable');
      const summaryJson = await summaryRes.json();
      const eventsJson = await eventsRes.json();
      setSummary(summaryJson);
      const list: GateChangeEvent[] = Array.isArray(eventsJson.events) ? eventsJson.events : [];
      setEvents(list);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Could not load gate monitor');
    } finally {
      setRefreshing(false);
    }
  }, [userId]);

  useEffect(() => {
    loadData();
    const timer = setInterval(loadData, 8000);
    const onAlert = () => loadData();
    const onAck = () => loadData();
    window.addEventListener('dxb:gate-change-alert', onAlert);
    window.addEventListener('dxb:gate-change-acknowledged', onAck);
    return () => {
      clearInterval(timer);
      window.removeEventListener('dxb:gate-change-alert', onAlert);
      window.removeEventListener('dxb:gate-change-acknowledged', onAck);
    };
  }, [loadData]);

  // Gate change alerts follow Airline/Terminal filters and only flights within the next 4 hours.
  const scopedEvents = useMemo(() => {
    const now = Date.now();
    const fourHoursMs = 4 * 60 * 60 * 1000;
    const oneHourMs = 60 * 60 * 1000;
    return events.filter((e) => {
      if (!eventMatchesGateMonitorScope(e, airlineFilter, terminalFilter, 'ALL')) return false;
      const scheduledRaw = String(e.scheduledTime || '').trim();
      const scheduledMs = scheduledRaw ? Date.parse(scheduledRaw) : NaN;
      if (Number.isFinite(scheduledMs)) {
        return scheduledMs >= now - oneHourMs && scheduledMs <= now + fourHoursMs;
      }
      const detectedMs = Date.parse(e.detectedAt);
      if (!Number.isFinite(detectedMs)) return false;
      return detectedMs >= now - fourHoursMs && detectedMs <= now + fourHoursMs;
    });
  }, [events, airlineFilter, terminalFilter]);

  const scopeLabel = useMemo(
    () => `${describeGateMonitorScope(airlineFilter, terminalFilter)} · Next 4 hours`,
    [airlineFilter, terminalFilter]
  );

  const pendingEvents = useMemo(
    () => scopedEvents.filter((e) => !isAcknowledgedBy(e, userId)),
    [scopedEvents, userId]
  );

  const alertEvents = useMemo(
    () => pendingEvents.filter((e) => !dismissedAlertIds.includes(e.eventId)).slice(0, 2),
    [pendingEvents, dismissedAlertIds]
  );

  const visibleEvents = useMemo(() => {
    const q = searchText.trim().toUpperCase().replace(/\s+/g, '');
    const today = new Date().toISOString().slice(0, 10);
    return scopedEvents.filter((e) => {
      if (filter === 'ARRIVALS' && e.operation !== 'ARRIVAL') return false;
      if (filter === 'DEPARTURES' && e.operation !== 'DEPARTURE') return false;
      if (filter === 'UNACKNOWLEDGED' && isAcknowledgedBy(e, userId)) return false;
      if (filter === 'ACKNOWLEDGED' && !isAcknowledgedBy(e, userId)) return false;
      if (filter === 'TODAY' && e.detectedAt.slice(0, 10) !== today && e.operationalDate !== today) return false;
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
  }, [scopedEvents, filter, searchText, userId]);

  const handleAcknowledge = useCallback(async (eventId: string) => {
    try {
      setAckingId(eventId);
      const res = await fetch('/api/gate-monitor/acknowledge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(currentUser?.id ? { 'x-operator-id': currentUser.id } : {}),
        },
        body: JSON.stringify({ eventId, userId, userName }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Acknowledgement failed');
      setDismissedAlertIds((prev) => [...prev, eventId]);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Acknowledgement failed');
    } finally {
      setAckingId(null);
    }
  }, [currentUser?.id, loadData, userId, userName]);

  const handleAcknowledgeAll = useCallback(async () => {
    const targets = pendingEvents.filter((e) => !isAcknowledgedBy(e, userId));
    if (targets.length === 0) return;
    setAckingAll(true);
    try {
      await Promise.all(targets.map((e) => fetch('/api/gate-monitor/acknowledge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(currentUser?.id ? { 'x-operator-id': currentUser.id } : {}),
        },
        body: JSON.stringify({ eventId: e.eventId, userId, userName }),
      })));
      setDismissedAlertIds((prev) => [...prev, ...targets.map((e) => e.eventId)]);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Acknowledgement failed');
    } finally {
      setAckingAll(false);
    }
  }, [currentUser?.id, loadData, pendingEvents, userId, userName]);

  const pendingCount = pendingEvents.length;

  const alertContent = alertEvents.length > 0 ? (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
      {alertEvents.map((event) => (
        <EventCard
          key={event.eventId}
          event={event}
          userId={userId}
          compact
          acking={ackingId === event.eventId}
          onAcknowledge={handleAcknowledge}
        />
      ))}
      {pendingEvents.length > alertEvents.length && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="lg:col-span-2 justify-self-start text-xs font-mono font-bold px-3 py-1.5 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] text-amber-400 cursor-pointer"
        >
          +{pendingEvents.length - alertEvents.length} more pending gate changes
        </button>
      )}
      {pendingEvents.length > 0 && (
        <button
          type="button"
          disabled={ackingAll}
          onClick={handleAcknowledgeAll}
          className="lg:col-span-2 justify-self-start text-xs font-mono font-bold px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white cursor-pointer"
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
      className={`relative flex items-center justify-center w-[38px] h-[38px] rounded-xl border transition-all cursor-pointer shrink-0 ${
        pendingCount > 0
          ? 'bg-rose-600 hover:bg-rose-500 border-rose-400 text-white shadow-md shadow-rose-600/30'
          : 'bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border-[var(--theme-border)] text-[var(--theme-text)]'
      }`}
    >
      {pendingCount > 0 ? <BellRing className="w-4 h-4 animate-pulse" /> : <Bell className="w-4 h-4" />}
      <span className={`absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-mono font-bold leading-[18px] text-center ${
        pendingCount > 0 ? 'bg-white text-rose-600 shadow-sm' : 'bg-[var(--theme-badge-bg)] text-[var(--theme-text-secondary)]'
      }`}>
        {pendingCount}
      </span>
    </button>
  );

  return (
    <>
      {/* Pending gate-change alerts render inline above the panels, so they do not cover controls. */}
      {alertSlot && alertContent ? createPortal(<div className="mb-3">{alertContent}</div>, alertSlot) : null}

      {/* Header launcher (falls back to a fixed button only if the header slot is absent). */}
      {headerSlot
        ? createPortal(launcherButton, headerSlot)
        : <div className="fixed bottom-4 left-4 z-[95]">{launcherButton}</div>}

      {open && (
        <div className="fixed bottom-4 right-4 z-[95] w-[min(960px,calc(100vw-2rem))] h-[80vh] bg-[var(--theme-modal)] border border-[var(--theme-border)] rounded-2xl shadow-2xl flex flex-col overflow-hidden text-[var(--theme-text)]">
            {/* Header */}
            <div className="px-4 py-3 border-b border-[var(--theme-border)] bg-[var(--theme-toolbar)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <BellRing className="w-4 h-4 text-rose-400 shrink-0" />
                <h2 className="text-sm font-black font-mono truncate">GATE CHANGE MONITOR</h2>
                {summary && (
                  <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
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
                  onClick={loadData}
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
                  <span>Export Excel</span>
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
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                  {[
                    ['Monitored', summary.totalMonitored],
                    ['Arrivals', summary.arrivalsMonitored],
                    ['Departures', summary.departuresMonitored],
                    ['Gate Changes', scopedEvents.length],
                    ['Pending', pendingCount],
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
                <span>GATE CHANGE HISTORY ({visibleEvents.length})</span>
              </div>
              {visibleEvents.length === 0 ? (
                <div className="rounded-xl border border-[var(--theme-border)] p-8 text-center text-sm text-[var(--theme-text-secondary)]">
                  No gate changes match this filter or the selected scope ({scopeLabel}).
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
