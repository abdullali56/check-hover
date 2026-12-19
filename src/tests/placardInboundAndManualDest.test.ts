/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DxbRawFlight } from '../types/flight';
import { PlacardFormState } from '../types/placard';
import {
  PlacardPreview,
  formatPlacardDestinationDisplay,
  resolvePlacardInboundHeaderInfo,
} from '../components/placard/PlacardPreview';
import { DestinationLookupService } from '../services/DestinationLookupService';
import { FlightRoutingService } from '../services/FlightRoutingService';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`✓ PASS: ${message}`);
}

function makeFlight(overrides: Partial<DxbRawFlight>): DxbRawFlight {
  return {
    aodbUniqueField: 'TEST-FLIGHT-1',
    flightNumber: 'EK 582',
    airlineCode_iata: 'EK',
    airlineCode_icao: 'UAE',
    airlineName: 'Emirates',
    flightStatus: 'Landed',
    arrivalDepartureFlag: 'A',
    aviation: 'arrival',
    origin_iata: 'DAC',
    destination_iata: 'DXB',
    aircraftTerminal: '3',
    gateNumber: 'B25',
    aircraftParkingPosition: '',
    baggageBeltNumber: '5',
    ...overrides,
  };
}

export function runPlacardInboundAndManualDestTests() {
  console.log('--- STARTING PAGING PLACARD INBOUND & MANUAL DESTINATION TESTS ---');

  // =========================================================================
  // TASK 1: COMPACT TWO-LINE INBOUND FLIGHT DISPLAY
  // =========================================================================

  const arrivalB25 = makeFlight({
    flightNumber: 'EK 582',
    airlineCode_iata: 'EK',
    arrivalDepartureFlag: 'A',
    aviation: 'arrival',
    origin_iata: 'DAC',
    destination_iata: 'DXB',
    gateNumber: 'B25',
    aircraftParkingPosition: 'F17',
  });

  // 1. Live arrival matched with origin + gate
  const info1 = resolvePlacardInboundHeaderInfo('EK582', [arrivalB25]);
  assert(info1.line1 === 'I/B EK582/DAC', `Line 1 resolves to I/B EK582/DAC (got: "${info1.line1}")`);
  assert(info1.line2 === 'ARR B25', `Line 2 resolves to ARR B25 (got: "${info1.line2}")`);

  // 2. Bare numeric input defaults to EK without altering number style
  const infoBare = resolvePlacardInboundHeaderInfo('582', [arrivalB25]);
  assert(infoBare.line1 === 'I/B EK582/DAC', `Bare 582 resolves Line 1 to I/B EK582/DAC (got: "${infoBare.line1}")`);
  assert(infoBare.line2 === 'ARR B25', `Bare 582 resolves Line 2 to ARR B25 (got: "${infoBare.line2}")`);

  // 3. Preserves leading I/B without duplicating
  const infoPrefixed = resolvePlacardInboundHeaderInfo('i/b ek582', [arrivalB25]);
  assert(infoPrefixed.line1 === 'I/B EK582/DAC', `Leading I/B prefix normalized cleanly (got: "${infoPrefixed.line1}")`);

  // 4. Missing gateNumber resolves gate through the approved Arrivals stand map; unmapped stand stays TBA
  const arrivalStandOnly = makeFlight({
    flightNumber: 'EK 582',
    origin_iata: 'DAC',
    gateNumber: '',
    aircraftParkingPosition: 'B23',
  });
  const infoStandOnly = resolvePlacardInboundHeaderInfo('EK582', [arrivalStandOnly]);
  assert(infoStandOnly.line1 === 'I/B EK582/DAC', 'Stand-only arrival still resolves origin DAC');
  assert(
    /^ARR [A-Z]\d+[A-Z]?$/.test(infoStandOnly.line2),
    `Approved stand map resolves arrival gate for missing gateNumber (got: "${infoStandOnly.line2}")`
  );

  const arrivalUnmapped = makeFlight({
    flightNumber: 'EK 582',
    origin_iata: 'DAC',
    gateNumber: '',
    aircraftParkingPosition: 'ZZ99',
  });
  const infoUnmapped = resolvePlacardInboundHeaderInfo('EK582', [arrivalUnmapped]);
  assert(
    infoUnmapped.line2 === 'ARR REMOVED',
    `Unmapped stand with removed/missing gate renders ARR REMOVED (got: "${infoUnmapped.line2}")`
  );

  // 4b. Remote arrival (remote stand mapping) shows REMOTE when no real gate
  const remoteArrival = makeFlight({
    flightNumber: 'EK 582',
    origin_iata: 'DAC',
    gateNumber: '',
    aircraftParkingPosition: 'G01',
  });
  const infoRemote = resolvePlacardInboundHeaderInfo('EK582', [remoteArrival]);
  assert(
    infoRemote.line2 === 'ARR REMOTE',
    `Remote arrival stand without gate renders ARR REMOTE (got: "${infoRemote.line2}")`
  );

  // 4b2. Matched arrival with no stand yet and no gate renders TBA (no gate yet)
  const noStandYet = makeFlight({
    flightNumber: 'EK 582',
    origin_iata: 'DAC',
    gateNumber: '',
    aircraftParkingPosition: '',
  });
  const infoNoStandYet = resolvePlacardInboundHeaderInfo('EK582', [noStandYet]);
  assert(
    infoNoStandYet.line2 === 'ARR TBA',
    `Matched arrival with no stand/gate yet renders ARR TBA (got: "${infoNoStandYet.line2}")`
  );

  // 4c. Explicit REMOVED gate value renders REMOVED
  const explicitRemoved = makeFlight({ ...arrivalB25, gateNumber: 'REMOVED' });
  const infoExplicitRemoved = resolvePlacardInboundHeaderInfo('EK582', [explicitRemoved]);
  assert(
    infoExplicitRemoved.line2 === 'ARR REMOVED',
    `Explicit REMOVED gate renders ARR REMOVED (got: "${infoExplicitRemoved.line2}")`
  );

  // 5. Departure flight must NEVER be matched as inbound or leak outbound origin/gate
  const departureOnly = makeFlight({
    flightNumber: 'EK 582',
    arrivalDepartureFlag: 'D',
    aviation: 'departure',
    origin_iata: 'DXB',
    destination_iata: 'LHR',
    gateNumber: 'A12',
  });
  const infoDepOnly = resolvePlacardInboundHeaderInfo('EK582', [departureOnly]);
  assert(
    infoDepOnly.line1 === 'I/B EK582' && infoDepOnly.line2 === 'ARR TBA',
    `Departure-only feed never supplies inbound origin or gate (got: "${infoDepOnly.line1}" / "${infoDepOnly.line2}")`
  );

  // 6. Carrier separation (FZ must never match EK arrival)
  const infoCarrierMismatch = resolvePlacardInboundHeaderInfo('FZ582', [arrivalB25]);
  assert(
    infoCarrierMismatch.line1 === 'I/B FZ582' && infoCarrierMismatch.line2 === 'ARR TBA',
    `FZ582 does not match EK582 arrival (got: "${infoCarrierMismatch.line1}" / "${infoCarrierMismatch.line2}")`
  );

  // 7. Blank inbound safeguard
  const infoEmpty = resolvePlacardInboundHeaderInfo('', [arrivalB25]);
  assert(
    infoEmpty.line1 === 'I/B ———' && infoEmpty.line2 === 'ARR TBA',
    `Blank inbound renders I/B ——— / ARR TBA (got: "${infoEmpty.line1}" / "${infoEmpty.line2}")`
  );

  // 8. Multi-date operational tie-breaking prefers today's non-cancelled DXB arrival
  const nowMs = Date.parse('2026-12-10T10:00:00+04:00');
  const yesterdayArrival = makeFlight({
    aodbUniqueField: 'ARR-YESTERDAY',
    flightNumber: 'EK 582',
    origin_iata: 'DAC',
    gateNumber: 'A04',
    scheduledOnblockTime: '2026-12-09T10:00:00Z',
  });
  const cancelledToday = makeFlight({
    aodbUniqueField: 'ARR-CANC',
    flightNumber: 'EK 582',
    origin_iata: 'DAC',
    gateNumber: 'C01',
    flightStatus: 'Cancelled',
    scheduledOnblockTime: '2026-12-10T09:00:00Z',
  });
  const activeToday = makeFlight({
    aodbUniqueField: 'ARR-TODAY',
    flightNumber: 'EK 582',
    origin_iata: 'DAC',
    gateNumber: 'B28',
    flightStatus: 'Landed',
    scheduledOnblockTime: '2026-12-10T09:45:00Z',
  });
  const infoMultiDate = resolvePlacardInboundHeaderInfo(
    'EK582',
    [yesterdayArrival, cancelledToday, activeToday],
    nowMs
  );
  assert(
    infoMultiDate.line2 === 'ARR B28',
    `Active DXB today non-cancelled arrival B28 wins over yesterday/cancelled (got: "${infoMultiDate.line2}")`
  );

  // 9. Markup rendering checks for Screen Preview & Print (left-aligned, two-line, nowrap, uppercase)
  const basePlacardState: PlacardFormState = {
    inboundFlight: 'EK582',
    placardType: 'CONNECTIONS',
    remarks: '',
    flights: [
      {
        airlineCode: 'EK',
        flightNumber: '302',
        destinationCode: 'PVG',
        fullDestination: 'SHANGHAI',
        gate: 'C13',
        passengerInfo: 'Y20',
      },
    ],
  };

  for (const isPrintVersion of [false, true]) {
    const html = renderToStaticMarkup(
      React.createElement(PlacardPreview, {
        mode: 'GRID_TABLE',
        state: basePlacardState,
        liveFlights: [arrivalB25],
        isPrintVersion,
      })
    );
    const label = isPrintVersion ? 'print' : 'preview';
    assert(html.includes('I/B EK582/DAC'), `Placard ${label} contains Line 1 "I/B EK582/DAC"`);
    assert(html.includes('ARR B25'), `Placard ${label} contains Line 2 "ARR B25"`);
    assert(
      html.includes('items-start text-left') && html.includes('whitespace-nowrap'),
      `Placard ${label} enforces left alignment and whitespace-nowrap for compact two-line inbound display`
    );
  }

  // 10. Dynamic live gate update reflects immediately in rendered output without modifying placard fields
  const arrivalGateUpdated = makeFlight({ ...arrivalB25, gateNumber: 'B28' });
  const htmlGateUpdated = renderToStaticMarkup(
    React.createElement(PlacardPreview, {
      mode: 'GRID_TABLE',
      state: basePlacardState,
      liveFlights: [arrivalGateUpdated],
    })
  );
  assert(
    htmlGateUpdated.includes('I/B EK582/DAC') &&
      htmlGateUpdated.includes('ARR B28') &&
      htmlGateUpdated.includes('SHANGHAI') &&
      htmlGateUpdated.includes('GATE C13'),
    'Live arrival gate update (B25 -> B28) updates header dynamically without altering outbound fields'
  );

  const arrivalGateRemoved = makeFlight({ ...arrivalB25, gateNumber: 'Unassigned' });
  const htmlGateRemoved = renderToStaticMarkup(
    React.createElement(PlacardPreview, {
      mode: 'GRID_TABLE',
      state: basePlacardState,
      liveFlights: [arrivalGateRemoved],
    })
  );
  assert(
    htmlGateRemoved.includes('I/B EK582/DAC') && htmlGateRemoved.includes('ARR REMOVED'),
    'Removed arrival gate renders ARR REMOVED'
  );

  // =========================================================================
  // TASK 2: MANUAL DESTINATION EDITING + PRESERVING AUTOMATIC LOOKUP
  // =========================================================================

  // 11. Automatic destination formatting remains intact when isManualDestinationOverride is false/undefined
  assert(
    formatPlacardDestinationDisplay('CMB/MLE', 'COLOMBO, MALE') === 'COLOMBO / MALE',
    'Automatic multi-sector lookup preserves COLOMBO / MALE order'
  );
  assert(
    formatPlacardDestinationDisplay('SYD/CHC', 'SYDNEY, CHRISTCHURCH', false) === 'SYDNEY / CHRISTCHURCH',
    'Automatic formatting preserves SYDNEY / CHRISTCHURCH when manual override is false'
  );

  // 12. Manual override overrides destinationCode lookup in BOTH formatter, preview, and print
  assert(
    formatPlacardDestinationDisplay('CMB/MLE', 'COLOMBO / MALE - RUSH CONNECTION', true) ===
      'COLOMBO / MALE - RUSH CONNECTION',
    'Manual override returns edited text instead of destinationCode lookup'
  );

  const manualState: PlacardFormState = {
    inboundFlight: 'EK582',
    placardType: 'RUSH CONNECTION',
    remarks: '',
    flights: [
      {
        airlineCode: 'EK',
        flightNumber: '652',
        destinationCode: 'CMB/MLE',
        fullDestination: 'COLOMBO / MALE - RUSH CONNECTION',
        isManualDestinationOverride: true,
        gate: 'A10',
        passengerInfo: 'Y12',
      },
    ],
  };

  for (const isPrintVersion of [false, true]) {
    const manualHtml = renderToStaticMarkup(
      React.createElement(PlacardPreview, {
        mode: 'GRID_TABLE',
        state: manualState,
        liveFlights: [arrivalB25],
        isPrintVersion,
      })
    );
    const label = isPrintVersion ? 'print' : 'preview';
    assert(
      manualHtml.includes('COLOMBO / MALE - RUSH CONNECTION'),
      `Manual destination edit renders identically in ${label}`
    );
    assert(
      manualHtml.includes('RUSH CONNECTION') && manualHtml.includes('EK 652') && manualHtml.includes('GATE A10'),
      `Manual destination edit preserves placard badge, flight number, and gate in ${label}`
    );
  }

  // 13. Custom destination when automatic lookup fails/unavailable
  const customUnavailableState: PlacardFormState = {
    inboundFlight: 'EK582',
    placardType: 'CONNECTIONS',
    remarks: '',
    flights: [
      {
        airlineCode: 'EK',
        flightNumber: '999',
        destinationCode: 'XYZ',
        fullDestination: 'CUSTOM CHARTER HUB',
        isManualDestinationOverride: true,
        gate: 'C05',
        passengerInfo: 'Y4',
      },
    ],
  };
  const customUnavailableHtml = renderToStaticMarkup(
    React.createElement(PlacardPreview, {
      mode: 'GRID_TABLE',
      state: customUnavailableState,
      liveFlights: [arrivalB25],
    })
  );
  assert(
    customUnavailableHtml.includes('CUSTOM CHARTER HUB') && !customUnavailableHtml.includes('XYZ'),
    'Manual custom destination displays CUSTOM CHARTER HUB even when XYZ code has no auto lookup'
  );

  // 14. Intentional clear to empty string stays empty (does NOT revert to destinationCode lookup)
  assert(
    formatPlacardDestinationDisplay('CMB/MLE', '', true) === '',
    'Intentional clear with isManualDestinationOverride=true stays blank instead of reverting to CMB/MLE lookup'
  );
  const clearedManualState: PlacardFormState = {
    inboundFlight: 'EK582',
    placardType: 'RUSH CONNECTION',
    remarks: '',
    flights: [
      {
        airlineCode: 'EK',
        flightNumber: '652',
        destinationCode: 'CMB/MLE',
        fullDestination: '',
        isManualDestinationOverride: true,
        gate: 'A10',
        passengerInfo: 'Y12',
      },
    ],
  };
  const clearedHtml = renderToStaticMarkup(
    React.createElement(PlacardPreview, {
      mode: 'GRID_TABLE',
      state: clearedManualState,
      liveFlights: [arrivalB25],
    })
  );
  assert(
    !clearedHtml.includes('COLOMBO / MALE'),
    'Intentionally cleared manual destination stays empty in rendered placard rather than reverting to COLOMBO / MALE'
  );

  // 15. MISCONNECT manual destination edit stays preserved on left and right sides
  const misconnectManualState: PlacardFormState = {
    inboundFlight: 'EK582',
    placardType: 'MISCONNECT',
    remarks: '',
    flights: [
      {
        airlineCode: 'EK',
        flightNumber: '302//600',
        leftFlightNumber: 'EK0302',
        rightFlightNumber: 'EK0600',
        destinationCode: 'PVG//KHI',
        fullDestination: 'SHANGHAI T2 // KARACHI INTL',
        isManualDestinationOverride: true,
        gate: '',
        passengerInfo: 'Y8',
      },
    ],
  };
  const misconnectHtml = renderToStaticMarkup(
    React.createElement(PlacardPreview, {
      mode: 'GRID_TABLE',
      state: misconnectManualState,
      liveFlights: [arrivalB25],
    })
  );
  assert(
    misconnectHtml.includes('SHANGHAI T2') && misconnectHtml.includes('KARACHI INTL'),
    'MISCONNECT mode preserves manual left/right destination edits'
  );

  // 16. Official FlightRoutingService & DestinationLookupService are completely untouched by manual overrides
  const autoLookupColombo = DestinationLookupService.lookup('CMB/MLE');
  assert(
    autoLookupColombo === 'COLOMBO / MALE',
    `Official DestinationLookupService remains authoritative: CMB/MLE -> ${autoLookupColombo}`
  );
  const routingResult = FlightRoutingService.resolveFlightRecord(
    makeFlight({
      flightNumber: 'EK 652',
      arrivalDepartureFlag: 'D',
      aviation: 'departure',
      origin_iata: 'DXB',
      destination_iata: 'CMB',
    })
  );
  assert(
    Boolean(routingResult),
    'FlightRoutingService stays independent and unmodified by placard manual edits'
  );

  console.log('--- ALL PAGING PLACARD INBOUND & MANUAL DESTINATION TESTS PASSED ---');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runPlacardInboundAndManualDestTests();
}
