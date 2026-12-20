import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import ExcelJS from 'exceljs';
import {
  eventMatchesGateMonitorScope,
  isActiveGateChangeAlert,
  isTerminalFlightStatus,
} from '../utils/gateChangeScopeFilter';

export type MonitorOperation = 'ARRIVAL' | 'DEPARTURE';
export type GateEventLifecycle = 'ACTIVE' | 'ACKNOWLEDGED' | 'SUPERSEDED' | 'EXPIRED' | 'ARCHIVED';
export const CURRENT_MONITOR_SCHEMA_VERSION = 2;

export interface GateLifecycleCounts {
  ACTIVE: number;
  ACKNOWLEDGED: number;
  SUPERSEDED: number;
  EXPIRED: number;
  ARCHIVED: number;
}

export interface GateMonitorMigrationReport {
  migratedAt: string;
  fromSchemaVersion: number;
  toSchemaVersion: number;
  backupPath: string;
  backupVerified: boolean;
  countsBefore: {
    totalEvents: number;
    snapshots: number;
    pendingStatus: number;
    acknowledgedStatus: number;
    terminalPendingEvents: number;
    duplicateIdenticalEvents: number;
    byLifecycle: Record<string, number>;
  };
  countsAfter: {
    totalEvents: number;
    snapshots: number;
    byLifecycle: GateLifecycleCounts;
  };
}

export interface FlightGateSnapshot {
  identityKey: string;
  sourceRecordId: string;
  flightNumber: string;
  operation: MonitorOperation;
  operationalDate: string;
  origin: string;
  destination: string;
  scheduledTime: string;
  gate: string;
  stand: string;
  initialGate: string;
  initialStand: string;
  terminal: string;
  flightStatus: string;
  sourceSystem: string;
  sourceUpdatedAt: string;
  firstSeenAt: string;
  lastSeenAt: string;
  lastUpdatedAt: string;
}

export interface GateChangeAcknowledgement {
  ackId: string;
  eventId: string;
  userId: string;
  userName: string;
  acknowledgedAt: string;
}

export interface FlightGateChangeEvent {
  eventId: string;
  identityKey: string;
  flightNumber: string;
  operation: MonitorOperation;
  operationalDate: string;
  scheduledTime: string;
  origin: string;
  destination: string;
  previousGate: string;
  newGate: string;
  previousStand: string;
  newStand: string;
  terminal: string;
  sourceEventTime: string;
  detectedAt: string;
  sourceSystem: string;
  sourceRecordId: string;
  sourceVersion: string;
  flightStatus?: string;
  lifecycle?: GateEventLifecycle;
  changeSequence: number;
  notificationStatus: 'PENDING' | 'ACKNOWLEDGED';
  acknowledgements: GateChangeAcknowledgement[];
}

export const DEFAULT_EVENT_RETENTION_DAYS = 7;
export const DEFAULT_SNAPSHOT_RETENTION_DAYS = 3;
const MAX_KEPT_EVENTS = 4000;

export interface GateMonitorOptions {
  eventRetentionDays?: number;
  snapshotRetentionDays?: number;
}

/** Dubai date (UTC+4) as YYYY-MM-DD for any ISO timestamp. */
export function toDxbDateString(iso?: string): string {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + 4 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function dxbDateDaysAgo(nowMs: number, days: number): string {
  return new Date(nowMs + 4 * 60 * 60 * 1000 - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

interface PersistedMonitorState {
  schemaVersion: number;
  snapshots: Record<string, FlightGateSnapshot>;
  events: FlightGateChangeEvent[];
  sequenceByKey: Record<string, number>;
  updatedAt: string;
  lastFeedAt: string;
  lastSaveAt: string;
  lastExcelExportAt: string;
  lastProcessingError: string;
  migrationReport?: GateMonitorMigrationReport;
}

export interface GateMonitorSummary {
  success: boolean;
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
  lifecycleCounts: GateLifecycleCounts;
  serverTime: string;
}

function createEmptyState(): PersistedMonitorState {
  const now = new Date().toISOString();
  return {
    schemaVersion: CURRENT_MONITOR_SCHEMA_VERSION,
    snapshots: {},
    events: [],
    sequenceByKey: {},
    updatedAt: now,
    lastFeedAt: '',
    lastSaveAt: '',
    lastExcelExportAt: '',
    lastProcessingError: '',
  };
}

function normalizeGateOrStand(raw: unknown): string {
  if (raw === undefined || raw === null) return '';
  const value = String(raw).trim().replace(/^(?:(?:gate|stand)\s*)+/i, '').replace(/\s+/g, '').toUpperCase();
  if (!value || value === '—' || value === '-' || value === 'N/A' || value === 'TBA') return '';
  return value;
}

function normalizeFlightNumber(raw: unknown): string {
  return String(raw || '').replace(/\s+/g, '').replace(/\s*Z$/i, '').trim().toUpperCase();
}

function parseOperationalDate(flight: any): string {
  const raw = flight?.scheduledOnblockTime || flight?.scheduledoffblockTime || flight?.scheduledOnBlockTime || flight?.estimatedOnBlockTime || flight?.lastUpdated;
  if (!raw) return 'UNKNOWN';
  const ms = Date.parse(String(raw));
  if (!Number.isFinite(ms)) return 'UNKNOWN';
  // Dubai operational date (UTC+4)
  return new Date(ms + 4 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function buildIdentityKey(flight: any, flightNumber: string, operation: MonitorOperation, operationalDate: string): string {
  const sourceId = String(flight?.aodbUniqueField || '').trim();
  if (sourceId) return `SRC:${sourceId}`;
  return `${flightNumber}|${operationalDate}|${operation}|DXB`;
}

function normalizeIncomingFlight(raw: any): FlightGateSnapshot | null {
  if (!raw) return null;
  const flag = String(raw.arrivalDepartureFlag || '').toUpperCase();
  const isArrival = flag === 'A' || raw.aviation === 'arrival';
  const isDeparture = flag === 'D' || raw.aviation === 'departure';
  if (!isArrival && !isDeparture) return null;
  const flightNumber = normalizeFlightNumber(raw.flightNumber);
  if (!flightNumber) return null;
  const gate = normalizeGateOrStand(raw.gateNumber);
  const stand = normalizeGateOrStand(raw.aircraftParkingPosition);
  // Skip empty assignments so a temporary feed gap never looks like a gate removal.
  if (!gate && !stand) return null;

  const operation: MonitorOperation = isArrival ? 'ARRIVAL' : 'DEPARTURE';
  const operationalDate = parseOperationalDate(raw);
  const identityKey = buildIdentityKey(raw, flightNumber, operation, operationalDate);
  const now = new Date().toISOString();
  const scheduledTime = operation === 'ARRIVAL'
    ? String(raw.scheduledOnblockTime || raw.estimatedOnBlockTime || '')
    : String(raw.scheduledoffblockTime || raw.scheduledOffBlockTime || raw.estimatedOffBlockTime || '');

  return {
    identityKey,
    sourceRecordId: String(raw.aodbUniqueField || ''),
    flightNumber,
    operation,
    operationalDate,
    origin: String(raw.origin_iata || raw.originName || ''),
    destination: String(raw.destination_iata || raw.destinationName || ''),
    scheduledTime,
    gate,
    stand,
    initialGate: gate,
    initialStand: stand,
    terminal: String(raw.aircraftTerminal || ''),
    flightStatus: String(raw.flightStatus || ''),
    sourceSystem: 'DXB Authorized Live Feed',
    sourceUpdatedAt: String(raw.lastUpdated || raw.createdDate || ''),
    firstSeenAt: now,
    lastSeenAt: now,
    lastUpdatedAt: now,
  };
}

function publicSnapshot(snapshot: FlightGateSnapshot) {
  return {
    operationalDate: snapshot.operationalDate,
    flightNumber: snapshot.flightNumber,
    operation: snapshot.operation,
    origin: snapshot.origin,
    destination: snapshot.destination,
    scheduledTime: snapshot.scheduledTime,
    initialGate: snapshot.initialGate || snapshot.gate,
    currentGate: snapshot.gate,
    gateStatus: snapshot.gate ? 'ASSIGNED' : 'UNASSIGNED',
    initialStand: snapshot.initialStand || snapshot.stand,
    currentStand: snapshot.stand,
    standStatus: snapshot.stand ? 'ASSIGNED' : 'UNASSIGNED',
    flightStatus: snapshot.flightStatus,
    sourceRecordId: snapshot.sourceRecordId,
    lastUpdated: snapshot.lastUpdatedAt,
  };
}

export class GateChangeMonitor {
  private filePath: string;
  private archivePath: string;
  private state: PersistedMonitorState;
  private storageOk = true;
  private eventRetentionDays: number;
  private snapshotRetentionDays: number;

  constructor(filePath: string, options: GateMonitorOptions = {}) {
    this.filePath = filePath;
    this.archivePath = filePath.replace(/\.json$/i, '') + '-archive.jsonl';
    this.eventRetentionDays = Number.isFinite(options.eventRetentionDays) ? Number(options.eventRetentionDays) : DEFAULT_EVENT_RETENTION_DAYS;
    this.snapshotRetentionDays = Number.isFinite(options.snapshotRetentionDays) ? Number(options.snapshotRetentionDays) : DEFAULT_SNAPSHOT_RETENTION_DAYS;
    this.state = createEmptyState();
    this.loadState();
  }

  private countLifecycles(): GateLifecycleCounts {
    const counts: GateLifecycleCounts = { ACTIVE: 0, ACKNOWLEDGED: 0, SUPERSEDED: 0, EXPIRED: 0, ARCHIVED: 0 };
    for (const event of this.state.events) {
      const lifecycle = event.lifecycle;
      if (lifecycle && lifecycle in counts) counts[lifecycle]++;
    }
    // Archived events leave live state; count them from the archive file for the ARCHIVED total.
    counts.ARCHIVED += this.readArchivedEvents().length;
    return counts;
  }

  /**
   * Recalculate lifecycle state for stored events. History is never removed here.
   * ACTIVE uses the same 4-hour genuine gate-change rule as pending alerts:
   * gate changed, non-terminal, and scheduled inside the active operational window.
   */
  private refreshLifecycles(nowMs: number = Date.now()): boolean {
    let changed = false;
    const latestByKey = new Map<string, FlightGateChangeEvent>();
    for (const event of this.state.events) {
      const detectedMs = Date.parse(event.detectedAt) || 0;
      const current = latestByKey.get(event.identityKey);
      if (!current || detectedMs >= (Date.parse(current.detectedAt) || 0)) {
        latestByKey.set(event.identityKey, event);
      }
    }
    for (const event of this.state.events) {
      if (event.lifecycle === 'ARCHIVED') continue;
      const snapshot = this.state.snapshots[event.identityKey];
      const status = event.flightStatus || snapshot?.flightStatus || '';
      const acknowledged = event.acknowledgements.length > 0 || event.notificationStatus === 'ACKNOWLEDGED';
      const latest = latestByKey.get(event.identityKey) === event;
      let next: GateEventLifecycle;
      if (acknowledged) next = 'ACKNOWLEDGED';
      else if (isTerminalFlightStatus(status)) next = 'EXPIRED';
      else if (!latest) next = 'SUPERSEDED';
      else if (!isActiveGateChangeAlert(event, nowMs)) next = 'EXPIRED';
      else next = 'ACTIVE';
      if (event.lifecycle !== next) {
        event.lifecycle = next;
        changed = true;
      }
    }
    return changed;
  }

  private migrateStateIfNeeded(raw: any, rawText: string): void {
    const fromSchemaVersion = Number(raw?.schemaVersion) || 1;
    const needsMigration = fromSchemaVersion < CURRENT_MONITOR_SCHEMA_VERSION || this.state.events.some((e) => !e.lifecycle);
    if (!needsMigration) return;

    const eventsBefore = [...this.state.events];
    const totalEventsBefore = eventsBefore.length;
    const snapshotsBefore = Object.keys(this.state.snapshots).length;
    const terminalPendingEvents = eventsBefore.filter((e) => {
      const snapshot = this.state.snapshots[e.identityKey];
      const status = e.flightStatus || snapshot?.flightStatus || '';
      return e.notificationStatus === 'PENDING' && e.acknowledgements.length === 0 && isTerminalFlightStatus(status);
    }).length;
    const signatureCounts = new Map<string, number>();
    for (const e of eventsBefore) {
      const sig = `${e.identityKey}|${e.previousGate || ''}>${e.newGate || ''}|${e.previousStand || ''}>${e.newStand || ''}`;
      signatureCounts.set(sig, (signatureCounts.get(sig) || 0) + 1);
    }
    let duplicateIdenticalEvents = 0;
    for (const count of signatureCounts.values()) duplicateIdenticalEvents += Math.max(0, count - 1);
    const lifecycleBefore: Record<string, number> = {};
    for (const e of eventsBefore) {
      const key = e.lifecycle || 'UNCLASSIFIED';
      lifecycleBefore[key] = (lifecycleBefore[key] || 0) + 1;
    }

    // Verified backup before any write.
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = `${this.filePath.replace(/\.json$/i, '')}.backup-${stamp}.json`;
    let backupVerified = false;
    try {
      const dir = path.dirname(backupPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(backupPath, rawText, 'utf-8');
      const backupRaw = JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
      backupVerified = Array.isArray(backupRaw?.events) && backupRaw.events.length === totalEventsBefore;
    } catch (err: any) {
      // Do not write migrated state when the backup cannot be verified.
      this.state.lastProcessingError = `Gate monitor migration skipped: backup failed: ${err?.message || err}`;
      return;
    }
    if (!backupVerified) {
      this.state.lastProcessingError = 'Gate monitor migration skipped: backup verification failed.';
      return;
    }

    this.state.schemaVersion = CURRENT_MONITOR_SCHEMA_VERSION;
    this.refreshLifecycles();
    const countsAfter = this.countLifecycles();
    const report: GateMonitorMigrationReport = {
      migratedAt: new Date().toISOString(),
      fromSchemaVersion,
      toSchemaVersion: CURRENT_MONITOR_SCHEMA_VERSION,
      backupPath,
      backupVerified,
      countsBefore: {
        totalEvents: totalEventsBefore,
        snapshots: snapshotsBefore,
        pendingStatus: eventsBefore.filter((e) => e.notificationStatus === 'PENDING').length,
        acknowledgedStatus: eventsBefore.filter((e) => e.notificationStatus === 'ACKNOWLEDGED').length,
        terminalPendingEvents,
        duplicateIdenticalEvents,
        byLifecycle: lifecycleBefore,
      },
      countsAfter: {
        totalEvents: this.state.events.length,
        snapshots: Object.keys(this.state.snapshots).length,
        byLifecycle: countsAfter,
      },
    };
    this.state.migrationReport = report;
    try {
      this.saveState();
      console.log('[Gate Monitor] Lifecycle migration complete', JSON.stringify({ backupPath, before: report.countsBefore, after: report.countsAfter }));
    } catch (err: any) {
      this.state.lastProcessingError = `Gate monitor migration save failed: ${err?.message || err}`;
    }
  }

  public getMigrationReport(): GateMonitorMigrationReport | null {
    return this.state.migrationReport || null;
  }

  private loadState(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const rawText = fs.readFileSync(this.filePath, 'utf-8');
      const raw = JSON.parse(rawText);
      if (!raw || typeof raw !== 'object') return;
      const { recentChanges: _legacyRecentChanges, ...rawState } = raw;
      this.state = {
        ...createEmptyState(),
        ...rawState,
        snapshots: raw.snapshots && typeof raw.snapshots === 'object' ? raw.snapshots : {},
        events: Array.isArray(raw.events) ? raw.events : [],
        sequenceByKey: raw.sequenceByKey && typeof raw.sequenceByKey === 'object' ? raw.sequenceByKey : {},
      };
      // Backfill scheduled time and flight status for older events from the saved flight snapshot.
      for (const event of this.state.events) {
        const snapshot = this.state.snapshots[event.identityKey];
        if (!event.scheduledTime) {
          event.scheduledTime = snapshot?.scheduledTime || '';
        }
        if (!event.flightStatus && snapshot?.flightStatus) {
          event.flightStatus = snapshot.flightStatus;
        }
      }
      this.migrateStateIfNeeded(raw, rawText);
      if (this.refreshLifecycles()) {
        try {
          this.saveState();
        } catch {}
      }
    } catch (err: any) {
      this.storageOk = false;
      this.state = createEmptyState();
      this.state.lastProcessingError = `Failed to load gate monitor data: ${err?.message || err}`;
    }
  }

  private saveState(): void {
    const now = new Date().toISOString();
    this.state.updatedAt = now;
    this.state.lastSaveAt = now;
    const dir = path.dirname(this.filePath);
    const payload = JSON.stringify(this.state, null, 2);
    const tmpFile = `${this.filePath}.tmp`;
    let lastError: any = null;
    try {
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          fs.writeFileSync(tmpFile, payload, 'utf-8');
          fs.renameSync(tmpFile, this.filePath);
          this.storageOk = true;
          return;
        } catch (err: any) {
          lastError = err;
          try {
            if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
          } catch {}
          // Brief synchronous backoff for transient Windows file locks.
          try {
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
          } catch {}
        }
      }
      // Final fallback: write directly if atomic rename keeps failing.
      fs.writeFileSync(this.filePath, payload, 'utf-8');
      this.storageOk = true;
    } catch (err: any) {
      this.storageOk = false;
      this.state.lastProcessingError = `Failed to save gate monitor data: ${err?.message || lastError?.message || err}`;
      throw err;
    }
  }

  public processFlights(flights: any[]): FlightGateChangeEvent[] {
    if (!Array.isArray(flights) || flights.length === 0) return [];
    const created: FlightGateChangeEvent[] = [];
    const nowIso = new Date().toISOString();
    let changed = false;

    for (const raw of flights) {
      const next = normalizeIncomingFlight(raw);
      if (!next) continue;
      const previous = this.state.snapshots[next.identityKey];

      if (!previous) {
        this.state.snapshots[next.identityKey] = next;
        changed = true;
        continue;
      }

      const gateChanged = previous.gate !== next.gate;
      const standChanged = previous.stand !== next.stand;
      // Keep saved events aware of the current flight status so alerts hide terminal flights.
      if (next.flightStatus) {
        for (const event of this.state.events) {
          if (event.identityKey === next.identityKey && event.flightStatus !== next.flightStatus) {
            event.flightStatus = next.flightStatus;
            changed = true;
          }
        }
      }

      // Departed, arrived, and cancelled flights never create new alerts.
      // Every genuine transition for active flights is recorded in history; repeated changes are grouped in the UI.
      if ((gateChanged || standChanged) && !isTerminalFlightStatus(next.flightStatus)) {
        const nextSequence = (this.state.sequenceByKey[next.identityKey] || 0) + 1;
        this.state.sequenceByKey[next.identityKey] = nextSequence;
        const event: FlightGateChangeEvent = {
          eventId: `GCE-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
          identityKey: next.identityKey,
          flightNumber: next.flightNumber,
          operation: next.operation,
          operationalDate: next.operationalDate,
          scheduledTime: next.scheduledTime,
          origin: next.origin,
          destination: next.destination,
          previousGate: previous.gate,
          newGate: next.gate,
          previousStand: previous.stand,
          newStand: next.stand,
          terminal: next.terminal,
          sourceEventTime: next.sourceUpdatedAt,
          detectedAt: nowIso,
          sourceSystem: next.sourceSystem,
          sourceRecordId: next.sourceRecordId,
          sourceVersion: next.sourceUpdatedAt,
          flightStatus: next.flightStatus,
          lifecycle: 'ACTIVE',
          changeSequence: nextSequence,
          notificationStatus: 'PENDING',
          acknowledgements: [],
        };
        this.state.events.push(event);
        created.push(event);
      }

      this.state.snapshots[next.identityKey] = {
        ...next,
        initialGate: previous.initialGate || previous.gate || next.gate,
        initialStand: previous.initialStand || previous.stand || next.stand,
        firstSeenAt: previous.firstSeenAt || next.firstSeenAt,
      };
      changed = true;
    }

    if (this.refreshLifecycles()) changed = true;
    this.state.lastFeedAt = nowIso;
    const lastSaveMs = this.state.lastSaveAt ? Date.parse(this.state.lastSaveAt) : 0;
    const saveDue = !Number.isFinite(lastSaveMs) || Date.now() - lastSaveMs > 5 * 60 * 1000;
    if (changed || created.length > 0 || saveDue) {
      try {
        this.saveState();
      } catch {
        // Storage failure is kept in state for the summary endpoint.
      }
    }
    return created;
  }

  /**
   * Remove stale events and snapshots. Removed events are appended to a JSONL archive file
   * next to the main data file so records are kept without slowing every poll.
   */
  public pruneOldData(nowMs: number = Date.now()): { archivedEvents: number; removedSnapshots: number } {
    const eventCutoffDxb = dxbDateDaysAgo(nowMs, this.eventRetentionDays);
    const snapshotCutoffDxb = dxbDateDaysAgo(nowMs, this.snapshotRetentionDays);

    const keepEvents: FlightGateChangeEvent[] = [];
    const archived: FlightGateChangeEvent[] = [];

    for (const event of this.state.events) {
      const refDate = event.operationalDate && event.operationalDate !== 'UNKNOWN'
        ? event.operationalDate
        : toDxbDateString(event.detectedAt);
      if (refDate && refDate < eventCutoffDxb) archived.push(event);
      else keepEvents.push(event);
    }

    // Cap total kept events; archive the oldest first.
    if (keepEvents.length > MAX_KEPT_EVENTS) {
      const sorted = [...keepEvents].sort((a, b) => (Date.parse(a.detectedAt) || 0) - (Date.parse(b.detectedAt) || 0));
      const excess = keepEvents.length - MAX_KEPT_EVENTS;
      const archiveIds = new Set(sorted.slice(0, excess).map((e) => e.eventId));
      for (const event of sorted.slice(0, excess)) archived.push(event);
      keepEvents.length = 0;
      for (const event of this.state.events) {
        if (!archiveIds.has(event.eventId)) keepEvents.push(event);
      }
    }

    const keptSnapshots: Record<string, FlightGateSnapshot> = {};
    const snapshotCutoffMs = Date.parse(`${snapshotCutoffDxb}T00:00:00+04:00`);
    let removedSnapshots = 0;
    for (const [key, snapshot] of Object.entries(this.state.snapshots)) {
      const oldDate = snapshot.operationalDate && snapshot.operationalDate !== 'UNKNOWN' && snapshot.operationalDate < snapshotCutoffDxb;
      const staleSeen = Number.isFinite(snapshotCutoffMs) && Number.isFinite(Date.parse(snapshot.lastSeenAt)) && Date.parse(snapshot.lastSeenAt) < snapshotCutoffMs;
      if (oldDate || staleSeen) {
        removedSnapshots++;
      } else {
        keptSnapshots[key] = snapshot;
      }
    }

    if (archived.length === 0 && removedSnapshots === 0) {
      return { archivedEvents: 0, removedSnapshots: 0 };
    }

    if (archived.length > 0) {
      for (const event of archived) event.lifecycle = 'ARCHIVED';
      try {
        const dir = path.dirname(this.archivePath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        const lines = archived.map((event) => JSON.stringify(event)).join('\n') + '\n';
        fs.appendFileSync(this.archivePath, lines, 'utf-8');
      } catch (err: any) {
        this.state.lastProcessingError = `Failed to archive gate monitor data: ${err?.message || err}`;
      }
    }

    this.state.events = keepEvents;
    this.state.snapshots = keptSnapshots;
    const liveKeys = new Set<string>([
      ...Object.keys(keptSnapshots),
      ...keepEvents.map((e) => e.identityKey),
    ]);
    for (const key of Object.keys(this.state.sequenceByKey)) {
      if (!liveKeys.has(key)) delete this.state.sequenceByKey[key];
    }
    this.refreshLifecycles(nowMs);

    try {
      this.saveState();
    } catch {
      // Storage failure stays visible through the summary endpoint.
    }
    return { archivedEvents: archived.length, removedSnapshots };
  }

  public getSummary(userId?: string, filters: { airline?: string; terminal?: string; shift?: string } = {}): GateMonitorSummary {
    const snapshots = Object.values(this.state.snapshots);
    const events = this.state.events;
    const normalizedUser = String(userId || '').trim();
    const nowMs = Date.now();
    const hasScope = Boolean(filters.airline || filters.terminal || filters.shift);
    // Pending uses the same active gate-change rule as the scoped UI count:
    // genuine gate change, non-terminal flight status, active time window, optional airline/terminal/shift scope.
    const activeGateEvents = events.filter((e) => {
      if (!isActiveGateChangeAlert(e, nowMs)) return false;
      if (hasScope && !eventMatchesGateMonitorScope(e, filters.airline || 'ALL', filters.terminal || 'ALL', filters.shift || 'ALL', nowMs)) return false;
      return true;
    });
    const pending = normalizedUser
      ? activeGateEvents.filter((e) => !e.acknowledgements.some((a) => a.userId === normalizedUser)).length
      : activeGateEvents.filter((e) => e.notificationStatus === 'PENDING').length;
    const acknowledged = events.filter((e) => e.acknowledgements.length > 0).length;
    const lastFeedMs = this.state.lastFeedAt ? Date.parse(this.state.lastFeedAt) : 0;
    const monitoringActive = lastFeedMs > 0 && Date.now() - lastFeedMs <= 5 * 60 * 1000;

    return {
      success: true,
      totalMonitored: snapshots.length,
      arrivalsMonitored: snapshots.filter((s) => s.operation === 'ARRIVAL').length,
      departuresMonitored: snapshots.filter((s) => s.operation === 'DEPARTURE').length,
      gateChangesDetected: events.length,
      pendingAcknowledgements: pending,
      acknowledgedChanges: acknowledged,
      lastFeedAt: this.state.lastFeedAt,
      lastSaveAt: this.state.lastSaveAt,
      lastExcelExportAt: this.state.lastExcelExportAt,
      monitoringStatus: monitoringActive ? 'ACTIVE' : 'UNAVAILABLE',
      storageStatus: this.storageOk ? 'OK' : 'ERROR',
      lastProcessingError: this.state.lastProcessingError,
      lifecycleCounts: this.countLifecycles(),
      serverTime: new Date().toISOString(),
    };
  }

  private readArchivedEvents(): FlightGateChangeEvent[] {
    try {
      if (!fs.existsSync(this.archivePath)) return [];
      const lines = fs.readFileSync(this.archivePath, 'utf-8').split('\n').filter(Boolean);
      const events: FlightGateChangeEvent[] = [];
      for (const line of lines) {
        try {
          const parsed = JSON.parse(line);
          if (parsed && typeof parsed === 'object' && parsed.eventId) events.push(parsed);
        } catch {
          // Skip a damaged archive line instead of failing the whole history view.
        }
      }
      return events;
    } catch {
      return [];
    }
  }

  public getEvents(filters: {
    operation?: string;
    status?: string;
    flight?: string;
    gate?: string;
    date?: string;
    userId?: string;
    since?: string;
    limit?: number;
    airline?: string;
    terminal?: string;
    shift?: string;
    activeOnly?: boolean;
    lifecycle?: string;
    page?: number;
    pageSize?: number;
  } = {}): FlightGateChangeEvent[] {
    const lifecycleFilter = String(filters.lifecycle || '').toUpperCase();
    const flight = String(filters.flight || '').toUpperCase().replace(/\s+/g, '');
    const gate = normalizeGateOrStand(filters.gate || '');
    const operation = String(filters.operation || '').toUpperCase();
    const status = String(filters.status || '').toUpperCase();
    const date = String(filters.date || '').trim();
    const userId = String(filters.userId || '').trim();
    const sinceMs = filters.since ? Date.parse(filters.since) : NaN;
    const nowMs = Date.now();
    const limit = Number.isFinite(Number(filters.limit)) && Number(filters.limit) > 0 ? Math.min(Number(filters.limit), 5000) : 0;
    const page = Number.isFinite(Number(filters.page)) && Number(filters.page) > 0 ? Math.floor(Number(filters.page)) : 0;
    const pageSize = Number.isFinite(Number(filters.pageSize)) && Number(filters.pageSize) > 0 ? Math.min(Math.floor(Number(filters.pageSize)), 500) : 0;

    // Archived events moved out of live state; read them from the archive file on demand.
    const sourceEvents = lifecycleFilter === 'ARCHIVED' ? this.readArchivedEvents() : this.state.events;
    const matched = [...sourceEvents]
      .filter((e) => {
        if (lifecycleFilter && (e.lifecycle || '') !== lifecycleFilter) return false;
        if (filters.airline || filters.terminal || filters.shift) {
          if (!eventMatchesGateMonitorScope(e, filters.airline || 'ALL', filters.terminal || 'ALL', filters.shift || 'ALL', nowMs)) return false;
        }
        if (filters.activeOnly) {
          if (!isActiveGateChangeAlert(e, nowMs)) return false;
          if (userId && e.acknowledgements.some((a) => a.userId === userId)) return false;
        }
        if (Number.isFinite(sinceMs)) {
          const detectedMs = Date.parse(e.detectedAt);
          const changedAfter = Number.isFinite(detectedMs) && detectedMs >= sinceMs;
          const ackAfter = e.acknowledgements.some((a) => {
            const ackMs = Date.parse(a.acknowledgedAt);
            return Number.isFinite(ackMs) && ackMs >= sinceMs;
          });
          if (!changedAfter && !ackAfter) return false;
        }
        if (operation && e.operation !== operation && !(operation === 'ARRIVALS' && e.operation === 'ARRIVAL') && !(operation === 'DEPARTURES' && e.operation === 'DEPARTURE')) return false;
        if (status === 'UNACKNOWLEDGED') {
          const pendingForUser = userId ? !e.acknowledgements.some((a) => a.userId === userId) : e.notificationStatus === 'PENDING';
          if (!pendingForUser) return false;
        }
        if (status === 'ACKNOWLEDGED') {
          const ackedForUser = userId ? e.acknowledgements.some((a) => a.userId === userId) : e.acknowledgements.length > 0;
          if (!ackedForUser) return false;
        }
        if (flight && !normalizeFlightNumber(e.flightNumber).includes(flight)) return false;
        if (gate && normalizeGateOrStand(e.previousGate) !== gate && normalizeGateOrStand(e.newGate) !== gate && normalizeGateOrStand(e.previousStand) !== gate && normalizeGateOrStand(e.newStand) !== gate) return false;
        if (date && e.operationalDate !== date && toDxbDateString(e.detectedAt) !== date) return false;
        return true;
      })
      .sort((a, b) => (Date.parse(b.detectedAt) || 0) - (Date.parse(a.detectedAt) || 0));
    if (pageSize > 0) {
      const start = page > 0 ? (page - 1) * pageSize : 0;
      return matched.slice(start, start + pageSize);
    }
    return limit > 0 ? matched.slice(0, limit) : matched;
  }

  public acknowledge(eventId: string, userId: string, userName: string): { success: boolean; error?: string; event?: FlightGateChangeEvent; acknowledgement?: GateChangeAcknowledgement } {
    const cleanEventId = String(eventId || '').trim();
    const cleanUserId = String(userId || '').trim();
    const cleanUserName = String(userName || '').trim();
    if (!cleanEventId) return { success: false, error: 'Event ID is required.' };
    if (!cleanUserId || !cleanUserName) return { success: false, error: 'User identity is required to acknowledge an alert.' };
    const event = this.state.events.find((e) => e.eventId === cleanEventId);
    if (!event) return { success: false, error: 'Gate change event not found.' };

    const existing = event.acknowledgements.find((a) => a.userId === cleanUserId);
    if (existing) {
      return { success: true, event, acknowledgement: existing };
    }

    const acknowledgement: GateChangeAcknowledgement = {
      ackId: `ACK-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      eventId: event.eventId,
      userId: cleanUserId,
      userName: cleanUserName,
      acknowledgedAt: new Date().toISOString(),
    };
    event.acknowledgements.push(acknowledgement);
    event.notificationStatus = 'ACKNOWLEDGED';
    this.refreshLifecycles();
    try {
      this.saveState();
    } catch {
      return { success: false, error: 'Could not save acknowledgement.' };
    }
    return { success: true, event, acknowledgement };
  }

  public getSnapshots(): FlightGateSnapshot[] {
    return Object.values(this.state.snapshots);
  }

  public async buildExcelWorkbook(): Promise<ExcelJS.Workbook> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'DXB OPS Gate Change Monitoring Agent';
    workbook.created = new Date();

    // Sheet 1: ALL FLIGHT RECORDS
    const flightsSheet = workbook.addWorksheet('ALL FLIGHT RECORDS');
    flightsSheet.columns = [
      { header: 'Operational Date', key: 'operationalDate', width: 16 },
      { header: 'Flight Number', key: 'flightNumber', width: 15 },
      { header: 'Arrival/Departure', key: 'operation', width: 18 },
      { header: 'Origin/Destination', key: 'route', width: 22 },
      { header: 'STA/STD (UTC)', key: 'scheduledTime', width: 22 },
      { header: 'Initial Gate', key: 'initialGate', width: 13 },
      { header: 'Current Gate', key: 'currentGate', width: 13 },
      { header: 'Initial Stand', key: 'initialStand', width: 13 },
      { header: 'Current Stand', key: 'currentStand', width: 13 },
      { header: 'Gate Status', key: 'gateStatus', width: 13 },
      { header: 'Stand Status', key: 'standStatus', width: 13 },
      { header: 'Flight Status', key: 'flightStatus', width: 16 },
      { header: 'Last Updated', key: 'lastUpdated', width: 24 },
      { header: 'Source Reference', key: 'sourceRecordId', width: 18 },
    ];
    flightsSheet.getRow(1).font = { bold: true };
    const snapshots = this.getSnapshots().sort((a, b) => {
      if (a.operationalDate !== b.operationalDate) return b.operationalDate.localeCompare(a.operationalDate);
      return a.flightNumber.localeCompare(b.flightNumber);
    });
    for (const snapshot of snapshots) {
      flightsSheet.addRow({
        ...publicSnapshot(snapshot),
        route: snapshot.operation === 'ARRIVAL' ? snapshot.origin : snapshot.destination,
      });
    }

    // Sheet 2: GATE CHANGE HISTORY
    const changesSheet = workbook.addWorksheet('GATE CHANGE HISTORY');
    changesSheet.columns = [
      { header: 'Event ID', key: 'eventId', width: 30 },
      { header: 'Detected At (UTC)', key: 'detectedAt', width: 24 },
      { header: 'Operational Date', key: 'operationalDate', width: 16 },
      { header: 'Flight Number', key: 'flightNumber', width: 15 },
      { header: 'Operation', key: 'operation', width: 12 },
      { header: 'Old Gate', key: 'previousGate', width: 12 },
      { header: 'New Gate', key: 'newGate', width: 12 },
      { header: 'Old Stand', key: 'previousStand', width: 12 },
      { header: 'New Stand', key: 'newStand', width: 12 },
      { header: 'Change #', key: 'changeSequence', width: 10 },
      { header: 'Notification Status', key: 'notificationStatus', width: 20 },
      { header: 'Source Event Time', key: 'sourceEventTime', width: 24 },
      { header: 'Source Record', key: 'sourceRecordId', width: 18 },
      { header: 'Lifecycle', key: 'lifecycle', width: 14 },
    ];
    changesSheet.getRow(1).font = { bold: true };
    const chronological = [...this.state.events].sort((a, b) => (Date.parse(a.detectedAt) || 0) - (Date.parse(b.detectedAt) || 0));
    for (const event of chronological) {
      changesSheet.addRow({
        eventId: event.eventId,
        detectedAt: event.detectedAt,
        operationalDate: event.operationalDate,
        flightNumber: event.flightNumber,
        operation: event.operation,
        previousGate: event.previousGate,
        newGate: event.newGate,
        previousStand: event.previousStand,
        newStand: event.newStand,
        changeSequence: event.changeSequence,
        notificationStatus: event.acknowledgements.length > 0 ? 'ACKNOWLEDGED' : 'PENDING',
        sourceEventTime: event.sourceEventTime,
        sourceRecordId: event.sourceRecordId,
        lifecycle: event.lifecycle || '',
      });
    }

    // Sheet 3: ACKNOWLEDGEMENT LOG
    const ackSheet = workbook.addWorksheet('ACKNOWLEDGEMENT LOG');
    ackSheet.columns = [
      { header: 'Event ID', key: 'eventId', width: 30 },
      { header: 'Flight Number', key: 'flightNumber', width: 15 },
      { header: 'Operation', key: 'operation', width: 12 },
      { header: 'Old Gate', key: 'previousGate', width: 12 },
      { header: 'New Gate', key: 'newGate', width: 12 },
      { header: 'Notification Created At (UTC)', key: 'createdAt', width: 24 },
      { header: 'Acknowledged By', key: 'acknowledgedBy', width: 22 },
      { header: 'User ID', key: 'userId', width: 24 },
      { header: 'Acknowledged At (UTC)', key: 'acknowledgedAt', width: 24 },
      { header: 'Notification Status', key: 'status', width: 18 },
      { header: 'Lifecycle', key: 'lifecycle', width: 14 },
    ];
    ackSheet.getRow(1).font = { bold: true };
    for (const event of chronological) {
      if (event.acknowledgements.length === 0) {
        ackSheet.addRow({
          eventId: event.eventId,
          flightNumber: event.flightNumber,
          operation: event.operation,
          previousGate: event.previousGate,
          newGate: event.newGate,
          createdAt: event.detectedAt,
          acknowledgedBy: '',
          userId: '',
          acknowledgedAt: '',
          status: 'PENDING',
          lifecycle: event.lifecycle || '',
        });
      } else {
        for (const ack of event.acknowledgements) {
          ackSheet.addRow({
            eventId: event.eventId,
            flightNumber: event.flightNumber,
            operation: event.operation,
            previousGate: event.previousGate,
            newGate: event.newGate,
            createdAt: event.detectedAt,
            acknowledgedBy: ack.userName,
            userId: ack.userId,
            acknowledgedAt: ack.acknowledgedAt,
            status: 'ACKNOWLEDGED',
            lifecycle: event.lifecycle || '',
          });
        }
      }
    }

    this.state.lastExcelExportAt = new Date().toISOString();
    try {
      this.saveState();
    } catch {}
    return workbook;
  }
}

export function createGateChangeMonitor(filePath: string, options: GateMonitorOptions = {}): GateChangeMonitor {
  return new GateChangeMonitor(filePath, options);
}
