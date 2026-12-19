import fs from 'fs';
import path from 'path';
import { createGateChangeMonitor } from '../services/GateChangeMonitorService';
import {
  eventMatchesGateMonitorScope,
  eventMatchesShiftScope,
  describeGateMonitorScope,
  describeShiftScope,
} from '../utils/gateChangeScopeFilter';

let passed = 0;
let failed = 0;

function assert(condition: unknown, message: string): void {
  if (condition) {
    passed++;
    console.log(`✅ ${message}`);
  } else {
    failed++;
    console.log(`❌ ASSERTION FAILED: ${message}`);
  }
}

function flight(overrides: Record<string, any> = {}) {
  return {
    aodbUniqueField: 'TEST-EK38-A-20261219',
    flightNumber: 'EK 38',
    arrivalDepartureFlag: 'A',
    origin_iata: 'LHR',
    destination_iata: 'DXB',
    aircraftTerminal: '3',
    scheduledOnblockTime: '2026-12-19T10:00:00Z',
    flightStatus: 'Estimated',
    aircraftParkingPosition: 'B08',
    gateNumber: undefined,
    lastUpdated: '2026-12-19T06:00:00Z',
    ...overrides,
  };
}

async function run(): Promise<void> {
  const tmpFile = path.resolve(process.cwd(), `gate-monitor-test-${process.pid}.json`);
  try {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);

    console.log('\n[1] First observation establishes baseline without false alert');
    const monitor = createGateChangeMonitor(tmpFile);
    const baselineEvents = monitor.processFlights([flight()]);
    assert(baselineEvents.length === 0, 'Initial assignment creates no gate-change notification');
    const baselineSummary = monitor.getSummary('user-A');
    assert(baselineSummary.totalMonitored === 1, 'Baseline flight snapshot is saved');
    assert(baselineSummary.gateChangesDetected === 0, 'No gate change is recorded at baseline');

    console.log('\n[2] Gate change B08 -> B24 creates immutable event and pending alert');
    const changeEvents = monitor.processFlights([flight({ aircraftParkingPosition: 'B24', lastUpdated: '2026-12-19T06:15:00Z' })]);
    assert(changeEvents.length === 1, 'One gate change event is created');
    const event1 = changeEvents[0];
    assert(event1.previousStand === 'B08' && event1.newStand === 'B24', 'Old and new gates are recorded as B08 -> B24');
    assert(event1.operation === 'ARRIVAL' && event1.flightNumber === 'EK38', 'Event identifies arrival flight EK38');
    assert(event1.changeSequence === 1, 'First change sequence is 1');
    assert(event1.scheduledTime === '2026-12-19T10:00:00Z', 'Event stores scheduled time for shift-window filtering');
    assert(monitor.getSummary('user-A').pendingAcknowledgements === 1, 'Pending acknowledgement count is 1 for user-A');
    assert(monitor.getSummary('user-B').pendingAcknowledgements === 1, 'Pending acknowledgement count is 1 for user-B');

    console.log('\n[3] Acknowledged closes alert for one user and keeps history');
    const ackResult = monitor.acknowledge(event1.eventId, 'user-A', 'Operator A');
    assert(ackResult.success === true, 'Acknowledgement succeeds');
    assert(monitor.getSummary('user-A').pendingAcknowledgements === 0, 'Alert is closed for acknowledging user-A');
    assert(monitor.getSummary('user-B').pendingAcknowledgements === 1, 'Alert stays pending for user-B');
    assert(monitor.getEvents().length === 1, 'Historical event remains after acknowledgement');
    assert(monitor.getSummary('user-A').acknowledgedChanges === 1, 'Acknowledgement is counted');
    const duplicateAck = monitor.acknowledge(event1.eventId, 'user-A', 'Operator A');
    assert(duplicateAck.success === true, 'Duplicate acknowledgement is idempotent');
    assert(monitor.getEvents()[0].acknowledgements.length === 1, 'No duplicate acknowledgement record is added');

    console.log('\n[4] Second gate change B24 -> B18 creates a new event');
    const changeEvents2 = monitor.processFlights([flight({ aircraftParkingPosition: 'B18', lastUpdated: '2026-12-19T06:30:00Z' })]);
    assert(changeEvents2.length === 1, 'Second gate change creates one new event');
    assert(changeEvents2[0].changeSequence === 2, 'Second change sequence is 2');
    assert(monitor.getEvents().length === 2, 'Both gate changes are kept in history');
    assert(monitor.getEvents().find((e) => e.eventId === event1.eventId)?.acknowledgements.length === 1, 'Previous acknowledgement is unchanged');
    assert(monitor.getSummary('user-A').pendingAcknowledgements === 1, 'New change is pending for user-A again');

    console.log('\n[5] Restart restores snapshots, events and pending alerts without duplicates');
    const restarted = createGateChangeMonitor(tmpFile);
    assert(restarted.getSummary('user-A').totalMonitored === 1, `Flight snapshot restored after restart (monitored=${restarted.getSummary('user-A').totalMonitored})`);
    assert(restarted.getEvents().length === 2, `Both events restored after restart (events=${restarted.getEvents().length}, fileEvents=${JSON.parse(fs.readFileSync(tmpFile, 'utf-8')).events.length})`);
    assert(restarted.getSummary('user-A').pendingAcknowledgements === 1, 'Pending alert restored after restart');
    const afterRestart = restarted.processFlights([flight({ aircraftParkingPosition: 'B18', lastUpdated: '2026-12-19T06:45:00Z' })]);
    assert(afterRestart.length === 0, 'Same assignment after restart creates no duplicate notification');
    assert(restarted.getSummary('user-B').pendingAcknowledgements === 2, 'Both changes remain pending for user-B');

    console.log('\n[6] Feed outage / empty assignment does not fabricate a change');
    const outage = restarted.processFlights([flight({ aircraftParkingPosition: '', gateNumber: '', lastUpdated: '2026-12-19T07:00:00Z' })]);
    assert(outage.length === 0, 'Empty assignment is ignored and does not create a false removal');
    assert(restarted.processFlights([]).length === 0, 'Empty feed creates no event');
    assert(restarted.getEvents().length === 2, 'History is unchanged after empty feed');

    console.log('\n[7] Departures are monitored too, with exact gate suffixes');
    const depBase = {
      aodbUniqueField: 'TEST-FZ1015-D-20261219',
      flightNumber: 'FZ 1015',
      arrivalDepartureFlag: 'D',
      origin_iata: 'DXB',
      destination_iata: 'TLV',
      aircraftTerminal: '2',
      scheduledoffblockTime: '2026-12-19T12:00:00Z',
      flightStatus: 'Estimated',
      gateNumber: 'F12',
      aircraftParkingPosition: 'E02',
      lastUpdated: '2026-12-19T07:00:00Z',
    };
    restarted.processFlights([depBase]);
    const depChanges = restarted.processFlights([{ ...depBase, gateNumber: 'B14B', lastUpdated: '2026-12-19T07:10:00Z' }]);
    assert(depChanges.length === 1, 'Departure gate change is detected');
    assert(depChanges[0].previousGate === 'F12' && depChanges[0].newGate === 'B14B', 'Gate suffix B14B is preserved');
    assert(depChanges[0].operation === 'DEPARTURE', 'Operation is DEPARTURE');

    console.log('\n[8] Excel export contains all three sheets and every record');
    const workbook = await restarted.buildExcelWorkbook();
    assert(workbook.worksheets.length === 3, 'Workbook has three worksheets');
    assert(workbook.getWorksheet('ALL FLIGHT RECORDS')?.rowCount === 3, 'ALL FLIGHT RECORDS has header + 2 flights');
    assert(workbook.getWorksheet('GATE CHANGE HISTORY')?.rowCount === 4, 'GATE CHANGE HISTORY has header + 3 changes');
    const ackSheet = workbook.getWorksheet('ACKNOWLEDGEMENT LOG');
    assert((ackSheet?.rowCount || 0) === 4, 'ACKNOWLEDGEMENT LOG has header + 3 rows');
    const ackValues = ackSheet?.getSheetValues() as any[];
    const ackText = JSON.stringify(ackValues);
    assert(ackText.includes('Operator A') && ackText.includes('user-A'), 'Acknowledgement log records user name and user ID');
    assert(ackText.includes('PENDING'), 'Acknowledgement log marks pending notifications');
    assert(restarted.getSummary('user-A').lastExcelExportAt !== '', 'Excel export time is recorded');

    console.log('\n[9] Gate change alerts follow Airline and Terminal filters');
    const ekT3 = { flightNumber: 'EK38', terminal: '3', origin: 'LHR', destination: 'DXB' };
    const ekT1 = { flightNumber: 'EK38', terminal: '1', origin: 'LHR', destination: 'DXB' };
    const fzT2 = { flightNumber: 'FZ1015', terminal: '2', origin: 'DXB', destination: 'TLV' };
    const baT1 = { flightNumber: 'BA106', terminal: '1', origin: 'LHR', destination: 'DXB' };
    const dwc = { flightNumber: 'EK1', terminal: 'DWC', origin: 'LHR', destination: 'DWC' };
    assert(eventMatchesGateMonitorScope(ekT3, 'EK', '3') === true, 'EK + Terminal 3 shows EK Terminal 3 change');
    assert(eventMatchesGateMonitorScope(fzT2, 'EK', '3') === false, 'EK + Terminal 3 hides FZ Terminal 2 change');
    assert(eventMatchesGateMonitorScope(ekT1, 'EK', '3') === false, 'EK + Terminal 3 hides EK Terminal 1 change');
    assert(eventMatchesGateMonitorScope(fzT2, 'EK_FZ', '2') === true, 'EK + FZ + Terminal 2 shows FZ Terminal 2 change');
    assert(eventMatchesGateMonitorScope(ekT3, 'EK', 'ALL') === true, 'EK + All Terminals shows EK Terminal 3 change');
    assert(eventMatchesGateMonitorScope(ekT3, 'ALL', '3') === true, 'All Airlines + Terminal 3 shows EK Terminal 3 change');
    assert(eventMatchesGateMonitorScope(fzT2, 'OTHERS', 'ALL') === false, 'Global Carriers hides FZ change');
    assert(eventMatchesGateMonitorScope(baT1, 'OTHERS', '1') === true, 'Global Carriers + Terminal 1 shows BA Terminal 1 change');
    assert(eventMatchesGateMonitorScope(dwc, 'EK', 'DWC') === true, 'EK + DWC shows DWC change');
    assert(eventMatchesGateMonitorScope(dwc, 'EK', '3') === false, 'EK + Terminal 3 hides DWC change');
    assert(describeGateMonitorScope('EK', '3') === 'Emirates (EK) · Terminal 3', 'Scope label shows Emirates (EK) · Terminal 3');

    console.log('\n[10] Gate change alerts follow the active DXB shift window (current day only)');
    // 2026-12-19 11:00 DXB = 07:00 UTC -> Morning Shift (05:00 DXB to 17:00 DXB)
    const refMorningDxb = Date.parse('2026-12-19T07:00:00Z');
    const todayMorning = { flightNumber: 'EK38', terminal: '3', scheduledTime: '2026-12-19T09:00:00Z' }; // 13:00 DXB
    const earlyMorning = { flightNumber: 'EK39', terminal: '3', scheduledTime: '2026-12-19T02:00:00Z' }; // 06:00 DXB
    const todayNight = { flightNumber: 'EK40', terminal: '3', scheduledTime: '2026-12-19T15:00:00Z' }; // 19:00 DXB
    const yesterday = { flightNumber: 'EK41', terminal: '3', scheduledTime: '2026-12-18T09:00:00Z' }; // yesterday 13:00 DXB
    const tomorrow = { flightNumber: 'EK42', terminal: '3', scheduledTime: '2026-12-20T09:00:00Z' }; // tomorrow 13:00 DXB
    assert(eventMatchesShiftScope(todayMorning, 'CURRENT', refMorningDxb) === true, 'CURRENT (auto Morning) includes today 13:00 DXB flight');
    assert(eventMatchesShiftScope(earlyMorning, 'CURRENT', refMorningDxb) === true, 'CURRENT (auto Morning) includes today 06:00 DXB flight');
    assert(eventMatchesShiftScope(todayNight, 'CURRENT', refMorningDxb) === false, 'CURRENT (auto Morning) excludes today Night Shift 19:00 DXB flight');
    assert(eventMatchesShiftScope(yesterday, 'CURRENT', refMorningDxb) === false, 'CURRENT excludes yesterday flight');
    assert(eventMatchesShiftScope(tomorrow, 'CURRENT', refMorningDxb) === false, 'CURRENT excludes tomorrow flight');
    assert(eventMatchesShiftScope(todayNight, 'NIGHT', refMorningDxb) === true, 'NIGHT shift includes today 19:00 DXB flight');
    assert(eventMatchesShiftScope(todayMorning, 'NIGHT', refMorningDxb) === false, 'NIGHT shift excludes today Morning 13:00 DXB flight');
    assert(eventMatchesShiftScope(yesterday, 'MORNING', refMorningDxb) === false, 'MORNING excludes yesterday flight');
    assert(eventMatchesGateMonitorScope(todayMorning, 'EK', '3', 'CURRENT', refMorningDxb) === true, 'EK + Terminal 3 + auto Morning includes today mid-shift EK flight');
    assert(eventMatchesGateMonitorScope(yesterday, 'EK', '3', 'CURRENT', refMorningDxb) === false, 'EK + Terminal 3 + auto Morning excludes yesterday EK flight');
    // 2026-12-19 02:00 DXB = 2026-12-18 22:00 UTC -> Night Shift window started yesterday 17:00 DXB and ends today 05:00 DXB
    const refNightEarlyDxb = Date.parse('2026-12-18T22:00:00Z');
    const nightBeforeMidnight = { flightNumber: 'EK43', terminal: '3', scheduledTime: '2026-12-18T18:00:00Z' }; // yesterday 22:00 DXB
    const nightAfterMidnight = { flightNumber: 'EK44', terminal: '3', scheduledTime: '2026-12-19T00:30:00Z' }; // today 04:30 DXB
    const yesterdayAfternoon = { flightNumber: 'EK45', terminal: '3', scheduledTime: '2026-12-18T10:00:00Z' }; // yesterday 14:00 DXB
    assert(eventMatchesShiftScope(nightBeforeMidnight, 'CURRENT', refNightEarlyDxb) === true, 'CURRENT night window includes yesterday 22:00 DXB flight inside night shift');
    assert(eventMatchesShiftScope(nightAfterMidnight, 'CURRENT', refNightEarlyDxb) === true, 'CURRENT night window includes today 04:30 DXB flight inside night shift');
    assert(eventMatchesShiftScope(yesterdayAfternoon, 'CURRENT', refNightEarlyDxb) === false, 'CURRENT night window excludes yesterday afternoon flight');
    assert(eventMatchesShiftScope(todayMorning, 'ALL', refMorningDxb) === true, 'ALL shift keeps every event');
    assert(describeShiftScope('CURRENT', refMorningDxb) === 'Morning Shift (05:00 DXB to 17:00 DXB)', 'Shift scope label shows auto Morning Shift window');
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {}
  }

  console.log(`\n========================================`);
  console.log(`Gate Change Monitor tests: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
