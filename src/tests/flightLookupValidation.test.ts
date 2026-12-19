/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FlightNormalizationLookupService } from '../services/FlightNormalizationLookupService';
import { DestinationLookupService } from '../services/DestinationLookupService';
import { FlightRoutingService } from '../services/FlightRoutingService';
import { parseExcelFlightData } from '../components/placard/forms/PlacardGridTableForm';
import { formatPlacardDestinationDisplay } from '../components/placard/PlacardPreview';
import { DxbRawFlight } from '../types/flight';

export function runFlightLookupValidationTests() {
  console.log('=== [START] CENTRALIZED FLIGHT NORMALIZATION & LOOKUP VALIDATION TESTS ===');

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

  // =========================================================================
  // 1. ALL VALID EXAMPLES & CANONICALIZATION FROM SPECIFICATION
  // =========================================================================
  const validCases: Array<{ input: string; expectedCanonical: string }> = [
    { input: 'EK1', expectedCanonical: 'EK0001' },
    { input: 'EK7', expectedCanonical: 'EK0007' },
    { input: 'EK12', expectedCanonical: 'EK0012' },
    { input: 'EK71', expectedCanonical: 'EK0071' },
    { input: 'EK652', expectedCanonical: 'EK0652' },
    { input: 'EK1111', expectedCanonical: 'EK1111' },
    { input: 'FZ3', expectedCanonical: 'FZ0003' },
    { input: 'FZ33', expectedCanonical: 'FZ0033' },
    { input: 'FZ550', expectedCanonical: 'FZ0550' },
    { input: 'FZ1335', expectedCanonical: 'FZ1335' },
    { input: 'WY611', expectedCanonical: 'WY611' },
    { input: 'AI996', expectedCanonical: 'AI996' },
    { input: 'GF500', expectedCanonical: 'GF500' },
    { input: 'RQ901', expectedCanonical: 'RQ901' },
    { input: 'QR1000', expectedCanonical: 'QR1000' },
    { input: 'BA107', expectedCanonical: 'BA107' },
    { input: 'LH630', expectedCanonical: 'LH630' },
    { input: 'SV551', expectedCanonical: 'SV551' },
    { input: '6E123', expectedCanonical: '6E123' },
    { input: ' ek717 ', expectedCanonical: 'EK0717' },
    { input: ' wy611 ', expectedCanonical: 'WY611' },
  ];

  for (const { input, expectedCanonical } of validCases) {
    const res = FlightNormalizationLookupService.validateFlightInput(input);
    assert(
      `Valid input "${input}" validates with status 'valid' and canonicalKey "${expectedCanonical}"`,
      res.status === 'valid' && res.canonicalFlightKey === expectedCanonical
    );
  }

  // =========================================================================
  // 2. ALL INVALID EXAMPLES FROM SPECIFICATION
  // =========================================================================
  const invalidCases: Array<{ input: string; expectedReason: string }> = [
    { input: 'EK', expectedReason: 'incomplete (missing flight digits)' },
    { input: 'EK12345', expectedReason: 'more than 4 digits' },
    { input: 'EK1111111111', expectedReason: 'more than 4 digits (10 digits)' },
    { input: 'EK12234568', expectedReason: 'more than 4 digits pasted value' },
    { input: 'EK12A', expectedReason: 'letters after digits' },
    { input: 'EK652ABC', expectedReason: 'letters after digits' },
    { input: 'EK-652', expectedReason: 'hyphen symbol' },
    { input: 'EK/652', expectedReason: 'slash symbol' },
    { input: 'WY61ABC', expectedReason: 'letters after digits' },
    { input: 'WY611ABC', expectedReason: 'letters after digits' },
    { input: 'ABC611', expectedReason: '3-letter airline designator in 2-char field' },
    { input: 'E611', expectedReason: '1-letter airline code' },
    { input: '1234', expectedReason: 'purely numeric with no airline designator' },
    { input: 'EK 652', expectedReason: 'internal whitespace' },
  ];

  for (const { input, expectedReason } of invalidCases) {
    const res = FlightNormalizationLookupService.validateFlightInput(input);
    assert(
      `Invalid input "${input}" (${expectedReason}) is rejected (status !== 'valid')`,
      res.status !== 'valid' && res.canonicalFlightKey === null
    );
  }

  // =========================================================================
  // 3. PROGRESSIVE KEYSTROKE TYPING SEQUENCES & 5TH DIGIT ENFORCEMENT
  // =========================================================================
  const progressiveSequences: Array<{ steps: string[]; blockedStep: string }> = [
    { steps: ['E', 'EK', 'EK7', 'EK71', 'EK712', 'EK7123'], blockedStep: 'EK71234' },
    { steps: ['F', 'FZ', 'FZ3', 'FZ33', 'FZ133', 'FZ1335'], blockedStep: 'FZ13359' },
    { steps: ['W', 'WY', 'WY6', 'WY61', 'WY611', 'WY6110'], blockedStep: 'WY61101' },
    { steps: ['6', '6E', '6E1', '6E12', '6E123', '6E1234'], blockedStep: '6E12345' },
  ];

  for (const seq of progressiveSequences) {
    let cur = '';
    for (let i = 0; i < seq.steps.length; i++) {
      const target = seq.steps[i];
      const stepRes = FlightNormalizationLookupService.sanitizeFlightKeystroke(target, cur);
      const vRes = FlightNormalizationLookupService.validateFlightInput(stepRes.value);
      const expectedStatus = i < 2 ? 'incomplete' : 'valid';
      assert(
        `Progressive typing "${target}" is accepted with status '${expectedStatus}'`,
        stepRes.accepted && stepRes.value === target && vRes.status === expectedStatus
      );
      cur = stepRes.value;
    }

    const blockedRes = FlightNormalizationLookupService.sanitizeFlightKeystroke(seq.blockedStep, cur);
    assert(
      `5th digit attempt "${seq.blockedStep}" is BLOCKED, keeps "${cur}", emits error`,
      !blockedRes.accepted &&
      blockedRes.value === cur &&
      blockedRes.error === 'Maximum 4 flight-number digits allowed.'
    );
  }

  // Bare EK flight numbers are accepted in the input and normalized to EK + 4 digits.
  const bare653Steps = ['6', '65', '653'];
  let bare653 = '';
  for (const target of bare653Steps) {
    const stepRes = FlightNormalizationLookupService.sanitizeFlightKeystroke(target, bare653);
    assert(`Bare EK typing "${target}" is accepted`, stepRes.accepted && stepRes.value === target);
    bare653 = stepRes.value;
  }
  const bare653Normalized = FlightNormalizationLookupService.normalizeAndValidateFlight(bare653, {
    defaultAirline: 'EK',
    allowBareDigits: true,
  });
  assert(
    'Bare EK "653" normalizes to EK0653',
    bare653Normalized.isValid && bare653Normalized.canonicalFlightKey === 'EK0653'
  );
  const bare653Blocked = FlightNormalizationLookupService.sanitizeFlightKeystroke('65312', bare653);
  assert(
    'Bare EK fifth digit attempt "65312" is BLOCKED',
    !bare653Blocked.accepted &&
    bare653Blocked.value === bare653 &&
    bare653Blocked.error === 'Maximum 4 flight-number digits allowed.'
  );

  // Attempt to type letter or symbol after digits
  const stepLetterAfterDigits = FlightNormalizationLookupService.sanitizeFlightKeystroke('EK1111A', 'EK1111');
  assert(
    "Attempting letter after digits is BLOCKED: rejected, value stays 'EK1111'",
    !stepLetterAfterDigits.accepted && stepLetterAfterDigits.value === 'EK1111'
  );

  const stepSymbol = FlightNormalizationLookupService.sanitizeFlightKeystroke('EK-111', 'EK1111');
  assert(
    "Attempting symbol is BLOCKED: rejected, value stays 'EK1111'",
    !stepSymbol.accepted && stepSymbol.value === 'EK1111'
  );

  // =========================================================================
  // 4. PASTE HANDLING: BLOCK INVALID PASTES COMPLETELY WITHOUT TRUNCATION
  // =========================================================================
  const paste10Digits = FlightNormalizationLookupService.handleFlightPaste('EK1111111111', 'EK717');
  assert(
    "Pasting 'EK1111111111' is rejected, preserves 'EK717', displays 'Maximum 4 flight-number digits allowed.'",
    !paste10Digits.accepted &&
    paste10Digits.value === 'EK717' &&
    paste10Digits.error === 'Maximum 4 flight-number digits allowed.'
  );

  const pasteEK12234568 = FlightNormalizationLookupService.handleFlightPaste('EK12234568', 'EK12');
  assert(
    "Pasting 'EK12234568' is rejected without truncation, preserves 'EK12'",
    !pasteEK12234568.accepted &&
    pasteEK12234568.value === 'EK12' &&
    pasteEK12234568.error === 'Maximum 4 flight-number digits allowed.'
  );

  const pasteLetters = FlightNormalizationLookupService.handleFlightPaste('EK652ABC', 'EK717');
  assert(
    "Pasting 'EK652ABC' is rejected, preserves 'EK717', displays 'Use 2 airline-code characters followed by 1–4 digits.'",
    !pasteLetters.accepted &&
    pasteLetters.value === 'EK717' &&
    pasteLetters.error === 'Use 2 airline-code characters followed by 1–4 digits.'
  );

  const pasteSpaces = FlightNormalizationLookupService.handleFlightPaste('EK 652', 'EK717');
  assert(
    "Pasting 'EK 652' with internal spaces is rejected, preserves 'EK717'",
    !pasteSpaces.accepted && pasteSpaces.value === 'EK717'
  );

  const pasteValid = FlightNormalizationLookupService.handleFlightPaste('EK652', 'EK717');
  assert(
    "Pasting valid 'EK652' is accepted",
    pasteValid.accepted && pasteValid.value === 'EK652'
  );

  const pasteBareEK = FlightNormalizationLookupService.handleFlightPaste('653', 'EK717');
  assert(
    "Pasting bare '653' is accepted and normalized as EK0653",
    pasteBareEK.accepted &&
    pasteBareEK.value === '653' &&
    FlightNormalizationLookupService.normalizeAndValidateFlight(pasteBareEK.value, {
      defaultAirline: 'EK',
      allowBareDigits: true,
    }).canonicalFlightKey === 'EK0653'
  );

  const pasteOther = FlightNormalizationLookupService.handleFlightPaste('WY611', 'EK717');
  assert(
    "Pasting valid other carrier 'WY611' is accepted",
    pasteOther.accepted && pasteOther.value === 'WY611'
  );

  // =========================================================================
  // 5. DESTINATION LOOKUP, STALE-RESULT & EXACT MATCHING ISOLATION
  // =========================================================================
  // EK1 -> canonical EK0001 -> matches stored LHR
  const ek1Lookup = DestinationLookupService.lookupFlightDetails('EK1');
  assert(
    "EK1 resolves to LHR via exact canonical key EK0001",
    ek1Lookup !== null && ek1Lookup.destinationCode === 'LHR'
  );

  // EK652 -> canonical EK0652 -> matches CMB/MLE
  const ek652Lookup = DestinationLookupService.lookupFlightDetails('EK652');
  assert(
    "EK652 resolves to CMB/MLE via exact canonical key EK0652",
    ek652Lookup !== null && ek652Lookup.destinationCode === 'CMB/MLE'
  );

  // Stale-result & exact canonical sequence: EK11 -> LGW, unmapped EK12 -> null, EK112 -> null (no range fallback or partial match)
  const ek11Lookup = DestinationLookupService.lookupFlightDetails('EK11');
  assert(
    "EK11 resolves to LGW / LONDON GATWICK",
    ek11Lookup !== null && ek11Lookup.destinationCode === 'LGW'
  );
  const ek12Lookup = DestinationLookupService.lookupFlightDetails('EK12');
  assert(
    "EK12 returns null (no algorithmic 11..20 range fallback to LGW)",
    ek12Lookup === null
  );
  const ek122Lookup = DestinationLookupService.lookupFlightDetails('EK122');
  assert(
    "EK122 returns null (does NOT partially match EK11/EK12 or EK0120)",
    ek122Lookup === null
  );

  // Invalid inputs blocked before lookup
  for (const invalidQuery of ['EK1111111111', 'EK123456789', 'EK12234568', 'EK652ABC', 'EK', '1234', 'E611', 'ABC611']) {
    const res = DestinationLookupService.lookupFlightDetails(invalidQuery);
    assert(
      `Invalid/incomplete "${invalidQuery}" returns null (blocked before lookup)`,
      res === null
    );
  }

  // Exact isolation against live flights & routing map
  const mockLiveFlights: DxbRawFlight[] = [
    { aodbUniqueField: 'REC-EK0001', flightNumber: 'EK0001', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', destinationName: 'LONDON HEATHROW', destination_iata: 'LHR', gateNumber: 'B14', aircraftParkingPosition: 'B14', scheduledoffblockTime: '07:45' },
    { aodbUniqueField: 'REC-EK1223', flightNumber: 'EK1223', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', destinationName: 'MANCHESTER', destination_iata: 'MAN', gateNumber: 'C10', aircraftParkingPosition: 'C10', scheduledoffblockTime: '14:20' },
    { aodbUniqueField: 'REC-FZ0033', flightNumber: 'FZ0033', airlineCode_iata: 'FZ', airlineName: 'flydubai', arrivalDepartureFlag: 'D', destinationName: 'BAKU', destination_iata: 'GYD', gateNumber: 'F12', aircraftParkingPosition: 'F12', scheduledoffblockTime: '09:10' },
    { aodbUniqueField: 'REC-WY611', flightNumber: 'WY611', airlineCode_iata: 'WY', airlineName: 'Oman Air', arrivalDepartureFlag: 'D', destinationName: 'MUSCAT', destination_iata: 'MCT', gateNumber: 'C08', aircraftParkingPosition: 'C08', scheduledoffblockTime: '10:30' },
    { aodbUniqueField: 'REC-QR1000', flightNumber: 'QR1000', airlineCode_iata: 'QR', airlineName: 'Qatar Airways', arrivalDepartureFlag: 'D', destinationName: 'DOHA', destination_iata: 'DOH', gateNumber: 'D02', aircraftParkingPosition: 'D02', scheduledoffblockTime: '11:15' },
    { aodbUniqueField: 'REC-6E123', flightNumber: '6E123', airlineCode_iata: '6E', airlineName: 'IndiGo', arrivalDepartureFlag: 'D', destinationName: 'MUMBAI', destination_iata: 'BOM', gateNumber: 'D11', aircraftParkingPosition: 'D11', scheduledoffblockTime: '13:00' },
  ];

  assert(
    "lookupExactFlight matches FZ33 -> FZ0033 in live flights",
    FlightNormalizationLookupService.lookupExactFlight('FZ33', mockLiveFlights)?.gateNumber === 'F12'
  );
  assert(
    "lookupExactFlight matches 6E123 -> 6E123 in live flights without zero-padding",
    FlightNormalizationLookupService.lookupExactFlight('6E123', mockLiveFlights)?.gateNumber === 'D11'
  );
  assert(
    "lookupExactFlight does NOT partially match EK122 against EK1223",
    FlightNormalizationLookupService.lookupExactFlight('EK122', mockLiveFlights) === null
  );
  assert(
    "lookupExactFlight does NOT partially match WY61 against WY611",
    FlightNormalizationLookupService.lookupExactFlight('WY61', mockLiveFlights) === null
  );

  const testRoutingMap = new Map<string, { dest: string }>();
  testRoutingMap.set('WY611', { dest: 'MCT' });
  testRoutingMap.set('QR1000', { dest: 'DOH' });
  testRoutingMap.set('EK0001', { dest: 'LHR' });

  assert(
    "WY61 does not match WY611 in routingMap (zero partial matching)",
    FlightNormalizationLookupService.lookupExactRouting('WY61', testRoutingMap) === null
  );
  assert(
    "QR100 does not match QR1000 in routingMap (zero partial matching)",
    FlightNormalizationLookupService.lookupExactRouting('QR100', testRoutingMap) === null
  );
  assert(
    "WY611 exactly matches WY611 in routingMap",
    FlightNormalizationLookupService.lookupExactRouting('WY611', testRoutingMap)?.dest === 'MCT'
  );

  // FlightRoutingService exact lookup verification
  const routingRecordLhr = FlightRoutingService.resolveRouting('EK1');
  assert(
    "FlightRoutingService.resolveRouting('EK1') resolves exact canonical EK0001 -> LHR",
    routingRecordLhr.canonicalFlightKey === 'EK0001' && routingRecordLhr.canonicalRouting === 'LHR'
  );
  const routingRecordInvalid = FlightRoutingService.resolveRouting('EK1111111111');
  assert(
    "FlightRoutingService.resolveRouting('EK1111111111') does not resolve any route",
    routingRecordInvalid.canonicalRouting === '____'
  );

  // =========================================================================
  // 6. EXCEL PARSER, PREVIEW DISPLAY & MISCONNECT GATE PRESERVATION
  // =========================================================================
  const parsedExcelValidAndInvalid = parseExcelFlightData(
    'EK717\t\tC13\tY20\nEK1111111111\t\tA14\t2 PAX\nEK122\t\tB02\t1 PAX',
    'EK',
    mockLiveFlights,
    { isMisconnect: false }
  );
  assert(
    "parseExcelFlightData stores airline EK + numeric 717, rejects EK1111111111, and marks unmatched EK122 as Flight Not Found",
    parsedExcelValidAndInvalid.length === 2 &&
    parsedExcelValidAndInvalid[0].airlineCode === 'EK' &&
    parsedExcelValidAndInvalid[0].flightNumber === '717' &&
    parsedExcelValidAndInvalid[0].destinationCode === 'NBO' &&
    parsedExcelValidAndInvalid[0].gate === 'C13' &&
    !parsedExcelValidAndInvalid.some((f) => f.flightNumber.includes('1111')) &&
    parsedExcelValidAndInvalid[1].airlineCode === 'EK' &&
    parsedExcelValidAndInvalid[1].flightNumber === '122' &&
    parsedExcelValidAndInvalid[1].fullDestination === 'Flight Not Found' &&
    parsedExcelValidAndInvalid[1].destinationCode === ''
  );

  const parsedExcelMisconnect = parseExcelFlightData(
    'EK1\t\tB14\t2 PAX',
    'EK',
    mockLiveFlights,
    { isMisconnect: true }
  );
  assert(
    "parseExcelFlightData suppresses gate when isMisconnect is true and preserves destination",
    parsedExcelMisconnect.length === 1 &&
    parsedExcelMisconnect[0].airlineCode === 'EK' &&
    parsedExcelMisconnect[0].flightNumber === '1' &&
    parsedExcelMisconnect[0].gate === '' &&
    parsedExcelMisconnect[0].destinationCode === 'LHR'
  );

  const notFoundPreview = formatPlacardDestinationDisplay('', 'Flight Not Found');
  assert(
    "PlacardPreview renders 'FLIGHT NOT FOUND' cleanly when destinationCode is '' and fullDestination is 'Flight Not Found'",
    notFoundPreview === 'FLIGHT NOT FOUND'
  );

  // =========================================================================
  // 7. PAGING PLACARD SPLIT-FIELD REGRESSION CASES (CASES 1-6)
  // =========================================================================
  // CASE 1: Airline = EK, numeric input "338" -> field "338", canonical "EK0338"
  const case1 = FlightNormalizationLookupService.sanitizePlacardFlightKeystroke('338', '33', 'EK');
  const case1Lookup = DestinationLookupService.lookupFlightDetails(case1.canonicalFlightKey!, undefined, case1.airlineCode);
  assert(
    "CASE 1: Airline EK + numeric '338' -> airlineCode 'EK', flightNumber '338', canonical 'EK0338', resolves CEB/CRK",
    case1.accepted &&
    case1.airlineCode === 'EK' &&
    case1.flightNumber === '338' &&
    case1.canonicalFlightKey === 'EK0338' &&
    case1Lookup !== null &&
    case1Lookup.destinationCode === 'CEB/CRK'
  );

  // CASE 2: Airline = FZ, numeric input "338" -> field "338", canonical "FZ0338" (lookup FZ0338 only, NOT EK0338)
  const case2 = FlightNormalizationLookupService.sanitizePlacardFlightKeystroke('338', '33', 'FZ');
  const case2Lookup = DestinationLookupService.lookupFlightDetails(case2.canonicalFlightKey!, mockLiveFlights, case2.airlineCode);
  assert(
    "CASE 2: Airline FZ + numeric '338' -> airlineCode 'FZ', flightNumber '338', canonical 'FZ0338' (exact FZ0338 lookup, not EK0338)",
    case2.accepted &&
    case2.airlineCode === 'FZ' &&
    case2.flightNumber === '338' &&
    case2.canonicalFlightKey === 'FZ0338' &&
    case2Lookup === null
  );

  // CASE 3: User enters "EK338" (typed/pasted) when selector was "FZ" -> Airline "EK", Flight Field "338", canonical "EK0338"
  const case3Type = FlightNormalizationLookupService.sanitizePlacardFlightKeystroke('EK338', '', 'FZ');
  const case3Paste = FlightNormalizationLookupService.handlePlacardFlightPaste('EK338', '', 'FZ');
  assert(
    "CASE 3: Entering/pasting 'EK338' updates airline to 'EK', strips prefix so field='338', canonical='EK0338'",
    case3Type.accepted &&
    case3Type.airlineCode === 'EK' &&
    case3Type.flightNumber === '338' &&
    case3Type.canonicalFlightKey === 'EK0338' &&
    case3Paste.accepted &&
    case3Paste.airlineCode === 'EK' &&
    case3Paste.flightNumber === '338' &&
    case3Paste.canonicalFlightKey === 'EK0338'
  );

  const typedEkPrefix = FlightNormalizationLookupService.sanitizePlacardFlightKeystroke('EK', 'E', 'EK');
  const typedFzPrefix = FlightNormalizationLookupService.sanitizePlacardFlightKeystroke('FZ', 'F', 'EK');
  assert(
    'Typing EK or FZ moves the carrier to the selector and clears the flight-number field',
    typedEkPrefix.accepted &&
    typedEkPrefix.airlineCode === 'EK' &&
    typedEkPrefix.flightNumber === '' &&
    typedEkPrefix.status === 'incomplete' &&
    typedFzPrefix.accepted &&
    typedFzPrefix.airlineCode === 'FZ' &&
    typedFzPrefix.flightNumber === '' &&
    typedFzPrefix.status === 'incomplete'
  );

  // CASE 4: User enters "FZ600" -> Airline "FZ", Flight Field "600", canonical "FZ0600"
  const case4Type = FlightNormalizationLookupService.sanitizePlacardFlightKeystroke('FZ600', '', 'EK');
  const case4Paste = FlightNormalizationLookupService.handlePlacardFlightPaste('FZ600', '', 'EK');
  assert(
    "CASE 4: Entering/pasting 'FZ600' updates airline to 'FZ', strips prefix so field='600', canonical='FZ0600'",
    case4Type.accepted &&
    case4Type.airlineCode === 'FZ' &&
    case4Type.flightNumber === '600' &&
    case4Type.canonicalFlightKey === 'FZ0600' &&
    case4Paste.accepted &&
    case4Paste.airlineCode === 'FZ' &&
    case4Paste.flightNumber === '600' &&
    case4Paste.canonicalFlightKey === 'FZ0600'
  );

  // CASE 5: User enters "EK0652" / "FZ0717" -> Airline EK/FZ, Flight Field "652"/"717", canonical EK0652/FZ0717
  const case5Ek = FlightNormalizationLookupService.handlePlacardFlightPaste('EK0652', '', 'FZ');
  const case5Fz = FlightNormalizationLookupService.handlePlacardFlightPaste('FZ0717', '', 'EK');
  assert(
    "CASE 5: Entering 'EK0652' -> airline='EK', field='652', canonical='EK0652'; 'FZ0717' -> airline='FZ', field='717', canonical='FZ0717'",
    case5Ek.accepted &&
    case5Ek.airlineCode === 'EK' &&
    case5Ek.flightNumber === '652' &&
    case5Ek.canonicalFlightKey === 'EK0652' &&
    case5Fz.accepted &&
    case5Fz.airlineCode === 'FZ' &&
    case5Fz.flightNumber === '717' &&
    case5Fz.canonicalFlightKey === 'FZ0717'
  );

  // Progressive char-by-char typing of EK0652 ("E" -> "EK" -> "EK0" -> "06" -> "65" -> "652")
  const charSteps = ['E', 'EK', 'EK0', '06', '65', '652'];
  let seqAirline = 'FZ';
  let seqVal = '';
  let seqLastCanonical: string | null = null;
  for (const ch of charSteps) {
    const r = FlightNormalizationLookupService.sanitizePlacardFlightKeystroke(ch, seqVal, seqAirline);
    assert(`Char-by-char EK0652 step "${ch}" accepted`, r.accepted);
    seqAirline = r.airlineCode;
    seqVal = r.flightNumber;
    seqLastCanonical = r.canonicalFlightKey;
  }
  assert(
    "Char-by-char 'EK0652' ends with airline='EK', field='652', canonical='EK0652'",
    seqAirline === 'EK' && seqVal === '652' && seqLastCanonical === 'EK0652'
  );

  // Numeric 5th digit & invalid paste protection in placard split-field
  const placard5thDigit = FlightNormalizationLookupService.sanitizePlacardFlightKeystroke('33812', '3381', 'EK');
  assert(
    "Placard numeric 5th digit '33812' is BLOCKED without truncation, keeps '3381'",
    !placard5thDigit.accepted &&
    placard5thDigit.flightNumber === '3381' &&
    placard5thDigit.error === 'Maximum 4 flight-number digits allowed.'
  );

  const placardBadPaste = FlightNormalizationLookupService.handlePlacardFlightPaste('EK1111111111', '338', 'EK');
  assert(
    "Placard paste 'EK1111111111' is BLOCKED without truncation, preserves '338'",
    !placardBadPaste.accepted &&
    placardBadPaste.flightNumber === '338' &&
    placardBadPaste.error === 'Maximum 4 flight-number digits allowed.'
  );

  // =========================================================================
  // 8. EXACT ROUTING RESOLUTION FOR EK700 (NO RANGE FALLBACK / NO NEARBY MATCH)
  // =========================================================================
  const ek700SplitSanitize = FlightNormalizationLookupService.sanitizePlacardFlightKeystroke('700', '70', 'EK');
  assert(
    "Paging Placard split-field Airline='EK' + Flight='700' normalizes strictly to canonical key 'EK0700'",
    ek700SplitSanitize.accepted &&
    ek700SplitSanitize.airlineCode === 'EK' &&
    ek700SplitSanitize.flightNumber === '700' &&
    ek700SplitSanitize.canonicalFlightKey === 'EK0700'
  );

  const ek700Details = DestinationLookupService.lookupFlightDetails('EK0700');
  const ek700ShortDetails = DestinationLookupService.lookupFlightDetails('EK700');
  const ek700StaticRef = DestinationLookupService.getStaticFlightReference('EK0700');
  const ek700RowIndexLookup = DestinationLookupService.lookupFlight('EK700', 7);
  const ek700Routing = FlightRoutingService.resolveRouting('EK700');

  assert(
    "EK0700 / EK700 is NOT in live feed or routing data -> lookupFlightDetails returns null (NOT MRU / MAURITIUS)",
    ek700Details === null && ek700ShortDetails === null
  );
  assert(
    "getStaticFlightReference('EK0700') returns null (no 700..709 algorithmic range fallback)",
    ek700StaticRef === null
  );
  assert(
    "lookupFlight('EK700', 7) returns { code: '____', name: '' } (never returns MAPPED[7] MRU / MAURITIUS)",
    ek700RowIndexLookup.code === '____' && ek700RowIndexLookup.name === ''
  );
  assert(
    "FlightRoutingService.resolveRouting('EK700') returns canonicalRouting='____' and 'Destination Not Available'",
    ek700Routing.canonicalFlightKey === 'EK0700' &&
    ek700Routing.canonicalRouting === '____' &&
    ek700Routing.fullDestinationDisplay === 'Destination Not Available'
  );
  assert(
    "Placard preview formatPlacardDestinationDisplay('', 'Flight Not Found') renders 'FLIGHT NOT FOUND' cleanly",
    formatPlacardDestinationDisplay('', 'Flight Not Found') === 'FLIGHT NOT FOUND'
  );

  // Verify valid flights continue resolving accurately
  const ek600Exact = DestinationLookupService.lookupFlightDetails('EK600');
  const ek717Exact = DestinationLookupService.lookupFlightDetails('EK717');
  const ek652Exact = DestinationLookupService.lookupFlightDetails('EK652');
  const ek338Exact = DestinationLookupService.lookupFlightDetails('EK338');
  assert(
    "Valid flights EK600 (KHI), EK717 (NBO), EK652 (CMB/MLE), EK338 (CEB/CRK) resolve accurately",
    ek600Exact?.destinationCode === 'KHI' &&
    ek717Exact?.destinationCode === 'NBO' &&
    ek652Exact?.destinationCode === 'CMB/MLE' &&
    ek338Exact?.destinationCode === 'CEB/CRK'
  );

  // =========================================================================
  // 9. LIVE FEED DESTINATION CODES THAT MUST RESOLVE TO CITY NAMES
  // =========================================================================
  const newlyApprovedDestinations: Array<{ code: string; name: string }> = [
    { code: 'NBJ', name: 'LUANDA' },
    { code: 'TLV', name: 'TEL AVIV' },
    { code: 'BSZ', name: 'BISHKEK' },
    { code: 'GRV', name: 'GROZNY' },
    { code: 'KHT', name: 'KHOST' },
    { code: 'KRR', name: 'KRASNODAR' },
    { code: 'LYP', name: 'FAISALABAD' },
    { code: 'OGZ', name: 'VLADIKAVKAZ' },
    { code: 'PHH', name: 'POKHARA' },
    { code: 'RMO', name: 'CHISINAU' },
  ];
  for (const { code, name } of newlyApprovedDestinations) {
    assert(
      `Live feed destination ${code} resolves to ${name} (not code only)`,
      DestinationLookupService.lookupSingleSector(code) === name &&
        DestinationLookupService.lookup(code) === name
    );
  }
  const ek793LiveRouting = FlightRoutingService.resolveRouting('EK793', undefined, 'NBJ');
  assert(
    'EK793 with live feed destination NBJ shows LUANDA',
    ek793LiveRouting.fullDestinationDisplay === 'LUANDA'
  );
  const tlvLiveRouting = FlightRoutingService.resolveRouting('FZ1015', undefined, 'TLV');
  assert(
    'FZ1015 with live feed destination TLV shows TEL AVIV',
    tlvLiveRouting.fullDestinationDisplay === 'TEL AVIV'
  );

  console.log(`=== [TEST COMPLETE] Passed: ${passed}, Failed: ${failed} ===`);
  if (failed > 0) {
    process.exit(1);
  }
}

if (typeof process !== 'undefined' && process.argv[1]?.includes('flightLookupValidation')) {
  runFlightLookupValidationTests();
}
