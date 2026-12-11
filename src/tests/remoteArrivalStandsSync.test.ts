/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  validateRemoteStandFormat,
  sortRemoteStandsAlphabetically,
  createRemoteStandAuditEntry,
  normalizeRemoteStandInput,
} from '../utils/remoteStandUtils';
import { StandGateStore } from '../utils/standGateStore';
import { resolveArrivalMapping } from '../utils/standGateMapping';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STAND_GATE_FILE = path.resolve(__dirname, '../data/stand-gate-mappings.json');

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`  ✓ ${message}`);
}

export async function runRemoteArrivalStandsTests() {
  console.log('[Test] Running Remote Arrival Stands Persistence, Validation, Sorting & Sync Tests...');

  // 1. Format Validation Tests
  const validCases = ['C21', 'c21', 'E22', 'Stand C21', 'TB20', 'S102', 'B18L', 'A6B'];
  for (const input of validCases) {
    const res = validateRemoteStandFormat(input);
    assert(res.valid, `Valid stand accepted: "${input}" -> "${res.normalized}"`);
  }

  const invalidCases = ['', '   ', 'REMOTE', 'remote', '123', 'ABC', 'C-21', 'C@21', 'ABCD12', 'C1234'];
  for (const input of invalidCases) {
    const res = validateRemoteStandFormat(input);
    assert(!res.valid && Boolean(res.error), `Invalid stand rejected: "${input}"`);
  }

  // 2. Alphabetical A-Z Sorting & Deduplication Tests
  const unsorted = ['E22', 'G01', 'C21', 'c21', 'C20', 'C22', 'TB20', 'E20', 'invalid!'];
  const sorted = sortRemoteStandsAlphabetically(unsorted);
  assert(
    JSON.stringify(sorted) === JSON.stringify(['C20', 'C21', 'C22', 'E20', 'E22', 'G01', 'TB20']),
    `Stands deduplicated, validated & sorted alphabetically A-Z: ${sorted.join(', ')}`
  );

  // 3. Shared File Verification & Backup
  assert(fs.existsSync(STAND_GATE_FILE), 'Shared configuration file src/data/stand-gate-mappings.json exists');
  const originalFileRaw = fs.readFileSync(STAND_GATE_FILE, 'utf-8');
  const originalData = JSON.parse(originalFileRaw);

  assert(
    Array.isArray(originalData.remoteArrivalStands) && originalData.remoteArrivalStands.length >= 125,
    `Baseline shared file has >= 125 remote arrival stands (${originalData.remoteArrivalStands.length})`
  );

  const baselineSorted = sortRemoteStandsAlphabetically(originalData.remoteArrivalStands);
  assert(
    JSON.stringify(originalData.remoteArrivalStands) === JSON.stringify(baselineSorted),
    'Baseline remoteArrivalStands in shared JSON file is strictly sorted A-Z'
  );

  try {
    // 4. Simulate Client A adding C21 and E22 (and saving to shared configuration source)
    StandGateStore.applyServerMappings({
      arrivalMappings: originalData.arrivalMappings,
      remoteArrivalStands: originalData.remoteArrivalStands,
      remoteDepartureGates: originalData.remoteDepartureGates,
      remoteStandAuditLog: originalData.remoteStandAuditLog || [],
      version: originalData.version || 1,
    });

    const addC21 = await StandGateStore.addRemoteArrivalStand('c21', 'Operator A');
    assert(addC21.success && addC21.stand === 'C21', 'Client A added stand C21 (normalized uppercase)');

    const dupC21 = await StandGateStore.addRemoteArrivalStand('C21', 'Operator A');
    assert(!dupC21.success && Boolean(dupC21.error?.includes('already exists')), 'Duplicate addition of C21 prevented');

    const invalidAdd = await StandGateStore.addRemoteArrivalStand('BAD-STAND!', 'Operator A');
    assert(!invalidAdd.success, 'Invalid stand format rejected by StandGateStore.addRemoteArrivalStand');

    const addE22 = await StandGateStore.addRemoteArrivalStand('E22', 'Operator A');
    assert(addE22.success && addE22.stand === 'E22', 'Client A added stand E22');

    // Audit log entries creation verification
    const audit1 = createRemoteStandAuditEntry('ADD', 'C21', 'Operator A');
    const audit2 = createRemoteStandAuditEntry('ADD', 'E22', 'Operator A');
    assert(audit1.action === 'ADD' && audit1.stand === 'C21' && audit1.performedBy === 'Operator A', 'Audit log records ADD C21 + actor + timestamp');
    assert(audit2.action === 'ADD' && audit2.stand === 'E22' && Boolean(audit2.timestamp), 'Audit log records ADD E22 + ISO timestamp');

    // Write simulated shared server commit to stand-gate-mappings.json
    const updatedServerStands = sortRemoteStandsAlphabetically(StandGateStore.getState().remoteArrivalStands);
    const nextVersion = (originalData.version || 1) + 2;
    const serverPayload = {
      ...originalData,
      remoteArrivalStands: updatedServerStands,
      version: nextVersion,
      lastUpdated: new Date().toISOString(),
      remoteStandAuditLog: [audit2, audit1, ...(originalData.remoteStandAuditLog || [])],
    };
    fs.writeFileSync(STAND_GATE_FILE, JSON.stringify(serverPayload, null, 2), 'utf-8');

    // 5. Verify C21 & E22 alphabetical position & operational classification
    const idxC20 = updatedServerStands.indexOf('C20');
    const idxC21 = updatedServerStands.indexOf('C21');
    const idxC22 = updatedServerStands.indexOf('C22');
    assert(idxC20 >= 0 && idxC21 === idxC20 + 1 && idxC22 === idxC21 + 1, 'C21 is sorted alphabetically between C20 and C22');

    const idxE20 = updatedServerStands.indexOf('E20');
    const idxE22 = updatedServerStands.indexOf('E22');
    const idxE23 = updatedServerStands.indexOf('E23');
    assert(idxE20 >= 0 && idxE22 === idxE20 + 1 && idxE23 === idxE22 + 1, 'E22 is sorted alphabetically between E20 and E23');

    const resC21 = resolveArrivalMapping('C21');
    const resE22 = resolveArrivalMapping('E22');
    assert(resC21.isRemote === true && resC21.arrivalArea === 'Remote', 'resolveArrivalMapping("C21") resolves as Remote Arrival Stand');
    assert(resE22.isRemote === true && resE22.arrivalArea === 'Remote', 'resolveArrivalMapping("E22") resolves as Remote Arrival Stand');

    // 6. Simulate Application Restart / Browser Refresh / New User Session (Client B)
    const reloadedDisk = JSON.parse(fs.readFileSync(STAND_GATE_FILE, 'utf-8'));
    StandGateStore.applyServerMappings({
      arrivalMappings: reloadedDisk.arrivalMappings,
      remoteArrivalStands: reloadedDisk.remoteArrivalStands,
      remoteDepartureGates: reloadedDisk.remoteDepartureGates,
      remoteStandAuditLog: reloadedDisk.remoteStandAuditLog,
      version: reloadedDisk.version,
    });

    const clientBStands = StandGateStore.getState().remoteArrivalStands;
    assert(clientBStands.includes('C21') && clientBStands.includes('E22'), 'Client B / post-restart reload preserves both C21 and E22');
    assert(
      JSON.stringify(clientBStands) === JSON.stringify(sortRemoteStandsAlphabetically(clientBStands)),
      'Client B loaded list is sorted alphabetically A-Z'
    );

    // 7. Verify stale older-version payload cannot revert C21 / E22
    StandGateStore.applyServerMappings({
      remoteArrivalStands: originalData.remoteArrivalStands,
      version: 1,
    });
    assert(
      StandGateStore.getState().remoteArrivalStands.includes('C21') &&
        StandGateStore.getState().remoteArrivalStands.includes('E22'),
      'Stale lower-version server snapshot is rejected and cannot delete C21 or E22'
    );

    // 8. Verify normalization helper handles case & leading Stand prefix cleanly
    assert(normalizeRemoteStandInput('  stand e22  ') === 'E22', 'normalizeRemoteStandInput strips prefix and uppercases');

    console.log('[Test] ALL REMOTE ARRIVAL STANDS PERSISTENCE & SYNC TESTS PASSED!');
  } finally {
    // Restore original clean file state
    fs.writeFileSync(STAND_GATE_FILE, originalFileRaw, 'utf-8');
  }
}

if (typeof process !== 'undefined' && process.argv[1]?.includes('remoteArrivalStandsSync')) {
  runRemoteArrivalStandsTests().catch((err) => {
    console.error('[Test] FAILED:', err);
    process.exit(1);
  });
}
