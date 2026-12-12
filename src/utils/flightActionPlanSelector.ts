/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DxbRawFlight } from '../types/flight';
import { ActionPlanRecord, CentralConnectionRecord } from '../types/eccOperations';
import {
  ECCOperationsService,
  extractDateAndDay,
  normalizeFlightNumber,
  parseBayGate,
} from '../services/eccOperationsService';
import { FlightRoutingService, ResolvedFlightRouting } from '../services/FlightRoutingService';
import { DestinationLookupService } from '../services/DestinationLookupService';
import {
  cleanGateOrStand,
  formatDxbDate,
  formatDxbTime,
  formatFlightNumber,
  formatFlightStatusDisplay,
  formatHoursMinutes,
  getCurrentDxbDateString,
  getDxbDateKey,
  isExactCanonicalFlightMatch,
  parseCanonicalFlightQuery,
  parseDxbFlightDateTime,
  parseFlightScheduledDxb,
  selectMasterDepartureRecord,
  resolveMasterFlightOperationalDetails,
  getFlightGateConflict,
} from './flightUtils';
import { getDisplayedDepartureFlights } from './liveFlightsStore';
import { resolveArrivalMapping, resolveDepartureMapping, resolveFlightGateAndStandDisplay } from './standGateMapping';
import {
  containsSensitivePii,
  sanitizeOperationalNote,
  sanitizeStaffAssignment,
} from '../services/tiActionPlanIntegration';
import { IttTeamsMessageFormatter } from '../services/ittConnectionCalculationService';
import { SavedArrangement } from '../types/placard';

export interface CanonicalFlightIdentity {
  airlineCode: string;
  digitsNoLeadingZeros: string;
  suffix: string;
  numericValue: number;
  normalizedFlight: string; // e.g. "EK0502" or "FZ0123"
  displayFlight: string;    // e.g. "EK 502" or "FZ 123"
  compactFlight: string;    // e.g. "EK502" or "FZ123"
}

export type SelectionMatchRole = 'INBOUND' | 'OUTBOUND' | 'BOTH' | 'NONE';

export interface InboundTimingInput {
  inboundFlight: string;
  inboundOrigin?: string;
  inboundSta?: string;
  inboundEtaAta?: string;
  inboundBayGate?: string;
  inboundStand?: string;
  inboundGate?: string;
  operationalDateIso: string;
  operationalDateLabel: string;
  liveArrivalFlight: DxbRawFlight | null;
}

export interface InboundTimingPresentation {
  inboundFlight: string;
  displayFlight: string;
  originCode: string;
  originName: string;
  operationalDateIso: string;
  operationalDateLabel: string;
  liveInboundFound: boolean;
  isArrived: boolean;
  isCancelled: boolean;
  staDisplay: string;
  etaDisplay: string;
  ataDisplay: string | null;
  standDisplay: string;
  gateDisplay: string;
  terminalDisplay: string;
  areaDisplay: string;
  timingSource: 'ATA' | 'ATA_MISSING' | 'ETA' | 'STA' | 'NONE';
  statusBadgeLabel: string;
  statusTone: 'arrived' | 'delayed' | 'early' | 'active' | 'cancelled' | 'missing';
  primaryHeadline: string;
  countdownLabel: string;
  secondaryDetail?: string;
  ariaStatusLabel: string;
  ariaCountdownLabel: string;
}

export interface OutboundTimingInput {
  outboundFlight: string;
  destinationCode?: string;
  destinationName?: string;
  outboundStd?: string;
  outboundEtdCtd?: string;
  outboundBayGate?: string;
  outboundStand?: string;
  outboundGate?: string;
  operationalDateIso: string;
  operationalDateLabel: string;
  liveDepartureFlight: DxbRawFlight | null;
  allFlights?: DxbRawFlight[];
}

export interface OutboundPresentation {
  outboundFlight: string;
  displayFlight: string;
  operationalDateIso: string;
  operationalDateLabel: string;
  liveOutboundFound: boolean;
  isDeparted: boolean;
  isCancelled: boolean;
  routingCode: string;
  routingAvailable: boolean;
  routingConflict: boolean;
  routingWarning?: string;
  fullDestinationDisplay: string;
  routingSource: string;
  stdDisplay: string;
  etdDisplay: string;
  atdDisplay: string | null;
  gateDisplay: string;
  gateAssigned: boolean;
  standDisplay: string;
  terminalDisplay: string;
  concourseDisplay: string;
  gateConflictWarning?: string;
  timingSource: 'ATD' | 'ATD_MISSING' | 'ETD' | 'STD' | 'NONE';
  statusBadgeLabel: string;
  statusTone: 'departed' | 'final_call' | 'boarding' | 'delayed' | 'active' | 'cancelled' | 'missing';
  primaryHeadline: string;
  countdownLabel: string;
  secondaryDetail?: string;
  ariaStatusLabel: string;
  ariaCountdownLabel: string;
}

export interface MatchedActionPlanConnection {
  id: string;
  recordId: string;
  sourceRecordId?: string;
  actionPlanRecord?: ActionPlanRecord;
  connectionRecord: CentralConnectionRecord;
  matchType: 'INBOUND' | 'OUTBOUND';
  isPrimarySelection: boolean;
  isSharedInboundSibling: boolean;
  inbound: InboundTimingPresentation;
  outbound: OutboundPresentation;
  connection: {
    connTime: string;
    connectionMinutes?: number;
    statusText: string;
    priorityLabel: 'URGENT' | 'HIGH' | 'STANDARD';
    lifecycleStatus: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
    totalPax: number;
    classF: number;
    classJ: number;
    classW: number;
    classY: number;
    bags: number;
    rushPax: number;
    specialAssistance: string;
    isIttEligible: boolean;
    ittDirection: string;
    isEscortEligible: boolean;
    validationIssues: string[];
    remarks: string;
    followUpRemarks: string;
    staffAssigned: string;
    updatedAtGst: string;
    sourceLabel: string;
  };
}

export interface SelectedFlightActionPlanResult {
  selectedIdentity: CanonicalFlightIdentity | null;
  selectedOperationalDateIso: string;
  selectedOperationalDateLabel: string;
  selectionRole: SelectionMatchRole;
  primaryRecords: MatchedActionPlanConnection[];
  sharedInboundSiblings: MatchedActionPlanConnection[];
  allDisplayedRecords: MatchedActionPlanConnection[];
  matchCount: number;
  groupedInbound: InboundTimingPresentation | null;
  syncState: {
    isSyncActive: boolean;
    hasAuthoritativeState: boolean;
    syncWarning: string | null;
    lastSyncedAt: string | null;
    actionPlanVersion: string;
    dataUnavailable: boolean;
  };
}

/**
 * Resolves a canonical flight identity while strictly preserving airline carrier codes
 * (never converts FZ or other airlines to EK).
 */
export function resolveCanonicalFlightIdentity(
  rawFlight?: string | null,
  explicitAirline?: string | null
): CanonicalFlightIdentity | null {
  if (!rawFlight && !explicitAirline) return null;
  const rawStr = (rawFlight || '').trim();
  if (!rawStr) return null;

  const cleanCarrierHint = (explicitAirline || '').trim().toUpperCase();
  // Detect whether rawStr already carries a carrier prefix before digits
  const strippedNoise = rawStr
    .toUpperCase()
    .replace(/^(?:I\/B|IB|FLT|FLIGHT|ARR\s*FROM|ARR|DEP)\s*/i, '')
    .replace(/\s+/g, '')
    .replace(/Z$/i, '');

  const hasCarrierPrefix = /^([A-Z]{2,3}|[A-Z]\d|\d[A-Z])(?=\d)/.test(strippedNoise);
  const fallbackCarrier = cleanCarrierHint || 'EK';

  const parsed = parseCanonicalFlightQuery(
    rawStr,
    hasCarrierPrefix ? 'EK' : fallbackCarrier
  );
  if (!parsed) return null;

  const normalizedFlight = normalizeFlightNumber(
    hasCarrierPrefix ? strippedNoise : `${fallbackCarrier}${strippedNoise}`
  );

  return {
    airlineCode: parsed.airlineCode,
    digitsNoLeadingZeros: parsed.digitsNoLeadingZeros,
    suffix: parsed.suffix,
    numericValue: parsed.numericValue,
    normalizedFlight,
    displayFlight: `${parsed.airlineCode} ${parsed.digitsNoLeadingZeros}${parsed.suffix}`,
    compactFlight: parsed.fullFlightNumber,
  };
}

const SHORT_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export function formatIsoDateToDxbLabel(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || 'N/A';
  const [, monthStr, dayStr] = isoDate.split('-');
  const monthIdx = parseInt(monthStr, 10) - 1;
  return `${dayStr} ${SHORT_MONTHS[monthIdx] || 'NOV'}`;
}

/**
 * Resolves operational date (YYYY-MM-DD in Asia/Dubai) for a DxbRawFlight
 * using the app's approved DXB date parsers.
 */
export function resolveSelectedFlightOperationalDate(flight: DxbRawFlight | null): {
  isoDate: string;
  label: string;
} {
  if (!flight) {
    const today = getCurrentDxbDateString();
    return { isoDate: today, label: formatIsoDateToDxbLabel(today) };
  }

  const isArrival = flight.arrivalDepartureFlag === 'A' || flight.aviation === 'arrival';
  const primaryIso = isArrival
    ? (flight.scheduledOnblockTime ||
       flight.estimatedOnBlockTime ||
       flight.actualOnBlockTime ||
       flight.actualLandingTime)
    : (flight.scheduledoffblockTime ||
       flight.estimatedOffBlockTime ||
       flight.actualOffBlockTime ||
       flight.actualTakeOffTime);

  if (primaryIso) {
    const dateKey = getDxbDateKey(primaryIso);
    if (dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      return { isoDate: dateKey, label: formatIsoDateToDxbLabel(dateKey) };
    }
    const ts = parseFlightScheduledDxb(flight);
    if (ts !== null) {
      const derivedKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date(ts));
      return { isoDate: derivedKey, label: formatIsoDateToDxbLabel(derivedKey) };
    }
  }

  const rawDate = (flight as any).date || (flight as any).scheduledDate;
  if (typeof rawDate === 'string' && rawDate.trim()) {
    const fallbackToday = getCurrentDxbDateString();
    const extracted = extractDateAndDay(rawDate.trim(), fallbackToday);
    if (extracted.isoDate && /^\d{4}-\d{2}-\d{2}$/.test(extracted.isoDate)) {
      return { isoDate: extracted.isoDate, label: formatIsoDateToDxbLabel(extracted.isoDate) };
    }
  }

  const fallback = getCurrentDxbDateString();
  return { isoDate: fallback, label: formatIsoDateToDxbLabel(fallback) };
}

/**
 * Safely resolves an Action Plan leg date (YYYY-MM-DD) respecting month & midnight rollover
 * anchored on recordDate / fallbackAnchorDate (never silently hardcoding wrong month).
 */
export function resolveActionPlanLegDate(
  rawTimeOrDate?: string,
  explicitDayStr?: string,
  recordDate?: string,
  fallbackAnchorDate?: string
): { isoDate: string; dayStr: string; timeStr: string; formattedDate: string } {
  const anchor =
    (recordDate && /^\d{4}-\d{2}-\d{2}$/.test(recordDate.trim()) && recordDate.trim()) ||
    (fallbackAnchorDate && /^\d{4}-\d{2}-\d{2}$/.test(fallbackAnchorDate.trim()) && fallbackAnchorDate.trim()) ||
    getCurrentDxbDateString();

  const candidateInput = (rawTimeOrDate || explicitDayStr || '').trim();
  if (!candidateInput) {
    return {
      isoDate: anchor,
      dayStr: anchor.slice(8, 10),
      timeStr: '',
      formattedDate: formatIsoDateToDxbLabel(anchor),
    };
  }

  // Full ISO date or ISO datetime
  const fullIsoMatch = candidateInput.match(/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/);
  if (fullIsoMatch) {
    const isoDate = fullIsoMatch[1];
    return {
      isoDate,
      dayStr: isoDate.slice(8, 10),
      timeStr: fullIsoMatch[2] || '',
      formattedDate: formatIsoDateToDxbLabel(isoDate),
    };
  }

  const extracted = extractDateAndDay(candidateInput, anchor);

  // If explicit DD was provided via "/DD" or day string, handle month rollover safely
  const hasExplicitDay =
    /\/\d{1,2}$/.test(candidateInput) ||
    /^\d{1,2}$/.test(candidateInput) ||
    /^\d{1,2}\s*[-/]?\s*[A-Za-z]{3}$/.test(candidateInput) ||
    Boolean(explicitDayStr && /^\d{1,2}$/.test(explicitDayStr.trim()));

  let resolvedIso = extracted.isoDate;
  if (hasExplicitDay && /^\d{4}-\d{2}-\d{2}$/.test(anchor)) {
    const anchorParts = anchor.split('-').map(Number);
    let y = anchorParts[0];
    let m = anchorParts[1];
    const anchorDay = anchorParts[2];
    const targetDayNum = parseInt(
      (explicitDayStr && /^\d{1,2}$/.test(explicitDayStr.trim()) ? explicitDayStr.trim() : extracted.dayStr) || String(anchorDay),
      10
    );

    // Handle month text if present (e.g. "01 DEC")
    const monTextMatch = candidateInput.match(/^\d{1,2}\s*[-/]?\s*([A-Za-z]{3})$/);
    if (monTextMatch) {
      const mIdx = SHORT_MONTHS.indexOf(monTextMatch[1].toUpperCase());
      if (mIdx >= 0) {
        const parsedMonth = mIdx + 1;
        if (m === 12 && parsedMonth === 1) y += 1;
        else if (m === 1 && parsedMonth === 12) y -= 1;
        m = parsedMonth;
      }
    } else {
      // Handle midnight month-boundary rollover (e.g. Nov 30 -> Dec 01, Jan 01 -> Dec 31)
      if (anchorDay >= 25 && targetDayNum <= 5) {
        m += 1;
        if (m > 12) {
          m = 1;
          y += 1;
        }
      } else if (anchorDay <= 5 && targetDayNum >= 25) {
        m -= 1;
        if (m < 1) {
          m = 12;
          y -= 1;
        }
      }
    }

    resolvedIso = `${y}-${String(m).padStart(2, '0')}-${String(targetDayNum).padStart(2, '0')}`;
  }

  return {
    isoDate: resolvedIso,
    dayStr: resolvedIso.slice(8, 10),
    timeStr: extracted.timeStr,
    formattedDate: formatIsoDateToDxbLabel(resolvedIso),
  };
}

/**
 * Converts a DXB date + HH:mm (or ISO string) into absolute epoch milliseconds anchored to Asia/Dubai (+04:00).
 */
export function resolveDxbTimestampMs(
  isoDate: string,
  timeOrIso?: string,
  explicitFullIso?: string
): number | null {
  if (explicitFullIso) {
    const parsed = parseDxbFlightDateTime(explicitFullIso);
    if (parsed) return parsed.getTime();
  }

  if (!timeOrIso) return null;
  const trimmed = timeOrIso.trim();
  if (!trimmed) return null;

  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
    const parsed = parseDxbFlightDateTime(trimmed);
    if (parsed) return parsed.getTime();
  }

  const hmMatch = trimmed.match(/(\d{1,2}):(\d{2})/);
  let effectiveIsoDate = isoDate;
  if (/\/\d{1,2}$/.test(trimmed) && /^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    effectiveIsoDate = resolveActionPlanLegDate(trimmed, undefined, isoDate, isoDate).isoDate;
  }
  if (!hmMatch || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveIsoDate)) return null;

  const [y, m, d] = effectiveIsoDate.split('-').map(Number);
  const hh = parseInt(hmMatch[1], 10);
  const mm = parseInt(hmMatch[2], 10);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;

  return Date.UTC(y, m - 1, d, hh - 4, mm, 0);
}

/**
 * Extracts HH:mm display from raw time string or ISO string safely.
 */
function formatTimeDisplay(rawTimeOrIso?: string): string {
  if (!rawTimeOrIso) return '—';
  const trimmed = rawTimeOrIso.trim();
  if (!trimmed) return '—';
  if (/T\d{2}:\d{2}/.test(trimmed)) {
    return formatDxbTime(trimmed);
  }
  const hmMatch = trimmed.match(/^(\d{1,2}):(\d{2})/);
  if (hmMatch) {
    return `${hmMatch[1].padStart(2, '0')}:${hmMatch[2]}`;
  }
  return '—';
}

/**
 * Formats an optional time value into strict HH:mm or "--:--" when unavailable.
 */
export function formatClockOrPlaceholder(rawTimeOrIso?: string | null): string {
  if (!rawTimeOrIso) return '--:--';
  const trimmed = rawTimeOrIso.trim();
  if (!trimmed || trimmed === '—' || trimmed === '-') return '--:--';
  const formatted = formatTimeDisplay(trimmed);
  return /^\d{2}:\d{2}$/.test(formatted) ? formatted : '--:--';
}

/**
 * Finds a live Arrival or Departure record strictly matching BOTH canonical flight number
 * (including carrier) AND exact DXB operational date.
 */
export function findLiveFlightForOperationalLeg(
  flightNumber: string,
  operationalDateIso: string,
  direction: 'A' | 'D',
  allFlights: DxbRawFlight[],
  nowMs = Date.now()
): DxbRawFlight | null {
  const identity = resolveCanonicalFlightIdentity(flightNumber);
  if (!identity || !Array.isArray(allFlights) || allFlights.length === 0) return null;

  const parsedQuery = {
    airlineCode: identity.airlineCode,
    rawNumber: `${identity.digitsNoLeadingZeros}${identity.suffix}`,
    digitsNoLeadingZeros: identity.digitsNoLeadingZeros,
    suffix: identity.suffix,
    numericValue: identity.numericValue,
    fullFlightNumber: identity.compactFlight,
  };

  const candidates = allFlights.filter((f) => {
    const isMatchDir =
      direction === 'A'
        ? f.arrivalDepartureFlag === 'A' || f.aviation === 'arrival'
        : f.arrivalDepartureFlag === 'D' || f.aviation === 'departure';
    if (!isMatchDir) return false;
    if (!isExactCanonicalFlightMatch(f, parsedQuery)) return false;

    const legDate = resolveSelectedFlightOperationalDate(f).isoDate;
    return !operationalDateIso || legDate === operationalDateIso;
  });

  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];

  if (direction === 'D') {
    const displayed = getDisplayedDepartureFlights();
    return (
      selectMasterDepartureRecord(candidates, identity.compactFlight, displayed, identity.airlineCode, nowMs) ||
      candidates[0]
    );
  }

  // Arrivals: prefer arrived/actual record if present, else earliest active match
  const arrivedMatch = candidates.find(
    (f) =>
      Boolean(f.actualOnBlockTime || f.actualLandingTime) ||
      /(arrived|landed|on block|closed)/i.test(f.flightStatus || '') ||
      /^(ARR|LND)$/i.test(f.flightRemarksCode || '')
  );
  return arrivedMatch || candidates[0];
}

/**
 * Redacts PII (names, PNRs, passport/ticket numbers, personal emails/phones) from remarks/notes.
 */
export function sanitizeActionPlanDisplayText(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = sanitizeOperationalNote(raw);
  if (!text) return '';

  // Extra defense-in-depth scrubbing against PNR, passport, email, phone, and bearer tokens
  text = text
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED]')
    .replace(/\b(?:\+?\d[\d\s\-()]{7,}\d)\b/g, '[REDACTED]')
    .replace(/\b(?:PNR|PASSPORT|TICKET|ETKT|PASSENGER\s*NAME|PAX\s*NAME)\s*[:=#-]?\s*[A-Z0-9\s/-]{2,24}/gi, '[REDACTED]');

  if (containsSensitivePii(text)) {
    return '[REDACTED OPERATIONAL NOTE]';
  }
  return text.trim();
}

/**
 * Strictly computes INBOUND flight status and countdown from inbound telemetry + Action Plan inbound fields.
 * Intentionally has ZERO access to outbound flight fields so outbound changes can never contaminate inbound state.
 */
export function resolveInboundTimingPresentation(
  input: InboundTimingInput,
  nowMs = Date.now()
): InboundTimingPresentation {
  const identity = resolveCanonicalFlightIdentity(input.inboundFlight);
  const displayFlight = identity?.displayFlight || formatFlightNumber(input.inboundFlight);
  const inboundFlight = identity?.normalizedFlight || normalizeFlightNumber(input.inboundFlight);
  const live = input.liveArrivalFlight;

  const parsedApBayGate = parseBayGate(input.inboundBayGate);
  const fallbackStand = cleanGateOrStand(input.inboundStand || parsedApBayGate.stand);
  const fallbackGate = cleanGateOrStand(input.inboundGate || parsedApBayGate.gate);

  const originCode = (live?.origin_iata || input.inboundOrigin || '—').trim().toUpperCase();
  const originName =
    (live?.originName && live.originName.trim()) ||
    (originCode !== '—' ? DestinationLookupService.lookupSingleSector(originCode) : '') ||
    originCode;

  const staDisplay = live?.scheduledOnblockTime
    ? formatDxbTime(live.scheduledOnblockTime)
    : formatTimeDisplay(input.inboundSta);

  if (!live) {
    const etaFallback = formatTimeDisplay(input.inboundEtaAta);
    const gateDisplay = fallbackGate || 'GATE NOT ASSIGNED';
    return {
      inboundFlight,
      displayFlight,
      originCode,
      originName: originName === 'Destination Not Available' ? originCode : originName,
      operationalDateIso: input.operationalDateIso,
      operationalDateLabel: input.operationalDateLabel,
      liveInboundFound: false,
      isArrived: false,
      isCancelled: false,
      staDisplay,
      etaDisplay: etaFallback,
      ataDisplay: null,
      standDisplay: fallbackStand || '—',
      gateDisplay,
      terminalDisplay: '—',
      areaDisplay: 'Unassigned',
      timingSource: etaFallback !== '—' ? 'ETA' : staDisplay !== '—' ? 'STA' : 'NONE',
      statusBadgeLabel: 'LIVE INBOUND FLIGHT NOT FOUND',
      statusTone: 'missing',
      primaryHeadline: 'LIVE INBOUND FLIGHT NOT FOUND',
      countdownLabel: 'Live arrival telemetry unavailable',
      secondaryDetail: etaFallback !== '—'
        ? `Action Plan Ref: ETA ${etaFallback} (STA ${staDisplay})`
        : staDisplay !== '—'
        ? `Action Plan Ref: STA ${staDisplay}`
        : undefined,
      ariaStatusLabel: `Inbound ${displayFlight}: Live inbound flight not found`,
      ariaCountdownLabel: `Inbound ${displayFlight}: Live arrival telemetry unavailable`,
    };
  }

  const terminalDisplay = live.aircraftTerminal ? `T${live.aircraftTerminal}` : '—';

  const rawStatus = (live.flightStatus || '').trim();
  const statusUpper = rawStatus.toUpperCase();
  const remarksUpper = (live.flightRemarksCode || '').trim().toUpperCase();
  const textA = (live.flightStatusTextA || '').trim();

  const isCancelled = statusUpper.includes('CANCELLED') || statusUpper.includes('CANCELED') || remarksUpper === 'CNL';
  const ataIso = live.actualLandingTime || live.actualOnBlockTime;
  const isArrived =
    !isCancelled &&
    (Boolean(ataIso) ||
      statusUpper.includes('ARRIVED') ||
      statusUpper.includes('LANDED') ||
      statusUpper.includes('ON BLOCK') ||
      statusUpper.includes('BAGS DELIVERED') ||
      statusUpper.includes('CLOSED') ||
      remarksUpper === 'ARR' ||
      remarksUpper === 'LND' ||
      textA.includes('وصلت') ||
      textA.includes('هبطت'));

  const resolvedMapping = resolveFlightGateAndStandDisplay(live);
  const standRaw = cleanGateOrStand(live.aircraftParkingPosition || resolvedMapping.displayStand || fallbackStand);
  const gateRaw = cleanGateOrStand(live.gateNumber || resolvedMapping.displayGate || fallbackGate);
  const standDisplay = standRaw || '—';
  const gateDisplay = gateRaw || 'GATE NOT ASSIGNED';
  const areaDisplay =
    resolvedMapping.area && resolvedMapping.area !== 'Unmapped' && resolvedMapping.area !== 'Unassigned'
      ? resolvedMapping.area
      : resolveArrivalMapping(standRaw, gateRaw, live.aircraftTerminal).arrivalArea || 'Unassigned';

  const etaDisplay = live.estimatedOnBlockTime
    ? formatDxbTime(live.estimatedOnBlockTime)
    : formatTimeDisplay(input.inboundEtaAta);

  if (isCancelled) {
    return {
      inboundFlight,
      displayFlight,
      originCode,
      originName: originName === 'Destination Not Available' ? originCode : originName,
      operationalDateIso: input.operationalDateIso,
      operationalDateLabel: input.operationalDateLabel,
      liveInboundFound: true,
      isArrived: false,
      isCancelled: true,
      staDisplay,
      etaDisplay,
      ataDisplay: null,
      standDisplay,
      gateDisplay,
      terminalDisplay,
      areaDisplay,
      timingSource: 'NONE',
      statusBadgeLabel: 'CANCELLED',
      statusTone: 'cancelled',
      primaryHeadline: 'CANCELLED',
      countdownLabel: 'Inbound flight cancelled',
      ariaStatusLabel: `Inbound ${displayFlight} cancelled`,
      ariaCountdownLabel: `Inbound ${displayFlight} cancelled`,
    };
  }

  // Case 1: Arrived with ATA (ATA always overrides ETA/STA)
  if (isArrived && ataIso) {
    const ataDisplay = formatDxbTime(ataIso);
    const ataMs = resolveDxbTimestampMs(input.operationalDateIso, ataDisplay, ataIso);
    let agoLabel = 'Arrived';
    if (ataMs !== null) {
      const diffMs = Math.max(0, nowMs - ataMs);
      if (diffMs < 60000) {
        agoLabel = 'Arrived <1m ago';
      } else {
        const diffMins = Math.round(diffMs / 60000);
        agoLabel = diffMins < 1 ? 'Arrived <1m ago' : `Arrived ${formatHoursMinutes(diffMins)} ago`;
      }
    }

    const headline = `ARRIVED ${ataDisplay}`;
    return {
      inboundFlight,
      displayFlight,
      originCode,
      originName: originName === 'Destination Not Available' ? originCode : originName,
      operationalDateIso: input.operationalDateIso,
      operationalDateLabel: input.operationalDateLabel,
      liveInboundFound: true,
      isArrived: true,
      isCancelled: false,
      staDisplay,
      etaDisplay,
      ataDisplay,
      standDisplay,
      gateDisplay,
      terminalDisplay,
      areaDisplay,
      timingSource: 'ATA',
      statusBadgeLabel: headline,
      statusTone: 'arrived',
      primaryHeadline: headline,
      countdownLabel: agoLabel,
      secondaryDetail: staDisplay !== '—' ? `STA ${staDisplay}` : undefined,
      ariaStatusLabel: `Inbound ${displayFlight} ${headline}`,
      ariaCountdownLabel: `Inbound ${displayFlight} ${agoLabel}`,
    };
  }

  // Case 2: Arrived without ATA — explicitly report missing ATA, never fabricate
  if (isArrived && !ataIso) {
    return {
      inboundFlight,
      displayFlight,
      originCode,
      originName: originName === 'Destination Not Available' ? originCode : originName,
      operationalDateIso: input.operationalDateIso,
      operationalDateLabel: input.operationalDateLabel,
      liveInboundFound: true,
      isArrived: true,
      isCancelled: false,
      staDisplay,
      etaDisplay,
      ataDisplay: null,
      standDisplay,
      gateDisplay,
      terminalDisplay,
      areaDisplay,
      timingSource: 'ATA_MISSING',
      statusBadgeLabel: 'ARRIVED',
      statusTone: 'arrived',
      primaryHeadline: 'ARRIVED',
      countdownLabel: 'Actual Arrival Time Not Available',
      secondaryDetail: staDisplay !== '—' ? `STA ${staDisplay}` : undefined,
      ariaStatusLabel: `Inbound ${displayFlight} arrived`,
      ariaCountdownLabel: `Inbound ${displayFlight}: Actual arrival time not available`,
    };
  }

  // Case 3: Active Pre-Arrival — strict precedence: ETA > STA
  const etaMs = resolveDxbTimestampMs(
    input.operationalDateIso,
    input.inboundEtaAta,
    live.estimatedOnBlockTime
  );
  const staMs = resolveDxbTimestampMs(
    input.operationalDateIso,
    input.inboundSta,
    live.scheduledOnblockTime
  );

  const hasEta = etaMs !== null;
  const targetMs = hasEta ? etaMs : staMs;
  const timingSource: InboundTimingPresentation['timingSource'] = hasEta
    ? 'ETA'
    : staMs !== null
    ? 'STA'
    : 'NONE';

  const formattedLiveStatus = formatFlightStatusDisplay(live).toUpperCase();
  const isDelayed = formattedLiveStatus.startsWith('D +') || formattedLiveStatus.includes('DELAY');
  const isEarly = formattedLiveStatus === 'EARLY';
  const statusBadgeLabel =
    formattedLiveStatus && formattedLiveStatus !== 'SCHEDULED'
      ? formattedLiveStatus
      : hasEta
      ? `ETA ${etaDisplay}`
      : staDisplay !== '—'
      ? `STA ${staDisplay}`
      : 'SCHEDULED';

  let countdownLabel = 'Arrival Time Not Available';
  if (targetMs !== null) {
    const diffMs = targetMs - nowMs;
    if (diffMs > 60000) {
      const mins = Math.round(diffMs / 60000);
      countdownLabel = mins < 1 ? 'Arrives in <1m' : `Arrives in ${formatHoursMinutes(mins)}`;
    } else if (diffMs > 0) {
      countdownLabel = 'Arrives in <1m';
    } else if (diffMs >= -60000) {
      countdownLabel = 'Arriving Now';
    } else {
      // Active arrival whose target time elapsed without ATA confirmation:
      // NEVER render negative countdown like "Arrives in -24m".
      countdownLabel = 'Arriving Now (Awaiting ATA)';
    }
  }

  return {
    inboundFlight,
    displayFlight,
    originCode,
    originName: originName === 'Destination Not Available' ? originCode : originName,
    operationalDateIso: input.operationalDateIso,
    operationalDateLabel: input.operationalDateLabel,
    liveInboundFound: true,
    isArrived: false,
    isCancelled: false,
    staDisplay,
    etaDisplay,
    ataDisplay: null,
    standDisplay,
    gateDisplay,
    terminalDisplay,
    areaDisplay,
    timingSource,
    statusBadgeLabel,
    statusTone: isDelayed ? 'delayed' : isEarly ? 'early' : 'active',
    primaryHeadline: statusBadgeLabel,
    countdownLabel,
    ariaStatusLabel: `Inbound ${displayFlight} status ${statusBadgeLabel}`,
    ariaCountdownLabel: `Inbound ${displayFlight} ${countdownLabel}`,
  };
}

/**
 * Strictly computes OUTBOUND flight routing, destination, gate/stand, status, and countdown
 * independently from inbound arrival state.
 */
export function resolveOutboundPresentation(
  input: OutboundTimingInput,
  nowMs = Date.now()
): OutboundPresentation {
  const identity = resolveCanonicalFlightIdentity(input.outboundFlight);
  const displayFlight = identity?.displayFlight || formatFlightNumber(input.outboundFlight);
  const outboundFlight = identity?.normalizedFlight || normalizeFlightNumber(input.outboundFlight);
  const live = input.liveDepartureFlight;

  const parsedApBayGate = parseBayGate(input.outboundBayGate);
  const fallbackStand = cleanGateOrStand(input.outboundStand || parsedApBayGate.stand);
  const fallbackGate = cleanGateOrStand(input.outboundGate || parsedApBayGate.gate);

  const liveDestCode = (live?.destination_iata || '').trim().toUpperCase();
  const apDestCode = (input.destinationCode || '').trim().toUpperCase();
  const resolvedRouting: ResolvedFlightRouting | null = (() => {
    try {
      return FlightRoutingService.resolveRouting(
        outboundFlight,
        input.operationalDateIso,
        liveDestCode || apDestCode
      );
    } catch {
      return null;
    }
  })();

  const routingConflict = Boolean(resolvedRouting?.hasConflict);
  const rawCanonicalRouting = resolvedRouting?.canonicalRouting || apDestCode || '____';
  const routingAvailable =
    Boolean(rawCanonicalRouting) &&
    rawCanonicalRouting !== '____' &&
    rawCanonicalRouting !== 'CONFLICT' &&
    !routingConflict;

  const routingCode = routingAvailable
    ? rawCanonicalRouting
    : routingConflict
    ? 'ROUTING CONFLICT'
    : 'ROUTING NOT AVAILABLE';

  const fullDestinationDisplay = routingAvailable
    ? resolvedRouting?.fullDestinationDisplay ||
      DestinationLookupService.lookupSingleSector(rawCanonicalRouting) ||
      input.destinationName ||
      rawCanonicalRouting
    : routingConflict
    ? resolvedRouting?.conflictMessage || 'ROUTING NOT AVAILABLE'
    : 'ROUTING NOT AVAILABLE';

  const masterDetails = live ? resolveMasterFlightOperationalDetails(live, nowMs) : null;
  const resolvedGateClean = cleanGateOrStand(
    (masterDetails && masterDetails.gate !== 'Unassigned' ? masterDetails.gate : '') ||
      live?.gateNumber ||
      fallbackGate
  );
  const resolvedStandClean = cleanGateOrStand(
    masterDetails?.stand || live?.aircraftParkingPosition || fallbackStand
  );

  const gateAssigned = Boolean(
    resolvedGateClean &&
      resolvedGateClean !== '—' &&
      resolvedGateClean.toUpperCase() !== 'UNASSIGNED'
  );
  const gateDisplay = gateAssigned ? resolvedGateClean : 'GATE NOT ASSIGNED';
  const standDisplay = resolvedStandClean || '—';

  const depMapping = resolveDepartureMapping(
    gateAssigned ? resolvedGateClean : undefined,
    resolvedStandClean || undefined
  );
  const concourseDisplay = depMapping.departureConcourse
    ? depMapping.departureConcourse === 'Terminal 2'
      ? 'Terminal 2'
      : `Concourse ${depMapping.departureConcourse}`
    : live?.aircraftTerminal
    ? `T${live.aircraftTerminal}`
    : '—';

  const stdDisplay = live?.scheduledoffblockTime
    ? formatDxbTime(live.scheduledoffblockTime)
    : formatTimeDisplay(input.outboundStd);

  const etdDisplay = live?.estimatedOffBlockTime
    ? formatDxbTime(live.estimatedOffBlockTime)
    : formatTimeDisplay(input.outboundEtdCtd);

  const terminalDisplay = live?.aircraftTerminal
    ? `T${live.aircraftTerminal}`
    : depMapping.departureConcourse === 'Terminal 2'
    ? 'T2'
    : '—';

  const gateConflictInfo =
    live && input.allFlights && input.allFlights.length > 0
      ? getFlightGateConflict(live, input.allFlights)
      : null;
  const gateConflictWarning = gateConflictInfo?.hasConflict ? gateConflictInfo.detailMessage : undefined;

  if (!live) {
    return {
      outboundFlight,
      displayFlight,
      operationalDateIso: input.operationalDateIso,
      operationalDateLabel: input.operationalDateLabel,
      liveOutboundFound: false,
      isDeparted: false,
      isCancelled: false,
      routingCode,
      routingAvailable,
      routingConflict,
      routingWarning: resolvedRouting?.diagnosticsWarning || resolvedRouting?.conflictMessage,
      fullDestinationDisplay,
      routingSource: resolvedRouting?.source || 'Action Plan',
      stdDisplay,
      etdDisplay,
      atdDisplay: null,
      gateDisplay,
      gateAssigned,
      standDisplay,
      terminalDisplay,
      concourseDisplay,
      gateConflictWarning,
      timingSource: etdDisplay !== '—' ? 'ETD' : stdDisplay !== '—' ? 'STD' : 'NONE',
      statusBadgeLabel: 'LIVE OUTBOUND FLIGHT NOT FOUND',
      statusTone: 'missing',
      primaryHeadline: 'LIVE OUTBOUND FLIGHT NOT FOUND',
      countdownLabel: 'Live departure telemetry unavailable',
      secondaryDetail: etdDisplay !== '—'
        ? `Action Plan Ref: ETD ${etdDisplay} (STD ${stdDisplay})`
        : stdDisplay !== '—'
        ? `Action Plan Ref: STD ${stdDisplay}`
        : undefined,
      ariaStatusLabel: `Outbound ${displayFlight}: Live outbound flight not found`,
      ariaCountdownLabel: `Outbound ${displayFlight}: Live departure telemetry unavailable`,
    };
  }

  const rawStatus = (live.flightStatus || '').trim();
  const statusUpper = rawStatus.toUpperCase();
  const remarksUpper = (live.flightRemarksCode || '').trim().toUpperCase();
  const textA = (live.flightStatusTextA || '').trim();

  const isCancelled = statusUpper.includes('CANCELLED') || statusUpper.includes('CANCELED') || remarksUpper === 'CNL';
  const atdIso = live.actualOffBlockTime || live.actualTakeOffTime;
  const isDeparted =
    !isCancelled &&
    (Boolean(atdIso) ||
      statusUpper.includes('DEPARTED') ||
      statusUpper.includes('AIRBORNE') ||
      statusUpper.includes('CLOSED') ||
      remarksUpper === 'DEP' ||
      textA.includes('غادرت'));

  if (isCancelled) {
    return {
      outboundFlight,
      displayFlight,
      operationalDateIso: input.operationalDateIso,
      operationalDateLabel: input.operationalDateLabel,
      liveOutboundFound: true,
      isDeparted: false,
      isCancelled: true,
      routingCode,
      routingAvailable,
      routingConflict,
      routingWarning: resolvedRouting?.diagnosticsWarning || resolvedRouting?.conflictMessage,
      fullDestinationDisplay,
      routingSource: resolvedRouting?.source || 'Authorized Live Feed',
      stdDisplay,
      etdDisplay,
      atdDisplay: null,
      gateDisplay,
      gateAssigned,
      standDisplay,
      terminalDisplay,
      concourseDisplay,
      gateConflictWarning,
      timingSource: 'NONE',
      statusBadgeLabel: 'CANCELLED',
      statusTone: 'cancelled',
      primaryHeadline: 'CANCELLED',
      countdownLabel: 'Outbound flight cancelled',
      ariaStatusLabel: `Outbound ${displayFlight} cancelled`,
      ariaCountdownLabel: `Outbound ${displayFlight} cancelled`,
    };
  }

  if (isDeparted && atdIso) {
    const atdDisplay = formatDxbTime(atdIso);
    const atdMs = resolveDxbTimestampMs(input.operationalDateIso, atdDisplay, atdIso);
    let agoLabel = 'Departed';
    if (atdMs !== null) {
      const diffMs = Math.max(0, nowMs - atdMs);
      if (diffMs < 60000) {
        agoLabel = 'Departed <1m ago';
      } else {
        const mins = Math.round(diffMs / 60000);
        agoLabel = mins < 1 ? 'Departed <1m ago' : `Departed ${formatHoursMinutes(mins)} ago`;
      }
    }
    const headline = `DEPARTED ${atdDisplay}`;
    return {
      outboundFlight,
      displayFlight,
      operationalDateIso: input.operationalDateIso,
      operationalDateLabel: input.operationalDateLabel,
      liveOutboundFound: true,
      isDeparted: true,
      isCancelled: false,
      routingCode,
      routingAvailable,
      routingConflict,
      routingWarning: resolvedRouting?.diagnosticsWarning || resolvedRouting?.conflictMessage,
      fullDestinationDisplay,
      routingSource: resolvedRouting?.source || 'Authorized Live Feed',
      stdDisplay,
      etdDisplay,
      atdDisplay,
      gateDisplay,
      gateAssigned,
      standDisplay,
      terminalDisplay,
      concourseDisplay,
      gateConflictWarning,
      timingSource: 'ATD',
      statusBadgeLabel: headline,
      statusTone: 'departed',
      primaryHeadline: headline,
      countdownLabel: agoLabel,
      secondaryDetail: stdDisplay !== '—' ? `STD ${stdDisplay}` : undefined,
      ariaStatusLabel: `Outbound ${displayFlight} ${headline}`,
      ariaCountdownLabel: `Outbound ${displayFlight} ${agoLabel}`,
    };
  }

  if (isDeparted && !atdIso) {
    return {
      outboundFlight,
      displayFlight,
      operationalDateIso: input.operationalDateIso,
      operationalDateLabel: input.operationalDateLabel,
      liveOutboundFound: true,
      isDeparted: true,
      isCancelled: false,
      routingCode,
      routingAvailable,
      routingConflict,
      routingWarning: resolvedRouting?.diagnosticsWarning || resolvedRouting?.conflictMessage,
      fullDestinationDisplay,
      routingSource: resolvedRouting?.source || 'Authorized Live Feed',
      stdDisplay,
      etdDisplay,
      atdDisplay: null,
      gateDisplay,
      gateAssigned,
      standDisplay,
      terminalDisplay,
      concourseDisplay,
      gateConflictWarning,
      timingSource: 'ATD_MISSING',
      statusBadgeLabel: 'DEPARTED',
      statusTone: 'departed',
      primaryHeadline: 'DEPARTED',
      countdownLabel: 'Actual Departure Time Not Available',
      secondaryDetail: stdDisplay !== '—' ? `STD ${stdDisplay}` : undefined,
      ariaStatusLabel: `Outbound ${displayFlight} departed`,
      ariaCountdownLabel: `Outbound ${displayFlight}: Actual departure time not available`,
    };
  }

  // Active outbound departure: strict ETD > STD precedence
  const etdMs = resolveDxbTimestampMs(
    input.operationalDateIso,
    input.outboundEtdCtd,
    live.estimatedOffBlockTime
  );
  const stdMs = resolveDxbTimestampMs(
    input.operationalDateIso,
    input.outboundStd,
    live.scheduledoffblockTime
  );

  const hasEtd = etdMs !== null;
  const targetMs = hasEtd ? etdMs : stdMs;
  const timingSource: OutboundPresentation['timingSource'] = hasEtd
    ? 'ETD'
    : stdMs !== null
    ? 'STD'
    : 'NONE';

  const formattedStatus = formatFlightStatusDisplay(live).toUpperCase();
  const isFinalCall = formattedStatus.includes('FINAL CALL');
  const isBoarding = formattedStatus.includes('BOARDING') || formattedStatus.includes('GATE OPEN');
  const isDelayed = formattedStatus.startsWith('D +') || formattedStatus.includes('DELAY');

  const statusBadgeLabel =
    formattedStatus && formattedStatus !== 'SCHEDULED'
      ? formattedStatus
      : hasEtd
      ? `ETD ${etdDisplay}`
      : stdDisplay !== '—'
      ? `STD ${stdDisplay}`
      : 'SCHEDULED';

  let countdownLabel = 'Departure Time Not Available';
  if (targetMs !== null) {
    const diffMs = targetMs - nowMs;
    if (diffMs > 60000) {
      const mins = Math.round(diffMs / 60000);
      countdownLabel = mins < 1 ? 'Departs in <1m' : `Departs in ${formatHoursMinutes(mins)}`;
    } else if (diffMs > 0) {
      countdownLabel = 'Departs in <1m';
    } else if (diffMs >= -60000) {
      countdownLabel = 'Departing Now';
    } else {
      countdownLabel = 'Departing Now (Awaiting ATD)';
    }
  }

  return {
    outboundFlight,
    displayFlight,
    operationalDateIso: input.operationalDateIso,
    operationalDateLabel: input.operationalDateLabel,
    liveOutboundFound: true,
    isDeparted: false,
    isCancelled: false,
    routingCode,
    routingAvailable,
    routingConflict,
    routingWarning: resolvedRouting?.diagnosticsWarning || resolvedRouting?.conflictMessage,
    fullDestinationDisplay,
    routingSource: resolvedRouting?.source || 'Authorized Live Feed',
    stdDisplay,
    etdDisplay,
    atdDisplay: null,
    gateDisplay,
    gateAssigned,
    standDisplay,
    terminalDisplay,
    concourseDisplay,
    gateConflictWarning,
    timingSource,
    statusBadgeLabel,
    statusTone: isFinalCall
      ? 'final_call'
      : isBoarding
      ? 'boarding'
      : isDelayed
      ? 'delayed'
      : 'active',
    primaryHeadline: statusBadgeLabel,
    countdownLabel,
    ariaStatusLabel: `Outbound ${displayFlight} status ${statusBadgeLabel}`,
    ariaCountdownLabel: `Outbound ${displayFlight} ${countdownLabel}`,
  };
}

/**
 * Selects matching Action Plan / CentralConnectionRecord items for the opened flight
 * strictly from the single-source-of-truth ECCOperationsService store + live flight pool.
 * Never duplicates records or mutates store state during lookup.
 */
export function selectFlightActionPlanRecords(
  selectedFlight: DxbRawFlight | null,
  allFlights: DxbRawFlight[] = [],
  nowMs = Date.now()
): SelectedFlightActionPlanResult {
  const selectedIdentity = selectedFlight
    ? resolveCanonicalFlightIdentity(selectedFlight.flightNumber, selectedFlight.airlineCode_iata)
    : null;
  const { isoDate: selectedOperationalDateIso, label: selectedOperationalDateLabel } =
    resolveSelectedFlightOperationalDate(selectedFlight);

  const syncWarning = ECCOperationsService.getSyncWarning();
  const isSyncActive = ECCOperationsService.isSharedSyncActive();
  const hasAuthoritativeState = ECCOperationsService.hasAuthoritativeServerState();
  const lastSyncedAt = ECCOperationsService.getLastSyncedAt();
  const actionPlanVersion = ECCOperationsService.getActionPlanVersion();

  const emptySyncState = {
    isSyncActive,
    hasAuthoritativeState,
    syncWarning,
    lastSyncedAt,
    actionPlanVersion,
    dataUnavailable: false,
  };

  if (!selectedFlight || !selectedIdentity) {
    return {
      selectedIdentity,
      selectedOperationalDateIso,
      selectedOperationalDateLabel,
      selectionRole: 'NONE',
      primaryRecords: [],
      sharedInboundSiblings: [],
      allDisplayedRecords: [],
      matchCount: 0,
      groupedInbound: null,
      syncState: emptySyncState,
    };
  }

  let plans: ActionPlanRecord[] = [];
  let connectionRecords: CentralConnectionRecord[] = [];
  try {
    plans = ECCOperationsService.getActionPlans();
    connectionRecords = ECCOperationsService.getConnectionRecords(allFlights);
  } catch {
    return {
      selectedIdentity,
      selectedOperationalDateIso,
      selectedOperationalDateLabel,
      selectionRole: 'NONE',
      primaryRecords: [],
      sharedInboundSiblings: [],
      allDisplayedRecords: [],
      matchCount: 0,
      groupedInbound: null,
      syncState: {
        ...emptySyncState,
        dataUnavailable: true,
      },
    };
  }

  const dataUnavailable = Boolean(
    syncWarning && !hasAuthoritativeState && plans.length === 0 && connectionRecords.length === 0
  );

  // Map ActionPlanRecord by id and composite fallback so we enrich without duplicating stores
  const planById = new Map<string, ActionPlanRecord>();
  for (const p of plans) {
    if (p && p.id) planById.set(p.id, p);
  }

  const findBackingPlan = (conn: CentralConnectionRecord): ActionPlanRecord | undefined => {
    for (const [pid, plan] of planById.entries()) {
      if (conn.id.endsWith(`-${pid}`)) return plan;
    }
    return plans.find(
      (p) =>
        normalizeFlightNumber(p.inboundFlight) === normalizeFlightNumber(conn.inboundFlight) &&
        normalizeFlightNumber(p.outboundFlight) === normalizeFlightNumber(conn.outboundFlight) &&
        (p.destination || '').toUpperCase() === (conn.destination || '').toUpperCase() &&
        (p.date || '') === (conn.date || '')
    );
  };

  const flagDir: 'A' | 'D' | null =
    selectedFlight.arrivalDepartureFlag === 'A' || selectedFlight.aviation === 'arrival'
      ? 'A'
      : selectedFlight.arrivalDepartureFlag === 'D' || selectedFlight.aviation === 'departure'
      ? 'D'
      : null;

  interface IntermediateEntry {
    conn: CentralConnectionRecord;
    plan?: ActionPlanRecord;
    inboundCanon: CanonicalFlightIdentity | null;
    outboundCanon: CanonicalFlightIdentity | null;
    inboundDate: { isoDate: string; dayStr: string; timeStr: string; formattedDate: string };
    outboundDate: { isoDate: string; dayStr: string; timeStr: string; formattedDate: string };
    matchesInbound: boolean;
    matchesOutbound: boolean;
  }

  const dedupedEntries: IntermediateEntry[] = [];
  const seenIds = new Set<string>();

  for (const conn of connectionRecords) {
    const stableKey = conn.id || `${conn.inboundFlight}|${conn.outboundFlight}|${conn.date}|${conn.destination}`;
    if (seenIds.has(stableKey)) continue;
    seenIds.add(stableKey);

    const plan = findBackingPlan(conn);
    const inboundCanon = resolveCanonicalFlightIdentity(conn.inboundFlight);
    const outboundCanon = resolveCanonicalFlightIdentity(conn.outboundFlight);

    const inboundDate = resolveActionPlanLegDate(
      plan?.sta || conn.inboundOperationalDate || conn.inboundTime || plan?.etaAta,
      conn.inboundDateDay || plan?.inboundDateDay,
      conn.date || plan?.date,
      selectedOperationalDateIso
    );
    const outboundDate = resolveActionPlanLegDate(
      plan?.std || conn.outboundOperationalDate || conn.outboundTime || plan?.etdCtd,
      conn.outboundDateDay || plan?.outboundDateDay,
      conn.date || plan?.date,
      selectedOperationalDateIso
    );

    const inboundFlightMatch = Boolean(
      inboundCanon && inboundCanon.normalizedFlight === selectedIdentity.normalizedFlight
    );
    const outboundFlightMatch = Boolean(
      outboundCanon && outboundCanon.normalizedFlight === selectedIdentity.normalizedFlight
    );

    const inboundDateMatch =
      !selectedOperationalDateIso || inboundDate.isoDate === selectedOperationalDateIso;
    const outboundDateMatch =
      !selectedOperationalDateIso || outboundDate.isoDate === selectedOperationalDateIso;

    const matchesInbound = (flagDir === null || flagDir === 'A') && inboundFlightMatch && inboundDateMatch;
    const matchesOutbound = (flagDir === null || flagDir === 'D') && outboundFlightMatch && outboundDateMatch;

    dedupedEntries.push({
      conn,
      plan,
      inboundCanon,
      outboundCanon,
      inboundDate,
      outboundDate,
      matchesInbound,
      matchesOutbound,
    });
  }

  const buildMatchedConnection = (
    entry: IntermediateEntry,
    matchType: 'INBOUND' | 'OUTBOUND',
    isPrimarySelection: boolean,
    isSharedInboundSibling: boolean
  ): MatchedActionPlanConnection => {
    const { conn, plan, inboundDate, outboundDate } = entry;

    const liveInbound = findLiveFlightForOperationalLeg(
      conn.inboundFlight,
      inboundDate.isoDate,
      'A',
      allFlights,
      nowMs
    );
    const liveOutbound = findLiveFlightForOperationalLeg(
      conn.outboundFlight,
      outboundDate.isoDate,
      'D',
      allFlights,
      nowMs
    );

    const inboundPresentation = resolveInboundTimingPresentation(
      {
        inboundFlight: conn.inboundFlight,
        inboundOrigin: conn.origin || plan?.origin,
        inboundSta: plan?.sta || conn.inboundTime,
        inboundEtaAta: plan?.etaAta || plan?.inboundEta,
        inboundBayGate: plan?.inboundBayGate,
        inboundStand: plan?.inboundStand,
        inboundGate: plan?.inboundGate,
        operationalDateIso: inboundDate.isoDate,
        operationalDateLabel: inboundDate.formattedDate,
        liveArrivalFlight: liveInbound,
      },
      nowMs
    );

    const outboundPresentation = resolveOutboundPresentation(
      {
        outboundFlight: conn.outboundFlight,
        destinationCode: conn.destination,
        destinationName: conn.destinationName || plan?.destinationName,
        outboundStd: plan?.std || conn.outboundTime,
        outboundEtdCtd: plan?.etdCtd || plan?.outboundEtd,
        outboundBayGate: plan?.outboundBayGate || conn.gate,
        outboundStand: conn.matchedDepartureStand || conn.stand || plan?.outboundStand,
        outboundGate: conn.matchedDepartureGate || conn.gate || plan?.outboundGate,
        operationalDateIso: outboundDate.isoDate,
        operationalDateLabel: outboundDate.formattedDate,
        liveDepartureFlight: liveOutbound,
        allFlights,
      },
      nowMs
    );

    const classF = conn.classF || 0;
    const classJ = conn.classJ || 0;
    const classW = conn.classW || 0;
    const classY = conn.classY || 0;
    const totalPax = conn.paxCount || classF + classJ + classW + classY;
    const lifecycleStatus: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED' =
      inboundPresentation.isArrived && outboundPresentation.isDeparted
        ? 'COMPLETED'
        : conn.lifecycleStatus || 'ACTIVE';

    const statusUpper = (conn.statusText || 'CONNECT').toUpperCase();
    const specialUpper = (conn.specialAssistance || plan?.specialAssistance || 'NONE').toUpperCase();
    const priorityLabel: 'URGENT' | 'HIGH' | 'STANDARD' =
      (plan?.rushPax || 0) > 0 ||
      statusUpper.includes('RUSH') ||
      statusUpper.includes('MISCONNECT') ||
      (typeof conn.connectionMinutes === 'number' && conn.connectionMinutes <= 60)
        ? 'URGENT'
        : conn.isEscortEligible || (specialUpper !== 'NONE' && specialUpper !== '')
        ? 'HIGH'
        : 'STANDARD';

    const ittDirection = conn.isIttEligible
      ? `${inboundPresentation.areaDisplay} to ${outboundPresentation.concourseDisplay}`
      : '';

    const validationIssues = Array.isArray(plan?.validationIssues)
      ? plan!.validationIssues.map((v) => sanitizeActionPlanDisplayText(v)).filter(Boolean)
      : [];

    return {
      id: conn.id,
      recordId: plan?.id || conn.id,
      sourceRecordId: plan?.sourceRecordId,
      actionPlanRecord: plan,
      connectionRecord: conn,
      matchType,
      isPrimarySelection,
      isSharedInboundSibling,
      inbound: inboundPresentation,
      outbound: outboundPresentation,
      connection: {
        connTime: conn.connTime || '—',
        connectionMinutes: conn.connectionMinutes,
        statusText: conn.statusText || 'CONNECT',
        priorityLabel,
        lifecycleStatus,
        totalPax,
        classF,
        classJ,
        classW,
        classY,
        bags: conn.bags || 0,
        rushPax: plan?.rushPax || 0,
        specialAssistance: sanitizeStaffAssignment(conn.specialAssistance || plan?.specialAssistance || 'NONE') || 'NONE',
        isIttEligible: Boolean(conn.isIttEligible),
        ittDirection,
        isEscortEligible: Boolean(conn.isEscortEligible),
        validationIssues,
        remarks: sanitizeActionPlanDisplayText(conn.remarks || plan?.remarks),
        followUpRemarks: sanitizeActionPlanDisplayText(plan?.followUpRemarks),
        staffAssigned: sanitizeStaffAssignment(plan?.staffAssigned) || '',
        updatedAtGst: conn.updatedAtGst || plan?.updatedAtGst || '',
        sourceLabel: plan?.source || 'ACTION_PLAN',
      },
    };
  };

  const primaryEntries = dedupedEntries.filter((e) => e.matchesInbound || e.matchesOutbound);
  const primaryIds = new Set(primaryEntries.map((e) => e.conn.id));

  const hasInboundMatch = primaryEntries.some((e) => e.matchesInbound);
  const hasOutboundMatch = primaryEntries.some((e) => e.matchesOutbound);
  const selectionRole: SelectionMatchRole =
    hasInboundMatch && hasOutboundMatch
      ? 'BOTH'
      : hasInboundMatch
      ? 'INBOUND'
      : hasOutboundMatch
      ? 'OUTBOUND'
      : 'NONE';

  const primaryRecords = primaryEntries.map((entry) =>
    buildMatchedConnection(entry, entry.matchesInbound ? 'INBOUND' : 'OUTBOUND', true, false)
  );

  // When an outbound flight is selected, include confirmed sibling connections sharing the same
  // canonical inbound flight + inbound operational date in the existing store.
  let sharedInboundSiblings: MatchedActionPlanConnection[] = [];
  if (selectionRole === 'OUTBOUND' && primaryEntries.length > 0) {
    const sharedInboundKeys = new Set(
      primaryEntries
        .filter((e) => e.inboundCanon)
        .map((e) => `${e.inboundCanon!.normalizedFlight}|${e.inboundDate.isoDate}`)
    );

    const siblingEntries = dedupedEntries.filter((entry) => {
      if (primaryIds.has(entry.conn.id) || !entry.inboundCanon) return false;
      const key = `${entry.inboundCanon.normalizedFlight}|${entry.inboundDate.isoDate}`;
      return sharedInboundKeys.has(key);
    });

    sharedInboundSiblings = siblingEntries.map((entry) =>
      buildMatchedConnection(entry, 'OUTBOUND', false, true)
    );
  }

  // Sort active before completed, then by outbound STD/ETD ascending
  const sortRecords = (items: MatchedActionPlanConnection[]) =>
    [...items].sort((a, b) => {
      if (a.connection.lifecycleStatus !== b.connection.lifecycleStatus) {
        return a.connection.lifecycleStatus === 'ACTIVE' ? -1 : 1;
      }
      return (a.outbound.stdDisplay || '').localeCompare(b.outbound.stdDisplay || '');
    });

  const sortedPrimary = sortRecords(primaryRecords);
  const sortedSiblings = sortRecords(sharedInboundSiblings);

  // Grouped inbound summary when inbound is selected with multiple connections
  const groupedInbound =
    (selectionRole === 'INBOUND' || selectionRole === 'BOTH') && sortedPrimary.length > 1
      ? sortedPrimary[0].inbound
      : null;

  return {
    selectedIdentity,
    selectedOperationalDateIso,
    selectedOperationalDateLabel,
    selectionRole,
    primaryRecords: sortedPrimary,
    sharedInboundSiblings: sortedSiblings,
    allDisplayedRecords: [...sortedPrimary, ...sortedSiblings],
    matchCount: sortedPrimary.length,
    groupedInbound,
    syncState: {
      ...emptySyncState,
      dataUnavailable,
    },
  };
}

export interface ActionPlanConnectionDetailResult {
  selectedConnection: MatchedActionPlanConnection | null;
  allInboundConnections: MatchedActionPlanConnection[];
  inboundFlightKey: string;
  operationalDateIso: string;
  operationalDateLabel: string;
  totalConnections: number;
  totalPassengers: number;
  urgentCount: number;
}

/**
 * Resolves the clicked Action Plan connection record PLUS every corresponding outbound
 * connection sharing the exact same canonical inbound flight identity and operational date.
 * Never duplicates records or invents missing telemetry.
 */
export function selectActionPlanConnectionDetail(
  selectedPlan: ActionPlanRecord | null,
  allFlights: DxbRawFlight[] = [],
  nowMs = Date.now()
): ActionPlanConnectionDetailResult {
  if (!selectedPlan) {
    return {
      selectedConnection: null,
      allInboundConnections: [],
      inboundFlightKey: '',
      operationalDateIso: '',
      operationalDateLabel: '',
      totalConnections: 0,
      totalPassengers: 0,
      urgentCount: 0,
    };
  }

  const selectedInboundCanon = resolveCanonicalFlightIdentity(selectedPlan.inboundFlight);
  const selectedOutboundCanon = resolveCanonicalFlightIdentity(selectedPlan.outboundFlight);
  const fallbackAnchor =
    (selectedPlan.date && /^\d{4}-\d{2}-\d{2}$/.test(selectedPlan.date.trim()) && selectedPlan.date.trim()) ||
    getCurrentDxbDateString();
  const selectedInboundDate = resolveActionPlanLegDate(
    selectedPlan.sta || selectedPlan.etaAta || selectedPlan.inboundEta,
    selectedPlan.inboundDateDay,
    selectedPlan.date,
    fallbackAnchor
  );
  const inboundFlightKey = selectedInboundCanon
    ? `${selectedInboundCanon.normalizedFlight}|${selectedInboundDate.isoDate}`
    : `${normalizeFlightNumber(selectedPlan.inboundFlight)}|${selectedInboundDate.isoDate}`;

  let plans: ActionPlanRecord[] = [];
  let connectionRecords: CentralConnectionRecord[] = [];
  try {
    plans = ECCOperationsService.getActionPlans();
    connectionRecords = ECCOperationsService.getConnectionRecords(allFlights);
  } catch {
    plans = [];
    connectionRecords = [];
  }

  const planById = new Map<string, ActionPlanRecord>();
  for (const p of plans) {
    if (p && p.id) planById.set(p.id, p);
  }
  if (selectedPlan.id && !planById.has(selectedPlan.id)) {
    planById.set(selectedPlan.id, selectedPlan);
  }

  const findBackingPlan = (conn: CentralConnectionRecord): ActionPlanRecord | undefined => {
    for (const [pid, plan] of planById.entries()) {
      if (conn.id.endsWith(`-${pid}`)) return plan;
    }
    return plans.find(
      (p) =>
        normalizeFlightNumber(p.inboundFlight) === normalizeFlightNumber(conn.inboundFlight) &&
        normalizeFlightNumber(p.outboundFlight) === normalizeFlightNumber(conn.outboundFlight) &&
        (p.destination || '').toUpperCase() === (conn.destination || '').toUpperCase() &&
        (p.date || '') === (conn.date || '')
    );
  };

  const buildMatchedFromPair = (
    conn: CentralConnectionRecord,
    plan?: ActionPlanRecord
  ): MatchedActionPlanConnection => {
    const inboundDate = resolveActionPlanLegDate(
      plan?.sta || conn.inboundOperationalDate || conn.inboundTime || plan?.etaAta,
      conn.inboundDateDay || plan?.inboundDateDay,
      conn.date || plan?.date,
      selectedInboundDate.isoDate
    );
    const outboundDate = resolveActionPlanLegDate(
      plan?.std || conn.outboundOperationalDate || conn.outboundTime || plan?.etdCtd,
      conn.outboundDateDay || plan?.outboundDateDay,
      conn.date || plan?.date,
      selectedInboundDate.isoDate
    );

    const liveInbound = findLiveFlightForOperationalLeg(
      conn.inboundFlight,
      inboundDate.isoDate,
      'A',
      allFlights,
      nowMs
    );
    const liveOutbound = findLiveFlightForOperationalLeg(
      conn.outboundFlight,
      outboundDate.isoDate,
      'D',
      allFlights,
      nowMs
    );

    const inboundPresentation = resolveInboundTimingPresentation(
      {
        inboundFlight: conn.inboundFlight,
        inboundOrigin: conn.origin || plan?.origin,
        inboundSta: plan?.sta || conn.inboundTime,
        inboundEtaAta: plan?.etaAta || plan?.inboundEta,
        inboundBayGate: plan?.inboundBayGate,
        inboundStand: plan?.inboundStand,
        inboundGate: plan?.inboundGate,
        operationalDateIso: inboundDate.isoDate,
        operationalDateLabel: inboundDate.formattedDate,
        liveArrivalFlight: liveInbound,
      },
      nowMs
    );

    const outboundPresentation = resolveOutboundPresentation(
      {
        outboundFlight: conn.outboundFlight,
        destinationCode: conn.destination,
        destinationName: conn.destinationName || plan?.destinationName,
        outboundStd: plan?.std || conn.outboundTime,
        outboundEtdCtd: plan?.etdCtd || plan?.outboundEtd,
        outboundBayGate: plan?.outboundBayGate || conn.gate,
        outboundStand: conn.matchedDepartureStand || conn.stand || plan?.outboundStand,
        outboundGate: conn.matchedDepartureGate || conn.gate || plan?.outboundGate,
        operationalDateIso: outboundDate.isoDate,
        operationalDateLabel: outboundDate.formattedDate,
        liveDepartureFlight: liveOutbound,
        allFlights,
      },
      nowMs
    );

    const classF = conn.classF || 0;
    const classJ = conn.classJ || 0;
    const classW = conn.classW || 0;
    const classY = conn.classY || 0;
    const totalPax = conn.paxCount || classF + classJ + classW + classY;
    const lifecycleStatus: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED' =
      inboundPresentation.isArrived && outboundPresentation.isDeparted
        ? 'COMPLETED'
        : conn.lifecycleStatus || 'ACTIVE';

    const statusUpper = (conn.statusText || 'CONNECT').toUpperCase();
    const specialUpper = (conn.specialAssistance || plan?.specialAssistance || 'NONE').toUpperCase();
    const priorityLabel: 'URGENT' | 'HIGH' | 'STANDARD' =
      (plan?.rushPax || 0) > 0 ||
      statusUpper.includes('RUSH') ||
      statusUpper.includes('MISCONNECT') ||
      (typeof conn.connectionMinutes === 'number' && conn.connectionMinutes <= 60)
        ? 'URGENT'
        : conn.isEscortEligible || (specialUpper !== 'NONE' && specialUpper !== '')
        ? 'HIGH'
        : 'STANDARD';

    const ittDirection = conn.isIttEligible
      ? `${inboundPresentation.areaDisplay} to ${outboundPresentation.concourseDisplay}`
      : '';

    const validationIssues = Array.isArray(plan?.validationIssues)
      ? plan!.validationIssues.map((v) => sanitizeActionPlanDisplayText(v)).filter(Boolean)
      : [];

    const isSelected =
      (Boolean(selectedPlan.id) &&
        (plan?.id === selectedPlan.id || conn.id.endsWith(`-${selectedPlan.id}`))) ||
      (Boolean(selectedOutboundCanon) &&
        resolveCanonicalFlightIdentity(conn.outboundFlight)?.normalizedFlight ===
          selectedOutboundCanon?.normalizedFlight &&
        (conn.destination || '').toUpperCase() === (selectedPlan.destination || '').toUpperCase() &&
        outboundDate.isoDate ===
          resolveActionPlanLegDate(
            selectedPlan.std || selectedPlan.etdCtd,
            selectedPlan.outboundDateDay,
            selectedPlan.date,
            selectedInboundDate.isoDate
          ).isoDate);

    return {
      id: conn.id,
      recordId: plan?.id || conn.id,
      sourceRecordId: plan?.sourceRecordId,
      actionPlanRecord: plan,
      connectionRecord: conn,
      matchType: 'INBOUND',
      isPrimarySelection: isSelected,
      isSharedInboundSibling: !isSelected,
      inbound: inboundPresentation,
      outbound: outboundPresentation,
      connection: {
        connTime: conn.connTime || '—',
        connectionMinutes: conn.connectionMinutes,
        statusText: conn.statusText || 'CONNECT',
        priorityLabel,
        lifecycleStatus,
        totalPax,
        classF,
        classJ,
        classW,
        classY,
        bags: conn.bags || 0,
        rushPax: plan?.rushPax || 0,
        specialAssistance:
          sanitizeStaffAssignment(conn.specialAssistance || plan?.specialAssistance || 'NONE') || 'NONE',
        isIttEligible: Boolean(conn.isIttEligible),
        ittDirection,
        isEscortEligible: Boolean(conn.isEscortEligible),
        validationIssues,
        remarks: sanitizeActionPlanDisplayText(conn.remarks || plan?.remarks),
        followUpRemarks: sanitizeActionPlanDisplayText(plan?.followUpRemarks),
        staffAssigned: sanitizeStaffAssignment(plan?.staffAssigned) || '',
        updatedAtGst: conn.updatedAtGst || plan?.updatedAtGst || '',
        sourceLabel: plan?.source || 'ACTION_PLAN',
      },
    };
  };

  const seenKeys = new Set<string>();
  const matchedConnections: MatchedActionPlanConnection[] = [];

  for (const conn of connectionRecords) {
    const plan = findBackingPlan(conn);
    const inCanon = resolveCanonicalFlightIdentity(conn.inboundFlight);
    const inDate = resolveActionPlanLegDate(
      plan?.sta || conn.inboundOperationalDate || conn.inboundTime || plan?.etaAta,
      conn.inboundDateDay || plan?.inboundDateDay,
      conn.date || plan?.date,
      selectedInboundDate.isoDate
    );

    const sameInboundFlight = selectedInboundCanon && inCanon
      ? inCanon.normalizedFlight === selectedInboundCanon.normalizedFlight
      : normalizeFlightNumber(conn.inboundFlight) === normalizeFlightNumber(selectedPlan.inboundFlight);
    if (!sameInboundFlight || inDate.isoDate !== selectedInboundDate.isoDate) {
      continue;
    }

    const outCanon = resolveCanonicalFlightIdentity(conn.outboundFlight);
    const outDate = resolveActionPlanLegDate(
      plan?.std || conn.outboundOperationalDate || conn.outboundTime || plan?.etdCtd,
      conn.outboundDateDay || plan?.outboundDateDay,
      conn.date || plan?.date,
      selectedInboundDate.isoDate
    );
    const dedupeKey = `${inCanon?.normalizedFlight || normalizeFlightNumber(conn.inboundFlight)}|${inDate.isoDate}|${outCanon?.normalizedFlight || normalizeFlightNumber(conn.outboundFlight)}|${outDate.isoDate}|${(conn.destination || '').toUpperCase()}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    matchedConnections.push(buildMatchedFromPair(conn, plan));
  }

  // Fallback if the clicked record isn't yet present in connectionRecords
  const hasSelectedInList = matchedConnections.some(
    (rec) => rec.isPrimarySelection || rec.recordId === selectedPlan.id
  );
  if (!hasSelectedInList) {
    const fallbackConn: CentralConnectionRecord = {
      id: `conn-${selectedPlan.id}`,
      inboundFlight: normalizeFlightNumber(selectedPlan.inboundFlight),
      inboundTime: selectedPlan.sta || selectedPlan.etaAta,
      outboundFlight: normalizeFlightNumber(selectedPlan.outboundFlight),
      outboundTime: selectedPlan.std || selectedPlan.etdCtd,
      origin: selectedPlan.origin || '',
      destination: selectedPlan.destination || '',
      destinationName: selectedPlan.destinationName,
      paxCount: selectedPlan.paxCount || 0,
      classF: selectedPlan.classF || 0,
      classJ: selectedPlan.classJ || 0,
      classW: selectedPlan.classW || 0,
      classY: selectedPlan.classY || 0,
      bags: selectedPlan.bags || 0,
      stand: selectedPlan.outboundStand || '',
      gate: selectedPlan.outboundGate || selectedPlan.outboundBayGate || '',
      connTime: selectedPlan.connTime || '—',
      connectionMinutes: selectedPlan.connectionMinutes,
      statusText: selectedPlan.statusText || 'CONNECT',
      specialAssistance: selectedPlan.specialAssistance || 'NONE',
      isIttEligible: Boolean(selectedPlan.isIttEligible),
      isEscortEligible: Boolean(selectedPlan.isEscortEligible),
      remarks: selectedPlan.remarks || '',
      date: selectedInboundDate.isoDate,
      inboundOperationalDate: selectedInboundDate.isoDate,
      inboundDateDay: selectedPlan.inboundDateDay || selectedInboundDate.dayStr,
      outboundDateDay: selectedPlan.outboundDateDay,
      updatedAtGst: selectedPlan.updatedAtGst || '',
    };
    const built = buildMatchedFromPair(fallbackConn, selectedPlan);
    built.isPrimarySelection = true;
    built.isSharedInboundSibling = false;
    matchedConnections.push(built);
  }

  matchedConnections.sort((a, b) => {
    if (a.connection.lifecycleStatus !== b.connection.lifecycleStatus) {
      return a.connection.lifecycleStatus === 'ACTIVE' ? -1 : 1;
    }
    return (a.outbound.stdDisplay || '').localeCompare(b.outbound.stdDisplay || '');
  });

  const selectedConnection =
    matchedConnections.find((r) => r.recordId === selectedPlan.id) ||
    matchedConnections.find((r) => r.isPrimarySelection) ||
    matchedConnections[0] ||
    null;

  const totalPassengers = matchedConnections.reduce(
    (sum, item) => sum + (item.connection.totalPax || 0),
    0
  );
  const urgentCount = matchedConnections.filter(
    (item) => item.connection.priorityLabel === 'URGENT'
  ).length;

  return {
    selectedConnection,
    allInboundConnections: matchedConnections,
    inboundFlightKey,
    operationalDateIso: selectedInboundDate.isoDate,
    operationalDateLabel: selectedInboundDate.formattedDate,
    totalConnections: matchedConnections.length,
    totalPassengers,
    urgentCount,
  };
}

/**
 * Builds a Paging Placard SavedArrangement from one or more matched Action Plan records
 * preserving exact carrier codes, resolved routing, and assigned gates without PII.
 */
export function buildPlacardArrangementFromActionPlan(
  records: MatchedActionPlanConnection[]
): SavedArrangement | null {
  if (!Array.isArray(records) || records.length === 0) return null;
  const first = records[0];
  const inboundDisplay = first.inbound.inboundFlight || first.inbound.displayFlight.replace(/\s+/g, '');

  const flights = records.map((rec) => {
    const outCanon = resolveCanonicalFlightIdentity(rec.outbound.outboundFlight);
    const airlineCode = outCanon?.airlineCode || 'EK';
    const flightNumber = outCanon
      ? `${outCanon.digitsNoLeadingZeros}${outCanon.suffix}`
      : rec.outbound.outboundFlight.replace(/^[A-Z]+\s*/i, '');

    const paxTokens: string[] = [];
    if (rec.connection.classF > 0) paxTokens.push(`F${rec.connection.classF}`);
    if (rec.connection.classJ > 0) paxTokens.push(`J${rec.connection.classJ}`);
    if (rec.connection.classW > 0) paxTokens.push(`W${rec.connection.classW}`);
    if (rec.connection.classY > 0) paxTokens.push(`Y${rec.connection.classY}`);
    const paxInfo = paxTokens.length > 0 ? paxTokens.join(' ') : `${rec.connection.totalPax} PAX`;

    return {
      airlineCode,
      flightNumber,
      destinationCode: rec.outbound.routingAvailable
        ? rec.outbound.routingCode
        : rec.connectionRecord.destination || '____',
      fullDestination: rec.outbound.routingAvailable
        ? rec.outbound.fullDestinationDisplay
        : rec.connectionRecord.destinationName || rec.connectionRecord.destination || 'Destination Not Available',
      gate: rec.outbound.gateAssigned ? rec.outbound.gateDisplay : '',
      passengerInfo: paxInfo,
      remarks: rec.connection.remarks || '',
    };
  });

  return {
    id: `ap-arr-${inboundDisplay}-${Date.now()}`,
    name: `I/B ${inboundDisplay} (${records.length} Connection${records.length === 1 ? '' : 's'})`,
    inboundFlight: inboundDisplay,
    placardType: 'CONNECTIONS',
    remarks:
      first.inbound.originCode && first.inbound.originCode !== '—'
        ? `ARR FROM ${first.inbound.originCode}`
        : '',
    flights,
    updatedAt: Date.now(),
  };
}

/**
 * Formats a clean, PII-free plain-text operational / Teams connection message
 * reusing IttTeamsMessageFormatter when multiple segments share an inbound, or a crisp single-connection summary.
 */
export function buildConnectionTeamsMessage(
  record: MatchedActionPlanConnection
): string {
  const cabinParts: string[] = [];
  if (record.connection.classF > 0) cabinParts.push(`F${record.connection.classF}`);
  if (record.connection.classJ > 0) cabinParts.push(`J${record.connection.classJ}`);
  if (record.connection.classW > 0) cabinParts.push(`W${record.connection.classW}`);
  if (record.connection.classY > 0) cabinParts.push(`Y${record.connection.classY}`);

  if (record.connection.isIttEligible) {
    const depTime =
      record.outbound.etdDisplay !== '—' ? record.outbound.etdDisplay : record.outbound.stdDisplay;
    const summary = IttTeamsMessageFormatter.formatTeamsMessage({
      inboundFlight: record.inbound.displayFlight,
      busNumber: '___',
      releasedTime: new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Dubai',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date()),
      areaTitle: record.outbound.concourseDisplay || 'DXB',
      records: [
        {
          recordId: record.id,
          sourceRowStart: 1,
          sourceRowEnd: 1,
          inboundFlight: record.inbound.inboundFlight,
          outboundFlight: record.outbound.outboundFlight,
          destination: record.outbound.routingAvailable
            ? record.outbound.routingCode
            : record.connectionRecord.destination,
          departureToken: depTime,
          departureTime: depTime,
          gate: record.outbound.gateDisplay,
          gateArea: record.outbound.concourseDisplay.includes('A')
            ? 'A'
            : record.outbound.concourseDisplay.includes('B')
            ? 'B'
            : record.outbound.concourseDisplay.includes('C')
            ? 'C'
            : 'OTHER',
          serviceCode: record.connection.statusText,
          firstClass: record.connection.classF,
          businessClass: record.connection.classJ,
          classCAlias: 0,
          premiumEconomy: record.connection.classW,
          economyClass: record.connection.classY,
          infantCount: 0,
          childCount: 0,
          seatedPassengerTotal: record.connection.totalPax,
          totalPassengerCount: record.connection.totalPax,
          baggageCount: record.connection.bags,
          status: record.connection.statusText,
          remarks: record.connection.remarks || '',
          isValid: true,
          isIncompleteGate: !record.outbound.gateAssigned,
          validationErrors: [],
          rawLines: [],
        },
      ],
    });
    return summary.teamsMessage;
  }

  const lines = [
    `ACTION PLAN CONNECTION (${record.inbound.operationalDateLabel})`,
    `INBOUND: ${record.inbound.displayFlight} (${record.inbound.originCode}) | ${record.inbound.primaryHeadline} | ${record.inbound.countdownLabel}`,
    `OUTBOUND: ${record.outbound.displayFlight} -> ${record.outbound.routingCode} (${record.outbound.fullDestinationDisplay}) | Gate ${record.outbound.gateDisplay} | ${record.outbound.primaryHeadline} | ${record.outbound.countdownLabel}`,
    `PAX: ${record.connection.totalPax} (${cabinParts.join(' ') || 'Total'}) | BAGS: ${record.connection.bags} | CONN TIME: ${record.connection.connTime} | STATUS: ${record.connection.statusText}`,
  ];
  if (record.connection.remarks) {
    lines.push(`REMARKS: ${record.connection.remarks}`);
  }
  return lines.join('\n');
}
