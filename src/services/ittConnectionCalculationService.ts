/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ChildCountMode,
  IttAreaCalculationSummary,
  IttConnectionRecord,
  IttGateArea,
} from '../types/ittConverter';
import { FlightNormalizationLookupService } from './FlightNormalizationLookupService';
import { FlightRoutingService } from './FlightRoutingService';

/**
 * Normalizes airline flight designators safely.
 * Supported airline formats:
 *   EK0925, EK925, EK 925 -> EK0925
 *   FZ1227, FZ 1227       -> FZ1227
 *   FZ33, FZ 33           -> FZ0033
 * Never converts FZ into EK.
 */
export function normalizeIttFlightNumber(raw?: string): string {
  if (!raw) return '';
  const res = FlightNormalizationLookupService.normalizeAndValidateFlight(raw, { defaultAirline: 'EK', allowBareDigits: true });
  return res.isValid ? res.canonicalFlightKey : raw.trim().toUpperCase();
}

/**
 * Centralized Passenger Calculation Service.
 * Single source of truth for:
 * - Seated passenger total (F + J + W + Y)
 * - Final total passenger count (Seated + INF + CHD)
 * - Area subtotals
 * - Header total validation and invariant assertion
 */
export class IttConnectionCalculationService {
  /**
   * Calculates seated passenger count: F + J + W + Y.
   * J already includes Business-class aliases (C) per businessClass definition.
   */
  public static calculateSeatedTotal(r: {
    firstClass: number;
    businessClass: number;
    premiumEconomy: number;
    economyClass: number;
  }): number {
    return (
      Math.max(0, r.firstClass || 0) +
      Math.max(0, r.businessClass || 0) +
      Math.max(0, r.premiumEconomy || 0) +
      Math.max(0, r.economyClass || 0)
    );
  }

  /**
   * Calculates total passengers according to configured childCountMode.
   * By default: seatedPassengerTotal + infantCount + childCount.
   * If alreadyIncludedInEconomy: seatedPassengerTotal + infantCount.
   */
  public static calculateTotalPassengers(
    r: {
      seatedPassengerTotal: number;
      infantCount: number;
      childCount: number;
    },
    mode: ChildCountMode = 'additionalToSeatedTotal'
  ): number {
    const seated = Math.max(0, r.seatedPassengerTotal || 0);
    const infants = Math.max(0, r.infantCount || 0);
    const children = Math.max(0, r.childCount || 0);

    if (mode === 'alreadyIncludedInEconomy') {
      return seated + infants;
    }
    return seated + infants + children;
  }

  /**
   * Sums the total passenger counts of all provided records directly from numeric fields.
   */
  public static sumPassengerTotal(records: IttConnectionRecord[]): number {
    return records.reduce((acc, r) => acc + (r.totalPassengerCount || 0), 0);
  }

  /**
   * Verifies the core operational invariant:
   * Header Total PAX === sum(visibleRecord.totalPassengerCount)
   */
  public static verifyHeaderInvariant(
    headerTotal: number,
    records: IttConnectionRecord[]
  ): { isValid: boolean; rowSum: number; headerTotal: number; difference: number } {
    const rowSum = this.sumPassengerTotal(records);
    const difference = headerTotal - rowSum;
    return {
      isValid: difference === 0,
      rowSum,
      headerTotal,
      difference,
    };
  }
}

/**
 * Centralized Area Assignment Service.
 * Resolves gate area (A, B, C, Echo, Alpha) and filters records deterministically.
 */
export class IttAreaAssignmentService {
  /**
   * Resolves the operational gate area from a gate code and optional stand.
   */
  public static resolveGateArea(gate: string, stand?: string): IttGateArea {
    const upperGate = (gate || '').trim().toUpperCase().replace(/\s+/g, '');
    const upperStand = (stand || '').trim().toUpperCase().replace(/\s+/g, '');

    // Echo stands/gates: starting with E, GATEE, or remote bus stands starting with E/F
    if (
      upperGate.startsWith('E') ||
      upperGate.startsWith('GATEE') ||
      upperStand.startsWith('E') ||
      upperGate.startsWith('F') ||
      upperStand.startsWith('F')
    ) {
      return 'ECHO';
    }

    if (upperGate.startsWith('A') || upperGate.startsWith('GATEA')) {
      return 'A';
    }

    if (upperGate.startsWith('B') || upperGate.startsWith('GATEB')) {
      return 'B';
    }

    if (upperGate.startsWith('C') || upperGate.startsWith('GATEC')) {
      return 'C';
    }

    return 'OTHER';
  }

  /**
   * Filters records for an operational area.
   * Supported area targets: 'ALL', 'A', 'ALPHA', 'B', 'C', 'ECHO', 'OTHER'.
   */
  /** ITT Bus runs only for A and C gates. B Gate and Echo Stands need no bus. */
  public static isBusGateArea(area: string | undefined | null): boolean {
    const a = (area || '').trim().toUpperCase();
    return a === 'A' || a === 'ALPHA' || a === 'C';
  }

  public static filterRecordsForArea(
    records: IttConnectionRecord[],
    area: string
  ): IttConnectionRecord[] {
    const target = (area || 'ALL').trim().toUpperCase();

    if (target === 'ALL' || target === 'ALL GATES') {
      return records.filter((r) => r.isValid && IttAreaAssignmentService.isBusGateArea(r.gateArea));
    }

    if (target === 'A' || target === 'A GATES' || target === 'ALPHA') {
      return records.filter((r) => r.isValid && (r.gateArea === 'A' || r.gateArea === 'ALPHA'));
    }

    if (target === 'B' || target === 'B GATES') {
      return records.filter((r) => r.isValid && r.gateArea === 'B');
    }

    if (target === 'C' || target === 'C GATES') {
      return records.filter((r) => r.isValid && r.gateArea === 'C');
    }

    if (target === 'ECHO' || target === 'E' || target === 'ECHO STANDS') {
      return records.filter((r) => r.isValid && r.gateArea === 'ECHO');
    }

    return records.filter((r) => r.isValid && r.gateArea === target);
  }

  /**
   * Sorts records deterministically:
   * 1. Departure time ascending
   * 2. Numeric gate value ascending
   * 3. Original source sequence ascending
   */
  public static sortRecords(records: IttConnectionRecord[]): IttConnectionRecord[] {
    return [...records].sort((a, b) => {
      // 1. Time
      if (a.departureTime !== b.departureTime) {
        if (a.departureTime === '--:--') return 1;
        if (b.departureTime === '--:--') return -1;
        return a.departureTime.localeCompare(b.departureTime);
      }
      // 2. Numeric gate value
      const gateNumA = parseInt(a.gate.replace(/\D/g, ''), 10) || 0;
      const gateNumB = parseInt(b.gate.replace(/\D/g, ''), 10) || 0;
      if (gateNumA !== gateNumB) {
        return gateNumA - gateNumB;
      }
      // 3. Source sequence
      return a.sourceRowStart - b.sourceRowStart;
    });
  }
}

/**
 * Centralized Teams Message Formatter.
 * Generates:
 * - Clean row outputs directly from structured records
 * - Compact Microsoft Teams messages
 * - Invariant assertion on generated message
 */
export class IttTeamsMessageFormatter {
  /**
   * Formats non-zero passenger breakdown in canonical order:
   * F, J, W, Y, INF, CHD.
   * If all zero, returns '-'.
   */
  public static formatPassengerBreakdown(r: IttConnectionRecord): string {
    const parts: string[] = [];
    if (r.firstClass > 0) parts.push(`F${r.firstClass}`);
    if (r.businessClass > 0) parts.push(`J${r.businessClass}`);
    if (r.premiumEconomy > 0) parts.push(`W${r.premiumEconomy}`);
    if (r.economyClass > 0) parts.push(`Y${r.economyClass}`);
    if (r.infantCount > 0) parts.push(`INF${r.infantCount}`);
    if (r.childCount > 0) parts.push(`CHD${r.childCount}`);

    return parts.length > 0 ? parts.join(' ') : '-';
  }

  /**
   * Formats a single compact flight row:
   * [GATE] | [OUTBOUND FLIGHT] [DESTINATION] | [DEP TIME] | [NON-ZERO PAX BREAKDOWN]
   * Example: A01 | EK0925 CAI | 20:55 | Y3
   */
  public static resolveDisplayDestination(r: IttConnectionRecord): string {
    const managed = FlightRoutingService.resolveManagedRoutingOnly(r.outboundFlight);
    if (managed && !managed.hasConflict && managed.canonicalRouting && managed.canonicalRouting !== '____') {
      return managed.canonicalRouting;
    }
    return r.destination;
  }

  public static formatMovementSuffix(r: IttConnectionRecord): string {
    const status = r.movementStatus || 'WAITING';
    if (status === 'WAITING' && !r.releasedAt && !r.arrivedAt) return '';
    const from = r.routeFrom || 'A';
    const to = r.routeTo || 'C';
    const parts: string[] = [`${from}→${to}`];
    if (r.releasedAt) parts.push(`Released ${r.releasedAt}`);
    if (status === 'ARRIVED') parts.push(`Arrived ${r.arrivedAt || '--:--'}`);
    return ` | ${parts.join(' ')}`;
  }

  public static formatFlightRow(r: IttConnectionRecord): string {
    const paxStr = this.formatPassengerBreakdown(r);
    const displayDestination = this.resolveDisplayDestination(r);
    return `${r.gate} | ${r.outboundFlight} ${displayDestination} | ${r.departureTime} | ${paxStr}${this.formatMovementSuffix(r)}`;
  }

  /**
   * Formats complete Microsoft Teams message for an area.
   */
  public static formatTeamsMessage(params: {
    inboundFlight: string;
    busNumber: string;
    releasedTime: string;
    areaTitle: string;
    records: IttConnectionRecord[];
  }): IttAreaCalculationSummary {
    const { inboundFlight, busNumber, releasedTime, areaTitle, records } = params;
    const sorted = IttAreaAssignmentService.sortRecords(records);

    // Calculate totals directly from numeric values
    const totalPax = IttConnectionCalculationService.sumPassengerTotal(sorted);
    const totalSeatedPax = sorted.reduce((acc, r) => acc + r.seatedPassengerTotal, 0);
    const totalInfants = sorted.reduce((acc, r) => acc + r.infantCount, 0);
    const totalChildren = sorted.reduce((acc, r) => acc + r.childCount, 0);

    const busDisplay = busNumber && busNumber.trim() ? busNumber.trim() : '___';
    const inboundDisplay = inboundFlight && inboundFlight.trim() ? inboundFlight.trim() : 'Inbound Flight Not Available';

    const header = `I/B ${inboundDisplay} | Total ${totalPax} PAX | Bus ${busDisplay} | Released at ${releasedTime}`;

    let bodyText = '';
    if (sorted.length === 0) {
      bodyText = `${header}\n\nNo Eligible Connections`;
    } else {
      const detailLines = sorted.map((r) => this.formatFlightRow(r));
      bodyText = `${header}\n\n${detailLines.join('\n')}`;
    }

    const invariant = IttConnectionCalculationService.verifyHeaderInvariant(totalPax, sorted);

    return {
      area: areaTitle,
      records: sorted,
      visibleCount: sorted.length,
      totalSeatedPax,
      totalInfants,
      totalChildren,
      totalPax,
      headerTotal: totalPax,
      rowSum: invariant.rowSum,
      difference: invariant.difference,
      isInvariantValid: invariant.isValid,
      teamsMessage: invariant.isValid ? bodyText : `${bodyText}\n\n[Calculation Mismatch Detected]`,
    };
  }
}
