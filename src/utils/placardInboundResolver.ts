/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DxbRawFlight } from '../types/flight';
import {
  cleanGateOrStand,
  getDxbDateKey,
  isExactCanonicalFlightMatch,
  parseCanonicalFlightQuery,
  parseDxbFlightDateTime,
} from './flightUtils';

export interface PlacardInboundHeaderInfo {
  displayInbound: string;
  originIata: string;
  arrivalGate: string;
  line1: string;
  line2: string;
  matchedFlight: DxbRawFlight | null;
}

const INVALID_ORIGIN_VALUES = new Set(['', '—', '-', 'DXB', 'DWC', 'N/A', 'NA', 'TBA', 'UNASSIGNED']);
const INVALID_GATE_VALUES = new Set(['', '—', '-', 'N/A', 'NA', 'NONE', 'TBA', 'UNASSIGNED', 'REMOTE', 'BUS']);

function getArrivalOperationalIso(flight: DxbRawFlight): string | undefined {
  return (
    flight.estimatedOnBlockTime ||
    flight.scheduledOnblockTime ||
    flight.actualOnBlockTime ||
    flight.actualLandingTime
  );
}

/**
 * Resolves compact two-line Paging Placard inbound flight display strictly from
 * authorized DXB OPS Live Arrivals.
 * - Never invents origin or arrival gate.
 * - Never borrows origin from outbound routing or arrival gate from departure gate.
 * - Never substitutes aircraft stand / parking position for arrival gate.
 */
export function resolvePlacardInboundHeaderInfo(
  inboundFlight?: string,
  liveFlights?: DxbRawFlight[],
  nowMs = Date.now()
): PlacardInboundHeaderInfo {
  const rawUpper = (inboundFlight || '').trim().toUpperCase();
  const withoutPrefix = rawUpper.replace(/^I\/B\s*/i, '').trim();

  if (!withoutPrefix) {
    return {
      displayInbound: '———',
      originIata: '',
      arrivalGate: '',
      line1: 'I/B ———',
      line2: 'ARR TBA',
      matchedFlight: null,
    };
  }

  const displayInbound = /^\d+$/.test(withoutPrefix)
    ? `EK${withoutPrefix}`
    : withoutPrefix;

  const parsed = parseCanonicalFlightQuery(withoutPrefix, 'EK');
  const arrivalMatches =
    parsed && Array.isArray(liveFlights) && liveFlights.length > 0
      ? liveFlights.filter((f) => {
          const isArrival = f.arrivalDepartureFlag === 'A' || f.aviation === 'arrival';
          if (!isArrival) return false;
          return isExactCanonicalFlightMatch(f, parsed);
        })
      : [];

  let matchedFlight: DxbRawFlight | null = null;
  if (arrivalMatches.length === 1) {
    matchedFlight = arrivalMatches[0];
  } else if (arrivalMatches.length > 1) {
    const nonCancelled = arrivalMatches.filter(
      (f) => !(f.flightStatus || '').toLowerCase().includes('cancelled')
    );
    const activePool = nonCancelled.length > 0 ? nonCancelled : arrivalMatches;

    const dxbToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(
      new Date(nowMs)
    );
    const todayMatches = activePool.filter(
      (f) => getDxbDateKey(getArrivalOperationalIso(f)) === dxbToday
    );
    const datePool = todayMatches.length > 0 ? todayMatches : activePool;

    if (datePool.length === 1) {
      matchedFlight = datePool[0];
    } else {
      const scored = [...datePool].sort((a, b) => {
        const aTime = parseDxbFlightDateTime(getArrivalOperationalIso(a))?.getTime();
        const bTime = parseDxbFlightDateTime(getArrivalOperationalIso(b))?.getTime();
        const aDiff = typeof aTime === 'number' ? Math.abs(aTime - nowMs) : Number.MAX_SAFE_INTEGER;
        const bDiff = typeof bTime === 'number' ? Math.abs(bTime - nowMs) : Number.MAX_SAFE_INTEGER;
        if (aDiff !== bDiff) return aDiff - bDiff;
        const aHasGate = cleanGateOrStand(a.gateNumber) ? 1 : 0;
        const bHasGate = cleanGateOrStand(b.gateNumber) ? 1 : 0;
        return bHasGate - aHasGate;
      });
      matchedFlight = scored[0] || null;
    }
  }

  const rawOrigin = (matchedFlight?.origin_iata || '').trim().toUpperCase();
  const originIata =
    /^[A-Z]{3,4}$/.test(rawOrigin) && !INVALID_ORIGIN_VALUES.has(rawOrigin)
      ? rawOrigin
      : '';

  const cleanedGate = cleanGateOrStand(matchedFlight?.gateNumber).toUpperCase().replace(/\s+/g, '');
  const isStandLabel = cleanedGate.startsWith('STAND') || cleanedGate.startsWith('REMOTE');
  const arrivalGate =
    cleanedGate && !INVALID_GATE_VALUES.has(cleanedGate) && !isStandLabel
      ? cleanedGate
      : '';

  const line1 = originIata ? `I/B ${displayInbound}/${originIata}` : `I/B ${displayInbound}`;
  const line2 = `ARR ${arrivalGate || 'TBA'}`;

  return {
    displayInbound,
    originIata,
    arrivalGate,
    line1,
    line2,
    matchedFlight,
  };
}
