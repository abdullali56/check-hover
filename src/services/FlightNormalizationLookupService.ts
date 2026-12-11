/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DxbRawFlight } from '../types/flight';

export type FlightValidationStatus =
  | 'empty'
  | 'incomplete'
  | 'valid'
  | 'invalid';

export type FlightErrorCode =
  | 'NONE'
  | 'EMPTY'
  | 'INCOMPLETE'
  | 'INVALID_AIRLINE_CODE'
  | 'MISSING_FLIGHT_DIGITS'
  | 'TOO_MANY_FLIGHT_DIGITS'
  | 'INVALID_CHARACTER'
  | 'INVALID_FORMAT';

export interface FlightNormalizationResult {
  rawInput: string;
  normalizedInput: string;
  airlineCode: string | null;
  numericPart: string | null;
  canonicalFlightKey: string | null;
  status: FlightValidationStatus;
  errorCode: FlightErrorCode;
  message: string | null;
}

/**
 * Centralized Flight Normalization and Lookup Service.
 * 
 * Central validation contract and invariants:
 * • Complete flight input: Exactly 2 airline-code characters + 1 to 4 digits.
 * • Maximum total length: 6 characters.
 * • EK / FZ: Zero-padded to 4 digits (EK1 -> EK0001, EK652 -> EK0652, FZ33 -> FZ0033).
 * • Other carriers: Exactly 2 airline-code characters + 1–4 digits, NO zero-padding (WY611, AI996, QR1000, BA107, 6E123).
 * • Reject extra characters, letters after digits, punctuation, symbols, internal spaces, >4 digits.
 * • Universal exact matching: Only routingMap.get(canonicalKey) or flight.flightKey === canonicalKey.
 */
export class FlightNormalizationLookupService {
  /**
   * Validates and normalizes flight input according to centralized DXB OPS flight format.
   */
  public static validateFlightInput(rawInput?: string | null): FlightNormalizationResult {
    if (!rawInput || typeof rawInput !== 'string') {
      return {
        rawInput: rawInput ?? '',
        normalizedInput: '',
        airlineCode: null,
        numericPart: null,
        canonicalFlightKey: null,
        status: 'empty',
        errorCode: 'EMPTY',
        message: null,
      };
    }

    const trimmed = rawInput.trim();
    if (!trimmed) {
      return {
        rawInput,
        normalizedInput: '',
        airlineCode: null,
        numericPart: null,
        canonicalFlightKey: null,
        status: 'empty',
        errorCode: 'EMPTY',
        message: null,
      };
    }

    // Check for internal spaces
    if (/\s/.test(trimmed)) {
      return {
        rawInput,
        normalizedInput: trimmed.toUpperCase(),
        airlineCode: null,
        numericPart: null,
        canonicalFlightKey: null,
        status: 'invalid',
        errorCode: 'INVALID_FORMAT',
        message: 'Use 2 airline-code characters followed by 1–4 digits.',
      };
    }

    // Check for symbols, punctuation, slashes, hyphens
    if (/[^A-Za-z0-9]/.test(trimmed)) {
      return {
        rawInput,
        normalizedInput: trimmed.toUpperCase(),
        airlineCode: null,
        numericPart: null,
        canonicalFlightKey: null,
        status: 'invalid',
        errorCode: 'INVALID_CHARACTER',
        message: 'Use 2 airline-code characters followed by 1–4 digits.',
      };
    }

    const upper = trimmed.toUpperCase();

    // 1 character (Typing state: e.g. "E")
    if (upper.length === 1) {
      return {
        rawInput,
        normalizedInput: upper,
        airlineCode: upper,
        numericPart: null,
        canonicalFlightKey: null,
        status: 'incomplete',
        errorCode: 'INCOMPLETE',
        message: null,
      };
    }

    // 2 characters (Typing state: e.g. "EK", "FZ", "WY", "6E")
    if (upper.length === 2) {
      // If both characters are digits (e.g. "12"), invalid airline code
      if (/^\d{2}$/.test(upper)) {
        return {
          rawInput,
          normalizedInput: upper,
          airlineCode: null,
          numericPart: null,
          canonicalFlightKey: null,
          status: 'invalid',
          errorCode: 'INVALID_AIRLINE_CODE',
          message: 'Use 2 airline-code characters followed by 1–4 digits.',
        };
      }
      return {
        rawInput,
        normalizedInput: upper,
        airlineCode: upper,
        numericPart: null,
        canonicalFlightKey: null,
        status: 'incomplete',
        errorCode: 'INCOMPLETE',
        message: null,
      };
    }

    // Length >= 3: Must have valid 2-char airline code first
    const airlinePart = upper.slice(0, 2);
    const isLetterDigitCarrier = /^(G9|J9|A3|W6|U2|F3|V3|B6)$/.test(airlinePart);
    const isValidAirlinePrefix =
      /^[A-Z]{2}$/.test(airlinePart) ||
      /^\d[A-Z]$/.test(airlinePart) ||
      isLetterDigitCarrier;

    if (!isValidAirlinePrefix) {
      return {
        rawInput,
        normalizedInput: upper,
        airlineCode: null,
        numericPart: null,
        canonicalFlightKey: null,
        status: 'invalid',
        errorCode: 'INVALID_AIRLINE_CODE',
        message: 'Use 2 airline-code characters followed by 1–4 digits.',
      };
    }

    const remaining = upper.slice(2);

    // If non-digits exist after the airline code (e.g. EK12A, EK652ABC, WY611ABC)
    if (/\D/.test(remaining)) {
      return {
        rawInput,
        normalizedInput: upper,
        airlineCode: airlinePart,
        numericPart: null,
        canonicalFlightKey: null,
        status: 'invalid',
        errorCode: 'INVALID_CHARACTER',
        message: 'Use 2 airline-code characters followed by 1–4 digits.',
      };
    }

    // If more than 4 digits (e.g. EK12345, EK1111111111)
    if (remaining.length > 4) {
      return {
        rawInput,
        normalizedInput: upper,
        airlineCode: airlinePart,
        numericPart: remaining,
        canonicalFlightKey: null,
        status: 'invalid',
        errorCode: 'TOO_MANY_FLIGHT_DIGITS',
        message: 'Maximum 4 flight-number digits allowed.',
      };
    }

    // 1 to 4 digits: VALID
    let canonicalFlightKey: string;
    if (airlinePart === 'EK' || airlinePart === 'FZ') {
      canonicalFlightKey = `${airlinePart}${remaining.padStart(4, '0')}`;
    } else {
      canonicalFlightKey = `${airlinePart}${remaining}`;
    }

    return {
      rawInput,
      normalizedInput: upper,
      airlineCode: airlinePart,
      numericPart: remaining,
      canonicalFlightKey,
      status: 'valid',
      errorCode: 'NONE',
      message: null,
    };
  }

  /**
   * Normalizes flight input (alias of validateFlightInput).
   */
  public static normalizeFlightInput(rawInput?: string | null): FlightNormalizationResult {
    return this.validateFlightInput(rawInput);
  }

  /**
   * Returns the canonical flight key if valid, else null.
   */
  public static toCanonicalFlightKey(rawInput?: string | null): string | null {
    const res = this.validateFlightInput(rawInput);
    return res.status === 'valid' ? res.canonicalFlightKey : null;
  }

  /**
   * Backward-compatible flight validator helper for consumers needing options like defaultAirline.
   */
  public static normalizeAndValidateFlight(
    rawInput?: string | null,
    options?: { defaultAirline?: string; allowBareDigits?: boolean }
  ): {
    isValid: boolean;
    airlineCode: string;
    flightNumber: string;
    canonicalFlightKey: string;
    error?: string;
  } {
    if (!rawInput || typeof rawInput !== 'string') {
      return {
        isValid: false,
        airlineCode: (options?.defaultAirline || 'EK').toUpperCase(),
        flightNumber: '',
        canonicalFlightKey: '',
        error: 'Flight Not Found',
      };
    }

    let clean = rawInput
      .trim()
      .toUpperCase()
      .replace(/^(?:I\/B|IB|O\/B|OB|FLT|FLIGHT|ARR\s*FROM|ARR|DEP)\s*/i, '')
      .replace(/\s+/g, '')
      .replace(/Z$/i, '');

    if (!clean) {
      return {
        isValid: false,
        airlineCode: (options?.defaultAirline || 'EK').toUpperCase(),
        flightNumber: '',
        canonicalFlightKey: '',
        error: 'Flight Not Found',
      };
    }

    const defaultAir = (options?.defaultAirline || 'EK').toUpperCase();

    // Bare digits support only when explicitly allowed (e.g. Action Plan fixtures like "226")
    if (/^\d{1,4}$/.test(clean) && options?.allowBareDigits) {
      clean = `${defaultAir}${clean}`;
    }

    const validation = this.validateFlightInput(clean);
    if (validation.status === 'valid' && validation.canonicalFlightKey) {
      return {
        isValid: true,
        airlineCode: validation.airlineCode!,
        flightNumber: validation.numericPart!,
        canonicalFlightKey: validation.canonicalFlightKey,
      };
    }

    return {
      isValid: false,
      airlineCode: validation.airlineCode || defaultAir,
      flightNumber: validation.numericPart || clean,
      canonicalFlightKey: '',
      error: validation.message || 'Flight Not Found',
    };
  }

  /**
   * UI Keystroke Sanitizer:
   * Prevents typing more than 2 airline-code characters + 4 digits (max 6 characters).
   * Prevents letters after digits, punctuation, symbols, and internal spaces.
   */
  public static sanitizeFlightKeystroke(
    proposed: string,
    current: string
  ): { accepted: boolean; value: string; error?: string } {
    if (!proposed) {
      return { accepted: true, value: '' };
    }

    const upper = proposed.trim().toUpperCase();

    // Block internal spaces
    if (/\s/.test(proposed)) {
      return {
        accepted: false,
        value: current,
        error: 'Use 2 airline-code characters followed by 1–4 digits.',
      };
    }

    // Block symbols and punctuation
    if (/[^A-Za-z0-9]/.test(proposed)) {
      return {
        accepted: false,
        value: current,
        error: 'Use 2 airline-code characters followed by 1–4 digits.',
      };
    }

    // Length 1: Must be alphanumeric
    if (upper.length === 1) {
      return { accepted: true, value: upper };
    }

    // Length 2: Must be valid 2-char airline code (letters or alphanumeric, not purely 2 digits)
    if (upper.length === 2) {
      return { accepted: true, value: upper };
    }

    // Bare 1–4 digit EK flight numbers are allowed.
    if (/^\d{1,4}$/.test(upper)) {
      return { accepted: true, value: upper };
    }
    if (/^\d+$/.test(upper)) {
      return {
        accepted: false,
        value: current,
        error: 'Maximum 4 flight-number digits allowed.',
      };
    }

    // Length >= 3: Must have valid 2-char airline code first
    const airline = upper.slice(0, 2);
    const isLetterDigitCarrier = /^(G9|J9|A3|W6|U2|F3|V3|B6)$/.test(airline);
    if (!(/^[A-Z]{2}$/.test(airline) || /^\d[A-Z]$/.test(airline) || isLetterDigitCarrier)) {
      return {
        accepted: false,
        value: current,
        error: 'Use 2 airline-code characters followed by 1–4 digits.',
      };
    }

    const remaining = upper.slice(2);

    // Letter after digits attempted
    if (/\D/.test(remaining)) {
      return {
        accepted: false,
        value: current,
        error: 'Use 2 airline-code characters followed by 1–4 digits.',
      };
    }

    // Fifth digit attempted (length > 6 or remaining > 4)
    if (remaining.length > 4 || upper.length > 6) {
      return {
        accepted: false,
        value: current,
        error: 'Maximum 4 flight-number digits allowed.',
      };
    }

    return { accepted: true, value: upper };
  }

  /**
   * UI Paste Handler:
   * Rejects invalid pastes completely without silent truncation.
   */
  public static handleFlightPaste(
    pastedText: string,
    current: string
  ): { accepted: boolean; value: string; error?: string } {
    const clean = String(pastedText || '').trim().toUpperCase();

    // Bare 1–4 digits default to EK.
    if (/^\d{1,4}$/.test(clean)) {
      return {
        accepted: true,
        value: clean,
      };
    }
    if (/^\d+$/.test(clean)) {
      return {
        accepted: false,
        value: current,
        error: 'Maximum 4 flight-number digits allowed.',
      };
    }

    // Check if user pasted a flight with >4 digits (e.g. EK1111111111)
    if (/^[A-Z0-9]{2}\d{5,}$/.test(clean)) {
      return {
        accepted: false,
        value: current,
        error: 'Maximum 4 flight-number digits allowed.',
      };
    }

    // Check if user pasted a flight with extra letters (e.g. EK652ABC, WY611ABC)
    if (/^[A-Z0-9]{2}\d+[A-Z]+$/.test(clean) || /[^A-Z0-9]/.test(clean)) {
      return {
        accepted: false,
        value: current,
        error: 'Use 2 airline-code characters followed by 1–4 digits.',
      };
    }

    const validation = this.validateFlightInput(clean);
    if (validation.status === 'valid') {
      return {
        accepted: true,
        value: clean,
      };
    }

    return {
      accepted: false,
      value: current,
      error: validation.message || 'Use 2 airline-code characters followed by 1–4 digits.',
    };
  }

  /**
   * Checks whether a 2-character string is a valid IATA/carrier designator
   * (2 letters, digit+letter like 6E, or known letter+digit hub/regional carriers).
   */
  public static isValidAirlinePrefix(prefix: string): boolean {
    const upper = String(prefix || '').trim().toUpperCase();
    if (upper.length !== 2) return false;
    return (
      /^[A-Z]{2}$/.test(upper) ||
      /^\d[A-Z]$/.test(upper) ||
      /^(G9|J9|A3|W6|U2|F3|V3|B6)$/.test(upper)
    );
  }

  /**
   * Formats numeric digits for visible display in the Paging Placard numeric flight field:
   * - For EK / FZ: strips leading zeros when followed by non-zero digits (e.g. 0652 -> 652, 0717 -> 717)
   * - For other carriers: preserves exact 1-4 digits entered
   */
  public static formatDisplayNumericDigits(digits: string, airlineCode: string): string {
    const air = String(airlineCode || 'EK').trim().toUpperCase();
    if (air === 'EK' || air === 'FZ') {
      return digits.replace(/^0+(?=\d)/, '');
    }
    return digits;
  }

  /**
   * Paging Placard Split-Field Keystroke Sanitizer (Airline Selector + Numeric Flight Field).
   * Supports:
   * - Numeric-only entry combined with selected airline (e.g. "338" + EK -> EK0338, "338" + FZ -> FZ0338)
   * - Airline-prefixed entry (e.g. "EK338" -> airline EK + field "338", "FZ600" -> airline FZ + field "600",
   *   "EK0652" -> airline EK + field "652", "FZ0717" -> airline FZ + field "717")
   * - Rejects >4 digits, symbols, spaces, and letters after digits without silent truncation.
   */
  public static sanitizePlacardFlightKeystroke(
    proposed: string,
    current: string,
    currentAirline = 'EK'
  ): {
    accepted: boolean;
    airlineCode: string;
    flightNumber: string;
    canonicalFlightKey: string | null;
    status: FlightValidationStatus;
    error?: string;
  } {
    const activeAirline = (currentAirline || 'EK').trim().toUpperCase() || 'EK';

    if (!proposed) {
      return {
        accepted: true,
        airlineCode: activeAirline,
        flightNumber: '',
        canonicalFlightKey: null,
        status: 'empty',
      };
    }

    if (/\s/.test(proposed)) {
      return {
        accepted: false,
        airlineCode: activeAirline,
        flightNumber: current,
        canonicalFlightKey: null,
        status: 'invalid',
        error: 'Use 1–4 digits or 2 airline-code characters followed by 1–4 digits.',
      };
    }

    if (/[^A-Za-z0-9]/.test(proposed)) {
      return {
        accepted: false,
        airlineCode: activeAirline,
        flightNumber: current,
        canonicalFlightKey: null,
        status: 'invalid',
        error: 'Use 1–4 digits or 2 airline-code characters followed by 1–4 digits.',
      };
    }

    const upper = proposed.trim().toUpperCase();

    // Case A: Numeric-only input (e.g. "3", "33", "338", "0652")
    if (/^\d+$/.test(upper)) {
      if (upper.length > 4) {
        return {
          accepted: false,
          airlineCode: activeAirline,
          flightNumber: current,
          canonicalFlightKey: null,
          status: 'invalid',
          error: 'Maximum 4 flight-number digits allowed.',
        };
      }

      if (/^0+$/.test(upper)) {
        return {
          accepted: true,
          airlineCode: activeAirline,
          flightNumber: '0',
          canonicalFlightKey: null,
          status: 'incomplete',
        };
      }

      const displayDigits = this.formatDisplayNumericDigits(upper, activeAirline);
      const validation = this.validateFlightInput(`${activeAirline}${displayDigits}`);
      return {
        accepted: true,
        airlineCode: activeAirline,
        flightNumber: displayDigits,
        canonicalFlightKey: validation.canonicalFlightKey,
        status: validation.status,
      };
    }

    // Case B: 1 letter being typed toward an airline prefix (e.g. "E", "F", "W")
    if (upper.length === 1) {
      return {
        accepted: true,
        airlineCode: activeAirline,
        flightNumber: upper,
        canonicalFlightKey: null,
        status: 'incomplete',
      };
    }

    // Case C: 2 characters typed toward an airline prefix (e.g. "EK", "FZ", "WY", "6E")
    if (upper.length === 2) {
      if (this.isValidAirlinePrefix(upper)) {
        return {
          accepted: true,
          airlineCode: upper,
          flightNumber: '',
          canonicalFlightKey: null,
          status: 'incomplete',
        };
      }
      return {
        accepted: false,
        airlineCode: activeAirline,
        flightNumber: current,
        canonicalFlightKey: null,
        status: 'invalid',
        error: 'Use 1–4 digits or 2 airline-code characters followed by 1–4 digits.',
      };
    }

    // Case D: 3+ characters -> must start with valid 2-char carrier prefix + 1-4 digits
    const prefix = upper.slice(0, 2);
    const rest = upper.slice(2);

    if (!this.isValidAirlinePrefix(prefix) || /\D/.test(rest)) {
      return {
        accepted: false,
        airlineCode: activeAirline,
        flightNumber: current,
        canonicalFlightKey: null,
        status: 'invalid',
        error: 'Use 1–4 digits or 2 airline-code characters followed by 1–4 digits.',
      };
    }

    if (rest.length > 4) {
      return {
        accepted: false,
        airlineCode: activeAirline,
        flightNumber: current,
        canonicalFlightKey: null,
        status: 'invalid',
        error: 'Maximum 4 flight-number digits allowed.',
      };
    }

    if (/^0+$/.test(rest)) {
      return {
        accepted: true,
        airlineCode: prefix,
        flightNumber: '0',
        canonicalFlightKey: null,
        status: 'incomplete',
      };
    }

    const displayDigits = this.formatDisplayNumericDigits(rest, prefix);
    const validation = this.validateFlightInput(`${prefix}${displayDigits}`);
    return {
      accepted: true,
      airlineCode: prefix,
      flightNumber: displayDigits,
      canonicalFlightKey: validation.canonicalFlightKey,
      status: validation.status,
    };
  }

  /**
   * Paging Placard Split-Field Paste Handler (Airline Selector + Numeric Flight Field).
   * Rejects invalid pastes completely without silent truncation.
   * Extracts airline prefix into `airlineCode` and puts only numeric digits in `flightNumber`.
   */
  public static handlePlacardFlightPaste(
    pastedText: string,
    current: string,
    currentAirline = 'EK'
  ): {
    accepted: boolean;
    airlineCode: string;
    flightNumber: string;
    canonicalFlightKey: string | null;
    error?: string;
  } {
    const activeAirline = (currentAirline || 'EK').trim().toUpperCase() || 'EK';
    const clean = String(pastedText || '').trim().toUpperCase();

    if (!clean) {
      return {
        accepted: false,
        airlineCode: activeAirline,
        flightNumber: current,
        canonicalFlightKey: null,
        error: 'Use 1–4 digits or 2 airline-code characters followed by 1–4 digits.',
      };
    }

    // Reject >4 digits (either bare digits like "12345" or prefixed like "EK1111111111")
    if (/^\d{5,}$/.test(clean) || /^[A-Z0-9]{2}\d{5,}$/.test(clean)) {
      return {
        accepted: false,
        airlineCode: activeAirline,
        flightNumber: current,
        canonicalFlightKey: null,
        error: 'Maximum 4 flight-number digits allowed.',
      };
    }

    // Reject symbols, internal spaces, or letters after digits
    if (/[^A-Z0-9]/.test(clean) || /^[A-Z0-9]{2}\d+[A-Z]+$/.test(clean) || /^\d+[A-Z]+$/.test(clean)) {
      // Exception: 1 digit + 1 letter + digits (e.g. "6E123") is handled below, not rejected here
      if (!/^\d[A-Z]\d{1,4}$/.test(clean)) {
        return {
          accepted: false,
          airlineCode: activeAirline,
          flightNumber: current,
          canonicalFlightKey: null,
          error: 'Use 1–4 digits or 2 airline-code characters followed by 1–4 digits.',
        };
      }
    }

    // Numeric-only paste (1-4 digits, non-zero)
    if (/^\d{1,4}$/.test(clean)) {
      if (/^0+$/.test(clean)) {
        return {
          accepted: false,
          airlineCode: activeAirline,
          flightNumber: current,
          canonicalFlightKey: null,
          error: 'Use 1–4 digits or 2 airline-code characters followed by 1–4 digits.',
        };
      }
      const displayDigits = this.formatDisplayNumericDigits(clean, activeAirline);
      const validation = this.validateFlightInput(`${activeAirline}${displayDigits}`);
      if (validation.status === 'valid' && validation.canonicalFlightKey) {
        return {
          accepted: true,
          airlineCode: activeAirline,
          flightNumber: displayDigits,
          canonicalFlightKey: validation.canonicalFlightKey,
        };
      }
    }

    // Prefixed paste (2-char carrier + 1-4 digits)
    if (clean.length >= 3 && clean.length <= 6) {
      const prefix = clean.slice(0, 2);
      const rest = clean.slice(2);
      if (this.isValidAirlinePrefix(prefix) && /^\d{1,4}$/.test(rest) && !/^0+$/.test(rest)) {
        const displayDigits = this.formatDisplayNumericDigits(rest, prefix);
        const validation = this.validateFlightInput(`${prefix}${displayDigits}`);
        if (validation.status === 'valid' && validation.canonicalFlightKey) {
          return {
            accepted: true,
            airlineCode: prefix,
            flightNumber: displayDigits,
            canonicalFlightKey: validation.canonicalFlightKey,
          };
        }
      }
    }

    return {
      accepted: false,
      airlineCode: activeAirline,
      flightNumber: current,
      canonicalFlightKey: null,
      error: 'Use 1–4 digits or 2 airline-code characters followed by 1–4 digits.',
    };
  }

  /**
   * Normalizes live AODB feed flight records into a canonical key.
   */
  public static normalizeLiveFlightKey(flight: {
    flightNumber?: string;
    airlineCode_iata?: string;
  }): string {
    if (!flight) return '';
    const rawFlt = (flight.flightNumber || '').trim().toUpperCase().replace(/\s+/g, '');
    const airlineHint = (flight.airlineCode_iata || '').trim().toUpperCase();

    const prefixMatch = rawFlt.match(/^([A-Z]{2,3}|[A-Z]\d|\d[A-Z])(\d+.*)$/);
    let airline = airlineHint || 'EK';
    let digits = rawFlt;

    if (prefixMatch) {
      airline = prefixMatch[1];
      digits = prefixMatch[2];
    }

    // Clean out trailing spaces/Z
    const cleanDigits = digits.replace(/\D/g, '');
    if (!cleanDigits || cleanDigits.length > 4) return '';

    if (airline === 'EK' || airline === 'FZ') {
      return `${airline}${cleanDigits.padStart(4, '0')}`;
    }

    return `${airline}${cleanDigits}`;
  }

  /**
   * Universal Exact Matching Rule helper for DxbRawFlight items.
   * NEVER uses startsWith(), includes(), contains(), or fuzzy search.
   * ONLY checks exact canonical flight key equality.
   */
  public static isExactFlightKeyMatch(flight: DxbRawFlight, canonicalFlightKey: string): boolean {
    if (!flight || !canonicalFlightKey) return false;
    const flightKey = (flight as any).canonicalFlightKey || this.normalizeLiveFlightKey(flight);
    return Boolean(flightKey && flightKey === canonicalFlightKey);
  }

  /**
   * Exact flight lookup in live flight feed.
   * Rejects incomplete or invalid inputs without performing lookup.
   */
  public static lookupExactFlight(
    rawInput?: string | null,
    flights?: DxbRawFlight[]
  ): DxbRawFlight | null {
    const canonicalKey = this.toCanonicalFlightKey(rawInput);
    if (!canonicalKey || !Array.isArray(flights) || flights.length === 0) {
      return null;
    }

    for (const f of flights) {
      if (this.isExactFlightKeyMatch(f, canonicalKey)) {
        return f;
      }
    }
    return null;
  }

  /**
   * Exact routing lookup in routing map.
   * Rejects incomplete or invalid inputs without performing lookup.
   */
  public static lookupExactRouting<T>(
    rawInput: string | null | undefined,
    routingMap: Map<string, T>
  ): T | null {
    const canonicalKey = this.toCanonicalFlightKey(rawInput);
    if (!canonicalKey || !routingMap) {
      return null;
    }
    return routingMap.get(canonicalKey) || null;
  }

  /**
   * Universal Routing Map lookup helper with detailed status.
   */
  public static lookupRoutingExact<T>(
    routingMap: Map<string, T>,
    rawInput?: string | null
  ): { found: boolean; canonicalFlightKey: string; record?: T; error?: string } {
    const validation = this.validateFlightInput(rawInput);
    if (validation.status !== 'valid' || !validation.canonicalFlightKey) {
      return {
        found: false,
        canonicalFlightKey: '',
        error: validation.message || 'Flight Not Found',
      };
    }

    const record = routingMap.get(validation.canonicalFlightKey);
    if (record) {
      return {
        found: true,
        canonicalFlightKey: validation.canonicalFlightKey,
        record,
      };
    }

    return {
      found: false,
      canonicalFlightKey: validation.canonicalFlightKey,
      error: 'Flight Not Found',
    };
  }
}
