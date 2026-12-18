/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { IttMacsParser } from '../services/ittMacsParser';
import {
  IttAreaAssignmentService,
  IttConnectionCalculationService,
  IttTeamsMessageFormatter,
  normalizeIttFlightNumber,
} from '../services/ittConnectionCalculationService';
import {
  buildIttActionPlanRows,
  buildIttParseResultFromActionPlanRows,
} from '../utils/ittActionPlanAdapter';
import { ActionPlanRecord } from '../types/eccOperations';
import { DxbRawFlight } from '../types/flight';

function runIttConverterTests() {
  console.log('=== [START] ITT BUS CONNECTION CENTRALIZED CALCULATION UNIT TESTS ===');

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
  // TEST 1: Economy only
  // =========================================================================
  const t1Fixture = `EK0804 18NOV DXB F03 2115/2139 PAX 330
-------------------------------------------------------------
EK0925 CAI S2055 A01 Y3`;
  const t1Res = IttMacsParser.parseMacsReport(t1Fixture);
  assert('Test 1: Economy only row total equals 3', t1Res.records[0].totalPassengerCount === 3);
  assert('Test 1: Economy only seated total equals 3', t1Res.records[0].seatedPassengerTotal === 3);
  const t1Msg = IttTeamsMessageFormatter.formatTeamsMessage({
    inboundFlight: t1Res.inboundFlight,
    busNumber: '___',
    releasedTime: '21:52',
    areaTitle: 'ALL GATES',
    records: t1Res.records,
  });
  assert('Test 1: Header contribution equals 3', t1Msg.headerTotal === 3);
  assert('Test 1: Output row displays Y3', t1Msg.teamsMessage.includes('A01 | EK0925 CAI | 20:55 | Y3'));

  // =========================================================================
  // TEST 2: Mixed cabins (J2 Y9)
  // =========================================================================
  const t2Fixture = `EK0804 18NOV DXB F03 2115/2139 PAX 330
-------------------------------------------------------------
EK0925 CAI S2055 A01 J2 Y9`;
  const t2Res = IttMacsParser.parseMacsReport(t2Fixture);
  assert('Test 2: Mixed cabins J2 Y9 total equals 11', t2Res.records[0].totalPassengerCount === 11);
  assert('Test 2: Seated total equals 11', t2Res.records[0].seatedPassengerTotal === 11);
  const t2Row = IttTeamsMessageFormatter.formatFlightRow(t2Res.records[0]);
  assert('Test 2: Output row displays J2 Y9', t2Row === 'A01 | EK0925 CAI | 20:55 | J2 Y9');

  // =========================================================================
  // TEST 3: Business alias (C7 W1 Y51 -> Business output: J7, Total: 59)
  // =========================================================================
  const t3Fixture = `EK0804 18NOV DXB F03 2115/2139 PAX 330
-------------------------------------------------------------
EK0925 CAI S2055 A01 C7 W1 Y51`;
  const t3Res = IttMacsParser.parseMacsReport(t3Fixture);
  assert('Test 3: C7 maps to businessClass 7', t3Res.records[0].businessClass === 7);
  assert('Test 3: C alias audit stored as 7', t3Res.records[0].classCAlias === 7);
  assert('Test 3: Total equals 59 (7 + 1 + 51)', t3Res.records[0].totalPassengerCount === 59);
  const t3Row = IttTeamsMessageFormatter.formatFlightRow(t3Res.records[0]);
  assert('Test 3: Output row displays J7 W1 Y51', t3Row === 'A01 | EK0925 CAI | 20:55 | J7 W1 Y51');

  // =========================================================================
  // TEST 4: Multiple classes (F1 J3 W2 Y10 -> Total: 16)
  // =========================================================================
  const t4Fixture = `EK0804 18NOV DXB F03 2115/2139 PAX 330
-------------------------------------------------------------
EK0925 CAI S2055 A01 F1 J3 W2 Y10`;
  const t4Res = IttMacsParser.parseMacsReport(t4Fixture);
  assert('Test 4: Total equals 16 (1 + 3 + 2 + 10)', t4Res.records[0].totalPassengerCount === 16);
  const t4Row = IttTeamsMessageFormatter.formatFlightRow(t4Res.records[0]);
  assert('Test 4: Output row displays F1 J3 W2 Y10', t4Row === 'A01 | EK0925 CAI | 20:55 | F1 J3 W2 Y10');

  // =========================================================================
  // TEST 5: Infant and child (Y4 INF1 CHD2 -> Total: 7)
  // =========================================================================
  const t5Fixture = `EK0804 18NOV DXB F03 2115/2139 PAX 330
-------------------------------------------------------------
EK0925 CAI S2055 A01 Y4 INF1 CHD2`;
  const t5Res = IttMacsParser.parseMacsReport(t5Fixture, 'standard', 'additionalToSeatedTotal');
  assert('Test 5: Infant count is 1', t5Res.records[0].infantCount === 1);
  assert('Test 5: Child count is 2', t5Res.records[0].childCount === 2);
  assert('Test 5: Total equals 7 (4 + 1 + 2)', t5Res.records[0].totalPassengerCount === 7);
  const t5Row = IttTeamsMessageFormatter.formatFlightRow(t5Res.records[0]);
  assert('Test 5: Output row displays Y4 INF1 CHD2', t5Row === 'A01 | EK0925 CAI | 20:55 | Y4 INF1 CHD2');

  // Test 5b: childCountMode alreadyIncludedInEconomy
  const t5bRes = IttMacsParser.parseMacsReport(t5Fixture, 'standard', 'alreadyIncludedInEconomy');
  assert('Test 5b: Total equals 5 when CHD already in Y (4 + 1)', t5bRes.records[0].totalPassengerCount === 5);

  // =========================================================================
  // TEST 6: Baggage exclusion (Y9 B17 -> Total: 9, B17 not added)
  // =========================================================================
  const t6Fixture = `EK0804 18NOV DXB F03 2115/2139 PAX 330
-------------------------------------------------------------
EK0925 CAI S2055 A01 Y9 B17`;
  const t6Res = IttMacsParser.parseMacsReport(t6Fixture);
  assert('Test 6: Baggage count captured as 17', t6Res.records[0].baggageCount === 17);
  assert('Test 6: Total passenger count is 9 (B17 excluded)', t6Res.records[0].totalPassengerCount === 9);
  const t6Row = IttTeamsMessageFormatter.formatFlightRow(t6Res.records[0]);
  assert('Test 6: Row displays Y9 without B17', t6Row === 'A01 | EK0925 CAI | 20:55 | Y9');

  // =========================================================================
  // TEST 7: Gate token exclusion (Gate C12 and Y5 -> Total: 5, C12 not counted as Business)
  // =========================================================================
  const t7Fixture = `EK0804 18NOV DXB F03 2115/2139 PAX 330
-------------------------------------------------------------
EK0925 CAI S2055 C12 Y5`;
  const t7Res = IttMacsParser.parseMacsReport(t7Fixture);
  assert('Test 7: Gate is parsed as C12', t7Res.records[0].gate === 'C12');
  assert('Test 7: Gate Area is C', t7Res.records[0].gateArea === 'C');
  assert('Test 7: Business class is 0 (C12 not counted as cabin)', t7Res.records[0].businessClass === 0);
  assert('Test 7: Total passenger count is 5', t7Res.records[0].totalPassengerCount === 5);
  const t7Row = IttTeamsMessageFormatter.formatFlightRow(t7Res.records[0]);
  assert('Test 7: Row displays C12 | EK0925 CAI | 20:55 | Y5', t7Row === 'C12 | EK0925 CAI | 20:55 | Y5');

  // =========================================================================
  // TEST 8: Multi-line record (flight row split across two lines)
  // =========================================================================
  const t8Fixture = `EK0804 18NOV DXB F03 2115/2139 PAX 330
-------------------------------------------------------------
EK0366 TPE S0340 C21 EDQ Y5 B4
CHD2`;
  const t8Res = IttMacsParser.parseMacsReport(t8Fixture);
  assert('Test 8: Exactly one reconstructed flight record produced', t8Res.records.length === 1);
  assert('Test 8: Economy is 5 and Child is 2', t8Res.records[0].economyClass === 5 && t8Res.records[0].childCount === 2);
  assert('Test 8: Total passenger count is 7', t8Res.records[0].totalPassengerCount === 7);
  assert('Test 8: Source row end is 4', t8Res.records[0].sourceRowEnd === 4);

  // =========================================================================
  // TEST 9: Numbered row (1 EK0925 ... sequence number ignored)
  // =========================================================================
  const t9Fixture = `EK0804 18NOV DXB F03 2115/2139 PAX 330
-------------------------------------------------------------
1 EK0925 CAI S2055 A01 Y3`;
  const t9Res = IttMacsParser.parseMacsReport(t9Fixture);
  assert('Test 9: Flight is EK0925', t9Res.records[0].outboundFlight === 'EK0925');
  assert('Test 9: Total passenger count is 3', t9Res.records[0].totalPassengerCount === 3);

  // =========================================================================
  // TEST 10: Multiple rows (Y3 + J2 Y9 + C7 W1 Y51 = 3 + 11 + 59 = 73)
  // =========================================================================
  const t10Fixture = `EK0804 18NOV DXB F03 2115/2139 PAX 330
-------------------------------------------------------------
EK0925 CAI S2055 A01 Y3
EK0926 CAI S2100 A02 J2 Y9
EK0927 CAI S2105 A03 C7 W1 Y51`;
  const t10Res = IttMacsParser.parseMacsReport(t10Fixture);
  const t10Total = IttConnectionCalculationService.sumPassengerTotal(t10Res.records);
  assert('Test 10: Combined total is 73 (3 + 11 + 59)', t10Total === 73);

  // =========================================================================
  // TEST 11: Duplicate prevention (Same source record processed twice)
  // =========================================================================
  const t11Fixture = `EK0804 18NOV DXB F03 2115/2139 PAX 330
-------------------------------------------------------------
EK0925 CAI S2055 A01 Y3
EK0925 CAI S2055 A01 Y3`;
  const t11Res = IttMacsParser.parseMacsReport(t11Fixture);
  assert('Test 11: Duplicate record skipped and counted only once', t11Res.records.length === 1);
  assert('Test 11: Duplicate counter incremented', t11Res.duplicateRecordsSkipped === 1);
  assert('Test 11: Total PAX equals 3', IttConnectionCalculationService.sumPassengerTotal(t11Res.records) === 3);

  // =========================================================================
  // TEST 12: Area filtering (Two A records, one C record)
  // =========================================================================
  const t12Fixture = `EK0804 18NOV DXB F03 2115/2139 PAX 330
-------------------------------------------------------------
EK0925 CAI S2055 A01 Y3
EK0926 CAI S2100 A02 Y5
EK0927 CAI S2105 C01 Y10`;
  const t12Res = IttMacsParser.parseMacsReport(t12Fixture);
  const aRecords = IttAreaAssignmentService.filterRecordsForArea(t12Res.records, 'A');
  const cRecords = IttAreaAssignmentService.filterRecordsForArea(t12Res.records, 'C');
  const aTotal = IttConnectionCalculationService.sumPassengerTotal(aRecords);
  const cTotal = IttConnectionCalculationService.sumPassengerTotal(cRecords);
  assert('Test 12: A records count is 2 and total is 8', aRecords.length === 2 && aTotal === 8);
  assert('Test 12: C records count is 1 and total is 10', cRecords.length === 1 && cTotal === 10);
  assert('Test 12: Combined total equals A + C (18)', aTotal + cTotal === 18);

  // =========================================================================
  // TEST 13: Empty eligible area (Total 0 PAX, No Eligible Connections)
  // =========================================================================
  const t13Summary = IttTeamsMessageFormatter.formatTeamsMessage({
    inboundFlight: 'EK0804',
    busNumber: '12',
    releasedTime: '21:52',
    areaTitle: 'B GATES',
    records: [],
  });
  assert('Test 13: Header shows Total 0 PAX', t13Summary.teamsMessage.includes('Total 0 PAX'));
  assert('Test 13: Body shows No Eligible Connections', t13Summary.teamsMessage.includes('No Eligible Connections'));
  assert('Test 13: Output contains no #N/A or NaN', !t13Summary.teamsMessage.includes('#N/A') && !t13Summary.teamsMessage.includes('NaN'));

  // =========================================================================
  // TEST 14: Recalculation (Change Y9 to Y10 -> increases by exactly 1)
  // =========================================================================
  const t14BeforeFixture = `EK0804 18NOV DXB F03 2115/2139 PAX 330
-------------------------------------------------------------
EK0925 CAI S2055 A01 J2 Y9`;
  const t14AfterFixture = `EK0804 18NOV DXB F03 2115/2139 PAX 330
-------------------------------------------------------------
EK0925 CAI S2055 A01 J2 Y10`;
  const t14BeforeRes = IttMacsParser.parseMacsReport(t14BeforeFixture);
  const t14AfterRes = IttMacsParser.parseMacsReport(t14AfterFixture);
  const beforeTotal = t14BeforeRes.records[0].totalPassengerCount;
  const afterTotal = t14AfterRes.records[0].totalPassengerCount;
  assert('Test 14: Changing Y9 to Y10 increases total by exactly 1', afterTotal - beforeTotal === 1);

  // =========================================================================
  // TEST 15: Clear and replace (Paste A then replace with B)
  // =========================================================================
  const t15InputA = `EK0804 18NOV DXB F03 2115/2139 PAX 330
-------------------------------------------------------------
EK0925 CAI S2055 A01 Y3`;
  const t15InputB = `EK0030 16NOV DXB F06 0240/0259 PAX 259
-------------------------------------------------------------
EK0346 KUL S0340 A03 F2 W1 Y1`;
  const t15ResA = IttMacsParser.parseMacsReport(t15InputA);
  const t15ResB = IttMacsParser.parseMacsReport(t15InputB);
  assert('Test 15: Input B replaces input A completely', t15ResB.inboundFlight === 'EK0030' && t15ResB.records[0].outboundFlight === 'EK0346');
  assert('Test 15: No stale rows or totals from Input A remain in Input B', t15ResB.records.length === 1 && t15ResB.records[0].totalPassengerCount === 4);

  // =========================================================================
  // TEST 16: Output invariant (Header Total PAX === sum of visible rows)
  // =========================================================================
  const t16Summary = IttTeamsMessageFormatter.formatTeamsMessage({
    inboundFlight: t10Res.inboundFlight,
    busNumber: '5',
    releasedTime: '21:52',
    areaTitle: 'A GATES',
    records: t10Res.records,
  });
  assert('Test 16: Header Total PAX equals sum of visible rows', t16Summary.isInvariantValid);
  assert('Test 16: Difference is exactly 0', t16Summary.difference === 0);

  // =========================================================================
  // TEST 17: Flydubai support (FZ1227 and FZ33 -> FZ0033, never converted to EK)
  // =========================================================================
  assert('Test 17a: FZ1227 preserved as FZ1227', normalizeIttFlightNumber('FZ1227') === 'FZ1227');
  assert('Test 17b: FZ 1227 normalized to FZ1227', normalizeIttFlightNumber('FZ 1227') === 'FZ1227');
  assert('Test 17c: FZ33 normalized to FZ0033', normalizeIttFlightNumber('FZ33') === 'FZ0033');
  assert('Test 17d: FZ 33 normalized to FZ0033 without changing airline', normalizeIttFlightNumber('FZ 33') === 'FZ0033');
  assert('Test 17e: EK925 normalized to EK0925', normalizeIttFlightNumber('EK925') === 'EK0925');

  // =========================================================================
  // TEST 18: Incomplete gate handling (A, B, C marked as Incomplete Gate, never A00)
  // =========================================================================
  const t18Fixture = `EK0804 18NOV DXB F03 2115/2139 PAX 330
-------------------------------------------------------------
EK0701 MRU S0225 C Y15 CHD2
FZ1227 MCT S0315 A Y20
EK0129 DME S0210 B Y40`;
  const t18Res = IttMacsParser.parseMacsReport(t18Fixture);
  assert('Test 18a: C is preserved as C and marked incomplete', t18Res.records[0].gate === 'C' && t18Res.records[0].isIncompleteGate);
  assert('Test 18b: A is preserved as A and marked incomplete', t18Res.records[1].gate === 'A' && t18Res.records[1].isIncompleteGate);
  assert('Test 18c: B is preserved as B and marked incomplete', t18Res.records[2].gate === 'B' && t18Res.records[2].isIncompleteGate);
  assert('Test 18d: Never shows A00, B00, C00', !t18Res.records.some(r => r.gate === 'A00' || r.gate === 'B00' || r.gate === 'C00'));

  // =========================================================================
  // TEST 19: Fox Remote Stand handling (F03 is gate ECHO, not First Class 3)
  // =========================================================================
  const t19Fixture = `EK0804 18NOV DXB F03 2115/2139 PAX 330
-------------------------------------------------------------
EK0925 CAI S2055 F03 Y10`;
  const t19Res = IttMacsParser.parseMacsReport(t19Fixture);
  assert('Test 19a: F03 recognized as gate F03', t19Res.records[0].gate === 'F03');
  assert('Test 19b: Gate area is ECHO', t19Res.records[0].gateArea === 'ECHO');
  assert('Test 19c: First class is 0 (F03 not counted as cabin)', t19Res.records[0].firstClass === 0);
  assert('Test 19d: Total passenger count is 10 (only Y10)', t19Res.records[0].totalPassengerCount === 10);

  // =========================================================================
  // TEST 20: Action Plan View & Selection Adapter -> Teams Converter Output
  // =========================================================================
  const mockLiveFlights: DxbRawFlight[] = [
    {
      aodbUniqueField: 'ARR-EK0502',
      flightNumber: 'EK0502',
      airlineCode_iata: 'EK',
      airlineName: 'Emirates',
      arrivalDepartureFlag: 'A',
      aviation: 'arrival',
      aircraftTerminal: '3',
      origin_iata: 'BOM',
      originName: 'Mumbai',
      destination_iata: 'DXB',
      destinationName: 'Dubai International',
      gateNumber: 'B18',
      aircraftParkingPosition: 'F26',
      scheduledOnblockTime: '2026-11-28T19:10:00+04:00',
      estimatedOnBlockTime: '2026-11-28T19:22:00+04:00',
      flightStatus: 'Arrived',
    },
    {
      aodbUniqueField: 'DEP-EK0384',
      flightNumber: 'EK0384',
      airlineCode_iata: 'EK',
      airlineName: 'Emirates',
      arrivalDepartureFlag: 'D',
      aviation: 'departure',
      aircraftTerminal: '3',
      origin_iata: 'DXB',
      destination_iata: 'BKK',
      destinationName: 'Bangkok',
      gateNumber: 'A14',
      aircraftParkingPosition: 'A14',
      scheduledoffblockTime: '2026-11-28T21:15:00+04:00',
      estimatedOffBlockTime: '2026-11-28T21:20:00+04:00',
      flightStatus: 'Boarding',
    },
    {
      aodbUniqueField: 'DEP-EK0925',
      flightNumber: 'EK0925',
      airlineCode_iata: 'EK',
      airlineName: 'Emirates',
      arrivalDepartureFlag: 'D',
      aviation: 'departure',
      aircraftTerminal: '3',
      origin_iata: 'DXB',
      destination_iata: 'CAI',
      destinationName: 'Cairo',
      gateNumber: 'C08',
      aircraftParkingPosition: 'C08',
      scheduledoffblockTime: '2026-11-28T22:05:00+04:00',
      flightStatus: 'Gate Open',
    },
  ];

  const mockActionPlans: ActionPlanRecord[] = [
    {
      id: 'ap-itt-1',
      inboundFlight: 'EK502',
      origin: 'BOM',
      sta: '19:10/28',
      outboundFlight: 'EK384',
      destination: 'BKK',
      std: '21:15/28',
      outboundGate: 'A01',
      classF: 1,
      classJ: 2,
      classW: 0,
      classY: 8,
      paxCount: 11,
      bags: 12,
      connTime: '00:55',
      connectionMinutes: 55,
      statusText: 'CONNECT',
      rushPax: 11,
      specialAssistance: 'NONE',
      isIttEligible: true,
      isEscortEligible: true,
      status: 'VALID',
      source: 'ACTION_PLAN',
      date: '2026-11-28',
      updatedAtGst: '19:00',
      createdAtGst: '18:00',
    },
    {
      id: 'ap-itt-2',
      inboundFlight: 'EK0502',
      origin: 'BOM',
      sta: '19:10/28',
      outboundFlight: 'EK0925',
      destination: 'CAI',
      std: '22:05/28',
      outboundGate: 'C08',
      classF: 0,
      classJ: 0,
      classW: 0,
      classY: 0,
      paxCount: 6, // Fallback PAX count when cabin breakdown omitted
      bags: 4,
      connTime: '02:43',
      connectionMinutes: 163,
      statusText: 'CONNECT',
      rushPax: 0,
      specialAssistance: 'NONE',
      isIttEligible: false,
      isEscortEligible: false,
      status: 'VALID',
      source: 'ACTION_PLAN',
      date: '2026-11-28',
      updatedAtGst: '19:00',
      createdAtGst: '18:00',
    },
  ];

  const apRows = buildIttActionPlanRows(
    mockActionPlans,
    mockLiveFlights,
    Date.UTC(2026, 10, 28, 15, 0, 0)
  );
  assert('Test 20a: Builds 2 Action Plan rows for converter view', apRows.length === 2);
  assert('Test 20b: Resolves live outbound gate A14 over stale plan gate A01', apRows[0].outboundGate === 'A14' && apRows[0].gateArea === 'A');
  assert('Test 20c: Resolves ETD 21:20 for EK0384 and STD 22:05 for EK0925', apRows[0].departureTime === '21:20' && apRows[1].departureTime === '22:05');
  assert('Test 20d: Falls back to Economy Y6 when only total paxCount=6 is present', apRows[1].classY === 6 && apRows[1].totalPax === 6);

  const apConverted = buildIttParseResultFromActionPlanRows(apRows);
  assert('Test 20e: Converted parseResult detects single inbound EK0502', apConverted.distinctInboundFlights.length === 1 && apConverted.parseResult?.inboundFlight === 'EK0502');
  assert('Test 20f: Converted parseResult counts 1 A-gate and 1 C-gate record', apConverted.parseResult?.aGateCount === 1 && apConverted.parseResult?.cGateCount === 1);

  const apTeamsSummary = IttTeamsMessageFormatter.formatTeamsMessage({
    inboundFlight: apConverted.parseResult!.inboundFlight,
    busNumber: '19',
    releasedTime: '19:35',
    areaTitle: 'ALL GATES',
    records: apConverted.parseResult!.records,
  });
  assert('Test 20g: Action Plan Teams message total PAX invariant holds (11 + 6 = 17)', apTeamsSummary.isInvariantValid && apTeamsSummary.totalPax === 17);
  assert('Test 20h: Teams output includes formatted rows for selected Action Plan flights', apTeamsSummary.teamsMessage.includes('A14 | EK0384 BKK/HKG | 21:20 | F1 J2 Y8') && apTeamsSummary.teamsMessage.includes('C08 | EK0925 CAI | 22:05 | Y6'));

  // =========================================================================
  // TEST 21: Released / Arrived movement (A <-> C) + B/Echo exclusion
  // =========================================================================
  const mvBase = { ...t1Res.records[0] };
  const mvReleased = IttTeamsMessageFormatter.formatFlightRow({
    ...mvBase,
    movementStatus: 'RELEASED',
    releasedAt: '18:26',
    routeFrom: 'A',
    routeTo: 'C',
  });
  assert('Test 21a: Released row appends A→C Released time', mvReleased.includes('| A→C Released 18:26'));
  const mvArrived = IttTeamsMessageFormatter.formatFlightRow({
    ...mvBase,
    movementStatus: 'ARRIVED',
    releasedAt: '18:26',
    arrivedAt: '18:41',
    routeFrom: 'A',
    routeTo: 'C',
  });
  assert('Test 21b: Arrived row appends Released + Arrived times', mvArrived.includes('A→C Released 18:26 Arrived 18:41'));
  const mvNone = IttTeamsMessageFormatter.formatFlightRow({ ...mvBase, movementStatus: 'WAITING', routeFrom: 'C', routeTo: 'A' });
  assert('Test 21c: Waiting row has no movement suffix (byte-identical)', !mvNone.includes('Released') && !mvNone.includes('→'));
  const mvReverse = IttTeamsMessageFormatter.formatFlightRow({
    ...mvBase,
    movementStatus: 'RELEASED',
    releasedAt: '19:05',
    routeFrom: 'C',
    routeTo: 'A',
  });
  assert('Test 21d: C→A Released row shows C→A route', mvReverse.includes('| C→A Released 19:05'));
  const mvDefault = IttTeamsMessageFormatter.formatFlightRow({
    ...mvBase,
    movementStatus: 'RELEASED',
    releasedAt: '20:15',
    routeFrom: undefined,
    routeTo: undefined,
  });
  assert(
    'Test 21g: no saved route defaults to A→C, not C→A',
    mvDefault.includes('| A→C Released 20:15') && !mvDefault.includes('C→A Released 20:15')
  );

  const exclFixture = `EK0804 18NOV DXB F03 2115/2139 PAX 330
-------------------------------------------------------------
EK0925 CAI S2055 A01 Y3
EK0384 BKK S2100 C08 Y8
EK0500 DXB S2200 B05 Y5`;
  const exclRes = IttMacsParser.parseMacsReport(exclFixture);
  const allBus = IttAreaAssignmentService.filterRecordsForArea(exclRes.records, 'ALL');
  assert('Test 21e: B-gate flight is excluded from ALL bus totals', allBus.every((r) => IttAreaAssignmentService.isBusGateArea(r.gateArea)));
  assert('Test 21f: B-gate flight still counted for the excluded note', exclRes.bGateCount >= 1);

  console.log(`=== [END] ALL TESTS: ${passed} PASSED, ${failed} FAILED ===`);
  if (failed > 0) {
    throw new Error(`${failed} ITT Converter tests failed!`);
  }
}

runIttConverterTests();
