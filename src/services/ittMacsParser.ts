/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ChildCountMode,
  IttConnectionRecord,
  IttMacsParseResult,
  IttValidationWarning,
  PaxParsingMode,
} from '../types/ittConverter';
import {
  IttAreaAssignmentService,
  IttConnectionCalculationService,
  IttTeamsMessageFormatter,
  normalizeIttFlightNumber,
} from './ittConnectionCalculationService';

export class IttMacsParser {
  /**
   * Parses complete MACS TI/ALL report text into structured flight records and validation warnings.
   * Centralized Single Source of Truth parser.
   */
  public static parseMacsReport(
    rawText: string,
    mode: PaxParsingMode = 'legacyExcelCompatible',
    childCountMode: ChildCountMode = 'additionalToSeatedTotal'
  ): IttMacsParseResult {
    if (!rawText || !rawText.trim()) {
      return {
        inboundFlight: 'Inbound Flight Not Available',
        inboundFlightDetected: false,
        records: [],
        warnings: [],
        parsedOutboundCount: 0,
        duplicateRecordsSkipped: 0,
        allGateCount: 0,
        aGateCount: 0,
        bGateCount: 0,
        cGateCount: 0,
        echoGateCount: 0,
        continuationLinesJoined: 0,
        malformedSkipped: 0,
        missingGates: 0,
        invalidTimes: 0,
        noPaxCount: 0,
      };
    }

    // 1. Input Normalization
    const rawLines = rawText.split(/\r?\n/);
    const normalizedLines = rawLines.map((l) =>
      l
        .replace(/\u00A0/g, ' ')
        .replace(/\t/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    );

    // 2. Inbound Flight and Header Metadata Extraction
    let inboundFlight = '';
    let inboundFlightNumber = '';
    let inboundDate = '';
    let inboundOrigin = '';
    let inboundStand = '';
    let inboundArrivalTime = '';
    let inboundGate = '';
    let inboundPax: number | undefined = undefined;
    let inboundFlightDetected = false;

    for (let i = 0; i < normalizedLines.length; i++) {
      const line = normalizedLines[i];
      if (!line) continue;
      const upper = line.toUpperCase();

      const hasDate = /\b(\d{1,2}(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC))\b/.test(upper);
      const hasPax = /\bPAX\s+(\d+)\b/.test(upper);
      const hasArrTime = /\b\d{4}\/\d{4}\b/.test(upper);
      const hasStation = /\bDXB\b/.test(upper);

      if (hasDate || hasPax || hasArrTime || hasStation) {
        // Look for carrier + flight number (EK, FZ, etc.)
        const inMatch = upper.match(/\b(EK|FZ|[A-Z]{2,3})\s*(\d{1,4}[A-Z]?)\b/);
        if (inMatch) {
          const rawDesignator = `${inMatch[1]}${inMatch[2]}`;
          inboundFlight = normalizeIttFlightNumber(rawDesignator);
          inboundFlightNumber = inMatch[2];
          inboundFlightDetected = true;
        }

        const dateMatch = upper.match(/\b(\d{1,2}(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC))\b/);
        if (dateMatch) inboundDate = dateMatch[1];

        const paxMatch = upper.match(/\bPAX\s+(\d+)\b/);
        if (paxMatch) inboundPax = parseInt(paxMatch[1], 10);

        const arrTimeMatch = upper.match(/\b(\d{4}\/\d{4})\b/);
        if (arrTimeMatch) inboundArrivalTime = arrTimeMatch[1];

        const originMatch = upper.match(/\b\d{1,2}[A-Z]{3}\s+([A-Z]{3})\b/);
        if (originMatch) inboundOrigin = originMatch[1];
        else if (hasStation) inboundOrigin = 'DXB';

        const standMatch = upper.match(/\b([A-F]\d{2,3})\b/);
        if (standMatch) inboundStand = standMatch[1];

        const gateMatch = upper.match(/\bGATE\s+([A-C]\d{1,2}[a-z]?)\b/i);
        if (gateMatch) inboundGate = gateMatch[1].toUpperCase();

        if (inboundFlightDetected) break;
      }
    }

    if (!inboundFlightDetected) {
      inboundFlight = 'Inbound Flight Not Available';
    }

    // 3. Flight-Record Detection & Wrapped-Line Reconstruction
    interface RawFlightBlock {
      sourceRowStart: number;
      sourceRowEnd: number;
      flightRaw: string;
      destRaw: string;
      timeRaw: string;
      restTokens: string[];
      rawLines: string[];
    }

    const rawBlocks: RawFlightBlock[] = [];
    let currentBlock: RawFlightBlock | null = null;
    let malformedSkipped = 0;
    let continuationLinesJoined = 0;

    for (let i = 0; i < normalizedLines.length; i++) {
      const line = normalizedLines[i];
      const originalLine = rawLines[i] || line;

      // Ignore empty lines and separator lines
      if (!line || /^[-=_\s]+$/.test(line)) continue;

      // Skip header line if it contains PAX and date/arrival time
      if (
        inboundFlightDetected &&
        (line.includes('PAX') || line.includes('DXB') || line.includes('/')) &&
        (line.includes(inboundFlight) || (inboundFlightNumber && line.includes(inboundFlightNumber)))
      ) {
        continue;
      }

      // Ignore pure escort notes or staff contact lines
      if (
        /^\s*(?:Escrt|ESCRT|ESCORT|MISCON)\b/i.test(line) ||
        /^\s*Escrt to Bus/i.test(line) ||
        (/\b05\d{8}\b/.test(line) && !/\b[A-Z]{3}\s+[SE*]?\d{4}\b/i.test(line))
      ) {
        continue;
      }

      // Check for new flight record start:
      // Pattern: optional sequence number + carrier (EK, FZ, or other) + flight digits + destination (3 letters) + departure time token
      const flightStartMatch = line.match(
        /^\s*(?:(\d+)\s+)?(EK|FZ|[A-Z]{2,3})\s*0*(\d{1,4}[A-Z]?)\s+([A-Z]{3})\s+([SE*]?\d{1,2}:?\d{2})\b(.*)$/i
      );

      if (flightStartMatch) {
        if (currentBlock) {
          rawBlocks.push(currentBlock);
        }
        const carrier = flightStartMatch[2].toUpperCase();
        const numPart = flightStartMatch[3];
        const flightRaw = `${carrier}${numPart}`;
        const destRaw = flightStartMatch[4].toUpperCase();
        const timeRaw = flightStartMatch[5];
        const restRaw = flightStartMatch[6] || '';

        // Tokenize restRaw preserving spaces in tokens like "F 1" or "CHD 2"
        const tokens = restRaw.trim().split(/\s+/).filter(Boolean);

        currentBlock = {
          sourceRowStart: i + 1,
          sourceRowEnd: i + 1,
          flightRaw,
          destRaw,
          timeRaw,
          restTokens: tokens,
          rawLines: [originalLine],
        };
      } else if (currentBlock) {
        // Continuation line: check if contains passenger tokens (e.g. CHD2, CHD 1, INF1, Y5)
        const cleanCont = line
          .replace(/\b05\d{8}\b/g, '')
          .replace(/\b(?:MISCON|RUSH|OK|ESCRT|ESCORT)\b/gi, '')
          .trim();

        if (cleanCont) {
          const contTokens = cleanCont.split(/\s+/).filter(Boolean);
          currentBlock.restTokens.push(...contTokens);
          currentBlock.rawLines.push(originalLine);
          currentBlock.sourceRowEnd = i + 1;
          continuationLinesJoined++;
        }
      } else {
        malformedSkipped++;
      }
    }

    if (currentBlock) {
      rawBlocks.push(currentBlock);
    }

    // 4. Semantic Field Parsing & Token Extraction
    const records: IttConnectionRecord[] = [];
    const warnings: IttValidationWarning[] = [];
    const seenRecordKeys = new Set<string>();

    let duplicateRecordsSkipped = 0;
    let missingGates = 0;
    let invalidTimes = 0;
    let noPaxCount = 0;

    for (let bIdx = 0; bIdx < rawBlocks.length; bIdx++) {
      const block = rawBlocks[bIdx];
      const outboundFlight = normalizeIttFlightNumber(block.flightRaw);
      const destination = block.destRaw;

      // Departure time parsing (normalize S2055, *2055, 2055, 02:55 -> HH:mm)
      let formattedTime = '--:--';
      let isValidTime = false;
      const cleanTime = block.timeRaw.replace(/^[SE*]/i, '');
      const timeMatch = cleanTime.match(/^(\d{1,2}):?(\d{2})$/);
      if (timeMatch) {
        const hh = timeMatch[1].padStart(2, '0');
        const mm = timeMatch[2];
        const hNum = parseInt(hh, 10);
        const mNum = parseInt(mm, 10);
        if (hNum >= 0 && hNum < 24 && mNum >= 0 && mNum < 60) {
          formattedTime = `${hh}:${mm}`;
          isValidTime = true;
        }
      }

      if (!isValidTime) {
        invalidTimes++;
        warnings.push({
          sequence: block.sourceRowStart,
          flight: outboundFlight,
          reason: `Invalid departure time '${block.timeRaw}'`,
        });
      }

      // Gate & Gate Area Extraction
      // Separate gate token from passenger tokens
      const remainingTokens = [...block.restTokens];
      let gate = '';
      let isIncompleteGate = false;
      let hasValidGate = false;

      // Look for first gate-matching token:
      // Standalone area letters: A, B, C, E, F
      // Gate with digits: A1, A01, A6a, A19a, B9, B09, B31a, C1, C01, C12a, C21, E18, F03
      for (let i = 0; i < remainingTokens.length; i++) {
        const tok = remainingTokens[i];

        // Standalone area letter
        if (/^[A-CEF]$/i.test(tok)) {
          gate = tok.toUpperCase();
          isIncompleteGate = true;
          hasValidGate = true;
          remainingTokens.splice(i, 1);
          break;
        }

        // Assigned gate with digits (e.g. A1, A01, B9, C12a, E18, F03)
        // Two-digit F stands (F01-F28) are remote Fox stands; single-digit F without gate is handled carefully
        const gMatch = tok.match(/^([A-CE])(\d{1,2})([a-z])?$/i) || tok.match(/^(F)(\d{2})([a-z])?$/i);
        if (gMatch) {
          const letter = gMatch[1].toUpperCase();
          const num = gMatch[2];
          const suffix = (gMatch[3] || '').toLowerCase();
          // Normalize single digit gate with leading zero (A1 -> A01, B9 -> B09)
          const paddedNum = num.length === 1 ? num.padStart(2, '0') : num;
          gate = `${letter}${paddedNum}${suffix}`;
          isIncompleteGate = false;
          hasValidGate = true;
          remainingTokens.splice(i, 1);
          break;
        }
      }

      if (!hasValidGate) {
        missingGates++;
        gate = 'UNASSIGNED';
        isIncompleteGate = true;
        warnings.push({
          sequence: block.sourceRowStart,
          flight: outboundFlight,
          reason: 'Gate not detected',
        });
      }

      const gateArea = IttAreaAssignmentService.resolveGateArea(gate);

      // 5. Passenger & Baggage Extraction from Remaining Tokens
      // F, J, C (alias for J), W, Y, INF, CHD
      // Support split tokens (e.g. "F", "1" or "CHD", "2")
      let firstClass = 0;
      let businessClassFromJ = 0;
      let businessClassFromC = 0;
      let premiumEconomy = 0;
      let economyClass = 0;
      let infantCount = 0;
      let childCount = 0;
      let baggageCount = 0;
      let serviceCode = '';
      const validationErrors: string[] = [];

      for (let tIdx = 0; tIdx < remainingTokens.length; tIdx++) {
        const tok = remainingTokens[tIdx];
        const upperTok = tok.toUpperCase();

        // Stop cabin parsing when hitting remarks or escort notes
        if (/^(?:MISCON|ESCORT|ESCORTED|ESCRT|SECURITY|CONNECT|CANCELLED)$/i.test(upperTok)) {
          break;
        }

        // Detect service codes / aircraft equipment (e.g. EQA, EOH, EDQ, EPN, 77W, 388)
        if (/^(?:EQA|EOH|EDQ|EPN|EGB|EEN|EGD|EXJ|77W|388|A380|B777)$/i.test(upperTok)) {
          if (!serviceCode) serviceCode = upperTok;
          continue;
        }

        // Ignore baggage tokens (B0, B3, B7, B17, B35) - never count as passengers!
        const bagMatch = upperTok.match(/^B(\d+)$/);
        if (bagMatch) {
          baggageCount += parseInt(bagMatch[1], 10);
          continue;
        }

        // Ignore status codes (O, OK, RUSH, 70)
        if (/^(?:O|OK|RUSH|\d{2,3})$/i.test(upperTok)) {
          continue;
        }

        // Helper to check for split value: e.g. "F" followed by "1"
        const nextTok = remainingTokens[tIdx + 1];
        const nextIsNumber = nextTok && /^\d+$/.test(nextTok);

        // First Class: F1, F01, F 1
        const fMatch = upperTok.match(/^F(\d+)$/);
        if (fMatch) {
          firstClass += parseInt(fMatch[1], 10);
          continue;
        } else if (upperTok === 'F' && nextIsNumber) {
          firstClass += parseInt(nextTok, 10);
          tIdx++;
          continue;
        }

        // Business Class: J2, J02, J 2
        const jMatch = upperTok.match(/^J(\d+)$/);
        if (jMatch) {
          businessClassFromJ += parseInt(jMatch[1], 10);
          continue;
        } else if (upperTok === 'J' && nextIsNumber) {
          businessClassFromJ += parseInt(nextTok, 10);
          tIdx++;
          continue;
        }

        // Business Class Alias: C3, C03, C 3
        const cMatch = upperTok.match(/^C(\d+)$/);
        if (cMatch) {
          businessClassFromC += parseInt(cMatch[1], 10);
          continue;
        } else if (upperTok === 'C' && nextIsNumber) {
          businessClassFromC += parseInt(nextTok, 10);
          tIdx++;
          continue;
        }

        // Premium Economy: W4, W04, W 4
        const wMatch = upperTok.match(/^W(\d+)$/);
        if (wMatch) {
          premiumEconomy += parseInt(wMatch[1], 10);
          continue;
        } else if (upperTok === 'W' && nextIsNumber) {
          premiumEconomy += parseInt(nextTok, 10);
          tIdx++;
          continue;
        }

        // Economy: Y18, Y018, Y 18
        const yMatch = upperTok.match(/^Y(\d+)$/);
        if (yMatch) {
          economyClass += parseInt(yMatch[1], 10);
          continue;
        } else if (upperTok === 'Y' && nextIsNumber) {
          economyClass += parseInt(nextTok, 10);
          tIdx++;
          continue;
        }

        // Infant: INF1, INF01, INF 1, INF
        const infMatch = upperTok.match(/^INF(\d*)$/);
        if (infMatch) {
          const count = infMatch[1] ? parseInt(infMatch[1], 10) : 1;
          infantCount += count;
          continue;
        } else if (upperTok === 'INF' && nextIsNumber) {
          infantCount += parseInt(nextTok, 10);
          tIdx++;
          continue;
        }

        // Child: CHD2, CHD02, CHD 2, CHD
        const chdMatch = upperTok.match(/^CHD(\d*)$/);
        if (chdMatch) {
          const count = chdMatch[1] ? parseInt(chdMatch[1], 10) : 1;
          childCount += count;
          continue;
        } else if (upperTok === 'CHD' && nextIsNumber) {
          childCount += parseInt(nextTok, 10);
          tIdx++;
          continue;
        }
      }

      // Business class alias rule: businessClass = J-value + C-value
      const businessClass = businessClassFromJ + businessClassFromC;

      // Calculate totals using centralized calculation service
      const seatedPassengerTotal = IttConnectionCalculationService.calculateSeatedTotal({
        firstClass,
        businessClass,
        premiumEconomy,
        economyClass,
      });

      const totalPassengerCount = IttConnectionCalculationService.calculateTotalPassengers(
        {
          seatedPassengerTotal,
          infantCount,
          childCount,
        },
        childCountMode
      );

      const hasPax = totalPassengerCount > 0;
      if (!hasPax) {
        noPaxCount++;
        warnings.push({
          sequence: block.sourceRowStart,
          flight: outboundFlight,
          reason: 'No passenger information detected',
        });
      }

      // Duplicate prevention rule: Check canonical flight key
      const duplicateKey = `${outboundFlight}-${destination}-${formattedTime}-${gate}`;
      if (seenRecordKeys.has(duplicateKey)) {
        duplicateRecordsSkipped++;
        warnings.push({
          sequence: block.sourceRowStart,
          flight: outboundFlight,
          reason: `Duplicate connection record ${duplicateKey} ignored`,
        });
        continue;
      }
      seenRecordKeys.add(duplicateKey);

      const recordId = `ITT-${outboundFlight}-${destination}-${block.sourceRowStart}`;
      const isValid = isValidTime && hasValidGate && hasPax;

      if (!isValidTime) validationErrors.push('Invalid departure time');
      if (!hasValidGate) validationErrors.push('Gate not detected');
      if (!hasPax) validationErrors.push('No passenger counts found');

      records.push({
        recordId,
        sourceRowStart: block.sourceRowStart,
        sourceRowEnd: block.sourceRowEnd,
        inboundFlight,
        outboundFlight,
        destination,
        departureToken: block.timeRaw,
        departureTime: formattedTime,
        gate,
        gateArea,
        serviceCode,
        firstClass,
        businessClass,
        classCAlias: businessClassFromC,
        premiumEconomy,
        economyClass,
        infantCount,
        childCount,
        seatedPassengerTotal,
        totalPassengerCount,
        baggageCount,
        status: isValid ? 'VALID' : 'INVALID',
        remarks: block.restTokens.join(' '),
        isValid,
        isIncompleteGate,
        validationErrors,
        rawLines: block.rawLines,
      });
    }

    const allRecords = records.filter((r) => r.isValid);
    const aRecords = records.filter((r) => r.isValid && (r.gateArea === 'A' || r.gateArea === 'ALPHA'));
    const bRecords = records.filter((r) => r.isValid && r.gateArea === 'B');
    const cRecords = records.filter((r) => r.isValid && r.gateArea === 'C');
    const echoRecords = records.filter((r) => r.isValid && r.gateArea === 'ECHO');

    return {
      inboundFlight,
      inboundFlightNumber,
      inboundDate,
      inboundOrigin,
      inboundStand,
      inboundArrivalTime,
      inboundGate,
      inboundPax,
      inboundFlightDetected,
      records,
      warnings,
      parsedOutboundCount: records.length,
      duplicateRecordsSkipped,
      allGateCount: allRecords.length,
      aGateCount: aRecords.length,
      bGateCount: bRecords.length,
      cGateCount: cRecords.length,
      echoGateCount: echoRecords.length,
      continuationLinesJoined,
      malformedSkipped,
      missingGates,
      invalidTimes,
      noPaxCount,
    };
  }

  /**
   * Sorts records using centralized IttAreaAssignmentService.
   */
  public static sortRecords(records: IttConnectionRecord[]): IttConnectionRecord[] {
    return IttAreaAssignmentService.sortRecords(records);
  }

  /**
   * Builds the exact Microsoft Teams message delegating to IttTeamsMessageFormatter.
   */
  public static buildTeamsMessage(
    inboundFlight: string,
    busNumber: string,
    releasedTime: string,
    concourseTitle: string,
    records: IttConnectionRecord[]
  ): string {
    const summary = IttTeamsMessageFormatter.formatTeamsMessage({
      inboundFlight,
      busNumber,
      releasedTime,
      areaTitle: concourseTitle,
      records,
    });
    return summary.teamsMessage;
  }
}
