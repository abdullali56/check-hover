/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  getFlightOperationalKey,
  getFlightOperationalNote,
  saveFlightOperationalNote,
  deleteFlightOperationalNote,
} from '../utils/flightNotesStore';
import { DxbRawFlight } from '../types/flight';

function runFlightNotesTests() {
  console.log('=== [START] FLIGHT OPERATIONAL NOTES UNIT TESTS ===');

  let passed = 0;
  let failed = 0;

  const assert = (desc: string, condition: boolean) => {
    if (condition) {
      console.log(`  ✓ PASS: ${desc}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${desc}`);
      failed++;
    }
  };

  const sampleFlight: DxbRawFlight = {
    flightNumber: 'EK0804',
    airlineCode_iata: 'EK',
    arrivalDepartureFlag: 'A',
    scheduledOnblockTime: '2026-11-18 21:15',
    airlineName: 'Emirates',
    origin_iata: 'JED',
    destination_iata: 'DXB',
    aodbUniqueField: 'AODB-EK804-ARR-20261118',
  };

  // Test 1: Key generation using aodbUniqueField
  const key = getFlightOperationalKey(sampleFlight);
  assert('Test 1: Key matches AODB unique field', key === 'AODB-EK804-ARR-20261118');

  // Test 2: Save operational note
  const saved = saveFlightOperationalNote(sampleFlight, 'Gate change requested due to A380 tow bar maintenance');
  assert('Test 2: Note text correctly saved', saved.noteText === 'Gate change requested due to A380 tow bar maintenance');
  assert('Test 2: Flight key matches', saved.flightKey === 'AODB-EK804-ARR-20261118');
  assert('Test 2: Shift is populated', saved.shift === 'MORNING' || saved.shift === 'NIGHT');

  // Test 3: Read back operational note
  const retrieved = getFlightOperationalNote(sampleFlight);
  assert('Test 3: Retrieved note matches saved text', retrieved?.noteText === 'Gate change requested due to A380 tow bar maintenance');
  assert('Test 3: Updated time string exists', Boolean(retrieved?.updatedAtGst));

  // Test 4: Update operational note
  saveFlightOperationalNote(sampleFlight, 'Coordinated with AOCC: Marshaller confirmed stand A12');
  const updated = getFlightOperationalNote(sampleFlight);
  assert('Test 4: Note text updated', updated?.noteText === 'Coordinated with AOCC: Marshaller confirmed stand A12');

  // Test 5: Delete operational note
  deleteFlightOperationalNote(sampleFlight);
  const afterDelete = getFlightOperationalNote(sampleFlight);
  assert('Test 5: Note successfully cleared/deleted', afterDelete === null);

  // Test 6: Fallback flight without aodbUniqueField
  const bareFlight: DxbRawFlight = {
    flightNumber: 'FZ 1227',
    airlineCode_iata: 'FZ',
    airlineName: 'flydubai',
    arrivalDepartureFlag: 'D',
    scheduledoffblockTime: '2026-11-18 03:15',
    aodbUniqueField: '',
  };
  const bareKey = getFlightOperationalKey(bareFlight);
  assert('Test 6: Fallback key generated from flightNumber and schedule', bareKey.includes('FZ1227') && bareKey.includes('D'));

  saveFlightOperationalNote(bareFlight, 'Rush luggage on board');
  const bareRetrieved = getFlightOperationalNote(bareFlight);
  assert('Test 6: Bare flight note persists and retrieves cleanly', bareRetrieved?.noteText === 'Rush luggage on board');

  deleteFlightOperationalNote(bareFlight);

  console.log(`=== [END] FLIGHT NOTES TESTS: ${passed} PASSED, ${failed} FAILED ===`);
  if (failed > 0) {
    throw new Error(`${failed} flight notes tests failed!`);
  }
}

runFlightNotesTests();
