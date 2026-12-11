/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type BugSeverity =
  | 'LOW'
  | 'MEDIUM'
  | 'HIGH'
  | 'CRITICAL'
  | 'Low'
  | 'Medium'
  | 'High'
  | 'Critical';

export type BugStatus =
  | 'Open'
  | 'Analyzing'
  | 'Fix Proposed'
  | 'Testing'
  | 'Verified'
  | 'Closed'
  | 'Rejected'
  | 'Reopened';

export interface LockedRule {
  ruleId: string;
  name: string;
  description: string;
  module: string;
  potentialImpact: string;
  createdAt: string;
  isReadOnly: boolean;
  active: boolean;
}

export interface BugLog {
  id?: string;
  bugId: string;
  title?: string;
  date: string;
  time: string;
  module: string;
  component: string;
  input: string;
  inputData?: string;
  expectedResult: string;
  actualResult: string;
  rootCause: string;
  conflictingRuleId?: string;
  severity: BugSeverity;
  status: BugStatus;
  createdDate: string;
  createdAt?: string;
  lastUpdated: string;
  timesReported: number;
  timesReproduced: number;
  timesFixed: number;
  timesReopened: number;
  recommendedFix?: string;
  confidenceLevel?: number;
  snapshotState?: Record<string, any>;
  history?: {
    timesReported: number;
    timesReproduced: number;
    timesFixed: number;
    timesReopened: number;
  };
}

export interface ImprovementLog {
  id?: string;
  improvementId: string;
  title: string;
  description: string;
  module: string;
  status: 'Requested' | 'Planned' | 'Implemented' | 'Rejected';
  requestedBy: string;
  createdAt: string;
  requestedAt?: string;
  updatedAt: string;
}

export interface ChangeLog {
  id?: string;
  changeId: string;
  version: string;
  date: string;
  time: string;
  module: string;
  reason: string;
  modifiedFeatures: string | string[];
  verificationResult: 'PASS' | 'FAIL' | 'PENDING';
  verifiedBy: string;
  diffSummary?: string;
}

export interface RegressionRule {
  id?: string;
  ruleId: string;
  linkedBugId: string;
  associatedBugId?: string;
  fixedIssue: string;
  protectionRule: string;
  module: string;
  createdAt: string;
  status: 'ACTIVE' | 'WARNING' | 'TRIGGERED';
  violationCount: number;
  lastTestedAt?: string;
  testSuiteAssertion?: string;
}

export interface VerificationTestItem {
  testName: string;
  status: 'PASS' | 'FAIL';
  message: string;
}

export interface VerificationResult {
  id?: string;
  verificationId: string;
  testName: string;
  testInputs: string;
  expectedOutput: string;
  actualOutput: string;
  result: 'PASS' | 'FAIL';
  status?: 'PASS' | 'FAIL';
  testDate: string;
  timestamp?: string;
  tester: string;
  module: string;
  executionTimeMs?: number;
  details?: string;
  executedTests?: VerificationTestItem[];
}

export interface ThemeDiagnostic {
  id?: string;
  diagnosticId: string;
  componentName: string;
  currentColor: string;
  expectedToken: string;
  result: 'PASS' | 'LEAKAGE_DETECTED' | 'FIXED';
  details: string;
  recommendation?: string;
  lastScanned: string;
}

export interface AutoPairDiagnostic {
  id?: string;
  diagnosticId: string;
  inputPair?: string;
  inputToken?: string;
  detectedType: 'DESTINATION_CODES' | 'FLIGHT_NUMBERS' | 'MIXED' | 'UNKNOWN';
  detectedClassification?: string;
  assignedField?: string;
  assignedPage?: string;
  flightPlacardOverwritten?: boolean;
  destinationResolved: string;
  flightsTouched: boolean;
  result: 'PASS' | 'FAIL' | 'CORRECT_ROUTING';
  notes: string;
  timestamp: string;
}

export interface SystemHealth {
  id?: string;
  healthId: string;
  status: 'OPTIMAL' | 'WARNING' | 'DEGRADED';
  openBugsCount: number;
  resolvedBugsCount: number;
  lockedRulesCount: number;
  regressionAlertsCount: number;
  themeCompliancePct: number;
  lastAuditTimestamp: string;
  lastAuditSummary?: string;
}

export interface AdminAction {
  id?: string;
  actionId: string;
  adminUser: string;
  actionType: 'ANALYZE' | 'FIX' | 'VERIFY' | 'CLOSE' | 'REOPEN' | 'ROLLBACK' | 'OVERRIDE' | 'SNAPSHOT';
  targetId: string;
  details: string;
  timestamp: string;
}

export interface ComponentSnapshot {
  id?: string;
  screenshotId: string;
  componentName: string;
  activeTheme: string;
  inputValues: string;
  outputValues: string;
  systemVersion: string;
  timestamp: string;
  rawState?: Record<string, any>;
}

export interface PrintDiagnostic {
  diagnosticId: string;
  featureName: string;
  expectedBehavior: string;
  actualStatus: string;
  result: 'PASS' | 'FAIL';
  details: string;
  verifiedAt: string;
}

export interface StaleFlightDataLog {
  id: string;
  type: 'Stale Flight Data';
  flightNumber: string;
  gate: string;
  source: string;
  timestamp: string;
  userSession: string;
  ageSeconds: number;
}

export interface FlightLookupErrorDetail {
  id: string;
  user: string;
  flightNumber: string;
  expectedGate: string;
  returnedGate: string;
  expectedDestination: string;
  returnedDestination: string;
  sourceDataset: string;
  timestamp: string;
  errorType: 'DESTINATION_MISMATCH' | 'GATE_MISMATCH' | 'MISSING_MAPPING' | 'INVALID_CODE';
}

export interface ComprehensiveFlightValidationReport {
  scannedAt: string;
  totalScanned: number;
  arrivalsCount: number;
  departuresCount: number;
  placardsCount: number;
  autoPlacardCount: number;
  pagingPlacardCount: number;
  status: 'HEALTHY' | 'WARNING' | 'CRITICAL';
  accuracyRate: number;
  incorrectDestinations: Array<{
    flightNumber: string;
    returnedDest: string;
    expectedDest: string;
    context: 'Arrivals' | 'Departures' | 'Placards' | 'Auto Placard' | 'Paging Placard';
  }>;
  incorrectGates: Array<{
    flightNumber: string;
    returnedGate: string;
    expectedGate: string;
    context: 'Arrivals' | 'Departures' | 'Placards' | 'Auto Placard' | 'Paging Placard';
  }>;
  missingFlightMappings: Array<{
    flightNumber: string;
    context: 'Arrivals' | 'Departures' | 'Placards' | 'Auto Placard' | 'Paging Placard';
    reason: string;
  }>;
  duplicateMappings: Array<{
    flightNumber: string;
    destinations: string[];
    context: string;
  }>;
  summary: string;
}

export interface FlightDiagnosticsState {
  currentDataSource: string;
  lastRefreshTime: string;
  lastSuccessfulSync: string;
  activeFeedRecords: number;
  cachedRecords: number;
  failedLookups: number;
  connectionStatus: 'Live' | 'Syncing' | 'Disconnected' | 'Stale Data';
}

export type GateSyncStatusBadge = '✅ Synced' | '🔄 Updated' | '⚠ Stale' | '🔒 Locked';

export interface GateSyncLogEntry {
  id: string;
  type: 'Gate Synchronization Issue' | 'Record Consistency Failure';
  flightNumber: string;
  recordId?: string;
  destination?: string;
  placardType: string;
  feedGate: string;
  showHistoryGate?: string;
  placardGate: string;
  feedUtcTimestamp: string;
  convertedDxbTimestamp: string;
  currentDxbTime: string;
  source: string;
  actionTaken: 'Gate Auto Updated' | 'Gate Locked (Misconnect)' | 'Gate Flagged Stale' | 'Gate Synced' | 'Re-sync using Show History Record';
  status: GateSyncStatusBadge;
  timestamp: number;
}

export interface GateValidationItem {
  flightNumber: string;
  placardGate: string;
  feedGate: string;
  placardType: string;
  context: 'Destination Placard' | 'Paging Placard' | 'Auto Placard' | 'Saved Arrangements';
  feedUtcTime?: string;
  feedDxbTime?: string;
  status: GateSyncStatusBadge;
  details?: string;
}

export interface GateValidationReport {
  scannedAt: string;
  totalScanned: number;
  matchingGatesCount: number;
  mismatchedGatesCount: number;
  lockedGatesCount: number;
  staleGatesCount: number;
  updatedGatesCount: number;
  matchingGates: GateValidationItem[];
  mismatchedGates: GateValidationItem[];
  lockedGates: GateValidationItem[];
  staleGates: GateValidationItem[];
  updatedGates: GateValidationItem[];
  summary: string;
}

export interface FlightRecordDiagnosticItem {
  flightNumber: string;
  destination: string;
  feedGate: string;
  feedStand: string;
  feedStatus: string;
  feedEtd: string;
  feedTimestamp: string;
  sourceRecordId: string;
  recordSource: string;
  matchStatus: string;
}

export interface FlightRecordDiagnosticsReport {
  scannedAt: string;
  totalRows: number;
  matchedRows: number;
  mismatchedRows: number;
  items: FlightRecordDiagnosticItem[];
  summary: string;
}

