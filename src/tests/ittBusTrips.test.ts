import assert from 'node:assert';
import { formatTripId, parseTripCounter, tripHaystack, filterTrips, journeyDurationMinutes, formatDuration, gstDateFromIso, gstHmFromIso } from '../utils/ittBusTrips';
import type { IttBusTrip } from '../utils/ittBusTrips';

let passed = 0, failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log('  PASS  ' + name); }
  else { failed++; console.error('  FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

// formatTripId
check('ITT-001', formatTripId(1) === 'ITT-001');
check('ITT-999', formatTripId(999) === 'ITT-999');
check('ITT-1000', formatTripId(1000) === 'ITT-1000');
check('ITT-1001', formatTripId(1001) === 'ITT-1001');

// parseTripCounter
check('parse 001', parseTripCounter('ITT-001') === 1);
check('parse 1000', parseTripCounter('ITT-1000') === 1000);
check('parse invalid', parseTripCounter('foo') === 0);

// journey duration across midnight
const mins = journeyDurationMinutes('2026-12-17T23:50:00.000Z', '2026-12-18T00:10:00.000Z');
check('midnight duration 20', mins === 20);
check('formatDuration', formatDuration(20) === '20m');
check('formatDuration 60', formatDuration(60) === '1h');

// search
const t: IttBusTrip = {
  internalId: 'x', tripId: 'ITT-007', busNumber: '12', fromArea: 'A', toArea: 'C', route: 'Alpha -> Charlie',
  operationalDate: '2026-12-17', inboundFlight: 'EK123', outboundFlight: 'EK456', destination: 'LHR', gate: 'A12',
  passengerCount: 42, linkedConnectionIds: ['conn-1'], dispatchPaxSnapshot: 42, releaseTimestamp: '2026-12-17T10:00:00Z',
  arrivalTimestamp: '', releasedBy: 'Alice', receivedBy: '', status: 'In Transit', migrationReviewStatus: 'OK',
  createdAt: '2026-12-17T10:00:00Z', updatedAt: '2026-12-17T10:00:00Z', recordVersion: 1, auditEvents: [],
};
const h = tripHaystack(t);
check('haystack includes tripId', h.includes('itt-007'));
check('haystack includes bus', h.includes('12'));
check('haystack includes flight', h.includes('ek123'));
check('haystack includes conn', h.includes('conn-1'));
check('haystack includes pax', h.includes('42'));

const res = filterTrips([t], 'all', 'ek123');
check('search returns 1', res.length === 1);
const res2 = filterTrips([t], 'all', 'NONEXISTENT');
check('search returns 0', res2.length === 0);
const caseRes = filterTrips([t], 'all', 'EK123'.toLowerCase());
check('case-insensitive', caseRes.length === 1);

// filter in transit
const arrived = { ...t, tripId: 'ITT-008', status: 'Arrived' as const, arrivalTimestamp: '2026-12-17T11:00:00Z' };
const inTransitOnly = filterTrips([t, arrived], 'intransit', '');
check('intransit filter', inTransitOnly.length === 1 && inTransitOnly[0].tripId === 'ITT-007');

// newest first
const older = { ...t, tripId: 'ITT-006', releaseTimestamp: '2026-12-16T10:00:00Z' };
const sorted = filterTrips([older, t], 'all', '');
check('newest first', sorted[0].tripId === 'ITT-007');

// reset search behavior (filter with empty query returns all)
const all = filterTrips([t, arrived], 'all', '');
check('empty query returns all', all.length === 2);

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);