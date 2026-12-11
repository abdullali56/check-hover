/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { DxbRawFlight } from '../types/flight';
import { ECCOperationsService } from '../services/eccOperationsService';
import { getInboundArrivalClockBreakdown } from '../utils/flightUtils';
import {
  formatClockOrPlaceholder,
  selectActionPlanConnectionDetail,
} from '../utils/flightActionPlanSelector';
import { ThemeComplianceScanner } from '../utils/themeComplianceScanner';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

let passed = 0;
let failed = 0;

function assert(condition: unknown, message: string): void {
  if (condition) {
    console.log(`  ✓ ${message}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${message}`);
    failed++;
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual === expected) {
    console.log(`  ✓ ${message}`);
    passed++;
  } else {
    console.error(
      `  ✗ FAIL: ${message} (expected=${JSON.stringify(expected)}, actual=${JSON.stringify(actual)})`
    );
    failed++;
  }
}

function makeFlight(overrides: Partial<DxbRawFlight>): DxbRawFlight {
  return {
    aodbUniqueField: `AODB_${Math.random().toString(36).slice(2, 8)}`,
    flightNumber: 'EK502',
    airlineCode_iata: 'EK',
    airlineName: 'Emirates',
    arrivalDepartureFlag: 'A',
    aviation: 'arrival',
    aircraftTerminal: '3',
    origin_iata: 'BOM',
    originName: 'Mumbai',
    destination_iata: 'DXB',
    destinationName: 'Dubai International',
    flightStatus: 'On Time',
    ...overrides,
  };
}

async function runTests(): Promise<void> {
  console.log('\n=======================================================');
  console.log('  ACTION PLAN DUAL DETAIL + ARRIVAL LAYOUT + LIGHT MODE');
  console.log('=======================================================\n');

  // 1. Inbound Arrival Clock Breakdown (STA / ETA / ATA, HH:mm & --:--)
  console.log('[1] Inbound STA / ETA / ATA Formatting');
  const arrivalWithAll = makeFlight({
    scheduledOnblockTime: '2026-11-28T14:15:00+04:00',
    estimatedOnBlockTime: '2026-11-28T14:24:00+04:00',
    actualLandingTime: '2026-11-28T14:26:00+04:00',
  });
  const clockAll = getInboundArrivalClockBreakdown(arrivalWithAll);
  assertEqual(clockAll.sta, '14:15', 'STA formatted strictly as HH:mm');
  assertEqual(clockAll.eta, '14:24', 'ETA formatted strictly as HH:mm');
  assertEqual(clockAll.ata, '14:26', 'ATA formatted strictly as HH:mm');

  const arrivalMissing = makeFlight({
    scheduledOnblockTime: '2026-11-28T14:15:00+04:00',
    estimatedOnBlockTime: undefined,
    actualLandingTime: undefined,
    actualOnBlockTime: undefined,
  });
  const clockMissing = getInboundArrivalClockBreakdown(arrivalMissing);
  assertEqual(clockMissing.sta, '14:15', 'STA still resolves when ETA/ATA absent');
  assertEqual(clockMissing.eta, '--:--', 'Unavailable ETA displays --:--');
  assertEqual(clockMissing.ata, '--:--', 'Unavailable ATA displays --:--');
  assertEqual(formatClockOrPlaceholder('—'), '--:--', 'Dash converts cleanly to --:--');
  assertEqual(formatClockOrPlaceholder('19:05/28'), '19:05', 'HH:mm/DD strips day suffix cleanly');

  // 2. Connection Detail Selector: Both Flights + ALL OUTBOUND CONNECTIONS + Date Isolation
  console.log('\n[2] Action Plan Connection Detail & All Outbound Connections');
  ECCOperationsService.resetSyncForTesting();
  ECCOperationsService.clearActionPlans();

  const liveInboundNov28 = makeFlight({
    flightNumber: 'EK0502',
    origin_iata: 'BOM',
    originName: 'Mumbai',
    scheduledOnblockTime: '2026-11-28T14:20:00+04:00',
    estimatedOnBlockTime: '2026-11-28T14:32:00+04:00',
    gateNumber: 'B18',
    aircraftParkingPosition: 'B18',
    flightStatus: 'Estimated',
  });
  const liveOutboundBkk = makeFlight({
    flightNumber: 'EK0384',
    arrivalDepartureFlag: 'D',
    aviation: 'departure',
    origin_iata: 'DXB',
    destination_iata: 'BKK',
    destinationName: 'Bangkok',
    scheduledoffblockTime: '2026-11-28T15:30:00+04:00',
    estimatedOffBlockTime: '2026-11-28T15:35:00+04:00',
    gateNumber: 'A12',
    aircraftParkingPosition: 'A12',
    flightStatus: 'Boarding',
  });
  const liveOutboundSyd = makeFlight({
    flightNumber: 'EK0414',
    arrivalDepartureFlag: 'D',
    aviation: 'departure',
    origin_iata: 'DXB',
    destination_iata: 'SYD',
    destinationName: 'Sydney',
    scheduledoffblockTime: '2026-11-28T16:15:00+04:00',
    estimatedOffBlockTime: '2026-11-28T16:20:00+04:00',
    gateNumber: 'B04',
    aircraftParkingPosition: 'B04',
    flightStatus: 'Gate Open',
  });

  ECCOperationsService.importActionPlan([
    {
      id: 'ap-detail-1',
      inboundFlight: 'EK502',
      origin: 'BOM',
      sta: '14:20/28',
      etaAta: '14:32/28',
      outboundFlight: 'EK384',
      destination: 'BKK',
      std: '15:30/28',
      etdCtd: '15:35/28',
      outboundGate: 'A12',
      paxCount: 14,
      classY: 14,
      connTime: '00:55',
      connectionMinutes: 55,
      statusText: 'RUSH',
      date: '2026-11-28',
    },
    {
      id: 'ap-detail-2',
      inboundFlight: 'EK0502',
      origin: 'BOM',
      sta: '14:20/28',
      etaAta: '14:32/28',
      outboundFlight: 'EK414',
      destination: 'SYD',
      std: '16:15/28',
      etdCtd: '16:20/28',
      outboundGate: 'B04',
      paxCount: 22,
      classJ: 4,
      classY: 18,
      connTime: '01:43',
      connectionMinutes: 103,
      statusText: 'CONNECT',
      date: '2026-11-28',
    },
    // Different operational date — must be excluded
    {
      id: 'ap-detail-nextday',
      inboundFlight: 'EK502',
      origin: 'BOM',
      sta: '14:20/29',
      outboundFlight: 'EK354',
      destination: 'SIN',
      std: '16:10/29',
      paxCount: 9,
      date: '2026-11-29',
    },
  ]);

  const plans = ECCOperationsService.getActionPlans();
  const clickedPlan = plans.find((p) => p.id === 'ap-detail-1')!;
  const detail = selectActionPlanConnectionDetail(
    clickedPlan,
    [liveInboundNov28, liveOutboundBkk, liveOutboundSyd],
    Date.UTC(2026, 10, 28, 10, 10, 0)
  );

  assertEqual(detail.totalConnections, 2, 'Retrieves all 2 Nov 28 outbound connections for EK0502 without Nov 29 or duplicates');
  assertEqual(detail.totalPassengers, 36, 'Sums total passengers across all matching outbound connections (14 + 22 = 36)');
  assertEqual(detail.urgentCount, 1, 'Detects 1 urgent connection using existing operational priority rules');
  assertEqual(detail.selectedConnection?.recordId, 'ap-detail-1', 'Selected connection recordId matches clicked Action Plan record');
  assertEqual(detail.selectedConnection?.outbound.displayFlight, 'EK 384', 'Selected outbound connection matches clicked live flight');
  assertEqual(detail.selectedConnection?.inbound.gateDisplay, 'B18', 'Inbound uses authorized live gate');
  assertEqual(detail.selectedConnection?.outbound.gateDisplay, 'A12', 'Outbound uses authorized live gate');

  // 3. Light Mode Pink Removal & Theme Compliance
  console.log('\n[3] Light Mode Pink Removal, Sticky CSS & Compliance Audit');
  const followUpSrc = fs.readFileSync(
    path.resolve(ROOT_DIR, 'src/components/operations/OperationsFollowUpCenter.tsx'),
    'utf-8'
  );
  assert(
    followUpSrc.includes(":is([data-theme='dxb-light'], .theme-dxb-light) [data-action-plan-sticky-stage] tbody tr[data-action-plan-row-state=\"tight\"]"),
    'OperationsFollowUpCenter defines Light Mode sticky tight-connect amber override'
  );
  assert(
    followUpSrc.includes("isLight") && followUpSrc.includes("bg-amber-100/80"),
    'Tight-connect rows use warm amber/soft yellow highlight in Light Mode instead of pink'
  );

  const filesToAudit = [
    'src/components/flight-details/InboundArrivalTimingBlock.tsx',
    'src/components/flight-details/ActionPlanConnectionDetailView.tsx',
    'src/components/flight-details/FlightActionPlanTab.tsx',
    'src/components/operations/ActionPlanConnectionDetailModal.tsx',
    'src/components/FlightDetailsModal.tsx',
  ];
  for (const relPath of filesToAudit) {
    const content = fs.readFileSync(path.resolve(ROOT_DIR, relPath), 'utf-8');
    const scan = ThemeComplianceScanner.scanFileContent(relPath, content);
    assertEqual(scan.violations.length, 0, `${relPath} passes ThemeComplianceScanner with 0 violations`);
    assert(scan.connection.usesHook, `${relPath} is hooked to useDXBTheme()`);
  }

  ECCOperationsService.resetSyncForTesting();
  ECCOperationsService.clearActionPlans();

  console.log(`\nSUMMARY: ${passed} PASSED, ${failed} FAILED\n`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error('Test failed with error:', err);
  process.exit(1);
});
