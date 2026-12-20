import fs from 'fs';
import path from 'path';
import { createGateChangeMonitor, toDxbDateString } from '../services/GateChangeMonitorService';
import {
  eventMatchesGateMonitorScope,
  eventMatchesShiftScope,
  describeGateMonitorScope,
  describeShiftScope,
  isTerminalFlightStatus,
  isActiveGateChangeAlert,
  consolidateActiveGateAlerts,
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

const TEST_SCHEDULED_ONBLOCK = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

function flight(overrides: Record<string, any> = {}) {
  return {
    aodbUniqueField: 'TEST-EK38-A-20261219',
    flightNumber: 'EK 38',
    arrivalDepartureFlag: 'A',
    origin_iata: 'LHR',
    destination_iata: 'DXB',
    aircraftTerminal: '3',
    scheduledOnblockTime: TEST_SCHEDULED_ONBLOCK,
    flightStatus: 'Estimated',
    aircraftParkingPosition: 'B08',
    gateNumber: 'G08',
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
    const changeEvents = monitor.processFlights([flight({ aircraftParkingPosition: 'B24', gateNumber: 'G24', lastUpdated: '2026-12-19T06:15:00Z' })]);
    assert(changeEvents.length === 1, 'One gate change event is created');
    const event1 = changeEvents[0];
    assert(event1.previousStand === 'B08' && event1.newStand === 'B24', 'Old and new gates are recorded as B08 -> B24');
    assert(event1.operation === 'ARRIVAL' && event1.flightNumber === 'EK38', 'Event identifies arrival flight EK38');
    assert(event1.changeSequence === 1, 'First change sequence is 1');
    assert(event1.scheduledTime === TEST_SCHEDULED_ONBLOCK, 'Event stores scheduled time for shift-window filtering');
    assert(event1.previousGate === 'G08' && event1.newGate === 'G24', 'Event stores genuine gate change G08 -> G24');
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
    const changeEvents2 = monitor.processFlights([flight({ aircraftParkingPosition: 'B18', gateNumber: 'G18', lastUpdated: '2026-12-19T06:30:00Z' })]);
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
    const afterRestart = restarted.processFlights([flight({ aircraftParkingPosition: 'B18', gateNumber: 'G18', lastUpdated: '2026-12-19T06:45:00Z' })]);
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

    console.log('\n[11] Old events and snapshots are pruned and archived; polling can ask for updates only');
    const archiveFile = tmpFile.replace(/\.json$/i, '') + '-archive.jsonl';
    assert(toDxbDateString('2026-12-19T21:00:00Z') === '2026-12-20', 'DXB date maps 21:00 UTC to next day');
    const beforePruneCount = restarted.getEvents().length;
    assert(beforePruneCount === 3, `Expected 3 events before prune (got ${beforePruneCount})`);
    const pruneResult = restarted.pruneOldData(Date.parse('2026-12-30T00:00:00Z'));
    assert(pruneResult.archivedEvents === 3, `All 3 stale events are archived (got ${pruneResult.archivedEvents})`);
    assert(restarted.getEvents().length === 0, 'Pruned events are removed from live state');
    assert(restarted.getSnapshots().length === 0, 'Stale snapshots are removed from live state');
    assert(fs.existsSync(archiveFile), 'Archive file is written for pruned events');
    const archiveLines = fs.existsSync(archiveFile) ? fs.readFileSync(archiveFile, 'utf-8').trim().split('\n').filter(Boolean) : [];
    assert(archiveLines.length === 3, `Archive keeps one JSON line per pruned event (got ${archiveLines.length})`);
    const archivedEvents = restarted.getEvents({ lifecycle: 'ARCHIVED' });
    assert(archivedEvents.length === 3, `Lifecycle filter ARCHIVED reads archived events (got ${archivedEvents.length})`);
    assert(archivedEvents.every((e) => e.lifecycle === 'ARCHIVED'), 'Archived events carry ARCHIVED lifecycle');
    const archivedSummaryCount = restarted.getSummary('u1').lifecycleCounts.ARCHIVED;
    assert(archivedSummaryCount === 3, `Summary ARCHIVED count reads archive file records (got ${archivedSummaryCount})`);

    restarted.processFlights([flight({ aircraftParkingPosition: 'C01' })]);
    const incrementalEvent = restarted.processFlights([flight({ aircraftParkingPosition: 'C09', lastUpdated: '2026-12-30T01:00:00Z' })]);
    assert(incrementalEvent.length === 1, 'New change is detected after prune');
    const sinceBeforeDetect = new Date(Date.parse(incrementalEvent[0].detectedAt) - 1000).toISOString();
    const sinceAfterDetect = new Date(Date.parse(incrementalEvent[0].detectedAt) + 1).toISOString();
    const sinceResult = restarted.getEvents({ since: sinceBeforeDetect });
    assert(sinceResult.length === 1 && sinceResult[0].eventId === incrementalEvent[0].eventId, 'since filter returns the new event');
    assert(restarted.getEvents({ since: sinceAfterDetect }).length === 0, 'since filter skips unchanged older events');
    await new Promise((resolve) => setTimeout(resolve, 15));
    restarted.acknowledge(incrementalEvent[0].eventId, 'user-A', 'Operator A');
    assert(restarted.getEvents({ since: sinceAfterDetect }).some((e) => e.eventId === incrementalEvent[0].eventId), 'since filter returns events acknowledged after the since time');
    assert(restarted.getEvents({ limit: 1 }).length === 1, 'limit caps the number of returned events');

    console.log('\n[12] Terminal flights do not alert; repeated changes are removed');
    const extraFile = path.resolve(process.cwd(), `gate-monitor-extra-test-${process.pid}.json`);
    try {
      if (fs.existsSync(extraFile)) fs.unlinkSync(extraFile);
      const mon = createGateChangeMonitor(extraFile);
      assert(isTerminalFlightStatus('Departed') === true, 'Departed is a terminal status');
      assert(isTerminalFlightStatus('Cancelled') === true, 'Cancelled is a terminal status');
      assert(isTerminalFlightStatus('Landed 12:30') === true, 'Landed is a terminal status');
      assert(isTerminalFlightStatus('Estimated') === false, 'Estimated is not a terminal status');
      assert(isTerminalFlightStatus('Boarding') === false, 'Boarding is not a terminal status');

      mon.processFlights([flight({ aodbUniqueField: 'TEST-EK100-A-20261219', flightNumber: 'EK 100', aircraftParkingPosition: 'B01' })]);
      const terminalChange = mon.processFlights([flight({ aodbUniqueField: 'TEST-EK100-A-20261219', flightNumber: 'EK 100', aircraftParkingPosition: 'B02', flightStatus: 'Departed' })]);
      assert(terminalChange.length === 0, 'Departed flight gate change creates no alert event');
      assert(mon.getEvents().length === 0, 'No event is stored for departed flight');

      mon.processFlights([flight({ aodbUniqueField: 'TEST-EK101-A-20261219', flightNumber: 'EK 101', aircraftParkingPosition: 'C01' })]);
      const preCancelEvent = mon.processFlights([flight({ aodbUniqueField: 'TEST-EK101-A-20261219', flightNumber: 'EK 101', aircraftParkingPosition: 'C02' })]);
      assert(preCancelEvent.length === 1 && preCancelEvent[0].flightStatus === 'Estimated', 'Active flight change event stores flight status');
      mon.processFlights([flight({ aodbUniqueField: 'TEST-EK101-A-20261219', flightNumber: 'EK 101', aircraftParkingPosition: 'C02', flightStatus: 'Cancelled' })]);
      const storedCancel = mon.getEvents().find((e) => e.flightNumber === 'EK101');
      assert(storedCancel?.flightStatus === 'Cancelled', 'Stored event picks up terminal flight status from the feed');

      mon.processFlights([flight({ aodbUniqueField: 'TEST-EK102-A-20261219', flightNumber: 'EK 102', aircraftParkingPosition: 'D01' })]);
      const firstFlap = mon.processFlights([flight({ aodbUniqueField: 'TEST-EK102-A-20261219', flightNumber: 'EK 102', aircraftParkingPosition: 'D02' })]);
      assert(firstFlap.length === 1, 'First change D01 -> D02 creates one event');
      const revertFlap = mon.processFlights([flight({ aodbUniqueField: 'TEST-EK102-A-20261219', flightNumber: 'EK 102', aircraftParkingPosition: 'D01' })]);
      assert(revertFlap.length === 1, 'Flipping back is a genuine transition and is recorded in history');
      assert(mon.getEvents().filter((e) => e.flightNumber === 'EK102').length === 2, 'Both transitions stay in history');
      const repeatFlap = mon.processFlights([flight({ aodbUniqueField: 'TEST-EK102-A-20261219', flightNumber: 'EK 102', aircraftParkingPosition: 'D02' })]);
      assert(repeatFlap.length === 1, 'Repeated transition is not dropped by a cooldown');
      assert(mon.getEvents().filter((e) => e.flightNumber === 'EK102').length === 3, 'All three genuine transitions are kept in history');
    } finally {
      try {
        if (fs.existsSync(extraFile)) fs.unlinkSync(extraFile);
        const extraArchive = extraFile.replace(/\.json$/i, '') + '-archive.jsonl';
        if (fs.existsSync(extraArchive)) fs.unlinkSync(extraArchive);
      } catch {}
    }
    console.log('\n[13] Active alerts: gate-only, non-terminal; scoped filters, consolidation and pagination');
    const nowRef = Date.parse('2026-12-20T09:00:00Z');
    const baseActive = { flightNumber: 'EK1', detectedAt: '2026-12-20T08:30:00Z', scheduledTime: '2026-12-20T10:00:00Z', flightStatus: 'Estimated' };
    assert(isActiveGateChangeAlert({ ...baseActive, previousGate: 'C05', newGate: 'C12' }, nowRef) === true, 'Genuine gate change is active');
    assert(isActiveGateChangeAlert({ ...baseActive, previousGate: 'A06', newGate: 'A06', previousStand: 'G16', newStand: 'G08' } as any, nowRef) === false, 'Stand-only change is not an active gate alert');
    assert(isActiveGateChangeAlert({ ...baseActive, previousGate: 'C05', newGate: 'C12', flightStatus: 'Departed' }, nowRef) === false, 'Departed flight is not an active gate alert');
    assert(isActiveGateChangeAlert({ ...baseActive, previousGate: 'C05', newGate: 'C12', flightStatus: '' }, nowRef) === true, 'Missing status does not hide a genuine gate change');
    assert(isActiveGateChangeAlert({ ...baseActive, previousGate: '', newGate: 'C12' }, nowRef) === true, 'Unassigned gate to new gate is a genuine gate change');

    const scopeFile = path.resolve(process.cwd(), `gate-monitor-scope-test-${process.pid}.json`);
    try {
      if (fs.existsSync(scopeFile)) fs.unlinkSync(scopeFile);
      const scopeMon = createGateChangeMonitor(scopeFile);
      const activeSched = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      scopeMon.processFlights([flight({ aodbUniqueField: 'SC-EK1', flightNumber: 'EK 1', aircraftTerminal: '3', gateNumber: 'G01', aircraftParkingPosition: 'S01', scheduledOnblockTime: activeSched })]);
      scopeMon.processFlights([flight({ aodbUniqueField: 'SC-EK1', flightNumber: 'EK 1', aircraftTerminal: '3', gateNumber: 'G02', aircraftParkingPosition: 'S01', scheduledOnblockTime: activeSched })]);
      scopeMon.processFlights([flight({ aodbUniqueField: 'SC-FZ2', flightNumber: 'FZ 2', aircraftTerminal: '2', gateNumber: 'H01', aircraftParkingPosition: 'T01', scheduledOnblockTime: activeSched })]);
      scopeMon.processFlights([flight({ aodbUniqueField: 'SC-FZ2', flightNumber: 'FZ 2', aircraftTerminal: '2', gateNumber: 'H01', aircraftParkingPosition: 'T02', scheduledOnblockTime: activeSched })]);
      const allEvents = scopeMon.getEvents();
      assert(allEvents.length === 2, `Gate and stand events stored separately (got ${allEvents.length})`);
      const active = scopeMon.getEvents({ activeOnly: true, shift: 'ALL' });
      assert(active.length === 1 && active[0].flightNumber === 'EK1', 'activeOnly returns only genuine gate change events');
      const ekT3 = scopeMon.getEvents({ airline: 'EK', terminal: '3', shift: 'ALL' });
      assert(ekT3.every((e) => e.flightNumber === 'EK1'), 'Airline and terminal filter combine on API');
      const fzT2 = scopeMon.getEvents({ airline: 'FZ', terminal: '2', shift: 'ALL' });
      assert(fzT2.length === 1 && fzT2[0].flightNumber === 'FZ2', 'FZ Terminal 2 filter returns FZ event only');
      const page1 = scopeMon.getEvents({ page: 1, pageSize: 1 });
      const page2 = scopeMon.getEvents({ page: 2, pageSize: 1 });
      assert(page1.length === 1 && page2.length === 1 && page1[0].eventId !== page2[0].eventId, 'Pagination returns distinct pages');

      // Repeated gate changes for one flight: one active notification, full history.
      scopeMon.processFlights([flight({ aodbUniqueField: 'SC-CON', flightNumber: 'EK 9', aircraftTerminal: '3', gateNumber: 'C05', aircraftParkingPosition: 'S09', scheduledOnblockTime: activeSched })]);
      scopeMon.processFlights([flight({ aodbUniqueField: 'SC-CON', flightNumber: 'EK 9', aircraftTerminal: '3', gateNumber: 'C12', aircraftParkingPosition: 'S09', scheduledOnblockTime: activeSched })]);
      scopeMon.processFlights([flight({ aodbUniqueField: 'SC-CON', flightNumber: 'EK 9', aircraftTerminal: '3', gateNumber: 'C08', aircraftParkingPosition: 'S09', scheduledOnblockTime: activeSched })]);
      scopeMon.processFlights([flight({ aodbUniqueField: 'SC-CON', flightNumber: 'EK 9', aircraftTerminal: '3', gateNumber: 'C15', aircraftParkingPosition: 'S09', scheduledOnblockTime: activeSched })]);
      const conEvents = scopeMon.getEvents({ flight: 'EK9' });
      assert(conEvents.length === 3, `All three genuine transitions are kept in history (got ${conEvents.length})`);
      const groups = consolidateActiveGateAlerts(conEvents);
      assert(groups.length === 1, 'Repeated gate changes for one flight form one active notification');
      assert(groups[0].originalGate === 'C05' && groups[0].latestGate === 'C15', 'Notification shows original gate C05 and latest gate C15');
      assert(groups[0].changeCount === 3, 'Notification shows change count 3');
      assert(groups[0].lastDetectedAt === groups[0].events[2].detectedAt, 'Notification shows last update time of latest transition');
      const activeCon = scopeMon.getEvents({ activeOnly: true, airline: 'EK', terminal: '3', shift: 'ALL' });
      assert(activeCon.filter((e) => e.flightNumber === 'EK9').length === 3, 'Active API still returns every transition for audit');

      // Global pending (summary) uses the same active gate-change rules: stand-only and non-active excluded.
      const scopeSummary = scopeMon.getSummary('viewer-x');
      assert(scopeSummary.pendingAcknowledgements === 4, `Summary pending counts active gate changes only for that user (got ${scopeSummary.pendingAcknowledgements})`);
      scopeMon.acknowledge(conEvents[0].eventId, 'viewer-x', 'Viewer X');
      assert(scopeMon.getSummary('viewer-x').pendingAcknowledgements === 3, 'Summary pending drops by one after user acknowledgement');
      assert(scopeMon.getSummary('viewer-y').pendingAcknowledgements === 4, 'Summary pending stays for another user');
      assert(
        scopeMon.getSummary('viewer-y', { airline: 'EK', terminal: '3', shift: 'ALL' }).pendingAcknowledgements === 4,
        'Summary pending with matching scope equals the scoped active gate total'
      );
      assert(
        scopeMon.getSummary('viewer-y', { airline: 'FZ', terminal: '3', shift: 'ALL' }).pendingAcknowledgements === 0,
        'Summary pending applies airline and terminal scope filters'
      );

      const activeLifecycleEvents = scopeMon.getEvents({ lifecycle: 'ACTIVE', shift: 'ALL' });
      assert(activeLifecycleEvents.length === 1, `ACTIVE lifecycle holds latest pending gate change per flight (got ${activeLifecycleEvents.length})`);
      assert(
        activeLifecycleEvents.every((e) => (e.previousGate || '') !== (e.newGate || '')),
        'ACTIVE lifecycle contains gate changes only'
      );
      assert(
        !activeLifecycleEvents.some((e) => e.flightNumber === 'FZ2'),
        'Stand-only change is not ACTIVE'
      );
      const farScheduled = new Date(Date.now() + 10 * 60 * 60 * 1000).toISOString();
      scopeMon.processFlights([flight({ aodbUniqueField: 'SC-FUT', flightNumber: 'EK 77', aircraftTerminal: '3', gateNumber: 'K01', aircraftParkingPosition: 'S21', scheduledOnblockTime: farScheduled })]);
      scopeMon.processFlights([flight({ aodbUniqueField: 'SC-FUT', flightNumber: 'EK 77', aircraftTerminal: '3', gateNumber: 'K02', aircraftParkingPosition: 'S21', scheduledOnblockTime: farScheduled })]);
      const futureEvents = scopeMon.getEvents({ flight: 'EK77', shift: 'ALL' });
      assert(futureEvents.length === 1 && futureEvents[0].lifecycle === 'EXPIRED', 'Out-of-window gate change is not ACTIVE');
      assert(scopeMon.getEvents({ lifecycle: 'ACTIVE', shift: 'ALL' }).every((e) => e.flightNumber !== 'EK77'), 'Out-of-window event is excluded from ACTIVE filter');
    } finally {
      try {
        if (fs.existsSync(scopeFile)) fs.unlinkSync(scopeFile);
        const scopeArchive = scopeFile.replace(/\.json$/i, '') + '-archive.jsonl';
        if (fs.existsSync(scopeArchive)) fs.unlinkSync(scopeArchive);
      } catch {}
    }

    console.log('\n[14] Lifecycle states and safe migration with verified backup');
    const migFile = path.resolve(process.cwd(), `gate-monitor-migration-test-${process.pid}.json`);
    try {
      const nowIso = new Date().toISOString();
      const earlierIso = new Date(Date.now() - 60000).toISOString();
      const futureSched = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
      const pastSched = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
      const baseEvent = {
        operation: 'DEPARTURE' as const,
        operationalDate: '2026-12-20',
        origin: 'DXB',
        destination: 'LHR',
        previousStand: 'S01',
        newStand: 'S01',
        terminal: '3',
        sourceEventTime: nowIso,
        sourceSystem: 'legacy',
        sourceRecordId: 'R',
        sourceVersion: '1',
        changeSequence: 1,
        notificationStatus: 'PENDING',
        acknowledgements: [] as any[],
      };
      const legacyState = {
        schemaVersion: 1,
        snapshots: {},
        sequenceByKey: {},
        updatedAt: nowIso,
        lastFeedAt: nowIso,
        lastSaveAt: nowIso,
        lastExcelExportAt: '',
        lastProcessingError: '',
        events: [
          { ...baseEvent, eventId: 'L-ARCH', identityKey: 'K-ARCH', flightNumber: 'EK10', scheduledTime: pastSched, previousGate: 'A01', newGate: 'A02', detectedAt: earlierIso, lifecycle: 'ARCHIVED' },
          { ...baseEvent, eventId: 'L-ACK', identityKey: 'K-ACK', flightNumber: 'EK11', scheduledTime: futureSched, previousGate: 'B01', newGate: 'B02', detectedAt: nowIso, notificationStatus: 'ACKNOWLEDGED', acknowledgements: [{ ackId: 'A1', eventId: 'L-ACK', userId: 'u1', userName: 'Operator', acknowledgedAt: nowIso }] },
          { ...baseEvent, eventId: 'L-PAST', identityKey: 'K-PAST', flightNumber: 'EK12', scheduledTime: pastSched, previousGate: 'C01', newGate: 'C02', detectedAt: nowIso, flightStatus: 'Estimated' },
          { ...baseEvent, eventId: 'L-TERM', identityKey: 'K-TERM', flightNumber: 'EK13', scheduledTime: futureSched, previousGate: 'D01', newGate: 'D02', detectedAt: nowIso, flightStatus: 'Departed' },
          { ...baseEvent, eventId: 'L-OLD', identityKey: 'K-LIVE', flightNumber: 'EK14', scheduledTime: futureSched, previousGate: 'E01', newGate: 'E02', detectedAt: earlierIso, changeSequence: 1 },
          { ...baseEvent, eventId: 'L-NEW', identityKey: 'K-LIVE', flightNumber: 'EK14', scheduledTime: futureSched, previousGate: 'E02', newGate: 'E15', detectedAt: nowIso, changeSequence: 2 },
        ],
      };
      fs.writeFileSync(migFile, JSON.stringify(legacyState, null, 2), 'utf-8');
      const migMon = createGateChangeMonitor(migFile);
      const report = migMon.getMigrationReport();
      assert(!!report, 'Migration report is created for legacy schema');
      assert(report?.fromSchemaVersion === 1 && report?.toSchemaVersion === 2, 'Migration records schema change 1 -> 2');
      assert(report?.backupVerified === true, 'Backup is verified before migration');
      assert(!!report?.backupPath && fs.existsSync(report.backupPath), 'Backup file exists on disk');
      const backupEvents = fs.existsSync(report?.backupPath || '') ? JSON.parse(fs.readFileSync(report!.backupPath, 'utf-8')).events : [];
      assert(backupEvents.length === 6, 'Backup keeps all 6 original events');
      assert(report?.countsBefore.totalEvents === 6, 'Migration counts before: 6 events');
      assert(report?.countsBefore.snapshots === 0, 'Migration counts before: 0 snapshots');
      assert(report?.countsBefore.pendingStatus === 5 && report?.countsBefore.acknowledgedStatus === 1, 'Migration counts before: pending/acknowledged status');
      assert(report?.countsBefore.terminalPendingEvents === 1, 'Migration counts before: 1 terminal-status pending record');
      assert(report?.countsAfter.totalEvents === 6, 'Migration keeps all events after');
      assert(report?.countsAfter.byLifecycle.ACTIVE === 1, 'Migration classifies 1 ACTIVE event');
      assert(report?.countsAfter.byLifecycle.ACKNOWLEDGED === 1, 'Migration classifies 1 ACKNOWLEDGED event');
      assert(report?.countsAfter.byLifecycle.SUPERSEDED === 1, 'Migration classifies 1 SUPERSEDED event');
      assert(report?.countsAfter.byLifecycle.EXPIRED === 2, 'Migration classifies 2 EXPIRED events');
      assert(report?.countsAfter.byLifecycle.ARCHIVED === 1, 'Migration preserves 1 ARCHIVED event');
      assert(migMon.getEvents({ lifecycle: 'EXPIRED' }).length === 2, 'Lifecycle filter returns EXPIRED events');
      assert(migMon.getSummary('u1').lifecycleCounts.ACTIVE === 1, 'Summary exposes lifecycle counts');
      const reloaded = createGateChangeMonitor(migFile);
      assert(reloaded.getSummary('u1').lifecycleCounts.SUPERSEDED === 1, 'Migrated file reloads with lifecycle states');
    } finally {
      try {
        const dir = path.dirname(migFile);
        const base = path.basename(migFile).replace(/\.json$/i, '');
        for (const name of fs.readdirSync(dir)) {
          if (name.startsWith(`${base}.backup-`)) fs.unlinkSync(path.join(dir, name));
        }
        if (fs.existsSync(migFile)) fs.unlinkSync(migFile);
        const migArchive = migFile.replace(/\.json$/i, '') + '-archive.jsonl';
        if (fs.existsSync(migArchive)) fs.unlinkSync(migArchive);
      } catch {}
    }
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      const archiveFile = tmpFile.replace(/\.json$/i, '') + '-archive.jsonl';
      if (fs.existsSync(archiveFile)) fs.unlinkSync(archiveFile);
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
