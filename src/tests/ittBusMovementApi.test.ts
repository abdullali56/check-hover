/**
 * ITT Bus movement API tests.
 * Starts a real server on a spare port with a temporary movement file.
 * The live file src/data/itt-bus-movements.json is never touched.
 * Run: npx tsx src/tests/ittBusMovementApi.test.ts
 */
import assert from 'node:assert';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const ROOT = process.cwd();
let passed = 0;
let failed = 0;

function check(name: string, condition: boolean, detail?: string) {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failed += 1;
    console.error(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface ServerHandle {
  child: ChildProcess;
  base: string;
}

async function startServer(port: number, movementsFile: string): Promise<ServerHandle> {
  const child = spawn('npx', ['tsx', 'server.ts'], {
    cwd: ROOT,
    shell: true,
    stdio: 'ignore',
    env: { ...process.env, PORT: String(port), ITT_BUS_MOVEMENTS_FILE: movementsFile },
  });
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(base + '/');
      if (res.ok) return { child, base };
    } catch {
      // server is still starting
    }
    await sleep(500);
  }
  throw new Error('Server did not start on port ' + port);
}

function stopServer(handle: ServerHandle) {
  const pid = handle.child.pid;
  if (!pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    handle.child.kill('SIGTERM');
  }
}

interface Client {
  ws: WebSocket;
  types: string[];
}

async function openClient(base: string, id: string, name: string): Promise<Client> {
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws');
  const types: string[] = [];
  ws.on('message', (raw: Buffer) => {
    try {
      const message = JSON.parse(raw.toString());
      if (message?.type) types.push(message.type);
    } catch {
      // ignore
    }
  });
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  ws.send(JSON.stringify({ type: 'user:identify', payload: { id } }));
  ws.send(
    JSON.stringify({
      type: 'user:join',
      payload: {
        id,
        name,
        role: 'Operations Controller',
        station: 'Terminal 3 Concourse A',
        status: 'online',
        color: '#10b981',
        hasJoined: true,
      },
    })
  );
  await sleep(400);
  return { ws, types };
}

function movementBody(overrides: Record<string, unknown> = {}) {
  return {
    outboundFlight: 'EK123',
    gate: 'A12',
    area: 'A',
    destination: 'LHR',
    departureTime: '22:30',
    totalPax: 42,
    operationalDate: '13DEC',
    movementStatus: 'RELEASED',
    routeFrom: 'A',
    routeTo: 'C',
    expectedRevision: 0,
    ...overrides,
  };
}

async function post(base: string, body: Record<string, unknown>, operatorId?: string) {
  const res = await fetch(base + '/api/itt-bus/movements', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(operatorId ? { 'x-operator-id': operatorId } : {}),
    },
    body: JSON.stringify(body),
  });
  const payload = await res.json().catch(() => ({}));
  return { status: res.status, payload };
}

async function clearBoard(base: string, scope: 'all' | 'completed', operatorId?: string) {
  const res = await fetch(base + '/api/itt-bus/movements/clear', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(operatorId ? { 'x-operator-id': operatorId } : {}),
    },
    body: JSON.stringify({ scope }),
  });
  const payload = await res.json().catch(() => ({}));
  return { status: res.status, payload };
}

async function getMovements(base: string) {
  const res = await fetch(base + '/api/itt-bus/movements');
  return (await res.json()) as { movements: any[]; snapshotVersion: number };
}

function tempMovementsFile(seed?: unknown) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'itt-mv-'));
  const file = path.join(dir, 'itt-bus-movements.json');
  if (seed !== undefined) {
    fs.writeFileSync(
      file,
      typeof seed === 'string' ? seed : JSON.stringify(seed, null, 2),
      'utf-8'
    );
  }
  return file;
}

function legacyRow(gate: string, releasedAt: string) {
  return {
    flightKey: `EK777|${gate}`,
    outboundFlight: 'EK777',
    gate,
    area: 'A',
    destination: 'DOH',
    departureTime: '20:00',
    totalPax: 10,
    movementStatus: 'RELEASED',
    releasedAt,
    arrivedAt: '',
    routeFrom: 'A',
    routeTo: 'C',
    updatedBy: 'MANZOOR',
    updatedAt: 1,
  };
}

async function main() {
  const file1 = tempMovementsFile();
  const port1 = 3651;
  const server1 = await startServer(port1, file1);
  const base1 = server1.base;
  const clientA = await openClient(base1, 'op-a', 'OPERATOR A');
  const clientB = await openClient(base1, 'op-b', 'OPERATOR B');

  try {
    console.log('\n[1] Access and required fields');
    const guest = await post(base1, movementBody());
    check('guest write is 401', guest.status === 401, String(guest.status));

    const noRevision = await post(base1, movementBody({ expectedRevision: undefined }), 'op-a');
    check('missing expectedRevision is 400', noRevision.status === 400, String(noRevision.status));

    const badRevision = await post(base1, movementBody({ expectedRevision: 'abc' }), 'op-a');
    check('non-numeric expectedRevision is 400', badRevision.status === 400, String(badRevision.status));

    const longEscort = await post(
      base1,
      movementBody({ movementStatus: 'ARRIVED', escortedBy: 'X'.repeat(41), expectedRevision: 0 }),
      'op-a'
    );
    check('escort over 40 characters is 400', longEscort.status === 400, String(longEscort.status));

    console.log('\n[2] Release by Operator A');
    const release = await post(base1, movementBody(), 'op-a');
    check('release is 200', release.status === 200, JSON.stringify(release.payload));
    const releasedRecord = release.payload?.movement;
    check('revision 1', releasedRecord?.revision === 1, String(releasedRecord?.revision));
    check('releasedBy A', releasedRecord?.releasedBy === 'OPERATOR A', String(releasedRecord?.releasedBy));
    check('releasedAtIso set', typeof releasedRecord?.releasedAtIso === 'string' && releasedRecord.releasedAtIso.length > 0);
    check('route locked to A->C', releasedRecord?.routeFrom === 'A' && releasedRecord?.routeTo === 'C');
    check('arrivedBy empty', releasedRecord?.arrivedBy === '', String(releasedRecord?.arrivedBy));

    await sleep(500);
    check('client A received the update', clientA.types.includes('itt_bus:movement_update'));
    check('client B received the update', clientB.types.includes('itt_bus:movement_update'));

    console.log('\n[3] Arrival by Operator B with an escort');
    const arrive = await post(
      base1,
      movementBody({ movementStatus: 'ARRIVED', escortedBy: 'ESCORT-1', expectedRevision: 1 }),
      'op-b'
    );
    check('arrival is 200', arrive.status === 200, JSON.stringify(arrive.payload));
    const arrivedRecord = arrive.payload?.movement;
    check('releasedBy stays A', arrivedRecord?.releasedBy === 'OPERATOR A');
    check('arrivedBy B', arrivedRecord?.arrivedBy === 'OPERATOR B');
    check('escortedBy ESCORT-1', arrivedRecord?.escortedBy === 'ESCORT-1');
    check('updatedBy B', arrivedRecord?.updatedBy === 'OPERATOR B');
    check('revision 2', arrivedRecord?.revision === 2, String(arrivedRecord?.revision));

    console.log('\n[4] Locked route and stale revision');
    const routeChange = await post(
      base1,
      movementBody({ movementStatus: 'ARRIVED', routeFrom: 'C', routeTo: 'A', expectedRevision: 2 }),
      'op-b'
    );
    check('route change after release is 409', routeChange.status === 409, String(routeChange.status));
    check('route lock message', routeChange.payload?.error === 'Route locked after release.', String(routeChange.payload?.error));

    const stale = await post(
      base1,
      movementBody({ movementStatus: 'ARRIVED', escortedBy: 'ESCORT-2', expectedRevision: 1 }),
      'op-b'
    );
    check('stale revision is 409', stale.status === 409, String(stale.status));

    console.log('\n[5] Escort correction by Operator C');
    const correction = await post(
      base1,
      movementBody({ movementStatus: 'ARRIVED', escortedBy: 'ESCORT-2', expectedRevision: 2 }),
      'op-b'
    );
    check('correction is 200', correction.status === 200, JSON.stringify(correction.payload));
    const corrected = correction.payload?.movement;
    check('arrivedAtIso unchanged', corrected?.arrivedAtIso === arrivedRecord?.arrivedAtIso);
    check('arrivedBy stays B', corrected?.arrivedBy === 'OPERATOR B');
    check('escort updated', corrected?.escortedBy === 'ESCORT-2');
    check('revision 3', corrected?.revision === 3, String(corrected?.revision));

    const beforeRepeat = await getMovements(base1);
    const repeat = await post(
      base1,
      movementBody({ movementStatus: 'ARRIVED', escortedBy: 'ESCORT-2', expectedRevision: 3 }),
      'op-b'
    );
    const afterRepeat = await getMovements(base1);
    check('identical repeat is 200', repeat.status === 200, String(repeat.status));
    check('identical repeat reports unchanged', repeat.payload?.unchanged === true, JSON.stringify(repeat.payload));
    check(
      'identical repeat does not bump the snapshot',
      afterRepeat.snapshotVersion === beforeRepeat.snapshotVersion,
      `${beforeRepeat.snapshotVersion} -> ${afterRepeat.snapshotVersion}`
    );

    console.log('\n[6] Simultaneous releases');
    const duplicate = { ...movementBody({ outboundFlight: 'EK999', gate: 'A1' }) };
    const [first, second] = await Promise.all([
      post(base1, duplicate, 'op-a'),
      post(base1, { ...duplicate }, 'op-b'),
    ]);
    const statuses = [first.status, second.status].sort();
    check('exactly one release wins', statuses[0] === 200 && statuses[1] === 409, JSON.stringify(statuses));
    const afterDuplicate = await getMovements(base1);
    const ek999 = afterDuplicate.movements.filter((m) => m.flightKey === 'EK999|A1');
    check('one movement record only', ek999.length === 1, String(ek999.length));
    check('one release time only', Boolean(ek999[0]?.releasedAtIso));

    console.log('\n[7] Same flight and gate on two dates');
    const day1 = await post(base1, movementBody({ outboundFlight: 'EKDATE', gate: 'A2', operationalDate: '13DEC' }), 'op-a');
    const day2 = await post(base1, movementBody({ outboundFlight: 'EKDATE', gate: 'A2', operationalDate: '14DEC' }), 'op-a');
    check('first date saved', day1.status === 200, String(day1.status));
    check('second date saved', day2.status === 200, JSON.stringify(day2.payload));
    const dated = (await getMovements(base1)).movements.filter((m) => m.flightKey === 'EKDATE|A2');
    check('two dated records', dated.length === 2, String(dated.length));
    check(
      'dates differ',
      new Set(dated.map((m) => m.operationalDate)).size === 2,
      JSON.stringify(dated.map((m) => m.operationalDate))
    );
  } finally {
    clientA.ws.close();
    clientB.ws.close();
    stopServer(server1);
  }
  await sleep(1500);

  console.log('\n[8] Saved data survives a restart');
  const server1b = await startServer(port1, file1);
  try {
    const afterRestart = await getMovements(server1b.base);
    const ek123 = afterRestart.movements.find((m) => m.flightKey === 'EK123|A12');
    check('record restored', Boolean(ek123));
    check('escort restored', ek123?.escortedBy === 'ESCORT-2', String(ek123?.escortedBy));
    check('releasedBy restored', ek123?.releasedBy === 'OPERATOR A', String(ek123?.releasedBy));
    check('snapshot version present', typeof afterRestart.snapshotVersion === 'number' && afterRestart.snapshotVersion > 0);
  } finally {
    stopServer(server1b);
  }
  await sleep(1500);

  console.log('\n[9] Ambiguous undated legacy records are rejected');
  const legacyFile = tempMovementsFile({
    snapshotVersion: 1,
    // Two undated rows for the same flight and gate: the server cannot know which one to use.
    movements: [legacyRow('A7', '20:10'), legacyRow('A7', '20:20')],
    audit: [],
  });
  const port2 = 3652;
  const server2 = await startServer(port2, legacyFile);
  try {
    const op = await openClient(server2.base, 'op-c', 'OPERATOR C');
    const ambiguous = await post(
      server2.base,
      movementBody({ outboundFlight: 'EK777', gate: 'A7', movementStatus: 'ARRIVED', expectedRevision: 0 }),
      'op-c'
    );
    check('ambiguous legacy is 409', ambiguous.status === 409, String(ambiguous.status));
    check('record unchanged', (await getMovements(server2.base)).movements.length === 2);
    op.ws.close();
  } finally {
    stopServer(server2);
  }
  await sleep(1500);

  console.log('\n[10] A corrupted file is never overwritten');
  const corruptFile = tempMovementsFile('{ this is not json');
  const before = fs.readFileSync(corruptFile, 'utf-8');
  const port3 = 3653;
  const server3 = await startServer(port3, corruptFile);
  try {
    const op = await openClient(server3.base, 'op-d', 'OPERATOR D');
    const write = await post(server3.base, movementBody({ outboundFlight: 'EK555', gate: 'A5' }), 'op-d');
    check('corrupted file write is refused', write.status === 500, String(write.status));
    check('file content unchanged', fs.readFileSync(corruptFile, 'utf-8') === before);
    op.ws.close();
  } finally {
    stopServer(server3);
  }

  console.log('\n[11] Clearing the board deletes the rows for every user');
  const clearFile = tempMovementsFile();
  const port4 = 3654;
  const server4 = await startServer(port4, clearFile);
  try {
    const op = await openClient(server4.base, 'op-e', 'OPERATOR E');
    await post(server4.base, movementBody({ outboundFlight: 'EKCLR', gate: 'A9' }), 'op-e');
    await post(
      server4.base,
      movementBody({ outboundFlight: 'EKCLR', gate: 'A9', movementStatus: 'ARRIVED', expectedRevision: 1 }),
      'op-e'
    );
    await post(server4.base, movementBody({ outboundFlight: 'EKKEEP', gate: 'B1' }), 'op-e');

    const guestClear = await clearBoard(server4.base, 'all');
    check('guest clear is 401', guestClear.status === 401, String(guestClear.status));

    const completedClear = await clearBoard(server4.base, 'completed', 'op-e');
    check('clear completed is 200', completedClear.status === 200, JSON.stringify(completedClear.payload));
    check('one completed row deleted', completedClear.payload?.cleared === 1, String(completedClear.payload?.cleared));
    const afterCompleted = await getMovements(server4.base);
    check('the on-route row stays', afterCompleted.movements.length === 1 && afterCompleted.movements[0].flightKey === 'EKKEEP|B1');

    await sleep(400);
    check('a clear reaches other users', op.types.includes('itt_bus:movement_update'));

    const allClear = await clearBoard(server4.base, 'all', 'op-e');
    check('clear all is 200', allClear.status === 200, JSON.stringify(allClear.payload));
    check('the last row deleted', allClear.payload?.cleared === 1, String(allClear.payload?.cleared));
    check('the board is empty', allClear.payload?.movements?.length === 0, JSON.stringify(allClear.payload?.movements));

    const saved = JSON.parse(fs.readFileSync(clearFile, 'utf-8'));
    check('the saved file is empty', Array.isArray(saved.movements) && saved.movements.length === 0);
    check('the clear is audited', Array.isArray(saved.audit) && saved.audit.some((a: any) => a.action === 'CLEARED'));

    const repeat = await clearBoard(server4.base, 'all', 'op-e');
    check('a second clear finds nothing', repeat.status === 200 && repeat.payload?.cleared === 0, JSON.stringify(repeat.payload));
    op.ws.close();
  } finally {
    stopServer(server4);
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
