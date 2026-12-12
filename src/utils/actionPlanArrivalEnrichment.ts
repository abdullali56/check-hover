/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ActionPlanRecord, CentralConnectionRecord } from '../types/eccOperations';
import { DxbRawFlight } from '../types/flight';
import { matchesFlightNumberQuery, normalizeFlightNumber } from '../services/eccOperationsService';
import { FlightNormalizationLookupService } from '../services/FlightNormalizationLookupService';
import { normalizeGateCode } from '../services/GateSynchronizationService';
import { resolveArrivalMapping } from './standGateMapping';
import { formatDxbTime, isCompletedFlight } from './flightUtils';
import { resolveActionPlanLegDate, resolveSelectedFlightOperationalDate } from './flightActionPlanSelector';

export type ActionPlanArrivalAreaLabel =
  | 'Alpha'
  | 'Golf'
  | 'H1'
  | 'Juliet'
  | 'Charlie'
  | 'Remote'
  | 'Concourse D'
  | 'Concourse F'
  | 'Unmapped';

export type ActionPlanArrivalAreaKey =
  | 'ALPHA'
  | 'GOLF'
  | 'H1'
  | 'JULIET'
  | 'CHARLIE'
  | 'REMOTE'
  | 'CONCOURSE_D'
  | 'CONCOURSE_F'
  | 'UNMAPPED';

export interface StrictCanonicalFlightKey {
  airlineCode: string;
  numericDigits: string;
  digitsNoLeadingZeros: string;
  suffix: string;
  canonicalKey: string;
}

export type LiveArrivalMatchTier =
  | 'SOURCE_RECORD_ID'
  | 'AODB_UNIQUE_FIELD'
  | 'CANONICAL_DATE_OPERATION'
  | 'NONE';

export type LiveArrivalAvailabilityStatus =
  | 'MATCHED'
  | 'NO_MATCH'
  | 'FEED_UNAVAILABLE';

export interface EnrichedActionPlanItem {
  plan: ActionPlanRecord;
  matchedConn?: CentralConnectionRecord;
  matchedLiveArrival: DxbRawFlight | null;
  matchTier: LiveArrivalMatchTier;
  liveMatchStatus: LiveArrivalAvailabilityStatus;
  canonicalInboundFlight: string;
  canonicalOutboundFlight: string;
  inboundOperationalDateIso: string;
  effectiveGate: string | null;
  effectiveStand: string | null;
  effectiveBayGateDisplay: string;
  effectiveStatus: string;
  effectiveStatusBadgeText: string;
  effectiveSta: string;
  effectiveEta: string;
  effectiveAta: string | null;
  effectiveEtaAta: string;
  resolvedArrivalArea: ActionPlanArrivalAreaLabel;
  arrivalAreaKey: ActionPlanArrivalAreaKey;
  isArrivalCompleted: boolean;
  isArrivalCancelled: boolean;
  lifecycleStatus: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
  isLiveGateOverridingPlan: boolean;
  liveAreaStatusNote: string;
  ittDirectionLabel: string;
}

export interface ActionPlanColumnFilterValues {
  inboundFlight: string;
  origin: string;
  outboundFlight: string;
  destination: string;
  followUpBy: string;
}

export interface ActionPlanFilterCriteria {
  lifecycleTab: 'ACTIVE' | 'COMPLETED' | 'ALL';
  arrivalAreaFilter: 'ALL' | ActionPlanArrivalAreaKey;
  connectionStatusFilter: string;
  ittFilter: boolean;
  escortFilter: boolean;
  searchQuery: string;
  columnFilters: ActionPlanColumnFilterValues;
  hideCompleted?: boolean;
  /** 'ALL' = every row, 'ASSIGNED' = any name, 'UNASSIGNED' = pending, or an exact staff name. */
  assigneeFilter?: string;
}

export interface ActionPlanFilterAndCountResult {
  filteredItems: EnrichedActionPlanItem[];
  arrivalAreaCounts: {
    counts: Record<ActionPlanArrivalAreaKey, number>;
    scopedCount: number;
  };
  connectionStatusOptions: {
    options: Array<{ id: string; label: string; count: number }>;
    scopedCount: number;
  };
  assigneeOptions: {
    options: Array<{ id: string; label: string; count: number }>;
    scopedCount: number;
    assignedCount: number;
  };
  lifecycleTabCounts: {
    ACTIVE: number;
    COMPLETED: number;
    ALL: number;
  };
}

const UNASSIGNED_TOKENS = new Set([
  '',
  '—',
  '-',
  '--',
  'unassigned',
  'gate unassigned',
  'stand unassigned',
  'gate not assigned',
  'stand not assigned',
  'none',
  'tbd',
  'n/a',
  'na',
  '0',
  'null',
  'undefined',
  'unknown',
]);

/** Follow Up By values that mean nobody is assigned yet. */
const UNASSIGNED_ASSIGNEE_TOKENS = new Set([
  '',
  '—',
  '-',
  '--',
  'N/A',
  'NA',
  'NONE',
  'TBA',
  'TBC',
  'PENDING',
  'UNASSIGNED',
  'NOT ASSIGNED',
]);

export const ACTION_PLAN_ASSIGNEE_ALL = 'ALL';
export const ACTION_PLAN_ASSIGNEE_ANY = 'ASSIGNED';
export const ACTION_PLAN_ASSIGNEE_NONE = 'UNASSIGNED';

/**
 * Normalizes the Follow Up By name: trimmed, single-spaced, upper case.
 * Returns '' when nobody is assigned yet.
 */
export function normalizeActionPlanAssignee(raw?: string | null): string {
  const clean = (raw || '').trim().replace(/\s+/g, ' ').toUpperCase();
  return UNASSIGNED_ASSIGNEE_TOKENS.has(clean) ? '' : clean;
}

export function toArrivalAreaLabel(raw?: string | null): ActionPlanArrivalAreaLabel {
  const clean = (raw || '').trim().toUpperCase();
  if (clean === 'ALPHA') return 'Alpha';
  if (clean === 'GOLF') return 'Golf';
  if (clean === 'H1') return 'H1';
  if (clean === 'JULIET') return 'Juliet';
  if (clean === 'CHARLIE') return 'Charlie';
  if (clean === 'REMOTE') return 'Remote';
  if (clean === 'CONCOURSE D' || clean === 'D') return 'Concourse D';
  if (clean === 'CONCOURSE F' || clean === 'F') return 'Concourse F';
  if (clean === 'TERMINAL 2') return 'Concourse F';
  return 'Unmapped';
}

export function toArrivalAreaFilterKey(label: ActionPlanArrivalAreaLabel): ActionPlanArrivalAreaKey {
  if (label === 'Alpha') return 'ALPHA';
  if (label === 'Golf') return 'GOLF';
  if (label === 'H1') return 'H1';
  if (label === 'Juliet') return 'JULIET';
  if (label === 'Charlie') return 'CHARLIE';
  if (label === 'Remote') return 'REMOTE';
  if (label === 'Concourse D') return 'CONCOURSE_D';
  if (label === 'Concourse F') return 'CONCOURSE_F';
  return 'UNMAPPED';
}

export function isUnassignedGateOrStandValue(val?: string | null): boolean {
  if (!val || typeof val !== 'string') return true;
  const trimmed = val.trim().toLowerCase();
  return UNASSIGNED_TOKENS.has(trimmed);
}

/**
 * Strips leading "Bay ", "Stand ", or "Gate " prefixes safely without
 * altering valid concourse/stand designators (e.g. "Bay 17" -> "17", "Gate B11" -> "B11", "F17" -> "F17").
 */
export function stripBayStandGatePrefix(raw?: string | null): string {
  if (isUnassignedGateOrStandValue(raw)) return '';
  let cleaned = (raw || '').trim().toUpperCase();
  cleaned = normalizeGateCode(cleaned);
  cleaned = cleaned.replace(/^(?:(?:BAY|STAND|GATE)\s+)+/i, '').trim();
  cleaned = cleaned.replace(/^BAY(?=\d)/i, '').trim();
  if (isUnassignedGateOrStandValue(cleaned)) return '';
  return cleaned;
}

export function parseActionPlanBayGateSafely(
  bayGate?: string | null,
  explicitStand?: string | null,
  explicitGate?: string | null
): { stand: string; gate: string } {
  const cleanExplicitStand = stripBayStandGatePrefix(explicitStand);
  const cleanExplicitGate = stripBayStandGatePrefix(explicitGate);
  let parsedStand = '';
  let parsedGate = '';

  const rawBayGate = (bayGate || '').trim();
  if (rawBayGate && !isUnassignedGateOrStandValue(rawBayGate)) {
    if (rawBayGate.includes('/')) {
      const parts = rawBayGate.split('/');
      parsedStand = stripBayStandGatePrefix(parts[0]);
      parsedGate = stripBayStandGatePrefix(parts.slice(1).join('/'));
    } else if (/^(?:bay|stand)\b/i.test(rawBayGate)) {
      parsedStand = stripBayStandGatePrefix(rawBayGate);
    } else {
      parsedGate = stripBayStandGatePrefix(rawBayGate);
    }
  }

  return {
    stand: cleanExplicitStand || parsedStand,
    gate: cleanExplicitGate || parsedGate,
  };
}

/**
 * Resolves Arrival Area using the centralized StandGateStore mapping ONLY.
 * Bare ambiguous values like "17" / "11" ("Bay 17 / Gate 11") return "Unmapped".
 */
export function resolveUnifiedArrivalClassification(
  standRaw?: string | null,
  gateRaw?: string | null,
  terminalRaw?: string | null
): {
  resolvedArrivalArea: ActionPlanArrivalAreaLabel;
  areaKey: ActionPlanArrivalAreaKey;
  stand: string | null;
  gate: string | null;
  hasMapping: boolean;
  isRemote: boolean;
} {
  const cleanStand = stripBayStandGatePrefix(standRaw);
  const cleanGate = stripBayStandGatePrefix(gateRaw);

  // Terminal 1 = Concourse D. Terminal 2 = Concourse F. Holds even with no gate or stand.
  const terminalLabel = toArrivalAreaLabel(terminalRaw === '1' ? 'Concourse D' : terminalRaw === '2' ? 'Concourse F' : '');
  if (terminalLabel === 'Concourse D' || terminalLabel === 'Concourse F') {
    return {
      resolvedArrivalArea: terminalLabel,
      areaKey: toArrivalAreaFilterKey(terminalLabel),
      stand: cleanStand || null,
      gate: cleanGate || null,
      hasMapping: true,
      isRemote: false,
    };
  }

  if (!cleanStand && !cleanGate) {
    return {
      resolvedArrivalArea: 'Unmapped',
      areaKey: 'UNMAPPED',
      stand: null,
      gate: null,
      hasMapping: false,
      isRemote: false,
    };
  }

  const mapping = resolveArrivalMapping(cleanStand || undefined, cleanGate || undefined, terminalRaw);
  if (!mapping.hasMapping || !mapping.arrivalArea) {
    return {
      resolvedArrivalArea: 'Unmapped',
      areaKey: 'UNMAPPED',
      stand: cleanStand || null,
      gate: cleanGate || null,
      hasMapping: false,
      isRemote: false,
    };
  }

  const resolvedArrivalArea = toArrivalAreaLabel(mapping.arrivalArea);
  const effectiveStand =
    stripBayStandGatePrefix(mapping.stand || mapping.mappedStand || cleanStand) || null;
  const effectiveGate = mapping.isRemote
    ? (cleanGate && cleanGate !== 'REMOTE' ? cleanGate : 'Remote')
    : stripBayStandGatePrefix(cleanGate || mapping.gate || mapping.mappedGate) || null;

  return {
    resolvedArrivalArea,
    areaKey: toArrivalAreaFilterKey(resolvedArrivalArea),
    stand: effectiveStand,
    gate: effectiveGate,
    hasMapping: true,
    isRemote: Boolean(mapping.isRemote),
  };
}

/**
 * Classifies a combined gate/stand string using StandGateStore rather than naive string-prefix heuristics.
 */
export function classifyArrivalAreaForGateOrStand(gateOrStand?: string): ActionPlanArrivalAreaKey {
  if (!gateOrStand || isUnassignedGateOrStandValue(gateOrStand)) {
    return 'UNMAPPED';
  }
  const parsed = parseActionPlanBayGateSafely(gateOrStand);
  return resolveUnifiedArrivalClassification(parsed.stand, parsed.gate).areaKey;
}

/**
 * Strictly extracts canonical flight key without ever assuming EK when carrier is missing
 * and without ever converting FZ into EK.
 */
export function extractStrictCanonicalFlightKey(
  rawFlight?: string | null,
  explicitCarrier?: string | null
): StrictCanonicalFlightKey | null {
  if (!rawFlight || typeof rawFlight !== 'string') return null;

  const trimmed = rawFlight
    .trim()
    .toUpperCase()
    .replace(/^(?:I\/B|IB|O\/B|OB|FLT|FLIGHT|ARR\s*FROM|ARR|DEP)\s+/i, '')
    .replace(/\s+/g, '');

  if (!trimmed) return null;

  const carrierHint = (explicitCarrier || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

  // Pattern 1: Explicit carrier code followed by 1..4 digits and optional 1-char operational suffix
  let match = trimmed.match(/^([A-Z]{2}|[A-Z]\d|\d[A-Z])(\d{1,4})([A-Z]?)$/);
  let airlineCode = '';
  let rawDigits = '';
  let suffix = '';

  if (match) {
    // Reject purely numeric 2-char prefixes like "867" matched as (\d[A-Z]) impossible, ensure carrier has >= 1 letter
    if (!/[A-Z]/.test(match[1])) return null;
    airlineCode = match[1];
    rawDigits = match[2];
    suffix = match[3] || '';
  } else {
    // Pattern 2: Bare digits ONLY allowed when explicitCarrier was explicitly provided (never assume EK!)
    const bareMatch = trimmed.match(/^(\d{1,4})([A-Z]?)$/);
    if (!bareMatch || !carrierHint || !/^([A-Z]{2}|[A-Z]\d|\d[A-Z])$/.test(carrierHint) || !/[A-Z]/.test(carrierHint)) {
      return null;
    }
    airlineCode = carrierHint;
    rawDigits = bareMatch[1];
    suffix = bareMatch[2] || '';
  }

  // Strip trailing Z suffix only if non-airline timestamp artifact (preserve distinct carrier keys)
  const digitsNoLeadingZeros = String(parseInt(rawDigits, 10));
  if (!digitsNoLeadingZeros || digitsNoLeadingZeros === 'NaN') return null;

  // Validate through centralized normalization helper without assuming EK
  const validated = FlightNormalizationLookupService.normalizeAndValidateFlight(
    `${airlineCode}${rawDigits}`,
    { defaultAirline: airlineCode, allowBareDigits: false }
  );

  let canonicalBase = '';
  if (validated.isValid && validated.canonicalFlightKey) {
    canonicalBase = validated.canonicalFlightKey;
  } else if (airlineCode === 'EK' || airlineCode === 'FZ') {
    canonicalBase = `${airlineCode}${digitsNoLeadingZeros.padStart(4, '0')}`;
  } else {
    canonicalBase = `${airlineCode}${digitsNoLeadingZeros}`;
  }

  // Canonicalize non-EK/FZ carriers consistently across padded/unpadded inputs (e.g. BA0107 == BA107)
  const numericDigits =
    airlineCode === 'EK' || airlineCode === 'FZ'
      ? digitsNoLeadingZeros.padStart(4, '0')
      : digitsNoLeadingZeros;

  const canonicalKey = `${canonicalBase.slice(0, airlineCode.length)}${numericDigits}${suffix}`;

  return {
    airlineCode,
    numericDigits,
    digitsNoLeadingZeros,
    suffix,
    canonicalKey,
  };
}

/**
 * Returns true ONLY for authorized Arrival records (strictly excludes Departure records).
 */
export function isAuthorizedLiveArrivalFlight(flight?: DxbRawFlight | null): boolean {
  if (!flight || typeof flight !== 'object') return false;
  if (flight.arrivalDepartureFlag === 'D' || flight.aviation === 'departure') return false;
  return flight.arrivalDepartureFlag === 'A' || flight.aviation === 'arrival';
}

function isLiveArrivalCompleted(flight: DxbRawFlight): boolean {
  if (isCompletedFlight(flight)) return true;
  if (flight.actualLandingTime || flight.actualOnBlockTime) return true;
  const status = (flight.flightStatus || '').trim().toUpperCase();
  const remarks = (flight.flightRemarksCode || '').trim().toUpperCase();
  const textA = (flight.flightStatusTextA || '').trim();
  return (
    status.includes('ARRIVED') ||
    status.includes('LANDED') ||
    status.includes('ON BLOCK') ||
    status.includes('AT GATE') ||
    status.includes('BAGS DELIVERED') ||
    status.includes('CLOSED') ||
    remarks === 'ARR' ||
    remarks === 'LND' ||
    textA.includes('وصلت') ||
    textA.includes('هبطت')
  );
}

function isLiveArrivalCancelled(flight: DxbRawFlight): boolean {
  const status = (flight.flightStatus || '').trim().toUpperCase();
  const remarks = (flight.flightRemarksCode || '').trim().toUpperCase();
  return status.includes('CANCELLED') || status.includes('CANCELED') || remarks === 'CNL';
}

function pickBestLiveArrivalCandidate(candidates: DxbRawFlight[]): DxbRawFlight {
  if (candidates.length === 1) return candidates[0];
  return (
    candidates.find((f) => {
      const hasStandOrGate =
        !isUnassignedGateOrStandValue(f.aircraftParkingPosition) ||
        !isUnassignedGateOrStandValue(f.gateNumber);
      return isLiveArrivalCompleted(f) && hasStandOrGate;
    }) ||
    candidates.find((f) => isLiveArrivalCompleted(f)) ||
    candidates.find(
      (f) =>
        !isUnassignedGateOrStandValue(f.aircraftParkingPosition) ||
        !isUnassignedGateOrStandValue(f.gateNumber)
    ) ||
    candidates[0]
  );
}

function resolveActionPlanInboundOperationalDateIso(plan: ActionPlanRecord): string {
  if (plan.inboundOperationalDate && /^\d{4}-\d{2}-\d{2}$/.test(plan.inboundOperationalDate.trim())) {
    return plan.inboundOperationalDate.trim();
  }
  return resolveActionPlanLegDate(
    plan.sta || plan.inboundTime || plan.etaAta,
    plan.inboundDateDay,
    plan.date
  ).isoDate;
}

function carriersCompatibleIfBothPresent(
  planKey: StrictCanonicalFlightKey | null,
  liveFlight: DxbRawFlight
): boolean {
  if (!planKey) return true;
  const liveKey = extractStrictCanonicalFlightKey(liveFlight.flightNumber, liveFlight.airlineCode_iata);
  if (!liveKey) return false;
  return planKey.canonicalKey === liveKey.canonicalKey;
}

function formatLiveArrivalStatusLabel(flight: DxbRawFlight): string {
  const raw = (flight.flightStatus || '').trim();
  if (raw) return raw.toUpperCase();
  if (isLiveArrivalCancelled(flight)) return 'CANCELLED';
  if (isLiveArrivalCompleted(flight)) return 'ARRIVED';
  return 'SCHEDULED';
}

function extractShortTimeToken(raw?: string | null): string {
  if (!raw) return '—';
  const trimmed = raw.trim();
  if (!trimmed) return '—';
  if (/T\d{2}:\d{2}/.test(trimmed)) {
    return formatDxbTime(trimmed);
  }
  return trimmed.split('/')[0].trim() || '—';
}

export interface LiveArrivalIndex {
  liveArrivals: DxbRawFlight[];
  byUniqueId: Map<string, DxbRawFlight>;
  byFlightKeyAndDate: Map<string, DxbRawFlight[]>;
}

export function buildLiveArrivalIndex(liveFlights: DxbRawFlight[]): LiveArrivalIndex {
  const liveArrivals = Array.isArray(liveFlights)
    ? liveFlights.filter(isAuthorizedLiveArrivalFlight)
    : [];

  const byUniqueId = new Map<string, DxbRawFlight>();
  const byFlightKeyAndDate = new Map<string, DxbRawFlight[]>();

  for (const flight of liveArrivals) {
    const recordIds = [
      flight.aodbUniqueField,
      (flight as any).id,
      (flight as any).recordId,
    ];
    for (const rawId of recordIds) {
      if (typeof rawId === 'string' && rawId.trim()) {
        byUniqueId.set(rawId.trim(), flight);
      }
    }

    const strictKey = extractStrictCanonicalFlightKey(
      flight.flightNumber,
      flight.airlineCode_iata
    );
    if (!strictKey) continue;

    const opDateIso = resolveSelectedFlightOperationalDate(flight).isoDate;
    const compositeKey = `${strictKey.canonicalKey}|${opDateIso}`;
    const existing = byFlightKeyAndDate.get(compositeKey);
    if (existing) {
      existing.push(flight);
    } else {
      byFlightKeyAndDate.set(compositeKey, [flight]);
    }
  }

  return { liveArrivals, byUniqueId, byFlightKeyAndDate };
}

/**
 * Matches one Action Plan record to at most one authorized live ARRIVAL flight in strict priority:
 * 1. Shared sourceRecordId / CentralConnectionRecord ID when available
 * 2. aodbUniqueField when available
 * 3. Operational date + canonical normalized inbound flight number + operation = Arrival
 */
export function matchActionPlanToLiveArrival(
  plan: ActionPlanRecord,
  matchedConn: CentralConnectionRecord | undefined,
  index: LiveArrivalIndex
): { matchedFlight: DxbRawFlight | null; matchTier: LiveArrivalMatchTier } {
  const planKey = extractStrictCanonicalFlightKey(plan.inboundFlight);

  // 1. Existing shared source record ID or CentralConnectionRecord ID
  const sourceCandidateIds = [
    plan.sourceRecordId,
    (plan as any).matchedArrivalRecordId,
    (plan as any).centralConnectionRecordId,
    (matchedConn as any)?.matchedArrivalRecordId,
    matchedConn?.id,
  ];
  for (const id of sourceCandidateIds) {
    if (typeof id === 'string' && id.trim()) {
      const candidate = index.byUniqueId.get(id.trim());
      if (candidate && carriersCompatibleIfBothPresent(planKey, candidate)) {
        return { matchedFlight: candidate, matchTier: 'SOURCE_RECORD_ID' };
      }
    }
  }

  // 2. AODB unique field when available
  const aodbCandidateIds = [
    (plan as any).aodbUniqueField,
    (plan as any).inboundAodbUniqueField,
  ];
  for (const aodbId of aodbCandidateIds) {
    if (typeof aodbId === 'string' && aodbId.trim()) {
      const candidate = index.byUniqueId.get(aodbId.trim());
      if (candidate && carriersCompatibleIfBothPresent(planKey, candidate)) {
        return { matchedFlight: candidate, matchTier: 'AODB_UNIQUE_FIELD' };
      }
    }
  }

  // 3. Operational date + canonical normalized inbound flight number + operation = Arrival
  if (!planKey) {
    return { matchedFlight: null, matchTier: 'NONE' };
  }

  const planDateIso = resolveActionPlanInboundOperationalDateIso(plan);
  const candidates = index.byFlightKeyAndDate.get(`${planKey.canonicalKey}|${planDateIso}`);
  if (!candidates || candidates.length === 0) {
    return { matchedFlight: null, matchTier: 'NONE' };
  }

  return {
    matchedFlight: pickBestLiveArrivalCandidate(candidates),
    matchTier: 'CANONICAL_DATE_OPERATION',
  };
}

/**
 * Enriches Action Plan records with authorized live-arrival state BEFORE filtering, badge counts, or display.
 * Strict field ownership:
 * - Action Plan owns passenger counts, bags, connTime, planned connections, remarks, workflow actions/assignments.
 * - Live Arrival Feed owns status, gate, stand/bay, arrival area, STA, ETA, ATA, and operational timing.
 */
export function enrichActionPlanRecords(
  plans: ActionPlanRecord[],
  liveFlights: DxbRawFlight[] = [],
  connectionRecordMap?: Map<string, CentralConnectionRecord>,
  options?: { feedUnavailable?: boolean }
): EnrichedActionPlanItem[] {
  if (!Array.isArray(plans) || plans.length === 0) return [];

  const index = buildLiveArrivalIndex(liveFlights);
  const feedUnavailable = Boolean(options?.feedUnavailable);

  return plans.map((plan) => {
    const strictInKey = extractStrictCanonicalFlightKey(plan.inboundFlight);
    const canonicalInboundFlight =
      strictInKey?.canonicalKey ||
      (plan.inboundFlight || '').trim().toUpperCase();
    const normInFallback = normalizeFlightNumber(plan.inboundFlight);
    const normOut = normalizeFlightNumber(plan.outboundFlight);

    const matchedConn =
      connectionRecordMap?.get(`${normInFallback}|${normOut}|${plan.destination}`) ||
      connectionRecordMap?.get(`${canonicalInboundFlight}|${normOut}|${plan.destination}`);

    const { matchedFlight, matchTier } = matchActionPlanToLiveArrival(plan, matchedConn, index);
    const parsedPlanBayGate = parseActionPlanBayGateSafely(
      plan.inboundBayGate,
      plan.inboundStand,
      plan.inboundGate
    );
    const inboundOperationalDateIso = resolveActionPlanInboundOperationalDateIso(plan);

    const outboundConcourse =
      (matchedConn?.matchedDepartureGate || plan.outboundGate || '').trim().toUpperCase().slice(0, 1);

    if (matchedFlight) {
      const liveStandRaw = stripBayStandGatePrefix(matchedFlight.aircraftParkingPosition);
      const liveGateRaw = stripBayStandGatePrefix(matchedFlight.gateNumber);
      const liveHasStandOrGate = Boolean(liveStandRaw || liveGateRaw);

      // Terminal wins, then live gate/stand over stale Action Plan gate/stand
      const areaResolution = liveHasStandOrGate || matchedFlight.aircraftTerminal
        ? resolveUnifiedArrivalClassification(liveStandRaw, liveGateRaw, matchedFlight.aircraftTerminal)
        : resolveUnifiedArrivalClassification(parsedPlanBayGate.stand, parsedPlanBayGate.gate);

      const effectiveStand = areaResolution.stand;
      const effectiveGate = areaResolution.gate;

      let effectiveBayGateDisplay = '—';
      if (effectiveStand && effectiveGate) {
        effectiveBayGateDisplay = `${effectiveStand}/${effectiveGate}`;
      } else if (effectiveStand || effectiveGate) {
        effectiveBayGateDisplay = effectiveStand || effectiveGate || '—';
      } else if (!liveHasStandOrGate && plan.inboundBayGate) {
        effectiveBayGateDisplay = plan.inboundBayGate;
      }

      const effectiveStatus = formatLiveArrivalStatusLabel(matchedFlight);
      const isArrivalCompleted = isLiveArrivalCompleted(matchedFlight);
      const isArrivalCancelled = isLiveArrivalCancelled(matchedFlight);

      const effectiveSta = matchedFlight.scheduledOnblockTime
        ? formatDxbTime(matchedFlight.scheduledOnblockTime)
        : extractShortTimeToken(plan.sta);

      const effectiveEta = matchedFlight.estimatedOnBlockTime
        ? formatDxbTime(matchedFlight.estimatedOnBlockTime)
        : extractShortTimeToken(plan.etaAta || plan.inboundEta);

      const ataIso = matchedFlight.actualOnBlockTime || matchedFlight.actualLandingTime;
      const effectiveAta = ataIso ? formatDxbTime(ataIso) : null;
      const effectiveEtaAta = effectiveAta || effectiveEta;

      const isDepartureDeparted = Boolean(
        matchedConn?.isDepartureDeparted || plan.isDepartureDeparted
      );
      const lifecycleStatus: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED' =
        matchedConn?.lifecycleStatus ||
        (isArrivalCompleted && isDepartureDeparted ? 'COMPLETED' : 'ACTIVE');

      const effectiveStatusBadgeText = matchedConn?.inboundCountdown
        ? `${effectiveStatus} · ${matchedConn.inboundCountdown}`
        : effectiveStatus;

      const planClassifiedArea = resolveUnifiedArrivalClassification(
        parsedPlanBayGate.stand,
        parsedPlanBayGate.gate
      );
      const isLiveGateOverridingPlan =
        liveHasStandOrGate &&
        (effectiveStand !== (parsedPlanBayGate.stand || null) ||
          effectiveGate !== (parsedPlanBayGate.gate || null) ||
          areaResolution.resolvedArrivalArea !== planClassifiedArea.resolvedArrivalArea);

      const ittDirectionLabel = plan.isIttEligible
        ? `${areaResolution.resolvedArrivalArea} → ${outboundConcourse ? `Concourse ${outboundConcourse}` : 'Outbound'}`
        : '';

      return {
        plan,
        matchedConn,
        matchedLiveArrival: matchedFlight,
        matchTier,
        liveMatchStatus: 'MATCHED',
        canonicalInboundFlight,
        canonicalOutboundFlight: normOut,
        inboundOperationalDateIso,
        effectiveGate,
        effectiveStand,
        effectiveBayGateDisplay,
        effectiveStatus,
        effectiveStatusBadgeText,
        effectiveSta,
        effectiveEta,
        effectiveAta,
        effectiveEtaAta,
        resolvedArrivalArea: areaResolution.resolvedArrivalArea,
        arrivalAreaKey: areaResolution.areaKey,
        isArrivalCompleted,
        isArrivalCancelled,
        lifecycleStatus,
        isLiveGateOverridingPlan,
        liveAreaStatusNote: `Live ${effectiveStatus}: ${effectiveBayGateDisplay} (${areaResolution.resolvedArrivalArea})`,
        ittDirectionLabel,
      };
    }

    // No live arrival match found (or feed unavailable): preserve verified mapped Plan stand/gate if valid;
    // ambiguous values like "Bay 17 / Gate 11" strictly classify as Unmapped.
    const liveMatchStatus: LiveArrivalAvailabilityStatus = feedUnavailable
      ? 'FEED_UNAVAILABLE'
      : 'NO_MATCH';
    const unavailableText = feedUnavailable
      ? 'Live Flight Data Unavailable'
      : 'Live Arrival Match Not Available';

    const fallbackResolution = resolveUnifiedArrivalClassification(
      parsedPlanBayGate.stand,
      parsedPlanBayGate.gate
    );

    const effectiveBayGateDisplay =
      plan.inboundBayGate ||
      (fallbackResolution.stand && fallbackResolution.gate
        ? `${fallbackResolution.stand}/${fallbackResolution.gate}`
        : fallbackResolution.stand || fallbackResolution.gate || '—');

    const cachedInboundCompleted = feedUnavailable
      ? Boolean(matchedConn?.isArrivalArrived || plan.isArrivalArrived)
      : false;
    const lifecycleStatus: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED' = feedUnavailable
      ? matchedConn?.lifecycleStatus || plan.lifecycleStatus || 'ACTIVE'
      : matchedConn?.lifecycleStatus === 'COMPLETED' && !matchedConn?.isArrivalArrived
      ? 'ACTIVE'
      : matchedConn?.lifecycleStatus || plan.lifecycleStatus || 'ACTIVE';

    const effectiveStatus = feedUnavailable
      ? (matchedConn?.inboundStatus || plan.inboundArrivalStatus || 'LIVE FLIGHT DATA UNAVAILABLE').toUpperCase()
      : 'LIVE ARRIVAL MATCH NOT AVAILABLE';

    const ittDirectionLabel = plan.isIttEligible
      ? `${fallbackResolution.resolvedArrivalArea} → ${outboundConcourse ? `Concourse ${outboundConcourse}` : 'Outbound'}`
      : '';

    return {
      plan,
      matchedConn,
      matchedLiveArrival: null,
      matchTier: 'NONE',
      liveMatchStatus,
      canonicalInboundFlight,
      canonicalOutboundFlight: normOut,
      inboundOperationalDateIso,
      effectiveGate: fallbackResolution.gate,
      effectiveStand: fallbackResolution.stand,
      effectiveBayGateDisplay,
      effectiveStatus,
      effectiveStatusBadgeText: unavailableText,
      effectiveSta: extractShortTimeToken(plan.sta),
      effectiveEta: extractShortTimeToken(plan.etaAta || plan.inboundEta),
      effectiveAta: null,
      effectiveEtaAta: extractShortTimeToken(plan.etaAta || plan.inboundEta),
      resolvedArrivalArea: fallbackResolution.resolvedArrivalArea,
      arrivalAreaKey: fallbackResolution.areaKey,
      isArrivalCompleted: cachedInboundCompleted,
      isArrivalCancelled: false,
      lifecycleStatus,
      isLiveGateOverridingPlan: false,
      liveAreaStatusNote: unavailableText,
      ittDirectionLabel,
    };
  });
}

function matchesBaseCriteriaWithoutFacets(
  item: EnrichedActionPlanItem,
  criteria: ActionPlanFilterCriteria
): boolean {
  const { plan, lifecycleStatus } = item;

  if (criteria.lifecycleTab === 'ACTIVE' && lifecycleStatus !== 'ACTIVE') return false;
  if (criteria.lifecycleTab === 'COMPLETED' && lifecycleStatus !== 'COMPLETED') return false;

  // When Hide Completed is explicitly enforced on already-completed connections
  if (criteria.hideCompleted && lifecycleStatus === 'COMPLETED') return false;

  if (criteria.ittFilter && !plan.isIttEligible) return false;
  if (criteria.escortFilter && !plan.isEscortEligible) return false;

  if (!matchesFlightNumberQuery(plan.inboundFlight, criteria.columnFilters.inboundFlight)) return false;
  if (!matchesFlightNumberQuery(plan.outboundFlight, criteria.columnFilters.outboundFlight)) return false;
  if (
    criteria.columnFilters.origin.trim() &&
    !(plan.origin || '').toUpperCase().includes(criteria.columnFilters.origin.trim().toUpperCase())
  ) {
    return false;
  }
  if (
    criteria.columnFilters.destination.trim() &&
    !(plan.destination || '')
      .toUpperCase()
      .includes(criteria.columnFilters.destination.trim().toUpperCase())
  ) {
    return false;
  }
  if (
    criteria.columnFilters.followUpBy.trim() &&
    !(plan.staffAssigned || '')
      .toUpperCase()
      .includes(criteria.columnFilters.followUpBy.trim().toUpperCase())
  ) {
    return false;
  }

  const q = criteria.searchQuery.trim().toUpperCase();
  if (q) {
    const matchesIn =
      (plan.inboundFlight || '').toUpperCase().includes(q) ||
      item.canonicalInboundFlight.toUpperCase().includes(q);
    const matchesOut = (plan.outboundFlight || '').toUpperCase().includes(q);
    const matchesDest = (plan.destination || '').toUpperCase().includes(q);
    const matchesDestName = (plan.destinationName || '').toUpperCase().includes(q);
    const matchesOutboundGate = (plan.outboundBayGate || plan.outboundGate || '').toUpperCase().includes(q);
    const matchesInboundBayGate = item.effectiveBayGateDisplay.toUpperCase().includes(q);
    const matchesArea = item.resolvedArrivalArea.toUpperCase().includes(q);
    const matchesAssignee = (plan.staffAssigned || '').toUpperCase().includes(q);
    if (
      !matchesIn &&
      !matchesOut &&
      !matchesDest &&
      !matchesDestName &&
      !matchesOutboundGate &&
      !matchesInboundBayGate &&
      !matchesArea &&
      !matchesAssignee
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Computes filtered Action Plan items AND exact matching facet counts from the unified enriched model.
 * Guarantee: every Arrival Area filter button's badge count equals the exact visible row count when selected.
 */
export function filterAndCountEnrichedActionPlans(
  enrichedItems: EnrichedActionPlanItem[],
  criteria: ActionPlanFilterCriteria
): ActionPlanFilterAndCountResult {
  let activeCount = 0;
  let completedCount = 0;
  // Follow Up By facet: '' key = pending (not assigned yet)
  const assigneeCounts = new Map<string, number>();
  let assigneeScopedCount = 0;
  let assignedCount = 0;

  const statusAllSet = new Map<string, number>();
  for (const item of enrichedItems) {
    const status = (item.plan.statusText || 'CONNECT').trim().toUpperCase() || 'CONNECT';
    const seededAssignee = normalizeActionPlanAssignee(item.plan.staffAssigned);
    if (seededAssignee && !assigneeCounts.has(seededAssignee)) assigneeCounts.set(seededAssignee, 0);
    if (!statusAllSet.has(status)) statusAllSet.set(status, 0);

    if (item.lifecycleStatus === 'COMPLETED') {
      completedCount++;
    } else {
      activeCount++;
    }
  }

  const areaCounts: Record<ActionPlanArrivalAreaKey, number> = {
    ALPHA: 0,
    CHARLIE: 0,
    GOLF: 0,
    JULIET: 0,
    H1: 0,
    REMOTE: 0,
    CONCOURSE_D: 0,
    CONCOURSE_F: 0,
    UNMAPPED: 0,
  };
  let areaScopedCount = 0;
  let statusScopedCount = 0;

  const filteredItems: EnrichedActionPlanItem[] = [];

  for (const item of enrichedItems) {
    if (!matchesBaseCriteriaWithoutFacets(item, criteria)) continue;

    const connStatus = (item.plan.statusText || 'CONNECT').trim().toUpperCase() || 'CONNECT';
    const matchesConnStatus =
      criteria.connectionStatusFilter === 'ALL' || connStatus === criteria.connectionStatusFilter;
    const matchesArea =
      criteria.arrivalAreaFilter === 'ALL' || item.arrivalAreaKey === criteria.arrivalAreaFilter;

    if (matchesConnStatus) {
      areaCounts[item.arrivalAreaKey]++;
      areaScopedCount++;
    }

    if (matchesArea) {
      statusAllSet.set(connStatus, (statusAllSet.get(connStatus) || 0) + 1);
      statusScopedCount++;
    }

    const assigneeKey = normalizeActionPlanAssignee(item.plan.staffAssigned);
    const requestedAssignee = (criteria.assigneeFilter || ACTION_PLAN_ASSIGNEE_ALL)
      .trim()
      .toUpperCase();
    const matchesAssignee =
      requestedAssignee === ACTION_PLAN_ASSIGNEE_ALL ||
      (requestedAssignee === ACTION_PLAN_ASSIGNEE_NONE && assigneeKey === '') ||
      (requestedAssignee === ACTION_PLAN_ASSIGNEE_ANY && assigneeKey !== '') ||
      (assigneeKey !== '' && assigneeKey === requestedAssignee);

    // Assignee badge counts ignore the assignee filter itself, so every name keeps its scoped count.
    if (matchesConnStatus && matchesArea) {
      assigneeCounts.set(assigneeKey, (assigneeCounts.get(assigneeKey) || 0) + 1);
      assigneeScopedCount++;
      if (assigneeKey !== '') assignedCount++;
    }

    if (matchesConnStatus && matchesArea && matchesAssignee) {
      filteredItems.push(item);
    }
  }

  return {
    filteredItems,
    arrivalAreaCounts: {
      counts: areaCounts,
      scopedCount: areaScopedCount,
    },
    connectionStatusOptions: {
      options: Array.from(statusAllSet, ([id, count]) => ({ id, label: id, count })).sort((a, b) =>
        a.label.localeCompare(b.label)
      ),
      scopedCount: statusScopedCount,
    },
    assigneeOptions: {
      options: [
        { id: ACTION_PLAN_ASSIGNEE_ANY, label: 'Assigned', count: assignedCount },
        {
          id: ACTION_PLAN_ASSIGNEE_NONE,
          label: 'Not Assigned (Pending)',
          count: assigneeCounts.get('') || 0,
        },
        ...Array.from(assigneeCounts.entries())
          .filter(([name]) => name !== '')
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([name, count]) => ({ id: name, label: name, count })),
      ],
      scopedCount: assigneeScopedCount,
      assignedCount,
    },
    lifecycleTabCounts: {
      ACTIVE: activeCount,
      COMPLETED: completedCount,
      ALL: enrichedItems.length,
    },
  };
}
