/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type TIActionPlanStatus =
  | 'CONNECT'
  | 'MISCONNECT'
  | 'RUSH'
  | 'RUSH CON'
  | 'REINSTATE'
  | 'TBA';

export type TIRecordValidationBadge =
  | 'Eligible'
  | 'Requires Review'
  | 'Added'
  | 'Already Exists'
  | 'Invalid'
  | 'Skipped';

export interface ActionPlanActivityEntry {
  timestampGst: string;
  action: string;
  summary: string;
  actor?: string;
}

export interface ActionPlanRecord {
  id: string;
  inboundFlight: string; // e.g. "EK0236"
  sta?: string; // Scheduled Time of Arrival, e.g. "19:10/04"
  etaAta?: string; // Estimated/Actual Time of Arrival, e.g. "19:30/04"
  inboundBayGate?: string; // e.g. "F26L/B29"
  inboundGate?: string;
  inboundStand?: string;
  inboundEta?: string; // HH:mm or ISO
  origin?: string; // e.g. "ORD", "LAX"
  outboundFlight: string; // e.g. "EK0542"
  std?: string; // Scheduled Time of Departure, e.g. "21:00/04"
  etdCtd?: string; // Estimated/Actual Time of Departure, e.g. "21:00/04"
  outboundBayGate?: string; // e.g. "A06/A24"
  outboundGate?: string;
  outboundStand?: string;
  outboundEtd?: string; // HH:mm or ISO
  destination: string; // e.g. "MAA", "SIN"
  destinationName?: string;
  classF: number; // First Class Pax
  classJ: number; // Business Class Pax
  classW: number; // Premium Economy Pax
  classY: number; // Economy Class Pax
  paxCount: number; // Total Pax (F + J + W + Y)
  bags: number; // Bags quantity, e.g. 23
  connTime: string; // Connection Time text, e.g. "01:30", "00:53"
  connectionMinutes?: number;
  statusText?: string; // e.g. "CONNECT"
  remarks?: string; // e.g. "HEAVY LOAD"
  hccAction?: string;
  hccRemarks?: string;
  tccAction?: string;
  tccRemarks?: string;
  staffAssigned?: string;
  followUpRemarks?: string;
  rushPax: number;
  specialAssistance: string; // e.g. "WCHR", "VIP", "UM", "NONE"
  isIttEligible: boolean; // Inter-Terminal Transfer (e.g. T3 to T2, Concourse A to C/Bus)
  isEscortEligible: boolean; // Connection < 75 min, VIP, special assistance, or HEAVY LOAD
  status: 'VALID' | 'WARNING' | 'INVALID' | 'DUPLICATE_FLAGGED';
  validationIssues?: string[];
  source: 'ACTION_PLAN' | 'TI_DATA' | 'TELEX' | 'MANUAL';
  duplicatePreventedCount?: number;
  date: string; // YYYY-MM-DD
  updatedAtGst: string;
  createdAtGst: string;
  inboundArrivalStatus?: string;
  isArrivalArrived?: boolean;
  outboundDepartureStatus?: string;
  isDepartureDeparted?: boolean;
  lifecycleStatus?: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
  inboundTime?: string;
  inboundDateDay?: string;
  inboundOperationalDate?: string;
  outboundTime?: string;
  outboundDateDay?: string;
  outboundOperationalDate?: string;
  // Safe source traceability metadata (never contains raw telex or PII)
  sourceModule?: string;
  sourceType?: 'TI' | 'Telex';
  sourceRecordId?: string;
  sourceTimestamp?: string;
  addedAtGst?: string;
  addedBy?: string;
  sourceValidationResult?: string;
  sourceAggregateResult?: string;
  activityHistory?: ActionPlanActivityEntry[];
}

export interface CentralConnectionRecord {
  id: string;
  inboundFlight: string; // Normalized IATA, e.g. "EK0226"
  outboundFlight: string; // Normalized IATA, e.g. "EK0542"
  destination: string; // e.g. "MAA"
  destinationName?: string;
  origin?: string;
  gate: string; // e.g. "A06/A24"
  stand?: string;
  classF: number;
  classJ: number;
  classW: number;
  classY: number;
  paxCount: number;
  bags: number;
  connTime: string; // e.g. "01:30"
  connectionMinutes?: number;
  statusText: string; // e.g. "CONNECT"
  remarks: string; // e.g. "HEAVY LOAD"
  specialAssistance?: string;
  isIttEligible: boolean;
  isEscortEligible: boolean;
  date: string;
  inboundTime?: string;
  inboundDateDay?: string;
  inboundOperationalDate?: string;
  outboundTime?: string;
  outboundDateDay?: string;
  outboundOperationalDate?: string;
  matchedArrivalFlightNumber?: string;
  matchedArrivalDate?: string;
  matchedDepartureFlightNumber?: string;
  matchedDepartureDate?: string;
  matchedDepartureRecordId?: string;
  matchedDepartureGate?: string;
  matchedDepartureStand?: string;
  lifecycleReason?: string;
  updatedAtGst: string;
  lifecycleStatus?: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
  completedAtGst?: string;
  journeyDuration?: string; // e.g. "1h 35m"
  inboundStatus?: string;
  inboundCountdown?: string;
  isArrivalArrived?: boolean;
  outboundStatus?: string;
  isDepartureDeparted?: boolean;
}

export interface ConnectionLifecycleRecordAuditDetail {
  connectionId: string;
  connection: string; // e.g. "EK0573 -> EK0807 (MAA)"
  arrivalDate: string; // e.g. "08 NOV"
  departureDate: string; // e.g. "08 NOV"
  matchedArrivalRecord: string; // e.g. "EK0573 (08 NOV) - ARRIVED"
  matchedDepartureRecord: string; // e.g. "EK0807 (08 NOV) - SCHEDULED"
  lifecycleResult: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
  reason: string;
}

export interface ConnectionLifecycleAuditReport {
  totalRecords: number;
  currentlyActive: number;
  shouldBeCompleted: number;
  currentlyCompleted: number;
  incorrectlyActive: number;
  lastEvaluatedGst: string;
  details?: ConnectionLifecycleRecordAuditDetail[];
}

export interface TIDataConnection {
  outboundFlight: string;
  destination: string;
  gate: string;
  stand?: string;
  pax: number;
  isAlphaGate: boolean;
  isEchoGate: boolean;
  isIttTask: boolean;
  notes?: string;
  // Extended structured fields for Action Plan mapping & audit traceability
  sourceRecordId?: string;
  sequence?: number;
  sourceType?: 'TI' | 'Telex';
  sourceTimestamp?: string;
  inboundFlight?: string;
  origin?: string;
  sta?: string;
  etaAta?: string;
  inboundBayGate?: string;
  std?: string;
  etdCtd?: string;
  outboundBayGate?: string;
  classF?: number;
  classJ?: number;
  classW?: number;
  classY?: number;
  bags?: number;
  connTime?: string;
  connectionMinutes?: number;
  operationalDate?: string;
  rawStatusToken?: string;
  mappedStatusText?: TIActionPlanStatus;
  statusReviewRequired?: boolean;
  reviewReason?: string;
  sanitizedRemarks?: string;
  staffAssigned?: string;
  followUpRemarks?: string;
  specialAssistance?: string;
  eligibilityStatus?: 'ELIGIBLE' | 'REQUIRES_REVIEW' | 'INVALID' | 'IGNORED';
  eligibilityIssues?: string[];
  sanitizedWarning?: string;
  validationPassed?: boolean;
  isActionable?: boolean;
}

export interface TIIgnoredFlight {
  flightNumber: string;
  rawLine: string;
  reason: string;
}

export interface TIDataParsedResult {
  inboundFlight: string;
  inboundFlightDetected?: boolean;
  origin?: string;
  date: string;
  sourceType?: 'TI' | 'Telex';
  connections: TIDataConnection[];
  allAuditRecords?: TIDataConnection[];
  alphaGates: string[];
  echoGates: string[];
  detectedIttTasks: number;
  ignoredFlights: TIIgnoredFlight[];
  timestampGst: string;
}

export interface TIFieldDiff {
  fieldKey: string;
  label: string;
  oldValue: string;
  newValue: string;
  isProtectedField?: boolean;
}

export interface TIMatchEvaluation {
  sourceRecordId: string;
  badge: TIRecordValidationBadge;
  duplicateKey: string;
  existingRecord?: ActionPlanRecord;
  fieldChanges: TIFieldDiff[];
  hasUpdatedInfo: boolean;
  canSelect: boolean;
  sanitizedMessage?: string;
}

export interface TIDataRecordOverride {
  statusText?: TIActionPlanStatus;
  destination?: string;
}

export interface TIBatchPreviewSummary {
  selectedCount: number;
  readyToAddCount: number;
  alreadyExistsCount: number;
  requiresReviewCount: number;
  invalidCount: number;
}

export interface TIBatchAddResult {
  addedCount: number;
  skippedCount: number;
  duplicateCount: number;
  updatedCount: number;
  failedCount: number;
  requiresReviewCount: number;
  addedRecordIds: string[];
  skippedRecordIds: string[];
  duplicateRecordIds: string[];
  failedItems: Array<{
    sequence: number;
    flight: string;
    sourceRecordId: string;
    error: string;
  }>;
  summaryMessage: string;
}

export interface PassengerSourceAudit {
  importedFlights: number;
  validFlights: number;
  duplicateRecords: number;
  connectionRecords: number;
  ittEligibleRecords: number;
  escortEligibleRecords: number;
  passengerTotals: {
    totalPax: number;
    transitPax: number;
    rushPax: number;
    specialAssistancePax: number;
  };
}

export interface TIValidationReport {
  inboundFlight: string;
  connectionFlights: string[];
  alphaGates: string[];
  echoGates: string[];
  detectedIttTasks: number;
  ignoredFlights: Array<{
    flightNumber: string;
    reason: string;
  }>;
}

export interface DuplicateDetectionResult {
  key: string;
  inboundFlight: string;
  outboundFlight: string;
  date: string;
  destination: string;
  isDuplicate: boolean;
  existingRecordId?: string;
  actionTaken: 'Duplicate Prevented' | 'Record Updated' | 'New Record Created';
  timestampGst: string;
  details: string;
}

export interface ECCValidationReport {
  id: string;
  generatedAtGst: string;
  auditType: 'ACTION_PLAN' | 'TI_DATA' | 'DUPLICATE' | 'CONNECTION' | 'ITT' | 'ESCORT' | 'FULL';
  totalEvaluated: number;
  validRecords: number;
  warningRecords: number;
  invalidRecords: number;
  missingFlightNumbers: Array<{ recordId: string; description: string }>;
  invalidOutboundFlights: Array<{ recordId: string; flightNumber: string; reason: string }>;
  invalidGates: Array<{ recordId: string; flightNumber: string; gate: string; reason: string }>;
  duplicateConnections: Array<{ recordId: string; key: string; details: string }>;
  missingPassengerCounts: Array<{ recordId: string; flightNumber: string; details: string }>;
  invalidConnectionTimes: Array<{
    recordId: string;
    inbound: string;
    outbound: string;
    diffMinutes: number;
    reason: string;
  }>;
  recommendations: string[];
  passengerSourceAudit?: PassengerSourceAudit;
  tiValidationReport?: TIValidationReport;
}

export interface OperationalHealthMetrics {
  healthScore: number; // 0 - 100
  healthStatus: 'OPTIMAL' | 'WARNING' | 'CRITICAL';
  importScore: number; // 0 - 100
  actionPlanValidity: number; // 0 - 100
  connectionQuality: number; // 0 - 100
  ittReadiness: number; // 0 - 100
  escortReadiness: number; // 0 - 100
  lastEvaluatedGst: string;
  breakdown: {
    totalActions: number;
    activeConnections: number;
    flaggedDuplicates: number;
    activeIttTasks: number;
    activeEscortTasks: number;
  };
  diagnosticNotes: string[];
}

export interface FlightHistoryEscortMilestone {
  timeGst: string;
  milestone: string;
  status: 'COMPLETED' | 'IN_PROGRESS' | 'PENDING' | 'FLAGGED';
  officer?: string;
  notes?: string;
}

export interface FlightHistoryAuditTrailItem {
  timestampGst: string;
  event: string;
  operator: string;
  detail: string;
}

export interface FlightHistoryECCAnalysis {
  flightNumber: string;
  date: string;
  masterRecordId?: string;
  masterGate?: string;
  masterStand?: string;
  masterStatus?: string;
  masterSource?: string;
  journeyScore: number; // 0 - 100
  operationalCompleteness: number; // 0 - 100
  missingEvents: string[];
  connectionsValidatedCount: number;
  ittRecordsCount: number;
  futureIttRecords?: Array<{
    outboundFlight: string;
    destination: string;
    recordId: string;
    gate: string;
    stand: string;
    status: string;
  }>;
  escortTimeline: FlightHistoryEscortMilestone[];
  auditTrail: FlightHistoryAuditTrailItem[];
  eccRecommendations: string[];
  lastEvaluatedGst: string;
}

export type ECCEventType =
  | 'Action Plan Imported'
  | 'Action Plan Cleared'
  | 'TI Imported'
  | 'TI Record Selected'
  | 'Add to Action Plan Requested'
  | 'Action Plan Record Created'
  | 'Duplicate Prevented'
  | 'Existing Action Plan Record Updated'
  | 'Record Skipped'
  | 'Batch Completed'
  | 'Connection Created'
  | 'ITT Created'
  | 'Escort Created'
  | 'Flight History Updated'
  | 'Audit Executed'
  | 'Diagnostic Warning';

export interface ECCAuditLog {
  id: string;
  eventType: ECCEventType;
  details: string;
  flightNumber?: string;
  recordKey?: string;
  timestampGst: string;
  severity: 'INFO' | 'SUCCESS' | 'WARNING' | 'CRITICAL';
  meta?: Record<string, any>;
}
