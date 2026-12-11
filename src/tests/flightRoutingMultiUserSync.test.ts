/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { FlightRoutingService, FlightRouting } from '../services/FlightRoutingService';
import { DestinationLookupService } from '../services/DestinationLookupService';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROUTING_FILE = path.resolve(__dirname, '../data/flight-routings.json');

export function runMultiUserSyncTests() {
  console.log('[Test] Running Production Multi-User Synchronization & Persistence Acceptance Tests...');

  // 1. Verify shared persistent storage file exists and is valid JSON outside of dist
  assert(fs.existsSync(ROUTING_FILE), 'Production routing persistence file src/data/flight-routings.json exists');
  const fileRaw = fs.readFileSync(ROUTING_FILE, 'utf-8');
  const fileData = JSON.parse(fileRaw);
  assert(fileData.routingSchemaVersion === 'schema-v3', 'Persisted schema version is schema-v3');
  assert(Array.isArray(fileData.routings), 'Persisted data contains routings array');
  assert(fileData.routings.length > 0, 'Persisted routings array is not empty');

  // Verify EK652 and EK0414 are in the persistent file
  const ek652Persisted = fileData.routings.find((r: any) => r.canonicalFlightKey === 'EK0652');
  assert(Boolean(ek652Persisted), 'EK0652 is present in shared persistence file');
  assert(ek652Persisted.canonicalRouting === 'CMB/MLE', 'EK0652 has canonical routing CMB/MLE');
  assert(ek652Persisted.destinationSectors[0] === 'CMB', 'EK0652 sector 0 is CMB');
  assert(ek652Persisted.destinationSectors[1] === 'MLE', 'EK0652 sector 1 is MLE');

  const ek0414Persisted = fileData.routings.find((r: any) => r.canonicalFlightKey === 'EK0414');
  assert(Boolean(ek0414Persisted), 'EK0414 is present in shared persistence file');
  assert(ek0414Persisted.canonicalRouting === 'SYD/CHC', 'EK0414 has canonical routing SYD/CHC');
  assert(ek0414Persisted.destinationSectors[0] === 'SYD', 'EK0414 sector 0 is SYD');
  assert(ek0414Persisted.destinationSectors[1] === 'CHC', 'EK0414 sector 1 is CHC');
  assert(ek0414Persisted.active === true, 'EK0414 is active in shared persistence file');

  // 2. Client A and Client B Simulation (Isolated multi-user context)
  console.log('[Test] Simulating Client A (Editor) and Client B (Observer)...');

  try {
    // Initial state synchronization
    FlightRoutingService.applySnapshot({
      routingVersion: fileData.routingDataVersion || 'data-v1',
      routingSchemaVersion: fileData.routingSchemaVersion,
      routings: fileData.routings,
      sourcePriority: fileData.sourcePriority,
    });

    const clientBInitialVersion = FlightRoutingService.getRoutingDataVersion();
    console.log(`  Initial Client B Version: ${clientBInitialVersion}`);

    // Client A edits EK652 (e.g. notes or adds a verified test routing)
    const clientAUpdatedRecord: FlightRouting = {
      ...ek652Persisted,
      notes: 'AOCC Live Operational Update for Sector 2',
      updatedAt: new Date().toISOString(),
      updatedBy: 'AOCC Controller (Client A)',
      version: (ek652Persisted.version || 1) + 1,
    };

    const newServerVersion = `data-v${Date.now()}`;

    // Server commits update to shared persistence
    const updatedRoutingsList = fileData.routings.map((r: any) =>
      r.id === clientAUpdatedRecord.id ? clientAUpdatedRecord : r
    );
    const updatedServerPayload = {
      ...fileData,
      routingDataVersion: newServerVersion,
      updatedAt: new Date().toISOString(),
      routings: updatedRoutingsList,
    };
    fs.writeFileSync(ROUTING_FILE, JSON.stringify(updatedServerPayload, null, 2), 'utf-8');
    assert(fs.existsSync(ROUTING_FILE), 'Server committed change to src/data/flight-routings.json');

    // Server broadcasts event to Client B via WebSocket
    const broadcastEvent = {
      eventId: `evt-sync-${Date.now()}`,
      eventType: 'routing:updated' as const,
      canonicalFlightKey: 'EK0652',
      affectedCanonicalFlightKeys: ['EK0652'],
      routingVersion: newServerVersion,
      routingSchemaVersion: 'schema-v3',
      updatedAt: new Date().toISOString(),
      updatedRecord: clientAUpdatedRecord,
      sourceClientId: 'client-a-id',
    };

    // Client B receives WebSocket event WITHOUT pressing Ctrl+R
    FlightRoutingService.handleRoutingWebSocketEvent(broadcastEvent);

    // Client B verification
    const clientBNewVersion = FlightRoutingService.getRoutingDataVersion();
    assert(clientBNewVersion === newServerVersion, 'Client B routingDataVersion updated to server version without reload');

    const clientBResolvedEK652 = FlightRoutingService.resolveRouting('EK652');
    assert(clientBResolvedEK652.canonicalRouting === 'CMB/MLE', 'Client B resolves CMB/MLE');
    assert(clientBResolvedEK652.destinationSectors[0] === 'CMB', 'Client B sector 0 is CMB');
    assert(clientBResolvedEK652.destinationSectors[1] === 'MLE', 'Client B sector 1 is MLE');
    assert(clientBResolvedEK652.routingDataVersion === newServerVersion, 'Client B resolution reflects new server version');

    // 3. Client B Reopen / Restart Simulation (Persistence Survival)
    console.log('[Test] Simulating Client B browser restart & reading from shared store...');
    const diskReloadData = JSON.parse(fs.readFileSync(ROUTING_FILE, 'utf-8'));
    FlightRoutingService.applySnapshot({
      routingVersion: diskReloadData.routingDataVersion,
      routingSchemaVersion: diskReloadData.routingSchemaVersion,
      routings: diskReloadData.routings,
      sourcePriority: diskReloadData.sourcePriority,
    });

    assert(
      FlightRoutingService.getRoutingDataVersion() === newServerVersion,
      'Client B restart retrieves authoritative server routing version'
    );
    const reloadedEK652 = FlightRoutingService.resolveRouting('EK652');
    assert(reloadedEK652.canonicalRouting === 'CMB/MLE', 'Restart preserves CMB/MLE routing');

    // 4. Version Restoration Simulation
    console.log('[Test] Simulating Version Restoration...');
    const restoredRecord: FlightRouting = {
      ...clientAUpdatedRecord,
      notes: 'Authoritative multi-sector configuration for EK652 (Colombo / Male).',
      version: clientAUpdatedRecord.version + 1,
      updatedAt: new Date().toISOString(),
      updatedBy: 'AOCC Supervisor (Restore)',
    };
    const restoredServerVersion = `data-v${Date.now() + 1}`;
    const restoredPayload = {
      ...fileData,
      routingDataVersion: restoredServerVersion,
      updatedAt: new Date().toISOString(),
      routings: fileData.routings.map((r: any) =>
        r.id === restoredRecord.id ? restoredRecord : r
      ),
    };
    fs.writeFileSync(ROUTING_FILE, JSON.stringify(restoredPayload, null, 2), 'utf-8');

    // Broadcast restoration to all clients
    FlightRoutingService.handleRoutingWebSocketEvent({
      eventId: `evt-restore-${Date.now()}`,
      eventType: 'routing:restored',
      canonicalFlightKey: 'EK0652',
      affectedCanonicalFlightKeys: ['EK0652'],
      routingVersion: restoredServerVersion,
      routingSchemaVersion: 'schema-v3',
      updatedAt: new Date().toISOString(),
      updatedRecord: restoredRecord,
    });

    assert(
      FlightRoutingService.getRoutingDataVersion() === restoredServerVersion,
      'Client B routingDataVersion updated after restore'
    );

    // 5. Integration Consistency check across components
    console.log('[Test] Verifying cross-component consistency...');
    const placardDest = DestinationLookupService.lookupFlight('EK652', 0);
    assert(placardDest.code === 'CMB/MLE', 'Placard / Lookup code is CMB/MLE');
    assert(placardDest.name.includes('COLOMBO'), 'Placard / Lookup name includes COLOMBO');
    assert(placardDest.name.includes('MALE'), 'Placard / Lookup name includes MALE');

    const placardDest414 = DestinationLookupService.lookupFlight('EK414', 0);
    assert(placardDest414.code === 'SYD/CHC', 'Placard / Lookup code for EK414 is SYD/CHC');
    assert(placardDest414.name === 'SYDNEY, CHRISTCHURCH', 'Placard / Lookup name for EK414 is SYDNEY, CHRISTCHURCH');

    console.log('[Test] ALL PRODUCTION MULTI-USER SYNCHRONIZATION TESTS PASSED SUCCESSFULLY!');
  } finally {
    fs.writeFileSync(ROUTING_FILE, fileRaw, 'utf-8');
  }
}

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`  ✓ ${message}`);
}

if (typeof process !== 'undefined' && process.argv[1]?.includes('flightRoutingMultiUserSync')) {
  runMultiUserSyncTests();
}
