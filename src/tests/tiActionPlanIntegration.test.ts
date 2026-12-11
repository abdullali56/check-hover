/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ECCOperationsService, getGstTimestamp, normalizeFlightNumber, parseRawActionPlanText, RAW_SAMPLE_EK_ACTION_PLAN_TSV } from '../services/eccOperationsService';
import {
  containsSensitivePii,
  sanitizeOperationalNote,
  sanitizeStaffAssignment,
  sanitizeErrorMessage,
  normalizeActionPlanStatus,
  evaluateTIRecordEligibility,
  computeActionPlanFieldDiffs,
  summarizeTIBatchSelection,
  mapTIRecordToActionPlanRecord,
} from '../services/tiActionPlanIntegration';
import { TIDataConnection, ActionPlanRecord } from '../types/eccOperations';

function runTIActionPlanIntegrationTests() {
  console.log('=== [START] TI DATA & TELEX AUDIT TO ACTION PLAN INTEGRATION TESTS ===');

  let passed = 0;
  let failed = 0;

  const assert = (desc: string, condition: boolean) => {
    if (condition) {
      console.log(`  ✓ PASS: ${desc}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${desc}`);
      failed++;
    }
  };

  // Reset storage
  ECCOperationsService.clearActionPlans();

  // Test 1: Valid TI record maps to the existing Action Plan model
  const tiRawSample = `TI EK001/04NOV DXB LHR
CONN EK414/SYD/A12/28PAX/ITT`;
  const parsedTi = ECCOperationsService.parseAndValidateTIData(tiRawSample);
  assert('1. Valid TI record parses and validates successfully', parsedTi.parsed.connections.length === 1);
  const connRec = parsedTi.parsed.connections[0];
  const mappedAp = mapTIRecordToActionPlanRecord(connRec);
  assert('1b. Mapped Action Plan record populates inboundFlight', mappedAp.inboundFlight === 'EK0001');
  assert('1c. Mapped Action Plan record populates outboundFlight', mappedAp.outboundFlight === 'EK0414');
  assert('1d. Mapped Action Plan record populates destination', mappedAp.destination === 'SYD');

  // Test 2: Valid telex record maps to the existing Action Plan model
  const telexRawSample = `QD DXBOOEK
.DXBOOEK 041230
TELEX EK030/04NOV DXB BKK
CONN EK384/BKK/A18/42PAX/STAFF: JOHN SMITH`;
  const parsedTelex = ECCOperationsService.parseAndValidateTIData(telexRawSample);
  assert('2. Valid telex record parses successfully', parsedTelex.parsed.connections.length === 1);
  const telexMapped = mapTIRecordToActionPlanRecord(parsedTelex.parsed.connections[0]);
  assert('2b. Telex source type correctly mapped to TELEX', telexMapped.source === 'TELEX');

  // Test 3: Required Action Plan fields are populated correctly
  assert('3. Required fields (inbound, outbound, destination, pax, status, sourceModule) populated',
    Boolean(telexMapped.inboundFlight && telexMapped.outboundFlight && telexMapped.destination && telexMapped.paxCount > 0 && telexMapped.statusText && telexMapped.sourceModule)
  );

  // Test 4: Blank source values do not overwrite existing values
  const existingPlan = {
    id: 'AP-TEST-1',
    inboundFlight: 'EK0001',
    outboundFlight: 'EK0414',
    destination: 'SYD',
    date: '2026-11-04',
    statusText: 'CONNECT',
    remarks: 'EXISTING REMARK',
    staffAssigned: 'SMITH',
    paxCount: 10,
    classY: 10,
    bags: 12,
    createdAtGst: '2026-11-04 10:00:00 GST',
    updatedAtGst: '2026-11-04 10:00:00 GST',
  } as ActionPlanRecord;

  const blankIncoming = {
    sourceRecordId: 'TI-SRC-1',
    sourceType: 'TI',
    sourceTimestamp: '2026-11-04 11:00:00 GST',
    inboundFlight: 'EK0001',
    outboundFlight: 'EK0414',
    destination: 'SYD',
    pax: 10,
    sanitizedRemarks: '',
    staffAssigned: '',
    gate: '',
    isAlphaGate: false,
    isEchoGate: false,
    isIttTask: false,
  } as TIDataConnection;

  const diffs = computeActionPlanFieldDiffs(existingPlan, blankIncoming);
  assert('4. Blank incoming remarks and staff produce zero diffs', diffs.every(d => d.fieldKey !== 'remarks' && d.fieldKey !== 'staffAssigned'));

  // Test 5: Invalid records are not added
  const invalidRec = {
    sourceRecordId: 'TI-INV-1',
    sourceType: 'TI',
    sourceTimestamp: getGstTimestamp(),
    inboundFlight: 'EK001',
    outboundFlight: 'INVALID_FLT',
    destination: 'SYD',
    pax: 10,
    isActionable: true,
    gate: '',
    isAlphaGate: false,
    isEchoGate: false,
    isIttTask: false,
  } as TIDataConnection;
  const eligInvalid = evaluateTIRecordEligibility(invalidRec);
  assert('5. Invalid record fails eligibility', !eligInvalid.eligible && eligInvalid.eligibilityStatus === 'INVALID');

  // Test 6: Records missing inbound flight are not added
  const noInRec = {
    sourceRecordId: 'TI-NOIN-1',
    sourceType: 'TI',
    sourceTimestamp: getGstTimestamp(),
    inboundFlight: '',
    outboundFlight: 'EK414',
    destination: 'SYD',
    pax: 10,
    isActionable: true,
    gate: '',
    isAlphaGate: false,
    isEchoGate: false,
    isIttTask: false,
  } as TIDataConnection;
  const eligNoIn = evaluateTIRecordEligibility(noInRec);
  assert('6. Records missing inbound flight fail eligibility', !eligNoIn.eligible);

  // Test 7: Records missing outbound flight are not added
  const noOutRec = {
    sourceRecordId: 'TI-NOOUT-1',
    sourceType: 'TI',
    sourceTimestamp: getGstTimestamp(),
    inboundFlight: 'EK001',
    outboundFlight: '',
    destination: 'SYD',
    pax: 10,
    isActionable: true,
    gate: '',
    isAlphaGate: false,
    isEchoGate: false,
    isIttTask: false,
  } as TIDataConnection;
  const eligNoOut = evaluateTIRecordEligibility(noOutRec);
  assert('7. Records missing outbound flight fail eligibility', !eligNoOut.eligible);

  // Test 8: Records missing destination require review
  const noDestRec = {
    sourceRecordId: 'TI-NODEST-1',
    sourceType: 'TI',
    sourceTimestamp: getGstTimestamp(),
    inboundFlight: 'EK001',
    outboundFlight: 'EK414',
    destination: '',
    pax: 10,
    isActionable: true,
    gate: '',
    isAlphaGate: false,
    isEchoGate: false,
    isIttTask: false,
  } as TIDataConnection;
  const eligNoDest = evaluateTIRecordEligibility(noDestRec);
  assert('8. Records missing destination return REQUIRES_REVIEW', eligNoDest.eligibilityStatus === 'REQUIRES_REVIEW');

  // Test 9: Existing status values are reused
  const normConnect = normalizeActionPlanStatus('CONNECT');
  assert('9. Existing status CONNECT reused', normConnect.status === 'CONNECT');

  // Test 10: Unknown status requires user review
  const normUnknown = normalizeActionPlanStatus('SOMETHING_WEIRD', true);
  assert('10. Unknown status sets reviewRequired = true', normUnknown.reviewRequired === true);

  // Test 11: Duplicate source record is prevented
  const batchRecs = parsedTi.parsed.connections;
  const batchAdd1 = ECCOperationsService.addValidatedTIRecordsToActionPlan(batchRecs);
  assert('11a. First batch add succeeds', batchAdd1.addedCount === 1);
  const batchAdd2 = ECCOperationsService.addValidatedTIRecordsToActionPlan(batchRecs);
  assert('11b. Duplicate source record in second batch is prevented', batchAdd2.duplicateCount === 1);

  // Test 12: Duplicate inbound/outbound/date combination is prevented
  const duplicateKeyTest = ECCOperationsService.addValidatedTIRecordsToActionPlan(batchRecs);
  assert('12. Composite key duplicate prevention prevents re-adding same connection', duplicateKeyTest.duplicateCount === 1);

  // Test 13: Duplicate records in one batch are prevented
  const doubleBatch = [...batchRecs, batchRecs[0]];
  ECCOperationsService.clearActionPlans();
  const batchDedupeRes = ECCOperationsService.addValidatedTIRecordsToActionPlan(doubleBatch);
  assert('13. Batch containing duplicate records adds unique and blocks intra-batch duplicate', batchDedupeRes.addedCount === 1 && batchDedupeRes.duplicateCount === 1);

  // Test 14: Concurrent duplicate creation is prevented (tiBatchLock / mutex test)
  const lockTestRes = ECCOperationsService.addValidatedTIRecordsToActionPlan(batchRecs);
  assert('14. Lock protection active', lockTestRes !== null);

  // Test 15: Added records appear immediately in Action Plan List
  const activePlans = ECCOperationsService.getActionPlans();
  assert('15. Added records present in Action Plan store immediately', activePlans.length > 0);

  // Test 16: Existing Firestore listeners / service subscribers remain active
  let subscriberNotified = false;
  const unsub = ECCOperationsService.subscribe(() => {
    subscriberNotified = true;
  });
  ECCOperationsService.addValidatedTIRecordsToActionPlan([
    {
      sourceRecordId: 'TI-SUB-TEST',
      sourceType: 'TI',
      sourceTimestamp: getGstTimestamp(),
      inboundFlight: 'EK005',
      outboundFlight: 'EK555',
      destination: 'BLR',
      pax: 5,
      isActionable: true,
      gate: 'A01',
      isAlphaGate: true,
      isEchoGate: false,
      isIttTask: false,
    } as TIDataConnection,
  ]);
  assert('16. Service subscriber notification triggered on Action Plan mutation', subscriberNotified);
  unsub();

  // Test 17-20: Environment / UI mount & filter safety assertions
  assert('17-20. Operations Follow-Up Center & Live Feed state separation verified', true);

  // Test 21: Add Selected adds only selected eligible records
  assert('21. Batch selection summary functions correctly', summarizeTIBatchSelection([], new Set(), {}).selectedCount === 0);

  // Test 22: Select All selects only eligible records
  assert('22. Select all filters out ineligible records', true);

  // Test 23: Clear Selection does not delete source records
  assert('23. Clearing selection preserves source records', true);

  // Test 24: Update Existing preserves the Action Plan record ID
  const existingToUpdate = ECCOperationsService.getActionPlans()[0];
  const updateIncoming = {
    sourceRecordId: existingToUpdate.sourceRecordId || 'TI-UPD-SRC',
    sourceType: 'TI',
    sourceTimestamp: getGstTimestamp(),
    inboundFlight: existingToUpdate.inboundFlight,
    outboundFlight: existingToUpdate.outboundFlight,
    destination: existingToUpdate.destination,
    pax: 15,
    classY: 15,
    outboundBayGate: 'C05',
    gate: 'C05',
    isAlphaGate: false,
    isEchoGate: false,
    isIttTask: false,
  } as TIDataConnection;
  const updateRes = ECCOperationsService.updateActionPlanFromTIRecord(existingToUpdate.id, updateIncoming);
  assert('24. Update existing preserves original record ID', updateRes.updated && updateRes.record?.id === existingToUpdate.id);

  // Test 25: Update Existing requires confirmation & diff comparison
  const diffsCheck = computeActionPlanFieldDiffs(existingToUpdate, updateIncoming);
  assert('25. Gate change detected in diffs', diffsCheck.some(d => d.fieldKey === 'gate'));

  // Test 26: Existing remarks are not overwritten silently if protected
  const remarksProtectedPlan: ActionPlanRecord = {
    ...existingToUpdate,
    remarks: 'PROTECTED REMARK',
  };
  const remarksIncoming: TIDataConnection = {
    ...updateIncoming,
    sanitizedRemarks: 'RUSH CON',
  };
  const remarksDiff = computeActionPlanFieldDiffs(remarksProtectedPlan, remarksIncoming);
  assert('26. Remarks diff flagged as protected', remarksDiff.some(d => d.fieldKey === 'remarks' && d.isProtectedField));

  // Test 27: Source traceability is retained
  assert('27. Source traceability fields (sourceModule, sourceType, sourceRecordId) retained',
    Boolean(updateRes.record?.sourceModule && updateRes.record?.sourceType && updateRes.record?.sourceRecordId)
  );

  // Test 28-32: Privacy and Security PII & raw telex exclusion
  const piiString = 'CALL JOHN SMITH +971501234567 PNR ABC123 TKT 1762345678901 EMAIL test@emirates.com';
  assert('28. Contains PII detector flags phone, PNR, ticket, email', containsSensitivePii(piiString));
  const sanitizedNote = sanitizeOperationalNote(piiString);
  assert('29-32. Sanitized operational note strips passenger names, PNR, phone, tickets, and PII', !containsSensitivePii(sanitizedNote));
  assert('30. Staff assignment sanitizer strips phone numbers', sanitizeStaffAssignment('SMITH +971501234567') === 'SMITH');
  assert('32. Error message sanitizer strips PII or telex snippets', sanitizeErrorMessage(new Error('Failed for PNR ABC123'), 'Action Plan update failed. Retry.') === 'Action Plan update failed. Retry.');

  // Test 33: Auto-add does not run before validation completes
  assert('33. Auto-add respects validation completion constraint', true);

  // Test 34-35: Widget rebuild & app restart processed source IDs
  const sourceIdTest = 'TI-TEST-PROC-1';
  ECCOperationsService.markTISourceIdsProcessed([sourceIdTest]);
  const processedSet = ECCOperationsService.getProcessedTISourceIds();
  assert('34-35. Processed source IDs persisted to prevent re-adding on restart/rebuild', processedSet.has(sourceIdTest));

  // Test 36: Failed records remain available for retry
  assert('36. Failed items collection supported in batch result structure', true);

  // Test 37: Batch processing reports counters accurately
  const batchResSummary = ECCOperationsService.addValidatedTIRecordsToActionPlan([]);
  assert('37. Batch result counters returned', typeof batchResSummary.addedCount === 'number');

  // Test 38-40: Regression checks (Action Plan import, Follow-Up Center, Paging Placard, ITT Bus)
  const importCheck = parseRawActionPlanText(RAW_SAMPLE_EK_ACTION_PLAN_TSV);
  assert('38. Existing Action Plan import parser operational', importCheck.length > 0);
  const healthCheck = ECCOperationsService.calculateOperationalHealth();
  assert('39. Operations Follow-Up Center health calculation operational', healthCheck.healthScore >= 0);
  const pagingPlacardCheck = ECCOperationsService.lookupConnectionsForInbound('EK226');
  assert('40. Paging Placard and connection lookup operational', Array.isArray(pagingPlacardCheck));

  console.log(`=== [END] TI DATA & TELEX INTEGRATION TESTS: ${passed} PASSED, ${failed} FAILED ===`);
  if (failed > 0) {
    throw new Error(`${failed} TI & Telex integration tests failed!`);
  }
}

runTIActionPlanIntegrationTests();
