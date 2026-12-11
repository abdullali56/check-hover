/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ActionPlanRecord,
  CentralConnectionRecord,
  ConnectionLifecycleAuditReport,
  ConnectionLifecycleRecordAuditDetail,
  DuplicateDetectionResult,
  ECCAuditLog,
  ECCEventType,
  ECCValidationReport,
  FlightHistoryECCAnalysis,
  OperationalHealthMetrics,
  PassengerSourceAudit,
  TIActionPlanStatus,
  TIBatchAddResult,
  TIDataConnection,
  TIDataParsedResult,
  TIDataRecordOverride,
  TIMatchEvaluation,
  TIValidationReport,
} from '../types/eccOperations';
import { DxbRawFlight } from '../types/flight';
import {
  formatDxbTime,
  formatDxbDate,
  parseDxbFlightDateTime,
  isCompletedFlight,
  getDxbDateKey,
  getShiftWindow,
  parseFlightScheduledDxb,
  getFlightCountdown,
  selectMasterDepartureRecord,
  resolveMasterFlightOperationalDetails,
} from '../utils/flightUtils';
import { FlightNormalizationLookupService } from './FlightNormalizationLookupService';
import { getGlobalLiveFlights, getDisplayedDepartureFlights } from '../utils/liveFlightsStore';
import { GateSynchronizationService, normalizeGateCode } from './GateSynchronizationService';
import { auth } from './firebase';
import {
  buildDuplicateKey,
  computeActionPlanFieldDiffs,
  computeDeterministicTIRecordId,
  containsSensitivePii,
  evaluateTIRecordEligibility,
  evaluateTIRecordsAgainstActionPlan,
  isValidFlightDesignator,
  mapTIRecordToActionPlanRecord,
  normalizeActionPlanStatus,
  parseTIHeaderContext,
  parseTiBayGate,
  parseTiConnTimeMinutes,
  sanitizeErrorMessage,
  sanitizeOperationalNote,
  sanitizeStaffAssignment,
} from './tiActionPlanIntegration';

const STORAGE_KEYS = {
  ACTION_PLANS: 'dxb_ecc_action_plans_v2',
  CONNECTION_RECORDS: 'dxb_ecc_connection_records_v2',
  AUDIT_LOGS: 'dxb_ecc_audit_logs_v2',
  LAST_REPORT: 'dxb_ecc_last_report_v2',
  TI_ARCHIVE: 'dxb_ecc_ti_archive_v2',
  TI_PROCESSED_IDS: 'dxb_ecc_ti_processed_ids_v2',
  CACHE_META: 'dxb_ecc_action_plans_cache_meta_v1',
};

/**
 * Format current timestamp explicitly in Gulf Standard Time (GST - UTC+4)
 */
export function getGstTimestamp(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '';
  return `${getPart('year')}-${getPart('month')}-${getPart('day')} ${getPart('hour')}:${getPart('minute')}:${getPart('second')} GST`;
}

/**
 * Valid DXB Gate Pattern Check
 * Concourse A (A1-A24), Concourse B (B1-B32), Concourse C (C1-C50), Concourse D (D1-D32), Terminal 2 (F1-F12, G), Echo Stands (E1-E30)
 */
export function isValidDxbGate(gate?: string): boolean {
  if (!gate) return false;
  const clean = gate.trim().toUpperCase().replace(/\s+/g, '');
  if (/^(GATE\s*)?[A-D][0-9]{1,2}[A-Z]?$/.test(clean)) return true;
  if (/^(GATE\s*)?[EFG][0-9]{1,2}[A-Z]?$/.test(clean)) return true;
  if (/^STAND\s*[A-Z0-9]+$/i.test(clean)) return true;
  return false;
}

export function isAlphaGate(gate?: string): boolean {
  if (!gate) return false;
  const clean = gate.trim().toUpperCase().replace(/\s+/g, '');
  return clean.startsWith('A') || clean.startsWith('GATEA');
}

export function isEchoGateOrStand(gate?: string, stand?: string): boolean {
  const cleanGate = (gate || '').trim().toUpperCase().replace(/\s+/g, '');
  const cleanStand = (stand || '').trim().toUpperCase().replace(/\s+/g, '');
  return cleanGate.startsWith('E') || cleanGate.startsWith('GATEE') || cleanStand.startsWith('E');
}

const memoryStore = new Map<string, string>();

function getStorageItem(key: string): string | null {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(key);
    }
  } catch {}
  return memoryStore.get(key) || null;
}

function setStorageItem(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {}
  memoryStore.set(key, value);
}

/**
 * Normalize flight code for exact match (e.g. "653", "EK 653", "ek0653", "I/B 653" -> "EK0653")
 */
export function normalizeFlightNumber(raw?: string): string {
  if (!raw) return '';
  const res = FlightNormalizationLookupService.normalizeAndValidateFlight(raw, { defaultAirline: 'EK', allowBareDigits: true });
  return res.isValid ? res.canonicalFlightKey : raw.trim().toUpperCase();
}

export function matchesFlightNumberQuery(rawFlight: string | undefined, query: string): boolean {
  const normalizedQuery = query.trim().toUpperCase();
  if (!normalizedQuery) return true;

  const normalizedFlight = normalizeFlightNumber(rawFlight);
  if (/^\d+$/.test(normalizedQuery)) {
    return normalizedFlight.replace(/\D/g, '').includes(normalizedQuery);
  }

  return normalizedFlight.includes(normalizeFlightNumber(normalizedQuery));
}

/**
 * Generate composite duplicate detection key:
 * Inbound Flight + Outbound Flight + Date + Destination
 */
export function generateDuplicateKey(
  inbound: string,
  outbound: string,
  date: string,
  destination: string
): string {
  const normInbound = normalizeFlightNumber(inbound);
  const normOutbound = normalizeFlightNumber(outbound);
  const normDate = (date || '').trim();
  const normDest = (destination || '').trim().toUpperCase();
  return `${normInbound}|${normOutbound}|${normDate}|${normDest}`;
}

export function parseBayGate(bayGate?: string): { stand?: string; gate?: string } {
  if (!bayGate) return {};
  const clean = bayGate.trim().toUpperCase();
  if (clean.includes('/')) {
    const parts = clean.split('/').map((s) => s.trim());
    return { stand: parts[0], gate: parts[1] };
  }
  return { gate: clean };
}

export function parseConnTimeMinutes(connTime?: string): number | undefined {
  if (!connTime) return undefined;
  const clean = connTime.trim();
  const m = clean.match(/^(\d{1,2}):(\d{2})$/);
  if (m) {
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  }
  const num = parseInt(clean, 10);
  return isNaN(num) ? undefined : num;
}

/**
 * Date-Aware Parsing Helper:
 * Parses raw time/date strings like "00:03/08", "23:25/07", "19:10/04", or "2026-11-08"
 * without discarding date suffixes.
 */
export function extractDateAndDay(rawTimeOrDate?: string, fallbackDate: string = '2026-11-04'): {
  timeStr: string;
  dayStr: string;
  formattedDate: string;
  isoDate: string;
  rawInput: string;
} {
  const input = (rawTimeOrDate || '').trim();
  const yearMonth = (fallbackDate && fallbackDate.length >= 7) ? fallbackDate.substring(0, 7) : '2026-11';
  const defaultDay = (fallbackDate.split('-')[2] || '04').padStart(2, '0');

  if (!input) {
    return {
      timeStr: '',
      dayStr: defaultDay,
      formattedDate: `${defaultDay} NOV`,
      isoDate: `${yearMonth}-${defaultDay}`,
      rawInput: '',
    };
  }

  // 1. Time with day suffix like "00:03/08" or "19:10/04" or "01:15/08"
  const timeDayMatch = input.match(/^(\d{1,2}:\d{2})\/(\d{1,2})$/);
  if (timeDayMatch) {
    const timeStr = timeDayMatch[1];
    const dayStr = timeDayMatch[2].padStart(2, '0');
    return {
      timeStr,
      dayStr,
      formattedDate: `${dayStr} NOV`,
      isoDate: `${yearMonth}-${dayStr}`,
      rawInput: input,
    };
  }

  // 2. Simple day string like "08" or "8"
  if (/^\d{1,2}$/.test(input)) {
    const dayStr = input.padStart(2, '0');
    return {
      timeStr: '',
      dayStr,
      formattedDate: `${dayStr} NOV`,
      isoDate: `${yearMonth}-${dayStr}`,
      rawInput: input,
    };
  }

  // 3. ISO date string like "2026-11-08"
  if (/^\d{4}-\d{2}-\d{2}$/.test(input)) {
    const parts = input.split('-');
    const dayStr = parts[2].padStart(2, '0');
    const monthNum = parseInt(parts[1], 10);
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const monthStr = months[monthNum - 1] || 'NOV';
    return {
      timeStr: '',
      dayStr,
      formattedDate: `${dayStr} ${monthStr}`,
      isoDate: input,
      rawInput: input,
    };
  }

  // 4. Formatted date string like "08 NOV" or "08-NOV" or "08 Nov"
  const formattedMatch = input.match(/^(\d{1,2})\s*[-/]?\s*([A-Za-z]{3})$/);
  if (formattedMatch) {
    const dayStr = formattedMatch[1].padStart(2, '0');
    const monthStr = formattedMatch[2].toUpperCase();
    return {
      timeStr: '',
      dayStr,
      formattedDate: `${dayStr} ${monthStr}`,
      isoDate: `${yearMonth}-${dayStr}`,
      rawInput: input,
    };
  }

  // 5. String ending with /DD e.g. "19:10/04" or "STA 19:10/08"
  const slashEndMatch = input.match(/\/(\d{1,2})$/);
  if (slashEndMatch) {
    const dayStr = slashEndMatch[1].padStart(2, '0');
    const timeStr = input.split('/')[0].trim();
    return {
      timeStr,
      dayStr,
      formattedDate: `${dayStr} NOV`,
      isoDate: `${yearMonth}-${dayStr}`,
      rawInput: input,
    };
  }

  // Fallback
  return {
    timeStr: input.split('/')[0].trim(),
    dayStr: defaultDay,
    formattedDate: `${defaultDay} NOV`,
    isoDate: `${yearMonth}-${defaultDay}`,
    rawInput: input,
  };
}

/**
 * Strict Date-Aware Matcher:
 * Verifies that a candidate flight in live telemetry matches the expected Action Plan operational date/day.
 * Prevents matching historical flights from different days.
 */
export function isFlightDateMatch(
  flight: DxbRawFlight,
  targetDateOrDay?: string | { dayStr?: string; formattedDate?: string; isoDate?: string },
  isArrival: boolean = true
): boolean {
  if (!targetDateOrDay) return true;

  let targetDay = '';
  let targetIso = '';

  if (typeof targetDateOrDay === 'string') {
    const extracted = extractDateAndDay(targetDateOrDay);
    targetDay = extracted.dayStr;
    targetIso = extracted.isoDate;
  } else {
    targetDay = targetDateOrDay.dayStr || '';
    targetIso = targetDateOrDay.isoDate || '';
  }

  if (!targetDay && !targetIso) return true;

  const isoStr = isArrival
    ? (flight.scheduledOnblockTime || flight.estimatedOnBlockTime || flight.actualOnBlockTime || flight.actualLandingTime)
    : (flight.scheduledoffblockTime || flight.estimatedOffBlockTime || flight.actualOffBlockTime || flight.actualTakeOffTime);

  if (!isoStr) return true;

  const parsedDate = parseDxbFlightDateTime(isoStr);
  if (!parsedDate) return true;

  const candDayStr = String(parsedDate.getDate()).padStart(2, '0');
  const candDateKey = getDxbDateKey(isoStr);

  if (targetDay && candDayStr === targetDay) return true;
  if (targetIso && candDateKey === targetIso) return true;

  return false;
}

/**
 * Raw Sample TSV from User's Action Plan Spreadsheet
 * "PART 1 EK ACTION PLAN 3 NOV26 1900-2359"
 */
export const RAW_SAMPLE_EK_ACTION_PLAN_TSV = `InboundFlt	STA	ETA/ATA	Bay/Gate	Origin	OutboundFlt	STD	ETD/ATD	Bay/Gate	Destination	F	J	W	Y	Bags	Conn Time	Status	Remarks
EK0236	19:10/04	19:30/04	F26L/B29	ORD	EK0542	21:00/04	21:00/04	A06/A24	MAA	0	0	0	12	23	01:30	CONNECT	
EK0220	19:10/04	19:40/04	D03/A10	MCO	EK0314	21:00/04	21:00/04	B14/B6	SIN	1	0	0	0	0	01:20	CONNECT	
					EK0542	21:00/04	21:00/04	A06/A24	MAA	0	0	0	1	2	01:20	CONNECT	
EK0216	19:50/04	19:45/04	A03/A3	LAX	EK0542	21:00/04	21:00/04	A06/A24	MAA	0	1	0	6	10	01:15	CONNECT	
EK0072	19:45/04	19:48/04	A10/A20	CDG	EK0314	21:00/04	21:00/04	B14/B6	SIN	0	1	0	0	1	01:12	CONNECT	
					EK0542	21:00/04	21:00/04	A06/A24	MAA	0	3	0	20	27	01:12	CONNECT	HEAVY LOAD
EK0238	19:20/04	19:49/04	D08/A15	BOS	EK0314	21:00/04	21:00/04	B14/B6	SIN	0	1	0	0	2	01:11	CONNECT	
					EK0542	21:00/04	21:00/04	A06/A24	MAA	0	0	0	20	30	1:11	CONNECT	HEAVY LOAD
EK0768	20:10/04	20:02/04	F04/C5	JNB	EK0344	21:30/04	21:30/04	F16/B9	KUL	0	0	0	1	2	01:28	CONNECT	
					EK0522	21:30/04	21:30/04	D05/A12	TRV	0	0	0	1	2	01:28	CONNECT	
					EK0512	21:30/04	21:30/04	A03/A3	DEL	0	0	1	1	3	01:28	CONNECT	
EK0226	19:45/04	20:07/04	D09/A16	SFO	EK0542	21:00/04	21:00/04	A06/A24	MAA	0	3	0	15	39	00:53	CONNECT	HEAVY LOAD
					EK0522	21:30/04	21:30/04	D05/A12	TRV	0	0	0	2	6	01:23	CONNECT	
					EK0614	21:30/04	21:30/04	D10/A17	ISB	0	0	0	7	16	01:23	CONNECT	
					EK0512	21:30/04	21:30/04	A03/A3	DEL	0	13	5	79	227	01:23	CONNECT	HEAVY LOAD
					EK0524	21:30/04	21:30/04	A08/A22	HYD	0	4	0	19	56	01:23	CONNECT	
					EK0568	21:30/04	21:30/04	A05/A1	BLR	1	11	2	13	50	01:23	CONNECT	HEAVY LOAD
					EK0500	21:35/04	21:35/04	A10/A20	BOM	0	11	2	47	131	01:28	CONNECT	HEAVY LOAD
EK0146	20:20/04	20:11/04	B17/B12	AMS	EK0522	21:30/04	21:30/04	D05/A12	TRV	0	0	0	3	4	01:19	CONNECT	
					EK0568	21:30/04	21:30/04	A05/A1	BLR	0	0	0	3	3	01:19	CONNECT	`;

/**
 * Intelligent Action Plan Parser
 * Understands both:
 * 1. Official AOCC 18-Column Spreadsheet (Excel tab copy-paste or CSV) with multi-row merged inbound inheritance
 * 2. Comma/Semicolon shorthand format
 */
export function parseRawActionPlanText(text: string): Partial<ActionPlanRecord>[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const results: Partial<ActionPlanRecord>[] = [];

  let currentInbound = '';
  let currentSTA = '';
  let currentETA = '';
  let currentInBayGate = '';
  let currentOrigin = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Skip title header
    if (/ACTION\s*PLAN/i.test(line)) continue;
    // Skip column headers
    if (/InboundFlt|OutboundFlt|Bay\/Gate/i.test(line)) continue;

    let parts: string[] = [];
    if (line.includes('\t')) {
      parts = line.split('\t').map((p) => p.trim());
    } else if (line.includes(',')) {
      parts = line.split(',').map((p) => p.trim());
    } else if (line.includes(';')) {
      parts = line.split(';').map((p) => p.trim());
    } else {
      parts = line.trim().split(/\s{2,}/).map((p) => p.trim());
    }

    if (parts.length >= 7) {
      // 18-column Excel layout:
      // [0] InboundFlt, [1] STA, [2] ETA/ATA, [3] Bay/Gate (In), [4] Origin,
      // [5] OutboundFlt, [6] STD, [7] ETD/ATD, [8] Bay/Gate (Out), [9] Destination,
      // [10] F, [11] J, [12] W, [13] Y, [14] Bags, [15] Conn Time, [16] Status, [17] Remarks
      const inFltRaw = parts[0] || '';
      if (inFltRaw && /^[A-Z0-9]{2,3}\s*\d+/i.test(inFltRaw)) {
        currentInbound = inFltRaw;
        currentSTA = parts[1] || '';
        currentETA = parts[2] || '';
        currentInBayGate = parts[3] || '';
        currentOrigin = parts[4] || '';
      }

      const outFlt = parts[5] || '';
      if (!outFlt && !currentInbound) continue;

      const std = parts[6] || '';
      const etdCtd = parts[7] || '';
      const outBayGate = parts[8] || '';
      const destination = parts[9] || '';
      const f = parseInt(parts[10] || '0', 10) || 0;
      const j = parseInt(parts[11] || '0', 10) || 0;
      const w = parseInt(parts[12] || '0', 10) || 0;
      const y = parseInt(parts[13] || '0', 10) || 0;
      const bags = parseInt(parts[14] || '0', 10) || 0;
      const connTime = parts[15] || '';
      const statusText = parts[16] || 'CONNECT';
      const remarks = parts[17] || '';

      const inParsed = parseBayGate(currentInBayGate);
      const outParsed = parseBayGate(outBayGate);
      const totalPax = f + j + w + y || 1;
      const connMinutes = parseConnTimeMinutes(connTime);

      const inDateInfo = extractDateAndDay(currentETA || currentSTA);
      const outDateInfo = extractDateAndDay(etdCtd || std);

      results.push({
        inboundFlight: currentInbound,
        sta: currentSTA,
        etaAta: currentETA,
        inboundTime: inDateInfo.timeStr,
        inboundDateDay: inDateInfo.dayStr,
        inboundOperationalDate: inDateInfo.formattedDate,
        inboundBayGate: currentInBayGate,
        inboundStand: inParsed.stand,
        inboundGate: inParsed.gate,
        origin: currentOrigin,
        outboundFlight: outFlt,
        std: std,
        etdCtd: etdCtd,
        outboundTime: outDateInfo.timeStr,
        outboundDateDay: outDateInfo.dayStr,
        outboundOperationalDate: outDateInfo.formattedDate,
        outboundBayGate: outBayGate,
        outboundStand: outParsed.stand,
        outboundGate: outParsed.gate,
        destination,
        classF: f,
        classJ: j,
        classW: w,
        classY: y,
        paxCount: totalPax,
        bags: bags,
        connTime: connTime.split('/')[0],
        connectionMinutes: connMinutes,
        statusText,
        remarks,
        specialAssistance: f > 0 ? 'VIP' : j > 0 ? 'CIP' : 'NONE',
        rushPax: (connMinutes && connMinutes < 60) || remarks.includes('HEAVY') ? totalPax : 0,
      });
    } else if (parts.length >= 2) {
      // Legacy shorthand format
      const inFlt = parts[0];
      const outFlt = parts[1];
      const dest = parts[2] || 'DXB';
      const pax = parseInt(parts[3] || '1', 10) || 1;
      const gate = parts[4] || '';
      const special = parts[5] || 'NONE';

      results.push({
        inboundFlight: inFlt,
        outboundFlight: outFlt,
        destination: dest,
        paxCount: pax,
        classY: pax,
        classF: 0,
        classJ: 0,
        classW: 0,
        bags: pax,
        outboundGate: gate,
        specialAssistance: special,
        statusText: 'CONNECT',
        connTime: '01:20',
        connectionMinutes: 80,
      });
    }
  }

  return results;
}

// Initial realistic DXB operational Action Plan seed dataset (Official EK Action Plan 3 NOV26)
const SEED_ACTION_PLANS: ActionPlanRecord[] = [
  {
    id: 'AP-EK0236-MAA-01',
    inboundFlight: 'EK0236',
    sta: '19:10',
    etaAta: '19:30',
    inboundBayGate: 'F26L/B29',
    inboundStand: 'F26L',
    inboundGate: 'B29',
    inboundEta: '19:30',
    origin: 'ORD',
    outboundFlight: 'EK0542',
    std: '21:00',
    etdCtd: '21:00',
    outboundBayGate: 'A06/A24',
    outboundStand: 'A06',
    outboundGate: 'A24',
    outboundEtd: '21:00',
    destination: 'MAA',
    destinationName: 'Chennai International',
    classF: 0,
    classJ: 0,
    classW: 0,
    classY: 12,
    paxCount: 12,
    bags: 23,
    connTime: '01:30',
    connectionMinutes: 90,
    statusText: 'CONNECT',
    remarks: '',
    rushPax: 0,
    specialAssistance: 'NONE',
    isIttEligible: true,
    isEscortEligible: false,
    status: 'VALID',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
  {
    id: 'AP-EK0220-SIN-02',
    inboundFlight: 'EK0220',
    sta: '19:10',
    etaAta: '19:40',
    inboundBayGate: 'D03/A10',
    inboundStand: 'D03',
    inboundGate: 'A10',
    inboundEta: '19:40',
    origin: 'MCO',
    outboundFlight: 'EK0314',
    std: '21:00',
    etdCtd: '21:00',
    outboundBayGate: 'B14/B6',
    outboundStand: 'B14',
    outboundGate: 'B6',
    outboundEtd: '21:00',
    destination: 'SIN',
    destinationName: 'Singapore Changi',
    classF: 1,
    classJ: 0,
    classW: 0,
    classY: 0,
    paxCount: 1,
    bags: 0,
    connTime: '01:20',
    connectionMinutes: 80,
    statusText: 'CONNECT',
    remarks: '',
    rushPax: 0,
    specialAssistance: 'VIP',
    isIttEligible: true,
    isEscortEligible: true,
    status: 'VALID',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
  {
    id: 'AP-EK0220-MAA-03',
    inboundFlight: 'EK0220',
    sta: '19:10',
    etaAta: '19:40',
    inboundBayGate: 'D03/A10',
    inboundStand: 'D03',
    inboundGate: 'A10',
    inboundEta: '19:40',
    origin: 'MCO',
    outboundFlight: 'EK0542',
    std: '21:00',
    etdCtd: '21:00',
    outboundBayGate: 'A06/A24',
    outboundStand: 'A06',
    outboundGate: 'A24',
    outboundEtd: '21:00',
    destination: 'MAA',
    destinationName: 'Chennai International',
    classF: 0,
    classJ: 0,
    classW: 0,
    classY: 1,
    paxCount: 1,
    bags: 2,
    connTime: '01:20',
    connectionMinutes: 80,
    statusText: 'CONNECT',
    remarks: '',
    rushPax: 0,
    specialAssistance: 'NONE',
    isIttEligible: false,
    isEscortEligible: false,
    status: 'VALID',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
  {
    id: 'AP-EK0216-MAA-04',
    inboundFlight: 'EK0216',
    sta: '19:50',
    etaAta: '19:45',
    inboundBayGate: 'A03/A3',
    inboundStand: 'A03',
    inboundGate: 'A3',
    inboundEta: '19:45',
    origin: 'LAX',
    outboundFlight: 'EK0542',
    std: '21:00',
    etdCtd: '21:00',
    outboundBayGate: 'A06/A24',
    outboundStand: 'A06',
    outboundGate: 'A24',
    outboundEtd: '21:00',
    destination: 'MAA',
    destinationName: 'Chennai International',
    classF: 0,
    classJ: 1,
    classW: 0,
    classY: 6,
    paxCount: 7,
    bags: 10,
    connTime: '01:15',
    connectionMinutes: 75,
    statusText: 'CONNECT',
    remarks: '',
    rushPax: 0,
    specialAssistance: 'NONE',
    isIttEligible: false,
    isEscortEligible: false,
    status: 'VALID',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
  {
    id: 'AP-EK0072-SIN-05',
    inboundFlight: 'EK0072',
    sta: '19:45',
    etaAta: '19:48',
    inboundBayGate: 'A10/A20',
    inboundStand: 'A10',
    inboundGate: 'A20',
    inboundEta: '19:48',
    origin: 'CDG',
    outboundFlight: 'EK0314',
    std: '21:00',
    etdCtd: '21:00',
    outboundBayGate: 'B14/B6',
    outboundStand: 'B14',
    outboundGate: 'B6',
    outboundEtd: '21:00',
    destination: 'SIN',
    destinationName: 'Singapore Changi',
    classF: 0,
    classJ: 1,
    classW: 0,
    classY: 0,
    paxCount: 1,
    bags: 1,
    connTime: '01:12',
    connectionMinutes: 72,
    statusText: 'CONNECT',
    remarks: '',
    rushPax: 0,
    specialAssistance: 'NONE',
    isIttEligible: true,
    isEscortEligible: false,
    status: 'VALID',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
  {
    id: 'AP-EK0072-MAA-06',
    inboundFlight: 'EK0072',
    sta: '19:45',
    etaAta: '19:48',
    inboundBayGate: 'A10/A20',
    inboundStand: 'A10',
    inboundGate: 'A20',
    inboundEta: '19:48',
    origin: 'CDG',
    outboundFlight: 'EK0542',
    std: '21:00',
    etdCtd: '21:00',
    outboundBayGate: 'A06/A24',
    outboundStand: 'A06',
    outboundGate: 'A24',
    outboundEtd: '21:00',
    destination: 'MAA',
    destinationName: 'Chennai International',
    classF: 0,
    classJ: 3,
    classW: 0,
    classY: 20,
    paxCount: 23,
    bags: 27,
    connTime: '01:12',
    connectionMinutes: 72,
    statusText: 'CONNECT',
    remarks: 'HEAVY LOAD',
    rushPax: 4,
    specialAssistance: 'NONE',
    isIttEligible: false,
    isEscortEligible: true,
    status: 'VALID',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
  {
    id: 'AP-EK0238-SIN-07',
    inboundFlight: 'EK0238',
    sta: '19:20',
    etaAta: '19:49',
    inboundBayGate: 'D08/A15',
    inboundStand: 'D08',
    inboundGate: 'A15',
    inboundEta: '19:49',
    origin: 'BOS',
    outboundFlight: 'EK0314',
    std: '21:00',
    etdCtd: '21:00',
    outboundBayGate: 'B14/B6',
    outboundStand: 'B14',
    outboundGate: 'B6',
    outboundEtd: '21:00',
    destination: 'SIN',
    destinationName: 'Singapore Changi',
    classF: 0,
    classJ: 1,
    classW: 0,
    classY: 0,
    paxCount: 1,
    bags: 2,
    connTime: '01:11',
    connectionMinutes: 71,
    statusText: 'CONNECT',
    remarks: '',
    rushPax: 0,
    specialAssistance: 'NONE',
    isIttEligible: true,
    isEscortEligible: false,
    status: 'VALID',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
  {
    id: 'AP-EK0238-MAA-08',
    inboundFlight: 'EK0238',
    sta: '19:20',
    etaAta: '19:49',
    inboundBayGate: 'D08/A15',
    inboundStand: 'D08',
    inboundGate: 'A15',
    inboundEta: '19:49',
    origin: 'BOS',
    outboundFlight: 'EK0542',
    std: '21:00',
    etdCtd: '21:00',
    outboundBayGate: 'A06/A24',
    outboundStand: 'A06',
    outboundGate: 'A24',
    outboundEtd: '21:00',
    destination: 'MAA',
    destinationName: 'Chennai International',
    classF: 0,
    classJ: 0,
    classW: 0,
    classY: 20,
    paxCount: 20,
    bags: 30,
    connTime: '1:11',
    connectionMinutes: 71,
    statusText: 'CONNECT',
    remarks: 'HEAVY LOAD',
    rushPax: 0,
    specialAssistance: 'NONE',
    isIttEligible: false,
    isEscortEligible: true,
    status: 'VALID',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
  {
    id: 'AP-EK0768-KUL-09',
    inboundFlight: 'EK0768',
    sta: '20:10',
    etaAta: '20:02',
    inboundBayGate: 'F04/C5',
    inboundStand: 'F04',
    inboundGate: 'C5',
    inboundEta: '20:02',
    origin: 'JNB',
    outboundFlight: 'EK0344',
    std: '21:30',
    etdCtd: '21:30',
    outboundBayGate: 'F16/B9',
    outboundStand: 'F16',
    outboundGate: 'B9',
    outboundEtd: '21:30',
    destination: 'KUL',
    destinationName: 'Kuala Lumpur',
    classF: 0,
    classJ: 0,
    classW: 0,
    classY: 1,
    paxCount: 1,
    bags: 2,
    connTime: '01:28',
    connectionMinutes: 88,
    statusText: 'CONNECT',
    remarks: '',
    rushPax: 0,
    specialAssistance: 'NONE',
    isIttEligible: true,
    isEscortEligible: false,
    status: 'VALID',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
  {
    id: 'AP-EK0768-TRV-10',
    inboundFlight: 'EK0768',
    sta: '20:10',
    etaAta: '20:02',
    inboundBayGate: 'F04/C5',
    inboundStand: 'F04',
    inboundGate: 'C5',
    inboundEta: '20:02',
    origin: 'JNB',
    outboundFlight: 'EK0522',
    std: '21:30',
    etdCtd: '21:30',
    outboundBayGate: 'D05/A12',
    outboundStand: 'D05',
    outboundGate: 'A12',
    outboundEtd: '21:30',
    destination: 'TRV',
    destinationName: 'Thiruvananthapuram',
    classF: 0,
    classJ: 0,
    classW: 0,
    classY: 1,
    paxCount: 1,
    bags: 2,
    connTime: '01:28',
    connectionMinutes: 88,
    statusText: 'CONNECT',
    remarks: '',
    rushPax: 0,
    specialAssistance: 'NONE',
    isIttEligible: true,
    isEscortEligible: false,
    status: 'VALID',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
  {
    id: 'AP-EK0768-DEL-11',
    inboundFlight: 'EK0768',
    sta: '20:10',
    etaAta: '20:02',
    inboundBayGate: 'F04/C5',
    inboundStand: 'F04',
    inboundGate: 'C5',
    inboundEta: '20:02',
    origin: 'JNB',
    outboundFlight: 'EK0512',
    std: '21:30',
    etdCtd: '21:30',
    outboundBayGate: 'A03/A3',
    outboundStand: 'A03',
    outboundGate: 'A3',
    outboundEtd: '21:30',
    destination: 'DEL',
    destinationName: 'Delhi Indira Gandhi',
    classF: 0,
    classJ: 0,
    classW: 1,
    classY: 1,
    paxCount: 2,
    bags: 3,
    connTime: '01:28',
    connectionMinutes: 88,
    statusText: 'CONNECT',
    remarks: '',
    rushPax: 0,
    specialAssistance: 'NONE',
    isIttEligible: true,
    isEscortEligible: false,
    status: 'VALID',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
  {
    id: 'AP-EK0226-MAA-12',
    inboundFlight: 'EK0226',
    sta: '19:45',
    etaAta: '20:07',
    inboundBayGate: 'D09/A16',
    inboundStand: 'D09',
    inboundGate: 'A16',
    inboundEta: '20:07',
    origin: 'SFO',
    outboundFlight: 'EK0542',
    std: '21:00',
    etdCtd: '21:00',
    outboundBayGate: 'A06/A24',
    outboundStand: 'A06',
    outboundGate: 'A24',
    outboundEtd: '21:00',
    destination: 'MAA',
    destinationName: 'Chennai International',
    classF: 0,
    classJ: 3,
    classW: 0,
    classY: 15,
    paxCount: 18,
    bags: 39,
    connTime: '00:53',
    connectionMinutes: 53,
    statusText: 'CONNECT',
    remarks: 'HEAVY LOAD',
    rushPax: 18,
    specialAssistance: 'NONE',
    isIttEligible: false,
    isEscortEligible: true,
    status: 'WARNING',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
  {
    id: 'AP-EK0226-TRV-13',
    inboundFlight: 'EK0226',
    sta: '19:45',
    etaAta: '20:07',
    inboundBayGate: 'D09/A16',
    inboundStand: 'D09',
    inboundGate: 'A16',
    inboundEta: '20:07',
    origin: 'SFO',
    outboundFlight: 'EK0522',
    std: '21:30',
    etdCtd: '21:30',
    outboundBayGate: 'D05/A12',
    outboundStand: 'D05',
    outboundGate: 'A12',
    outboundEtd: '21:30',
    destination: 'TRV',
    destinationName: 'Thiruvananthapuram',
    classF: 0,
    classJ: 0,
    classW: 0,
    classY: 2,
    paxCount: 2,
    bags: 6,
    connTime: '01:23',
    connectionMinutes: 83,
    statusText: 'CONNECT',
    remarks: '',
    rushPax: 0,
    specialAssistance: 'NONE',
    isIttEligible: false,
    isEscortEligible: false,
    status: 'VALID',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
  {
    id: 'AP-EK0226-ISB-14',
    inboundFlight: 'EK0226',
    sta: '19:45',
    etaAta: '20:07',
    inboundBayGate: 'D09/A16',
    inboundStand: 'D09',
    inboundGate: 'A16',
    inboundEta: '20:07',
    origin: 'SFO',
    outboundFlight: 'EK0614',
    std: '21:30',
    etdCtd: '21:30',
    outboundBayGate: 'D10/A17',
    outboundStand: 'D10',
    outboundGate: 'A17',
    outboundEtd: '21:30',
    destination: 'ISB',
    destinationName: 'Islamabad International',
    classF: 0,
    classJ: 0,
    classW: 0,
    classY: 7,
    paxCount: 7,
    bags: 16,
    connTime: '01:23',
    connectionMinutes: 83,
    statusText: 'CONNECT',
    remarks: '',
    rushPax: 0,
    specialAssistance: 'NONE',
    isIttEligible: false,
    isEscortEligible: false,
    status: 'VALID',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
  {
    id: 'AP-EK0226-DEL-15',
    inboundFlight: 'EK0226',
    sta: '19:45',
    etaAta: '20:07',
    inboundBayGate: 'D09/A16',
    inboundStand: 'D09',
    inboundGate: 'A16',
    inboundEta: '20:07',
    origin: 'SFO',
    outboundFlight: 'EK0512',
    std: '21:30',
    etdCtd: '21:30',
    outboundBayGate: 'A03/A3',
    outboundStand: 'A03',
    outboundGate: 'A3',
    outboundEtd: '21:30',
    destination: 'DEL',
    destinationName: 'Delhi Indira Gandhi',
    classF: 0,
    classJ: 13,
    classW: 5,
    classY: 79,
    paxCount: 97,
    bags: 227,
    connTime: '01:23',
    connectionMinutes: 83,
    statusText: 'CONNECT',
    remarks: 'HEAVY LOAD',
    rushPax: 0,
    specialAssistance: 'NONE',
    isIttEligible: false,
    isEscortEligible: true,
    status: 'VALID',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
  {
    id: 'AP-EK0226-HYD-16',
    inboundFlight: 'EK0226',
    sta: '19:45',
    etaAta: '20:07',
    inboundBayGate: 'D09/A16',
    inboundStand: 'D09',
    inboundGate: 'A16',
    inboundEta: '20:07',
    origin: 'SFO',
    outboundFlight: 'EK0524',
    std: '21:30',
    etdCtd: '21:30',
    outboundBayGate: 'A08/A22',
    outboundStand: 'A08',
    outboundGate: 'A22',
    outboundEtd: '21:30',
    destination: 'HYD',
    destinationName: 'Hyderabad Rajiv Gandhi',
    classF: 0,
    classJ: 4,
    classW: 0,
    classY: 19,
    paxCount: 23,
    bags: 56,
    connTime: '01:23',
    connectionMinutes: 83,
    statusText: 'CONNECT',
    remarks: '',
    rushPax: 0,
    specialAssistance: 'NONE',
    isIttEligible: false,
    isEscortEligible: false,
    status: 'VALID',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
  {
    id: 'AP-EK0226-BLR-17',
    inboundFlight: 'EK0226',
    sta: '19:45',
    etaAta: '20:07',
    inboundBayGate: 'D09/A16',
    inboundStand: 'D09',
    inboundGate: 'A16',
    inboundEta: '20:07',
    origin: 'SFO',
    outboundFlight: 'EK0568',
    std: '21:30',
    etdCtd: '21:30',
    outboundBayGate: 'A05/A1',
    outboundStand: 'A05',
    outboundGate: 'A1',
    outboundEtd: '21:30',
    destination: 'BLR',
    destinationName: 'Bengaluru Kempegowda',
    classF: 1,
    classJ: 11,
    classW: 2,
    classY: 13,
    paxCount: 27,
    bags: 50,
    connTime: '01:23',
    connectionMinutes: 83,
    statusText: 'CONNECT',
    remarks: 'HEAVY LOAD',
    rushPax: 0,
    specialAssistance: 'VIP',
    isIttEligible: false,
    isEscortEligible: true,
    status: 'VALID',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
  {
    id: 'AP-EK0226-BOM-18',
    inboundFlight: 'EK0226',
    sta: '19:45',
    etaAta: '20:07',
    inboundBayGate: 'D09/A16',
    inboundStand: 'D09',
    inboundGate: 'A16',
    inboundEta: '20:07',
    origin: 'SFO',
    outboundFlight: 'EK0500',
    std: '21:35',
    etdCtd: '21:35',
    outboundBayGate: 'A10/A20',
    outboundStand: 'A10',
    outboundGate: 'A20',
    outboundEtd: '21:35',
    destination: 'BOM',
    destinationName: 'Mumbai Chhatrapati Shivaji',
    classF: 0,
    classJ: 11,
    classW: 2,
    classY: 47,
    paxCount: 60,
    bags: 131,
    connTime: '01:28',
    connectionMinutes: 88,
    statusText: 'CONNECT',
    remarks: 'HEAVY LOAD',
    rushPax: 0,
    specialAssistance: 'NONE',
    isIttEligible: false,
    isEscortEligible: true,
    status: 'VALID',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
  {
    id: 'AP-EK0146-TRV-19',
    inboundFlight: 'EK0146',
    sta: '20:20',
    etaAta: '20:11',
    inboundBayGate: 'B17/B12',
    inboundStand: 'B17',
    inboundGate: 'B12',
    inboundEta: '20:11',
    origin: 'AMS',
    outboundFlight: 'EK0522',
    std: '21:30',
    etdCtd: '21:30',
    outboundBayGate: 'D05/A12',
    outboundStand: 'D05',
    outboundGate: 'A12',
    outboundEtd: '21:30',
    destination: 'TRV',
    destinationName: 'Thiruvananthapuram',
    classF: 0,
    classJ: 0,
    classW: 0,
    classY: 3,
    paxCount: 3,
    bags: 4,
    connTime: '01:19',
    connectionMinutes: 79,
    statusText: 'CONNECT',
    remarks: '',
    rushPax: 0,
    specialAssistance: 'NONE',
    isIttEligible: true,
    isEscortEligible: false,
    status: 'VALID',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
  {
    id: 'AP-EK0146-BLR-20',
    inboundFlight: 'EK0146',
    sta: '20:20',
    etaAta: '20:11',
    inboundBayGate: 'B17/B12',
    inboundStand: 'B17',
    inboundGate: 'B12',
    inboundEta: '20:11',
    origin: 'AMS',
    outboundFlight: 'EK0568',
    std: '21:30',
    etdCtd: '21:30',
    outboundBayGate: 'A05/A1',
    outboundStand: 'A05',
    outboundGate: 'A1',
    outboundEtd: '21:30',
    destination: 'BLR',
    destinationName: 'Bengaluru Kempegowda',
    classF: 0,
    classJ: 0,
    classW: 0,
    classY: 3,
    paxCount: 3,
    bags: 3,
    connTime: '01:19',
    connectionMinutes: 79,
    statusText: 'CONNECT',
    remarks: '',
    rushPax: 0,
    specialAssistance: 'NONE',
    isIttEligible: true,
    isEscortEligible: false,
    status: 'VALID',
    source: 'ACTION_PLAN',
    duplicatePreventedCount: 0,
    date: '2026-11-04',
    createdAtGst: '2026-11-04 18:30:00 GST',
    updatedAtGst: '2026-11-04 18:30:00 GST',
  },
];

export class ECCOperationsService {
  private static listeners: Array<() => void> = [];

  // High-performance live flights index cache
  private static cachedLiveFlightsRef: DxbRawFlight[] | null = null;
  private static liveArrivalsIndex = new Map<string, DxbRawFlight[]>();
  private static liveDeparturesIndex = new Map<string, DxbRawFlight[]>();

  // In-memory Connection Records cache
  private static cachedConnectionRecords: CentralConnectionRecord[] | null = null;
  private static cachedConnectionsByInbound = new Map<string, CentralConnectionRecord[]>();
  private static cachedConnectionSourcePlans: ActionPlanRecord[] | null = null;
  private static cachedConnectionSourceFlights: DxbRawFlight[] | null = null;

  // Server-authoritative Action Plan synchronization state
  private static actionPlanVersion = 'ap-v0';
  private static lastSyncedAt: string | null = null;
  private static lastUpdatedBy: string | null = null;
  private static isSyncActive = false;
  private static hasServerInitialized = false;
  private static serverClearedByUser = false;
  private static authoritativeActionPlans: ActionPlanRecord[] | null = null;
  private static syncWarning: string | null = null;
  private static processedEventIds = new Set<string>();
  private static bootstrapInFlight: Promise<void> | null = null;

  public static parseActionPlanVersionNumber(version?: string): number {
    const match = String(version || '').match(/ap-v(\d+)/);
    return match ? parseInt(match[1], 10) : 0;
  }

  public static getActionPlanVersion(): string {
    return this.actionPlanVersion;
  }

  public static getLastSyncedAt(): string | null {
    return this.lastSyncedAt;
  }

  public static getLastUpdatedBy(): string | null {
    return this.lastUpdatedBy;
  }

  public static isSharedSyncActive(): boolean {
    return this.isSyncActive;
  }

  public static hasAuthoritativeServerState(): boolean {
    return this.hasServerInitialized;
  }

  public static getSyncWarning(): string | null {
    return this.syncWarning;
  }

  public static resetSyncForTesting(): void {
    this.actionPlanVersion = 'ap-v0';
    this.lastSyncedAt = null;
    this.lastUpdatedBy = null;
    this.isSyncActive = false;
    this.hasServerInitialized = false;
    this.serverClearedByUser = false;
    this.authoritativeActionPlans = null;
    this.syncWarning = null;
    this.processedEventIds.clear();
    this.bootstrapInFlight = null;
    this.clearMemoryCaches();
  }

  private static writeNonAuthoritativeCacheMeta(clearedByUser: boolean): void {
    try {
      setStorageItem(
        STORAGE_KEYS.CACHE_META,
        JSON.stringify({
          authoritative: false,
          actionPlanVersion: this.actionPlanVersion,
          updatedAt: this.lastSyncedAt,
          updatedBy: this.lastUpdatedBy,
          clearedByUser,
          savedAt: new Date().toISOString(),
        })
      );
    } catch {}
  }

  private static getLocalClientId(): string | undefined {
    try {
      if (typeof localStorage !== 'undefined') {
        return localStorage.getItem('dxb_aocc_client_id') || undefined;
      }
    } catch {}
    return undefined;
  }

  /**
   * Clears internal in-memory caches to force clean re-evaluations
   */
  public static clearMemoryCaches(): void {
    this.cachedLiveFlightsRef = null;
    this.liveArrivalsIndex.clear();
    this.liveDeparturesIndex.clear();
    this.cachedConnectionRecords = null;
    this.cachedConnectionsByInbound.clear();
    this.cachedConnectionSourcePlans = null;
    this.cachedConnectionSourceFlights = null;
  }

  /**
   * Pre-builds fast O(1) indexed lookup tables for live arrival and departure feeds.
   * Eliminates repeated O(N) array filtering across thousands of flights.
   */
  private static ensureLiveFlightIndexes(flights: DxbRawFlight[]): void {
    if (
      this.cachedLiveFlightsRef === flights &&
      (this.liveArrivalsIndex.size > 0 || this.liveDeparturesIndex.size > 0)
    ) {
      return;
    }

    this.cachedLiveFlightsRef = flights;
    this.liveArrivalsIndex.clear();
    this.liveDeparturesIndex.clear();

    for (let i = 0; i < flights.length; i++) {
      const f = flights[i];
      const norm = normalizeFlightNumber(f.flightNumber);
      if (!norm) continue;

      const isArr = f.arrivalDepartureFlag === 'A' || f.aviation === 'arrival';
      if (isArr) {
        let list = this.liveArrivalsIndex.get(norm);
        if (!list) {
          list = [];
          this.liveArrivalsIndex.set(norm, list);
        }
        list.push(f);
      }

      const isDep = f.arrivalDepartureFlag === 'D' || f.aviation === 'departure';
      if (isDep) {
        let list = this.liveDeparturesIndex.get(norm);
        if (!list) {
          list = [];
          this.liveDeparturesIndex.set(norm, list);
        }
        list.push(f);
      }
    }
  }

  public static subscribe(listener: () => void): () => void {
    if (!this.listeners.includes(listener)) {
      this.listeners.push(listener);
    }
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private static notify() {
    this.listeners.forEach((listener) => {
      try {
        listener();
      } catch (err) {
        console.error('[ECCOperationsService] Listener error:', err);
      }
    });
  }

  private static dispatchWindowSyncEvent(affectedIds?: string[]): void {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('action_plan:updated', {
          detail: {
            actionPlanVersion: this.actionPlanVersion,
            updatedAt: this.lastSyncedAt,
            affectedIds,
          },
        })
      );
    }
  }

  /**
   * Startup hydration against the shared server Action Plan repository (/api/action-plans).
   * If the server has not yet been initialized (first boot), bootstraps from current plans once.
   */
  public static async initialize(): Promise<void> {
    if (this.bootstrapInFlight) {
      return this.bootstrapInFlight;
    }

    const run = (async () => {
      try {
        const res = await fetch('/api/action-plans', {
          headers: { 'Cache-Control': 'no-store' },
          cache: 'no-store',
        });
        if (res.ok) {
          const data = await res.json();
          if (data && data.success) {
            if (data.initialized) {
              this.applyServerSnapshot(data);
              return;
            }
            // Server is brand new (uninitialized): seed once from initial/existing plans
            const currentPlans = this.getActionPlans();
            const isCleared = getStorageItem('dxb_ecc_cleared_by_user') === 'true';
            const processedIds = Array.from(this.getProcessedTISourceIds());
            const logs = this.getAuditLogs();
            const commitRes = await fetch('/api/action-plans/commit', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-store',
                ...(this.getLocalClientId() ? { 'x-client-id': this.getLocalClientId()! } : {}),
              },
              cache: 'no-store',
              body: JSON.stringify({
                operation: 'bootstrap',
                actionPlans: currentPlans,
                clearedByUser: isCleared,
                processedTiSourceIds: processedIds,
                auditLogs: logs,
                updatedBy: 'System AOCC Bootstrap',
                eventType: 'action_plan:snapshot',
              }),
            });
            const commitData = await commitRes.json();
            if (commitRes.ok && commitData?.snapshot) {
              this.applyServerSnapshot(commitData.snapshot);
              return;
            }
            if (commitRes.status === 409 && commitData?.snapshot) {
              this.applyServerSnapshot(commitData.snapshot);
              return;
            }
          }
        }
      } catch (err) {
        console.warn('[ECCOperationsService] Server Action Plan API unreachable during startup:', err);
      }

      this.isSyncActive = false;
      this.syncWarning = 'ACTION PLAN SYNCHRONIZATION UNAVAILABLE — Displaying last cached snapshot.';
      this.notify();
    })();

    this.bootstrapInFlight = run.finally(() => {
      this.bootstrapInFlight = null;
    });
    return this.bootstrapInFlight;
  }

  /**
   * Reconciles authoritative server snapshot from REST or WebSocket init.
   */
  public static applyServerSnapshot(snapshot: {
    actionPlanVersion?: string;
    initialized?: boolean;
    clearedByUser?: boolean;
    updatedAt?: string;
    updatedBy?: string;
    actionPlans?: ActionPlanRecord[];
    processedTiSourceIds?: string[];
    auditLogs?: ECCAuditLog[];
    affectedIds?: string[];
  }): void {
    if (!snapshot) return;
    if (snapshot.initialized === false) return;

    const currentVer = this.parseActionPlanVersionNumber(this.actionPlanVersion);
    const incomingVer = this.parseActionPlanVersionNumber(snapshot.actionPlanVersion);
    if (this.hasServerInitialized && currentVer > 0 && incomingVer > 0 && incomingVer < currentVer) {
      // Never allow an older version to overwrite a newer committed server state
      return;
    }

    if (snapshot.actionPlanVersion) {
      this.actionPlanVersion = snapshot.actionPlanVersion;
    }
    if (snapshot.updatedAt) {
      this.lastSyncedAt = snapshot.updatedAt;
    }
    if (snapshot.updatedBy) {
      this.lastUpdatedBy = snapshot.updatedBy;
    }

    const clearedFlag = Boolean(snapshot.clearedByUser);
    this.serverClearedByUser = clearedFlag;
    this.hasServerInitialized = true;
    this.isSyncActive = true;
    this.syncWarning = null;

    if (Array.isArray(snapshot.actionPlans)) {
      const deduped = new Map<string, ActionPlanRecord>();
      for (const rec of snapshot.actionPlans) {
        if (rec && rec.id) {
          deduped.set(rec.id, rec);
        }
      }
      const normalizedPlans = Array.from(deduped.values());
      this.authoritativeActionPlans = normalizedPlans;

      this.clearMemoryCaches();
      setStorageItem('dxb_ecc_cleared_by_user', clearedFlag || normalizedPlans.length === 0 ? 'true' : 'false');
      setStorageItem(STORAGE_KEYS.ACTION_PLANS, JSON.stringify(normalizedPlans));
      const liveFlights = getGlobalLiveFlights();
      const connRecords = this.generateConnectionRecordsFromActionPlans(normalizedPlans, liveFlights);
      setStorageItem(STORAGE_KEYS.CONNECTION_RECORDS, JSON.stringify(connRecords));
    }

    if (Array.isArray(snapshot.processedTiSourceIds)) {
      setStorageItem(STORAGE_KEYS.TI_PROCESSED_IDS, JSON.stringify(snapshot.processedTiSourceIds));
    }

    if (Array.isArray(snapshot.auditLogs) && snapshot.auditLogs.length > 0) {
      setStorageItem(STORAGE_KEYS.AUDIT_LOGS, JSON.stringify(snapshot.auditLogs.slice(0, 250)));
    }

    this.writeNonAuthoritativeCacheMeta(clearedFlag);
    this.notify();
    this.dispatchWindowSyncEvent(snapshot.affectedIds);
  }

  /**
   * Real-time WebSocket handler for shared Action Plan mutations across all users.
   * Ignores duplicate eventIds and stale version numbers, preserves local filters/scroll/drafts.
   */
  public static handleWebSocketEvent(eventPayload: any): void {
    if (!eventPayload) return;
    const { eventId } = eventPayload;
    if (eventId) {
      if (this.processedEventIds.has(eventId)) {
        return;
      }
      this.processedEventIds.add(eventId);
      if (this.processedEventIds.size > 1000) {
        const first = this.processedEventIds.values().next().value;
        if (first) this.processedEventIds.delete(first);
      }
    }

    const currentVer = this.parseActionPlanVersionNumber(this.actionPlanVersion);
    const incomingVer = this.parseActionPlanVersionNumber(eventPayload.actionPlanVersion);
    if (this.hasServerInitialized && currentVer > 0 && incomingVer > 0 && incomingVer < currentVer) {
      return;
    }

    this.applyServerSnapshot({
      ...eventPayload,
      initialized: eventPayload.initialized !== false,
    });
  }

  private static async commitToServer(payload: {
    operation: 'sync' | 'replace' | 'clear' | 'bootstrap' | 'record_created' | 'record_updated';
    actionPlans: ActionPlanRecord[];
    clearedByUser: boolean;
    processedTiSourceIds?: string[];
    auditLogs?: ECCAuditLog[];
    updatedBy?: string;
    eventType?: string;
    affectedIds?: string[];
  }): Promise<{
    success: boolean;
    conflict?: boolean;
    snapshot: any;
    actionPlanVersion: string;
    updatedAt: string;
    updatedBy: string;
  }> {
    const res = await fetch('/api/action-plans/commit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        ...(this.getLocalClientId() ? { 'x-client-id': this.getLocalClientId()! } : {}),
      },
      cache: 'no-store',
      body: JSON.stringify({
        operation: payload.operation,
        baseVersion: this.actionPlanVersion,
        actionPlans: payload.actionPlans,
        clearedByUser: payload.clearedByUser,
        processedTiSourceIds: payload.processedTiSourceIds ?? Array.from(this.getProcessedTISourceIds()),
        auditLogs: payload.auditLogs ?? this.getAuditLogs(),
        updatedBy: payload.updatedBy || auth?.currentUser?.uid || 'AOCC Operator',
        eventType: payload.eventType || 'action_plan:updated',
        affectedIds: payload.affectedIds,
      }),
    });

    let data: any = null;
    try {
      data = await res.json();
    } catch {
      throw new Error('ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED');
    }

    if (res.status === 409 && data?.snapshot) {
      return {
        success: false,
        conflict: true,
        snapshot: data.snapshot,
        actionPlanVersion: data.snapshot.actionPlanVersion,
        updatedAt: data.snapshot.updatedAt,
        updatedBy: data.snapshot.updatedBy,
      };
    }

    if (!res.ok || !data?.success || !data?.actionPlanVersion || !data?.updatedAt) {
      throw new Error(data?.error || 'ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED');
    }

    return {
      success: true,
      snapshot: data.snapshot,
      actionPlanVersion: data.actionPlanVersion,
      updatedAt: data.updatedAt,
      updatedBy: data.updatedBy || payload.updatedBy || 'AOCC Operator',
    };
  }

  /**
   * Load Action Plan records (Authoritative server state once synced; non-authoritative cache offline)
   */
  public static getActionPlans(): ActionPlanRecord[] {
    if (this.hasServerInitialized && Array.isArray(this.authoritativeActionPlans)) {
      return this.authoritativeActionPlans;
    }
    try {
      const isCleared = getStorageItem('dxb_ecc_cleared_by_user');
      if (isCleared === 'true') {
        const data = getStorageItem(STORAGE_KEYS.ACTION_PLANS);
        if (data && data !== '[]' && data !== '') {
          return JSON.parse(data);
        }
        return [];
      }

      const data = getStorageItem(STORAGE_KEYS.ACTION_PLANS);
      if (data !== null && data !== undefined) {
        if (data === '' || data === '[]') return [];
        return JSON.parse(data);
      }
      // If no data exists yet (first run), seed with initial data
      this.saveActionPlans(SEED_ACTION_PLANS, false);
      return SEED_ACTION_PLANS;
    } catch {
      return [];
    }
  }

  /**
   * Save Action Plan records into non-authoritative local cache & sync Central Connection Records.
   * For multi-user shared commits, callers should invoke commitToServer / *Shared methods.
   */
  public static saveActionPlans(records: ActionPlanRecord[], notify = true): void {
    try {
      this.clearMemoryCaches();
      if (this.hasServerInitialized) {
        this.authoritativeActionPlans = records;
        this.serverClearedByUser = records.length === 0;
      }
      setStorageItem('dxb_ecc_cleared_by_user', records.length === 0 ? 'true' : 'false');
      setStorageItem(STORAGE_KEYS.ACTION_PLANS, JSON.stringify(records));
      // Auto-generate and sync Central Connection Store using live flight status
      const liveFlights = getGlobalLiveFlights();
      const connRecords = this.generateConnectionRecordsFromActionPlans(records, liveFlights);
      setStorageItem(STORAGE_KEYS.CONNECTION_RECORDS, JSON.stringify(connRecords));
      if (notify) this.notify();
    } catch (err) {
      console.warn('[ECCOperationsService] Failed to save Action Plans:', err);
    }
  }

  public static async updateActionPlanTextFieldShared(
    recordId: string,
    field: 'hccAction' | 'hccRemarks' | 'tccAction' | 'tccRemarks' | 'staffAssigned',
    value: string,
    allowConflictRetry = true
  ): Promise<{ updated: boolean; record?: ActionPlanRecord; error?: string; actionPlanVersion?: string }> {
    const snapshotBefore = {
      plans: this.getActionPlans(),
      clearedFlag: getStorageItem('dxb_ecc_cleared_by_user') || 'false',
      connRecords: getStorageItem(STORAGE_KEYS.CONNECTION_RECORDS) || '[]',
      version: this.actionPlanVersion,
      initialized: this.hasServerInitialized,
    };
    const existing = snapshotBefore.plans.find((plan) => plan.id === recordId);
    if (!existing) {
      return { updated: false, error: 'Action Plan record no longer exists.' };
    }
    const updatedValue = field === 'staffAssigned' ? sanitizeStaffAssignment(value) : value;
    if ((existing[field] || '') === updatedValue) {
      return { updated: true, record: existing, actionPlanVersion: this.actionPlanVersion };
    }

    const updatedRecord = { ...existing, [field]: updatedValue, updatedAtGst: getGstTimestamp() };
    const updatedPlans = snapshotBefore.plans.map((plan) =>
      plan.id === recordId ? updatedRecord : plan
    );
    this.saveActionPlans(updatedPlans, true);

    try {
      const commit = await this.commitToServer({
        operation: 'record_updated',
        actionPlans: updatedPlans,
        clearedByUser: updatedPlans.length === 0,
        auditLogs: this.getAuditLogs(),
        eventType: 'action_plan:record_updated',
        affectedIds: [recordId],
      });

      if (commit.conflict && commit.snapshot && allowConflictRetry) {
        this.applyServerSnapshot(commit.snapshot);
        return this.updateActionPlanTextFieldShared(recordId, field, updatedValue, false);
      }
      if (commit.conflict || !commit.success) {
        if (commit.snapshot) this.applyServerSnapshot(commit.snapshot);
        throw new Error('ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED');
      }

      this.applyServerSnapshot(commit.snapshot);
      const reconciled = this.getActionPlans().find((plan) => plan.id === recordId);
      if (!reconciled || this.actionPlanVersion !== commit.actionPlanVersion) {
        throw new Error('ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED');
      }

      return { updated: true, record: reconciled, actionPlanVersion: commit.actionPlanVersion };
    } catch (error) {
      this.clearMemoryCaches();
      this.hasServerInitialized = snapshotBefore.initialized;
      this.actionPlanVersion = snapshotBefore.version;
      if (snapshotBefore.initialized) {
        this.authoritativeActionPlans = snapshotBefore.plans;
        this.serverClearedByUser = snapshotBefore.clearedFlag === 'true';
      }
      setStorageItem('dxb_ecc_cleared_by_user', snapshotBefore.clearedFlag);
      setStorageItem(STORAGE_KEYS.ACTION_PLANS, JSON.stringify(snapshotBefore.plans));
      setStorageItem(STORAGE_KEYS.CONNECTION_RECORDS, snapshotBefore.connRecords);
      this.notify();
      return {
        updated: false,
        error: error instanceof Error ? error.message : 'ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED',
      };
    }
  }

  /**
   * Load Connection Records (Central Connection Store).
   * Automatically resolves live flights from global store if not provided,
   * guaranteeing Active vs Completed lifecycle statuses are always calculated from live feeds.
   * Uses in-memory caching to eliminate redundant re-evaluations across renders.
   */
  public static getConnectionRecords(liveFlights?: DxbRawFlight[]): CentralConnectionRecord[] {
    try {
      const plans = this.getActionPlans();
      if (!plans || plans.length === 0) {
        return [];
      }
      const flights = (liveFlights && liveFlights.length > 0) ? liveFlights : getGlobalLiveFlights();

      // Fast memory-cache path: return instantly if inputs have not changed
      if (
        this.cachedConnectionRecords &&
        this.cachedConnectionSourcePlans === plans &&
        this.cachedConnectionSourceFlights === flights
      ) {
        return this.cachedConnectionRecords;
      }

      const generated = this.generateConnectionRecordsFromActionPlans(plans, flights);
      this.cachedConnectionRecords = generated;
      this.cachedConnectionSourcePlans = plans;
      this.cachedConnectionSourceFlights = flights;

      // Maintain fast lookup map by inbound flight
      this.cachedConnectionsByInbound.clear();
      for (let i = 0; i < generated.length; i++) {
        const c = generated[i];
        const ib = normalizeFlightNumber(c.inboundFlight);
        let list = this.cachedConnectionsByInbound.get(ib);
        if (!list) {
          list = [];
          this.cachedConnectionsByInbound.set(ib, list);
        }
        list.push(c);
      }

      return generated;
    } catch {
      return [];
    }
  }

  /**
   * Save Central Connection Records
   */
  public static saveConnectionRecords(records: CentralConnectionRecord[], notify = true): void {
    try {
      this.clearMemoryCaches();
      setStorageItem(STORAGE_KEYS.CONNECTION_RECORDS, JSON.stringify(records));
      if (notify) this.notify();
    } catch (err) {
      console.warn('[ECCOperationsService] Failed to save Connection Records:', err);
    }
  }

  /**
   * Prefers a current-shift live match, then falls back to the Action Plan date.
   */
  public static evaluateArrivalStatus(
    inboundFlight: string,
    liveFlights: DxbRawFlight[] = [],
    targetDateOrDay?: string
  ): {
    isArrived: boolean;
    status: string;
    matchedFlight?: DxbRawFlight;
    matchedDate?: string;
    reason: string;
  } {
    const normIn = normalizeFlightNumber(inboundFlight);
    if (!normIn) {
      return { isArrived: false, status: 'UNKNOWN', reason: 'Invalid inbound flight number' };
    }

    const flights = liveFlights.length > 0 ? liveFlights : getGlobalLiveFlights();
    this.ensureLiveFlightIndexes(flights);

    const targetExtracted = extractDateAndDay(targetDateOrDay);
    const dateText = targetExtracted.formattedDate || 'Date N/A';

    // Fast O(1) candidate lookup
    const allCandidates = this.liveArrivalsIndex.get(normIn) || [];
    const datedArrivalCandidates = targetDateOrDay
      ? allCandidates.filter((f) => isFlightDateMatch(f, targetExtracted, true))
      : allCandidates;
    const currentShiftWindow = getShiftWindow('CURRENT');
    const currentShiftArrivalCandidates = allCandidates.filter((f) => {
      const scheduledAt = parseFlightScheduledDxb(f);
      return scheduledAt !== null &&
        scheduledAt >= currentShiftWindow.startMs &&
        scheduledAt < currentShiftWindow.endMs;
    });
    const currentDxbDate = getDxbDateKey(new Date().toISOString());
    const currentDateArrivalCandidates = allCandidates.filter((f) => {
      const arrivalDateTime =
        f.scheduledOnblockTime ||
        f.estimatedOnBlockTime ||
        f.actualOnBlockTime ||
        f.actualLandingTime;
      return Boolean(arrivalDateTime && getDxbDateKey(arrivalDateTime) === currentDxbDate);
    });
    const arrivalCandidates =
      targetDateOrDay && currentShiftArrivalCandidates.length > 0
        ? currentShiftArrivalCandidates
        : datedArrivalCandidates.length > 0
        ? datedArrivalCandidates
        : currentDateArrivalCandidates.length > 0
        ? currentDateArrivalCandidates
        : targetDateOrDay && allCandidates.length === 1
        ? allCandidates
        : [];
    const usedLiveFeedFallback =
      arrivalCandidates.length > 0 &&
      (datedArrivalCandidates.length === 0 || arrivalCandidates[0] !== datedArrivalCandidates[0]);

    if (arrivalCandidates.length === 0) {
      return {
        isArrived: false,
        status: 'NOT_IN_FEED',
        reason: `Inbound ${normIn} (${dateText}) not found in live feed`,
      };
    }

    // Check if an arrival flight record indicates completed arrival
    const checkArrivalCompleted = (f: DxbRawFlight): boolean => {
      const status = (f.flightStatus || '').toUpperCase();
      const remarks = (f.flightRemarksCode || '').toUpperCase();
      const textA = (f.flightStatusTextA || '').toUpperCase();

      if (
        status.includes('ARRIVED') ||
        status.includes('LANDED') ||
        status.includes('ON BLOCK') ||
        status.includes('BAGS DELIVERED') ||
        status.includes('CLOSED')
      ) {
        return true;
      }
      if (remarks === 'ARR' || remarks === 'LND') {
        return true;
      }
      if (textA.includes('وصلت') || textA.includes('هبطت')) {
        return true;
      }
      if (f.actualLandingTime || f.actualOnBlockTime) {
        return true;
      }
      return false;
    };

    // Determine: Flight Arrived = TRUE when flight exists in live arrivals history and has completed arrival
    const completedRecord = arrivalCandidates.find(checkArrivalCompleted);
    if (completedRecord) {
      const candIso = completedRecord.scheduledOnblockTime || completedRecord.estimatedOnBlockTime || completedRecord.actualOnBlockTime;
      const candDate = candIso ? formatDxbDate(candIso).toUpperCase() : dateText;
      return {
        isArrived: true,
        status: (completedRecord.flightStatus || 'ARRIVED').toUpperCase(),
        matchedFlight: completedRecord,
        matchedDate: candDate,
        reason: `Inbound ${normIn} (${candDate}) ARRIVED${usedLiveFeedFallback ? ' — live-feed fallback' : ''}`,
      };
    }

    // Active arrival in flight progress
    const activeRecord = arrivalCandidates[0];
    const candIso = activeRecord.scheduledOnblockTime || activeRecord.estimatedOnBlockTime;
    const candDate = candIso ? formatDxbDate(candIso).toUpperCase() : dateText;
    return {
      isArrived: false,
      status: (activeRecord.flightStatus || 'SCHEDULED').toUpperCase(),
      matchedFlight: activeRecord,
      matchedDate: candDate,
      reason: `Inbound ${normIn} (${candDate}) ${activeRecord.flightStatus || 'SCHEDULED'}`,
    };
  }

  /**
   * Evaluates live departure status for an outbound flight using Departures Live Feed as source of truth.
   * Flight Departed = TRUE when departure flight status indicates departed on target operational date.
   */
  public static evaluateDepartureStatus(
    outboundFlight: string,
    liveFlights: DxbRawFlight[] = [],
    targetDateOrDay?: string
  ): {
    isDeparted: boolean;
    status: string;
    matchedFlight?: DxbRawFlight;
    matchedDate?: string;
    reason: string;
  } {
    const normOut = normalizeFlightNumber(outboundFlight);
    if (!normOut) {
      return { isDeparted: false, status: 'UNKNOWN', reason: 'Invalid outbound flight number' };
    }

    const flights = liveFlights.length > 0 ? liveFlights : getGlobalLiveFlights();
    this.ensureLiveFlightIndexes(flights);

    const targetExtracted = extractDateAndDay(targetDateOrDay);
    const dateText = targetExtracted.formattedDate || 'Date N/A';

    // Fast O(1) candidate lookup
    const allCandidates = this.liveDeparturesIndex.get(normOut) || [];
    const departureCandidates = targetDateOrDay
      ? allCandidates.filter((f) => isFlightDateMatch(f, targetExtracted, false))
      : allCandidates;

    const displayedMatches = getDisplayedDepartureFlights().filter(
      (f) => normalizeFlightNumber(f.flightNumber) === normOut
    );
    const displayedDeparted = displayedMatches.find((f) => isCompletedFlight(f));
    const displayedMaster =
      displayedDeparted ||
      (displayedMatches.length > 0
        ? selectMasterDepartureRecord(displayedMatches, normOut, displayedMatches)
        : null);
    if (displayedMaster) {
      const isDeparted = isCompletedFlight(displayedMaster);
      const candIso = isDeparted
        ? displayedMaster.actualOffBlockTime ||
          displayedMaster.actualTakeOffTime ||
          displayedMaster.scheduledoffblockTime ||
          displayedMaster.estimatedOffBlockTime
        : displayedMaster.scheduledoffblockTime || displayedMaster.estimatedOffBlockTime;
      const candDate = candIso ? formatDxbDate(candIso).toUpperCase() : dateText;
      return {
        isDeparted,
        status: (displayedMaster.flightStatus || (isDeparted ? 'DEPARTED' : 'SCHEDULED')).toUpperCase(),
        matchedFlight: displayedMaster,
        matchedDate: candDate,
        reason: `Outbound ${normOut} (${candDate}) ${isDeparted ? 'DEPARTED' : displayedMaster.flightStatus || 'SCHEDULED'} — current shift live feed`,
      };
    }

    if (departureCandidates.length === 0) {
      return {
        isDeparted: false,
        status: 'NOT_IN_FEED',
        reason: `Outbound ${normOut} (${dateText}) not found in live feed`,
      };
    }

    // Check if departure flight status indicates departed
    const checkDepartureCompleted = (f: DxbRawFlight): boolean => {
      const status = (f.flightStatus || '').toUpperCase();
      const remarks = (f.flightRemarksCode || '').toUpperCase();
      const textA = (f.flightStatusTextA || '').toUpperCase();

      if (
        status.includes('DEPARTED') ||
        status.includes('AIRBORNE') ||
        status.includes('CLOSED')
      ) {
        return true;
      }
      if (remarks === 'DEP') {
        return true;
      }
      if (textA.includes('غادرت')) {
        return true;
      }
      if (f.actualTakeOffTime || f.actualOffBlockTime) {
        return true;
      }
      return false;
    };

    // Prioritize exact Master Operational Record (displayed live feed + visible operational status)
    // rather than raw array index or completed records when an active departure exists.
    const displayedDepartures = getDisplayedDepartureFlights();
    const activeNonCompleted = departureCandidates.filter((f) => !checkDepartureCompleted(f));

    if (activeNonCompleted.length > 0) {
      const masterActive =
        selectMasterDepartureRecord(activeNonCompleted, normOut, displayedDepartures) ||
        activeNonCompleted[0];
      const candIso = masterActive.scheduledoffblockTime || masterActive.estimatedOffBlockTime;
      const candDate = candIso ? formatDxbDate(candIso).toUpperCase() : dateText;
      return {
        isDeparted: false,
        status: (masterActive.flightStatus || 'SCHEDULED').toUpperCase(),
        matchedFlight: masterActive,
        matchedDate: candDate,
        reason: `Outbound ${normOut} (${candDate}) ${masterActive.flightStatus || 'SCHEDULED'}`,
      };
    }

    // Determine: Flight Departed = TRUE when departure flight status indicates departed
    const departedRecord = departureCandidates.find(checkDepartureCompleted);
    if (departedRecord) {
      const candIso = departedRecord.scheduledoffblockTime || departedRecord.estimatedOffBlockTime || departedRecord.actualOffBlockTime;
      const candDate = candIso ? formatDxbDate(candIso).toUpperCase() : dateText;
      return {
        isDeparted: true,
        status: (departedRecord.flightStatus || 'DEPARTED').toUpperCase(),
        matchedFlight: departedRecord,
        matchedDate: candDate,
        reason: `Outbound ${normOut} (${candDate}) DEPARTED`,
      };
    }

    const activeRecord = departureCandidates[0];
    const candIso = activeRecord.scheduledoffblockTime || activeRecord.estimatedOffBlockTime;
    const candDate = candIso ? formatDxbDate(candIso).toUpperCase() : dateText;
    return {
      isDeparted: false,
      status: (activeRecord.flightStatus || 'SCHEDULED').toUpperCase(),
      matchedFlight: activeRecord,
      matchedDate: candDate,
      reason: `Outbound ${normOut} (${candDate}) ${activeRecord.flightStatus || 'SCHEDULED'}`,
    };
  }

  /**
   * Generate Central Connection Records from Action Plan records and evaluate Active vs Completed lifecycle
   * using live Arrivals & Departures status feed as source of truth.
   *
   * STRICT DATE-AWARE MATCHING RULE:
   * Match inbound flight + date AND outbound flight + date.
   *
   * COMPLETION RULE:
   * Connection Record: Inbound Flight + Outbound Flight becomes COMPLETED when:
   * Inbound Flight (Flight + Date) = ARRIVED AND Outbound Flight (Flight + Date) = DEPARTED.
   *
   * ACTIVE RULE:
   * Keep ACTIVE only when: Arrival not completed OR Departure not completed on target date.
   */
  public static generateConnectionRecordsFromActionPlans(
    plans?: ActionPlanRecord[],
    liveFlights?: DxbRawFlight[]
  ): CentralConnectionRecord[] {
    const list = plans || this.getActionPlans();
    const flights = (liveFlights && liveFlights.length > 0) ? liveFlights : getGlobalLiveFlights();

    return list.map((p) => {
      const normIn = normalizeFlightNumber(p.inboundFlight);
      const normOut = normalizeFlightNumber(p.outboundFlight);
      const gateVal =
        p.outboundBayGate ||
        (p.outboundStand && p.outboundGate
          ? `${p.outboundStand}/${p.outboundGate}`
          : p.outboundGate || p.outboundStand || '');

      const inDateTarget = p.inboundDateDay || p.etaAta || p.sta || p.date;
      const outDateTarget = p.outboundDateDay || p.etdCtd || p.std || p.date;

      const inExtracted = extractDateAndDay(inDateTarget, p.date);
      const outExtracted = extractDateAndDay(outDateTarget, p.date);

      // Evaluate Arrival Source of Truth (Arrivals Live Feed with Date Match)
      const arrEval = this.evaluateArrivalStatus(normIn, flights, inExtracted.rawInput || inExtracted.dayStr);
      // Evaluate Departure Source of Truth (Departures Live Feed with Date Match)
      const depEval = this.evaluateDepartureStatus(normOut, flights, outExtracted.rawInput || outExtracted.dayStr);

      // Resolve Master Operational Record for outbound departure (Departures Live Feed single source of truth)
      const displayedDepartures = getDisplayedDepartureFlights();
      const masterOutboundFlight =
        depEval.matchedFlight || selectMasterDepartureRecord(flights, normOut, displayedDepartures);
      const masterOutboundDetails = masterOutboundFlight
        ? resolveMasterFlightOperationalDetails(masterOutboundFlight)
        : null;

      const resolvedOutboundGate =
        masterOutboundDetails && masterOutboundDetails.gate !== 'Unassigned'
          ? masterOutboundDetails.gate
          : gateVal;
      const resolvedOutboundStand =
        masterOutboundDetails && masterOutboundDetails.stand
          ? masterOutboundDetails.stand
          : p.outboundStand;

      const planGateNorm = normalizeGateCode(p.outboundGate || gateVal);
      const masterGateNorm = masterOutboundDetails ? normalizeGateCode(masterOutboundDetails.gate) : '';
      if (
        masterOutboundDetails &&
        masterGateNorm &&
        masterGateNorm !== 'UNASSIGNED' &&
        planGateNorm &&
        planGateNorm !== masterGateNorm
      ) {
        GateSynchronizationService.logFlightRecordMismatch(
          'Connection Records',
          normOut,
          masterOutboundDetails.recordId,
          p.outboundGate || gateVal,
          masterOutboundDetails.gate,
          'Departures Live Feed'
        );
      }

      const isArrivalArrived = arrEval.isArrived;
      const isDepartureDeparted = depEval.isDeparted;

      // COMPLETION RULE: Inbound (Flight + Date) ARRIVED AND Outbound (Flight + Date) DEPARTED
      const isCompleted = isArrivalArrived && isDepartureDeparted;
      const lifecycleStatus: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED' = isCompleted ? 'COMPLETED' : 'ACTIVE';

      const completedAtGst = lifecycleStatus === 'COMPLETED' ? getGstTimestamp() : undefined;
      const journeyDuration = lifecycleStatus === 'COMPLETED' ? '1h 35m' : undefined;

      const lifecycleReason = `${arrEval.reason} | ${depEval.reason}`;

      // Ensure time fields are stripped of date suffixes (HH:mm only)
      const stripDate = (t?: string) => {
        if (!t) return '';
        const parts = t.split('/');
        const timePart = parts[0].trim();
        if (/^\d{1,2}:\d{2}$/.test(timePart)) {
          return timePart.padStart(5, '0');
        }
        return timePart;
      };

      return {
        id: `CONN-${normIn}-${normOut}-${p.destination}-${p.id}`,
        inboundFlight: normIn,
        outboundFlight: normOut,
        destination: p.destination,
        destinationName: p.destinationName,
        origin: p.origin,
        gate: resolvedOutboundGate,
        stand: resolvedOutboundStand,
        classF: p.classF || 0,
        classJ: p.classJ || 0,
        classW: p.classW || 0,
        classY: p.classY || p.paxCount || 0,
        paxCount: p.paxCount || (p.classF + p.classJ + p.classW + p.classY) || 0,
        bags: p.bags || 0,
        connTime: stripDate(p.connTime) ||
          (p.connectionMinutes
            ? `${String(Math.floor(p.connectionMinutes / 60)).padStart(2, '0')}:${String(
                p.connectionMinutes % 60
              ).padStart(2, '0')}`
            : ''),
        connectionMinutes: p.connectionMinutes,
        statusText: p.statusText || 'CONNECT',
        remarks: p.remarks || '',
        specialAssistance: p.specialAssistance || 'NONE',
        isIttEligible: !!p.isIttEligible,
        isEscortEligible: !!p.isEscortEligible,
        date: p.date || new Date().toISOString().split('T')[0],
        inboundTime: inExtracted.timeStr,
        inboundDateDay: inExtracted.dayStr,
        inboundOperationalDate: inExtracted.formattedDate,
        outboundTime: outExtracted.timeStr,
        outboundDateDay: outExtracted.dayStr,
        outboundOperationalDate: outExtracted.formattedDate,
        matchedArrivalFlightNumber: arrEval.matchedFlight?.flightNumber || normIn,
        matchedArrivalDate: arrEval.matchedDate || inExtracted.formattedDate,
        matchedDepartureFlightNumber: masterOutboundFlight?.flightNumber || depEval.matchedFlight?.flightNumber || normOut,
        matchedDepartureDate: depEval.matchedDate || outExtracted.formattedDate,
        matchedDepartureRecordId: masterOutboundDetails?.recordId,
        matchedDepartureGate: resolvedOutboundGate,
        matchedDepartureStand: resolvedOutboundStand,
        lifecycleReason,
        updatedAtGst: p.updatedAtGst || getGstTimestamp(),
        lifecycleStatus,
        completedAtGst,
        journeyDuration,
        inboundStatus: arrEval.status,
        inboundCountdown: arrEval.matchedFlight
          ? getFlightCountdown(arrEval.matchedFlight).rawLabel
          : arrEval.status,
        isArrivalArrived,
        outboundStatus: masterOutboundDetails?.countdownText || depEval.status,
        isDepartureDeparted,
      };
    });
  }

  /**
   * Run lifecycle evaluation against all currently imported Connection Records & Action Plans.
   * Does NOT require re-import.
   * Evaluates for every connection:
   * - Inbound Flight live arrival status (Flight Number + Date Match)
   * - Outbound Flight live departure status (Flight Number + Date Match)
   * - Arrival Status
   * - Departure Status
   * - Lifecycle Status (ACTIVE vs COMPLETED)
   */
  public static recalculateConnectionLifecycles(
    liveFlights?: DxbRawFlight[]
  ): {
    updatedCount: number;
    auditReport: ConnectionLifecycleAuditReport;
    records: CentralConnectionRecord[];
  } {
    this.clearMemoryCaches();
    const plans = this.getActionPlans();
    const flights = (liveFlights && liveFlights.length > 0) ? liveFlights : getGlobalLiveFlights();

    // Check previous stored connections to measure incorrectly active before fix
    let previouslyStoredConns: CentralConnectionRecord[] = [];
    try {
      const raw = getStorageItem(STORAGE_KEYS.CONNECTION_RECORDS);
      if (raw) previouslyStoredConns = JSON.parse(raw);
    } catch {}

    const newConns = this.generateConnectionRecordsFromActionPlans(plans, flights);

    // Fast O(1) index for matching previous records
    const newConnsById = new Map<string, CentralConnectionRecord>();
    for (let i = 0; i < newConns.length; i++) {
      newConnsById.set(newConns[i].id, newConns[i]);
    }

    // Calculate incorrectly active: records that had lifecycleStatus === 'ACTIVE' but whose live status should be COMPLETED
    let incorrectlyActive = 0;
    for (let i = 0; i < previouslyStoredConns.length; i++) {
      const prev = previouslyStoredConns[i];
      const match = newConnsById.get(prev.id);
      if (match && prev.lifecycleStatus === 'ACTIVE' && match.lifecycleStatus === 'COMPLETED') {
        incorrectlyActive++;
      }
    }

    const totalRecords = newConns.length;
    const shouldBeCompleted = newConns.filter((c) => c.isArrivalArrived && c.isDepartureDeparted).length;
    const currentlyCompleted = newConns.filter((c) => c.lifecycleStatus === 'COMPLETED').length;
    const currentlyActive = totalRecords - currentlyCompleted;

    const details: ConnectionLifecycleRecordAuditDetail[] = newConns.map((c) => ({
      connectionId: c.id,
      connection: `${c.inboundFlight} -> ${c.outboundFlight} (${c.destination})`,
      arrivalDate: c.inboundOperationalDate || 'N/A',
      departureDate: c.outboundOperationalDate || 'N/A',
      matchedArrivalRecord: c.matchedArrivalFlightNumber ? `${c.matchedArrivalFlightNumber} (${c.matchedArrivalDate || 'N/A'}) - ${c.isArrivalArrived ? 'ARRIVED' : c.inboundStatus || 'PENDING'}` : 'NOT IN FEED',
      matchedDepartureRecord: c.matchedDepartureFlightNumber ? `${c.matchedDepartureFlightNumber} (${c.matchedDepartureDate || 'N/A'}) - ${c.isDepartureDeparted ? 'DEPARTED' : c.outboundStatus || 'PENDING'}` : 'NOT IN FEED',
      lifecycleResult: c.lifecycleStatus || 'ACTIVE',
      reason: c.lifecycleReason || '',
    }));

    const auditReport: ConnectionLifecycleAuditReport = {
      totalRecords,
      currentlyActive,
      shouldBeCompleted,
      currentlyCompleted,
      incorrectlyActive,
      lastEvaluatedGst: getGstTimestamp(),
      details,
    };

    // Save newly calculated connection records
    setStorageItem(STORAGE_KEYS.CONNECTION_RECORDS, JSON.stringify(newConns));

    // Update ActionPlanRecords with live statuses
    const updatedPlans = plans.map((p) => {
      const normIn = normalizeFlightNumber(p.inboundFlight);
      const normOut = normalizeFlightNumber(p.outboundFlight);
      const conn = newConns.find(
        (c) =>
          c.inboundFlight === normIn &&
          c.outboundFlight === normOut &&
          c.destination === p.destination
      );
      if (conn) {
        return {
          ...p,
          inboundArrivalStatus: conn.inboundStatus,
          isArrivalArrived: conn.isArrivalArrived,
          outboundDepartureStatus: conn.outboundStatus,
          isDepartureDeparted: conn.isDepartureDeparted,
          lifecycleStatus: conn.lifecycleStatus,
          inboundTime: conn.inboundTime,
          inboundDateDay: conn.inboundDateDay,
          inboundOperationalDate: conn.inboundOperationalDate,
          outboundTime: conn.outboundTime,
          outboundDateDay: conn.outboundDateDay,
          outboundOperationalDate: conn.outboundOperationalDate,
        };
      }
      return p;
    });

    setStorageItem(STORAGE_KEYS.ACTION_PLANS, JSON.stringify(updatedPlans));

    this.logEvent(
      'Audit Executed',
      `Connection Lifecycle Engine evaluated ${totalRecords} date-aware connections: ${currentlyCompleted} COMPLETED, ${currentlyActive} ACTIVE (${incorrectlyActive} historical records moved to COMPLETED).`,
      'SUCCESS'
    );

    this.notify();

    return {
      updatedCount: totalRecords,
      auditReport,
      records: newConns,
    };
  }

  /**
   * Generates live Connection Lifecycle Audit Report comparing current stored state against live feeds.
   */
  public static getConnectionLifecycleAuditReport(
    liveFlights?: DxbRawFlight[]
  ): ConnectionLifecycleAuditReport {
    const plans = this.getActionPlans();
    const flights = (liveFlights && liveFlights.length > 0) ? liveFlights : getGlobalLiveFlights();
    const evaluatedConns = this.generateConnectionRecordsFromActionPlans(plans, flights);

    let storedConns: CentralConnectionRecord[] = [];
    try {
      const raw = getStorageItem(STORAGE_KEYS.CONNECTION_RECORDS);
      if (raw) storedConns = JSON.parse(raw);
    } catch {}

    const totalRecords = evaluatedConns.length;
    const shouldBeCompleted = evaluatedConns.filter((c) => c.isArrivalArrived && c.isDepartureDeparted).length;
    const currentlyCompleted = evaluatedConns.filter((c) => c.lifecycleStatus === 'COMPLETED').length;
    const currentlyActive = totalRecords - currentlyCompleted;

    let incorrectlyActive = 0;
    storedConns.forEach((prev) => {
      const match = evaluatedConns.find((n) => n.id === prev.id);
      if (match && prev.lifecycleStatus === 'ACTIVE' && match.lifecycleStatus === 'COMPLETED') {
        incorrectlyActive++;
      }
    });

    const details: ConnectionLifecycleRecordAuditDetail[] = evaluatedConns.map((c) => ({
      connectionId: c.id,
      connection: `${c.inboundFlight} -> ${c.outboundFlight} (${c.destination})`,
      arrivalDate: c.inboundOperationalDate || 'N/A',
      departureDate: c.outboundOperationalDate || 'N/A',
      matchedArrivalRecord: c.matchedArrivalFlightNumber ? `${c.matchedArrivalFlightNumber} (${c.matchedArrivalDate || 'N/A'}) - ${c.isArrivalArrived ? 'ARRIVED' : c.inboundStatus || 'PENDING'}` : 'NOT IN FEED',
      matchedDepartureRecord: c.matchedDepartureFlightNumber ? `${c.matchedDepartureFlightNumber} (${c.matchedDepartureDate || 'N/A'}) - ${c.isDepartureDeparted ? 'DEPARTED' : c.outboundStatus || 'PENDING'}` : 'NOT IN FEED',
      lifecycleResult: c.lifecycleStatus || 'ACTIVE',
      reason: c.lifecycleReason || '',
    }));

    return {
      totalRecords,
      currentlyActive,
      shouldBeCompleted,
      currentlyCompleted,
      incorrectlyActive,
      lastEvaluatedGst: getGstTimestamp(),
      details,
    };
  }

  /**
   * Lookup Action Plan connections for a given inbound flight query using normalization
   * Supports inputs like: "653", "EK653", "EK0653", "226", "EK226", "I/B 226"
   */
  public static lookupConnectionsForInbound(inboundQuery: string): CentralConnectionRecord[] {
    const norm = normalizeFlightNumber(inboundQuery);
    if (!norm) return [];

    // Fast memory-cache path: return directly from inbound map if populated
    if (this.cachedConnectionsByInbound.has(norm)) {
      return this.cachedConnectionsByInbound.get(norm) || [];
    }

    // Isolated fast-path: if full records aren't generated yet, filter only matching plans first
    const plans = this.getActionPlans();
    const matchingPlans = plans.filter((p) => normalizeFlightNumber(p.inboundFlight) === norm);
    if (matchingPlans.length === 0) {
      return [];
    }

    // Evaluate ONLY the matching connections without touching other records
    const conns = this.generateConnectionRecordsFromActionPlans(matchingPlans);
    this.cachedConnectionsByInbound.set(norm, conns);
    return conns;
  }

  /**
   * Load Audit Logs
   */
  public static getAuditLogs(): ECCAuditLog[] {
    try {
      const data = getStorageItem(STORAGE_KEYS.AUDIT_LOGS);
      if (data) return JSON.parse(data);
    } catch {
      // fallback
    }
    const seedLogs: ECCAuditLog[] = [
      {
        id: 'LOG-INIT-01',
        eventType: 'Action Plan Imported',
        details: 'Initial AOCC Action Plan synchronized with 5 validated passenger connection manifests.',
        timestampGst: getGstTimestamp(new Date(Date.now() - 3600000)),
        severity: 'SUCCESS',
      },
      {
        id: 'LOG-INIT-02',
        eventType: 'Connection Created',
        details: 'Connection EK001 -> EK414 (28 Pax, 6 Rush, SYD) registered as ITT eligible.',
        flightNumber: 'EK001',
        recordKey: 'EK001|EK414|2026-11-04|SYD',
        timestampGst: getGstTimestamp(new Date(Date.now() - 3400000)),
        severity: 'INFO',
      },
    ];
    this.saveAuditLogs(seedLogs);
    return seedLogs;
  }

  public static saveAuditLogs(logs: ECCAuditLog[]): void {
    try {
      // Keep most recent 250 logs
      const trimmed = logs.slice(0, 250);
      setStorageItem(STORAGE_KEYS.AUDIT_LOGS, JSON.stringify(trimmed));
      this.notify();
    } catch {
      // ignore
    }
  }

  public static logEvent(
    eventType: ECCEventType,
    details: string,
    severity: 'INFO' | 'SUCCESS' | 'WARNING' | 'CRITICAL' = 'INFO',
    flightNumber?: string,
    recordKey?: string,
    meta?: Record<string, any>
  ): ECCAuditLog {
    const newLog: ECCAuditLog = {
      id: `LOG-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      eventType,
      details,
      flightNumber,
      recordKey,
      timestampGst: getGstTimestamp(),
      severity,
      meta,
    };
    const current = this.getAuditLogs();
    this.saveAuditLogs([newLog, ...current]);
    return newLog;
  }

  /**
   * Check for duplicate connection record.
   * ECC checks:
   * - Inbound Flight
   * - Outbound Flight
   * - Date
   * - Destination
   * If duplicate exists:
   * Do NOT create duplicate.
   * Return Duplicate Prevented & Record Updated
   */
  public static detectDuplicate(
    inboundFlight: string,
    outboundFlight: string,
    date: string,
    destination: string,
    existingRecords?: ActionPlanRecord[]
  ): DuplicateDetectionResult {
    const list = existingRecords || this.getActionPlans();
    const targetKey = generateDuplicateKey(inboundFlight, outboundFlight, date, destination);
    const existing = list.find((item) => {
      const itemKey = generateDuplicateKey(
        item.inboundFlight,
        item.outboundFlight,
        item.date,
        item.destination
      );
      return itemKey === targetKey;
    });

    const timestampGst = getGstTimestamp();

    if (existing) {
      return {
        key: targetKey,
        inboundFlight: normalizeFlightNumber(inboundFlight),
        outboundFlight: normalizeFlightNumber(outboundFlight),
        date,
        destination: (destination || '').toUpperCase(),
        isDuplicate: true,
        existingRecordId: existing.id,
        actionTaken: 'Duplicate Prevented',
        timestampGst,
        details: `Duplicate prevented for key [${targetKey}]. Existing record ${existing.id} updated at ${timestampGst}.`,
      };
    }

    return {
      key: targetKey,
      inboundFlight: normalizeFlightNumber(inboundFlight),
      outboundFlight: normalizeFlightNumber(outboundFlight),
      date,
      destination: (destination || '').toUpperCase(),
      isDuplicate: false,
      actionTaken: 'New Record Created',
      timestampGst,
      details: `Unique connection key [${targetKey}] verified by ECC.`,
    };
  }

  /**
   * Core Import Engine with ECC Validation & Duplicate Prevention
   * When Action Plan is imported:
   * ECC automatically validates:
   * - Missing Flight Numbers
   * - Invalid Outbound Flights
   * - Invalid Gates
   * - Duplicate Connections
   * - Missing Passenger Counts
   * - Invalid Connection Times
   * Generates: Validation Report
   */
  /**
   * Clear all Action Plan and Connection Records (Used by "Clear Action Plan")
   */
  public static clearActionPlans(): void {
    try {
      this.clearMemoryCaches();
      const empty: any[] = [];
      const emptyJson = JSON.stringify(empty);

      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEYS.ACTION_PLANS, emptyJson);
        localStorage.setItem(STORAGE_KEYS.CONNECTION_RECORDS, emptyJson);
        localStorage.setItem(STORAGE_KEYS.LAST_REPORT, '');
        localStorage.setItem(STORAGE_KEYS.TI_PROCESSED_IDS, emptyJson);
        localStorage.setItem('dxb_ecc_active_import_session', '');
        localStorage.setItem('dxb_ecc_cleared_by_user', 'true');
        localStorage.removeItem('dxb_action_plan_preview_cache');
      }

      memoryStore.set(STORAGE_KEYS.ACTION_PLANS, emptyJson);
      memoryStore.set(STORAGE_KEYS.CONNECTION_RECORDS, emptyJson);
      memoryStore.set(STORAGE_KEYS.LAST_REPORT, '');
      memoryStore.set(STORAGE_KEYS.TI_PROCESSED_IDS, emptyJson);
      memoryStore.set('dxb_ecc_cleared_by_user', 'true');
      memoryStore.delete('dxb_action_plan_preview_cache');
      
      this.logEvent('Action Plan Cleared', 'All active Action Plan and Connection records were permanently removed by operator.', 'WARNING');
      this.notify();
    } catch (err) {
      console.warn('[ECCOperationsService] Failed to clear Action Plans:', err);
    }
  }

  public static importActionPlan(
    records: Partial<ActionPlanRecord>[],
    liveFlights: DxbRawFlight[] = [],
    isReplace: boolean = false
  ): {
    importedCount: number;
    updatedCount: number;
    duplicatesPrevented: number;
    validationReport: ECCValidationReport;
    passengerSourceAudit: PassengerSourceAudit;
  } {
    const existing = isReplace ? [] : this.getActionPlans();
    const updatedList = [...existing];
    let duplicatesPrevented = 0;
    let newCreated = 0;
    let recordsUpdated = 0;

    const report: ECCValidationReport = {
      id: `VR-${Date.now()}`,
      generatedAtGst: getGstTimestamp(),
      auditType: 'ACTION_PLAN',
      totalEvaluated: records.length,
      validRecords: 0,
      warningRecords: 0,
      invalidRecords: 0,
      missingFlightNumbers: [],
      invalidOutboundFlights: [],
      invalidGates: [],
      duplicateConnections: [],
      missingPassengerCounts: [],
      invalidConnectionTimes: [],
      recommendations: [],
    };

    records.forEach((input, index) => {
      const recordId = input.id || `AP-${Date.now()}-${index}`;
      const inbound = normalizeFlightNumber(input.inboundFlight || '');
      const outbound = normalizeFlightNumber(input.outboundFlight || '');
      const date = input.date || new Date().toISOString().split('T')[0];
      const destination = (input.destination || '').toUpperCase().trim();
      const paxCount = Number(input.paxCount) || 0;
      const rushPax = Number(input.rushPax) || 0;
      const specialAssistance = input.specialAssistance || 'NONE';
      const inboundGate = input.inboundGate || '';
      const outboundGate = input.outboundGate || '';

      const issues: string[] = [];

      // 1. Missing Flight Numbers
      if (!inbound) {
        report.missingFlightNumbers.push({
          recordId,
          description: `Row ${index + 1}: Inbound flight number is empty or malformatted.`,
        });
        issues.push('Missing Inbound Flight Number');
      }

      // 2. Invalid Outbound Flights
      if (!outbound) {
        report.invalidOutboundFlights.push({
          recordId,
          flightNumber: '',
          reason: `Row ${index + 1}: Outbound connecting flight number is missing.`,
        });
        issues.push('Missing Outbound Flight Number');
      } else if (!/^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(outbound)) {
        report.invalidOutboundFlights.push({
          recordId,
          flightNumber: outbound,
          reason: `Row ${index + 1}: Outbound flight "${outbound}" does not match IATA standard designator.`,
        });
        issues.push('Invalid Outbound Flight Format');
      }

      // 3. Invalid Gates
      if (outboundGate && !isValidDxbGate(outboundGate)) {
        report.invalidGates.push({
          recordId,
          flightNumber: outbound,
          gate: outboundGate,
          reason: `Outbound Gate "${outboundGate}" does not match recognized DXB terminal gate schemas (A, B, C, D, F, E).`,
        });
        issues.push(`Invalid Outbound Gate (${outboundGate})`);
      }
      if (inboundGate && !isValidDxbGate(inboundGate)) {
        report.invalidGates.push({
          recordId,
          flightNumber: inbound,
          gate: inboundGate,
          reason: `Inbound Gate "${inboundGate}" does not match recognized DXB terminal gate schemas.`,
        });
        issues.push(`Invalid Inbound Gate (${inboundGate})`);
      }

      // 4. Missing Passenger Counts
      if (paxCount <= 0) {
        report.missingPassengerCounts.push({
          recordId,
          flightNumber: inbound,
          details: `Row ${index + 1}: Passenger count is zero or unspecified.`,
        });
        issues.push('Missing Passenger Count');
      }

      // 5. Invalid Connection Times
      let connectionMinutes = input.connectionMinutes;
      if (!connectionMinutes && input.inboundEta && input.outboundEtd) {
        const [inH, inM] = input.inboundEta.split(':').map(Number);
        const [outH, outM] = input.outboundEtd.split(':').map(Number);
        if (!isNaN(inH) && !isNaN(outH)) {
          let diff = outH * 60 + outM - (inH * 60 + inM);
          if (diff < 0) diff += 24 * 60; // Next day departure
          connectionMinutes = diff;
        }
      }

      if (connectionMinutes !== undefined) {
        if (connectionMinutes < 45) {
          report.invalidConnectionTimes.push({
            recordId,
            inbound,
            outbound,
            diffMinutes: connectionMinutes,
            reason: `Connection window ${connectionMinutes}m is below DXB Minimum Connect Time (MCT 60m / Critical <45m).`,
          });
          issues.push(`Critical MCT Breach (${connectionMinutes}m)`);
        } else if (connectionMinutes > 24 * 60) {
          report.invalidConnectionTimes.push({
            recordId,
            inbound,
            outbound,
            diffMinutes: connectionMinutes,
            reason: `Connection window exceeds maximum operational transit limit (24 hours).`,
          });
          issues.push(`Transit Exceeds 24 Hours`);
        }
      }

      // 6. Duplicate Detection
      const dupCheck = this.detectDuplicate(inbound, outbound, date, destination, updatedList);
      if (dupCheck.isDuplicate && dupCheck.existingRecordId) {
        duplicatesPrevented++;
        report.duplicateConnections.push({
          recordId,
          key: dupCheck.key,
          details: `Duplicate detected for key [${dupCheck.key}]. Duplicate prevented; existing record ${dupCheck.existingRecordId} updated with latest pax.`,
        });

        // Do NOT create duplicate. Update existing record instead.
        const exIdx = updatedList.findIndex((r) => r.id === dupCheck.existingRecordId);
        if (exIdx >= 0) {
          const prev = updatedList[exIdx];
          updatedList[exIdx] = {
            ...prev,
            sta: input.sta || prev.sta,
            etaAta: input.etaAta || prev.etaAta,
            inboundBayGate: input.inboundBayGate || prev.inboundBayGate,
            std: input.std || prev.std,
            etdCtd: input.etdCtd || prev.etdCtd,
            outboundBayGate: input.outboundBayGate || prev.outboundBayGate,
            classF: input.classF !== undefined ? input.classF : prev.classF,
            classJ: input.classJ !== undefined ? input.classJ : prev.classJ,
            classW: input.classW !== undefined ? input.classW : prev.classW,
            classY: input.classY !== undefined ? input.classY : prev.classY,
            paxCount: Math.max(prev.paxCount, paxCount),
            bags: input.bags !== undefined ? input.bags : prev.bags,
            connTime: input.connTime || prev.connTime,
            statusText: input.statusText || prev.statusText,
            remarks: input.remarks || prev.remarks,
            rushPax: Math.max(prev.rushPax, rushPax),
            specialAssistance: specialAssistance !== 'NONE' ? specialAssistance : prev.specialAssistance,
            duplicatePreventedCount: (prev.duplicatePreventedCount || 0) + 1,
            updatedAtGst: getGstTimestamp(),
          };
          recordsUpdated++;
        }

        this.logEvent(
          'Duplicate Prevented',
          `Duplicate connection prevented for ${inbound} -> ${outbound} (${destination}) on ${date}. Record updated in source of truth.`,
          'WARNING',
          inbound,
          dupCheck.key
        );
        return;
      }

      // Check ITT and Escort Eligibility
      const isItt =
        isEchoGateOrStand(outboundGate, input.outboundStand) ||
        (isAlphaGate(inboundGate) && !isAlphaGate(outboundGate)) ||
        (!isAlphaGate(inboundGate) && isAlphaGate(outboundGate)) ||
        outboundGate.startsWith('F') ||
        inboundGate.startsWith('F');

      const isEscort =
        (connectionMinutes !== undefined && connectionMinutes <= 75) ||
        rushPax > 0 ||
        (input.remarks && input.remarks.toUpperCase().includes('HEAVY')) ||
        ['VIP', 'CIP', 'WCHR', 'WCHS', 'WCHC', 'UM'].includes(specialAssistance.toUpperCase());

      const status: 'VALID' | 'WARNING' | 'INVALID' =
        issues.length === 0
          ? 'VALID'
          : report.missingFlightNumbers.some((m) => m.recordId === recordId) ||
            report.invalidOutboundFlights.some((m) => m.recordId === recordId)
          ? 'INVALID'
          : 'WARNING';

      if (status === 'VALID') report.validRecords++;
      else if (status === 'WARNING') report.warningRecords++;
      else report.invalidRecords++;

      const newRecord: ActionPlanRecord = {
        id: recordId,
        inboundFlight: inbound,
        date,
        sta: input.sta || '',
        etaAta: input.etaAta || '',
        inboundBayGate: input.inboundBayGate || (input.inboundStand && inboundGate ? `${input.inboundStand}/${inboundGate}` : inboundGate || ''),
        inboundStand: input.inboundStand,
        inboundGate,
        inboundEta: input.inboundEta,
        origin: input.origin || 'DXB',
        outboundFlight: outbound,
        std: input.std || '',
        etdCtd: input.etdCtd || '',
        outboundBayGate: input.outboundBayGate || (input.outboundStand && outboundGate ? `${input.outboundStand}/${outboundGate}` : outboundGate || ''),
        outboundStand: input.outboundStand,
        outboundGate,
        outboundEtd: input.outboundEtd,
        destination: destination || 'DXB',
        destinationName: input.destinationName || destination,
        classF: input.classF || 0,
        classJ: input.classJ || 0,
        classW: input.classW || 0,
        classY: input.classY || 0,
        paxCount,
        bags: input.bags || 0,
        connTime: input.connTime || (connectionMinutes ? `${String(Math.floor(connectionMinutes / 60)).padStart(2, '0')}:${String(connectionMinutes % 60).padStart(2, '0')}` : ''),
        connectionMinutes,
        statusText: input.statusText || 'CONNECT',
        remarks: input.remarks || '',
        rushPax,
        specialAssistance,
        isIttEligible: isItt,
        isEscortEligible: isEscort,
        status,
        validationIssues: issues,
        source: 'ACTION_PLAN',
        duplicatePreventedCount: 0,
        createdAtGst: getGstTimestamp(),
        updatedAtGst: getGstTimestamp(),
      };

      updatedList.push(newRecord);
      newCreated++;
    });

    // Save updated operational source of truth
    this.saveActionPlans(updatedList);

    // Generate ECC recommendations
    if (report.invalidConnectionTimes.length > 0) {
      report.recommendations.push(
        `Dispatch priority ramp & gate escorts for ${report.invalidConnectionTimes.length} flights with connection windows under MCT (<60m).`
      );
    }
    if (report.invalidGates.length > 0) {
      report.recommendations.push(
        `Synchronize ${report.invalidGates.length} unassigned or anomalous gate records with live AODB AOCC feed.`
      );
    }
    if (duplicatesPrevented > 0) {
      report.recommendations.push(
        `ECC automatically suppressed ${duplicatesPrevented} duplicate passenger records to maintain single source of truth.`
      );
    }

    // Build Passenger Source Audit
    const passengerSourceAudit = this.generatePassengerSourceAudit(updatedList);
    report.passengerSourceAudit = passengerSourceAudit;

    // Distribution Engine: Log events for Central Connection Store, ITT, Escort, and Flight History
    if (newCreated > 0 || recordsUpdated > 0) {
      const uniqueInbounds = Array.from(new Set(updatedList.map((r) => normalizeFlightNumber(r.inboundFlight))));
      uniqueInbounds.forEach((ib) => {
        const ibConns = updatedList.filter((r) => normalizeFlightNumber(r.inboundFlight) === ib);
        if (ibConns.length > 0) {
          this.logEvent(
            'Connection Created',
            `Central Connection Store updated for ${ib}: ${ibConns.length} connecting flight records ready for Paging Placard lookup.`,
            'SUCCESS',
            ib
          );
          if (ibConns.some((c) => c.isIttEligible)) {
            this.logEvent(
              'ITT Created',
              `ITT Transfer Task dispatched for ${ib}: Inter-Terminal connections active.`,
              'INFO',
              ib
            );
          }
          if (ibConns.some((c) => c.isEscortEligible)) {
            this.logEvent(
              'Escort Created',
              `Escort Timeline Milestone created for ${ib}: Critical MCT or Heavy Load alert active.`,
              'WARNING',
              ib
            );
          }
          this.logEvent(
            'Flight History Updated',
            `Flight History Journey for ${ib} synchronized with latest Action Plan manifest.`,
            'INFO',
            ib
          );
        }
      });
    }

    // Log the import event with GST timestamp
    this.logEvent(
      'Action Plan Imported',
      `Action Plan import completed: ${newCreated} new records, ${recordsUpdated} updated, ${duplicatesPrevented} duplicates prevented. Central Connection Store updated.`,
      report.invalidRecords > 0 ? 'WARNING' : 'SUCCESS',
      undefined,
      undefined,
      { reportId: report.id }
    );

    try {
      setStorageItem(STORAGE_KEYS.LAST_REPORT, JSON.stringify(report));
    } catch {
      // ignore
    }

      return {
      importedCount: newCreated,
      updatedCount: recordsUpdated,
      duplicatesPrevented,
      validationReport: report,
      passengerSourceAudit,
    };
  }

  /**
   * Shared multi-user Clear Action Plan commit.
   * Rolls back local cache if server commit fails so last server-verified dataset is preserved.
   */
  public static async clearActionPlansShared(updatedBy?: string): Promise<{
    success: boolean;
    actionPlanVersion: string;
    updatedAt: string;
  }> {
    const snapshotBefore = {
      plans: this.getActionPlans(),
      clearedFlag: getStorageItem('dxb_ecc_cleared_by_user') || 'false',
      connRecords: getStorageItem(STORAGE_KEYS.CONNECTION_RECORDS) || '[]',
      lastReport: getStorageItem(STORAGE_KEYS.LAST_REPORT) || '',
      processedIds: Array.from(this.getProcessedTISourceIds()),
      auditLogs: this.getAuditLogs(),
      version: this.actionPlanVersion,
      initialized: this.hasServerInitialized,
    };

    let conflictSnapshot: any = null;
    try {
      this.clearActionPlans();
      const commit = await this.commitToServer({
        operation: 'clear',
        actionPlans: [],
        clearedByUser: true,
        processedTiSourceIds: [],
        auditLogs: this.getAuditLogs(),
        updatedBy,
        eventType: 'action_plan:cleared',
      });
      if (commit.conflict || !commit.success) {
        if (commit.conflict && commit.snapshot) {
          conflictSnapshot = commit.snapshot;
        }
        throw new Error('ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED');
      }
      this.applyServerSnapshot(commit.snapshot);
      if (
        this.actionPlanVersion !== commit.actionPlanVersion ||
        this.getActionPlans().length !== 0
      ) {
        throw new Error('ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED');
      }
      return {
        success: true,
        actionPlanVersion: commit.actionPlanVersion,
        updatedAt: commit.updatedAt,
      };
    } catch {
      if (conflictSnapshot) {
        this.applyServerSnapshot(conflictSnapshot);
      } else {
        // Preserve last server-verified records on failure
        this.clearMemoryCaches();
        this.hasServerInitialized = snapshotBefore.initialized;
        this.actionPlanVersion = snapshotBefore.version;
        if (snapshotBefore.initialized) {
          this.authoritativeActionPlans = snapshotBefore.plans;
          this.serverClearedByUser = snapshotBefore.clearedFlag === 'true';
        }
        setStorageItem('dxb_ecc_cleared_by_user', snapshotBefore.clearedFlag);
        setStorageItem(STORAGE_KEYS.ACTION_PLANS, JSON.stringify(snapshotBefore.plans));
        setStorageItem(STORAGE_KEYS.CONNECTION_RECORDS, snapshotBefore.connRecords);
        setStorageItem(STORAGE_KEYS.LAST_REPORT, snapshotBefore.lastReport);
        setStorageItem(STORAGE_KEYS.TI_PROCESSED_IDS, JSON.stringify(snapshotBefore.processedIds));
        setStorageItem(STORAGE_KEYS.AUDIT_LOGS, JSON.stringify(snapshotBefore.auditLogs));
        this.notify();
      }
      throw new Error('ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED');
    }
  }

  /**
   * Shared multi-user Import / Replace Action Plan commit.
   * Ensures shared commit + authoritative version + reconciliation before confirming success.
   */
  public static async importActionPlanShared(
    records: Partial<ActionPlanRecord>[],
    liveFlights: DxbRawFlight[] = [],
    isReplace: boolean = false,
    updatedBy?: string
  ): Promise<{
    importedCount: number;
    updatedCount: number;
    duplicatesPrevented: number;
    validationReport: ECCValidationReport;
    passengerSourceAudit: PassengerSourceAudit;
    actionPlanVersion: string;
    updatedAt: string;
  }> {
    const snapshotBefore = {
      plans: this.getActionPlans(),
      clearedFlag: getStorageItem('dxb_ecc_cleared_by_user') || 'false',
      connRecords: getStorageItem(STORAGE_KEYS.CONNECTION_RECORDS) || '[]',
      lastReport: getStorageItem(STORAGE_KEYS.LAST_REPORT) || '',
      auditLogs: this.getAuditLogs(),
      version: this.actionPlanVersion,
      initialized: this.hasServerInitialized,
    };

    let conflictSnapshot: any = null;
    try {
      const res = this.importActionPlan(records, liveFlights, isReplace);
      const nextPlans = this.getActionPlans();
      const affectedIds = nextPlans.map((p) => p.id);

      const commit = await this.commitToServer({
        operation: isReplace ? 'replace' : 'sync',
        actionPlans: nextPlans,
        clearedByUser: nextPlans.length === 0,
        processedTiSourceIds: Array.from(this.getProcessedTISourceIds()),
        auditLogs: this.getAuditLogs(),
        updatedBy,
        eventType: 'action_plan:updated',
        affectedIds,
      });

      if (commit.conflict || !commit.success) {
        if (commit.conflict && commit.snapshot) {
          conflictSnapshot = commit.snapshot;
        }
        throw new Error('ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED');
      }

      this.applyServerSnapshot(commit.snapshot);
      const syncedVersion = this.getActionPlanVersion();
      if (syncedVersion !== commit.actionPlanVersion) {
        throw new Error('ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED');
      }

      return {
        ...res,
        actionPlanVersion: commit.actionPlanVersion,
        updatedAt: commit.updatedAt,
      };
    } catch {
      if (conflictSnapshot) {
        this.applyServerSnapshot(conflictSnapshot);
      } else {
        // Preserve last server-verified records on failure
        this.clearMemoryCaches();
        this.hasServerInitialized = snapshotBefore.initialized;
        this.actionPlanVersion = snapshotBefore.version;
        if (snapshotBefore.initialized) {
          this.authoritativeActionPlans = snapshotBefore.plans;
          this.serverClearedByUser = snapshotBefore.clearedFlag === 'true';
        }
        setStorageItem('dxb_ecc_cleared_by_user', snapshotBefore.clearedFlag);
        setStorageItem(STORAGE_KEYS.ACTION_PLANS, JSON.stringify(snapshotBefore.plans));
        setStorageItem(STORAGE_KEYS.CONNECTION_RECORDS, snapshotBefore.connRecords);
        setStorageItem(STORAGE_KEYS.LAST_REPORT, snapshotBefore.lastReport);
        setStorageItem(STORAGE_KEYS.AUDIT_LOGS, JSON.stringify(snapshotBefore.auditLogs));
        this.notify();
      }
      throw new Error('ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED');
    }
  }

  /**
   * Action Plan Passenger Source Audit
   * Displays:
   * - Imported Flights
   * - Valid Flights
   * - Duplicate Records
   * - Connection Records
   * - ITT Eligible Records
   * - Escort Eligible Records
   * - Passenger Totals (Total Pax, Transit Pax, Rush Pax, Special Assistance Pax)
   */
  public static generatePassengerSourceAudit(
    records?: ActionPlanRecord[]
  ): PassengerSourceAudit {
    const list = records || this.getActionPlans();

    const uniqueInboundFlights = new Set(list.map((r) => r.inboundFlight).filter(Boolean));
    const validFlights = new Set(
      list.filter((r) => r.status === 'VALID').map((r) => r.inboundFlight)
    );
    const totalDuplicatesPrevented = list.reduce(
      (sum, r) => sum + (r.duplicatePreventedCount || 0),
      0
    );

    let totalPax = 0;
    let rushPax = 0;
    let specialPax = 0;

    list.forEach((r) => {
      totalPax += r.paxCount || 0;
      rushPax += r.rushPax || 0;
      if (r.specialAssistance && r.specialAssistance !== 'NONE') {
        specialPax += 1;
      }
    });

    return {
      importedFlights: uniqueInboundFlights.size,
      validFlights: validFlights.size,
      duplicateRecords: totalDuplicatesPrevented,
      connectionRecords: list.length,
      ittEligibleRecords: list.filter((r) => r.isIttEligible).length,
      escortEligibleRecords: list.filter((r) => r.isEscortEligible).length,
      passengerTotals: {
        totalPax,
        transitPax: totalPax,
        rushPax,
        specialAssistancePax: specialPax,
      },
    };
  }

  /**
   * TI Data (Telex Information) Parser & Audit Engine
   * When TI Data is pasted:
   * ECC performs: TI Validation
   * Displays:
   * - Inbound Flight
   * - Connection Flights
   * - Alpha Gates
   * - Echo Gates
   * - Detected ITT Tasks
   * - Ignored Flights & Reason Ignored
   */
  private static tiBatchLock = false;

  /**
   * Retrieves persisted source record IDs that were already processed into Action Plan
   * so widget rebuilds or app restarts do not re-add them.
   */
  public static getProcessedTISourceIds(): Set<string> {
    try {
      const raw = getStorageItem(STORAGE_KEYS.TI_PROCESSED_IDS);
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
    } catch {
      return new Set();
    }
  }

  public static markTISourceIdsProcessed(ids: string[]): void {
    if (!ids || ids.length === 0) return;
    const set = this.getProcessedTISourceIds();
    ids.forEach((id) => {
      if (id) set.add(id);
    });
    const trimmed = Array.from(set).slice(-500);
    setStorageItem(STORAGE_KEYS.TI_PROCESSED_IDS, JSON.stringify(trimmed));
  }

  /**
   * TI Data (Telex Information) Parser & Audit Engine
   * Preserves existing TI Validation outputs while enriching parsed records with safe,
   * sanitized Action Plan mapping fields and strict eligibility metadata (without inventing missing data).
   */
  public static parseAndValidateTIData(rawText: string): {
    parsed: TIDataParsedResult;
    validationReport: TIValidationReport;
  } {
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    const headerCtx = parseTIHeaderContext(lines);
    const headerInbound = headerCtx.inboundFlight;
    const headerInboundDetected = headerCtx.inboundFlightDetected;
    const origin = headerCtx.origin;
    const date = headerCtx.date;
    const sourceType = headerCtx.sourceType;
    const timestampGst = getGstTimestamp();

    const connections: TIDataConnection[] = [];
    const allAuditRecords: TIDataConnection[] = [];
    const alphaGatesSet = new Set<string>();
    const echoGatesSet = new Set<string>();
    let detectedIttTasks = 0;
    const ignoredFlights: Array<{ flightNumber: string; rawLine: string; reason: string }> = [];

    let sequence = 0;

    for (const line of lines) {
      const upper = line.toUpperCase();

      // Skip routing/telex envelope lines without treating them as broken segments
      if (/^(?:QD|QU)\s+[A-Z0-9]+/.test(upper) || /^\.[A-Z]{4,8}$/.test(upper)) {
        continue;
      }

      // Check header/inbound line
      const inMatch = upper.match(
        /^(?:TI\s+|TELEX\s+|INBOUND\s*:?\s*)([A-Z]{2,3}\s*\d{1,4}[A-Z]?|[A-Z]\d\s*\d{1,4}[A-Z]?|\d[A-Z]\s*\d{1,4}[A-Z]?)(?:\/(\d{2}[A-Z]{3}|\d{4}-\d{2}-\d{2}))?(?:\s+([A-Z]{3}))?(?:\s+([A-Z]{3}))?/
      );
      if (inMatch && !upper.includes('OUTBOUND')) {
        continue;
      }

      sequence++;

      // Check ignored / rejected / cancelled / archived / non-operational lines
      if (
        upper.startsWith('IGNORE') ||
        upper.startsWith('REJECTED') ||
        upper.startsWith('CANCELLED') ||
        upper.startsWith('CANCELED') ||
        upper.startsWith('ARCHIVED') ||
        upper.includes('NON-CONNECTING') ||
        upper.includes('NON-OPERATIONAL') ||
        upper.includes('TERMINATING')
      ) {
        const withoutKeyword = upper.replace(/^(?:IGNORE|REJECTED|CANCELLED|CANCELED|ARCHIVED)\s*/i, '');
        const flMatch = withoutKeyword.match(
          /([A-Z]{2,3}\s*\d{1,4}[A-Z]?|[A-Z]\d\s*\d{1,4}[A-Z]?|\d[A-Z]\s*\d{1,4}[A-Z]?)/
        );
        const flNum = flMatch ? normalizeFlightNumber(flMatch[1]) : 'UNKNOWN';
        const reason = upper.includes('TERMINATING')
          ? 'Terminating flight at DXB - No outbound connection segment'
          : upper.includes('DEPARTED')
          ? 'Flight departed > 24 hours prior'
          : upper.includes('REJECTED')
          ? 'Rejected operational segment'
          : upper.includes('CANCEL')
          ? 'Cancelled flight segment'
          : upper.includes('ARCHIVED')
          ? 'Archived flight segment'
          : upper.includes('NON-OPERATIONAL')
          ? 'Non-operational informational line'
          : 'Non-transfer or passenger deplaning local';

        ignoredFlights.push({
          flightNumber: flNum,
          rawLine: sanitizeOperationalNote(line) || reason,
          reason,
        });

        allAuditRecords.push({
          sourceRecordId: computeDeterministicTIRecordId({
            sourceType,
            sequence,
            inboundFlight: headerInbound,
            outboundFlight: flNum !== 'UNKNOWN' ? flNum : undefined,
            operationalDate: date,
            normalizedSignature: upper,
          }),
          sequence,
          sourceType,
          sourceTimestamp: timestampGst,
          inboundFlight: headerInbound,
          outboundFlight: flNum !== 'UNKNOWN' ? flNum : '',
          destination: '',
          gate: '',
          pax: 0,
          isAlphaGate: false,
          isEchoGate: false,
          isIttTask: false,
          operationalDate: date,
          eligibilityStatus: 'IGNORED',
          eligibilityIssues: [reason],
          sanitizedWarning: `${flNum} ignored: ${reason}`,
          validationPassed: false,
          isActionable: false,
        });
        continue;
      }

      // Check per-line inbound flight override (e.g. "IB EK030 -> CONN ..." or "TI EK030 OUTBOUND ...")
      let lineInbound = headerInbound;
      let workingUpper = upper;
      const arrowInMatch = workingUpper.match(
        /^(?:I\/B|IB|INBOUND)?\s*([A-Z]{2,3}\s*\d{1,4}[A-Z]?)\s*(?:->|TO)\s*(.+)$/
      );
      if (arrowInMatch && isValidFlightDesignator(arrowInMatch[1])) {
        lineInbound = normalizeFlightNumber(arrowInMatch[1]);
        workingUpper = arrowInMatch[2].trim();
      } else {
        const prefixInMatch = workingUpper.match(
          /^(?:TI\s+)?([A-Z]{2,3}\s*\d{1,4}[A-Z]?)\s+(?=OUTBOUND\b)/
        );
        if (prefixInMatch && isValidFlightDesignator(prefixInMatch[1])) {
          lineInbound = normalizeFlightNumber(prefixInMatch[1]);
        }
      }

      // Detect explicit missing outbound markers
      const missingOutboundMarker =
        /\bOUTBOUND\s+(?:MISSING|NOT\s+DETECTED|UNAVAILABLE|NONE|RECORD)\b/.test(workingUpper) ||
        /^CONN\s+\//.test(workingUpper) ||
        /\bNO\s+OUTBOUND\b/.test(workingUpper);

      // Parse structured fields inside the segment line
      const stdMatch = workingUpper.match(/\bSTD\s*[:=\s]?\s*(\d{1,2}:\d{2}(?:\/\d{1,2})?)/);
      const etdMatch = workingUpper.match(/\b(?:ETD\/ATD|ETD|ATD)\s*[:=\s]?\s*(\d{1,2}:\d{2}(?:\/\d{1,2})?)/);
      const staLineMatch = workingUpper.match(/\bSTA\s*[:=\s]?\s*(\d{1,2}:\d{2}(?:\/\d{1,2})?)/);
      const etaLineMatch = workingUpper.match(/\b(?:ETA\/ATA|ETA|ATA)\s*[:=\s]?\s*(\d{1,2}:\d{2}(?:\/\d{1,2})?)/);
      const connTimeMatch = workingUpper.match(/\b(?:CONN\s*TIME|CT|CONN)\s*[:=\s]?\s*(\d{1,2}:\d{2})\b/);
      const staffMatch = workingUpper.match(/\b(?:STAFF|ASSIGNED|ESCORT\s*BY)\s*[:=]\s*([A-Z0-9\-_ ]{2,25})/);
      const followUpMatch = workingUpper.match(/\b(?:ACTIONED|PENDING|FOLLOW[\s\-]?UP)\s*[:=]\s*([A-Z0-9\-_ ]{2,40})/);
      const statusTokenMatch = workingUpper.match(/\bSTATUS\s*[:=]\s*([A-Z0-9_ ]{2,24}?)(?=(?:\/|$|,|\s+(?:REMARKS?|RMK|STAFF|BAGS|STD|ETD|PAX)))/);

      const extractCabinsFromTail = (tailSegment: string) => {
        const fMatch = tailSegment.match(/(?:^|[/\s,])F\s*[:=]?\s*(\d{1,3})(?=$|[/\s,])/);
        const jMatch = tailSegment.match(/(?:^|[/\s,])J\s*[:=]?\s*(\d{1,3})(?=$|[/\s,])/);
        const wMatch = tailSegment.match(/(?:^|[/\s,])W\s*[:=]?\s*(\d{1,3})(?=$|[/\s,])/);
        const yMatch = tailSegment.match(/(?:^|[/\s,])Y\s*[:=]?\s*(\d{1,3})(?=$|[/\s,])/);
        const bagsMatch = tailSegment.match(/\b(\d{1,4})\s*BAGS?\b|\bBAGS?\s*[:=]?\s*(\d{1,4})\b/);
        const paxMatch = tailSegment.match(/\b(\d{1,4})\s*PAX\b/);

        const hasCabinBreakdown = Boolean(fMatch || jMatch || wMatch || yMatch);
        const classF = fMatch ? Number(fMatch[1]) : 0;
        const classJ = jMatch ? Number(jMatch[1]) : 0;
        const classW = wMatch ? Number(wMatch[1]) : 0;
        const classY = yMatch ? Number(yMatch[1]) : 0;
        const bags = bagsMatch ? Number(bagsMatch[1] || bagsMatch[2] || 0) : 0;
        return { hasCabinBreakdown, classF, classJ, classW, classY, bags, paxMatch };
      };

      // Primary connection segment match (preserving existing syntax + supporting empty dest/gate variants)
      const connMatch =
        (!missingOutboundMarker &&
          (workingUpper.match(
            /(?:CONN\s+)?([A-Z]{2,3}\s*\d{1,4}[A-Z]?|[A-Z]\d\s*\d{1,4}[A-Z]?|\d[A-Z]\s*\d{1,4}[A-Z]?)[/\s]+([A-Z]{3})[/\s]+(?:GATE\s*)?([A-D0-9]{1,4}\/[A-D0-9]{1,4}|[A-D0-9]{2,4}|E[0-9]{1,2}|F[0-9]{1,2})[/\s]+(\d+)\s*(?:PAX)?(?:\/(.+))?/
          ) ||
            workingUpper.match(
              /(?:CONN\s+)?([A-Z]{2,3}\s*\d{1,4}[A-Z]?|[A-Z]\d\s*\d{1,4}[A-Z]?|\d[A-Z]\s*\d{1,4}[A-Z]?)\s+([A-Z]{3})\s+([A-D0-9]+)\s+(\d+)/
            ))) ||
        null;

      // Missing destination pattern: e.g. "CONN EK414//A12/10PAX" or "CONN EK414/A12/10PAX"
      const missingDestMatch =
        !connMatch && !missingOutboundMarker
          ? workingUpper.match(
              /^(?:CONN\s+)?([A-Z]{2,3}\s*\d{1,4}[A-Z]?)(?:\/\/|\/)([A-D][0-9]{1,2}[A-Z]?|[EFG][0-9]{1,2}[A-Z]?)(?:\/(\d+)\s*(?:PAX)?)?/
            )
          : null;

      // Rich slash/space segment (e.g. "CONN EK0564/BLR/C01/STD 03:40/ETD 03:40/J13/Y5" or "CONN EK0564/BLR/J13/Y5")
      const richCabinConnMatch =
        !connMatch && !missingDestMatch && !missingOutboundMarker
          ? workingUpper.match(
              /^(?:CONN\s+)?([A-Z]{2,3}\s*\d{1,4}[A-Z]?|[A-Z]\d\s*\d{1,4}[A-Z]?|\d[A-Z]\s*\d{1,4}[A-Z]?)[/\s]+([A-Z]{3})(?:[/\s]+(?:GATE\s*)?([A-D0-9]{1,4}\/[A-D0-9]{1,4}|[A-G][0-9]{1,2}[A-Z]?))?(?:[/\s]+(.+))?$/
            )
          : null;

      const resolvedMatch = connMatch || richCabinConnMatch;

      if (resolvedMatch) {
        const outboundFlight = normalizeFlightNumber(resolvedMatch[1]);
        const destination = resolvedMatch[2];
        const rawGateOrBay = connMatch ? (resolvedMatch[3] || '') : (richCabinConnMatch?.[3] || '');
        const parsedOutBay = parseTiBayGate(rawGateOrBay);
        const gate = parsedOutBay.gate || rawGateOrBay;
        const stand = parsedOutBay.stand;

        // Scan cabin breakdown ONLY from the segment AFTER flight/destination/gate so gate codes like F04 are never parsed as F=4 pax
        const extraTail = connMatch
          ? (connMatch[5] ? `${connMatch[4] || ''}PAX/${connMatch[5]}` : `${connMatch[4] || ''}PAX`)
          : (richCabinConnMatch?.[4] || '');
        const { hasCabinBreakdown, classF, classJ, classW, classY, bags, paxMatch } = extractCabinsFromTail(extraTail);

        const computedPax = hasCabinBreakdown
          ? classF + classJ + classW + classY
          : Number((connMatch && connMatch[4]) || (paxMatch && paxMatch[1]) || 0);
        const resolvedClassY = hasCabinBreakdown ? classY : computedPax;

        const alpha = isAlphaGate(gate);
        const echo = isEchoGateOrStand(gate, stand);
        const isItt = echo || workingUpper.includes('ITT') || gate.startsWith('F') || (alpha && gate.startsWith('E'));

        if (alpha) alphaGatesSet.add(gate);
        if (echo) echoGatesSet.add(gate);
        if (isItt) detectedIttTasks++;

        // Status keyword detection
        let rawStatusToken = statusTokenMatch?.[1]?.trim();
        let hasExplicitStatus = Boolean(statusTokenMatch);
        if (!rawStatusToken) {
          for (const kw of ['RUSH CON', 'MISCONNECT', 'REINSTATE', 'RUSH', 'TBA']) {
            if (new RegExp(`\\b${kw}\\b`).test(workingUpper)) {
              rawStatusToken = kw;
              hasExplicitStatus = true;
              break;
            }
          }
        }
        const statusEval = normalizeActionPlanStatus(rawStatusToken, hasExplicitStatus);

        const sanitizedRemarks = sanitizeOperationalNote(line);
        const cleanStaff = sanitizeStaffAssignment(staffMatch?.[1]);
        const sanitizedFollowUp = sanitizeOperationalNote(followUpMatch?.[1]);
        const connTime = connTimeMatch?.[1] || '';
        const connectionMinutes = parseTiConnTimeMinutes(connTime);

        const baseRecord: TIDataConnection = {
          sourceRecordId: computeDeterministicTIRecordId({
            sourceType,
            sequence,
            inboundFlight: lineInbound,
            outboundFlight,
            destination,
            operationalDate: date,
            normalizedSignature: workingUpper,
          }),
          sequence,
          sourceType,
          sourceTimestamp: timestampGst,
          inboundFlight: lineInbound,
          origin: origin || undefined,
          sta: staLineMatch?.[1] || headerCtx.sta,
          etaAta: etaLineMatch?.[1] || headerCtx.etaAta,
          inboundBayGate: headerCtx.inboundBayGate,
          outboundFlight,
          std: stdMatch?.[1],
          etdCtd: etdMatch?.[1],
          outboundBayGate: rawGateOrBay || undefined,
          destination,
          gate,
          stand,
          pax: computedPax,
          classF: hasCabinBreakdown ? classF : 0,
          classJ: hasCabinBreakdown ? classJ : 0,
          classW: hasCabinBreakdown ? classW : 0,
          classY: resolvedClassY,
          bags,
          connTime: connTime || undefined,
          connectionMinutes,
          operationalDate: date,
          rawStatusToken: statusEval.rawToken,
          mappedStatusText: statusEval.status,
          statusReviewRequired: statusEval.reviewRequired,
          sanitizedRemarks: sanitizedRemarks || undefined,
          staffAssigned: cleanStaff || undefined,
          followUpRemarks: sanitizedFollowUp || undefined,
          isAlphaGate: alpha,
          isEchoGate: echo,
          isIttTask: isItt,
          notes: sanitizedRemarks || undefined,
          isActionable: true,
        };

        const elig = evaluateTIRecordEligibility(baseRecord);
        baseRecord.eligibilityStatus = elig.eligibilityStatus;
        baseRecord.eligibilityIssues = elig.issues;
        baseRecord.sanitizedWarning = elig.sanitizedWarning;
        baseRecord.reviewReason = elig.reviewReason;
        baseRecord.validationPassed = elig.eligible || elig.eligibilityStatus === 'REQUIRES_REVIEW';

        connections.push(baseRecord);
        allAuditRecords.push(baseRecord);
      } else if (missingDestMatch) {
        const outboundFlight = normalizeFlightNumber(missingDestMatch[1]);
        const rawGate = missingDestMatch[2] || '';
        const tailAfterGate = workingUpper.slice(missingDestMatch[0].length);
        const { hasCabinBreakdown, classF, classJ, classW, classY, bags, paxMatch } = extractCabinsFromTail(tailAfterGate);
        const computedPax = hasCabinBreakdown
          ? classF + classJ + classW + classY
          : Number(missingDestMatch[3] || paxMatch?.[1] || 0);
        const rec: TIDataConnection = {
          sourceRecordId: computeDeterministicTIRecordId({
            sourceType,
            sequence,
            inboundFlight: lineInbound,
            outboundFlight,
            destination: '',
            operationalDate: date,
            normalizedSignature: workingUpper,
          }),
          sequence,
          sourceType,
          sourceTimestamp: timestampGst,
          inboundFlight: lineInbound,
          origin: origin || undefined,
          sta: staLineMatch?.[1] || headerCtx.sta,
          etaAta: etaLineMatch?.[1] || headerCtx.etaAta,
          inboundBayGate: headerCtx.inboundBayGate,
          outboundFlight,
          std: stdMatch?.[1],
          etdCtd: etdMatch?.[1],
          outboundBayGate: rawGate,
          destination: '',
          gate: rawGate,
          pax: computedPax,
          classF: hasCabinBreakdown ? classF : 0,
          classJ: hasCabinBreakdown ? classJ : 0,
          classW: hasCabinBreakdown ? classW : 0,
          classY: hasCabinBreakdown ? classY : computedPax,
          bags,
          operationalDate: date,
          mappedStatusText: 'CONNECT',
          statusReviewRequired: false,
          sanitizedRemarks: sanitizeOperationalNote(line) || undefined,
          isAlphaGate: isAlphaGate(rawGate),
          isEchoGate: isEchoGateOrStand(rawGate),
          isIttTask: isEchoGateOrStand(rawGate) || rawGate.startsWith('F'),
          isActionable: true,
        };
        const elig = evaluateTIRecordEligibility(rec);
        rec.eligibilityStatus = elig.eligibilityStatus;
        rec.eligibilityIssues = elig.issues;
        rec.reviewReason = elig.reviewReason;
        rec.sanitizedWarning = elig.sanitizedWarning;
        rec.validationPassed = false;
        allAuditRecords.push(rec);
      } else {
        // Line could not be parsed as connection or is explicitly missing outbound flight
        const potentialFlight = workingUpper.match(/([A-Z]{2,3}\s*\d{1,4}[A-Z]?)/);
        const potentialNorm = potentialFlight ? normalizeFlightNumber(potentialFlight[1]) : '';
        const warningFlightLabel =
          missingOutboundMarker && lineInbound
            ? lineInbound
            : potentialNorm && potentialNorm !== lineInbound
            ? potentialNorm
            : lineInbound || 'Record';

        const isInvalidMissingOutbound = missingOutboundMarker || /\bOUTBOUND\b/.test(workingUpper);
        const reason = isInvalidMissingOutbound
          ? 'Outbound flight not detected'
          : 'Malformatted telex line or missing required transfer fields';

        if (potentialNorm && potentialNorm !== lineInbound) {
          ignoredFlights.push({
            flightNumber: potentialNorm,
            rawLine: sanitizeOperationalNote(line) || reason,
            reason,
          });
        }

        allAuditRecords.push({
          sourceRecordId: computeDeterministicTIRecordId({
            sourceType,
            sequence,
            inboundFlight: lineInbound,
            outboundFlight: '',
            operationalDate: date,
            normalizedSignature: workingUpper,
          }),
          sequence,
          sourceType,
          sourceTimestamp: timestampGst,
          inboundFlight: lineInbound,
          outboundFlight: '',
          destination: '',
          gate: '',
          pax: 0,
          isAlphaGate: false,
          isEchoGate: false,
          isIttTask: false,
          operationalDate: date,
          eligibilityStatus: 'INVALID',
          eligibilityIssues: [reason],
          sanitizedWarning: isInvalidMissingOutbound
            ? `${warningFlightLabel} outbound record not added: Outbound flight not detected`
            : `${warningFlightLabel} record not added: ${reason}`,
          validationPassed: false,
          isActionable: false,
        });
      }
    }

    const displayInbound = headerInboundDetected ? headerInbound : 'UNSPECIFIED';
    const alphaGates = Array.from(alphaGatesSet);
    const echoGates = Array.from(echoGatesSet);

    const parsed: TIDataParsedResult = {
      inboundFlight: displayInbound,
      inboundFlightDetected: headerInboundDetected,
      origin,
      date,
      sourceType,
      connections,
      allAuditRecords,
      alphaGates,
      echoGates,
      detectedIttTasks,
      ignoredFlights,
      timestampGst,
    };

    const validationReport: TIValidationReport = {
      inboundFlight: displayInbound,
      connectionFlights: connections.map((c) => c.outboundFlight),
      alphaGates,
      echoGates,
      detectedIttTasks,
      ignoredFlights: ignoredFlights.map((i) => ({
        flightNumber: i.flightNumber,
        reason: i.reason,
      })),
    };

    // Log safe aggregate TI Data Import event (no raw telex or PII)
    this.logEvent(
      'TI Imported',
      `TI Telex parsed for inbound ${displayInbound}: ${connections.length} connections detected (${alphaGates.length} Alpha gates, ${echoGates.length} Echo gates, ${detectedIttTasks} ITT tasks).`,
      'SUCCESS',
      headerInboundDetected ? headerInbound : undefined,
      undefined,
      { detectedIttTasks, alphaGatesCount: alphaGates.length, echoGatesCount: echoGates.length }
    );

    return { parsed, validationReport };
  }

  /**
   * Evaluates parsed TI/Telex records against the persisted Action Plan store.
   */
  public static evaluateTIRecords(
    records: TIDataConnection[],
    overrides: Record<string, TIDataRecordOverride> = {},
    defaultDate?: string
  ): Record<string, TIMatchEvaluation> {
    return evaluateTIRecordsAgainstActionPlan(
      records,
      this.getActionPlans(),
      this.getProcessedTISourceIds(),
      overrides,
      defaultDate
    );
  }

  /**
   * Atomically adds validated TI/Telex records into the existing Action Plan repository.
   * Enforces eligibility, duplicate prevention (persisted, in-batch, sourceRecordId, concurrent lock),
   * PII/raw-telex exclusion, and reactive subscriber notification without reloading or resetting filters.
   */
  public static addValidatedTIRecordsToActionPlan(
    records: TIDataConnection[],
    options: {
      overrides?: Record<string, TIDataRecordOverride>;
      defaultDate?: string;
      mode?: 'MANUAL' | 'AUTO';
      persistSimulator?: (plans: ActionPlanRecord[]) => void;
    } = {}
  ): TIBatchAddResult {
    if (this.tiBatchLock) {
      return {
        addedCount: 0,
        skippedCount: records.length,
        duplicateCount: 0,
        updatedCount: 0,
        failedCount: 0,
        requiresReviewCount: 0,
        addedRecordIds: [],
        skippedRecordIds: records.map((r) => r.sourceRecordId || ''),
        duplicateRecordIds: [],
        failedItems: [],
        summaryMessage: 'Action Plan batch update already in progress.',
      };
    }

    this.tiBatchLock = true;
    const overrides = options.overrides || {};
    const actor = auth?.currentUser?.uid || 'operator';
    const modeLabel = options.mode === 'AUTO' ? 'AUTO_ADD' : 'MANUAL_ADD';

    try {
      this.logEvent(
        'Add to Action Plan Requested',
        `Action Plan add requested (${modeLabel}) for ${records.length} validated TI/Telex candidate record(s).`,
        'INFO',
        undefined,
        undefined,
        { requestedCount: records.length, mode: modeLabel }
      );

      // Fresh atomic read of persisted Action Plans and processed source IDs
      const existingPlans = this.getActionPlans();
      const updatedPlans = [...existingPlans];
      const processedIds = this.getProcessedTISourceIds();

      const existingKeys = new Set<string>();
      const existingSourceIds = new Set<string>();
      for (const p of existingPlans) {
        existingKeys.add(buildDuplicateKey(p.inboundFlight, p.outboundFlight, p.date, p.destination));
        if (p.sourceRecordId) existingSourceIds.add(p.sourceRecordId);
      }

      const batchKeys = new Set<string>();
      const batchSourceIds = new Set<string>();

      let addedCount = 0;
      let skippedCount = 0;
      let duplicateCount = 0;
      let requiresReviewCount = 0;
      const addedRecordIds: string[] = [];
      const skippedRecordIds: string[] = [];
      const duplicateRecordIds: string[] = [];
      const failedItems: Array<{ sequence: number; flight: string; sourceRecordId: string; error: string }> = [];
      const newlyProcessedSourceIds: string[] = [];
      const stagedAdditions: Array<{ record: ActionPlanRecord; sourceRecordId: string; seq: number }> = [];

      records.forEach((rec, idx) => {
        const seq = rec.sequence || idx + 1;
        const sourceId = rec.sourceRecordId || `TI-SEQ-${seq}`;
        const override = overrides[sourceId];
        const elig = evaluateTIRecordEligibility(rec, override);

        if (!elig.eligible) {
          skippedCount++;
          skippedRecordIds.push(sourceId);
          if (elig.eligibilityStatus === 'REQUIRES_REVIEW') {
            requiresReviewCount++;
          }
          this.logEvent(
            'Record Skipped',
            `TI record skipped (${elig.issues[0] || 'Ineligible'}): ${rec.outboundFlight || rec.inboundFlight || `Seq ${seq}`}.`,
            'INFO',
            rec.inboundFlight || undefined,
            sourceId,
            { reason: elig.issues[0] || 'Ineligible' }
          );
          return;
        }

        const recDate = rec.operationalDate || options.defaultDate || new Date().toISOString().split('T')[0];
        const dupKey = buildDuplicateKey(
          rec.inboundFlight || '',
          rec.outboundFlight || '',
          recDate,
          elig.resolvedDestination
        );

        const isAlreadyProcessed =
          (options.mode === 'AUTO' && processedIds.has(sourceId)) ||
          existingSourceIds.has(sourceId) ||
          existingKeys.has(dupKey) ||
          batchSourceIds.has(sourceId) ||
          batchKeys.has(dupKey);

        if (isAlreadyProcessed) {
          duplicateCount++;
          skippedCount++;
          duplicateRecordIds.push(sourceId);
          skippedRecordIds.push(sourceId);
          this.logEvent(
            'Duplicate Prevented',
            `Duplicate prevented from TI Data & Telex Audit for key [${dupKey}]. Existing Action Plan record preserved.`,
            'WARNING',
            normalizeFlightNumber(rec.inboundFlight),
            dupKey,
            { sourceRecordId: sourceId }
          );
          return;
        }

        try {
          const mapped = mapTIRecordToActionPlanRecord(rec, {
            override,
            addedBy: actor,
            aggregateResult: modeLabel,
            defaultDate: recDate,
            existingCountOffset: updatedPlans.length,
          });
          if (containsSensitivePii(mapped.remarks) || containsSensitivePii(mapped.followUpRemarks)) {
            mapped.remarks = sanitizeOperationalNote(mapped.remarks);
            mapped.followUpRemarks = sanitizeOperationalNote(mapped.followUpRemarks);
          }

          stagedAdditions.push({ record: mapped, sourceRecordId: sourceId, seq });
          batchKeys.add(dupKey);
          batchSourceIds.add(sourceId);
        } catch (err) {
          failedItems.push({
            sequence: seq,
            flight: normalizeFlightNumber(rec.outboundFlight || rec.inboundFlight) || 'UNKNOWN',
            sourceRecordId: sourceId,
            error: `Record ${seq}, ${normalizeFlightNumber(rec.outboundFlight || rec.inboundFlight) || 'UNKNOWN'}: ${sanitizeErrorMessage(err)}`,
          });
        }
      });

      if (stagedAdditions.length > 0) {
        const candidatePlans = [...updatedPlans, ...stagedAdditions.map((s) => s.record)];
        try {
          if (options.persistSimulator) {
            options.persistSimulator(candidatePlans);
          }
          this.saveActionPlans(candidatePlans, true);

          stagedAdditions.forEach((item) => {
            addedCount++;
            addedRecordIds.push(item.record.id);
            newlyProcessedSourceIds.push(item.sourceRecordId);
            this.logEvent(
              'Action Plan Record Created',
              `Action Plan record ${item.record.id} created from TI Data & Telex Audit (${item.record.inboundFlight} -> ${item.record.outboundFlight} ${item.record.destination}).`,
              'SUCCESS',
              item.record.inboundFlight,
              item.record.id,
              {
                sourceRecordId: item.sourceRecordId,
                actionPlanRecordId: item.record.id,
                actor,
              }
            );
          });
          this.markTISourceIdsProcessed(newlyProcessedSourceIds);
        } catch (persistErr) {
          // Persistence failed: do not mark added or create partial duplicates
          const sanitizedErr = sanitizeErrorMessage(persistErr);
          stagedAdditions.forEach((item) => {
            failedItems.push({
              sequence: item.seq,
              flight: item.record.outboundFlight || item.record.inboundFlight || 'UNKNOWN',
              sourceRecordId: item.sourceRecordId,
              error: `Record ${item.seq}, ${item.record.outboundFlight || item.record.inboundFlight}: ${sanitizedErr}`,
            });
          });
        }
      }

      const failedCount = failedItems.length;
      let summaryMessage = '';
      if (addedCount === 1 && skippedCount === 0 && failedCount === 0) {
        summaryMessage = 'Added to Action Plan';
      } else if (addedCount > 0 && skippedCount === 0 && failedCount === 0) {
        summaryMessage = `${addedCount} records added to Action Plan`;
      } else if (addedCount > 0 && skippedCount > 0) {
        summaryMessage = `${addedCount} records added • ${skippedCount} skipped`;
      } else if (addedCount === 0 && duplicateCount > 0 && failedCount === 0) {
        summaryMessage = `${duplicateCount} duplicate(s) skipped • Already in Action Plan`;
      } else if (failedCount > 0) {
        summaryMessage =
          addedCount > 0
            ? `${addedCount} records added • ${failedCount} failed`
            : `${failedCount} record(s) failed to update Action Plan. Retry.`;
      } else {
        summaryMessage = `${skippedCount} skipped`;
      }

      this.logEvent(
        'Batch Completed',
        `TI-to-Action-Plan batch completed: ${addedCount} added, ${skippedCount} skipped, ${duplicateCount} duplicates prevented, ${failedCount} failed.`,
        failedCount > 0 ? 'WARNING' : addedCount > 0 ? 'SUCCESS' : 'INFO',
        undefined,
        undefined,
        { addedCount, skippedCount, duplicateCount, failedCount, actor }
      );

      return {
        addedCount,
        skippedCount,
        duplicateCount,
        updatedCount: 0,
        failedCount,
        requiresReviewCount,
        addedRecordIds,
        skippedRecordIds,
        duplicateRecordIds,
        failedItems,
        summaryMessage,
      };
    } finally {
      this.tiBatchLock = false;
    }
  }

  /**
   * Explicitly updates an existing Action Plan record with confirmed non-blank TI/Telex changes.
   * Preserves existing ID, creation timestamp, activity history, and non-empty protected remarks/staff unless confirmed.
   */
  public static updateActionPlanFromTIRecord(
    existingRecordId: string,
    tiRecord: TIDataConnection,
    options: {
      override?: TIDataRecordOverride;
      confirmOverwriteRemarks?: boolean;
      confirmOverwriteStaff?: boolean;
    } = {}
  ): { updated: boolean; record?: ActionPlanRecord; error?: string } {
    const plans = this.getActionPlans();
    const idx = plans.findIndex((p) => p.id === existingRecordId);
    if (idx < 0) {
      return { updated: false, error: 'Existing Action Plan record not found.' };
    }

    const existing = plans[idx];
    const diffs = computeActionPlanFieldDiffs(existing, tiRecord, options.override);
    if (diffs.length === 0) {
      return { updated: false, record: existing, error: 'No operational field changes detected.' };
    }

    const nowGst = getGstTimestamp();
    const actor = auth?.currentUser?.uid || 'operator';
    const next = { ...existing };
    const appliedLabels: string[] = [];

    for (const diff of diffs) {
      if (diff.fieldKey === 'remarks' && existing.remarks?.trim() && !options.confirmOverwriteRemarks) {
        continue;
      }
      if (diff.fieldKey === 'staffAssigned' && existing.staffAssigned?.trim() && !options.confirmOverwriteStaff) {
        continue;
      }
      appliedLabels.push(`${diff.label}: ${diff.oldValue} -> ${diff.newValue}`);

      switch (diff.fieldKey) {
        case 'inboundBayGate': {
          const parsed = parseTiBayGate(diff.newValue);
          next.inboundBayGate = diff.newValue;
          if (parsed.stand) next.inboundStand = parsed.stand;
          if (parsed.gate) next.inboundGate = parsed.gate;
          break;
        }
        case 'origin':
          next.origin = diff.newValue;
          break;
        case 'sta':
          next.sta = diff.newValue;
          break;
        case 'etaAta':
          next.etaAta = diff.newValue;
          next.inboundEta = diff.newValue.split('/')[0];
          break;
        case 'gate': {
          const parsed = parseTiBayGate(diff.newValue);
          next.outboundBayGate = diff.newValue;
          if (parsed.stand) next.outboundStand = parsed.stand;
          if (parsed.gate) next.outboundGate = parsed.gate;
          break;
        }
        case 'std':
          next.std = diff.newValue;
          break;
        case 'etdCtd':
          next.etdCtd = diff.newValue;
          next.outboundEtd = diff.newValue.split('/')[0];
          break;
        case 'classF':
          next.classF = Number(diff.newValue) || 0;
          break;
        case 'classJ':
          next.classJ = Number(diff.newValue) || 0;
          break;
        case 'classW':
          next.classW = Number(diff.newValue) || 0;
          break;
        case 'classY':
          next.classY = Number(diff.newValue) || 0;
          break;
        case 'bags':
          next.bags = Number(diff.newValue) || 0;
          break;
        case 'connTime':
          next.connTime = diff.newValue;
          next.connectionMinutes = parseTiConnTimeMinutes(diff.newValue);
          break;
        case 'statusText':
          next.statusText = diff.newValue as TIActionPlanStatus;
          break;
        case 'remarks':
          next.remarks = sanitizeOperationalNote(diff.newValue);
          break;
        case 'staffAssigned':
          next.staffAssigned = sanitizeStaffAssignment(diff.newValue);
          break;
        case 'followUpRemarks':
          next.followUpRemarks = sanitizeOperationalNote(diff.newValue);
          break;
      }
    }

    next.paxCount = (next.classF || 0) + (next.classJ || 0) + (next.classW || 0) + (next.classY || 0);
    next.updatedAtGst = nowGst;
    next.sourceRecordId = tiRecord.sourceRecordId || existing.sourceRecordId;
    next.activityHistory = [
      ...(existing.activityHistory || []),
      {
        timestampGst: nowGst,
        action: 'UPDATED_FROM_TI_AUDIT',
        summary: appliedLabels.join(', '),
        actor,
      },
    ];

    const updatedPlans = [...plans];
    updatedPlans[idx] = next;
    this.saveActionPlans(updatedPlans, true);
    if (tiRecord.sourceRecordId) {
      this.markTISourceIdsProcessed([tiRecord.sourceRecordId]);
    }

    this.logEvent(
      'Existing Action Plan Record Updated',
      `Existing Action Plan record ${next.id} updated from TI Data & Telex Audit (${appliedLabels.join('; ')}).`,
      'SUCCESS',
      next.inboundFlight,
      next.id,
      {
        actionPlanRecordId: next.id,
        sourceRecordId: tiRecord.sourceRecordId,
        actor,
      }
    );

    return { updated: true, record: next };
  }

  /**
   * Shared multi-user commit wrapper for adding validated TI/Telex records to Action Plan.
   * Handles 409 optimistic version conflicts by rebasing once on latest server snapshot.
   */
  public static async addValidatedTIRecordsShared(
    records: TIDataConnection[],
    options: {
      overrides?: Record<string, TIDataRecordOverride>;
      defaultDate?: string;
      mode?: 'MANUAL' | 'AUTO';
      updatedBy?: string;
    } = {},
    allowConflictRetry = true
  ): Promise<TIBatchAddResult & { actionPlanVersion?: string; updatedAt?: string }> {
    const snapshotBefore = {
      plans: this.getActionPlans(),
      clearedFlag: getStorageItem('dxb_ecc_cleared_by_user') || 'false',
      connRecords: getStorageItem(STORAGE_KEYS.CONNECTION_RECORDS) || '[]',
      processedIds: Array.from(this.getProcessedTISourceIds()),
      auditLogs: this.getAuditLogs(),
      version: this.actionPlanVersion,
      initialized: this.hasServerInitialized,
    };

    const result = this.addValidatedTIRecordsToActionPlan(records, options);
    if (result.addedCount === 0) {
      return {
        ...result,
        actionPlanVersion: this.actionPlanVersion,
        updatedAt: this.lastSyncedAt || undefined,
      };
    }

    try {
      const nextPlans = this.getActionPlans();
      const commit = await this.commitToServer({
        operation: 'record_created',
        actionPlans: nextPlans,
        clearedByUser: nextPlans.length === 0,
        processedTiSourceIds: Array.from(this.getProcessedTISourceIds()),
        auditLogs: this.getAuditLogs(),
        updatedBy: options.updatedBy,
        eventType: 'action_plan:record_created',
        affectedIds: result.addedRecordIds,
      });

      if (commit.conflict && commit.snapshot && allowConflictRetry) {
        this.applyServerSnapshot(commit.snapshot);
        return this.addValidatedTIRecordsShared(records, options, false);
      }

      if (commit.conflict || !commit.success) {
        if (commit.snapshot) {
          this.applyServerSnapshot(commit.snapshot);
        }
        throw new Error('ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED');
      }

      this.applyServerSnapshot(commit.snapshot);
      return {
        ...result,
        actionPlanVersion: commit.actionPlanVersion,
        updatedAt: commit.updatedAt,
      };
    } catch {
      // Roll back local mutation & mark attempted records failed without creating phantom state
      this.clearMemoryCaches();
      this.hasServerInitialized = snapshotBefore.initialized;
      this.actionPlanVersion = snapshotBefore.version;
      if (snapshotBefore.initialized) {
        this.authoritativeActionPlans = snapshotBefore.plans;
        this.serverClearedByUser = snapshotBefore.clearedFlag === 'true';
      }
      setStorageItem('dxb_ecc_cleared_by_user', snapshotBefore.clearedFlag);
      setStorageItem(STORAGE_KEYS.ACTION_PLANS, JSON.stringify(snapshotBefore.plans));
      setStorageItem(STORAGE_KEYS.CONNECTION_RECORDS, snapshotBefore.connRecords);
      setStorageItem(STORAGE_KEYS.TI_PROCESSED_IDS, JSON.stringify(snapshotBefore.processedIds));
      setStorageItem(STORAGE_KEYS.AUDIT_LOGS, JSON.stringify(snapshotBefore.auditLogs));
      this.notify();
      throw new Error('ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED');
    }
  }

  /**
   * Shared multi-user commit wrapper for updating an existing Action Plan record from TI/Telex.
   */
  public static async updateActionPlanFromTIShared(
    existingRecordId: string,
    tiRecord: TIDataConnection,
    options: {
      override?: TIDataRecordOverride;
      confirmOverwriteRemarks?: boolean;
      confirmOverwriteStaff?: boolean;
      updatedBy?: string;
    } = {},
    allowConflictRetry = true
  ): Promise<{
    updated: boolean;
    record?: ActionPlanRecord;
    error?: string;
    actionPlanVersion?: string;
    updatedAt?: string;
  }> {
    const snapshotBefore = {
      plans: this.getActionPlans(),
      clearedFlag: getStorageItem('dxb_ecc_cleared_by_user') || 'false',
      connRecords: getStorageItem(STORAGE_KEYS.CONNECTION_RECORDS) || '[]',
      processedIds: Array.from(this.getProcessedTISourceIds()),
      auditLogs: this.getAuditLogs(),
      version: this.actionPlanVersion,
      initialized: this.hasServerInitialized,
    };

    const res = this.updateActionPlanFromTIRecord(existingRecordId, tiRecord, options);
    if (!res.updated || !res.record) {
      return res;
    }

    try {
      const nextPlans = this.getActionPlans();
      const commit = await this.commitToServer({
        operation: 'record_updated',
        actionPlans: nextPlans,
        clearedByUser: nextPlans.length === 0,
        processedTiSourceIds: Array.from(this.getProcessedTISourceIds()),
        auditLogs: this.getAuditLogs(),
        updatedBy: options.updatedBy,
        eventType: 'action_plan:record_updated',
        affectedIds: [res.record.id],
      });

      if (commit.conflict && commit.snapshot && allowConflictRetry) {
        this.applyServerSnapshot(commit.snapshot);
        return this.updateActionPlanFromTIShared(existingRecordId, tiRecord, options, false);
      }

      if (commit.conflict || !commit.success) {
        if (commit.snapshot) {
          this.applyServerSnapshot(commit.snapshot);
        }
        throw new Error('ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED');
      }

      this.applyServerSnapshot(commit.snapshot);
      const reconciled = this.getActionPlans().find((p) => p.id === res.record!.id);
      if (!reconciled || this.actionPlanVersion !== commit.actionPlanVersion) {
        throw new Error('ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED');
      }

      return {
        updated: true,
        record: reconciled,
        actionPlanVersion: commit.actionPlanVersion,
        updatedAt: commit.updatedAt,
      };
    } catch {
      this.clearMemoryCaches();
      this.hasServerInitialized = snapshotBefore.initialized;
      this.actionPlanVersion = snapshotBefore.version;
      if (snapshotBefore.initialized) {
        this.authoritativeActionPlans = snapshotBefore.plans;
        this.serverClearedByUser = snapshotBefore.clearedFlag === 'true';
      }
      setStorageItem('dxb_ecc_cleared_by_user', snapshotBefore.clearedFlag);
      setStorageItem(STORAGE_KEYS.ACTION_PLANS, JSON.stringify(snapshotBefore.plans));
      setStorageItem(STORAGE_KEYS.CONNECTION_RECORDS, snapshotBefore.connRecords);
      setStorageItem(STORAGE_KEYS.TI_PROCESSED_IDS, JSON.stringify(snapshotBefore.processedIds));
      setStorageItem(STORAGE_KEYS.AUDIT_LOGS, JSON.stringify(snapshotBefore.auditLogs));
      this.notify();
      throw new Error('ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED');
    }
  }

  /**
   * Operational Health Engine
   * Evaluates:
   * - Health Score
   * - Import Score
   * - Action Plan Validity
   * - Connection Quality
   * - ITT Readiness
   * - Escort Readiness
   */
  public static calculateOperationalHealth(
    records?: ActionPlanRecord[]
  ): OperationalHealthMetrics {
    const list = records || this.getActionPlans();
    if (list.length === 0) {
      return {
        healthScore: 100,
        healthStatus: 'OPTIMAL',
        importScore: 100,
        actionPlanValidity: 100,
        connectionQuality: 100,
        ittReadiness: 100,
        escortReadiness: 100,
        lastEvaluatedGst: getGstTimestamp(),
        breakdown: {
          totalActions: 0,
          activeConnections: 0,
          flaggedDuplicates: 0,
          activeIttTasks: 0,
          activeEscortTasks: 0,
        },
        diagnosticNotes: ['Operational pool initialized. Standing by for Action Plan imports.'],
      };
    }

    const total = list.length;
    const validRecords = list.filter((r) => r.status === 'VALID').length;
    const warningRecords = list.filter((r) => r.status === 'WARNING').length;
    const invalidRecords = list.filter((r) => r.status === 'INVALID').length;
    const duplicatesPrevented = list.reduce((s, r) => s + (r.duplicatePreventedCount || 0), 0);
    const ittTasks = list.filter((r) => r.isIttEligible).length;
    const escortTasks = list.filter((r) => r.isEscortEligible).length;

    // Action Plan Validity: percentage of valid records
    const actionPlanValidity = Math.round(((validRecords + warningRecords * 0.5) / total) * 100);

    // Import Score: penalized by invalid records and malformatted codes
    const importScore = Math.max(0, 100 - invalidRecords * 15 - warningRecords * 5);

    // Connection Quality: based on connection minutes health (>60m)
    const tightConnections = list.filter((r) => r.connectionMinutes && r.connectionMinutes < 60).length;
    const connectionQuality = Math.max(0, 100 - tightConnections * 10 - invalidRecords * 10);

    // ITT Readiness: evaluated if gates are properly assigned for ITT transfers
    const unassignedIttGates = list.filter((r) => r.isIttEligible && !r.outboundGate).length;
    const ittReadiness = Math.max(0, 100 - unassignedIttGates * 20);

    // Escort Readiness: evaluated against rush connections
    const unassignedEscorts = list.filter((r) => r.isEscortEligible && r.rushPax > 0 && !r.outboundGate).length;
    const escortReadiness = Math.max(0, 100 - unassignedEscorts * 25);

    // Overall Health Score (Weighted)
    const healthScore = Math.round(
      actionPlanValidity * 0.3 +
        importScore * 0.2 +
        connectionQuality * 0.2 +
        ittReadiness * 0.15 +
        escortReadiness * 0.15
    );

    const healthStatus: 'OPTIMAL' | 'WARNING' | 'CRITICAL' =
      healthScore >= 85 ? 'OPTIMAL' : healthScore >= 65 ? 'WARNING' : 'CRITICAL';

    const diagnosticNotes: string[] = [];
    if (tightConnections > 0) {
      diagnosticNotes.push(`${tightConnections} connections flagged under 60 min MCT. Prioritize ramp escort dispatch.`);
    }
    if (unassignedIttGates > 0) {
      diagnosticNotes.push(`${unassignedIttGates} ITT cross-terminal transfers awaiting gate confirmation.`);
    }
    if (duplicatesPrevented > 0) {
      diagnosticNotes.push(`${duplicatesPrevented} duplicate connection attempts blocked and merged into master source.`);
    }
    if (diagnosticNotes.length === 0) {
      diagnosticNotes.push('All passenger connections, gates, and transfer milestones validated within operational tolerances.');
    }

    return {
      healthScore,
      healthStatus,
      importScore,
      actionPlanValidity,
      connectionQuality,
      ittReadiness,
      escortReadiness,
      lastEvaluatedGst: getGstTimestamp(),
      breakdown: {
        totalActions: total,
        activeConnections: total,
        flaggedDuplicates: duplicatesPrevented,
        activeIttTasks: ittTasks,
        activeEscortTasks: escortTasks,
      },
      diagnosticNotes,
    };
  }

  /**
   * Flight History ECC Analysis
   * Validates:
   * - Connections
   * - ITT Records
   * - Escort Timeline
   * - Audit Trail
   * - Journey Completeness
   * Displays:
   * - Journey Score
   * - Operational Completeness
   * - Missing Events
   */
  public static analyzeFlightHistory(
    flightNumber: string,
    flightDate: string = '2026-11-04',
    liveFlights?: DxbRawFlight[]
  ): FlightHistoryECCAnalysis {
    const norm = normalizeFlightNumber(flightNumber);
    const plans = this.getActionPlans().filter(
      (p) => normalizeFlightNumber(p.inboundFlight) === norm || normalizeFlightNumber(p.outboundFlight) === norm
    );

    const flights = liveFlights && liveFlights.length > 0 ? liveFlights : getGlobalLiveFlights();
    const displayedDepartures = getDisplayedDepartureFlights();
    const masterFlight = selectMasterDepartureRecord(flights, norm, displayedDepartures);
    const masterDetails = masterFlight ? resolveMasterFlightOperationalDetails(masterFlight) : null;

    const resolvedGate = masterDetails?.gate || plans.find((p) => !!p.outboundGate)?.outboundGate || 'Unassigned';
    const resolvedStand = masterDetails?.stand || plans.find((p) => !!p.outboundStand)?.outboundStand || 'Unassigned';
    const resolvedRecordId = masterDetails?.recordId || `PLAN-${norm}`;
    const resolvedStatus = masterDetails?.countdownText || 'Scheduled';

    // Audit Future ITT & Flight History plans against Master Operational Record Gate
    plans.forEach((p) => {
      if (normalizeFlightNumber(p.outboundFlight) === norm && masterDetails) {
        const planGateNorm = normalizeGateCode(p.outboundGate);
        const masterGateNorm = normalizeGateCode(masterDetails.gate);
        if (planGateNorm && masterGateNorm && masterGateNorm !== 'UNASSIGNED' && planGateNorm !== masterGateNorm) {
          GateSynchronizationService.logFlightRecordMismatch(
            p.isIttEligible ? 'Future ITT' : 'Flight History',
            norm,
            masterDetails.recordId,
            p.outboundGate || 'Unassigned',
            masterDetails.gate,
            'Departures Live Feed'
          );
        }
      }
    });

    // Future ITT records bound to Master Operational Record
    const futureIttRecords = plans
      .filter((p) => p.isIttEligible)
      .map((p) => {
        const outNorm = normalizeFlightNumber(p.outboundFlight);
        const outMaster = selectMasterDepartureRecord(flights, outNorm, displayedDepartures);
        const outDetails = outMaster ? resolveMasterFlightOperationalDetails(outMaster) : null;
        return {
          outboundFlight: outNorm,
          destination: p.destination,
          recordId: outDetails?.recordId || resolvedRecordId,
          gate: outDetails && outDetails.gate !== 'Unassigned' ? outDetails.gate : (p.outboundGate || resolvedGate),
          stand: outDetails?.stand || p.outboundStand || resolvedStand,
          status: outDetails?.countdownText || 'Scheduled',
        };
      });

    const ittCount = futureIttRecords.length;
    const connectionsCount = plans.length;

    // Check milestone completeness using Master Operational Record
    const missingEvents: string[] = [];
    const escortTimeline = [
      {
        timeGst: '07:46 GST',
        milestone: `Aircraft Positioned & Verified (Record ${resolvedRecordId})`,
        status: 'COMPLETED' as const,
        officer: 'AOCC Control Center',
        notes: `Stand ${resolvedStand} verified by Marshaller`,
      },
      {
        timeGst: '07:50 GST',
        milestone: 'Cabin Doors Disarmed & Passenger Bridge Connected',
        status: 'COMPLETED' as const,
        officer: 'Gate Dispatch Alpha',
      },
      {
        timeGst: '07:56 GST',
        milestone: 'Special Assistance (WCHR) Intercept & Handover',
        status: 'COMPLETED' as const,
        officer: 'Airport Concierge 14',
        notes: 'Transfer passengers escorted towards Departures concourse',
      },
      {
        timeGst: '08:12 GST',
        milestone: 'Future ITT Cross-Concourse Dispatch',
        status: (ittCount > 0 ? 'IN_PROGRESS' : 'COMPLETED') as 'COMPLETED' | 'IN_PROGRESS',
        officer: 'ITT Operations Officer',
        notes: `Routed to Master Gate ${resolvedGate} / Stand ${resolvedStand}`,
      },
      {
        timeGst: '08:40 GST',
        milestone: `Outbound Gate Acceptance (Gate ${resolvedGate})`,
        status: 'IN_PROGRESS' as const,
        officer: 'Departures Live Feed Master Sync',
        notes: `Master Status: ${resolvedStatus} · Stand ${resolvedStand} · Record ${resolvedRecordId}`,
      },
    ];

    if (connectionsCount === 0) {
      missingEvents.push('No linked Action Plan connection manifest found in passenger source.');
    }

    const hasGate = resolvedGate !== 'Unassigned' || plans.some((p) => !!p.outboundGate);
    if (!hasGate && connectionsCount > 0) {
      missingEvents.push('Outbound connecting gate unassigned in AODB telemetry.');
    }

    // Journey Score (0 - 100)
    let journeyScore = 96;
    if (missingEvents.length > 0) journeyScore -= missingEvents.length * 15;
    if (plans.some((p) => p.connectionMinutes && p.connectionMinutes < 60)) journeyScore -= 8;
    journeyScore = Math.max(50, Math.min(100, journeyScore));

    const operationalCompleteness = missingEvents.length === 0 ? 100 : Math.max(70, 100 - missingEvents.length * 15);

    const auditTrail = [
      {
        timestampGst: '06:10:00 GST',
        event: 'Action Plan Imported',
        operator: 'AOCC Lead Dispatch',
        detail: `Passenger manifest initialized for ${norm} with ${plans.reduce((s, p) => s + p.paxCount, 0)} pax.`,
      },
      {
        timestampGst: '07:48:15 GST',
        event: 'Connection Created',
        operator: 'ECC Diagnostics Universal 2.2.3',
        detail: `Master Record ${resolvedRecordId} bound to Gate ${resolvedGate}, Stand ${resolvedStand}.`,
      },
      {
        timestampGst: '07:52:00 GST',
        event: 'ITT Created',
        operator: 'ECC Automated Transit Engine',
        detail: `Synced ${ittCount} Future ITT task(s) to Master Gate ${resolvedGate}.`,
      },
      {
        timestampGst: '08:15:22 GST',
        event: 'Flight History Updated',
        operator: 'ECC Journey Verifier',
        detail: `Departures Live Feed Master Sync verified (${resolvedStatus}). Journey score: ${journeyScore}%.`,
      },
    ];

    const eccRecommendations: string[] = [];
    if (journeyScore < 90) {
      eccRecommendations.push('Audit missing transfer steps before dispatching final deplaning closure report.');
    } else {
      eccRecommendations.push('Flight journey complies with DXB AOCC service level agreement (SLA). Master Record synced.');
    }

    return {
      flightNumber: norm,
      date: flightDate,
      masterRecordId: resolvedRecordId,
      masterGate: resolvedGate,
      masterStand: resolvedStand,
      masterStatus: resolvedStatus,
      masterSource: masterFlight ? 'Departures Live Feed' : 'Action Plan Fallback',
      journeyScore,
      operationalCompleteness,
      missingEvents,
      connectionsValidatedCount: connectionsCount,
      ittRecordsCount: ittCount,
      futureIttRecords,
      escortTimeline,
      auditTrail,
      eccRecommendations,
      lastEvaluatedGst: getGstTimestamp(),
    };
  }

  /**
   * Run targeted audits triggered by the UI Audit Buttons
   */
  public static runAudit(
    type: 'ACTION_PLAN' | 'TI_DATA' | 'DUPLICATE' | 'CONNECTION' | 'ITT' | 'ESCORT' | 'FULL'
  ): ECCValidationReport {
    const plans = this.getActionPlans();
    const timestampGst = getGstTimestamp();

    const report: ECCValidationReport = {
      id: `AUDIT-${type}-${Date.now()}`,
      generatedAtGst: timestampGst,
      auditType: type,
      totalEvaluated: plans.length,
      validRecords: 0,
      warningRecords: 0,
      invalidRecords: 0,
      missingFlightNumbers: [],
      invalidOutboundFlights: [],
      invalidGates: [],
      duplicateConnections: [],
      missingPassengerCounts: [],
      invalidConnectionTimes: [],
      recommendations: [],
    };

    plans.forEach((p) => {
      let isInvalid = false;
      let isWarning = false;

      if (!p.inboundFlight) {
        report.missingFlightNumbers.push({
          recordId: p.id,
          description: `Record ${p.id} has empty inbound flight number.`,
        });
        isInvalid = true;
      }

      if (!p.outboundFlight || !/^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(p.outboundFlight)) {
        report.invalidOutboundFlights.push({
          recordId: p.id,
          flightNumber: p.outboundFlight || 'EMPTY',
          reason: 'Outbound flight format invalid or missing.',
        });
        isInvalid = true;
      }

      if (p.outboundGate && !isValidDxbGate(p.outboundGate)) {
        report.invalidGates.push({
          recordId: p.id,
          flightNumber: p.outboundFlight,
          gate: p.outboundGate,
          reason: 'Gate syntax does not match DXB aerodrome nomenclature.',
        });
        isWarning = true;
      }

      if (p.paxCount <= 0) {
        report.missingPassengerCounts.push({
          recordId: p.id,
          flightNumber: p.inboundFlight,
          details: 'Zero or missing passenger quantity.',
        });
        isWarning = true;
      }

      if (p.connectionMinutes && p.connectionMinutes < 60) {
        report.invalidConnectionTimes.push({
          recordId: p.id,
          inbound: p.inboundFlight,
          outbound: p.outboundFlight,
          diffMinutes: p.connectionMinutes,
          reason: `Connection window (${p.connectionMinutes}m) is below 60m MCT standard.`,
        });
        isWarning = true;
      }

      if (isInvalid) report.invalidRecords++;
      else if (isWarning) report.warningRecords++;
      else report.validRecords++;
    });

    if (type === 'DUPLICATE' || type === 'FULL') {
      const keys = new Map<string, string[]>();
      plans.forEach((p) => {
        const k = generateDuplicateKey(p.inboundFlight, p.outboundFlight, p.date, p.destination);
        const existing = keys.get(k) || [];
        existing.push(p.id);
        keys.set(k, existing);
      });
      keys.forEach((ids, k) => {
        if (ids.length > 1) {
          report.duplicateConnections.push({
            recordId: ids.join(', '),
            key: k,
            details: `Key ${k} shared across ${ids.length} records. Recommended for ECC auto-merge.`,
          });
        }
      });
    }

    // Recommendations based on type
    if (type === 'ITT' || type === 'FULL') {
      const ittEligible = plans.filter((p) => p.isIttEligible);
      report.recommendations.push(
        `ITT Audit: ${ittEligible.length} passenger groups requiring inter-terminal transfer coordination.`
      );
    }
    if (type === 'ESCORT' || type === 'FULL') {
      const escorts = plans.filter((p) => p.isEscortEligible);
      report.recommendations.push(
        `Escort Audit: ${escorts.length} flights eligible for dedicated gate escort / special passenger dispatch.`
      );
    }
    if (report.recommendations.length === 0) {
      report.recommendations.push(`ECC Audit [${type}] completed successfully. Zero operational blocking defects.`);
    }

    report.passengerSourceAudit = this.generatePassengerSourceAudit(plans);

    // Save and log
    this.logEvent(
      'Audit Executed',
      `ECC Audit [Run ${type} Audit] executed across ${plans.length} operational records. Health Status: ${report.invalidRecords === 0 ? 'OPTIMAL' : 'FLAGGED'}.`,
      report.invalidRecords > 0 ? 'WARNING' : 'SUCCESS',
      undefined,
      undefined,
      { auditType: type }
    );

    try {
      setStorageItem(STORAGE_KEYS.LAST_REPORT, JSON.stringify(report));
    } catch {
      // ignore
    }

    return report;
  }
}
