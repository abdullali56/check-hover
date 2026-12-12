/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn, type ChildProcess } from 'child_process';
import WebSocket from 'ws';
import { FlightRoutingService, type FlightRouting } from '../services/FlightRoutingService';
import { DestinationLookupService } from '../services/DestinationLookupService';
import { ECCOperationsService } from '../services/eccOperationsService';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const ROUTING_FILE = path.resolve(__dirname, '../data/flight-routings.json');
const ACTION_PLAN_FILE = path.resolve(__dirname, '../data/action-plans.json');
const FOLLOWUP_FILE = path.resolve(__dirname, '../components/operations/OperationsFollowUpCenter.tsx');
const SERVER_FILE = path.resolve(ROOT_DIR, 'server.ts');
const VITE_CONFIG_FILE = path.resolve(ROOT_DIR, 'vite.config.ts');
const MANAGER_FILE = path.resolve(__dirname, '../components/FlightRoutingManager.tsx');

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`  ✓ ${message}`);
}

function assertEqual<T>(actual: T, expected: T, message: string) {
  if (actual !== expected) {
    throw new Error(`Assertion Failed: ${message} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
  }
  console.log(`  ✓ ${message}`);
}

async function waitForServer(baseUrl: string, timeoutMs = 15000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/flight-routings`, { cache: 'no-store' });
      if (res.ok) return;
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server at ${baseUrl} did not become ready within ${timeoutMs}ms`);
}

function startTestServer(port: number, extraEnv: Record<string, string> = {}): { proc: ChildProcess; logs: string[] } {
  const logs: string[] = [];
  const tsxBin = path.resolve(ROOT_DIR, 'node_modules/.bin/tsx');
  const proc = spawn(tsxBin, ['server.ts'], {
    cwd: ROOT_DIR,
    shell: true,
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'production',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout?.on('data', (chunk) => logs.push(chunk.toString()));
  proc.stderr?.on('data', (chunk) => logs.push(chunk.toString()));
  return { proc, logs };
}

async function stopTestServer(proc: ChildProcess | null): Promise<void> {
  if (!proc || proc.killed || proc.exitCode !== null) return;
  proc.kill('SIGTERM');
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {}
      resolve();
    }, 3000);
    proc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function connectWsClient(wsUrl: string): Promise<{ ws: WebSocket; messages: any[]; initPayload: any }> {
  return new Promise((resolve, reject) => {
    const messages: any[] = [];
    const ws = new WebSocket(wsUrl);
    const timeout = setTimeout(() => {
      ws.terminate();
      reject(new Error('WebSocket init timed out'));
    }, 8000);

    ws.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });

    ws.on('message', (raw) => {
      const parsed = JSON.parse(raw.toString());
      messages.push(parsed);
      if (parsed.type === 'init') {
        clearTimeout(timeout);
        resolve({ ws, messages, initPayload: parsed.payload });
      }
    });
  });
}

async function waitForWsMessage(
  messages: any[],
  predicate: (msg: any) => boolean,
  timeoutMs = 5000
): Promise<any> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const found = messages.find(predicate);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for matching WebSocket message. Received: ${JSON.stringify(messages.map((m) => m.type))}`);
}

export async function runActionPlanLayoutContractTests() {
  console.log('\n[Test 1] Verifying Action Plan Column Contract...');
  const tsx = fs.readFileSync(FOLLOWUP_FILE, 'utf-8');
  const viteConfig = fs.readFileSync(VITE_CONFIG_FILE, 'utf-8');

  assert(!tsx.includes('157.688px') && !tsx.includes('32.6562px'), 'Removed rogue 157.688px / 32.6562px STA wrapper div');
  assert(tsx.includes('export const ACTION_PLAN_COLUMNS'), 'Shared ACTION_PLAN_COLUMNS contract is exported');
  assert(tsx.includes('<colgroup>'), 'Action Plan table renders a single shared <colgroup>');
  assert(tsx.includes('ACTION_PLAN_COLUMNS.map((col)'), 'Both <colgroup> and <thead> derive widths from ACTION_PLAN_COLUMNS');
  assert(
    tsx.includes("key: 'followBy', label: 'Follow Up By'") &&
      !tsx.includes("label: 'ECC Intel'") &&
      tsx.includes("shortLabel: 'BY', placeholder: 'KHAN'"),
    'ECC Intel is replaced by a searchable Follow Up By assignment column'
  );
  assert(
    tsx.includes("onEditField(plan.id, 'staffAssigned'") &&
      tsx.includes("field: 'hccAction' | 'hccRemarks' | 'tccAction' | 'tccRemarks' | 'staffAssigned'"),
    'Follow Up By uses the shared editable staff-assignment field'
  );
  assert(
    viteConfig.includes("**/src/data/action-plans.json*"),
    'Vite ignores shared Action Plan persistence files to prevent reloads on sync'
  );
  assert(
    tsx.includes('table-fixed [&_th]:border') &&
      tsx.includes('style={{ minWidth: isPhoneLayout ? 0 : `${ACTION_PLAN_TABLE_MIN_WIDTH}px` }}') &&
      tsx.includes('export const ACTION_PLAN_TABLE_MIN_WIDTH = 1592'),
    'Action Plan table uses fixed layout and the current column-contract width'
  );
  assert(
    tsx.includes('<td colSpan={ACTION_PLAN_COLUMNS.length}'),
    'Empty, grouped, and virtual spacer rows span the complete column contract'
  );
  assert(
    !/<td[^>]*colSpan=\{ACTION_PLAN_COLUMNS\.length\}[^>]*className="[^"]*\bflex\b/.test(tsx),
    'Grouped row does not put display:flex directly on <td>'
  );
  assert(!/transform:\s*scale\(/i.test(tsx), 'No transform: scale() workaround used');
  assert(tsx.includes('[word-break:keep-all]') && tsx.includes('[overflow-wrap:normal]') && tsx.includes('[font-variant-numeric:tabular-nums]'), 'STA cell enforces nowrap, keep-all, normal overflow-wrap, and tabular-nums');

  // Verify sum of declared widths equals 1584px
  const colWidths = Array.from(tsx.matchAll(/widthPx:\s*(\d+)/g)).map((m) => parseInt(m[1], 10));
  assertEqual(colWidths.length, 17, 'Exactly 17 columns defined in ACTION_PLAN_COLUMNS');
  const sum = colWidths.reduce((acc, w) => acc + w, 0);
  assertEqual(sum, 1592, 'Sum of ACTION_PLAN_COLUMNS widths equals ACTION_PLAN_TABLE_MIN_WIDTH (1592px)');
}

export async function runActionPlanSyncUnitTests() {
  console.log('\n[Test 2] Verifying ECCOperationsService Authoritative Sync & Version Guards...');
  ECCOperationsService.resetSyncForTesting();

  ECCOperationsService.applyServerSnapshot({
    actionPlanVersion: 'ap-v5',
    initialized: true,
    clearedByUser: false,
    updatedAt: '2026-11-28T10:00:00.000Z',
    updatedBy: 'Test Operator A',
    actionPlans: [
      {
        id: 'AP-TEST-1',
        inboundFlight: 'EK0236',
        sta: '19:10',
        etaAta: '19:30',
        inboundBayGate: 'F26L/B29',
        origin: 'ORD',
        outboundFlight: 'EK0542',
        std: '21:00',
        etdCtd: '21:00',
        outboundBayGate: 'A06/A24',
        destination: 'MAA',
        classF: 0,
        classJ: 0,
        classW: 0,
        classY: 12,
        paxCount: 12,
        bags: 23,
        connTime: '01:30',
        connectionMinutes: 90,
        statusText: 'CONNECT',
        remarks: '',
        rushPax: 0,
        specialAssistance: 'NONE',
        isIttEligible: true,
        isEscortEligible: false,
        status: 'VALID',
        source: 'ACTION_PLAN',
        duplicatePreventedCount: 0,
        date: '2026-11-28',
        createdAtGst: '2026-11-28 14:00:00 GST',
        updatedAtGst: '2026-11-28 14:00:00 GST',
      },
    ],
  });

  assertEqual(ECCOperationsService.getActionPlanVersion(), 'ap-v5', 'Authoritative snapshot sets ap-v5');
  assertEqual(ECCOperationsService.getActionPlans().length, 1, 'Authoritative plans updated to 1 record');

  // Stale lower snapshot must be ignored
  ECCOperationsService.applyServerSnapshot({
    actionPlanVersion: 'ap-v2',
    initialized: true,
    actionPlans: [],
    clearedByUser: true,
  });
  assertEqual(ECCOperationsService.getActionPlanVersion(), 'ap-v5', 'Stale snapshot ap-v2 rejected when ap-v5 active');
  assertEqual(ECCOperationsService.getActionPlans().length, 1, 'Action Plans intact after stale snapshot rejection');

  // Duplicate eventId deduplication + newer WS event acceptance
  ECCOperationsService.handleWebSocketEvent({
    eventId: 'evt-ap-test-1',
    eventType: 'action_plan:cleared',
    actionPlanVersion: 'ap-v6',
    initialized: true,
    clearedByUser: true,
    actionPlans: [],
    updatedAt: '2026-11-28T10:01:00.000Z',
    updatedBy: 'Operator B',
  });
  assertEqual(ECCOperationsService.getActionPlanVersion(), 'ap-v6', 'WS event ap-v6 applied cleanly');
  assertEqual(ECCOperationsService.getActionPlans().length, 0, 'Cleared plans reflected immediately');

  // Replaying same eventId or stale ap-v4 event must be ignored
  ECCOperationsService.handleWebSocketEvent({
    eventId: 'evt-ap-test-1',
    eventType: 'action_plan:updated',
    actionPlanVersion: 'ap-v99',
    initialized: true,
    actionPlans: [{ id: 'SHOULD_NOT_APPLY' } as any],
  });
  assertEqual(ECCOperationsService.getActionPlanVersion(), 'ap-v6', 'Duplicate eventId ignored');

  ECCOperationsService.handleWebSocketEvent({
    eventId: 'evt-ap-stale',
    eventType: 'action_plan:updated',
    actionPlanVersion: 'ap-v4',
    initialized: true,
    actionPlans: [{ id: 'SHOULD_NOT_APPLY_2' } as any],
  });
  assertEqual(ECCOperationsService.getActionPlanVersion(), 'ap-v6', 'Stale WS event ap-v4 ignored');

  ECCOperationsService.resetSyncForTesting();
}

export async function runEk414GenericUnitTests() {
  console.log('\n[Test 3] Verifying Generic EK414 Normalization, Sectors, Version Guards & Anti-Hardcoding...');
  FlightRoutingService.resetForTesting();

  // Check zero conditional EK414 / EK0414 hardcoded routing branches in source files
  for (const [label, filePath] of [
    ['server.ts', SERVER_FILE],
    ['FlightRoutingService.ts', path.resolve(__dirname, '../services/FlightRoutingService.ts')],
    ['FlightRoutingManager.tsx', MANAGER_FILE],
    ['OperationsFollowUpCenter.tsx', FOLLOWUP_FILE],
  ]) {
    const content = fs.readFileSync(filePath, 'utf-8');
    assert(
      !/===?\s*['"]EK0?414['"]|['"]EK0?414['"]\s*===?/i.test(content),
      `Zero flight-specific EK414 hardcoded patch in ${label}`
    );
  }

  // Section 16 normalization assertions
  assertEqual(FlightRoutingService.normalizeFlightKey('414').canonicalFlightKey, 'EK0414', '414 normalizes to EK0414');
  assertEqual(FlightRoutingService.normalizeFlightKey('EK414').canonicalFlightKey, 'EK0414', 'EK414 normalizes to EK0414');
  assertEqual(FlightRoutingService.normalizeFlightKey('EK0414').canonicalFlightKey, 'EK0414', 'EK0414 normalizes to EK0414');
  assertEqual(FlightRoutingService.normalizeFlightKey('EK 414').canonicalFlightKey, 'EK0414', 'EK 414 normalizes to EK0414');

  const todayDxb = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  const initialRoutings = FlightRoutingService.getInitialRoutings();
  assert(
    Boolean(initialRoutings.find((r) => r.canonicalFlightKey === 'EK0414' && r.canonicalRouting === 'SYD/CHC')),
    'Default initial routings already include EK0414 = SYD/CHC'
  );
  const ek0414Record: FlightRouting = {
    id: 'rout-EK0414',
    airlineCode: 'EK',
    flightNumber: '414',
    canonicalFlightKey: 'EK0414',
    routingType: 'Multi-Sector',
    destinationSectors: ['SYD', 'CHC'],
    canonicalRouting: 'SYD/CHC',
    active: true,
    effectiveFrom: todayDxb,
    source: 'Manual Control Settings Routing',
    createdAt: '2026-11-28T00:00:00.000Z',
    createdBy: 'Test Controller',
    updatedAt: '2026-11-28T00:00:00.000Z',
    updatedBy: 'Test Controller',
    version: 1,
  };

  FlightRoutingService.applySnapshot({
    routingVersion: 'data-v20',
    routingSchemaVersion: 'schema-v3',
    routings: [ek0414Record, ...initialRoutings.filter((r) => r.id !== ek0414Record.id)],
  });

  // Stale lower snapshot data-v12 must NOT overwrite data-v20 or lose EK0414
  FlightRoutingService.applySnapshot({
    routingVersion: 'data-v12',
    routingSchemaVersion: 'schema-v3',
    routings: initialRoutings,
  });
  assertEqual(FlightRoutingService.getRoutingDataVersion(), 'data-v20', 'Stale snapshot data-v12 rejected when data-v20 active');

  // Verify EK0414 resolution across live-feed override, open-ended date, and cross-module consumers
  const resolved414 = FlightRoutingService.resolveRouting('EK414', undefined, 'SYD');
  assertEqual(resolved414.canonicalFlightKey, 'EK0414', 'EK414 resolves with canonicalFlightKey EK0414');
  assertEqual(resolved414.canonicalRouting, 'SYD/CHC', 'Manual routing EK0414 = SYD/CHC overrides single-sector live feed SYD');
  assertEqual(JSON.stringify(resolved414.destinationSectors), JSON.stringify(['SYD', 'CHC']), 'Ordered sectors ["SYD", "CHC"] preserved');
  assertEqual(resolved414.fullDestinationDisplay, 'SYDNEY, CHRISTCHURCH', 'Full names resolved sector-by-sector');

  const resolved652 = FlightRoutingService.resolveRouting('EK652');
  assertEqual(resolved652.canonicalRouting, 'CMB/MLE', 'Adding EK0414 preserves EK0652 = CMB/MLE');

  const placardDest414 = DestinationLookupService.lookupFlight('EK414', 0);
  assertEqual(placardDest414.code, 'SYD/CHC', 'DestinationLookupService resolves EK414 as SYD/CHC');
  assertEqual(placardDest414.name, 'SYDNEY, CHRISTCHURCH', 'DestinationLookupService resolves EK414 as SYDNEY, CHRISTCHURCH');

  const placardEntries = FlightRoutingService.reResolvePlacardEntries([
    { airlineCode: 'EK', flightNumber: '414', destinationCode: 'SYD', fullDestination: 'SYDNEY', gate: 'B10', passengerInfo: 'Y10' },
    { airlineCode: 'EK', flightNumber: '652', destinationCode: 'CMB', fullDestination: 'COLOMBO', gate: 'C12', passengerInfo: 'Y15' },
  ]);
  assertEqual(placardEntries[0].destinationCode, 'SYD/CHC', 'Placard re-resolution yields SYD/CHC for EK414');
  assertEqual(placardEntries[0].fullDestination, 'SYDNEY, CHRISTCHURCH', 'Placard re-resolution yields SYDNEY, CHRISTCHURCH for EK414');
  assertEqual(placardEntries[1].destinationCode, 'CMB/MLE', 'Placard re-resolution yields CMB/MLE for EK652');

  FlightRoutingService.resetForTesting();
}

export async function runLiveMultiUserServerTests() {
  console.log('\n[Test 4] Running Live Express + WebSocket Multi-User & Restart E2E Verification...');
  const port = 3991;
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dxb-ops-e2e-'));
  const tempEnv = { DXB_OPS_DATA_DIR: tempDataDir };

  let serverProc: ChildProcess | null = null;
  let clientA: { ws: WebSocket; messages: any[]; initPayload: any } | null = null;
  let clientB: { ws: WebSocket; messages: any[]; initPayload: any } | null = null;
  let clientC: { ws: WebSocket; messages: any[]; initPayload: any } | null = null;

  try {
    const started1 = startTestServer(port, tempEnv);
    serverProc = started1.proc;
    await waitForServer(baseUrl);
    console.log('  ✓ Live Express server booted (instance #1, isolated DXB_OPS_DATA_DIR)');

    clientA = await connectWsClient(wsUrl);
    clientB = await connectWsClient(wsUrl);
    assert(Boolean(clientA.initPayload?.routingSnapshot), 'Client A received initial routingSnapshot over /ws');
    assert(Boolean(clientB.initPayload?.routingSnapshot), 'Client B received initial routingSnapshot over /ws');
    assertEqual(
      clientB.initPayload.routingSnapshot.routings.find((r: any) => r.canonicalFlightKey === 'EK0652')?.canonicalRouting,
      'CMB/MLE',
      'Initial server snapshot contains EK0652 = CMB/MLE'
    );

    const initialEk0414 = clientB.initPayload.routingSnapshot.routings.find(
      (r: any) => r.canonicalFlightKey === 'EK0414' && r.active
    );
    assert(Boolean(initialEk0414), 'Initial server snapshot contains active EK0414');
    assertEqual(initialEk0414.canonicalRouting, 'SYD/CHC', 'Initial server snapshot EK0414 is SYD/CHC');
    assertEqual(
      JSON.stringify(initialEk0414.destinationSectors),
      JSON.stringify(['SYD', 'CHC']),
      'Initial server snapshot EK0414 preserves ordered sectors ["SYD","CHC"]'
    );

    const apiEk414Res = await fetch(`${baseUrl}/api/flight-routings/EK0414`, { cache: 'no-store' });
    assertEqual(apiEk414Res.status, 200, 'GET /api/flight-routings/EK0414 returns HTTP 200');
    const apiEk414Data = await apiEk414Res.json();
    assertEqual(apiEk414Data.routing?.canonicalRouting, 'SYD/CHC', 'GET /api/flight-routings/EK0414 resolves SYD/CHC');

    // Duplicate POST for active EK0414 with same source must return HTTP 409
    const dupRes = await fetch(`${baseUrl}/api/flight-routings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-client-id': 'client-a-browser' },
      body: JSON.stringify({
        airlineCode: 'EK',
        flightNumber: '414',
        destinationSectors: ['SYD', 'CHC'],
        routingType: 'Multi-Sector',
        source: initialEk0414.source || 'Manual Control Settings Routing',
        active: true,
      }),
    });
    assertEqual(dupRes.status, 409, 'Duplicate active POST for EK0414 returns HTTP 409 without overwriting');

    // 4A-1. Client A updates EK0414 via PUT /api/flight-routings/:id and Client B receives routing:updated
    const updateRes = await fetch(`${baseUrl}/api/flight-routings/${encodeURIComponent(initialEk0414.id)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'x-client-id': 'client-a-browser',
      },
      body: JSON.stringify({
        ...initialEk0414,
        notes: 'E2E Verified EK0414 SYD/CHC',
        updatedBy: 'AOCC Client A',
      }),
    });
    assertEqual(updateRes.status, 200, 'Client A PUT /api/flight-routings for EK0414 returns HTTP 200');
    const updateData = await updateRes.json();
    assertEqual(updateData.updatedRecord.canonicalRouting, 'SYD/CHC', 'Updated EK0414 preserved SYD/CHC');

    const wsRoutingUpdated = await waitForWsMessage(
      clientB.messages,
      (m) => m.type === 'routing:updated' && m.payload?.canonicalFlightKey === 'EK0414'
    );
    assertEqual(
      wsRoutingUpdated.payload.routingVersion,
      updateData.routingVersion,
      'Client B received routing:updated for EK0414 with matching routingVersion'
    );

    // 4A-2. Client A creates a new routing EK0991 via POST /api/flight-routings
    const createRes = await fetch(`${baseUrl}/api/flight-routings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-client-id': 'client-a-browser',
      },
      body: JSON.stringify({
        airlineCode: 'EK',
        flightNumber: '991',
        destinationSectors: ['DEL', 'BOM'],
        routingType: 'Multi-Sector',
        source: 'Manual Control Settings Routing',
        active: true,
        effectiveFrom: '2026-01-01',
        createdBy: 'AOCC Client A',
      }),
    });
    assertEqual(createRes.status, 200, 'Client A POST /api/flight-routings for new EK991 returns HTTP 200');
    const createData = await createRes.json();
    assertEqual(createData.success, true, 'Routing commit succeeded');
    assertEqual(createData.updatedRecord.canonicalFlightKey, 'EK0991', 'Server normalized EK991 -> EK0991');
    assertEqual(
      JSON.stringify(createData.updatedRecord.destinationSectors),
      JSON.stringify(['DEL', 'BOM']),
      'Server preserved ordered destinationSectors ["DEL","BOM"]'
    );
    assertEqual(createData.updatedRecord.canonicalRouting, 'DEL/BOM', 'Server generated canonicalRouting "DEL/BOM"');

    // Client B receives real-time WS broadcast without refresh
    const wsRoutingCreated = await waitForWsMessage(
      clientB.messages,
      (m) => m.type === 'routing:created' && m.payload?.canonicalFlightKey === 'EK0991'
    );
    assertEqual(
      wsRoutingCreated.payload.routingVersion,
      createData.routingVersion,
      'Client B received routing:created with matching authoritative routingVersion'
    );
    assertEqual(
      JSON.stringify(wsRoutingCreated.payload.updatedRecord.destinationSectors),
      JSON.stringify(['DEL', 'BOM']),
      'Client B received ["DEL","BOM"] without reload'
    );

    // 4B. Client A bootstraps & updates shared Action Plan, verify 409 conflict & Client B live sync
    const apInitialRes = await fetch(`${baseUrl}/api/action-plans`, { cache: 'no-store' });
    const apInitial = await apInitialRes.json();
    assertEqual(apInitial.initialized, false, 'Action Plan repository starts uninitialized before first commit');

    const samplePlan = {
      id: 'AP-SYNC-E2E-01',
      inboundFlight: 'EK0236',
      sta: '19:10',
      etaAta: '19:30',
      inboundBayGate: 'F26L/B29',
      origin: 'ORD',
      outboundFlight: 'EK0542',
      std: '21:00',
      etdCtd: '21:00',
      outboundBayGate: 'A06/A24',
      destination: 'MAA',
      classF: 0,
      classJ: 0,
      classW: 0,
      classY: 12,
      paxCount: 12,
      bags: 23,
      connTime: '01:30',
      connectionMinutes: 90,
      statusText: 'CONNECT',
      remarks: 'INITIAL E2E',
      rushPax: 0,
      specialAssistance: 'NONE',
      isIttEligible: true,
      isEscortEligible: false,
      status: 'VALID',
      source: 'ACTION_PLAN',
      duplicatePreventedCount: 0,
      date: '2026-11-28',
      createdAtGst: '2026-11-28 14:00:00 GST',
      updatedAtGst: '2026-11-28 14:00:00 GST',
    };

    const apBootRes = await fetch(`${baseUrl}/api/action-plans/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-client-id': 'client-a-browser' },
      body: JSON.stringify({
        operation: 'bootstrap',
        baseVersion: 'ap-v0',
        actionPlans: [samplePlan],
        clearedByUser: false,
        updatedBy: 'Client A',
      }),
    });
    assertEqual(apBootRes.status, 200, 'Action Plan bootstrap commit succeeds (ap-v1)');
    const apBootData = await apBootRes.json();
    assertEqual(apBootData.actionPlanVersion, 'ap-v1', 'Action Plan version set to ap-v1');

    // Client A adds a TI-derived record in ap-v2
    const tiAddedPlan = {
      ...samplePlan,
      id: 'TI-20261128-EK0414-EK0500',
      inboundFlight: 'EK0414',
      sta: '02:15',
      origin: 'SYD',
      remarks: 'CLIENT A TI ADD',
    };

    const apCommitRes = await fetch(`${baseUrl}/api/action-plans/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-client-id': 'client-a-browser' },
      body: JSON.stringify({
        operation: 'record_created',
        baseVersion: 'ap-v1',
        actionPlans: [samplePlan, tiAddedPlan],
        clearedByUser: false,
        updatedBy: 'Client A',
        eventType: 'action_plan:record_created',
        affectedIds: [tiAddedPlan.id],
      }),
    });
    assertEqual(apCommitRes.status, 200, 'Client A Action Plan commit returns HTTP 200');
    const apCommitData = await apCommitRes.json();
    assertEqual(apCommitData.actionPlanVersion, 'ap-v2', 'Action Plan version incremented to ap-v2');

    // Client B receives WS broadcast automatically without refresh
    const wsApCreated = await waitForWsMessage(
      clientB.messages,
      (m) => m.type === 'action_plan:record_created' && m.payload?.actionPlanVersion === 'ap-v2'
    );
    assertEqual(wsApCreated.payload.actionPlans.length, 2, 'Client B received both Action Plan records via WS without refresh');
    assertEqual(wsApCreated.payload.affectedIds[0], tiAddedPlan.id, 'Client B WS event includes exact affected record ID');

    // Optimistic version conflict check: stale baseVersion ap-v1 must return HTTP 409
    const staleCommitRes = await fetch(`${baseUrl}/api/action-plans/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-client-id': 'client-b-browser' },
      body: JSON.stringify({
        operation: 'clear',
        baseVersion: 'ap-v1',
        actionPlans: [],
        clearedByUser: true,
        updatedBy: 'Stale Client B',
      }),
    });
    assertEqual(staleCommitRes.status, 409, 'Stale baseVersion commit rejected with HTTP 409 without overwriting ap-v2');

    // 4C. Full Server Restart Persistence Verification (including corrupt primary .bak recovery)
    clientA.ws.close();
    clientB.ws.close();
    await stopTestServer(serverProc);
    serverProc = null;

    const tempRoutingFile = path.join(tempDataDir, 'flight-routings.json');
    const tempRoutingBak = `${tempRoutingFile}.bak`;
    if (!fs.existsSync(tempRoutingBak)) {
      console.error('[Debug] tempDataDir contents:', fs.readdirSync(tempDataDir));
      console.error('[Debug] server logs:', started1.logs.join(''));
    }
    assert(fs.existsSync(tempRoutingBak), 'Atomic server write created .bak backup file');

    // Simulate interrupted/corrupted primary file write and ensure .bak recovery restores EK0414 & EK0652
    fs.writeFileSync(tempRoutingFile, '{CORRUPT_PRIMARY_JSON', 'utf-8');

    const started2 = startTestServer(port, tempEnv);
    serverProc = started2.proc;
    await waitForServer(baseUrl);
    console.log('  ✓ Live Express server restarted (instance #2, verified .bak recovery)');

    clientC = await connectWsClient(wsUrl);
    const restartedRoutings = clientC.initPayload?.routingSnapshot?.routings || [];
    const restartedEk414 = restartedRoutings.find((r: any) => r.canonicalFlightKey === 'EK0414');
    const restartedEk652 = restartedRoutings.find((r: any) => r.canonicalFlightKey === 'EK0652');
    assert(Boolean(restartedEk414), 'EK0414 survived full server restart & .bak recovery');
    assertEqual(restartedEk414.canonicalRouting, 'SYD/CHC', 'EK0414 still SYD/CHC after server restart');
    assertEqual(
      JSON.stringify(restartedEk414.destinationSectors),
      JSON.stringify(['SYD', 'CHC']),
      'EK0414 sectors ["SYD","CHC"] preserved after server restart'
    );
    assertEqual(restartedEk652?.canonicalRouting, 'CMB/MLE', 'EK0652 still CMB/MLE after server restart');

    // Request explicit WS routing:request_sync and verify eventType is routing:snapshot
    clientC.ws.send(JSON.stringify({ type: 'routing:request_sync', payload: { clientId: 'client-c-test' } }));
    const wsSyncSnapshot = await waitForWsMessage(
      clientC.messages,
      (m) => m.type === 'routing:snapshot' && m.payload?.eventType === 'routing:snapshot'
    );
    assert(
      Boolean(wsSyncSnapshot.payload.routings.find((r: any) => r.canonicalFlightKey === 'EK0414')),
      'WS routing:request_sync response includes eventType routing:snapshot and EK0414'
    );

    const restartedAp = clientC.initPayload?.actionPlanSnapshot;
    assertEqual(restartedAp?.initialized, true, 'Action Plan remains initialized after server restart');
    assertEqual(restartedAp?.actionPlanVersion, 'ap-v2', 'Action Plan version ap-v2 persisted across server restart');
    assertEqual(restartedAp?.actionPlans?.length, 2, 'Action Plan records (2) persisted across server restart');
  } finally {
    try { clientA?.ws.close(); } catch {}
    try { clientB?.ws.close(); } catch {}
    try { clientC?.ws.close(); } catch {}
    await stopTestServer(serverProc);
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  }
}

async function main() {
  await runActionPlanLayoutContractTests();
  await runActionPlanSyncUnitTests();
  await runEk414GenericUnitTests();
  await runLiveMultiUserServerTests();
  console.log('\n[Test] ALL ACTION PLAN & EK414 REGRESSION + LIVE MULTI-USER SERVER TESTS PASSED!');
}

if (typeof process !== 'undefined' && process.argv[1]?.includes('actionPlanAndEk414Regression')) {
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
