import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import ExcelJS from 'exceljs';

export type MonitorOperation = 'ARRIVAL' | 'DEPARTURE';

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
  changeSequence: number;
  notificationStatus: 'PENDING' | 'ACKNOWLEDGED';
  acknowledgements: GateChangeAcknowledgement[];
}

interface PersistedMonitorState {
  schemaVersion: 1;
  snapshots: Record<string, FlightGateSnapshot>;
  events: FlightGateChangeEvent[];
  sequenceByKey: Record<string, number>;
  updatedAt: string;
  lastFeedAt: string;
  lastSaveAt: string;
  lastExcelExportAt: string;
  lastProcessingError: string;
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
  serverTime: string;
}

function createEmptyState(): PersistedMonitorState {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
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
  private state: PersistedMonitorState;
  private storageOk = true;

  constructor(filePath: string) {
    this.filePath = filePath;
    this.state = createEmptyState();
    this.loadState();
  }

  private loadState(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
      if (!raw || typeof raw !== 'object') return;
      this.state = {
        ...createEmptyState(),
        ...raw,
        snapshots: raw.snapshots && typeof raw.snapshots === 'object' ? raw.snapshots : {},
        events: Array.isArray(raw.events) ? raw.events : [],
        sequenceByKey: raw.sequenceByKey && typeof raw.sequenceByKey === 'object' ? raw.sequenceByKey : {},
      };
      // Backfill scheduled time for older events from the saved flight snapshot.
      for (const event of this.state.events) {
        if (!event.scheduledTime) {
          const snapshot = this.state.snapshots[event.identityKey];
          event.scheduledTime = snapshot?.scheduledTime || '';
        }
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

      if (gateChanged || standChanged) {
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

    this.state.lastFeedAt = nowIso;
    if (changed || created.length > 0 || !this.state.lastSaveAt) {
      try {
        this.saveState();
      } catch {
        // Storage failure is kept in state for the summary endpoint.
      }
    }
    return created;
  }

  public getSummary(userId?: string): GateMonitorSummary {
    const snapshots = Object.values(this.state.snapshots);
    const events = this.state.events;
    const normalizedUser = String(userId || '').trim();
    const pending = normalizedUser
      ? events.filter((e) => !e.acknowledgements.some((a) => a.userId === normalizedUser)).length
      : events.filter((e) => e.notificationStatus === 'PENDING').length;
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
      serverTime: new Date().toISOString(),
    };
  }

  public getEvents(filters: {
    operation?: string;
    status?: string;
    flight?: string;
    gate?: string;
    date?: string;
    userId?: string;
  } = {}): FlightGateChangeEvent[] {
    const flight = String(filters.flight || '').toUpperCase().replace(/\s+/g, '');
    const gate = normalizeGateOrStand(filters.gate || '');
    const operation = String(filters.operation || '').toUpperCase();
    const status = String(filters.status || '').toUpperCase();
    const date = String(filters.date || '').trim();
    const userId = String(filters.userId || '').trim();

    return [...this.state.events]
      .filter((e) => {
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
        if (date && e.operationalDate !== date && e.detectedAt.slice(0, 10) !== date) return false;
        return true;
      })
      .sort((a, b) => (Date.parse(b.detectedAt) || 0) - (Date.parse(a.detectedAt) || 0));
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

export function createGateChangeMonitor(filePath: string): GateChangeMonitor {
  return new GateChangeMonitor(filePath);
}
