/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type ChildCountMode = 'additionalToSeatedTotal' | 'alreadyIncludedInEconomy';
export type PaxParsingMode = 'legacyExcelCompatible' | 'standard';
export type IttGateArea = 'ALL' | 'A' | 'B' | 'C' | 'ALPHA' | 'ECHO' | 'OTHER';

export type IttMovementStatus = 'WAITING' | 'RELEASED' | 'ARRIVED';
export type IttBusRouteArea = 'A' | 'C';
export type IttBusTab = 'ALL' | 'A' | 'C';

/**
 * Centralized Single Source of Truth Model for an ITT connection flight.
 * All row displays, area subtotals, header totals, Teams messages,
 * and diagnostic views consume this exact structured numeric data.
 */
export interface IttConnectionRecord {
  recordId: string;
  sourceRowStart: number;
  sourceRowEnd: number;
  inboundFlight: string;
  outboundFlight: string;
  destination: string;
  departureToken: string;
  departureTime: string;
  gate: string;
  gateArea: IttGateArea;
  serviceCode: string;
  firstClass: number;
  businessClass: number; // J-value + C-value alias
  classCAlias: number;   // Original C count for audit
  premiumEconomy: number;
  economyClass: number;
  infantCount: number;
  childCount: number;
  seatedPassengerTotal: number;
  totalPassengerCount: number;
  baggageCount: number;
  status: string;
  movementStatus?: IttMovementStatus;
  releasedAt?: string;
  arrivedAt?: string;
  routeFrom?: IttBusRouteArea;
  routeTo?: IttBusRouteArea;
  remarks: string;
  isValid: boolean;
  isIncompleteGate: boolean;
  validationErrors: string[];
  rawLines: string[];
}

// Backward-compatibility alias for IttParsedFlightRecord
export type IttParsedFlightRecord = IttConnectionRecord;

export interface IttValidationWarning {
  sequence: number;
  flight: string;
  reason: string;
}

export interface IttMacsParseResult {
  inboundFlight: string;
  inboundFlightNumber?: string;
  inboundDate?: string;
  inboundOrigin?: string;
  inboundStand?: string;
  inboundArrivalTime?: string;
  inboundGate?: string;
  inboundPax?: number;
  inboundFlightDetected: boolean;
  records: IttConnectionRecord[];
  warnings: IttValidationWarning[];
  parsedOutboundCount: number;
  duplicateRecordsSkipped: number;
  allGateCount: number;
  aGateCount: number;
  bGateCount: number;
  cGateCount: number;
  echoGateCount: number;
  continuationLinesJoined: number;
  malformedSkipped: number;
  missingGates: number;
  invalidTimes: number;
  noPaxCount: number;
}

export interface IttAreaCalculationSummary {
  area: string;
  records: IttConnectionRecord[];
  visibleCount: number;
  totalSeatedPax: number;
  totalInfants: number;
  totalChildren: number;
  totalPax: number;
  headerTotal: number;
  rowSum: number;
  difference: number;
  isInvariantValid: boolean;
  teamsMessage: string;
}

export interface IttConverterState {
  rawInput: string;
  busNumber: string;
  releasedTime: string;
  selectedTab: IttBusTab;
  manualEdits: {
    ALL: string;
    A: string;
    C: string;
  };
  isModified: {
    ALL: boolean;
    A: boolean;
    C: boolean;
  };
  parsingMode: PaxParsingMode;
  childCountMode: ChildCountMode;
}
