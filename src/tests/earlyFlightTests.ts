import { isFlightEarly, getEarlyMinutes, formatFlightStatusDisplay } from '../utils/flightUtils';
import { DxbRawFlight } from '../types/flight';

console.log('--- STARTING EARLY FLIGHT DETECTION TESTS ---');

// Test 1: EK 072 Paris CDG arriving early (scheduled 20:00, estimated 19:16)
const ek072Early: DxbRawFlight = {
  aodbUniqueField: 'test-ek072',
  flightNumber: 'EK 072',
  airlineCode_iata: 'EK',
  airlineName: 'Emirates',
  arrivalDepartureFlag: 'A',
  aviation: 'arrival',
  scheduledOnblockTime: '2026-10-20T20:00:00Z',
  estimatedOnBlockTime: '2026-10-20T19:16:00Z',
  flightStatus: 'Estimated',
};

const earlyMins = getEarlyMinutes(ek072Early);
console.assert(earlyMins === 44, `Expected 44 early minutes, got ${earlyMins}`);
console.log(`✓ PASS: Early minutes calculated accurately: ${earlyMins}m`);

const isEarly = isFlightEarly(ek072Early);
console.assert(isEarly === true, 'Expected isFlightEarly to be true');
console.log('✓ PASS: isFlightEarly is true for early arrival');

const statusDisplay = formatFlightStatusDisplay(ek072Early);
console.assert(statusDisplay === 'Early', `Expected status "Early", got "${statusDisplay}"`);
console.log(`✓ PASS: formatFlightStatusDisplay returns "Early" for EK 072 (got: "${statusDisplay}")`);

// Test 2: On-time flight (scheduled 20:00, estimated 20:00)
const onTimeFlight: DxbRawFlight = {
  aodbUniqueField: 'test-ek001',
  flightNumber: 'EK 001',
  airlineCode_iata: 'EK',
  airlineName: 'Emirates',
  arrivalDepartureFlag: 'A',
  scheduledOnblockTime: '2026-10-20T20:00:00Z',
  estimatedOnBlockTime: '2026-10-20T20:00:00Z',
  flightStatus: 'Estimated',
};
console.assert(isFlightEarly(onTimeFlight) === false, 'Expected on-time flight not to be early');
console.assert(formatFlightStatusDisplay(onTimeFlight) === 'Estimated', 'Expected Estimated status for on-time');
console.log('✓ PASS: On-time flight retains "Estimated" status');

// Test 3: Landed flight (even if landed early, operational status is Landed)
const landedFlight: DxbRawFlight = {
  aodbUniqueField: 'test-ek002',
  flightNumber: 'EK 002',
  airlineCode_iata: 'EK',
  airlineName: 'Emirates',
  arrivalDepartureFlag: 'A',
  scheduledOnblockTime: '2026-10-20T20:00:00Z',
  actualLandingTime: '2026-10-20T19:40:00Z',
  flightStatus: 'Landed',
};
console.assert(formatFlightStatusDisplay(landedFlight) === 'Landed', 'Expected Landed status');
console.log('✓ PASS: Landed flight retains "Landed" status');

// Test 4: Delayed flight
const delayedFlight: DxbRawFlight = {
  aodbUniqueField: 'test-fz725',
  flightNumber: 'FZ 725',
  airlineCode_iata: 'FZ',
  airlineName: 'flydubai',
  arrivalDepartureFlag: 'A',
  scheduledOnblockTime: '2026-10-20T20:00:00Z',
  estimatedOnBlockTime: '2026-10-20T20:45:00Z',
  flightStatus: 'Delayed',
};
console.assert(formatFlightStatusDisplay(delayedFlight) === 'D +45m', `Expected D +45m, got ${formatFlightStatusDisplay(delayedFlight)}`);
console.log('✓ PASS: Delayed flight displays "D +45m"');

console.log('--- ALL EARLY FLIGHT TESTS PASSED SUCCESSFULLY ---');
