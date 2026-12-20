import 'dotenv/config';
import express, { Request, Response } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, WebSocket } from 'ws';
import { generateOperationalDxbFlights } from './src/data/dxbScheduleFallback';
import { createGateChangeMonitor } from './src/services/GateChangeMonitorService';
import ExcelJS from 'exceljs';
import {
  applyMovementAttribution,
  checkMovementTransition,
  isValidRoute,
  normalizeOperationalDate,
  normalizeRouteArea,
  validateEscortName,
  type IttBusMovementRecord as IttMovementRecordShape,
  type IttBusRouteArea as IttRouteAreaShape,
  type IttMovementStatus as IttMovementStatusShape,
} from './src/services/ittMovementAttribution';
import {
  sortRemoteStandsAlphabetically,
  validateRemoteStandFormat,
  normalizeRemoteStandInput,
  createRemoteStandAuditEntry,
  RemoteStandAuditEntry,
} from './src/utils/remoteStandUtils';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BUNDLED_DATA_DIR = path.resolve(__dirname, 'src/data');
const CONFIGURED_DATA_DIR = process.env.DXB_OPS_DATA_DIR
  ? path.resolve(process.env.DXB_OPS_DATA_DIR)
  : BUNDLED_DATA_DIR;

function ensurePathOutsideBuild(candidatePath: string, fallbackPath: string): string {
  const distDir = path.resolve(__dirname, 'dist');
  const publicDir = path.resolve(__dirname, 'public');
  const resolved = path.resolve(candidatePath);
  if (resolved.startsWith(distDir + path.sep) || resolved === distDir || resolved.startsWith(publicDir + path.sep) || resolved === publicDir) {
    console.warn(`[Storage] Rejected runtime data path inside build/public assets (${resolved}); using ${fallbackPath}`);
    return fallbackPath;
  }
  return resolved;
}

const DIRECTORIES_FILE = path.resolve(CONFIGURED_DATA_DIR, 'directories.json');
const STAND_GATE_FILE = path.resolve(CONFIGURED_DATA_DIR, 'stand-gate-mappings.json');
const FLIGHT_ASSIGNMENTS_FILE = path.resolve(CONFIGURED_DATA_DIR, 'flight-assignments.json');
const BUNDLED_FLIGHT_ROUTINGS_SEED_FILE = path.resolve(BUNDLED_DATA_DIR, 'flight-routings.json');
const FLIGHT_ROUTINGS_FILE = ensurePathOutsideBuild(
  process.env.FLIGHT_ROUTINGS_PATH || path.resolve(CONFIGURED_DATA_DIR, 'flight-routings.json'),
  BUNDLED_FLIGHT_ROUTINGS_SEED_FILE
);
const ACTION_PLANS_FILE = path.resolve(CONFIGURED_DATA_DIR, 'action-plans.json');
const FLIGHT_OPERATIONAL_NOTES_FILE = path.resolve(CONFIGURED_DATA_DIR, 'flight-operational-notes.json');
const ITT_BUS_MOVEMENTS_FILE =
  (process.env.ITT_BUS_MOVEMENTS_FILE && String(process.env.ITT_BUS_MOVEMENTS_FILE).trim()) ||
  path.resolve(CONFIGURED_DATA_DIR, 'itt-bus-movements.json');

const app = express();
const gateChangeMonitor = createGateChangeMonitor(path.join(process.cwd(), 'src', 'data', 'gate-change-monitor.json'));
app.use(express.json({ limit: '10mb' }));

function setStrictNoCacheHeaders(res: Response) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
}

// PWA Service Worker & Web App Manifest route handlers (Must precede SPA middleware)
app.get('/sw.js', (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Service-Worker-Allowed', '/');
  setStrictNoCacheHeaders(res);
  res.sendFile(path.resolve(__dirname, 'public', 'sw.js'));
});

app.get(['/manifest.json', '/manifest.webmanifest'], (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  setStrictNoCacheHeaders(res);
  res.sendFile(path.resolve(__dirname, 'public', 'manifest.json'));
});

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

// In-memory cache for live flight feed - pre-seeded immediately on startup for instant zero-latency responses
interface FlightCache {
  data: any;
  timestamp: number;
}
const startupFlights: any[] = [];
let cache: FlightCache | null = {
  data: { Flights: startupFlights },
  timestamp: Date.now(),
};
const CACHE_TTL_MS = 55 * 1000; // 55 seconds for 60s AODB synchronization

// Global Directory persistence for Operational Roles & Duty Stations
let operationalRoles: string[] = [
  'SUPERVISOR',
  'AGENT',
  'GATE SUPERVISOR',
  'TCC',
  'MANAGER',
  'ASO',
  'TCC SUPERVISOR',
  'TCC ASO',
  'GATE ASO',
];

let dutyStations: string[] = [
  'Terminal 3 Concourse A',
  'Terminal 3 Concourse B',
  'Terminal 3 Concourse C',
  'ALPHA',
  'GOLF',
  'H1',
  'JULIET',
  'QUEBEC SOUTH',
  'QUEBEC NORTH',
  'REMOTE',
];

function loadPersistentDirectories() {
  try {
    if (fs.existsSync(DIRECTORIES_FILE)) {
      const data = JSON.parse(fs.readFileSync(DIRECTORIES_FILE, 'utf-8'));
      if (Array.isArray(data.roles) && data.roles.length > 0) {
        operationalRoles = Array.from(new Set(data.roles.map((r: string) => String(r).trim()).filter(Boolean)));
      }
      if (Array.isArray(data.stations) && data.stations.length > 0) {
        dutyStations = Array.from(new Set(data.stations.map((s: string) => String(s).trim()).filter(Boolean)));
      }
    }
  } catch (err) {
    console.error('[Directories] Error loading directories from file:', err);
  }
}

function savePersistentDirectories() {
  try {
    const dir = path.dirname(DIRECTORIES_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(
      DIRECTORIES_FILE,
      JSON.stringify({ roles: operationalRoles, stations: dutyStations }, null, 2),
      'utf-8'
    );
  } catch (err) {
    console.error('[Directories] Error saving directories to file:', err);
  }
}

// Load directories immediately on startup
loadPersistentDirectories();

let customChannelsMap: Record<string, { id: string; name: string; description?: string }> = {};

app.get('/api/channels', (_req: Request, res: Response) => {
  res.json({ success: true, customChannels: customChannelsMap });
});

app.post('/api/channels', (req: Request, res: Response) => {
  const { customChannels } = req.body;
  if (customChannels && typeof customChannels === 'object') {
    customChannelsMap = customChannels;
    broadcast('channels:update', { customChannels: customChannelsMap });
  }
  res.json({ success: true, customChannels: customChannelsMap });
});

let serverOperationalSettings: any = null;
function sanitizeSharedOperationalSettings(raw: any): any {
  if (!raw || typeof raw !== 'object') return null;
  const { theme: _ignoredTheme, ...rest } = raw;
  return rest;
}
let serverArrivalMappings: any[] | null = null;
let serverRemoteArrivalStands: string[] = [];
let serverRemoteDepartureGates: string[] | null = null;
let serverRemoteStandAuditLog: RemoteStandAuditEntry[] = [];
let standGateVersion = 1;
let standGateLastUpdated = new Date().toISOString();

// Persistent manual flight assignments: Map of clean flightNumber -> { stand, gate, area, updatedAt }
let manualFlightAssignments: Record<string, { stand?: string; gate?: string; area?: string; updatedAt: number }> = {};

function appendRemoteStandAuditEntries(entries: RemoteStandAuditEntry[]) {
  if (!entries.length) return;
  serverRemoteStandAuditLog = [...entries, ...serverRemoteStandAuditLog].slice(0, 200);
}

function recordRemoteStandDiffAudit(prevStands: string[], nextStands: string[], performedBy?: string) {
  const prevSet = new Set(prevStands.map((s) => normalizeRemoteStandInput(s)).filter(Boolean));
  const nextSet = new Set(nextStands.map((s) => normalizeRemoteStandInput(s)).filter(Boolean));
  const auditEntries: RemoteStandAuditEntry[] = [];

  for (const s of nextSet) {
    if (!prevSet.has(s)) {
      const entry = createRemoteStandAuditEntry('ADD', s, performedBy);
      auditEntries.push(entry);
      console.log(`[StandGate Audit] ADD stand=${entry.stand} by="${entry.performedBy}" at=${entry.timestamp}`);
    }
  }
  for (const s of prevSet) {
    if (!nextSet.has(s)) {
      const entry = createRemoteStandAuditEntry('REMOVE', s, performedBy);
      auditEntries.push(entry);
      console.log(`[StandGate Audit] REMOVE stand=${entry.stand} by="${entry.performedBy}" at=${entry.timestamp}`);
    }
  }

  appendRemoteStandAuditEntries(auditEntries);
  return auditEntries;
}

function getStandGateSnapshot() {
  const sortedStands = sortRemoteStandsAlphabetically(serverRemoteArrivalStands || []);
  return {
    success: true,
    arrivalMappings: serverArrivalMappings,
    remoteArrivalStands: sortedStands,
    remoteDepartureGates: serverRemoteDepartureGates,
    remoteStandAuditLog: serverRemoteStandAuditLog,
    version: standGateVersion,
    lastUpdated: standGateLastUpdated,
  };
}

function loadPersistentStandGateMappings() {
  try {
    if (fs.existsSync(STAND_GATE_FILE)) {
      const data = JSON.parse(fs.readFileSync(STAND_GATE_FILE, 'utf-8'));
      if (Array.isArray(data.arrivalMappings)) serverArrivalMappings = data.arrivalMappings;
      if (Array.isArray(data.remoteArrivalStands)) {
        serverRemoteArrivalStands = sortRemoteStandsAlphabetically(data.remoteArrivalStands);
      }
      if (Array.isArray(data.remoteDepartureGates)) serverRemoteDepartureGates = data.remoteDepartureGates;
      if (Array.isArray(data.remoteStandAuditLog)) {
        serverRemoteStandAuditLog = data.remoteStandAuditLog.slice(0, 200);
      }
      if (typeof data.version === 'number' && Number.isFinite(data.version) && data.version >= 1) {
        standGateVersion = data.version;
      }
      if (typeof data.lastUpdated === 'string' && data.lastUpdated.trim()) {
        standGateLastUpdated = data.lastUpdated;
      }
    }
  } catch (err) {
    console.error('[StandGate] Error loading mappings from file:', err);
  }
}

function savePersistentStandGateMappings() {
  try {
    const dir = path.dirname(STAND_GATE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    serverRemoteArrivalStands = sortRemoteStandsAlphabetically(serverRemoteArrivalStands || []);
    const payload = JSON.stringify(
      {
        arrivalMappings: serverArrivalMappings,
        remoteArrivalStands: serverRemoteArrivalStands,
        remoteDepartureGates: serverRemoteDepartureGates,
        version: standGateVersion,
        lastUpdated: standGateLastUpdated,
        remoteStandAuditLog: serverRemoteStandAuditLog,
      },
      null,
      2
    );
    const tmpFile = `${STAND_GATE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, payload, 'utf-8');
    fs.renameSync(tmpFile, STAND_GATE_FILE);
  } catch (err) {
    console.error('[StandGate] Error saving mappings to file:', err);
    throw err;
  }
}

function loadPersistentFlightAssignments() {
  try {
    if (fs.existsSync(FLIGHT_ASSIGNMENTS_FILE)) {
      const data = JSON.parse(fs.readFileSync(FLIGHT_ASSIGNMENTS_FILE, 'utf-8'));
      if (data && typeof data === 'object') {
        manualFlightAssignments = data;
      }
    }
  } catch (err) {
    console.error('[FlightAssignments] Error loading assignments from file:', err);
  }
}

function savePersistentFlightAssignments() {
  try {
    const dir = path.dirname(FLIGHT_ASSIGNMENTS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(FLIGHT_ASSIGNMENTS_FILE, JSON.stringify(manualFlightAssignments, null, 2), 'utf-8');
  } catch (err) {
    console.error('[FlightAssignments] Error saving assignments to file:', err);
  }
}

function applyManualFlightAssignments(flights: any[]): any[] {
  if (!flights || !Array.isArray(flights)) return flights;
  return flights.map((f: any) => {
    if (!f || !f.flightNumber) return f;
    const cleanNum = String(f.flightNumber).replace(/\s+/g, '').toUpperCase();
    const assignment = manualFlightAssignments[cleanNum];
    if (assignment) {
      return {
        ...f,
        aircraftParkingPosition:
          assignment.stand !== undefined && assignment.stand !== ''
            ? assignment.stand
            : f.aircraftParkingPosition,
        gateNumber:
          assignment.gate !== undefined && assignment.gate !== ''
            ? assignment.gate
            : f.gateNumber,
      };
    }
    return f;
  });
}

// Load initial persistent mappings and flight assignments (flight routings & action plans load after their state declarations)
loadPersistentStandGateMappings();
loadPersistentFlightAssignments();

// GET /api/stand-gate-mappings
app.get('/api/stand-gate-mappings', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  res.json(getStandGateSnapshot());
});

// GET /api/remote-arrival-stands
app.get('/api/remote-arrival-stands', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  res.json({
    success: true,
    remoteArrivalStands: sortRemoteStandsAlphabetically(serverRemoteArrivalStands || []),
    remoteStandAuditLog: serverRemoteStandAuditLog,
    version: standGateVersion,
    lastUpdated: standGateLastUpdated,
  });
});

// POST /api/remote-arrival-stands - Atomic, validated, duplicate-checked, audited stand addition
app.post('/api/remote-arrival-stands', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  try {
    const { stand, performedBy } = req.body || {};
    const validation = validateRemoteStandFormat(stand);
    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        error: validation.error,
        remoteArrivalStands: sortRemoteStandsAlphabetically(serverRemoteArrivalStands || []),
        version: standGateVersion,
      });
    }

    const normalized = validation.normalized;
    const currentSorted = sortRemoteStandsAlphabetically(serverRemoteArrivalStands || []);
    if (currentSorted.includes(normalized)) {
      return res.status(409).json({
        success: false,
        error: `Stand ${normalized} already exists in Remote Arrival Stands.`,
        stand: normalized,
        remoteArrivalStands: currentSorted,
        remoteStandAuditLog: serverRemoteStandAuditLog,
        version: standGateVersion,
        lastUpdated: standGateLastUpdated,
      });
    }

    serverRemoteArrivalStands = sortRemoteStandsAlphabetically([...currentSorted, normalized]);
    const auditEntry = createRemoteStandAuditEntry('ADD', normalized, performedBy);
    appendRemoteStandAuditEntries([auditEntry]);
    standGateVersion += 1;
    standGateLastUpdated = auditEntry.timestamp;
    savePersistentStandGateMappings();

    console.log(
      `[StandGate Audit] ADD stand=${normalized} by="${auditEntry.performedBy}" at=${auditEntry.timestamp} total=${serverRemoteArrivalStands.length} v=${standGateVersion}`
    );

    const snapshot = getStandGateSnapshot();
    broadcast('stand_gate_mappings:update', { ...snapshot, auditEntry });

    res.json({
      ...snapshot,
      stand: normalized,
      auditEntry,
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err?.message || 'Failed to persist Remote Arrival Stand.',
    });
  }
});

// DELETE /api/remote-arrival-stands/:stand - Atomic, audited stand removal
app.delete('/api/remote-arrival-stands/:stand', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  try {
    const normalized = normalizeRemoteStandInput(req.params.stand);
    const performedBy =
      (req.body && req.body.performedBy) ||
      (typeof req.query.performedBy === 'string' ? req.query.performedBy : undefined);

    if (!normalized) {
      return res.status(400).json({ success: false, error: 'Stand identifier is required.' });
    }

    const currentSorted = sortRemoteStandsAlphabetically(serverRemoteArrivalStands || []);
    if (!currentSorted.includes(normalized)) {
      return res.status(404).json({
        success: false,
        error: `Stand ${normalized} was not found in Remote Arrival Stands.`,
        remoteArrivalStands: currentSorted,
        version: standGateVersion,
      });
    }

    serverRemoteArrivalStands = currentSorted.filter((s) => s !== normalized);
    const auditEntry = createRemoteStandAuditEntry('REMOVE', normalized, performedBy);
    appendRemoteStandAuditEntries([auditEntry]);
    standGateVersion += 1;
    standGateLastUpdated = auditEntry.timestamp;
    savePersistentStandGateMappings();

    console.log(
      `[StandGate Audit] REMOVE stand=${normalized} by="${auditEntry.performedBy}" at=${auditEntry.timestamp} total=${serverRemoteArrivalStands.length} v=${standGateVersion}`
    );

    const snapshot = getStandGateSnapshot();
    broadcast('stand_gate_mappings:update', { ...snapshot, auditEntry });

    res.json({
      ...snapshot,
      stand: normalized,
      auditEntry,
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err?.message || 'Failed to remove Remote Arrival Stand.',
    });
  }
});

// POST /api/stand-gate-mappings
app.post('/api/stand-gate-mappings', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  const {
    arrivalMappings,
    remoteArrivalStands,
    remoteDepartureGates,
    performedBy,
    baseVersion,
  } = req.body || {};

  // Reject stale full-payload overwrites of remoteArrivalStands from outdated clients
  const isStaleVersion =
    typeof baseVersion === 'number' && Number.isFinite(baseVersion) && baseVersion < standGateVersion;

  if (arrivalMappings && Array.isArray(arrivalMappings)) {
    serverArrivalMappings = arrivalMappings;
  }
  if (remoteArrivalStands && Array.isArray(remoteArrivalStands) && !isStaleVersion) {
    const prevStands = sortRemoteStandsAlphabetically(serverRemoteArrivalStands || []);
    const nextStands = sortRemoteStandsAlphabetically(remoteArrivalStands);
    recordRemoteStandDiffAudit(prevStands, nextStands, performedBy);
    serverRemoteArrivalStands = nextStands;
  }
  if (remoteDepartureGates && Array.isArray(remoteDepartureGates)) {
    serverRemoteDepartureGates = remoteDepartureGates;
  }

  standGateVersion += 1;
  standGateLastUpdated = new Date().toISOString();
  savePersistentStandGateMappings();

  const snapshot = getStandGateSnapshot();
  broadcast('stand_gate_mappings:update', snapshot);

  res.json(snapshot);
});

// POST /api/live-flights/assign - Live direct mapping for unassigned flights
// Only a signed-in operator may add or change a stand/gate (same check as flight notes).
app.post('/api/live-flights/assign', (req: Request, res: Response) => {
  const operator = getFlightNotesOperator(req);
  if (!operator) {
    return res.status(401).json({ success: false, error: 'Sign in as an operator to add or change a stand or gate.' });
  }
  const { flightNumber, stand, gate, area } = req.body;
  if (!flightNumber || typeof flightNumber !== 'string') {
    return res.status(400).json({ success: false, error: 'Flight number is required' });
  }

  const cleanNum = flightNumber.replace(/\s+/g, '').toUpperCase();
  manualFlightAssignments[cleanNum] = {
    stand: stand !== undefined ? String(stand).trim().toUpperCase() : '',
    gate: gate !== undefined ? String(gate).trim().toUpperCase() : '',
    area: area || (stand?.toUpperCase() === 'REMOTE' ? 'Remote' : undefined),
    updatedAt: Date.now(),
  };

  savePersistentFlightAssignments();

  if (cache && Array.isArray(cache.data?.Flights)) {
    cache.data.Flights = applyManualFlightAssignments(cache.data.Flights);
  }

  const streamPayload = getAodbStreamPayload();
  broadcast('aodb:stream', streamPayload);
  broadcast('flight:assigned', {
    flightNumber: cleanNum,
    stand: manualFlightAssignments[cleanNum].stand,
    gate: manualFlightAssignments[cleanNum].gate,
    area,
  });

  res.json({
    success: true,
    flightNumber: cleanNum,
    stand: manualFlightAssignments[cleanNum].stand,
    gate: manualFlightAssignments[cleanNum].gate,
    message: `Flight ${flightNumber} operational allocation saved live`,
  });
});

// GET /api/live-flights/assignments - Retrieve all live manual flight assignments
app.get('/api/live-flights/assignments', (_req: Request, res: Response) => {
  res.json({
    success: true,
    assignments: manualFlightAssignments,
  });
});

// ============================================================================
// SERVER-AUTHORITATIVE FLIGHT ROUTING PERSISTENCE & SYNCHRONIZATION REPOSITORY
// ============================================================================
const ROUTING_SCHEMA_VERSION = 'schema-v3';
const BUILD_ID = 'DXB-OPS-20261207-PROD';
const SERVICE_WORKER_VERSION = 'dxb-ops-v20261207-v6';

let routingDataVersion = 'data-v1';
let persistentRoutings: any[] = [];
let persistentSourcePriority: string[] = [
  'Temporary Override',
  'Seasonal Routing',
  'Manual Control Settings Routing',
  'Authorized Live Feed',
  'Approved Static Reference',
];
let routingsLastUpdatedAt = new Date().toISOString();

function normalizeCanonicalRoutingKeyServer(input: string, fallbackAirline = 'EK'): {
  airlineCode: string;
  flightNumber: string;
  canonicalFlightKey: string;
  isValid: boolean;
} {
  const raw = String(input || '')
    .trim()
    .toUpperCase()
    .replace(/^(?:I\/B|IB|O\/B|OB|FLT|FLIGHT|ARR\s*FROM|ARR|DEP)\s*/i, '')
    .replace(/\s+/g, '')
    .replace(/Z$/i, '');
  const fallback = String(fallbackAirline || 'EK').trim().toUpperCase().replace(/[^A-Z]/g, '') || 'EK';

  if (!raw) {
    return {
      airlineCode: fallback,
      flightNumber: '',
      canonicalFlightKey: '',
      isValid: false,
    };
  }

  const match = raw.match(/^([A-Z]{2,3}|[A-Z]\d|\d[A-Z])(\d+[A-Z]?)$/);
  let airlineCode = fallback;
  let flightNumPart = raw;

  if (match) {
    airlineCode = match[1];
    flightNumPart = match[2];
  } else if (/^\d+[A-Z]?$/.test(raw)) {
    airlineCode = fallback;
    flightNumPart = raw;
  } else {
    return {
      airlineCode: fallback,
      flightNumber: raw,
      canonicalFlightKey: '',
      isValid: false,
    };
  }

  const digitsOnly = flightNumPart.replace(/\D/g, '');
  const suffix = flightNumPart.replace(/^\d+/, '');

  if (!digitsOnly || suffix.length > 1) {
    return {
      airlineCode,
      flightNumber: flightNumPart,
      canonicalFlightKey: '',
      isValid: false,
    };
  }

  const numDigitsCount = digitsOnly.length;

  if (airlineCode === 'EK' || airlineCode === 'FZ') {
    if (numDigitsCount < 1 || numDigitsCount > 4 || suffix.length > 0) {
      return {
        airlineCode,
        flightNumber: flightNumPart,
        canonicalFlightKey: '',
        isValid: false,
      };
    }
    const paddedDigits = digitsOnly.padStart(4, '0');
    const canonicalFlightKey = `${airlineCode}${paddedDigits}${suffix}`;
    const displayNum = `${parseInt(digitsOnly, 10)}${suffix}`;
    return {
      airlineCode,
      flightNumber: displayNum,
      canonicalFlightKey,
      isValid: true,
    };
  }

  if (numDigitsCount < 1 || numDigitsCount > 5) {
    return {
      airlineCode,
      flightNumber: flightNumPart,
      canonicalFlightKey: '',
      isValid: false,
    };
  }

  const unpaddedDigits = digitsOnly.replace(/^0+/, '') || '0';
  const canonicalFlightKey = `${airlineCode}${unpaddedDigits}${suffix}`;
  const displayNum = `${unpaddedDigits}${suffix}`;

  return {
    airlineCode,
    flightNumber: displayNum,
    canonicalFlightKey,
    isValid: true,
  };
}

function normalizeRoutingTypeServer(rawType: any, sectorCount: number): string {
  const clean = String(rawType || '').trim();
  const compact = clean.toLowerCase().replace(/[^a-z]/g, '');
  if (compact === 'multisector') return 'Multi-Sector';
  if (compact === 'singledestination' || compact === 'single') return 'Single Destination';
  if (compact === 'seasonal') return 'Seasonal';
  if (compact === 'temporaryoverride' || compact === 'override') return 'Temporary Override';
  if (clean) return clean;
  return sectorCount > 1 ? 'Multi-Sector' : 'Single Destination';
}

function normalizeRoutingRecordPayload(record: any, existing?: any) {
  const airlineFallback = record?.airlineCode || existing?.airlineCode || 'EK';
  const rawKey = `${record?.airlineCode || existing?.airlineCode || ''}${record?.flightNumber || existing?.flightNumber || ''}` || record?.canonicalFlightKey || existing?.canonicalFlightKey || '';
  const norm = normalizeCanonicalRoutingKeyServer(rawKey, airlineFallback);
  const rawSectors = Array.isArray(record?.destinationSectors)
    ? record.destinationSectors
    : Array.isArray(existing?.destinationSectors)
    ? existing.destinationSectors
    : [];
  const sectors: string[] = rawSectors
    .map((s: any) => String(s || '').trim().toUpperCase())
    .filter(Boolean);

  return {
    airlineCode: norm.airlineCode,
    flightNumber: norm.flightNumber,
    canonicalFlightKey: norm.canonicalFlightKey,
    destinationSectors: sectors,
    canonicalRouting: sectors.join('/'),
    routingType: normalizeRoutingTypeServer(record?.routingType || existing?.routingType, sectors.length),
  };
}

function sanitizeLoadedRoutingRecord(raw: any): any | null {
  if (!raw || typeof raw !== 'object') return null;
  const normalized = normalizeRoutingRecordPayload(raw);
  if (!normalized.canonicalFlightKey || normalized.destinationSectors.length === 0) {
    return null;
  }
  const nowISO = new Date().toISOString();
  const source = raw.source || 'Manual Control Settings Routing';
  const id = String(raw.id || `rout-${normalized.canonicalFlightKey}-${Date.now()}`);
  const active = raw.active !== undefined ? Boolean(raw.active) : true;
  const version = typeof raw.version === 'number' && Number.isFinite(raw.version) && raw.version >= 1 ? raw.version : 1;
  const createdAt = raw.createdAt || nowISO;
  const updatedAt = raw.updatedAt || createdAt;
  const versionHistory = Array.isArray(raw.versionHistory) && raw.versionHistory.length > 0
    ? raw.versionHistory
    : [
        {
          version,
          destinationSectors: normalized.destinationSectors,
          canonicalRouting: normalized.canonicalRouting,
          changedAt: updatedAt,
          changedBy: raw.updatedBy || raw.createdBy || 'System AOCC',
          reason: raw.notes || 'Initial routing setup',
          source,
        },
      ];
  return {
    ...raw,
    ...normalized,
    id,
    active,
    source,
    createdAt,
    updatedAt,
    version,
    versionHistory,
  };
}

function readValidRoutingFile(filePath: string): any | null {
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath, 'utf-8');
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.routings)) {
    return null;
  }
  return parsed;
}

function mergeSeedRoutingsNonDestructive(runtimeRoutings: any[], seedRoutings: any[]): { merged: any[]; addedCount: number } {
  const existingIds = new Set(runtimeRoutings.map((r) => r.id));
  const existingKeySourcePairs = new Set(
    runtimeRoutings.map((r) => `${r.canonicalFlightKey}::${r.source || 'Manual Control Settings Routing'}`)
  );
  const existingKeys = new Set(runtimeRoutings.map((r) => r.canonicalFlightKey));

  const merged = [...runtimeRoutings];
  let addedCount = 0;
  for (const rawSeed of seedRoutings) {
    const cleanSeed = sanitizeLoadedRoutingRecord(rawSeed);
    if (!cleanSeed) continue;
    const keySource = `${cleanSeed.canonicalFlightKey}::${cleanSeed.source}`;
    // Never overwrite or duplicate an existing operator-configured flight routing record
    if (existingIds.has(cleanSeed.id) || existingKeySourcePairs.has(keySource) || existingKeys.has(cleanSeed.canonicalFlightKey)) {
      continue;
    }
    merged.push(cleanSeed);
    existingIds.add(cleanSeed.id);
    existingKeySourcePairs.add(keySource);
    existingKeys.add(cleanSeed.canonicalFlightKey);
    addedCount++;
  }
  return { merged, addedCount };
}

function loadPersistentFlightRoutings() {
  try {
    let runtimeData: any = null;
    try {
      runtimeData = readValidRoutingFile(FLIGHT_ROUTINGS_FILE);
    } catch (primaryErr) {
      console.error('[FlightRoutings] Primary persistence file unreadable, attempting .bak recovery:', primaryErr);
    }

    if (!runtimeData) {
      const backupFile = `${FLIGHT_ROUTINGS_FILE}.bak`;
      try {
        runtimeData = readValidRoutingFile(backupFile);
        if (runtimeData) {
          console.warn(`[FlightRoutings] Recovered routing repository from backup: ${backupFile}`);
        }
      } catch (bakErr) {
        console.error('[FlightRoutings] Backup recovery failed:', bakErr);
      }
    }

    let seedData: any = null;
    if (fs.existsSync(BUNDLED_FLIGHT_ROUTINGS_SEED_FILE)) {
      try {
        seedData = readValidRoutingFile(BUNDLED_FLIGHT_ROUTINGS_SEED_FILE);
      } catch (seedErr) {
        console.error('[FlightRoutings] Error reading bundled seed file:', seedErr);
      }
    }

    if (runtimeData) {
      const cleanedRuntime = runtimeData.routings.map(sanitizeLoadedRoutingRecord).filter(Boolean);
      const seedRoutings = Array.isArray(seedData?.routings) ? seedData.routings : [];
      const { merged, addedCount } = mergeSeedRoutingsNonDestructive(cleanedRuntime, seedRoutings);
      persistentRoutings = merged;
      if (Array.isArray(runtimeData.sourcePriority) && runtimeData.sourcePriority.length > 0) {
        persistentSourcePriority = runtimeData.sourcePriority;
      } else if (Array.isArray(seedData?.sourcePriority) && seedData.sourcePriority.length > 0) {
        persistentSourcePriority = seedData.sourcePriority;
      }
      if (runtimeData.routingDataVersion) {
        routingDataVersion = runtimeData.routingDataVersion;
      }
      if (runtimeData.updatedAt) {
        routingsLastUpdatedAt = runtimeData.updatedAt;
      }
      if (addedCount > 0) {
        console.log(`[FlightRoutings] Safely merged ${addedCount} missing seed routing record(s) without overwriting existing data.`);
        incrementRoutingVersion();
      }
    } else if (seedData) {
      persistentRoutings = seedData.routings.map(sanitizeLoadedRoutingRecord).filter(Boolean);
      if (Array.isArray(seedData.sourcePriority) && seedData.sourcePriority.length > 0) {
        persistentSourcePriority = seedData.sourcePriority;
      }
      if (seedData.routingDataVersion) {
        routingDataVersion = seedData.routingDataVersion;
      }
      if (seedData.updatedAt) {
        routingsLastUpdatedAt = seedData.updatedAt;
      }
      savePersistentFlightRoutings();
    }
  } catch (err) {
    console.error('[FlightRoutings] Error loading persistent routings:', err);
  }
}

function savePersistentFlightRoutings() {
  const backupFile = `${FLIGHT_ROUTINGS_FILE}.bak`;
  const tmpFile = `${FLIGHT_ROUTINGS_FILE}.tmp`;
  const hadPrimary = fs.existsSync(FLIGHT_ROUTINGS_FILE);
  try {
    const dir = path.dirname(FLIGHT_ROUTINGS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (hadPrimary) {
      try {
        const existingValid = readValidRoutingFile(FLIGHT_ROUTINGS_FILE);
        if (existingValid) {
          fs.copyFileSync(FLIGHT_ROUTINGS_FILE, backupFile);
        }
      } catch {
        // Ignore corrupt pre-existing primary before overwriting with verified payload
      }
    }

    const payload = {
      routingDataVersion,
      routingSchemaVersion: ROUTING_SCHEMA_VERSION,
      buildId: BUILD_ID,
      serviceWorkerVersion: SERVICE_WORKER_VERSION,
      updatedAt: routingsLastUpdatedAt,
      routings: persistentRoutings,
      sourcePriority: persistentSourcePriority,
    };
    const serialized = JSON.stringify(payload, null, 2);
    const fd = fs.openSync(tmpFile, 'w');
    try {
      fs.writeFileSync(fd, serialized, 'utf-8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }

    const tmpVerified = JSON.parse(fs.readFileSync(tmpFile, 'utf-8'));
    if (
      !tmpVerified ||
      !Array.isArray(tmpVerified.routings) ||
      tmpVerified.routings.length !== persistentRoutings.length ||
      tmpVerified.routingDataVersion !== routingDataVersion
    ) {
      throw new Error('Staged routing file verification failed prior to atomic commit.');
    }

    fs.renameSync(tmpFile, FLIGHT_ROUTINGS_FILE);

    const committed = JSON.parse(fs.readFileSync(FLIGHT_ROUTINGS_FILE, 'utf-8'));
    if (
      !committed ||
      !Array.isArray(committed.routings) ||
      committed.routings.length !== persistentRoutings.length ||
      committed.routingDataVersion !== routingDataVersion
    ) {
      throw new Error('Read-back verification failed after committing flight routings.');
    }
  } catch (err) {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {}
    console.error('[FlightRoutings] Error saving persistent routings:', err);
    throw err;
  }
}

function incrementRoutingVersion(): string {
  const prevVersion = routingDataVersion;
  const prevUpdatedAt = routingsLastUpdatedAt;
  const currentNumMatch = routingDataVersion.match(/data-v(\d+)/);
  if (currentNumMatch) {
    const nextNum = parseInt(currentNumMatch[1], 10) + 1;
    routingDataVersion = `data-v${nextNum}`;
  } else {
    routingDataVersion = `data-v${Date.now()}`;
  }
  routingsLastUpdatedAt = new Date().toISOString();
  try {
    savePersistentFlightRoutings();
  } catch (err) {
    routingDataVersion = prevVersion;
    routingsLastUpdatedAt = prevUpdatedAt;
    throw err;
  }
  return routingDataVersion;
}

function getRoutingSnapshot() {
  return {
    success: true,
    routingVersion: routingDataVersion,
    routingSchemaVersion: ROUTING_SCHEMA_VERSION,
    buildId: BUILD_ID,
    serviceWorkerVersion: SERVICE_WORKER_VERSION,
    routings: persistentRoutings,
    sourcePriority: persistentSourcePriority,
    updatedAt: routingsLastUpdatedAt,
  };
}

// Initialize flight routings cleanly after state declaration (avoids TDZ ReferenceError)
loadPersistentFlightRoutings();

// GET /api/flight-routings
app.get('/api/flight-routings', (_req: Request, res: Response) => {
  setStrictNoCacheHeaders(res);
  res.json(getRoutingSnapshot());
});

// GET /api/flight-routings/version
app.get('/api/flight-routings/version', (_req: Request, res: Response) => {
  setStrictNoCacheHeaders(res);
  res.json({
    success: true,
    routingVersion: routingDataVersion,
    routingSchemaVersion: ROUTING_SCHEMA_VERSION,
    buildId: BUILD_ID,
    serviceWorkerVersion: SERVICE_WORKER_VERSION,
    updatedAt: routingsLastUpdatedAt,
  });
});

// GET /api/flight-routings/:canonicalFlightKey
app.get('/api/flight-routings/:canonicalFlightKey', (req: Request, res: Response) => {
  setStrictNoCacheHeaders(res);
  const norm = normalizeCanonicalRoutingKeyServer(req.params.canonicalFlightKey || '');
  const key = norm.canonicalFlightKey;
  const match = persistentRoutings.find((r) => r.canonicalFlightKey === key);
  if (!match) {
    return res.status(404).json({ success: false, error: `Routing for flight ${key} not found` });
  }
  res.json({
    success: true,
    routing: match,
    routingVersion: routingDataVersion,
    routingSchemaVersion: ROUTING_SCHEMA_VERSION,
  });
});

// POST /api/flight-routings - Create routing
app.post('/api/flight-routings', (req: Request, res: Response) => {
  setStrictNoCacheHeaders(res);
  const prevRoutings = [...persistentRoutings];
  try {
    const record = req.body;
    if (!record || (!record.canonicalFlightKey && !record.flightNumber) || !Array.isArray(record.destinationSectors)) {
      return res.status(400).json({ success: false, error: 'Invalid routing record payload' });
    }

    const normalizedFields = normalizeRoutingRecordPayload(record);
    if (!normalizedFields.canonicalFlightKey || normalizedFields.destinationSectors.length === 0) {
      return res.status(400).json({ success: false, error: 'Canonical flight key and destination sectors are required' });
    }
    if (new Set(normalizedFields.destinationSectors).size !== normalizedFields.destinationSectors.length) {
      return res.status(400).json({ success: false, error: 'Duplicate sectors in destination list are not permitted' });
    }

    const id = record.id || `rout-${normalizedFields.canonicalFlightKey}-${Date.now()}`;
    const source = record.source || 'Manual Control Settings Routing';
    const isActive = record.active !== undefined ? Boolean(record.active) : true;

    const duplicateActive = persistentRoutings.find(
      (r) =>
        r.id !== id &&
        r.canonicalFlightKey === normalizedFields.canonicalFlightKey &&
        r.source === source &&
        r.active &&
        isActive
    );
    if (duplicateActive) {
      return res.status(409).json({
        success: false,
        error: `Duplicate active routing record detected for ${normalizedFields.canonicalFlightKey} (${source}). Edit existing record instead.`,
        existingRecord: duplicateActive,
      });
    }

    const nowISO = new Date().toISOString();
    const newRecord = {
      ...record,
      ...normalizedFields,
      id,
      active: isActive,
      source,
      createdAt: record.createdAt || nowISO,
      updatedAt: nowISO,
      version: 1,
      versionHistory: record.versionHistory || [
        {
          version: 1,
          destinationSectors: normalizedFields.destinationSectors,
          canonicalRouting: normalizedFields.canonicalRouting,
          changedAt: nowISO,
          changedBy: record.createdBy || 'AOCC Operator',
          reason: record.notes || 'Initial routing creation',
          source,
        },
      ],
    };

    persistentRoutings = [newRecord, ...persistentRoutings.filter((r) => r.id !== id)];
    const newVersion = incrementRoutingVersion();

    const eventPayload = {
      eventId: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventType: 'routing:created' as const,
      canonicalFlightKey: newRecord.canonicalFlightKey,
      affectedCanonicalFlightKeys: [newRecord.canonicalFlightKey],
      routingVersion: newVersion,
      routingSchemaVersion: ROUTING_SCHEMA_VERSION,
      updatedAt: routingsLastUpdatedAt,
      updatedRecord: newRecord,
      sourceClientId: (req.headers['x-client-id'] as string) || undefined,
    };

    broadcast('routing:created', eventPayload);

    res.json({
      success: true,
      routingVersion: newVersion,
      routingSchemaVersion: ROUTING_SCHEMA_VERSION,
      updatedRecord: newRecord,
      affectedCanonicalFlightKeys: [newRecord.canonicalFlightKey],
      updatedAt: routingsLastUpdatedAt,
    });
  } catch (err: any) {
    persistentRoutings = prevRoutings;
    res.status(500).json({ success: false, error: err.message || 'Failed to save routing' });
  }
});

// PUT /api/flight-routings/:id - Update routing
app.put('/api/flight-routings/:id', (req: Request, res: Response) => {
  setStrictNoCacheHeaders(res);
  const prevRoutings = [...persistentRoutings];
  try {
    const id = req.params.id;
    const existingIndex = persistentRoutings.findIndex((r) => r.id === id);
    if (existingIndex === -1) {
      return res.status(404).json({ success: false, error: `Routing record ${id} not found` });
    }

    const existing = persistentRoutings[existingIndex];
    const updatePayload = req.body || {};
    const normalizedFields = normalizeRoutingRecordPayload(updatePayload, existing);
    if (!normalizedFields.canonicalFlightKey || normalizedFields.destinationSectors.length === 0) {
      return res.status(400).json({ success: false, error: 'Canonical flight key and destination sectors are required' });
    }
    if (new Set(normalizedFields.destinationSectors).size !== normalizedFields.destinationSectors.length) {
      return res.status(400).json({ success: false, error: 'Duplicate sectors in destination list are not permitted' });
    }

    const targetSource = updatePayload.source || existing.source;
    const targetActive = updatePayload.active !== undefined ? Boolean(updatePayload.active) : Boolean(existing.active);
    const duplicateActive = persistentRoutings.find(
      (r) =>
        r.id !== id &&
        r.canonicalFlightKey === normalizedFields.canonicalFlightKey &&
        r.source === targetSource &&
        r.active &&
        targetActive
    );
    if (duplicateActive) {
      return res.status(409).json({
        success: false,
        error: `Duplicate active routing record detected for ${normalizedFields.canonicalFlightKey} (${targetSource}).`,
      });
    }

    const nowISO = new Date().toISOString();
    const newVersionNum = (existing.version || 1) + 1;

    const historyEntry = {
      version: existing.version || 1,
      destinationSectors: existing.destinationSectors || [],
      canonicalRouting: existing.canonicalRouting || '',
      effectiveFrom: existing.effectiveFrom,
      effectiveUntil: existing.effectiveUntil,
      changedAt: existing.updatedAt || nowISO,
      changedBy: existing.updatedBy || 'AOCC Controller',
      reason: updatePayload.notes || updatePayload.reason || 'Updated routing configuration',
      source: existing.source,
    };

    const updatedRecord = {
      ...existing,
      ...updatePayload,
      ...normalizedFields,
      id,
      active: targetActive,
      source: targetSource,
      updatedAt: nowISO,
      version: newVersionNum,
      versionHistory: [historyEntry, ...(existing.versionHistory || [])],
    };

    persistentRoutings[existingIndex] = updatedRecord;
    const newVersion = incrementRoutingVersion();

    const affectedKeys = Array.from(new Set([existing.canonicalFlightKey, updatedRecord.canonicalFlightKey].filter(Boolean)));
    const eventPayload = {
      eventId: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventType: 'routing:updated' as const,
      canonicalFlightKey: updatedRecord.canonicalFlightKey,
      affectedCanonicalFlightKeys: affectedKeys,
      routingVersion: newVersion,
      routingSchemaVersion: ROUTING_SCHEMA_VERSION,
      updatedAt: routingsLastUpdatedAt,
      updatedRecord,
      sourceClientId: (req.headers['x-client-id'] as string) || undefined,
    };

    broadcast('routing:updated', eventPayload);

    res.json({
      success: true,
      routingVersion: newVersion,
      routingSchemaVersion: ROUTING_SCHEMA_VERSION,
      updatedRecord,
      affectedCanonicalFlightKeys: affectedKeys,
      updatedAt: routingsLastUpdatedAt,
    });
  } catch (err: any) {
    persistentRoutings = prevRoutings;
    res.status(500).json({ success: false, error: err.message || 'Failed to update routing' });
  }
});

// POST /api/flight-routings/:id/activate
app.post('/api/flight-routings/:id/activate', (req: Request, res: Response) => {
  setStrictNoCacheHeaders(res);
  const prevRoutings = persistentRoutings.map((r) => ({ ...r }));
  try {
    const id = req.params.id;
    const existing = persistentRoutings.find((r) => r.id === id);
    if (!existing) return res.status(404).json({ success: false, error: 'Not found' });
    existing.active = true;
    existing.updatedAt = new Date().toISOString();
    existing.updatedBy = req.body?.updatedBy || 'AOCC Supervisor';
    const newVersion = incrementRoutingVersion();

    const eventPayload = {
      eventId: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventType: 'routing:activated' as const,
      canonicalFlightKey: existing.canonicalFlightKey,
      affectedCanonicalFlightKeys: [existing.canonicalFlightKey],
      routingVersion: newVersion,
      routingSchemaVersion: ROUTING_SCHEMA_VERSION,
      updatedAt: routingsLastUpdatedAt,
      updatedRecord: existing,
    };
    broadcast('routing:activated', eventPayload);

    res.json({
      success: true,
      routingVersion: newVersion,
      routingSchemaVersion: ROUTING_SCHEMA_VERSION,
      updatedRecord: existing,
      affectedCanonicalFlightKeys: [existing.canonicalFlightKey],
      updatedAt: routingsLastUpdatedAt,
    });
  } catch (err: any) {
    persistentRoutings = prevRoutings;
    res.status(500).json({ success: false, error: err.message || 'Failed to activate routing' });
  }
});

// POST /api/flight-routings/:id/deactivate
app.post('/api/flight-routings/:id/deactivate', (req: Request, res: Response) => {
  setStrictNoCacheHeaders(res);
  const prevRoutings = persistentRoutings.map((r) => ({ ...r }));
  try {
    const id = req.params.id;
    const existing = persistentRoutings.find((r) => r.id === id);
    if (!existing) return res.status(404).json({ success: false, error: 'Not found' });
    existing.active = false;
    existing.updatedAt = new Date().toISOString();
    existing.updatedBy = req.body?.updatedBy || 'AOCC Supervisor';
    const newVersion = incrementRoutingVersion();

    const eventPayload = {
      eventId: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventType: 'routing:deactivated' as const,
      canonicalFlightKey: existing.canonicalFlightKey,
      affectedCanonicalFlightKeys: [existing.canonicalFlightKey],
      routingVersion: newVersion,
      routingSchemaVersion: ROUTING_SCHEMA_VERSION,
      updatedAt: routingsLastUpdatedAt,
      updatedRecord: existing,
    };
    broadcast('routing:deactivated', eventPayload);

    res.json({
      success: true,
      routingVersion: newVersion,
      routingSchemaVersion: ROUTING_SCHEMA_VERSION,
      updatedRecord: existing,
      affectedCanonicalFlightKeys: [existing.canonicalFlightKey],
      updatedAt: routingsLastUpdatedAt,
    });
  } catch (err: any) {
    persistentRoutings = prevRoutings;
    res.status(500).json({ success: false, error: err.message || 'Failed to deactivate routing' });
  }
});

// POST /api/flight-routings/import
app.post('/api/flight-routings/import', (req: Request, res: Response) => {
  setStrictNoCacheHeaders(res);
  const prevRoutings = [...persistentRoutings];
  try {
    const { routings: importedList } = req.body;
    if (!Array.isArray(importedList)) {
      return res.status(400).json({ success: false, error: 'Import must be an array of flight routings' });
    }
    const sanitized: any[] = [];
    for (const raw of importedList) {
      const clean = sanitizeLoadedRoutingRecord(raw);
      if (!clean) {
        return res.status(400).json({ success: false, error: 'Import contains invalid flight routing record(s).' });
      }
      if (new Set(clean.destinationSectors).size !== clean.destinationSectors.length) {
        return res.status(400).json({ success: false, error: `Duplicate sectors found for ${clean.canonicalFlightKey}` });
      }
      sanitized.push(clean);
    }
    persistentRoutings = sanitized;
    const newVersion = incrementRoutingVersion();

    const affectedKeys = persistentRoutings.map((r) => r.canonicalFlightKey).filter(Boolean);
    const eventPayload = {
      eventId: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventType: 'routing:imported' as const,
      affectedCanonicalFlightKeys: affectedKeys,
      routingVersion: newVersion,
      routingSchemaVersion: ROUTING_SCHEMA_VERSION,
      updatedAt: routingsLastUpdatedAt,
      routings: persistentRoutings,
    };
    broadcast('routing:imported', eventPayload);

    res.json({
      success: true,
      routingVersion: newVersion,
      routingSchemaVersion: ROUTING_SCHEMA_VERSION,
      routings: persistentRoutings,
      updatedRecord: persistentRoutings[0] || {},
      affectedCanonicalFlightKeys: affectedKeys,
      updatedAt: routingsLastUpdatedAt,
    });
  } catch (err: any) {
    persistentRoutings = prevRoutings;
    res.status(500).json({ success: false, error: err.message || 'Failed to import routings' });
  }
});

// POST /api/flight-routings/:id/restore
app.post('/api/flight-routings/:id/restore', (req: Request, res: Response) => {
  setStrictNoCacheHeaders(res);
  const prevRoutings = persistentRoutings.map((r) => ({ ...r }));
  try {
    const id = req.params.id;
    const targetHistoryVersion = req.body?.versionItem || req.body?.historyVersion;
    const existing = persistentRoutings.find((r) => r.id === id);
    if (!existing || !targetHistoryVersion) {
      return res.status(404).json({ success: false, error: 'Record or history version not found' });
    }

    const nowISO = new Date().toISOString();
    const historyEntry = {
      version: existing.version,
      destinationSectors: [...existing.destinationSectors],
      canonicalRouting: existing.canonicalRouting,
      effectiveFrom: existing.effectiveFrom,
      effectiveUntil: existing.effectiveUntil,
      changedAt: existing.updatedAt,
      changedBy: existing.updatedBy,
      reason: `Restored to version v${targetHistoryVersion.version}`,
      source: existing.source,
    };

    existing.destinationSectors = [...targetHistoryVersion.destinationSectors];
    existing.canonicalRouting = targetHistoryVersion.canonicalRouting;
    existing.effectiveFrom = targetHistoryVersion.effectiveFrom;
    existing.effectiveUntil = targetHistoryVersion.effectiveUntil;
    existing.source = targetHistoryVersion.source;
    existing.version = (existing.version || 1) + 1;
    existing.updatedAt = nowISO;
    existing.updatedBy = req.body?.updatedBy || 'AOCC Controller';
    existing.versionHistory = [historyEntry, ...(existing.versionHistory || [])];

    const newVersion = incrementRoutingVersion();

    const eventPayload = {
      eventId: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventType: 'routing:restored' as const,
      canonicalFlightKey: existing.canonicalFlightKey,
      affectedCanonicalFlightKeys: [existing.canonicalFlightKey],
      routingVersion: newVersion,
      routingSchemaVersion: ROUTING_SCHEMA_VERSION,
      updatedAt: routingsLastUpdatedAt,
      updatedRecord: existing,
    };
    broadcast('routing:restored', eventPayload);

    res.json({
      success: true,
      routingVersion: newVersion,
      routingSchemaVersion: ROUTING_SCHEMA_VERSION,
      updatedRecord: existing,
      affectedCanonicalFlightKeys: [existing.canonicalFlightKey],
      updatedAt: routingsLastUpdatedAt,
    });
  } catch (err: any) {
    persistentRoutings = prevRoutings;
    res.status(500).json({ success: false, error: err.message || 'Failed to restore routing' });
  }
});

// DELETE /api/flight-routings/:id
app.delete('/api/flight-routings/:id', (req: Request, res: Response) => {
  setStrictNoCacheHeaders(res);
  const prevRoutings = [...persistentRoutings];
  try {
    const id = req.params.id;
    const existing = persistentRoutings.find((r) => r.id === id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Record not found' });
    }

    persistentRoutings = persistentRoutings.filter((r) => r.id !== id);
    const newVersion = incrementRoutingVersion();

    const eventPayload = {
      eventId: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventType: 'routing:deleted' as const,
      canonicalFlightKey: existing.canonicalFlightKey,
      affectedCanonicalFlightKeys: [existing.canonicalFlightKey],
      routingVersion: newVersion,
      routingSchemaVersion: ROUTING_SCHEMA_VERSION,
      updatedAt: routingsLastUpdatedAt,
      updatedRecord: existing,
    };
    broadcast('routing:deleted', eventPayload);

    res.json({
      success: true,
      routingVersion: newVersion,
      routingSchemaVersion: ROUTING_SCHEMA_VERSION,
      updatedRecord: existing,
      affectedCanonicalFlightKeys: [existing.canonicalFlightKey],
      updatedAt: routingsLastUpdatedAt,
    });
  } catch (err: any) {
    persistentRoutings = prevRoutings;
    res.status(500).json({ success: false, error: err.message || 'Failed to delete routing' });
  }
});

// PUT & POST /api/flight-routings/source-priority
const handleSourcePriorityUpdate = (req: Request, res: Response) => {
  setStrictNoCacheHeaders(res);
  const prevPriority = [...persistentSourcePriority];
  try {
    const { priority } = req.body;
    if (!Array.isArray(priority) || priority.length === 0) {
      return res.status(400).json({ success: false, error: 'Priority must be a non-empty array' });
    }
    persistentSourcePriority = priority;
    const newVersion = incrementRoutingVersion();

    const eventPayload = {
      eventId: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventType: 'routing:version_changed' as const,
      affectedCanonicalFlightKeys: persistentRoutings.map((r) => r.canonicalFlightKey),
      routingVersion: newVersion,
      routingSchemaVersion: ROUTING_SCHEMA_VERSION,
      updatedAt: routingsLastUpdatedAt,
      sourcePriority: persistentSourcePriority,
    };
    broadcast('routing:version_changed', eventPayload);

    res.json({
      success: true,
      routingVersion: newVersion,
      routingSchemaVersion: ROUTING_SCHEMA_VERSION,
      sourcePriority: persistentSourcePriority,
      affectedCanonicalFlightKeys: persistentRoutings.map((r) => r.canonicalFlightKey),
      updatedAt: routingsLastUpdatedAt,
    });
  } catch (err: any) {
    persistentSourcePriority = prevPriority;
    res.status(500).json({ success: false, error: err.message || 'Failed to update source priority' });
  }
};

// ============================================================================
// SERVER-AUTHORITATIVE ACTION PLAN PERSISTENCE & SYNCHRONIZATION REPOSITORY
// ============================================================================
let actionPlanDataVersion = 'ap-v0';
let actionPlansInitialized = false;
let actionPlansClearedByUser = false;
let persistentActionPlans: any[] = [];
let persistentProcessedTiIds: string[] = [];
let persistentActionPlanAuditLogs: any[] = [];
let actionPlansLastUpdatedAt = new Date().toISOString();
let actionPlansUpdatedBy = 'System AOCC';

function parseActionPlanVersionNum(version?: string): number {
  const m = String(version || '').match(/ap-v(\d+)/);
  return m ? parseInt(m[1], 10) : 0;
}

function loadPersistentActionPlans() {
  try {
    if (fs.existsSync(ACTION_PLANS_FILE)) {
      const data = JSON.parse(fs.readFileSync(ACTION_PLANS_FILE, 'utf-8'));
      if (data && typeof data === 'object') {
        if (typeof data.actionPlanVersion === 'string') {
          actionPlanDataVersion = data.actionPlanVersion;
        }
        if (typeof data.initialized === 'boolean') {
          actionPlansInitialized = data.initialized;
        } else if (Array.isArray(data.actionPlans)) {
          actionPlansInitialized = true;
        }
        if (typeof data.clearedByUser === 'boolean') {
          actionPlansClearedByUser = data.clearedByUser;
        }
        if (Array.isArray(data.actionPlans)) {
          persistentActionPlans = data.actionPlans;
        }
        if (Array.isArray(data.processedTiSourceIds)) {
          persistentProcessedTiIds = data.processedTiSourceIds;
        }
        if (Array.isArray(data.auditLogs)) {
          persistentActionPlanAuditLogs = data.auditLogs.slice(0, 250);
        }
        if (typeof data.updatedAt === 'string' && data.updatedAt) {
          actionPlansLastUpdatedAt = data.updatedAt;
        }
        if (typeof data.updatedBy === 'string' && data.updatedBy) {
          actionPlansUpdatedBy = data.updatedBy;
        }
      }
    }
  } catch (err) {
    console.error('[ActionPlans] Error loading persistent action plans:', err);
  }
}

function savePersistentActionPlans() {
  try {
    const dir = path.dirname(ACTION_PLANS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const payload = {
      actionPlanVersion: actionPlanDataVersion,
      initialized: actionPlansInitialized,
      clearedByUser: actionPlansClearedByUser,
      updatedAt: actionPlansLastUpdatedAt,
      updatedBy: actionPlansUpdatedBy,
      actionPlans: persistentActionPlans,
      processedTiSourceIds: persistentProcessedTiIds,
      auditLogs: persistentActionPlanAuditLogs.slice(0, 250),
    };
    const tmpFile = `${ACTION_PLANS_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2), 'utf-8');
    fs.renameSync(tmpFile, ACTION_PLANS_FILE);
  } catch (err) {
    console.error('[ActionPlans] Error saving persistent action plans:', err);
    throw err;
  }
}

function getActionPlanSnapshot() {
  return {
    success: true,
    actionPlanVersion: actionPlanDataVersion,
    initialized: actionPlansInitialized,
    clearedByUser: actionPlansClearedByUser,
    updatedAt: actionPlansLastUpdatedAt,
    updatedBy: actionPlansUpdatedBy,
    actionPlans: persistentActionPlans,
    processedTiSourceIds: persistentProcessedTiIds,
    auditLogs: persistentActionPlanAuditLogs.slice(0, 250),
  };
}

loadPersistentActionPlans();

// GET /api/action-plans
app.get('/api/action-plans', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  res.json(getActionPlanSnapshot());
});

// POST /api/action-plans/commit
app.post('/api/action-plans/commit', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  const prevVersion = actionPlanDataVersion;
  const prevInitialized = actionPlansInitialized;
  const prevCleared = actionPlansClearedByUser;
  const prevPlans = persistentActionPlans;
  const prevTiIds = persistentProcessedTiIds;
  const prevLogs = persistentActionPlanAuditLogs;
  const prevUpdatedAt = actionPlansLastUpdatedAt;
  const prevUpdatedBy = actionPlansUpdatedBy;

  try {
    const {
      operation = 'sync',
      baseVersion,
      actionPlans,
      clearedByUser,
      processedTiSourceIds,
      auditLogs,
      updatedBy = 'AOCC Operator',
      eventType = 'action_plan:updated',
      affectedIds,
    } = req.body || {};

    if (!Array.isArray(actionPlans)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid Action Plan payload: actionPlans must be an array.',
      });
    }

    if (operation === 'bootstrap' && actionPlansInitialized) {
      return res.status(409).json({
        success: false,
        conflict: true,
        error: 'Action Plan already initialized on server. Returning authoritative shared manifest.',
        snapshot: getActionPlanSnapshot(),
      });
    }

    const currentVerNum = parseActionPlanVersionNum(actionPlanDataVersion);
    const baseVerNum = parseActionPlanVersionNum(baseVersion);
    if (
      actionPlansInitialized &&
      operation !== 'bootstrap' &&
      typeof baseVersion === 'string' &&
      baseVerNum > 0 &&
      baseVerNum < currentVerNum
    ) {
      return res.status(409).json({
        success: false,
        conflict: true,
        error: 'Action Plan updated concurrently by another controller. Latest shared manifest returned.',
        snapshot: getActionPlanSnapshot(),
      });
    }

    const nextVerNum = currentVerNum + 1;
    actionPlanDataVersion = `ap-v${nextVerNum}`;
    actionPlansInitialized = true;
    actionPlansClearedByUser = operation === 'clear' || Boolean(clearedByUser);
    persistentActionPlans = actionPlans;
    if (Array.isArray(processedTiSourceIds)) {
      persistentProcessedTiIds = Array.from(new Set(processedTiSourceIds.map((x: any) => String(x))));
    } else if (operation === 'clear') {
      persistentProcessedTiIds = [];
    }
    if (Array.isArray(auditLogs)) {
      persistentActionPlanAuditLogs = auditLogs.slice(0, 250);
    }
    actionPlansLastUpdatedAt = new Date().toISOString();
    actionPlansUpdatedBy = String(updatedBy || 'AOCC Operator');

    savePersistentActionPlans();

    const wsEventType =
      operation === 'clear'
        ? 'action_plan:cleared'
        : eventType || 'action_plan:updated';

    const eventPayload = {
      eventId: `ap-evt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventType: wsEventType,
      operation,
      affectedIds: Array.isArray(affectedIds) ? affectedIds : undefined,
      actionPlanVersion: actionPlanDataVersion,
      initialized: actionPlansInitialized,
      clearedByUser: actionPlansClearedByUser,
      updatedAt: actionPlansLastUpdatedAt,
      updatedBy: actionPlansUpdatedBy,
      actionPlans: persistentActionPlans,
      processedTiSourceIds: persistentProcessedTiIds,
      auditLogs: persistentActionPlanAuditLogs.slice(0, 250),
      sourceClientId: (req.headers['x-client-id'] as string) || undefined,
    };

    broadcast(wsEventType, eventPayload);

    res.json({
      success: true,
      snapshot: getActionPlanSnapshot(),
      actionPlanVersion: actionPlanDataVersion,
      updatedAt: actionPlansLastUpdatedAt,
      updatedBy: actionPlansUpdatedBy,
    });
  } catch (err: any) {
    actionPlanDataVersion = prevVersion;
    actionPlansInitialized = prevInitialized;
    actionPlansClearedByUser = prevCleared;
    persistentActionPlans = prevPlans;
    persistentProcessedTiIds = prevTiIds;
    persistentActionPlanAuditLogs = prevLogs;
    actionPlansLastUpdatedAt = prevUpdatedAt;
    actionPlansUpdatedBy = prevUpdatedBy;
    res.status(500).json({
      success: false,
      error: err?.message || 'Failed to persist Action Plan to shared repository.',
    });
  }
});
app.put('/api/flight-routings/source-priority', handleSourcePriorityUpdate);
app.post('/api/flight-routings/source-priority', handleSourcePriorityUpdate);

// Server Authoritative DXB AOCC Broadcast state synchronized via AODB stream
export type BannerMode = 'INFO' | 'WEATHER_ALERT' | 'RUNWAY_OPS' | 'SECURITY' | 'CRITICAL';

export interface DxbAoccBroadcastState {
  id: string;
  text: string;
  mode: BannerMode;
  marquee: boolean;
  active: boolean;
  updatedAt: number;
  updatedBy: string;
  syncedAt: number;
  syncCycle: number;
}

let currentAoccBroadcast: DxbAoccBroadcastState = {
  id: `broadcast-${Date.now()}`,
  text: 'DXB AOCC OPERATIONAL ADVISORY: All runways & concourses operating under normal schedule. AODB live telemetry active.',
  mode: 'INFO',
  marquee: false,
  active: true,
  updatedAt: Date.now(),
  updatedBy: 'AOCC Network Control',
  syncedAt: Date.now(),
  syncCycle: 1,
};

// Fetch fresh flight records or fallback for AODB stream
async function refreshAodbFlights(): Promise<any[]> {
  const now = Date.now();
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2000);

    const minuteVersion = Math.floor(now / 60000);
    const dxbUrl = `https://dubaiairports.ae/docs/passengerslibraries/flights-library/flights-data.json?v=${minuteVersion}`;
    
    const response = await fetch(dxbUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        'Accept': 'application/json, text/plain, */*',
        'Accept-Language': 'en-US,en;q=0.9',
        'Referer': 'https://dubaiairports.ae/en/passengers/flights/arrivals',
        'Cache-Control': 'max-age=0',
      },
    });

    clearTimeout(timeout);

    if (response.ok) {
      const json = await response.json();
      if (json && Array.isArray(json.Flights) && json.Flights.length > 0) {
        const sanitizedFlights = json.Flights.map((f: any) => {
          if (f && typeof f.flightNumber === 'string') {
            return {
              ...f,
              flightNumber: f.flightNumber.replace(/\s*Z$/i, '').trim(),
            };
          }
          return f;
        });
        const assignedFlights = applyManualFlightAssignments(sanitizedFlights);
        cache = {
          data: { ...json, Flights: assignedFlights },
          timestamp: now,
        };
        return assignedFlights;
      }
    }
  } catch {
    // Upstream attempt timed out or failed
  }

  // If upstream was unavailable, check if existing cache is still within fresh TTL (55s)
  if (cache && Array.isArray(cache.data?.Flights) && cache.data.Flights.length > 0 && (now - cache.timestamp < CACHE_TTL_MS)) {
    return applyManualFlightAssignments(cache.data.Flights);
  }

  // No fabricated fallback: if upstream is unavailable, surface an empty feed so the UI shows "LIVE FLIGHT DATA UNAVAILABLE".
  const operationalFlights: any[] = [];
  cache = {
    data: { Flights: operationalFlights },
    timestamp: now,
  };
  return operationalFlights;
}

// Generate unified 60-Second AODB Stream Payload
function getAodbStreamPayload(flightsList?: any[]) {
  const flights = flightsList || cache?.data?.Flights || [];
  const now = Date.now();
  const elapsed = Math.floor((now - currentAoccBroadcast.syncedAt) / 1000);
  const nextSyncInSeconds = Math.max(0, 60 - (elapsed % 60));

  return {
    success: true,
    syncedAt: currentAoccBroadcast.syncedAt,
    nextSyncInSeconds,
    syncCycle: currentAoccBroadcast.syncCycle,
    aoccBroadcast: currentAoccBroadcast,
    flights,
    flightsCount: flights.length,
    serverTime: now,
    aodbStatus: 'ONLINE' as const,
  };
}

// 30-Second Authoritative AODB Stream & DXB AOCC Broadcast Synchronizer
// Synchronizes DXB AOCC Broadcast & AODB Flight Data to all connected app devices continuously
setInterval(async () => {
  try {
    currentAoccBroadcast.syncCycle += 1;
    currentAoccBroadcast.syncedAt = Date.now();
    const latestFlights = await refreshAodbFlights();
    try {
      const createdGateEvents = gateChangeMonitor.processFlights(latestFlights);
      gateChangeMonitor.pruneOldData();
      if (createdGateEvents.length > 0) {
        broadcast('gate_change:update', { type: 'processed', serverTime: new Date().toISOString() });
      }
    } catch (monitorErr) {
      console.error('[Gate Monitor] Sync cycle processing error:', monitorErr);
    }
    const payload = getAodbStreamPayload(latestFlights);

    // Broadcast synchronized AODB stream & AOCC broadcast to all devices
    broadcast('aodb:stream', payload);
    broadcast('aocc:broadcast_sync', payload);

    console.log(`[AODB Stream] 30s Cycle #${currentAoccBroadcast.syncCycle} synchronized across ${connectedClients.size} devices`);
  } catch (err) {
    console.error('[AODB Stream] 30s sync cycle error:', err);
  }
}, 30 * 1000);

// Quick Sync Codes store (Short 6-digit PIN sync for mobile without camera)
interface SyncCodeItem {
  code: string;
  profile: any;
  expiresAt: number;
}
const syncCodesStore = new Map<string, SyncCodeItem>();

// Clean expired sync codes periodically
setInterval(() => {
  const now = Date.now();
  for (const [code, item] of syncCodesStore.entries()) {
    if (item.expiresAt < now) {
      syncCodesStore.delete(code);
    }
  }
}, 30 * 1000);

// POST /api/sync-code - Generate 6-digit sync PIN for profile
app.post('/api/sync-code', (req: Request, res: Response) => {
  const { profile } = req.body;
  if (!profile || !profile.name) {
    return res.status(400).json({ success: false, error: 'Profile is required' });
  }

  // Generate 6-digit numeric PIN
  const code = Math.floor(100000 + Math.random() * 900000).toString();
  syncCodesStore.set(code, {
    code,
    profile,
    expiresAt: Date.now() + 10 * 60 * 1000, // 10 minutes
  });

  res.json({ success: true, code, expiresAt: Date.now() + 10 * 60 * 1000 });
});

// GET /api/sync-code/:code - Redeem 6-digit sync PIN
app.get('/api/sync-code/:code', (req: Request, res: Response) => {
  const code = (req.params.code || '').trim();
  const item = syncCodesStore.get(code);

  if (!item || item.expiresAt < Date.now()) {
    return res.status(404).json({ success: false, error: 'Sync code invalid or expired.' });
  }

  res.json({ success: true, profile: item.profile });
});

// GET /api/directories
app.get('/api/directories', (req: Request, res: Response) => {
  res.json({
    success: true,
    roles: operationalRoles,
    stations: dutyStations,
  });
});

// POST /api/directories
app.post('/api/directories', (req: Request, res: Response) => {
  const { roles, stations } = req.body;
  let changed = false;

  if (Array.isArray(roles)) {
    const nextRoles = Array.from(new Set(roles.map((r: string) => String(r).trim()).filter(Boolean)));
    if (JSON.stringify(nextRoles) !== JSON.stringify(operationalRoles)) {
      operationalRoles = nextRoles;
      changed = true;
    }
  }
  if (Array.isArray(stations)) {
    const nextStations = Array.from(new Set(stations.map((s: string) => String(s).trim()).filter(Boolean)));
    if (JSON.stringify(nextStations) !== JSON.stringify(dutyStations)) {
      dutyStations = nextStations;
      changed = true;
    }
  }

  if (changed) {
    savePersistentDirectories();

    // Broadcast to all WebSocket connections
    broadcast('directories:update', {
      roles: operationalRoles,
      stations: dutyStations,
    });
  }

  res.json({
    success: true,
    roles: operationalRoles,
    stations: dutyStations,
  });
});

// GET /api/settings
app.get('/api/settings', (req: Request, res: Response) => {
  res.json({
    success: true,
    operationalSettings: serverOperationalSettings ? sanitizeSharedOperationalSettings(serverOperationalSettings) : null,
    aoccBroadcast: currentAoccBroadcast,
  });
});

// POST /api/settings
app.post('/api/settings', (req: Request, res: Response) => {
  const { operationalSettings } = req.body;
  if (operationalSettings) {
    const sanitized = sanitizeSharedOperationalSettings(operationalSettings);
    serverOperationalSettings = sanitized;

    // Keep authoritative broadcast synced with operational settings if updated here
    if (sanitized.bannerText !== undefined) {
      currentAoccBroadcast = {
        ...currentAoccBroadcast,
        id: `broadcast-${Date.now()}`,
        text: String(sanitized.bannerText).trim(),
        mode: sanitized.bannerMode || currentAoccBroadcast.mode,
        marquee: sanitized.bannerMarquee !== undefined ? Boolean(sanitized.bannerMarquee) : currentAoccBroadcast.marquee,
        active: sanitized.showFeedBanner !== undefined ? Boolean(sanitized.showFeedBanner) : true,
        updatedAt: Date.now(),
        syncedAt: Date.now(),
      };
      const streamPayload = getAodbStreamPayload();
      broadcast('aocc:broadcast_sync', streamPayload);
      broadcast('aodb:stream', streamPayload);
    }

    broadcast('settings:update', { operationalSettings: sanitized });
  }
  res.json({
    success: true,
    operationalSettings: serverOperationalSettings,
    aoccBroadcast: currentAoccBroadcast,
  });
});

// GET /api/aocc/broadcast - Authoritative 60s AOCC Broadcast state
app.get('/api/aocc/broadcast', (_req: Request, res: Response) => {
  res.json({
    success: true,
    broadcast: currentAoccBroadcast,
    aodbStream: getAodbStreamPayload(),
  });
});

// POST /api/aocc/broadcast - Operator updates DXB AOCC broadcast across ALL devices
app.post('/api/aocc/broadcast', (req: Request, res: Response) => {
  const { text, mode, marquee, active, updatedBy } = req.body;
  if (!text || !String(text).trim()) {
    return res.status(400).json({ success: false, error: 'Broadcast text is required' });
  }

  currentAoccBroadcast = {
    ...currentAoccBroadcast,
    id: `broadcast-${Date.now()}`,
    text: String(text).trim(),
    mode: mode || currentAoccBroadcast.mode || 'INFO',
    marquee: marquee !== undefined ? Boolean(marquee) : currentAoccBroadcast.marquee,
    active: active !== undefined ? Boolean(active) : true,
    updatedAt: Date.now(),
    updatedBy: updatedBy ? String(updatedBy).trim() : 'AOCC Duty Supervisor',
    syncedAt: Date.now(),
  };

  if (serverOperationalSettings) {
    serverOperationalSettings.bannerText = currentAoccBroadcast.text;
    serverOperationalSettings.bannerMode = currentAoccBroadcast.mode;
    serverOperationalSettings.bannerMarquee = currentAoccBroadcast.marquee;
    serverOperationalSettings.showFeedBanner = currentAoccBroadcast.active;
  }

  const streamPayload = getAodbStreamPayload();
  // Broadcast immediately across all connected client devices
  broadcast('aocc:broadcast_sync', streamPayload);
  broadcast('aodb:stream', streamPayload);
  broadcast('settings:update', { operationalSettings: serverOperationalSettings });

  res.json({
    success: true,
    message: 'DXB AOCC Broadcast synchronized across all devices via AODB Stream',
    broadcast: currentAoccBroadcast,
    aodbStream: streamPayload,
  });
});

// GET /api/aodb/stream - Active AODB Stream status and synchronized AOCC broadcast
app.get('/api/aodb/stream', (_req: Request, res: Response) => {
  res.json(getAodbStreamPayload());
});

// Chat Types
export type UserStatus = 'online' | 'busy' | 'at_gate' | 'away';

export interface ChatUser {
  id: string;
  name: string;
  role: string;
  station: string;
  status: UserStatus;
  color: string;
  avatar?: string;
  joinedAt: number;
  lastActive: number;
  hasJoined?: boolean;
  shift?: string;
}

export type ChatChannelId = 'aocc-general' | 'gate-stand-coordination' | 'inbound-turnaround' | 'emergency-priority' | (string & {});

export interface ChatMessage {
  id: string;
  channel: ChatChannelId;
  userId: string;
  userName: string;
  userRole: string;
  userStation: string;
  userColor: string;
  userStatus: UserStatus;
  userShift?: string;
  text: string;
  urgent?: boolean;
  flightTag?: string;
  standTag?: string;
  gateTag?: string;
  timestamp: number;
  isPinned?: boolean;
  isSystem?: boolean;
  isPrivate?: boolean;
  recipientId?: string;
  recipientName?: string;
  recipientRole?: string;
  recipientStation?: string;
  replyTo?: {
    id: string;
    userName: string;
    text: string;
  };
  editedAt?: number;
  isDeleted?: boolean;
  clientMessageId?: string;
}

// In-memory chat storage - strictly real live messages (no demo/mock data)
const chatMessages: ChatMessage[] = [];

const chatSessions = new Map<string, { userId: string; expiresAt: number }>();
const CHAT_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
function issueChatSession(userId: string): { token: string; expiresAt: number } {
  const token = `chat-sess-${Date.now()}-${Math.random().toString(36).substring(2, 12)}`;
  const expiresAt = Date.now() + CHAT_SESSION_TTL_MS;
  chatSessions.set(token, { userId, expiresAt });
  return { token, expiresAt };
}
function validateChatSession(token: string | undefined, userId?: string): { userId: string; expiresAt: number } | null {
  if (!token || typeof token !== 'string') return null;
  const session = chatSessions.get(token);
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    chatSessions.delete(token);
    return null;
  }
  if (userId && session.userId !== userId) return null;
  session.expiresAt = Date.now() + CHAT_SESSION_TTL_MS;
  return session;
}
// Idempotency map for chat submissions: key `${userId}:${clientMessageId}` -> canonical message id
const chatMessageIdempotency = new Map<string, string>();

// Connected WebSocket Clients
interface ClientConnection {
  ws: WebSocket;
  user: ChatUser;
  isAlive: boolean;
  sessionToken?: string;
}
const connectedClients = new Map<string, ClientConnection>();
// Every open socket, even when two tabs share one client id.
const openSockets = new Set<WebSocket>();
const announcedOperators = new Set<string>();

// Colors for operator avatars
const OPERATOR_COLORS = [
  '#10b981', '#38bdf8', '#f59e0b', '#ec4899', '#8b5cf6',
  '#06b6d4', '#f97316', '#84cc16', '#a855f7', '#14b8a6'
];

function getRandomColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = id.charCodeAt(i) + ((hash << 5) - hash);
  }
  return OPERATOR_COLORS[Math.abs(hash) % OPERATOR_COLORS.length];
}

function getActiveUsers(): ChatUser[] {
  const userMap = new Map<string, ChatUser>();
  for (const client of connectedClients.values()) {
    if (client.user && client.user.hasJoined && client.user.name) {
      const nameKey = client.user.name.trim().toLowerCase();
      const existing = userMap.get(nameKey);
      if (!existing || client.user.lastActive > existing.lastActive) {
        userMap.set(nameKey, { ...client.user });
      }
    }
  }
  return Array.from(userMap.values());
}

// For large teams (hundreds of online operators), coalesce roster broadcasts so
// a burst of joins/logins does not send the full user list to every socket each time.
let usersUpdateBroadcastTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleUsersUpdateBroadcast() {
  if (usersUpdateBroadcastTimer) return;
  usersUpdateBroadcastTimer = setTimeout(() => {
    usersUpdateBroadcastTimer = null;
    broadcast('users:update', { users: getActiveUsers() });
  }, 1000);
}

function broadcast(type: string, payload: any, excludeUserId?: string) {
  const messageStr = JSON.stringify({ type, payload });
  // Send to every open socket, not one socket per client id.
  // Two tabs in one browser share the same client id, so the map holds
  // only the newest socket and older tabs would miss live updates.
  openSockets.forEach((ws) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (excludeUserId) {
      for (const [userId, client] of connectedClients.entries()) {
        if (client.ws === ws && userId === excludeUserId) return;
      }
    }
    try {
      ws.send(messageStr);
    } catch (err) {
      console.error('[WS] Failed to send to client:', err);
    }
  });
}

interface FlightOperationalNoteVersion {
  id: string;
  action: 'created' | 'edited' | 'deleted';
  noteText: string;
  actorId: string;
  actorName: string;
  timestamp: number;
}

interface SharedFlightOperationalNote {
  id: string;
  flightKey: string;
  flightNumber: string;
  noteText: string;
  authorId: string;
  authorName: string;
  createdAt: number;
  updatedAt: number;
  shift: 'MORNING' | 'NIGHT';
  shiftLabel: string;
  deletedAt?: number;
  history: FlightOperationalNoteVersion[];
}

let persistentFlightOperationalNotes: SharedFlightOperationalNote[] = [];

function loadPersistentFlightOperationalNotes() {
  try {
    if (!fs.existsSync(FLIGHT_OPERATIONAL_NOTES_FILE)) return;
    const data = JSON.parse(fs.readFileSync(FLIGHT_OPERATIONAL_NOTES_FILE, 'utf-8'));
    if (Array.isArray(data.notes)) {
      persistentFlightOperationalNotes = data.notes.filter(
        (note: any) =>
          note &&
          typeof note.id === 'string' &&
          typeof note.flightKey === 'string' &&
          typeof note.authorId === 'string' &&
          Array.isArray(note.history)
      );
    }
  } catch (err) {
    console.error('[FlightOperationalNotes] Error loading shared notes:', err);
  }
}

function savePersistentFlightOperationalNotes(notes: SharedFlightOperationalNote[]) {
  const directory = path.dirname(FLIGHT_OPERATIONAL_NOTES_FILE);
  fs.mkdirSync(directory, { recursive: true });
  const temporaryFile = `${FLIGHT_OPERATIONAL_NOTES_FILE}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify({ notes }, null, 2), 'utf-8');
  fs.renameSync(temporaryFile, FLIGHT_OPERATIONAL_NOTES_FILE);
}

function getFlightNotesOperator(req: Request): ChatUser | null {
  const operatorId = String(req.header('x-operator-id') || '').trim();
  if (!operatorId) return null;
  const operator = connectedClients.get(operatorId)?.user;
  return operator?.hasJoined && operator.name ? operator : null;
}

loadPersistentFlightOperationalNotes();

// ---------------------------------------------------------------------------

// Data integrity rule for this whole block:
// every change is compared with the latest saved record, committed atomically,
// and broadcast only after the file write and the read-back succeed.
// Saved names, times, a locked route and unknown legacy fields are kept.
type IttBusMovementStatus = IttMovementStatusShape;
type IttBusRouteArea = IttRouteAreaShape;

interface IttBusAuditEntry {
  id: string;
  flightKey: string;
  operationalDate: string;
  action: 'RELEASED' | 'ARRIVED' | 'ESCORT_UPDATED' | 'ESCORT_CLEARED' | 'CLEARED';
  fromRevision: number;
  toRevision: number;
  operator: string;
  at: string;
}

type IttBusMovement = IttMovementRecordShape;

let persistentIttBusMovements: IttBusMovement[] = [];
let ittBusAuditLog: IttBusAuditEntry[] = [];
let ittBusSnapshotVersion = 0;
let ittBusFileCorrupt = false;
let ittMovementQueue: Promise<unknown> = Promise.resolve();

// Trip state (ITT Bus Operations)
interface IttBusTripRecord {
  internalId: string;
  tripId: string;
  busNumber: string;
  fromArea: string;
  toArea: string;
  route: string;
  operationalDate: string;
  inboundFlight: string;
  outboundFlight: string;
  destination: string;
  gate: string;
  passengerCount: number;
  linkedConnectionIds: string[];
  dispatchPaxSnapshot: number;
  releaseTimestamp: string;
  arrivalTimestamp: string;
  releasedBy: string;
  receivedBy: string;
  status: 'In Transit' | 'Arrived';
  migrationReviewStatus: 'OK' | 'REVIEW';
  createdAt: string;
  updatedAt: string;
  recordVersion: number;
  idempotencyKey?: string;
  idempotencyFingerprint?: string;
  auditEvents: { id: string; action: string; operator: string; at: string; fromVersion: number; toVersion: number }[];
}
let persistentIttBusTrips: IttBusTripRecord[] = [];
let ittBusTripCounter = 0;
let ittBusTripsSnapshotVersion = 0;
function parseTripCounterSafe(tripId: string): number {
  const m = String(tripId || '').match(/^ITT-(\d+)$/i);
  if (!m) return 0;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : 0;
}

// One process owns the file. The queue serialises every read-check-write.
function withIttMovementLock<T>(task: () => T | Promise<T>): Promise<T> {
  const run = ittMovementQueue.then(task, task);
  ittMovementQueue = run.catch(() => undefined);
  return run;
}

function ittMovementKey(outboundFlight: string, gate: string): string {
  return `${String(outboundFlight || '').trim().toUpperCase().replace(/\s+/g, '')}|${String(gate || '').trim().toUpperCase().replace(/\s+/g, '')}`;
}

function ittMovementRevisionSafe(movement: { revision?: number } | undefined): number {
  const value = Number(movement?.revision);
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function loadPersistentIttBusMovements() {
  ittBusFileCorrupt = false;
  try {
    if (!fs.existsSync(ITT_BUS_MOVEMENTS_FILE)) return;
    const raw = fs.readFileSync(ITT_BUS_MOVEMENTS_FILE, 'utf-8');
    let data: any;
    try {
      data = JSON.parse(raw);
    } catch (parseError) {
      ittBusFileCorrupt = true;
      console.error('[IttBusMovements] File is not valid JSON. Writes are blocked until it is fixed.', parseError);
      return;
    }
    if (Array.isArray(data.movements)) {
      persistentIttBusMovements = data.movements.filter(
        (m: any) => m && typeof m.flightKey === 'string' && (m.area === 'A' || m.area === 'C')
      );
    }
    if (Array.isArray(data.audit)) {
      ittBusAuditLog = data.audit.slice(0, 500);
    }
    if (Number.isFinite(Number(data.snapshotVersion))) {
      ittBusSnapshotVersion = Number(data.snapshotVersion);
    }
    if (Array.isArray(data.trips)) {
      persistentIttBusTrips = data.trips.filter((t: any) => t && typeof t.tripId === 'string');
    }
    if (Number.isFinite(Number(data.tripCounter))) {
      ittBusTripCounter = Number(data.tripCounter);
    } else if (persistentIttBusTrips.length > 0) {
      ittBusTripCounter = persistentIttBusTrips.reduce((max, t) => Math.max(max, parseTripCounterSafe(t.tripId)), 0);
    }
    if (Number.isFinite(Number(data.tripsSnapshotVersion))) {
      ittBusTripsSnapshotVersion = Number(data.tripsSnapshotVersion);
    } else {
      ittBusTripsSnapshotVersion = ittBusSnapshotVersion;
    }
  } catch (err) {
    ittBusFileCorrupt = true;
    console.error('[IttBusMovements] Error loading movements. Writes are blocked.', err);
  }
}

function savePersistentIttBusMovements() {
  if (ittBusFileCorrupt) {
    throw new Error('The movement file is not readable. No save was made.');
  }
  const directory = path.dirname(ITT_BUS_MOVEMENTS_FILE);
  fs.mkdirSync(directory, { recursive: true });
  const backupFile = `${ITT_BUS_MOVEMENTS_FILE}.bak`;
  if (fs.existsSync(ITT_BUS_MOVEMENTS_FILE) && !fs.existsSync(backupFile)) {
    fs.copyFileSync(ITT_BUS_MOVEMENTS_FILE, backupFile);
  }
  const temporaryFile = path.join(directory, `${path.basename(ITT_BUS_MOVEMENTS_FILE)}.${process.pid}.tmp`);
      const payload = JSON.stringify(
    {
      snapshotVersion: ittBusSnapshotVersion,
      movements: persistentIttBusMovements,
      audit: ittBusAuditLog,
      trips: persistentIttBusTrips,
      tripCounter: ittBusTripCounter,
      tripsSnapshotVersion: ittBusTripsSnapshotVersion,
    },
    null,
    2
  );
  fs.writeFileSync(temporaryFile, payload, 'utf-8');
  try {
    fs.renameSync(temporaryFile, ITT_BUS_MOVEMENTS_FILE);
  } catch (err) {
    try {
      fs.unlinkSync(temporaryFile);
    } catch {
      // ignore cleanup failure
    }
    throw err;
  }
}

function getIttBusMovementsSnapshot() {
  return [...persistentIttBusMovements].sort((a, b) => b.updatedAt - a.updatedAt);
}

function getIttBusSnapshotVersion() {
  return ittBusSnapshotVersion;
}

function gstHmFromIsoServer(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dubai',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '00';
    return `${getPart('hour')}:${getPart('minute')}`;
  } catch {
    return '';
  }
}

function gstDateFromIsoServer(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dubai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '';
    return `${getPart('year')}-${getPart('month')}-${getPart('day')}`;
  } catch {
    return '';
  }
}

function findMovementForUpdate(
  flightKey: string,
  operationalDate: string
): { existing?: IttBusMovement; error?: string } {
  const sameKey = persistentIttBusMovements.filter((m) => m.flightKey === flightKey);
  if (operationalDate) {
    const exact = sameKey.filter((m) => (m.operationalDate || '') === operationalDate);
    if (exact.length > 1) return { error: 'Movement needs review. More than one saved movement matches this flight.' };
    if (exact.length === 1) return { existing: exact[0] };
    const dated = sameKey.filter((m) => Boolean(m.operationalDate));
    if (dated.length > 0) return { existing: undefined };
    const undated = sameKey.filter((m) => !m.operationalDate);
    if (undated.length > 1) return { error: 'Movement needs review. More than one saved movement matches this flight.' };
    return { existing: undated[0] };
  }
  const dated = sameKey.filter((m) => Boolean(m.operationalDate));
  if (dated.length > 0) {
    return { error: 'This flight has movements for more than one date. Open the matching date.' };
  }
  if (sameKey.length > 1) return { error: 'Movement needs review. More than one saved movement matches this flight.' };
  return { existing: sameKey[0] };
}

loadPersistentIttBusMovements();

app.get('/api/itt-bus/movements', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    success: true,
    movements: getIttBusMovementsSnapshot(),
    snapshotVersion: getIttBusSnapshotVersion(),
  });
});

app.post('/api/itt-bus/movements', (req: Request, res: Response) => {
  const operator = getFlightNotesOperator(req);
  if (!operator) {
    return res.status(401).json({ success: false, error: 'Sign in as an operator to update bus movement.' });
  }

  void withIttMovementLock(() => {
    const body = req.body || {};

    const expectedRevisionRaw = body.expectedRevision;
    const expectedRevision = Number(expectedRevisionRaw);
    if (
      expectedRevisionRaw === undefined ||
      expectedRevisionRaw === null ||
      expectedRevisionRaw === '' ||
      !Number.isFinite(expectedRevision) ||
      expectedRevision < 0
    ) {
      res.status(400).json({ success: false, error: 'expectedRevision is required.' });
      return;
    }

    const outboundFlight = String(body.outboundFlight || '')
      .trim()
      .toUpperCase()
      .replace(/\s+/g, ' ')
      .slice(0, 40);
    const gate = String(body.gate || '')
      .trim()
      .toUpperCase()
      .replace(/\s+/g, '')
      .slice(0, 20);
    const area = normalizeRouteArea(body.area);
    const statusRaw = String(body.movementStatus || '').trim().toUpperCase();
    const movementStatus: IttBusMovementStatus | null =
      statusRaw === 'WAITING' || statusRaw === 'RELEASED' || statusRaw === 'ARRIVED'
        ? (statusRaw as IttBusMovementStatus)
        : null;
    const routeFrom = normalizeRouteArea(body.routeFrom);
    const routeTo = normalizeRouteArea(body.routeTo);

    if (!outboundFlight || !gate || !area || !movementStatus || !routeFrom || !routeTo) {
      res.status(400).json({ success: false, error: 'Flight, gate, A/C area, status and route fields are required.' });
      return;
    }

    const escortCheck = validateEscortName(body.escortedBy);
    if (!escortCheck.ok) {
      res.status(400).json({ success: false, error: escortCheck.error });
      return;
    }

    const serverNowIso = new Date().toISOString();
    const operationalDate = normalizeOperationalDate(body.operationalDate, serverNowIso);
    const flightKey = ittMovementKey(outboundFlight, gate);

    const found = findMovementForUpdate(flightKey, operationalDate);
    if (found.error) {
      res.status(409).json({ success: false, error: found.error, conflict: true });
      return;
    }
    const existing = found.existing;

    const savedRevision = ittMovementRevisionSafe(existing);
    if (expectedRevision !== savedRevision) {
      res.status(409).json({
        success: false,
        error: 'This flight changed. Reload and try again.',
        conflict: true,
      });
      return;
    }

    const previousStatus: IttBusMovementStatus = existing?.movementStatus || 'WAITING';
    const transition = checkMovementTransition(previousStatus, movementStatus);
    if (transition === 'invalid') {
      const message =
        previousStatus === 'WAITING' && movementStatus === 'ARRIVED'
          ? 'Mark Released first.'
          : previousStatus === 'ARRIVED' && movementStatus === 'RELEASED'
            ? 'This bus already arrived.'
            : 'That movement step is not allowed.';
      res.status(409).json({ success: false, error: message, conflict: true });
      return;
    }

    // The route is confirmed by the release and locked after it.
    let nextRouteFrom = existing?.routeFrom || '';
    let nextRouteTo = existing?.routeTo || '';
    if (previousStatus !== 'WAITING') {
      if (existing && (routeFrom !== existing.routeFrom || routeTo !== existing.routeTo)) {
        res.status(409).json({ success: false, error: 'Route locked after release.', conflict: true });
        return;
      }
    } else if (transition === 'release') {
      if (!isValidRoute(routeFrom, routeTo)) {
        res.status(409).json({ success: false, error: 'Choose the bus route first.', conflict: true });
        return;
      }
      nextRouteFrom = routeFrom;
      nextRouteTo = routeTo;
    } else {
      res.status(409).json({ success: false, error: 'Choose the bus route first.', conflict: true });
      return;
    }

    const attribution = applyMovementAttribution(
      existing,
      { movementStatus, escortedBy: escortCheck.value, clearEscort: Boolean(body.clearEscort) },
      operator.name,
      serverNowIso
    );

    if (
      attribution.releasedAtIso &&
      attribution.arrivedAtIso &&
      Date.parse(attribution.arrivedAtIso) < Date.parse(attribution.releasedAtIso)
    ) {
      res.status(409).json({ success: false, error: 'Arrival cannot be before release.', conflict: true });
      return;
    }

    const destination =
      String(body.destination || '').trim().toUpperCase().slice(0, 40) || existing?.destination || '';
    const departureTime = String(body.departureTime || '').trim().slice(0, 20) || existing?.departureTime || '';
    const totalPaxRaw = Number(body.totalPax);
    const totalPax =
      Number.isFinite(totalPaxRaw) && totalPaxRaw > 0
        ? Math.round(totalPaxRaw)
        : existing?.totalPax || 0;

    const identical =
      Boolean(existing) &&
      transition === 'metadata' &&
      attribution.escortedBy === (existing?.escortedBy || '') &&
      !body.clearEscort &&
      (escortCheck.value === undefined || escortCheck.value === (existing?.escortedBy || ''));

    if (identical && existing) {
      res.json({
        success: true,
        unchanged: true,
        movement: existing,
        movements: getIttBusMovementsSnapshot(),
        snapshotVersion: getIttBusSnapshotVersion(),
      });
      return;
    }

    const next: IttBusMovement = {
      ...(existing || {}),
      flightKey,
      outboundFlight,
      gate,
      area: existing?.area || area,
      destination,
      departureTime,
      totalPax,
      operationalDate: operationalDate || existing?.operationalDate || '',
      movementStatus,
      releasedAt: attribution.releasedAt,
      arrivedAt: attribution.arrivedAt,
      releasedAtIso: attribution.releasedAtIso,
      arrivedAtIso: attribution.arrivedAtIso,
      routeFrom: nextRouteFrom as IttBusRouteArea,
      routeTo: nextRouteTo as IttBusRouteArea,
      releasedBy: attribution.releasedBy,
      arrivedBy: attribution.arrivedBy,
      escortedBy: attribution.escortedBy,
      updatedBy: operator.name,
      updatedAt: attribution.updatedAt,
      revision: savedRevision + 1,
    };

    const action: IttBusAuditEntry['action'] =
      transition === 'release'
        ? 'RELEASED'
        : transition === 'arrive'
          ? 'ARRIVED'
          : body.clearEscort
            ? 'ESCORT_CLEARED'
            : 'ESCORT_UPDATED';

    const previousMovements = persistentIttBusMovements;
    const previousAudit = ittBusAuditLog;
    const previousVersion = ittBusSnapshotVersion;

    persistentIttBusMovements = [
      next,
      ...previousMovements.filter((m) => m !== existing),
    ];
    ittBusSnapshotVersion = previousVersion + 1;
    ittBusAuditLog = [
      {
        id: `itt-audit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        flightKey,
        operationalDate: next.operationalDate || '',
        action,
        fromRevision: savedRevision,
        toRevision: next.revision || 0,
        operator: operator.name,
        at: serverNowIso,
      },
      ...previousAudit,
    ].slice(0, 500);

    try {
      savePersistentIttBusMovements();
    } catch (err) {
      persistentIttBusMovements = previousMovements;
      ittBusAuditLog = previousAudit;
      ittBusSnapshotVersion = previousVersion;
      console.error('[IttBusMovements] Save failed. Nothing changed.', err);
      res.status(500).json({ success: false, error: 'Could not save movement. Nothing changed.' });
      return;
    }

    // Read back before any broadcast. A failed read means saved but unconfirmed.
    let confirmed = false;
    try {
      const raw = fs.readFileSync(ITT_BUS_MOVEMENTS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      confirmed = Number(parsed?.snapshotVersion) === ittBusSnapshotVersion;
    } catch {
      confirmed = false;
    }

    if (!confirmed) {
      res.status(202).json({
        success: true,
        confirmed: false,
        message: 'Saved. Refresh to confirm.',
        movement: next,
        movements: getIttBusMovementsSnapshot(),
        snapshotVersion: getIttBusSnapshotVersion(),
      });
      return;
    }

    broadcast('itt_bus:movement_update', {
      movements: getIttBusMovementsSnapshot(),
      movement: next,
      snapshotVersion: getIttBusSnapshotVersion(),
    });

    res.json({
      success: true,
      movement: next,
      movements: getIttBusMovementsSnapshot(),
      snapshotVersion: getIttBusSnapshotVersion(),
    });
  }).catch((err) => {
    console.error('[IttBusMovements] Unexpected error.', err);
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: 'Could not save movement. Nothing changed.' });
    }
  });
});

// POST /api/itt-bus/movements/clear - delete board rows for every user
app.post('/api/itt-bus/movements/clear', (req: Request, res: Response) => {
  const operator = getFlightNotesOperator(req);
  if (!operator) {
    return res.status(401).json({ success: false, error: 'Sign in as an operator to clear bus movement.' });
  }

  const scopeRaw = String(req.body?.scope || 'all').trim().toLowerCase();
  const scope: 'all' | 'completed' = scopeRaw === 'completed' ? 'completed' : 'all';

  void withIttMovementLock(() => {
    const targets =
      scope === 'completed'
        ? persistentIttBusMovements.filter((m) => m.movementStatus === 'ARRIVED')
        : [...persistentIttBusMovements];

    if (targets.length === 0) {
      res.json({
        success: true,
        cleared: 0,
        movements: getIttBusMovementsSnapshot(),
        snapshotVersion: getIttBusSnapshotVersion(),
      });
      return;
    }

    const previousMovements = persistentIttBusMovements;
    const previousAudit = ittBusAuditLog;
    const previousVersion = ittBusSnapshotVersion;
    const removed = new Set(targets);
    const serverNowIso = new Date().toISOString();

    persistentIttBusMovements = previousMovements.filter((m) => !removed.has(m));
    ittBusSnapshotVersion = previousVersion + 1;
    ittBusAuditLog = [
      ...targets.map((m, index) => ({
        id: `itt-audit-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`,
        flightKey: m.flightKey,
        operationalDate: m.operationalDate || '',
        action: 'CLEARED' as const,
        fromRevision: ittMovementRevisionSafe(m),
        toRevision: ittMovementRevisionSafe(m) + 1,
        operator: operator.name,
        at: serverNowIso,
      })),
      ...previousAudit,
    ].slice(0, 500);

    try {
      savePersistentIttBusMovements();
    } catch (err) {
      persistentIttBusMovements = previousMovements;
      ittBusAuditLog = previousAudit;
      ittBusSnapshotVersion = previousVersion;
      console.error('[IttBusMovements] Clear failed. Nothing changed.', err);
      res.status(500).json({ success: false, error: 'Could not clear the board. Nothing changed.' });
      return;
    }

    let confirmed = false;
    try {
      const raw = fs.readFileSync(ITT_BUS_MOVEMENTS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      confirmed = Number(parsed?.snapshotVersion) === ittBusSnapshotVersion;
    } catch {
      confirmed = false;
    }

    if (!confirmed) {
      res.status(202).json({
        success: true,
        confirmed: false,
        message: 'Cleared. Refresh to confirm.',
        cleared: targets.length,
        movements: getIttBusMovementsSnapshot(),
        snapshotVersion: getIttBusSnapshotVersion(),
      });
      return;
    }

    broadcast('itt_bus:movement_update', {
      movements: getIttBusMovementsSnapshot(),
      snapshotVersion: getIttBusSnapshotVersion(),
    });

    res.json({
      success: true,
      cleared: targets.length,
      movements: getIttBusMovementsSnapshot(),
      snapshotVersion: getIttBusSnapshotVersion(),
    });
  }).catch((err) => {
    console.error('[IttBusMovements] Unexpected clear error.', err);
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: 'Could not clear the board. Nothing changed.' });
    }
  });
});

function getIttBusTripsSnapshot() {
  return [...persistentIttBusTrips].sort((a, b) => {
    const ta = Date.parse(a.releaseTimestamp || a.createdAt || '') || 0;
    const tb = Date.parse(b.releaseTimestamp || b.createdAt || '') || 0;
    if (tb !== ta) return tb - ta;
    return (b.recordVersion || 0) - (a.recordVersion || 0);
  });
}

app.get('/api/itt-bus/trips', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ success: true, trips: getIttBusTripsSnapshot(), tripCounter: ittBusTripCounter, collectionVersion: ittBusTripsSnapshotVersion });
});

app.post('/api/itt-bus/trips/release', (req: Request, res: Response) => {
  const operator = getFlightNotesOperator(req);
  if (!operator) return res.status(401).json({ success: false, error: 'Sign in as an operator to release a bus.' });
  void withIttMovementLock(() => {
    const body = req.body || {};
    const busNumber = String(body.busNumber || '').trim().slice(0, 20);
    const fromArea = String(body.fromArea || '').trim().toUpperCase().slice(0, 10);
    const toArea = String(body.toArea || '').trim().toUpperCase().slice(0, 10);
    const inboundFlight = String(body.inboundFlight || '').trim().toUpperCase().slice(0, 20);
    const outboundFlight = String(body.outboundFlight || '').trim().toUpperCase().slice(0, 40);
    const destination = String(body.destination || '').trim().slice(0, 40);
    const gate = String(body.gate || '').trim().toUpperCase().slice(0, 20);
    const passengerCount = Number.isFinite(Number(body.passengerCount)) ? Math.max(0, Math.round(Number(body.passengerCount))) : 0;
    const operationalDate = String(body.operationalDate || '').trim().slice(0, 20);
    const linkedConnectionIds = Array.isArray(body.linkedConnectionIds) ? body.linkedConnectionIds.map((x: any) => String(x).trim()).filter(Boolean) : [];
    const idempotencyKey = String(body.idempotencyKey || '').trim().slice(0, 80);
    const force = Boolean(body.force);

    if (!busNumber || !fromArea || !toArea) {
      return res.status(400).json({ success: false, error: 'Bus number, from area and to area are required.' });
    }
    if (!idempotencyKey) {
      return res.status(400).json({ success: false, error: 'Idempotency key is required.' });
    }

    const fingerprint = JSON.stringify({ busNumber, fromArea, toArea, inboundFlight, outboundFlight, destination, gate, passengerCount, operationalDate, linkedConnectionIds, force });
    // idempotency check
    const existingByIdem = persistentIttBusTrips.find((t) => t.idempotencyKey === idempotencyKey);
    if (existingByIdem) {
      if (existingByIdem.idempotencyFingerprint && existingByIdem.idempotencyFingerprint !== fingerprint) {
        return res.status(409).json({ success: false, code: 'IDEMPOTENCY_CONFLICT', error: 'Same idempotency key with a different payload.', trip: existingByIdem });
      }
      return res.json({ success: true, trip: existingByIdem, trips: getIttBusTripsSnapshot(), collectionVersion: ittBusTripsSnapshotVersion });
    }

    // active trip check
    const active = persistentIttBusTrips.filter((t) => String(t.busNumber).toLowerCase() === busNumber.toLowerCase() && t.status === 'In Transit');
    if (active.length > 0 && !force) {
      return res.status(409).json({ success: false, code: 'BUS_ACTIVE', error: 'Bus already has an active movement.', activeTrip: active[0] });
    }

    const serverNowIso = new Date().toISOString();
    ittBusTripCounter = Math.max(ittBusTripCounter, persistentIttBusTrips.reduce((m, t) => Math.max(m, parseTripCounterSafe(t.tripId)), 0)) + 1;
    const tripId = `ITT-${String(ittBusTripCounter).padStart(3, '0')}`;
    const internalId = `trip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const trip: IttBusTripRecord = {
      internalId,
      tripId,
      busNumber,
      fromArea,
      toArea,
      route: `${fromArea} -> ${toArea}`,
      operationalDate: operationalDate || '',
      inboundFlight,
      outboundFlight,
      destination,
      gate,
      passengerCount,
      linkedConnectionIds,
      dispatchPaxSnapshot: passengerCount,
      releaseTimestamp: serverNowIso,
      arrivalTimestamp: '',
      releasedBy: operator.name,
      receivedBy: '',
      status: 'In Transit',
      migrationReviewStatus: 'OK',
      createdAt: serverNowIso,
      updatedAt: serverNowIso,
      recordVersion: 1,
      idempotencyKey,
      idempotencyFingerprint: fingerprint,
      auditEvents: [{ id: `evt-${Date.now()}`, action: 'RELEASED', operator: operator.name, at: serverNowIso, fromVersion: 0, toVersion: 1 }],
    };

    const previousTrips = persistentIttBusTrips;
    const previousVersion = ittBusTripsSnapshotVersion;
    persistentIttBusTrips = [trip, ...previousTrips];
    ittBusTripsSnapshotVersion = previousVersion + 1;

    try {
      // reuse atomic save by bumping movement version too? keep separate; save file
      savePersistentIttBusMovements();
    } catch (err) {
      persistentIttBusTrips = previousTrips;
      ittBusTripsSnapshotVersion = previousVersion;
      console.error('[IttBusTrips] Save failed.', err);
      return res.status(500).json({ success: false, error: 'Could not save trip. Nothing changed.' });
    }

    // read-back check
    let confirmed = false;
    try {
      const raw = fs.readFileSync(ITT_BUS_MOVEMENTS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      confirmed = Array.isArray(parsed?.trips) && parsed.trips.some((t: any) => t.tripId === trip.tripId);
    } catch { confirmed = false; }

    broadcast('itt_bus:movement_update', { trips: getIttBusTripsSnapshot(), trip, snapshotVersion: ittBusSnapshotVersion, collectionVersion: ittBusTripsSnapshotVersion });
    if (!confirmed) {
      return res.status(202).json({ success: true, unconfirmed: true, trip, trips: getIttBusTripsSnapshot(), collectionVersion: ittBusTripsSnapshotVersion });
    }
    return res.json({ success: true, trip, trips: getIttBusTripsSnapshot(), collectionVersion: ittBusTripsSnapshotVersion });
  }).catch((err) => {
    console.error('[IttBusTrips] Unexpected release error.', err);
    if (!res.headersSent) res.status(500).json({ success: false, error: 'Could not release bus.' });
  });
});

app.post('/api/itt-bus/trips/:tripId/arrive', (req: Request, res: Response) => {
  const operator = getFlightNotesOperator(req);
  if (!operator) return res.status(401).json({ success: false, error: 'Sign in as an operator to mark arrived.' });
  const tripId = String(req.params.tripId || '').trim();
  const body = req.body || {};
  const clientVersion = Number(body.recordVersion);
  const idempotencyKey = String(body.idempotencyKey || '').trim().slice(0, 80);
  void withIttMovementLock(() => {
    const idx = persistentIttBusTrips.findIndex((t) => t.tripId === tripId);
    if (idx < 0) return res.status(404).json({ success: false, error: 'Trip not found.' });
    const trip = persistentIttBusTrips[idx];
    // idempotent retry
    if (idempotencyKey && trip.idempotencyKey === idempotencyKey && trip.status === 'Arrived') {
      return res.json({ success: true, trip, trips: getIttBusTripsSnapshot(), collectionVersion: ittBusTripsSnapshotVersion });
    }
    if (trip.status === 'Arrived') {
      return res.status(409).json({ success: false, code: 'ALREADY_ARRIVED', error: 'This trip has already been marked as arrived.', trip });
    }
    // stale version check
    if (Number.isFinite(clientVersion) && clientVersion !== (trip.recordVersion || 0)) {
      return res.status(409).json({ success: false, code: 'VERSION_CONFLICT', error: 'Trip was updated by another operator. Refresh and retry.', trip });
    }
    // destination area authorization: operator must be authorized for the destination (toArea)
    const opStation = String(operator.station || '').toLowerCase();
    const destArea = String(trip.toArea || '').toUpperCase();
    // Permissive area authorization: reject only when the operator's station clearly
    // indicates the opposite area.
    const isAlphaStation = opStation.includes('alpha') || opStation.includes('concourse a');
    const isCharlieStation = opStation.includes('charlie') || opStation.includes('concourse c');
    let authorized = true;
    if (destArea === 'A' && isCharlieStation && !isAlphaStation) authorized = false;
    if (destArea === 'C' && isAlphaStation && !isCharlieStation) authorized = false;
    if (!authorized) {
      return res.status(403).json({ success: false, code: 'NOT_AUTHORIZED', error: `Operator not authorized for destination area ${destArea}.` });
    }
    const serverNowIso = new Date().toISOString();
    const mins = Math.round((Date.parse(serverNowIso) - Date.parse(trip.releaseTimestamp)) / 60000);
    const updated: IttBusTripRecord = {
      ...trip,
      status: 'Arrived',
      arrivalTimestamp: serverNowIso,
      receivedBy: operator.name,
      updatedAt: serverNowIso,
      recordVersion: (trip.recordVersion || 0) + 1,
      auditEvents: [{ id: `evt-${Date.now()}`, action: 'ARRIVED', operator: operator.name, at: serverNowIso, fromVersion: trip.recordVersion || 0, toVersion: (trip.recordVersion || 0) + 1 }, ...(trip.auditEvents || [])],
    };
    const previousTrips = persistentIttBusTrips;
    const previousVersion = ittBusTripsSnapshotVersion;
    persistentIttBusTrips = previousTrips.map((t) => (t.tripId === tripId ? updated : t));
    ittBusTripsSnapshotVersion = previousVersion + 1;
    try {
      savePersistentIttBusMovements();
    } catch (err) {
      persistentIttBusTrips = previousTrips;
      ittBusTripsSnapshotVersion = previousVersion;
      console.error('[IttBusTrips] Save failed.', err);
      return res.status(500).json({ success: false, error: 'Could not save arrival. Nothing changed.' });
    }
    broadcast('itt_bus:movement_update', { trips: getIttBusTripsSnapshot(), trip: updated, snapshotVersion: ittBusSnapshotVersion, collectionVersion: ittBusTripsSnapshotVersion });
    return res.json({ success: true, trip: updated, trips: getIttBusTripsSnapshot(), collectionVersion: ittBusTripsSnapshotVersion });
  }).catch((err) => {
    console.error('[IttBusTrips] Unexpected arrive error.', err);
    if (!res.headersSent) res.status(500).json({ success: false, error: 'Could not mark arrived.' });
  });
});

app.get('/api/flight-operational-notes/:flightKey', (req: Request, res: Response) => {
  const flightKey = String(req.params.flightKey || '').trim();
  if (!flightKey || flightKey.length > 200) {
    return res.status(400).json({ error: 'A valid flight key is required.' });
  }
  res.setHeader('Cache-Control', 'no-store');
  const notes = persistentFlightOperationalNotes
    .filter((note) => note.flightKey === flightKey)
    .sort((a, b) => b.createdAt - a.createdAt);
  return res.json({ success: true, notes });
});

app.post('/api/flight-operational-notes', (req: Request, res: Response) => {
  const operator = getFlightNotesOperator(req);
  if (!operator) return res.status(401).json({ error: 'Sign in as an operator to add a shared note.' });

  const flightKey = String(req.body?.flightKey || '').trim();
  const flightNumber = String(req.body?.flightNumber || '').trim().slice(0, 40);
  const noteText = String(req.body?.noteText || '').trim();
  if (!flightKey || flightKey.length > 200 || !noteText || noteText.length > 10000) {
    return res.status(400).json({ error: 'A flight and note text of 1–10,000 characters are required.' });
  }

  const now = Date.now();
  const shift = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai',
    hour: '2-digit',
    hour12: false,
  }).format(new Date(now));
  const currentShift = Number(shift) >= 5 && Number(shift) < 17 ? 'MORNING' : 'NIGHT';
  const shiftLabel = currentShift === 'MORNING' ? 'Morning Shift (05:00 - 17:00)' : 'Night Shift (17:00 - 05:00)';
  const noteId = `ops-note-${now}-${Math.random().toString(36).slice(2, 10)}`;
  const note: SharedFlightOperationalNote = {
    id: noteId,
    flightKey,
    flightNumber,
    noteText,
    authorId: operator.id,
    authorName: operator.name,
    createdAt: now,
    updatedAt: now,
    shift: currentShift,
    shiftLabel,
    history: [{
      id: `${noteId}-v1`,
      action: 'created',
      noteText,
      actorId: operator.id,
      actorName: operator.name,
      timestamp: now,
    }],
  };

  const nextNotes = [note, ...persistentFlightOperationalNotes];
  try {
    savePersistentFlightOperationalNotes(nextNotes);
    persistentFlightOperationalNotes = nextNotes;
  } catch (err) {
    console.error('[FlightOperationalNotes] Error saving shared note:', err);
    return res.status(500).json({ error: 'Could not save the shared note.' });
  }
  broadcast('flight_operational_notes:update', { flightKey });
  return res.status(201).json({ success: true, note });
});

app.put('/api/flight-operational-notes/:noteId', (req: Request, res: Response) => {
  const operator = getFlightNotesOperator(req);
  if (!operator) return res.status(401).json({ error: 'Sign in as an operator to edit a shared note.' });

  const noteIndex = persistentFlightOperationalNotes.findIndex((note) => note.id === req.params.noteId);
  if (noteIndex < 0) return res.status(404).json({ error: 'Shared note not found.' });
  const current = persistentFlightOperationalNotes[noteIndex];
  if (current.authorId !== operator.id) return res.status(403).json({ error: 'You can only edit notes you added.' });
  if (current.deletedAt) return res.status(409).json({ error: 'Deleted notes cannot be edited.' });

  const noteText = String(req.body?.noteText || '').trim();
  if (!noteText || noteText.length > 10000) {
    return res.status(400).json({ error: 'Note text must contain 1–10,000 characters.' });
  }
  if (noteText === current.noteText) return res.json({ success: true, note: current });

  const now = Date.now();
  const updated: SharedFlightOperationalNote = {
    ...current,
    noteText,
    updatedAt: now,
    history: [...current.history, {
      id: `${current.id}-v${current.history.length + 1}`,
      action: 'edited',
      noteText,
      actorId: operator.id,
      actorName: operator.name,
      timestamp: now,
    }],
  };
  const nextNotes = [...persistentFlightOperationalNotes];
  nextNotes[noteIndex] = updated;
  try {
    savePersistentFlightOperationalNotes(nextNotes);
    persistentFlightOperationalNotes = nextNotes;
  } catch (err) {
    console.error('[FlightOperationalNotes] Error updating shared note:', err);
    return res.status(500).json({ error: 'Could not update the shared note.' });
  }
  broadcast('flight_operational_notes:update', { flightKey: current.flightKey });
  return res.json({ success: true, note: updated });
});

app.delete('/api/flight-operational-notes/:noteId', (req: Request, res: Response) => {
  const operator = getFlightNotesOperator(req);
  if (!operator) return res.status(401).json({ error: 'Sign in as an operator to delete a shared note.' });

  const noteIndex = persistentFlightOperationalNotes.findIndex((note) => note.id === req.params.noteId);
  if (noteIndex < 0) return res.status(404).json({ error: 'Shared note not found.' });
  const current = persistentFlightOperationalNotes[noteIndex];
  if (current.authorId !== operator.id) return res.status(403).json({ error: 'You can only delete notes you added.' });
  if (current.deletedAt) return res.status(409).json({ error: 'This note has already been deleted.' });

  const now = Date.now();
  const updated: SharedFlightOperationalNote = {
    ...current,
    deletedAt: now,
    updatedAt: now,
    history: [...current.history, {
      id: `${current.id}-v${current.history.length + 1}`,
      action: 'deleted',
      noteText: current.noteText,
      actorId: operator.id,
      actorName: operator.name,
      timestamp: now,
    }],
  };
  const nextNotes = [...persistentFlightOperationalNotes];
  nextNotes[noteIndex] = updated;
  try {
    savePersistentFlightOperationalNotes(nextNotes);
    persistentFlightOperationalNotes = nextNotes;
  } catch (err) {
    console.error('[FlightOperationalNotes] Error deleting shared note:', err);
    return res.status(500).json({ error: 'Could not delete the shared note.' });
  }
  broadcast('flight_operational_notes:update', { flightKey: current.flightKey });
  return res.json({ success: true, note: updated });
});

// API Endpoint for DXB Live Flight Feed - Guaranteed Instant (<2ms) Response
app.get('/api/live-flights', async (req: Request, res: Response) => {
  const now = Date.now();
  const forceRefresh = req.query.refresh === '1';

  // If cache exists, is fresh (< CACHE_TTL_MS), and forceRefresh is NOT requested, serve fast response
  if (!forceRefresh && cache && Array.isArray(cache.data?.Flights) && cache.data.Flights.length > 0 && (now - cache.timestamp < CACHE_TTL_MS)) {
    return res.json({
      success: true,
      cached: true,
      fetchedAt: new Date(cache.timestamp).toISOString(),
      flights: cache.data.Flights,
      count: cache.data.Flights.length,
      aoccBroadcast: currentAoccBroadcast,
      syncCycle: currentAoccBroadcast.syncCycle,
      syncedAt: currentAoccBroadcast.syncedAt,
    });
  }

  // Actively refresh fresh live flight feed
  const flights = await refreshAodbFlights();
  return res.json({
    success: true,
    cached: false,
    fetchedAt: new Date(Date.now()).toISOString(),
    flights,
    count: flights.length,
    aoccBroadcast: currentAoccBroadcast,
    syncCycle: currentAoccBroadcast.syncCycle,
    syncedAt: currentAoccBroadcast.syncedAt,
    message: 'Active DXB Operational AODB Schedule synchronized live',
  });
});

// ============================================================================
// MICROSOFT OUTLOOK / MICROSOFT GRAPH DIRECTORY PROFILE INTEGRATION
// ============================================================================
const OUTLOOK_COOKIE_NAME = 'dxb_outlook_sid';

interface OutlookSession {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  account?: any;
}

const outlookSessions = new Map<string, OutlookSession>();
const outlookOAuthStates = new Map<string, { returnTo: string; createdAt: number }>();

function getOutlookConfig() {
  const tenantId = String(process.env.MS_TENANT_ID || '').trim();
  const clientId = String(process.env.MS_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.MS_CLIENT_SECRET || '').trim();
  const scopes = String(
    process.env.MS_GRAPH_SCOPES ||
      'openid profile email offline_access User.Read User.ReadBasic.All User.Read.All'
  ).trim();
  const missingEnv: string[] = [];
  if (!tenantId) missingEnv.push('MS_TENANT_ID');
  if (!clientId) missingEnv.push('MS_CLIENT_ID');
  if (!clientSecret) missingEnv.push('MS_CLIENT_SECRET');
  return { tenantId, clientId, clientSecret, scopes, missingEnv, configured: missingEnv.length === 0 };
}

function getOutlookRedirectUri(req: Request): string {
  const configured = String(process.env.MS_REDIRECT_URI || '').trim();
  if (configured) return configured;
  return `${req.protocol}://${req.get('host')}/api/outlook/callback`;
}

function getCookieValue(req: Request, name: string): string {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return '';
}

function mapGraphUser(raw: any) {
  const user = raw || {};
  return {
    id: String(user.id || ''),
    displayName: String(user.displayName || ''),
    email: String(user.mail || user.userPrincipalName || ''),
    userPrincipalName: String(user.userPrincipalName || ''),
    jobTitle: String(user.jobTitle || ''),
    department: String(user.department || ''),
    officeLocation: String(user.officeLocation || ''),
    mobilePhone: String(user.mobilePhone || ''),
    businessPhones: Array.isArray(user.businessPhones) ? user.businessPhones.map((p: any) => String(p)) : [],
    preferredLanguage: String(user.preferredLanguage || ''),
    employeeId: String(user.employeeId || ''),
  };
}

const OUTLOOK_USER_SELECT =
  'id,displayName,mail,userPrincipalName,jobTitle,department,officeLocation,mobilePhone,businessPhones,preferredLanguage,employeeId';

async function requestOutlookToken(params: Record<string, string>, tenantId: string) {
  const tokenRes = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
    }
  );
  const tokenData: any = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok) {
    throw new Error(tokenData?.error_description || tokenData?.error || 'Microsoft sign-in token request failed.');
  }
  return tokenData;
}

async function getOutlookSession(req: Request): Promise<{ sid: string; session: OutlookSession } | null> {
  const sid = getCookieValue(req, OUTLOOK_COOKIE_NAME);
  if (!sid) return null;
  const session = outlookSessions.get(sid);
  if (!session) return null;
  if (Date.now() < session.expiresAt - 30000) return { sid, session };
  if (!session.refreshToken) {
    outlookSessions.delete(sid);
    return null;
  }
  const cfg = getOutlookConfig();
  if (!cfg.configured) return null;
  try {
    const tokenData = await requestOutlookToken(
      {
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        grant_type: 'refresh_token',
        refresh_token: session.refreshToken,
        scope: cfg.scopes,
      },
      cfg.tenantId
    );
    session.accessToken = tokenData.access_token;
    if (tokenData.refresh_token) session.refreshToken = tokenData.refresh_token;
    session.expiresAt = Date.now() + (Number(tokenData.expires_in) || 3600) * 1000;
    outlookSessions.set(sid, session);
    return { sid, session };
  } catch (err) {
    console.error('[Outlook] Token refresh failed:', err);
    outlookSessions.delete(sid);
    return null;
  }
}

async function graphFetch(pathname: string, accessToken: string): Promise<globalThis.Response> {
  return fetch(`https://graph.microsoft.com/v1.0${pathname}`, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
  });
}

app.get('/api/outlook/status', async (req: Request, res: Response) => {
  setStrictNoCacheHeaders(res);
  const cfg = getOutlookConfig();
  if (!cfg.configured) {
    return res.json({ configured: false, connected: false, account: null, missingEnv: cfg.missingEnv });
  }
  const active = await getOutlookSession(req);
  if (!active) {
    return res.json({ configured: true, connected: false, account: null, missingEnv: [] });
  }
  if (!active.session.account) {
    try {
      const meRes = await graphFetch(`/me?$select=${OUTLOOK_USER_SELECT}`, active.session.accessToken);
      if (meRes.ok) {
        const meData: any = await meRes.json();
        active.session.account = mapGraphUser(meData);
      }
    } catch {
      // The connected status is still valid; the profile loads on demand.
    }
  }
  res.json({ configured: true, connected: true, account: active.session.account || null, missingEnv: [] });
});

app.get('/api/outlook/login', (req: Request, res: Response) => {
  const cfg = getOutlookConfig();
  if (!cfg.configured) {
    return res.status(503).json({
      success: false,
      error: `Microsoft Outlook is not configured. Missing: ${cfg.missingEnv.join(', ')}`,
    });
  }
  const now = Date.now();
  for (const [key, state] of outlookOAuthStates.entries()) {
    if (now - state.createdAt > 10 * 60 * 1000) outlookOAuthStates.delete(key);
  }
  const stateToken = crypto.randomBytes(24).toString('hex');
  const rawReturnTo = typeof req.query.returnTo === 'string' ? req.query.returnTo : '/';
  const returnTo = rawReturnTo.startsWith('/') && !rawReturnTo.startsWith('//') ? rawReturnTo : '/';
  outlookOAuthStates.set(stateToken, { returnTo, createdAt: now });
  const authorizeUrl = new URL(
    `https://login.microsoftonline.com/${encodeURIComponent(cfg.tenantId)}/oauth2/v2.0/authorize`
  );
  authorizeUrl.searchParams.set('client_id', cfg.clientId);
  authorizeUrl.searchParams.set('response_type', 'code');
  authorizeUrl.searchParams.set('redirect_uri', getOutlookRedirectUri(req));
  authorizeUrl.searchParams.set('response_mode', 'query');
  authorizeUrl.searchParams.set('scope', cfg.scopes);
  authorizeUrl.searchParams.set('state', stateToken);
  authorizeUrl.searchParams.set('prompt', 'select_account');
  res.redirect(authorizeUrl.toString());
});

app.get('/api/outlook/callback', async (req: Request, res: Response) => {
  const cfg = getOutlookConfig();
  const wantsJson = String(req.query.redirect || '') === '0';
  if (!cfg.configured) {
    return res.status(503).json({ success: false, error: 'Microsoft Outlook is not configured.' });
  }
  const stateToken = typeof req.query.state === 'string' ? req.query.state : '';
  const stateEntry = stateToken ? outlookOAuthStates.get(stateToken) : undefined;
  if (stateToken) outlookOAuthStates.delete(stateToken);
  if (!stateEntry) {
    return res.status(400).json({ success: false, error: 'Microsoft sign-in state is invalid or expired.' });
  }
  const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
  if (oauthError) {
    const errorDescription = typeof req.query.error_description === 'string' ? req.query.error_description : oauthError;
    return res.redirect(`${stateEntry.returnTo}${stateEntry.returnTo.includes('?') ? '&' : '?'}outlook=error`);
  }
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  if (!code) {
    return res.status(400).json({ success: false, error: 'Microsoft sign-in code is missing.' });
  }
  try {
    const tokenData = await requestOutlookToken(
      {
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: getOutlookRedirectUri(req),
        scope: cfg.scopes,
      },
      cfg.tenantId
    );
    const sid = crypto.randomBytes(24).toString('hex');
    const session: OutlookSession = {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token,
      expiresAt: Date.now() + (Number(tokenData.expires_in) || 3600) * 1000,
    };
    try {
      const meRes = await graphFetch(`/me?$select=${OUTLOOK_USER_SELECT}`, session.accessToken);
      if (meRes.ok) {
        const meData: any = await meRes.json();
        session.account = mapGraphUser(meData);
      }
    } catch {
      // Profile can load later from /api/outlook/me.
    }
    outlookSessions.set(sid, session);
    res.setHeader(
      'Set-Cookie',
      `${OUTLOOK_COOKIE_NAME}=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=28800${req.secure ? '; Secure' : ''}`
    );
    if (wantsJson) return res.json({ success: true });
    const separator = stateEntry.returnTo.includes('?') ? '&' : '?';
    return res.redirect(`${stateEntry.returnTo}${separator}outlook=connected`);
  } catch (err: any) {
    console.error('[Outlook] OAuth callback failed:', err?.message || err);
    const separator = stateEntry.returnTo.includes('?') ? '&' : '?';
    return res.redirect(`${stateEntry.returnTo}${separator}outlook=error`);
  }
});

app.post('/api/outlook/disconnect', async (req: Request, res: Response) => {
  setStrictNoCacheHeaders(res);
  const sid = getCookieValue(req, OUTLOOK_COOKIE_NAME);
  if (sid) outlookSessions.delete(sid);
  res.setHeader('Set-Cookie', `${OUTLOOK_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.json({ success: true });
});

app.get('/api/outlook/me', async (req: Request, res: Response) => {
  setStrictNoCacheHeaders(res);
  const active = await getOutlookSession(req);
  if (!active) {
    return res.status(401).json({ success: false, error: 'Connect Microsoft Outlook to view directory profiles.' });
  }
  try {
    const meRes = await graphFetch(`/me?$select=${OUTLOOK_USER_SELECT}`, active.session.accessToken);
    if (meRes.status === 401) {
      outlookSessions.delete(active.sid);
      return res.status(401).json({ success: false, error: 'Microsoft session expired. Connect again.' });
    }
    const data: any = await meRes.json().catch(() => ({}));
    if (!meRes.ok) {
      return res.status(meRes.status).json({ success: false, error: data?.error?.message || 'Could not load your Outlook profile.' });
    }
    const profile = mapGraphUser(data);
    active.session.account = profile;
    res.json({ success: true, profile });
  } catch (err: any) {
    res.status(502).json({ success: false, error: err?.message || 'Microsoft Graph request failed.' });
  }
});

app.get('/api/outlook/users', async (req: Request, res: Response) => {
  setStrictNoCacheHeaders(res);
  const active = await getOutlookSession(req);
  if (!active) {
    return res.status(401).json({ success: false, error: 'Connect Microsoft Outlook to view directory profiles.' });
  }
  const search = String(req.query.search || '').trim().slice(0, 80);
  const requestedLimit = Number(req.query.limit);
  const limit = Math.min(Math.max(Number.isFinite(requestedLimit) ? requestedLimit : 10, 1), 25);
  let graphUrl = `/users?$select=${OUTLOOK_USER_SELECT}&$top=${limit}`;
  if (search) {
    const safe = search.replace(/\\/g, '\\\\').replace(/'/g, "''");
    const filter = `startswith(displayName,'${safe}') or startswith(mail,'${safe}') or startswith(userPrincipalName,'${safe}')`;
    graphUrl += `&$filter=${encodeURIComponent(filter)}`;
  }
  try {
    const usersRes = await graphFetch(graphUrl, active.session.accessToken);
    if (usersRes.status === 401) {
      outlookSessions.delete(active.sid);
      return res.status(401).json({ success: false, error: 'Microsoft session expired. Connect again.' });
    }
    const data: any = await usersRes.json().catch(() => ({}));
    if (!usersRes.ok) {
      return res.status(usersRes.status).json({
        success: false,
        error: data?.error?.message || 'Could not search the Microsoft 365 directory.',
      });
    }
    const users = Array.isArray(data?.value) ? data.value.map(mapGraphUser) : [];
    res.json({ success: true, users });
  } catch (err: any) {
    res.status(502).json({ success: false, error: err?.message || 'Microsoft Graph request failed.' });
  }
});

app.get('/api/outlook/users/:id/photo', async (req: Request, res: Response) => {
  const active = await getOutlookSession(req);
  if (!active) return res.status(401).end();
  const userId = String(req.params.id || '').trim();
  if (!userId) return res.status(400).end();
  try {
    const photoRes = await fetch(
      `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(userId)}/photo/$value`,
      { headers: { Authorization: `Bearer ${active.session.accessToken}` } }
    );
    if (!photoRes.ok) return res.status(404).end();
    const buffer = Buffer.from(await photoRes.arrayBuffer());
    res.setHeader('Content-Type', photoRes.headers.get('content-type') || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=600');
    res.send(buffer);
  } catch {
    res.status(502).end();
  }
});

// REST API for Chat State snapshot
app.get('/api/chat/state', (req: Request, res: Response) => {
  const currentUserId = req.query.userId ? String(req.query.userId) : '';
  const currentUserName = req.query.userName ? String(req.query.userName).trim().toLowerCase() : '';
  const token = req.query.token ? String(req.query.token) : undefined;
  const session = validateChatSession(token, currentUserId || undefined);
  const isAuthorized = Boolean(session);

  const visibleMessages = chatMessages.filter((m) => {
    if (!m.isPrivate) return true;
    if (!isAuthorized) return false;
    if (!currentUserId && !currentUserName) return false;
    const isSender = m.userId === currentUserId || (m.userName && currentUserName && m.userName.toLowerCase() === currentUserName);
    const isRecipient = m.recipientId === currentUserId || (m.recipientName && currentUserName && m.recipientName.toLowerCase() === currentUserName);
    return isSender || isRecipient;
  });

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  res.json({
    users: getActiveUsers(),
    messages: visibleMessages.slice(-100),
    aodbStream: getAodbStreamPayload(),
    routingSnapshot: getRoutingSnapshot(),
    standGateMappings: getStandGateSnapshot(),
    actionPlanSnapshot: getActionPlanSnapshot(),
    ittBusMovements: getIttBusMovementsSnapshot(),
    ittBusSnapshotVersion: getIttBusSnapshotVersion(),
    ittBusTrips: getIttBusTripsSnapshot(),
    ittBusTripCounter: ittBusTripCounter,
    ittBusTripsSnapshotVersion: ittBusTripsSnapshotVersion,
  });
});

// REST API for sending message (HTTP fallback)
app.post('/api/chat/messages', (req: Request, res: Response) => {
  const { channel, text, urgent, flightTag, standTag, gateTag, userId, userName, userRole, userStation, userColor, userStatus, isPrivate, recipientId, recipientName, recipientRole, recipientStation, replyTo, clientMessageId: rawClientMessageId, token } = req.body;

  if (!text || !text.trim()) {
    return res.status(400).json({ error: 'Message text is required', clientMessageId: rawClientMessageId });
  }

  const resolvedUserId = userId || 'anonymous-op';
  const session = validateChatSession(token, resolvedUserId);
  if (!session) {
    return res.status(401).json({ error: 'Invalid or expired session', clientMessageId: rawClientMessageId });
  }
  const resolvedClientMessageId = (typeof rawClientMessageId === 'string' && rawClientMessageId.trim())
    ? rawClientMessageId.trim()
    : `cmsg-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
  const idempotencyKey = `${resolvedUserId}:${resolvedClientMessageId}`;
  const existingId = chatMessageIdempotency.get(idempotencyKey);
  const existingMsg = existingId
    ? chatMessages.find((m) => m.id === existingId)
    : chatMessages.find((m) => m.userId === resolvedUserId && m.clientMessageId === resolvedClientMessageId);
  if (existingMsg) {
    return res.json({ success: true, message: existingMsg, clientMessageId: resolvedClientMessageId });
  }

  const isDirect = Boolean(isPrivate || channel?.startsWith('dm:'));
  const newMsg: ChatMessage = {
    id: `msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    channel: channel || 'aocc-general',
    userId: resolvedUserId,
    userName: userName || 'AOCC Operator',
    userRole: userRole || 'Operations Controller',
    userStation: userStation || 'DXB Terminal Control',
    userColor: userColor || '#38bdf8',
    userStatus: userStatus || 'online',
    text: text.trim(),
    urgent: !!urgent,
    flightTag,
    standTag,
    gateTag,
    timestamp: Date.now(),
    isPrivate: isDirect,
    recipientId,
    recipientName,
    recipientRole,
    recipientStation,
    replyTo,
    clientMessageId: resolvedClientMessageId,
  };

  chatMessages.push(newMsg);
  if (chatMessages.length > 2000) {
    chatMessages.shift();
  }
  chatMessageIdempotency.set(idempotencyKey, newMsg.id);

  if (isDirect) {
    const msgStr = JSON.stringify({ type: 'chat:message', payload: newMsg });
    connectedClients.forEach((client, uid) => {
      const isSender = uid === newMsg.userId || (newMsg.userName && client.user.name && client.user.name.toLowerCase() === newMsg.userName.toLowerCase());
      const isRecipient = (recipientId && uid === recipientId) || (recipientName && client.user.name && client.user.name.toLowerCase() === recipientName.toLowerCase());
      if ((isSender || isRecipient) && client.ws.readyState === WebSocket.OPEN) {
        try {
          client.ws.send(msgStr);
        } catch (err) {
          console.error(`[WS] Failed to send direct message to ${uid}:`, err);
        }
      }
    });
  } else {
    broadcast('chat:message', newMsg);
  }

  res.json({ success: true, message: newMsg, clientMessageId: resolvedClientMessageId });
});

// Gate monitor endpoints only read in-memory state. Feed processing and pruning run in the server 30s sync loop.
app.get('/api/gate-monitor/summary', (req: Request, res: Response) => {
  try {
    res.json(gateChangeMonitor.getSummary(
      req.query.userId ? String(req.query.userId) : '',
      {
        airline: req.query.airline ? String(req.query.airline) : undefined,
        terminal: req.query.terminal ? String(req.query.terminal) : undefined,
        shift: req.query.shift ? String(req.query.shift) : undefined,
      }
    ));
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Gate monitor summary failed' });
  }
});

app.get('/api/gate-monitor/events', (req: Request, res: Response) => {
  try {
    res.json({ events: gateChangeMonitor.getEvents({
      operation: req.query.operation ? String(req.query.operation) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
      flight: req.query.flight ? String(req.query.flight) : undefined,
      gate: req.query.gate ? String(req.query.gate) : undefined,
      date: req.query.date ? String(req.query.date) : undefined,
      userId: req.query.userId ? String(req.query.userId) : undefined,
      since: req.query.since ? String(req.query.since) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : (req.query.pageSize ? undefined : 1000),
      airline: req.query.airline ? String(req.query.airline) : undefined,
      terminal: req.query.terminal ? String(req.query.terminal) : undefined,
      shift: req.query.shift ? String(req.query.shift) : undefined,
      activeOnly: req.query.active === '1' || req.query.active === 'true',
      lifecycle: req.query.lifecycle ? String(req.query.lifecycle) : undefined,
      page: req.query.page ? Number(req.query.page) : undefined,
      pageSize: req.query.pageSize ? Number(req.query.pageSize) : undefined,
    }) });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Gate monitor events failed' });
  }
});

app.post('/api/gate-monitor/acknowledge', (req: Request, res: Response) => {
  const { eventId, userId, userName } = req.body || {};
  const result = gateChangeMonitor.acknowledge(String(eventId || ''), String(userId || ''), String(userName || ''));
  if (!result.success) return res.status(400).json(result);
  try {
    broadcast('gate_change:update', { type: 'acknowledged', serverTime: new Date().toISOString() });
  } catch {}
  return res.json(result);
});

app.get('/api/gate-monitor/export', async (_req: Request, res: Response) => {
  try {
    const workbook = await gateChangeMonitor.buildExcelWorkbook();
    const buffer = await workbook.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="gate-change-monitor.xlsx"');
    res.send(Buffer.from(buffer));
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Export failed' });
  }
});

async function startServer() {
  const server = http.createServer(app);

  // Setup WebSocket Server
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    try {
      const url = new URL(request.url || '', `http://${request.headers.host || 'localhost'}`);
      const pathname = url.pathname;
      if (pathname === '/ws' || pathname === '/chat') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      }
    } catch {
      // ignore invalid upgrade requests
    }
  });

  wss.on('connection', (ws: WebSocket, req) => {
    const remoteIp = req.socket.remoteAddress || 'unknown';
    const tempUserId = `op-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    
    // Default Operator identity (unjoined until user submits name)
    let currentUser: ChatUser = {
      id: tempUserId,
      name: '',
      role: 'Operations Specialist',
      station: 'Terminal 3 Command',
      status: 'online',
      color: getRandomColor(tempUserId),
      joinedAt: Date.now(),
      lastActive: Date.now(),
      hasJoined: false,
    };

    connectedClients.set(tempUserId, {
      ws,
      user: currentUser,
      isAlive: true,
    });
    openSockets.add(ws);

    // Send initial snapshot to newly connected client (filtering private messages)
    const visibleMessages = chatMessages.filter((m) => {
      if (!m.isPrivate) return true;
      const isSender = m.userId === currentUser.id || (m.userName && currentUser.name && m.userName.toLowerCase() === currentUser.name.toLowerCase());
      const isRecipient = m.recipientId === currentUser.id || (m.recipientName && currentUser.name && m.recipientName.toLowerCase() === currentUser.name.toLowerCase());
      return isSender || isRecipient;
    });

    const initPayload = {
      currentUser,
      users: getActiveUsers(),
      messages: visibleMessages.slice(-100),
      directories: {
        roles: operationalRoles,
        stations: dutyStations,
      },
      operationalSettings: serverOperationalSettings ? sanitizeSharedOperationalSettings(serverOperationalSettings) : null,
      aoccBroadcast: currentAoccBroadcast,
      aodbStream: getAodbStreamPayload(),
      customChannels: customChannelsMap,
      routingSnapshot: getRoutingSnapshot(),
      standGateMappings: getStandGateSnapshot(),
      actionPlanSnapshot: getActionPlanSnapshot(),
      ittBusMovements: getIttBusMovementsSnapshot(),
      ittBusSnapshotVersion: getIttBusSnapshotVersion(),
      ittBusTrips: getIttBusTripsSnapshot(),
      ittBusTripCounter: ittBusTripCounter,
      ittBusTripsSnapshotVersion: ittBusTripsSnapshotVersion,
    };
    ws.send(JSON.stringify({ type: 'init', payload: initPayload }));
    // Immediately stream latest synchronized AODB flights and AOCC broadcast
    ws.send(JSON.stringify({ type: 'aodb:stream', payload: getAodbStreamPayload() }));

    ws.on('pong', () => {
      const conn = connectedClients.get(currentUser.id);
      if (conn) {
        conn.isAlive = true;
        conn.user.lastActive = Date.now();
      }
    });

    ws.on('message', (raw) => {
      try {
        const { type, payload } = JSON.parse(raw.toString());

        switch (type) {
          case 'user:identify': {
            if (payload?.token) {
              const session = validateChatSession(payload.token, payload.id);
              if (!session) {
                ws.send(JSON.stringify({ type: 'auth:error', payload: { error: 'Invalid or expired session' } }));
                return;
              }
            }
            if (payload.id && payload.id !== currentUser.id) {
              const oldId = currentUser.id;
              currentUser.id = payload.id;
              connectedClients.delete(oldId);
              connectedClients.set(currentUser.id, { ws, user: currentUser, isAlive: true, sessionToken: payload.token });
            }
            break;
          }

          case 'directories:update': {
            if (Array.isArray(payload?.roles) && payload.roles.length > 0) {
              operationalRoles = Array.from(new Set(payload.roles.map((r: any) => String(r).trim()).filter(Boolean)));
            }
            if (Array.isArray(payload?.stations) && payload.stations.length > 0) {
              dutyStations = Array.from(new Set(payload.stations.map((s: any) => String(s).trim()).filter(Boolean)));
            }
            savePersistentDirectories();
            broadcast('directories:update', {
              roles: operationalRoles,
              stations: dutyStations,
            });
            break;
          }

          case 'stand_gate_mappings:request_sync': {
            ws.send(JSON.stringify({ type: 'stand_gate_mappings:update', payload: getStandGateSnapshot() }));
            break;
          }

          case 'stand_gate_mappings:update': {
            const isStaleVersion =
              typeof payload?.baseVersion === 'number' &&
              Number.isFinite(payload.baseVersion) &&
              payload.baseVersion < standGateVersion;

            if (payload?.arrivalMappings && Array.isArray(payload.arrivalMappings)) {
              serverArrivalMappings = payload.arrivalMappings;
            }
            if (payload?.remoteArrivalStands && Array.isArray(payload.remoteArrivalStands) && !isStaleVersion) {
              const prevStands = sortRemoteStandsAlphabetically(serverRemoteArrivalStands || []);
              const nextStands = sortRemoteStandsAlphabetically(payload.remoteArrivalStands);
              recordRemoteStandDiffAudit(prevStands, nextStands, payload?.performedBy || currentUser.name);
              serverRemoteArrivalStands = nextStands;
            }
            if (payload?.remoteDepartureGates && Array.isArray(payload.remoteDepartureGates)) {
              serverRemoteDepartureGates = payload.remoteDepartureGates;
            }
            standGateVersion += 1;
            standGateLastUpdated = new Date().toISOString();
            savePersistentStandGateMappings();
            broadcast('stand_gate_mappings:update', getStandGateSnapshot());
            break;
          }

          case 'user:logout':
          case 'user:leave': {
            const oldName = currentUser.name;
            const wasJoined = currentUser.hasJoined;
            const operatorKey = oldName ? oldName.trim().toLowerCase() : '';
            if (operatorKey) {
              announcedOperators.delete(operatorKey);
            }
            currentUser.hasJoined = false;
            currentUser.name = '';

            broadcast('user:left', { userId: currentUser.id, userName: oldName });
            scheduleUsersUpdateBroadcast();

            if (wasJoined && oldName) {
              const systemMsg: ChatMessage = {
                id: `msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
                channel: 'aocc-general',
                userId: 'system',
                userName: 'AOCC System',
                userRole: 'Network Control',
                userStation: 'DXB Server',
                userColor: '#94a3b8',
                userStatus: 'away',
                text: `⚪ ${oldName} signed out from live airfield comms.`,
                timestamp: Date.now(),
                isSystem: true,
              };
              chatMessages.push(systemMsg);
              if (chatMessages.length > 2000) chatMessages.shift();
              broadcast('chat:message', systemMsg);
            }
            break;
          }

          case 'user:join': {
            const wasJoined = currentUser.hasJoined;
            const targetId = payload.id || currentUser.id;
            
            if (targetId !== currentUser.id) {
              const oldId = currentUser.id;
              currentUser.id = targetId;
              connectedClients.delete(oldId);
            }

            if (payload.name) currentUser.name = payload.name.trim();
            if (payload.role) currentUser.role = payload.role.trim();
            if (payload.station) currentUser.station = payload.station.trim();
            if (payload.status) currentUser.status = payload.status;
            if (payload.color) currentUser.color = payload.color;
            if (payload.shift !== undefined) {
              const normalizedShift = String(payload.shift || '').trim().toUpperCase().replace(/\s+/g, '');
              currentUser.shift = /^RB10[1-4]$/.test(normalizedShift) ? normalizedShift : undefined;
            }
            currentUser.hasJoined = true;
            currentUser.lastActive = Date.now();

            const session = issueChatSession(currentUser.id);
            connectedClients.set(currentUser.id, { ws, user: currentUser, isAlive: true, sessionToken: session.token });

            ws.send(JSON.stringify({ type: 'auth:session', payload: { token: session.token, userId: currentUser.id, expiresAt: session.expiresAt } }));

            // Broadcast user joined to other clients
            broadcast('user:joined', { user: currentUser });
            scheduleUsersUpdateBroadcast();
            ws.send(JSON.stringify({ type: 'user:profile_updated', payload: { user: currentUser } }));

            // Post system arrival announcement strictly ONCE per operator session
            const operatorKey = currentUser.name ? currentUser.name.trim().toLowerCase() : '';
            if (operatorKey && !announcedOperators.has(operatorKey)) {
              announcedOperators.add(operatorKey);
              const systemMsg: ChatMessage = {
                id: `msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
                channel: 'aocc-general',
                userId: 'system',
                userName: 'AOCC System',
                userRole: 'Network Control',
                userStation: 'DXB Server',
                userColor: '#38bdf8',
                userStatus: 'online',
                text: `🟢 ${currentUser.name} (${currentUser.role}, ${currentUser.station}${currentUser.shift ? `, Shift ${currentUser.shift}` : ''}) logged into live airfield comms.`,
                timestamp: Date.now(),
                isSystem: true,
              };
              chatMessages.push(systemMsg);
              if (chatMessages.length > 2000) chatMessages.shift();
              broadcast('chat:message', systemMsg);
            }
            break;
          }

          case 'user:update_profile': {
            if (payload.name) currentUser.name = payload.name.trim();
            if (payload.role) currentUser.role = payload.role.trim();
            if (payload.station) currentUser.station = payload.station.trim();
            if (payload.status) currentUser.status = payload.status;
            if (payload.color) currentUser.color = payload.color;
            if (payload.shift !== undefined) {
              const normalizedShift = String(payload.shift || '').trim().toUpperCase().replace(/\s+/g, '');
              currentUser.shift = /^RB10[1-4]$/.test(normalizedShift) ? normalizedShift : undefined;
            }
            if (payload.hasJoined !== undefined) currentUser.hasJoined = !!payload.hasJoined;
            currentUser.lastActive = Date.now();

            const conn = connectedClients.get(currentUser.id);
            if (conn) {
              conn.user = currentUser;
            }

            scheduleUsersUpdateBroadcast();
            ws.send(JSON.stringify({ type: 'user:profile_updated', payload: { user: currentUser } }));
            break;
          }

          case 'chat:send': {
            const conn = connectedClients.get(currentUser.id);
            const providedToken = payload?.token || conn?.sessionToken;
            const session = validateChatSession(providedToken, currentUser.id);
            if (!session) {
              if (typeof payload?.clientMessageId === 'string' && payload.clientMessageId.trim()) {
                ws.send(JSON.stringify({ type: 'chat:ack', payload: { clientMessageId: payload.clientMessageId.trim(), ok: false, error: 'Invalid or expired session' } }));
              }
              ws.send(JSON.stringify({ type: 'auth:error', payload: { error: 'Invalid or expired session' } }));
              return;
            }
            const { channel, text, urgent, flightTag, standTag, gateTag, isPrivate, recipientId, recipientName, recipientRole, recipientStation, replyTo, clientMessageId: rawClientMessageId } = payload;
            if (!text || !text.trim()) {
              if (typeof rawClientMessageId === 'string' && rawClientMessageId.trim()) {
                ws.send(JSON.stringify({ type: 'chat:ack', payload: { clientMessageId: rawClientMessageId.trim(), ok: false, error: 'Message text is required' } }));
              }
              return;
            }

            const resolvedClientMessageId = (typeof rawClientMessageId === 'string' && rawClientMessageId.trim())
              ? rawClientMessageId.trim()
              : `cmsg-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
            const idempotencyKey = `${currentUser.id}:${resolvedClientMessageId}`;
            const existingId = chatMessageIdempotency.get(idempotencyKey);
            const existingMsg = existingId
              ? chatMessages.find((m) => m.id === existingId)
              : chatMessages.find((m) => m.userId === currentUser.id && m.clientMessageId === resolvedClientMessageId);
            if (existingMsg) {
              ws.send(JSON.stringify({ type: 'chat:ack', payload: { clientMessageId: resolvedClientMessageId, ok: true, messageId: existingMsg.id, message: existingMsg } }));
              return;
            }

            const isDirect = Boolean(isPrivate || channel?.startsWith('dm:'));
            const newMsg: ChatMessage = {
              id: `msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
              clientMessageId: resolvedClientMessageId,
              channel: channel || 'aocc-general',
              userId: currentUser.id,
              userName: currentUser.name,
              userRole: currentUser.role,
              userStation: currentUser.station,
              userColor: currentUser.color,
              userStatus: currentUser.status,
              userShift: currentUser.shift,
              text: text.trim(),
              urgent: !!urgent,
              flightTag,
              standTag,
              gateTag,
              timestamp: Date.now(),
              isPrivate: isDirect,
              recipientId,
              recipientName,
              recipientRole,
              recipientStation,
              replyTo,
            };

            chatMessages.push(newMsg);
            if (chatMessages.length > 2000) {
              chatMessages.shift();
            }
            chatMessageIdempotency.set(idempotencyKey, newMsg.id);

            if (isDirect) {
              const msgStr = JSON.stringify({ type: 'chat:message', payload: newMsg });
              connectedClients.forEach((client, uid) => {
                const isSender = uid === currentUser.id || (currentUser.name && client.user.name && client.user.name.toLowerCase() === currentUser.name.toLowerCase());
                const isRecipient = (recipientId && uid === recipientId) || (recipientName && client.user.name && client.user.name.toLowerCase() === recipientName.toLowerCase());
                if ((isSender || isRecipient) && client.ws.readyState === WebSocket.OPEN) {
                  try {
                    client.ws.send(msgStr);
                  } catch (err) {
                    console.error(`[WS] Failed to send private direct message to ${uid}:`, err);
                  }
                }
              });
            } else {
              broadcast('chat:message', newMsg);
            }
            try {
              ws.send(JSON.stringify({ type: 'chat:ack', payload: { clientMessageId: resolvedClientMessageId, ok: true, messageId: newMsg.id, message: newMsg } }));
            } catch {
              // ignore ack send errors
            }
            break;
          }

          case 'chat:edit': {
            const { messageId, newText } = payload;
            const msg = chatMessages.find((m) => m.id === messageId);
            if (msg && newText && String(newText).trim() && (msg.userId === currentUser.id || msg.userName?.toLowerCase() === currentUser.name?.toLowerCase())) {
              msg.text = String(newText).trim();
              msg.editedAt = Date.now();
              broadcast('chat:message_edited', msg);
            }
            break;
          }

          case 'chat:delete': {
            const { messageId } = payload;
            const idx = chatMessages.findIndex((m) => m.id === messageId);
            if (idx !== -1) {
              const msg = chatMessages[idx];
              if (msg.userId === currentUser.id || msg.userName?.toLowerCase() === currentUser.name?.toLowerCase()) {
                chatMessages.splice(idx, 1);
                broadcast('chat:message_deleted', { messageId });
              }
            }
            break;
          }

          case 'chat:pin': {
            const { messageId, isPinned } = payload;
            const msg = chatMessages.find((m) => m.id === messageId);
            if (msg) {
              msg.isPinned = isPinned;
              broadcast('chat:message_pinned', { messageId, isPinned });
            }
            break;
          }

          case 'user:typing': {
            const { channel, isTyping, recipientId, recipientName } = payload;
            const isDm = channel?.startsWith('dm:');
            if (isDm && (recipientId || recipientName)) {
              const typingPayload = {
                userId: currentUser.id,
                userName: currentUser.name,
                channel,
                isTyping,
              };
              const typingStr = JSON.stringify({ type: 'user:typing', payload: typingPayload });
              connectedClients.forEach((client, uid) => {
                const isRecipient = (recipientId && uid === recipientId) || (recipientName && client.user.name && client.user.name.toLowerCase() === recipientName.toLowerCase());
                if (isRecipient && uid !== currentUser.id && client.ws.readyState === WebSocket.OPEN) {
                  try {
                    client.ws.send(typingStr);
                  } catch {
                    // ignore
                  }
                }
              });
            } else {
              broadcast('user:typing', {
                userId: currentUser.id,
                userName: currentUser.name,
                channel,
                isTyping,
              }, currentUser.id);
            }
            break;
          }

          case 'chat:buzz': {
            const { channel, recipientId, recipientName, senderName } = payload;
            const isDirect = Boolean(recipientId || recipientName || channel?.startsWith('dm:'));
            const buzzPayload = {
              senderId: currentUser.id,
              senderName: senderName || currentUser.name || 'Operator',
              channel,
              timestamp: Date.now(),
            };
            const buzzStr = JSON.stringify({ type: 'chat:buzz', payload: buzzPayload });

            if (isDirect) {
              connectedClients.forEach((client, uid) => {
                const isSender = uid === currentUser.id;
                const isRecipient = (recipientId && uid === recipientId) || (recipientName && client.user.name && client.user.name.toLowerCase() === recipientName.toLowerCase());
                if ((isSender || isRecipient) && client.ws.readyState === WebSocket.OPEN) {
                  try {
                    client.ws.send(buzzStr);
                  } catch {}
                }
              });
            } else {
              broadcast('chat:buzz', buzzPayload);
            }
            break;
          }

          case 'settings:save': {
            if (payload.operationalSettings) {
              const sanitized = sanitizeSharedOperationalSettings(payload.operationalSettings);
              serverOperationalSettings = sanitized;
              if (sanitized.bannerText !== undefined) {
                currentAoccBroadcast = {
                  ...currentAoccBroadcast,
                  id: `broadcast-${Date.now()}`,
                  text: String(sanitized.bannerText).trim(),
                  mode: sanitized.bannerMode || currentAoccBroadcast.mode,
                  marquee: sanitized.bannerMarquee !== undefined ? Boolean(sanitized.bannerMarquee) : currentAoccBroadcast.marquee,
                  active: sanitized.showFeedBanner !== undefined ? Boolean(sanitized.showFeedBanner) : true,
                  updatedAt: Date.now(),
                  syncedAt: Date.now(),
                };
                const streamPayload = getAodbStreamPayload();
                broadcast('aocc:broadcast_sync', streamPayload);
                broadcast('aodb:stream', streamPayload);
              }
              broadcast('settings:update', { operationalSettings: sanitized }, currentUser.id);
            }
            break;
          }

          case 'aocc:broadcast_update': {
            const { text, mode, marquee, active, updatedBy } = payload || {};
            if (text && String(text).trim()) {
              currentAoccBroadcast = {
                ...currentAoccBroadcast,
                id: `broadcast-${Date.now()}`,
                text: String(text).trim(),
                mode: mode || currentAoccBroadcast.mode || 'INFO',
                marquee: marquee !== undefined ? Boolean(marquee) : currentAoccBroadcast.marquee,
                active: active !== undefined ? Boolean(active) : true,
                updatedAt: Date.now(),
                updatedBy: updatedBy || currentUser.name || 'AOCC Operator',
                syncedAt: Date.now(),
              };

              if (serverOperationalSettings) {
                serverOperationalSettings.bannerText = currentAoccBroadcast.text;
                serverOperationalSettings.bannerMode = currentAoccBroadcast.mode;
                serverOperationalSettings.bannerMarquee = currentAoccBroadcast.marquee;
                serverOperationalSettings.showFeedBanner = currentAoccBroadcast.active;
              }

              const streamPayload = getAodbStreamPayload();
              broadcast('aocc:broadcast_sync', streamPayload);
              broadcast('aodb:stream', streamPayload);
              broadcast('settings:update', { operationalSettings: serverOperationalSettings });
            }
            break;
          }

          case 'aodb:request_sync': {
            const streamPayload = getAodbStreamPayload();
            ws.send(JSON.stringify({ type: 'aodb:stream', payload: streamPayload }));
            break;
          }

          case 'routing:request_sync': {
            ws.send(JSON.stringify({
              type: 'routing:snapshot',
              payload: {
                ...getRoutingSnapshot(),
                eventType: 'routing:snapshot' as const,
              },
            }));
            break;
          }

          case 'action_plan:request_sync': {
            ws.send(JSON.stringify({ type: 'action_plan:snapshot', payload: getActionPlanSnapshot() }));
            break;
          }

          case 'heartbeat': {
            const conn = connectedClients.get(currentUser.id);
            if (conn) {
              conn.isAlive = true;
              conn.user.lastActive = Date.now();
            }
            break;
          }
        }
      } catch (err) {
        console.error('[WS] Error processing message:', err);
      }
    });

    ws.on('close', () => {
      openSockets.delete(ws);
      connectedClients.delete(currentUser.id);
      if (currentUser.hasJoined && currentUser.name) {
        broadcast('user:left', { userId: currentUser.id, userName: currentUser.name });
      }
      scheduleUsersUpdateBroadcast();
    });

    ws.on('error', (err) => {
      console.error(`[WS] Client error (${currentUser.id}):`, err);
    });
  });

  // Heartbeat interval to prune stale WebSocket connections
  const heartbeatInterval = setInterval(() => {
    wss.clients.forEach((ws) => {
      // Find matching client
      let foundUserId: string | null = null;
      for (const [uid, conn] of connectedClients.entries()) {
        if (conn.ws === ws) {
          if (!conn.isAlive) {
            ws.terminate();
            connectedClients.delete(uid);
            foundUserId = uid;
            break;
          }
          conn.isAlive = false;
          ws.ping();
          break;
        }
      }
      if (foundUserId) {
        scheduleUsersUpdateBroadcast();
      }
    });
  }, 30000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath, {
      setHeaders: (res, filePath) => {
        if (
          filePath.endsWith('index.html') ||
          filePath.endsWith('sw.js') ||
          filePath.endsWith('manifest.json') ||
          filePath.endsWith('manifest.webmanifest')
        ) {
          setStrictNoCacheHeaders(res);
        } else if (filePath.includes('/assets/')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=3600');
        }
      }
    }));
    app.get('*', (req: Request, res: Response) => {
      const p = req.path;
      if (
        p.startsWith('/api/') ||
        p.startsWith('/ws') ||
        p.startsWith('/assets/') ||
        /\.(js|css|json|map|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|eot)$/i.test(p)
      ) {
        return res.status(404).json({ error: 'Not found', path: p });
      }
      setStrictNoCacheHeaders(res);
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[DXB Ops Center] Server with WebSocket running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[DXB Ops Center] Failed to start server:', err);
  process.exit(1);
});
