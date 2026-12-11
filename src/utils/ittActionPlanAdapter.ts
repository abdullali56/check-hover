/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ActionPlanRecord, CentralConnectionRecord } from '../types/eccOperations';
import { DxbRawFlight } from '../types/flight';
import {
  IttConnectionRecord,
  IttGateArea,
  IttMacsParseResult,
} from '../types/ittConverter';
import {
  ECCOperationsService,
  normalizeFlightNumber,
  parseBayGate,
} from '../services/eccOperationsService';
import {
  IttAreaAssignmentService,
  normalizeIttFlightNumber,
} from '../services/ittConnectionCalculationService';
import {
  ActionPlanArrivalAreaLabel,
  EnrichedActionPlanItem,
  enrichActionPlanRecords,
} from './actionPlanArrivalEnrichment';
import {
  findLiveFlightForOperationalLeg,
  formatClockOrPlaceholder,
  resolveActionPlanLegDate,
} from './flightActionPlanSelector';
import {
  cleanGateOrStand,
  formatDxbTime,
  getCurrentDxbDateString,
  isCompletedFlight,
  resolveMasterFlightOperationalDetails,
} from './flightUtils';

export interface IttActionPlanRow {
  planId: string;
  recordId: string;
  plan: ActionPlanRecord;
  enriched: EnrichedActionPlanItem;
  inboundFlight: string;
  inboundOrigin: string;
  inboundBayGate: string;
  inboundStand: string;
  inboundGate: string;
  arrivalArea: ActionPlanArrivalAreaLabel;
  inboundTimingDisplay: string;
  outboundFlight: string;
  destination: string;
  outboundGate: string;
  outboundStand: string;
  gateArea: IttGateArea;
  departureTime: string;
  classF: number;
  classJ: number;
  classW: number;
  classY: number;
  totalPax: number;
  bags: number;
  connTime: string;
  connectionMinutes?: number;
  statusText: string;
  remarks: string;
  isIttEligible: boolean;
  isEscortEligible: boolean;
  isTightConnect: boolean;
  isCompleted: boolean;
  isIncompleteGate: boolean;
  operationalDateIso: string;
}

/**
 * Resolves Action Plan records enriched with live arrivals and live departures
 * into clean view/selection rows for ITT Bus to Teams Converter.
 */
export function buildIttActionPlanRows(
  actionPlans: ActionPlanRecord[],
  liveFlights: DxbRawFlight[] = [],
  nowMs: number = Date.now()
): IttActionPlanRow[] {
  if (!Array.isArray(actionPlans) || actionPlans.length === 0) {
    return [];
  }

  let connectionRecords: CentralConnectionRecord[] = [];
  try {
    connectionRecords = ECCOperationsService.getConnectionRecords(liveFlights);
  } catch {
    connectionRecords = [];
  }

  const connectionRecordMap = new Map<string, CentralConnectionRecord>();
  for (const conn of connectionRecords) {
    const key = `${conn.inboundFlight}|${conn.outboundFlight}|${conn.destination}`;
    connectionRecordMap.set(key, conn);
  }

  const enrichedItems = enrichActionPlanRecords(actionPlans, liveFlights, connectionRecordMap);

  return enrichedItems.map((item) => {
    const { plan, matchedConn } = item;
    const fallbackAnchor =
      (plan.date && /^\d{4}-\d{2}-\d{2}$/.test(plan.date.trim()) && plan.date.trim()) ||
      getCurrentDxbDateString();

    const outboundDate = resolveActionPlanLegDate(
      plan.std || plan.etdCtd || plan.outboundEtd,
      plan.outboundDateDay,
      plan.date,
      fallbackAnchor
    );

    const liveOutbound = findLiveFlightForOperationalLeg(
      plan.outboundFlight,
      outboundDate.isoDate,
      'D',
      liveFlights,
      nowMs
    );

    const parsedOutBayGate = parseBayGate(plan.outboundBayGate);
    const liveDetails = liveOutbound ? resolveMasterFlightOperationalDetails(liveOutbound, nowMs) : null;

    const rawOutGate = cleanGateOrStand(
      (liveDetails && liveDetails.gate !== 'Unassigned' ? liveDetails.gate : '') ||
        liveOutbound?.gateNumber ||
        matchedConn?.matchedDepartureGate ||
        plan.outboundGate ||
        parsedOutBayGate.gate
    );
    const rawOutStand = cleanGateOrStand(
      liveDetails?.stand ||
        liveOutbound?.aircraftParkingPosition ||
        matchedConn?.matchedDepartureStand ||
        plan.outboundStand ||
        parsedOutBayGate.stand
    );

    const outboundGate =
      rawOutGate && rawOutGate !== '—' && rawOutGate.toUpperCase() !== 'UNASSIGNED'
        ? rawOutGate.toUpperCase()
        : rawOutStand && rawOutStand !== '—' && rawOutStand.toUpperCase() !== 'UNASSIGNED'
          ? rawOutStand.toUpperCase()
          : 'TBA';

    const outboundStand =
      rawOutStand && rawOutStand !== '—' && rawOutStand.toUpperCase() !== 'UNASSIGNED'
        ? rawOutStand.toUpperCase()
        : '';

    const gateArea = IttAreaAssignmentService.resolveGateArea(outboundGate, outboundStand);
    const isIncompleteGate =
      outboundGate === 'TBA' ||
      outboundGate === 'A' ||
      outboundGate === 'B' ||
      outboundGate === 'C';

    const liveEtd = liveOutbound?.estimatedOffBlockTime
      ? formatDxbTime(liveOutbound.estimatedOffBlockTime)
      : '';
    const liveStd = liveOutbound?.scheduledoffblockTime
      ? formatDxbTime(liveOutbound.scheduledoffblockTime)
      : '';
    const departureTime =
      (liveEtd && liveEtd !== '--:--' ? liveEtd : '') ||
      (liveStd && liveStd !== '--:--' ? liveStd : '') ||
      (() => {
        const planEtd = formatClockOrPlaceholder(plan.etdCtd || plan.outboundEtd);
        if (planEtd !== '--:--') return planEtd;
        const planStd = formatClockOrPlaceholder(plan.std);
        return planStd !== '--:--' ? planStd : '--:--';
      })();

    const rawF = Math.max(0, Math.round(plan.classF || 0));
    const rawJ = Math.max(0, Math.round(plan.classJ || 0));
    const rawW = Math.max(0, Math.round(plan.classW || 0));
    const rawY = Math.max(0, Math.round(plan.classY || 0));
    const cabinSum = rawF + rawJ + rawW + rawY;
    const totalPax = Math.max(0, Math.round(plan.paxCount || cabinSum));
    const classY = cabinSum === 0 && totalPax > 0 ? totalPax : rawY;

    const inboundFlight = normalizeIttFlightNumber(
      item.canonicalInboundFlight || plan.inboundFlight
    );
    const outboundFlight = normalizeIttFlightNumber(
      item.canonicalOutboundFlight || plan.outboundFlight
    );

    const inboundOrigin = (
      plan.origin ||
      item.matchedLiveArrival?.origin_iata ||
      ''
    )
      .trim()
      .toUpperCase();

    const destination = (
      liveOutbound?.destination_iata ||
      plan.destination ||
      ''
    )
      .trim()
      .toUpperCase();

    const isDepartureCompleted = Boolean(
      matchedConn?.isDepartureDeparted ||
        plan.isDepartureDeparted ||
        (liveOutbound && isCompletedFlight(liveOutbound))
    );
    const isCompleted =
      item.lifecycleStatus === 'COMPLETED' ||
      (item.isArrivalCompleted && isDepartureCompleted);

    const isTightConnect = Boolean(
      plan.connTime === '00:53' ||
        (plan.connectionMinutes !== undefined && plan.connectionMinutes < 60) ||
        (plan.remarks &&
          plan.remarks.toUpperCase().includes('HEAVY') &&
          (plan.connectionMinutes ?? 999) <= 75)
    );

    return {
      planId: plan.id,
      recordId: `ap-${plan.id}`,
      plan,
      enriched: item,
      inboundFlight: inboundFlight || normalizeFlightNumber(plan.inboundFlight),
      inboundOrigin,
      inboundBayGate: item.effectiveBayGateDisplay || '—',
      inboundStand: item.effectiveStand || '',
      inboundGate: item.effectiveGate || '',
      arrivalArea: item.resolvedArrivalArea,
      inboundTimingDisplay: item.effectiveEtaAta || item.effectiveSta || '—',
      outboundFlight: outboundFlight || normalizeFlightNumber(plan.outboundFlight),
      destination,
      outboundGate,
      outboundStand,
      gateArea,
      departureTime,
      classF: rawF,
      classJ: rawJ,
      classW: rawW,
      classY,
      totalPax: cabinSum > 0 ? cabinSum : totalPax,
      bags: Math.max(0, Math.round(plan.bags || 0)),
      connTime: plan.connTime || '—',
      connectionMinutes: plan.connectionMinutes,
      statusText: item.effectiveStatusBadgeText || plan.statusText || 'CONNECT',
      remarks: plan.remarks || '',
      isIttEligible: Boolean(plan.isIttEligible),
      isEscortEligible: Boolean(plan.isEscortEligible),
      isTightConnect,
      isCompleted,
      isIncompleteGate,
      operationalDateIso: item.inboundOperationalDateIso || fallbackAnchor,
    };
  });
}

/**
 * Converts selected Action Plan rows into an IttMacsParseResult consumed by
 * IttBusTeamsConverterTool (summary cards, area tabs, flight cards, and Teams output).
 */
export function buildIttParseResultFromActionPlanRows(
  selectedRows: IttActionPlanRow[]
): {
  parseResult: IttMacsParseResult | null;
  distinctInboundFlights: string[];
} {
  if (!selectedRows || selectedRows.length === 0) {
    return {
      parseResult: null,
      distinctInboundFlights: [],
    };
  }

  const seenIds = new Set<string>();
  const uniqueRows: IttActionPlanRow[] = [];
  for (const row of selectedRows) {
    if (!row || !row.recordId || seenIds.has(row.recordId)) continue;
    seenIds.add(row.recordId);
    uniqueRows.push(row);
  }

  const first = uniqueRows[0];
  const primaryInbound = first.inboundFlight || 'Inbound Flight Not Available';
  const distinctInboundFlights = Array.from(
    new Set(uniqueRows.map((r) => r.inboundFlight).filter(Boolean))
  );

  const records: IttConnectionRecord[] = uniqueRows.map((row, index) => {
    const seated = row.classF + row.classJ + row.classW + row.classY;
    return {
      recordId: row.recordId,
      sourceRowStart: index + 1,
      sourceRowEnd: index + 1,
      inboundFlight: row.inboundFlight,
      outboundFlight: row.outboundFlight,
      destination: row.destination,
      departureToken: row.departureTime !== '--:--' ? `S${row.departureTime.replace(':', '')}` : '',
      departureTime: row.departureTime,
      gate: row.outboundGate,
      gateArea: row.gateArea,
      serviceCode: row.isIttEligible ? 'ITT' : '',
      firstClass: row.classF,
      businessClass: row.classJ,
      classCAlias: 0,
      premiumEconomy: row.classW,
      economyClass: row.classY,
      infantCount: 0,
      childCount: 0,
      seatedPassengerTotal: seated,
      totalPassengerCount: seated,
      baggageCount: row.bags,
      status: row.statusText,
      remarks: row.remarks,
      isValid: true,
      isIncompleteGate: row.isIncompleteGate,
      validationErrors: [],
      rawLines: [
        `${row.outboundFlight} ${row.destination} ${row.departureTime} ${row.outboundGate}`.trim(),
      ],
    };
  });

  const aGateCount = IttAreaAssignmentService.filterRecordsForArea(records, 'A').length;
  const bGateCount = IttAreaAssignmentService.filterRecordsForArea(records, 'B').length;
  const cGateCount = IttAreaAssignmentService.filterRecordsForArea(records, 'C').length;
  const echoGateCount = IttAreaAssignmentService.filterRecordsForArea(records, 'ECHO').length;

  return {
    distinctInboundFlights,
    parseResult: {
      inboundFlight: primaryInbound,
      inboundOrigin: first.inboundOrigin || undefined,
      inboundStand: first.inboundStand || undefined,
      inboundGate: first.inboundGate || undefined,
      inboundArrivalTime:
        first.inboundTimingDisplay && first.inboundTimingDisplay !== '—'
          ? first.inboundTimingDisplay
          : undefined,
      inboundDate: first.operationalDateIso,
      inboundFlightDetected: Boolean(first.inboundFlight),
      records,
      warnings: [],
      parsedOutboundCount: records.length,
      duplicateRecordsSkipped: 0,
      allGateCount: records.length,
      aGateCount,
      bGateCount,
      cGateCount,
      echoGateCount,
      continuationLinesJoined: 0,
      malformedSkipped: 0,
      missingGates: records.filter((r) => r.isIncompleteGate).length,
      invalidTimes: records.filter((r) => r.departureTime === '--:--').length,
      noPaxCount: records.filter((r) => r.totalPassengerCount === 0).length,
    },
  };
}
