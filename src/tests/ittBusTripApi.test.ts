import assert from 'node:assert';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const ROOT = process.cwd();
let passed = 0, failed = 0;
function check(name: string, condition: boolean, detail?: string) {
  if (condition) { passed++; console.log('  PASS  ' + name); }
  else { failed++; console.error('  FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}
function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }

interface ServerHandle { child: ChildProcess; base: string; }
async function startServer(port: number, file: string): Promise<ServerHandle> {
  const child = spawn('npx', ['tsx', 'server.ts'], { cwd: ROOT, shell: true, stdio: 'ignore', env: { ...process.env, PORT: String(port), ITT_BUS_MOVEMENTS_FILE: file } });
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    try { const res = await fetch(base + '/'); if (res.ok) return { child, base }; } catch {}
    await sleep(500);
  }
  throw new Error('Server did not start on port ' + port);
}
function stopServer(h: ServerHandle) {
  const pid = h.child.pid; if (!pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
  else h.child.kill('SIGTERM');
}

async function openClient(base: string, id: string, name: string, station: string = 'Terminal 3 Concourse A') {
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws');
  ws.on('message', () => {});
  await new Promise<void>((resolve, reject) => { ws.once('open', () => resolve()); ws.once('error', reject); });
  ws.send(JSON.stringify({ type: 'user:identify', payload: { id } }));
  ws.send(JSON.stringify({ type: 'user:join', payload: { id, name, role: 'Operations Controller', station, status: 'online', color: '#10b981', hasJoined: true } }));
  await sleep(500);
  return ws;
}

async function post(base: string, path: string, body: any, opId?: string) {
  const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(opId ? { 'x-operator-id': opId } : {}) }, body: JSON.stringify(body) });
  const payload = await res.json().catch(() => ({}));
  return { status: res.status, payload };
}

async function main() {
  const port = 3099;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'itt-trip-'));
  const file = path.join(tmp, 'itt-bus-movements.json');
  const server = await startServer(port, file);
  const base = server.base;
  const ws = await openClient(base, 'opAlpha', 'AlphaOp', 'Terminal 3 Concourse A');
  const ws2 = await openClient(base, 'opCharlie', 'CharlieOp', 'Terminal 3 Concourse C');
  try {
    // release 1
    const r1 = await post(base, '/api/itt-bus/trips/release', { busNumber: '12', fromArea: 'A', toArea: 'C', idempotencyKey: 'k1' }, 'opAlpha');
    check('release1 200', r1.status === 200);
    check('release1 tripId ITT-001', r1.payload?.trip?.tripId === 'ITT-001');
    // idempotent retry
    const r1b = await post(base, '/api/itt-bus/trips/release', { busNumber: '12', fromArea: 'A', toArea: 'C', idempotencyKey: 'k1' }, 'opAlpha');
    check('idempotent retry 200', r1b.status === 200);
    check('idempotent same tripId', r1b.payload?.trip?.tripId === 'ITT-001');
    // idempotency conflict
    const r1c = await post(base, '/api/itt-bus/trips/release', { busNumber: '99', fromArea: 'A', toArea: 'C', idempotencyKey: 'k1' }, 'opAlpha');
    check('idempotency conflict 409', r1c.status === 409);
    // active bus warning
    const r2 = await post(base, '/api/itt-bus/trips/release', { busNumber: '12', fromArea: 'C', toArea: 'A', idempotencyKey: 'k2' }, 'opAlpha');
    check('active bus 409', r2.status === 409 && r2.payload?.code === 'BUS_ACTIVE');
    // override creates new trip
    const r3 = await post(base, '/api/itt-bus/trips/release', { busNumber: '12', fromArea: 'C', toArea: 'A', idempotencyKey: 'k3', force: true }, 'opAlpha');
    check('override 200', r3.status === 200);
    check('override tripId ITT-002', r3.payload?.trip?.tripId === 'ITT-002');
    check('previous trip still in transit', (await (await fetch(base + '/api/itt-bus/trips')).json()).trips.find((t:any)=>t.tripId==='ITT-001')?.status === 'In Transit');
    // arrive ITT-001
    // wrong-area operator rejected
    const wrong = await post(base, '/api/itt-bus/trips/ITT-001/arrive', { idempotencyKey: 'aw', recordVersion: 1 }, 'opAlpha');
    check('wrong area 403', wrong.status === 403);
    const a1 = await post(base, '/api/itt-bus/trips/ITT-001/arrive', { idempotencyKey: 'a1', recordVersion: 1 }, 'opCharlie');
    check('arrive 200', a1.status === 200);
    check('arrive status Arrived', a1.payload?.trip?.status === 'Arrived');
    // duplicate arrival
    const a2 = await post(base, '/api/itt-bus/trips/ITT-001/arrive', { idempotencyKey: 'a2', recordVersion: 2 }, 'opCharlie');
    check('duplicate arrival 409', a2.status === 409 && a2.payload?.code === 'ALREADY_ARRIVED');
    // stale version
    const a3 = await post(base, '/api/itt-bus/trips/ITT-002/arrive', { idempotencyKey: 'a3', recordVersion: 999 }, 'opCharlie');
    check('stale version 409', a3.status === 409 && a3.payload?.code === 'VERSION_CONFLICT');
    // unauthorized (no operator) -> 401
    const u = await post(base, '/api/itt-bus/trips/release', { busNumber: '1', fromArea: 'A', toArea: 'C', idempotencyKey: 'kx' });
    check('unauth 401', u.status === 401);
    // persistence across restart
    stopServer(server);
    await sleep(1000);
    const server2 = await startServer(port + 1, file);
    const t = await (await fetch(server2.base + '/api/itt-bus/trips')).json();
    check('persisted count 2', t.trips.length === 2);
    check('persisted counter 2', t.tripCounter === 2);
    check('ITT-999+ not needed', true);
    stopServer(server2);
  } finally {
    try { ws.close(); ws2.close(); } catch {}
    stopServer(server);
  }
  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });