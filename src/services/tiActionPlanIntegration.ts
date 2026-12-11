/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ActionPlanRecord,
  TIActionPlanStatus,
  TIBatchPreviewSummary,
  TIDataConnection,
  TIDataRecordOverride,
  TIFieldDiff,
  TIMatchEvaluation,
  TIRecordValidationBadge,
} from '../types/eccOperations';
import { FlightNormalizationLookupService } from './FlightNormalizationLookupService';

export const VALID_ACTION_PLAN_STATUSES: TIActionPlanStatus[] = [
  'CONNECT',
  'MISCONNECT',
  'RUSH',
  'RUSH CON',
  'REINSTATE',
  'TBA',
];

const SAFE_OPERATIONAL_TOKENS = [
  'HEAVY LOAD',
  'RUSH CON',
  'ITT',
  'WCHR',
  'WCHS',
  'WCHC',
  'VIP',
  'CIP',
  'UM',
  'MAAS',
  'MEDA',
  'MEDICAL',
  'ESCORT',
  'BLND',
  'DEAF',
  'DPNA',
  'RUSH',
  'TIGHT CONNECT',
  'GATE TRANSFER',
  'BUS TRANSFER',
  'LATE INBOUND',
  'SHORT CONNECTION',
  'PRIORITY BAG',
];

const NON_DESTINATION_3_LETTER = new Set([
  'PAX',
  'ITT',
  'VIP',
  'CIP',
  'TBA',
  'TBC',
  'STA',
  'ETA',
  'ATA',
  'STD',
  'ETD',
  'ATD',
  'PNR',
  'TKT',
  'PPT',
  'DOC',
  'TEL',
  'MOB',
  'FAX',
  'STS',
  'CON',
  'BAG',
  'BGS',
  'NON',
  'NOT',
  'OUT',
  'INF',
  'CHD',
]);

export function formatTIActionPlanGstTimestamp(date: Date = new Date()): string {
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

export function normalizeFlightCode(raw?: string): string {
  if (!raw) return '';
  const res = FlightNormalizationLookupService.normalizeAndValidateFlight(raw, { defaultAirline: 'EK', allowBareDigits: true });
  return res.isValid ? res.canonicalFlightKey : raw.trim().toUpperCase();
}

export function isValidFlightDesignator(raw?: string): boolean {
  const norm = normalizeFlightCode(raw);
  return /^[A-Z0-9]{2,3}\d{4}[A-Z]?$/.test(norm);
}

export function buildDuplicateKey(
  inbound: string,
  outbound: string,
  date: string,
  destination: string
): string {
  const normIn = normalizeFlightCode(inbound);
  const normOut = normalizeFlightCode(outbound);
  const normDate = (date || '').trim();
  const normDest = (destination || '').trim().toUpperCase();
  return `${normIn}|${normOut}|${normDate}|${normDest}`;
}

export function parseTiBayGate(bayGate?: string): { stand?: string; gate?: string } {
  if (!bayGate) return {};
  const clean = bayGate.trim().toUpperCase();
  if (clean.includes('/')) {
    const parts = clean.split('/').map((s) => s.trim());
    return { stand: parts[0] || undefined, gate: parts[1] || undefined };
  }
  return { gate: clean };
}

export function parseTiConnTimeMinutes(connTime?: string): number | undefined {
  if (!connTime) return undefined;
  const clean = connTime.trim();
  const m = clean.match(/^(\d{1,2}):(\d{2})$/);
  if (m) {
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  }
  const num = parseInt(clean, 10);
  return Number.isNaN(num) ? undefined : num;
}

export function isAlphaGateCode(gate?: string): boolean {
  if (!gate) return false;
  const clean = gate.trim().toUpperCase().replace(/\s+/g, '');
  return clean.startsWith('A') || clean.startsWith('GATEA');
}

export function isEchoGateOrStandCode(gate?: string, stand?: string): boolean {
  const cleanGate = (gate || '').trim().toUpperCase().replace(/\s+/g, '');
  const cleanStand = (stand || '').trim().toUpperCase().replace(/\s+/g, '');
  return cleanGate.startsWith('E') || cleanGate.startsWith('GATEE') || cleanStand.startsWith('E');
}

export function isValidDxbGateCode(gate?: string): boolean {
  if (!gate) return false;
  const clean = gate.trim().toUpperCase().replace(/\s+/g, '');
  if (/^(GATE\s*)?[A-D][0-9]{1,2}[A-Z]?$/.test(clean)) return true;
  if (/^(GATE\s*)?[EFG][0-9]{1,2}[A-Z]?$/.test(clean)) return true;
  if (/^STAND\s*[A-Z0-9]+$/i.test(clean)) return true;
  return false;
}

/**
 * Checks whether a string contains PII / sensitive telex elements that must never leak
 * into Action Plan fields, error banners, previews, or audit logs.
 */
export function containsSensitivePii(text?: string): boolean {
  if (!text) return false;
  const upper = text.toUpperCase();
  // Phone numbers (7+ digits or +country code)
  if (/(?:\+\d{1,3}[\s\-]?)?(?:\(?\d{2,4}\)?[\s\-]?){2,}\d{3,}/.test(text)) return true;
  if (/\b(?:TEL|PHONE|MOB|MOBILE|CTC|CONTACT)\s*[:=\-]?\s*[+\d]/i.test(text)) return true;
  // Explicit passenger names / titles
  if (/\b(?:PAX\s*NAME|PASSENGER\s*NAME|NAME)\s*[:=\-]/i.test(upper)) return true;
  if (/\b[A-Z]{2,20}\/[A-Z]{2,20}(?:\s+(?:MR|MRS|MS|MISS|MSTR))?\b/.test(upper)) return true;
  if (/\b(?:MR|MRS|MS|MISS|MSTR)\s+[A-Z]{2,20}\b/.test(upper)) return true;
  // PNRs
  if (/\b(?:PNR|RLOC|REC\s*LOC|RECORD\s*LOCATOR|BOOKING\s*REF)\s*[:=\-#]?\s*[A-Z0-9]{5,8}\b/i.test(upper)) {
    return true;
  }
  // Tickets (13 digits or 176-... or TKT/ETKT)
  if (/\b(?:TKT|ETKT|TICKET(?:\s*NO)?)\s*[:=\-#]?\s*[\d\-]{8,16}\b/i.test(upper)) return true;
  if (/\b176[\-\s]?\d{10}\b/.test(upper)) return true;
  // Passports
  if (/\b(?:PPT|PASSPORT(?:\s*NO)?|DOC\s*NO)\s*[:=\-#]?\s*[A-Z0-9]{5,15}\b/i.test(upper)) return true;
  // Emails
  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(text)) return true;
  return false;
}

/**
 * Sanitizes operational notes/remarks: removes passenger names, phones, PNRs, tickets,
 * passports, emails, and raw telex commands, retaining only safe operational indicators.
 */
export function sanitizeOperationalNote(raw?: string): string {
  if (!raw || !raw.trim()) return '';
  let text = raw.toUpperCase();

  // Remove labeled sensitive fields completely
  text = text
    .replace(/\b(?:PAX\s*NAME|PASSENGER\s*NAME|NAME)\s*[:=\-]?\s*[A-Z0-9\/\s]{2,40}?(?=(?:\s+(?:PNR|RLOC|TKT|ETKT|PPT|PASSPORT|TEL|PHONE|MOB|REMARKS?|RMK|NOTE|STATUS|CONN|STAFF|$)|[,;|/]|$))/gi, ' ')
    .replace(/\b[A-Z]{2,20}\/[A-Z]{2,20}(?:\s+(?:MR|MRS|MS|MISS|MSTR|CHD|INF))?\b/g, ' ')
    .replace(/\b(?:MR|MRS|MS|MISS|MSTR)\s+[A-Z]{2,20}(?:\s+[A-Z]{1,20})?\b/g, ' ')
    .replace(/\b(?:TEL|PHONE|MOB|MOBILE|CTC|CONTACT)\s*[:=\-]?\s*[+\d()\s\-]{5,20}/gi, ' ')
    .replace(/(?:\+\d{1,3}[\s\-]?)?(?:\(?\d{2,4}\)?[\s\-]?){2,}\d{3,}/g, ' ')
    .replace(/\b(?:PNR|RLOC|REC\s*LOC|RECORD\s*LOCATOR|BOOKING\s*REF)\s*[:=\-#]?\s*[A-Z0-9]{5,8}\b/gi, ' ')
    .replace(/\b(?:TKT|ETKT|TICKET(?:\s*NO)?)\s*[:=\-#]?\s*[\d\-]{6,18}\b/gi, ' ')
    .replace(/\b176[\-\s]?\d{10}\b/g, ' ')
    .replace(/\b\d{10,15}\b/g, ' ')
    .replace(/\b(?:PPT|PASSPORT(?:\s*NO)?|DOC\s*NO)\s*[:=\-#]?\s*[A-Z0-9]{4,15}\b/gi, ' ')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, ' ');

  // Extract recognized safe operational tokens first
  const matchedTokens: string[] = [];
  for (const token of SAFE_OPERATIONAL_TOKENS) {
    if (text.includes(token)) {
      if (!matchedTokens.some((m) => m.includes(token))) {
        matchedTokens.push(token);
      }
    }
  }

  // Also preserve explicit RMK:/REMARKS:/NOTE: content after PII scrubbing if short & safe
  const rmkMatch = text.match(/\b(?:RMKS?|REMARKS?|FOLLOWUP|FOLLOW-UP|ACTIONED|NOTE)\s*[:=\-]\s*([A-Z0-9\s\-]{2,48})/);
  if (rmkMatch && rmkMatch[1]) {
    const cleanedRmk = rmkMatch[1].replace(/\s+/g, ' ').trim();
    if (cleanedRmk && !containsSensitivePii(cleanedRmk) && !matchedTokens.includes(cleanedRmk)) {
      matchedTokens.push(cleanedRmk);
    }
  }

  return matchedTokens.join(' · ').trim();
}

export function sanitizeStaffAssignment(raw?: string): string {
  if (!raw || !raw.trim()) return '';
  let clean = raw
    .trim()
    .toUpperCase()
    .replace(/\b(?:TEL|PHONE|MOB|CONTACT)\s*[:=\-]?\s*[+\d()\s\-]{5,20}/gi, '')
    .replace(/(?:\+\d{1,3}[\s\-]?)?(?:\(?\d{2,4}\)?[\s\-]?){2,}\d{3,}/g, '')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean || containsSensitivePii(clean)) return '';
  return clean.slice(0, 40);
}

/**
 * Sanitizes error messages so raw telex or PII can never appear.
 */
export function sanitizeErrorMessage(err: unknown, fallback = 'Action Plan update failed. Retry.'): string {
  const msg = err instanceof Error ? err.message : String(err || '');
  if (!msg || containsSensitivePii(msg) || /\b(?:TI|CONN|IGNORE)\s+[A-Z0-9]{2,3}\d+\//i.test(msg)) {
    return fallback;
  }
  return msg.slice(0, 120);
}

/**
 * Maps TI/Telex status keywords onto existing Action Plan statuses without creating new ones.
 */
export function normalizeActionPlanStatus(
  rawStatus?: string,
  hasExplicitStatusToken: boolean = false
): {
  status?: TIActionPlanStatus;
  reviewRequired: boolean;
  rawToken?: string;
} {
  const clean = (rawStatus || '').trim().toUpperCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  if (!clean) {
    if (hasExplicitStatusToken) {
      return { reviewRequired: true, rawToken: 'UNSPECIFIED' };
    }
    return { status: 'CONNECT', reviewRequired: false };
  }

  if (['CONNECT', 'CONN', 'CONNECTED', 'TRANSFER', 'TRANSFERRING', 'OK'].includes(clean)) {
    return { status: 'CONNECT', reviewRequired: false, rawToken: clean };
  }
  if (['MISCONNECT', 'MISCON', 'MISSED', 'MIS'].includes(clean)) {
    return { status: 'MISCONNECT', reviewRequired: false, rawToken: clean };
  }
  if (['RUSH CON', 'RUSHCON', 'RUSH CONNECTION', 'RUSH CONNECT'].includes(clean)) {
    return { status: 'RUSH CON', reviewRequired: false, rawToken: clean };
  }
  if (['RUSH', 'TIGHT', 'PRIORITY'].includes(clean)) {
    return { status: 'RUSH', reviewRequired: false, rawToken: clean };
  }
  if (['REINSTATE', 'REINSTATED', 'REBOOK', 'REBOOKED'].includes(clean)) {
    return { status: 'REINSTATE', reviewRequired: false, rawToken: clean };
  }
  if (['TBA', 'TBC', 'PENDING'].includes(clean)) {
    return { status: 'TBA', reviewRequired: false, rawToken: clean };
  }

  return {
    status: undefined,
    reviewRequired: true,
    rawToken: clean,
  };
}

function stableHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36).toUpperCase();
}

export function computeDeterministicTIRecordId(params: {
  sourceType: 'TI' | 'Telex';
  sequence: number;
  inboundFlight?: string;
  outboundFlight?: string;
  destination?: string;
  operationalDate?: string;
  normalizedSignature: string;
}): string {
  const inPart = normalizeFlightCode(params.inboundFlight) || 'NOIB';
  const outPart = normalizeFlightCode(params.outboundFlight) || 'NOOB';
  const destPart = (params.destination || 'NODEST').trim().toUpperCase();
  const datePart = (params.operationalDate || 'NODATE').replace(/[^0-9A-Z]/gi, '');
  const sigHash = stableHash(params.normalizedSignature);
  return `${params.sourceType.toUpperCase()}-${params.sequence}-${inPart}-${outPart}-${destPart}-${datePart}-${sigHash}`;
}

export function extractMonthDateIso(dayMonthStr?: string, fallbackIso?: string): string {
  const fallback = fallbackIso || new Date().toISOString().split('T')[0];
  if (!dayMonthStr) return fallback;
  const isoMatch = dayMonthStr.match(/(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];

  const dmMatch = dayMonthStr.toUpperCase().match(/^(\d{1,2})\s*([A-Z]{3})$/);
  if (dmMatch) {
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const mIdx = months.indexOf(dmMatch[2]);
    if (mIdx >= 0) {
      const year = fallback.slice(0, 4) || '2026';
      return `${year}-${String(mIdx + 1).padStart(2, '0')}-${dmMatch[1].padStart(2, '0')}`;
    }
  }
  return fallback;
}

export interface TIHeaderContext {
  inboundFlight: string;
  inboundFlightDetected: boolean;
  origin: string;
  date: string;
  sta?: string;
  etaAta?: string;
  inboundBayGate?: string;
  sourceType: 'TI' | 'Telex';
}

export function parseTIHeaderContext(lines: string[]): TIHeaderContext {
  let inboundFlight = '';
  let inboundFlightDetected = false;
  let origin = '';
  let date = new Date().toISOString().split('T')[0];
  let sta = '';
  let etaAta = '';
  let inboundBayGate = '';
  let sourceType: 'TI' | 'Telex' = 'TI';

  for (const line of lines) {
    const upper = line.toUpperCase().trim();
    if (
      upper.startsWith('QD ') ||
      upper.startsWith('QU ') ||
      upper.startsWith('PTM') ||
      upper.startsWith('BTM') ||
      upper.includes('TELEX') ||
      /^\.[A-Z]{4,8}/.test(upper)
    ) {
      sourceType = 'Telex';
    }

    const inMatch = upper.match(
      /^(?:TI\s+|TELEX\s+|INBOUND\s*:?\s*)([A-Z]{2,3}\s*\d{1,4}[A-Z]?|[A-Z]\d\s*\d{1,4}[A-Z]?|\d[A-Z]\s*\d{1,4}[A-Z]?)(?:\/(\d{2}[A-Z]{3}|\d{4}-\d{2}-\d{2}))?(?:\s+([A-Z]{3}))?(?:\s+([A-Z]{3}))?/
    );

    if (inMatch && !inboundFlightDetected) {
      const candidate = normalizeFlightCode(inMatch[1]);
      if (isValidFlightDesignator(candidate)) {
        inboundFlight = candidate;
        inboundFlightDetected = true;
      }
      if (inMatch[2]) {
        date = extractMonthDateIso(inMatch[2], date);
      }
      if (inMatch[3] && inMatch[4]) {
        origin = inMatch[4] === 'DXB' ? inMatch[3] : inMatch[4];
      } else if (inMatch[3] && inMatch[3] !== 'DXB' && !NON_DESTINATION_3_LETTER.has(inMatch[3])) {
        origin = inMatch[3];
      }

      const staMatch = upper.match(/\bSTA\s*[:=\s]?\s*(\d{1,2}:\d{2}(?:\/\d{1,2})?)/);
      if (staMatch) sta = staMatch[1];

      const etaMatch = upper.match(/\b(?:ETA\/ATA|ETA|ATA)\s*[:=\s]?\s*(\d{1,2}:\d{2}(?:\/\d{1,2})?)/);
      if (etaMatch) etaAta = etaMatch[1];

      const bayMatch = upper.match(/\b(?:INBAY|IBAY|BAY|INBOUND\s*GATE)\s*[:=\s]?\s*([A-Z0-9]{1,5}\/[A-Z0-9]{1,5}|[A-Z]\d{1,2}[A-Z]?)/);
      if (bayMatch) inboundBayGate = bayMatch[1];
    }
  }

  return {
    inboundFlight,
    inboundFlightDetected,
    origin,
    date,
    sta: sta || undefined,
    etaAta: etaAta || undefined,
    inboundBayGate: inboundBayGate || undefined,
    sourceType,
  };
}

/**
 * Evaluates a parsed TI/Telex record for Action Plan eligibility using strict validation rules.
 */
export function evaluateTIRecordEligibility(
  record: TIDataConnection,
  override?: TIDataRecordOverride
): {
  eligible: boolean;
  eligibilityStatus: 'ELIGIBLE' | 'REQUIRES_REVIEW' | 'INVALID' | 'IGNORED';
  issues: string[];
  resolvedDestination: string;
  resolvedStatus?: TIActionPlanStatus;
  reviewReason?: string;
  sanitizedWarning?: string;
} {
  if (record.eligibilityStatus === 'IGNORED') {
    return {
      eligible: false,
      eligibilityStatus: 'IGNORED',
      issues: record.eligibilityIssues || ['Non-operational or ignored record'],
      resolvedDestination: record.destination || '',
      sanitizedWarning: record.sanitizedWarning,
    };
  }

  const issues: string[] = [];
  const normIn = normalizeFlightCode(record.inboundFlight || '');
  const normOut = normalizeFlightCode(record.outboundFlight || '');
  const resolvedDestination = (override?.destination ?? record.destination ?? '').trim().toUpperCase();

  if (!normIn || !isValidFlightDesignator(normIn)) {
    issues.push('Inbound flight not detected');
  }

  if (!normOut || !isValidFlightDesignator(normOut)) {
    issues.push('Outbound flight not detected');
  }

  const validDest = /^[A-Z]{3}$/.test(resolvedDestination) && !NON_DESTINATION_3_LETTER.has(resolvedDestination);

  if (issues.length > 0) {
    const labelFlight = normOut || normIn || 'Record';
    const warningMsg =
      issues.includes('Outbound flight not detected') && normIn
        ? `${normIn} outbound record not added: Outbound flight not detected`
        : `${labelFlight} record not added: ${issues[0]}`;
    return {
      eligible: false,
      eligibilityStatus: 'INVALID',
      issues,
      resolvedDestination: validDest ? resolvedDestination : '',
      sanitizedWarning: warningMsg,
    };
  }

  // Status check
  let resolvedStatus = override?.statusText || record.mappedStatusText;
  let statusNeedsReview = Boolean(record.statusReviewRequired && !override?.statusText);

  if (override?.statusText) {
    const normOverride = normalizeActionPlanStatus(override.statusText, true);
    if (normOverride.status) {
      resolvedStatus = normOverride.status;
      statusNeedsReview = false;
    }
  }

  if (!validDest) {
    return {
      eligible: false,
      eligibilityStatus: 'REQUIRES_REVIEW',
      issues: ['Destination not available'],
      resolvedDestination: '',
      resolvedStatus,
      reviewReason: 'Destination not available',
      sanitizedWarning: `${normOut} record requires review: Destination not available`,
    };
  }

  if (statusNeedsReview || !resolvedStatus) {
    return {
      eligible: false,
      eligibilityStatus: 'REQUIRES_REVIEW',
      issues: ['Status Review Required'],
      resolvedDestination,
      reviewReason: 'Status Review Required',
      sanitizedWarning: `${normOut} (${resolvedDestination}): Status Review Required`,
    };
  }

  if (record.isActionable === false) {
    return {
      eligible: false,
      eligibilityStatus: 'INVALID',
      issues: ['Non-actionable transfer record'],
      resolvedDestination,
      resolvedStatus,
      sanitizedWarning: `${normOut} not added: Non-actionable record`,
    };
  }

  return {
    eligible: true,
    eligibilityStatus: 'ELIGIBLE',
    issues: [],
    resolvedDestination,
    resolvedStatus,
  };
}

/**
 * Compares an existing Action Plan record against incoming TI/Telex fields.
 * Only non-blank incoming fields that differ from existing values produce diffs.
 */
export function computeActionPlanFieldDiffs(
  existing: ActionPlanRecord,
  incoming: TIDataConnection,
  override?: TIDataRecordOverride
): TIFieldDiff[] {
  const diffs: TIFieldDiff[] = [];

  const compareStr = (
    fieldKey: string,
    label: string,
    oldVal?: string,
    newVal?: string,
    isProtectedField = false
  ) => {
    const cleanNew = (newVal || '').trim();
    if (!cleanNew) return; // Blank source values never overwrite or diff
    const cleanOld = (oldVal || '').trim();
    if (cleanOld.toUpperCase() !== cleanNew.toUpperCase()) {
      diffs.push({
        fieldKey,
        label,
        oldValue: cleanOld || '—',
        newValue: cleanNew,
        isProtectedField,
      });
    }
  };

  const compareNum = (fieldKey: string, label: string, oldVal: number | undefined, newVal: number | undefined) => {
    if (newVal === undefined || Number.isNaN(newVal)) return;
    const prev = Number(oldVal || 0);
    if (prev !== newVal) {
      diffs.push({
        fieldKey,
        label,
        oldValue: String(prev),
        newValue: String(newVal),
      });
    }
  };

  const inBay = incoming.inboundBayGate || '';
  const existingInBay =
    existing.inboundBayGate ||
    (existing.inboundStand && existing.inboundGate
      ? `${existing.inboundStand}/${existing.inboundGate}`
      : existing.inboundGate || '');
  compareStr('inboundBayGate', 'Inbound Bay/Gate', existingInBay, inBay);
  compareStr('origin', 'Origin', existing.origin, incoming.origin);
  compareStr('sta', 'STA', existing.sta, incoming.sta);
  compareStr('etaAta', 'ETA/ATA', existing.etaAta, incoming.etaAta);

  const outGate = incoming.outboundBayGate || incoming.gate || '';
  const existingOutGate =
    existing.outboundBayGate ||
    (existing.outboundStand && existing.outboundGate
      ? `${existing.outboundStand}/${existing.outboundGate}`
      : existing.outboundGate || '');
  compareStr('gate', 'Gate', existingOutGate, outGate);

  compareStr('std', 'STD', existing.std, incoming.std);
  compareStr('etdCtd', 'ETD', existing.etdCtd, incoming.etdCtd);

  if (incoming.classF !== undefined) compareNum('classF', 'F', existing.classF, incoming.classF);
  if (incoming.classJ !== undefined) compareNum('classJ', 'J', existing.classJ, incoming.classJ);
  if (incoming.classW !== undefined) compareNum('classW', 'W', existing.classW, incoming.classW);
  const incomingY =
    incoming.classY !== undefined
      ? incoming.classY
      : incoming.classF === undefined && incoming.classJ === undefined && incoming.classW === undefined
      ? incoming.pax
      : undefined;
  if (incomingY !== undefined) compareNum('classY', 'Y', existing.classY, incomingY);
  if (incoming.bags !== undefined) compareNum('bags', 'Bags', existing.bags, incoming.bags);

  compareStr('connTime', 'Conn Time', existing.connTime, incoming.connTime);

  const nextStatus = override?.statusText || incoming.mappedStatusText;
  compareStr('statusText', 'Status', existing.statusText, nextStatus);

  const sanitizedRemark = sanitizeOperationalNote(incoming.sanitizedRemarks ?? incoming.notes);
  compareStr('remarks', 'Remarks', existing.remarks, sanitizedRemark, Boolean(existing.remarks?.trim()));

  const cleanStaff = sanitizeStaffAssignment(incoming.staffAssigned);
  compareStr('staffAssigned', 'Staff Assigned', existing.staffAssigned, cleanStaff, Boolean(existing.staffAssigned?.trim()));

  const sanitizedFollowUp = sanitizeOperationalNote(incoming.followUpRemarks);
  compareStr('followUpRemarks', 'Follow-up Note', existing.followUpRemarks, sanitizedFollowUp);

  return diffs;
}

/**
 * Evaluates each TI/Telex record against existing Action Plan records and current batch.
 */
export function evaluateTIRecordsAgainstActionPlan(
  records: TIDataConnection[],
  existingPlans: ActionPlanRecord[],
  processedSourceIds: Set<string>,
  overrides: Record<string, TIDataRecordOverride> = {},
  defaultDate: string = new Date().toISOString().split('T')[0]
): Record<string, TIMatchEvaluation> {
  const byDupKey = new Map<string, ActionPlanRecord>();
  const bySourceId = new Map<string, ActionPlanRecord>();

  for (const plan of existingPlans) {
    const key = buildDuplicateKey(plan.inboundFlight, plan.outboundFlight, plan.date, plan.destination);
    if (!byDupKey.has(key)) byDupKey.set(key, plan);
    if (plan.sourceRecordId && !bySourceId.has(plan.sourceRecordId)) {
      bySourceId.set(plan.sourceRecordId, plan);
    }
  }

  const results: Record<string, TIMatchEvaluation> = {};

  for (const rec of records) {
    const sourceRecordId = rec.sourceRecordId || `TI-AUTO-${rec.sequence || 0}`;
    const override = overrides[sourceRecordId];
    const elig = evaluateTIRecordEligibility(rec, override);
    const recDate = rec.operationalDate || defaultDate;
    const dupKey = buildDuplicateKey(
      rec.inboundFlight || '',
      rec.outboundFlight || '',
      recDate,
      elig.resolvedDestination || rec.destination || ''
    );

    if (elig.eligibilityStatus === 'IGNORED') {
      results[sourceRecordId] = {
        sourceRecordId,
        badge: 'Skipped',
        duplicateKey: dupKey,
        fieldChanges: [],
        hasUpdatedInfo: false,
        canSelect: false,
        sanitizedMessage: elig.sanitizedWarning || 'Ignored non-operational line',
      };
      continue;
    }

    if (elig.eligibilityStatus === 'INVALID') {
      results[sourceRecordId] = {
        sourceRecordId,
        badge: 'Invalid',
        duplicateKey: dupKey,
        fieldChanges: [],
        hasUpdatedInfo: false,
        canSelect: false,
        sanitizedMessage: elig.sanitizedWarning,
      };
      continue;
    }

    const existingMatch = bySourceId.get(sourceRecordId) || byDupKey.get(dupKey);

    if (existingMatch) {
      const diffs = computeActionPlanFieldDiffs(existingMatch, rec, override);
      const isAddedThisSession = existingMatch.sourceRecordId === sourceRecordId && processedSourceIds.has(sourceRecordId);
      results[sourceRecordId] = {
        sourceRecordId,
        badge: isAddedThisSession && diffs.length === 0 ? 'Added' : 'Already Exists',
        duplicateKey: dupKey,
        existingRecord: existingMatch,
        fieldChanges: diffs,
        hasUpdatedInfo: diffs.length > 0,
        canSelect: false,
        sanitizedMessage:
          diffs.length > 0
            ? 'Action Plan record already exists. Updated TI/telex information is available.'
            : 'Already in Action Plan',
      };
      continue;
    }

    if (elig.eligibilityStatus === 'REQUIRES_REVIEW') {
      results[sourceRecordId] = {
        sourceRecordId,
        badge: 'Requires Review',
        duplicateKey: dupKey,
        fieldChanges: [],
        hasUpdatedInfo: false,
        canSelect: false,
        sanitizedMessage: elig.sanitizedWarning || elig.reviewReason || 'Status Review Required',
      };
      continue;
    }

    results[sourceRecordId] = {
      sourceRecordId,
      badge: 'Eligible',
      duplicateKey: dupKey,
      fieldChanges: [],
      hasUpdatedInfo: false,
      canSelect: true,
    };
  }

  return results;
}

/**
 * Computes compact confirmation preview summary counters before batch add.
 */
export function summarizeTIBatchSelection(
  records: TIDataConnection[],
  selectedIds: Set<string>,
  evaluations: Record<string, TIMatchEvaluation>
): TIBatchPreviewSummary {
  let selectedCount = 0;
  let readyToAddCount = 0;
  let alreadyExistsCount = 0;
  let requiresReviewCount = 0;
  let invalidCount = 0;

  for (const rec of records) {
    const id = rec.sourceRecordId || '';
    const ev = evaluations[id];
    if (selectedIds.has(id)) {
      selectedCount++;
      if (ev?.badge === 'Eligible') {
        readyToAddCount++;
      } else if (ev?.badge === 'Already Exists' || ev?.badge === 'Added') {
        alreadyExistsCount++;
      } else if (ev?.badge === 'Requires Review') {
        requiresReviewCount++;
      } else {
        invalidCount++;
      }
    } else if (ev) {
      if (ev.badge === 'Already Exists') alreadyExistsCount++;
      else if (ev.badge === 'Requires Review') requiresReviewCount++;
      else if (ev.badge === 'Invalid') invalidCount++;
    }
  }

  return {
    selectedCount,
    readyToAddCount,
    alreadyExistsCount,
    requiresReviewCount,
    invalidCount,
  };
}

/**
 * Safely maps a validated TI/Telex record into the existing ActionPlanRecord model.
 * Never invents missing data, never stores raw telex content or PII.
 */
export function mapTIRecordToActionPlanRecord(
  record: TIDataConnection,
  options: {
    override?: TIDataRecordOverride;
    addedBy?: string;
    aggregateResult?: string;
    defaultDate?: string;
    existingCountOffset?: number;
  } = {}
): ActionPlanRecord {
  const elig = evaluateTIRecordEligibility(record, options.override);
  if (!elig.eligible) {
    throw new Error(elig.sanitizedWarning || 'Record is not eligible for Action Plan');
  }

  const nowGst = formatTIActionPlanGstTimestamp();
  const inboundFlight = normalizeFlightCode(record.inboundFlight);
  const outboundFlight = normalizeFlightCode(record.outboundFlight);
  const destination = elig.resolvedDestination;
  const date = record.operationalDate || options.defaultDate || new Date().toISOString().split('T')[0];

  const inBayParsed = parseTiBayGate(record.inboundBayGate);
  const outBayGateStr = record.outboundBayGate || record.gate || '';
  const outBayParsed = parseTiBayGate(outBayGateStr);

  const classF = Number(record.classF || 0);
  const classJ = Number(record.classJ || 0);
  const classW = Number(record.classW || 0);
  const hasExplicitCabins =
    record.classF !== undefined ||
    record.classJ !== undefined ||
    record.classW !== undefined ||
    record.classY !== undefined;
  const classY = hasExplicitCabins ? Number(record.classY || 0) : Number(record.pax || 0);
  const paxCount = hasExplicitCabins ? classF + classJ + classW + classY : Number(record.pax || classY || 0);
  const bags = Number(record.bags || 0);

  const connMinutes =
    record.connectionMinutes !== undefined
      ? record.connectionMinutes
      : parseTiConnTimeMinutes(record.connTime);
  const connTime =
    record.connTime ||
    (connMinutes !== undefined
      ? `${String(Math.floor(connMinutes / 60)).padStart(2, '0')}:${String(connMinutes % 60).padStart(2, '0')}`
      : '');

  const sanitizedRemarks = sanitizeOperationalNote(record.sanitizedRemarks ?? record.notes);
  const sanitizedFollowUp = sanitizeOperationalNote(record.followUpRemarks);
  const staffAssigned = sanitizeStaffAssignment(record.staffAssigned);
  const statusText = elig.resolvedStatus || 'CONNECT';
  const specialAssistance =
    record.specialAssistance ||
    (sanitizedRemarks.includes('WCHR')
      ? 'WCHR'
      : sanitizedRemarks.includes('WCHS')
      ? 'WCHS'
      : sanitizedRemarks.includes('WCHC')
      ? 'WCHC'
      : sanitizedRemarks.includes('VIP') || classF > 0
      ? 'VIP'
      : sanitizedRemarks.includes('UM')
      ? 'UM'
      : classJ > 0
      ? 'CIP'
      : 'NONE');

  const outGate = outBayParsed.gate || record.gate || '';
  const inGate = inBayParsed.gate || '';
  const isItt =
    Boolean(record.isIttTask) ||
    isEchoGateOrStandCode(outGate, outBayParsed.stand || record.stand) ||
    (Boolean(inGate) && Boolean(outGate) && isAlphaGateCode(inGate) !== isAlphaGateCode(outGate)) ||
    outGate.startsWith('F') ||
    inGate.startsWith('F');

  const rushPax =
    statusText === 'RUSH' ||
    statusText === 'RUSH CON' ||
    (connMinutes !== undefined && connMinutes < 60) ||
    sanitizedRemarks.includes('HEAVY LOAD')
      ? paxCount
      : 0;

  const isEscort =
    (connMinutes !== undefined && connMinutes <= 75) ||
    rushPax > 0 ||
    sanitizedRemarks.includes('HEAVY LOAD') ||
    ['VIP', 'CIP', 'WCHR', 'WCHS', 'WCHC', 'UM'].includes(specialAssistance.toUpperCase());

  const validationIssues: string[] = [];
  if (outGate && !isValidDxbGateCode(outGate)) {
    validationIssues.push(`Unrecognized Outbound Gate (${outGate})`);
  }
  if (connMinutes !== undefined && connMinutes < 45) {
    validationIssues.push(`Critical MCT Breach (${connMinutes}m)`);
  }

  const recordStatus: 'VALID' | 'WARNING' =
    validationIssues.length > 0 || statusText === 'MISCONNECT' || statusText === 'RUSH' || statusText === 'RUSH CON'
      ? 'WARNING'
      : 'VALID';

  const sourceType: 'TI' | 'Telex' = record.sourceType === 'Telex' ? 'Telex' : 'TI';
  const sourceRecordId =
    record.sourceRecordId ||
    computeDeterministicTIRecordId({
      sourceType,
      sequence: record.sequence || 1,
      inboundFlight,
      outboundFlight,
      destination,
      operationalDate: date,
      normalizedSignature: `${inboundFlight}|${outboundFlight}|${destination}|${outGate}`,
    });

  const seqSuffix = `${Date.now().toString(36).toUpperCase()}-${(options.existingCountOffset || 0) + (record.sequence || 1)}`;

  return {
    id: `AP-${sourceType.toUpperCase()}-${outboundFlight}-${destination}-${seqSuffix}`,
    inboundFlight,
    sta: record.sta || undefined,
    etaAta: record.etaAta || undefined,
    inboundBayGate: record.inboundBayGate || undefined,
    inboundStand: inBayParsed.stand,
    inboundGate: inBayParsed.gate,
    inboundEta: record.etaAta ? record.etaAta.split('/')[0] : undefined,
    origin: record.origin || undefined,
    outboundFlight,
    std: record.std || undefined,
    etdCtd: record.etdCtd || undefined,
    outboundBayGate: outBayGateStr || undefined,
    outboundStand: outBayParsed.stand || record.stand,
    outboundGate: outGate || undefined,
    outboundEtd: record.etdCtd ? record.etdCtd.split('/')[0] : undefined,
    destination,
    destinationName: destination,
    classF,
    classJ,
    classW,
    classY,
    paxCount,
    bags,
    connTime,
    connectionMinutes: connMinutes,
    statusText,
    remarks: sanitizedRemarks,
    staffAssigned: staffAssigned || undefined,
    followUpRemarks: sanitizedFollowUp || undefined,
    rushPax,
    specialAssistance,
    isIttEligible: isItt,
    isEscortEligible: isEscort,
    status: recordStatus,
    validationIssues,
    source: sourceType === 'Telex' ? 'TELEX' : 'TI_DATA',
    duplicatePreventedCount: 0,
    date,
    createdAtGst: nowGst,
    updatedAtGst: nowGst,
    sourceModule: 'TI Data & Telex Audit',
    sourceType,
    sourceRecordId,
    sourceTimestamp: record.sourceTimestamp || nowGst,
    addedAtGst: nowGst,
    addedBy: options.addedBy || 'operator',
    sourceValidationResult: 'PASSED',
    sourceAggregateResult: options.aggregateResult || 'ADDED',
    activityHistory: [
      {
        timestampGst: nowGst,
        action: 'CREATED_FROM_TI_AUDIT',
        summary: `Added from TI Data & Telex Audit (${sourceType}) for ${inboundFlight} -> ${outboundFlight} (${destination})`,
        actor: options.addedBy || 'operator',
      },
    ],
  };
}
