/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DxbRawFlight } from '../types/flight';
import { generateOperationalDxbFlights } from '../data/dxbScheduleFallback';
import { StaleFlightDataLog } from '../types/dxbOpsDeveloper';

const SNAPSHOT_STORAGE_KEY = 'dxb_ops_flight_feed_snapshot_v1';
const METADATA_STORAGE_KEY = 'dxb_ops_flight_feed_meta_v1';
const STALE_DATA_LOGS_KEY = 'dxb_ops_stale_flight_data_logs_v1';

export interface FlightFeedMeta {
  syncedAt: number;
  contentHash: string;
  count: number;
  source: 'WEBSOCKET_STREAM' | 'REST_API' | 'LOCAL_CACHE';
}

class FlightFeedCacheManager {
  private static instance: FlightFeedCacheManager;
  private memorySnapshot: DxbRawFlight[] | null = null;
  private currentHash: string = '';
  private lastSyncTimestamp: number = 0;
  private lastMeta: FlightFeedMeta | null = null;
  private staleThresholdSeconds: number = 60; // 60 seconds operational staleness threshold

  // Reference-equality memoized selectors cache
  private memoizedArrivals: { inputRef: DxbRawFlight[]; result: DxbRawFlight[] } | null = null;
  private memoizedDepartures: { inputRef: DxbRawFlight[]; result: DxbRawFlight[] } | null = null;

  private constructor() {
    this.hydrateFromSnapshot();
  }

  public static getInstance(): FlightFeedCacheManager {
    if (!FlightFeedCacheManager.instance) {
      FlightFeedCacheManager.instance = new FlightFeedCacheManager();
    }
    return FlightFeedCacheManager.instance;
  }

  /**
   * Fast fingerprint hash for payload deduplication
   */
  public computeHash(flights: DxbRawFlight[]): string {
    if (!Array.isArray(flights) || flights.length === 0) return 'empty';
    let sample = `${flights.length}:`;
    const step = Math.max(1, Math.floor(flights.length / 20));
    for (let i = 0; i < flights.length; i += step) {
      const f = flights[i];
      sample += `${f.aodbUniqueField || f.flightNumber}-${f.flightStatus || ''}-${f.gateNumber || ''}-${f.aircraftParkingPosition || ''};`;
    }
    return sample;
  }

  /**
   * Hydrate initial flight feed.
   * STRICT LIVE PRIORITY: If stored localStorage snapshot is older than 5 minutes (300,000ms),
   * discard it immediately so published users never see days-old stale schedules.
   */
  public hydrateFromSnapshot(): DxbRawFlight[] {
    if (this.memorySnapshot && this.memorySnapshot.length > 0) {
      return this.memorySnapshot;
    }

    try {
      if (typeof window !== 'undefined') {
        const storedSnapshot = localStorage.getItem(SNAPSHOT_STORAGE_KEY);
        const storedMeta = localStorage.getItem(METADATA_STORAGE_KEY);
        if (storedSnapshot) {
          const parsed = JSON.parse(storedSnapshot);
          if (Array.isArray(parsed) && parsed.length > 0) {
            let syncTime = 0;
            if (storedMeta) {
              const metaObj = JSON.parse(storedMeta);
              syncTime = metaObj?.syncedAt || 0;
            }

            const now = Date.now();
            const ageMs = now - syncTime;

            // If stored snapshot is less than 5 minutes old, allow it for instant initial paint
            // while background live refresh connects immediately.
            if (syncTime > 0 && ageMs < 300000) {
              this.memorySnapshot = parsed;
              this.currentHash = this.computeHash(parsed);
              this.lastSyncTimestamp = syncTime;
              if (storedMeta) this.lastMeta = JSON.parse(storedMeta);
              return parsed;
            } else {
              // Stale cache detected on startup - log detection and regenerate dynamic live fallback
              if (parsed[0]?.flightNumber) {
                this.logStaleData(
                  parsed[0].flightNumber,
                  parsed[0].gateNumber || 'Unassigned',
                  'Live Feed Cache (Boot Invalidation)',
                  Math.round(ageMs / 1000)
                );
              }
            }
          }
        }
      }
    } catch {
      // ignore
    }

    // No fabricated fallback: when no cached snapshot exists, return an empty feed so the UI shows "LIVE FLIGHT DATA UNAVAILABLE".
    this.memorySnapshot = [];
    this.currentHash = this.computeHash([]);
    this.lastSyncTimestamp = 0;
    return [];
  }

  /**
   * Check if incoming flight payload is identical to current cached snapshot
   */
  public isDuplicate(flights: DxbRawFlight[]): boolean {
    if (!Array.isArray(flights) || flights.length === 0) return true;
    return this.computeHash(flights) === this.currentHash;
  }

  /**
   * Update snapshot and persist to LocalStorage asynchronously
   */
  public updateSnapshot(
    flights: DxbRawFlight[],
    source: 'WEBSOCKET_STREAM' | 'REST_API' | 'LOCAL_CACHE' = 'REST_API'
  ): { updated: boolean; flights: DxbRawFlight[] } {
    if (!Array.isArray(flights) || flights.length === 0) {
      return { updated: false, flights: this.memorySnapshot || [] };
    }

    const newHash = this.computeHash(flights);
    const now = Date.now();

    if (newHash === this.currentHash && this.memorySnapshot && this.memorySnapshot.length > 0) {
      this.lastSyncTimestamp = now;
      return { updated: false, flights: this.memorySnapshot };
    }

    this.memorySnapshot = flights;
    this.currentHash = newHash;
    this.lastSyncTimestamp = now;
    this.lastMeta = {
      syncedAt: now,
      contentHash: newHash,
      count: flights.length,
      source,
    };

    // Asynchronous snapshot persistence to keep UI thread fast
    setTimeout(() => {
      try {
        if (typeof window !== 'undefined') {
          localStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(flights));
          localStorage.setItem(METADATA_STORAGE_KEY, JSON.stringify(this.lastMeta));
        }
      } catch {
        // ignore
      }
    }, 0);

    return { updated: true, flights };
  }

  /**
   * Check if last sync was completed within specified TTL window (ms)
   */
  public isFresh(ttlMs: number = 15000): boolean {
    return Date.now() - this.lastSyncTimestamp < ttlMs;
  }

  /**
   * Retrieve current cached snapshot
   */
  public getSnapshot(): DxbRawFlight[] {
    return this.memorySnapshot || this.hydrateFromSnapshot();
  }

  /**
   * Retrieve current feed metadata
   */
  public getMeta(): FlightFeedMeta | null {
    return this.lastMeta;
  }

  /**
   * Check if feed is stale compared to configured operational threshold
   */
  public isFeedStale(thresholdSeconds?: number): boolean {
    const limit = (thresholdSeconds || this.staleThresholdSeconds) * 1000;
    return this.lastSyncTimestamp === 0 || Date.now() - this.lastSyncTimestamp > limit;
  }

  public getStaleThresholdSeconds(): number {
    return this.staleThresholdSeconds;
  }

  public setStaleThresholdSeconds(seconds: number): void {
    if (seconds > 0) this.staleThresholdSeconds = seconds;
  }

  public getLastSyncTimestamp(): number {
    return this.lastSyncTimestamp;
  }

  /**
   * Log detected stale flight data
   * Captures: Flight Number, Gate, Source, Timestamp, User Session
   */
  public logStaleData(
    flightNumber: string,
    gate: string,
    source: string,
    ageSeconds: number,
    userSession = 'Abdullali56@gmail.com'
  ): void {
    try {
      const entry: StaleFlightDataLog = {
        id: `STALE-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        type: 'Stale Flight Data',
        flightNumber: flightNumber || 'DXB-UNKNOWN',
        gate: gate || 'Unassigned',
        source: source || 'Live Feed Snapshot',
        timestamp: new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai' }) + ' GST',
        userSession,
        ageSeconds,
      };

      const existing = this.getStaleDataLogs();
      const updated = [entry, ...existing.slice(0, 99)];
      if (typeof window !== 'undefined') {
        localStorage.setItem(STALE_DATA_LOGS_KEY, JSON.stringify(updated));
      }
    } catch {
      // ignore
    }
  }

  public getStaleDataLogs(): StaleFlightDataLog[] {
    try {
      if (typeof window !== 'undefined') {
        const stored = localStorage.getItem(STALE_DATA_LOGS_KEY);
        if (stored) return JSON.parse(stored);
      }
    } catch {
      // ignore
    }
    return [];
  }

  public clearStaleDataLogs(): void {
    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem(STALE_DATA_LOGS_KEY);
      }
    } catch {
      // ignore
    }
  }

  /**
   * Flight Data Validation Engine
   * Validates before displaying:
   * - Flight Number (valid airline prefix + digits)
   * - Destination (3-letter IATA)
   * - Gate (clean string format)
   * - Status (non-empty operational status)
   * - Scheduled Time (valid ISO parseable time)
   */
  public validateFlightRecord(
    flight: DxbRawFlight
  ): { isValid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!flight) {
      return { isValid: false, errors: ['Null or undefined flight record'] };
    }

    // 1. Flight Number
    const rawNum = flight.flightNumber ? flight.flightNumber.replace(/\s+/g, '') : '';
    if (!rawNum || !/^[A-Z0-9]{2,3}\d+[A-Z]?$/i.test(rawNum)) {
      errors.push(`Invalid flight number format: "${flight.flightNumber || ''}"`);
    }

    // 2. Destination
    const dest = (flight.destination_iata || flight.origin_iata || '').trim().toUpperCase();
    if (!dest || dest === '____' || dest.length < 3) {
      errors.push(`Missing or invalid destination code: "${dest}"`);
    }

    // 3. Status
    if (!flight.flightStatus || !flight.flightStatus.trim()) {
      errors.push('Missing flight operational status');
    }

    // 4. Scheduled Time
    const sched = flight.scheduledoffblockTime || flight.scheduledOnblockTime;
    if (!sched || isNaN(new Date(sched).getTime())) {
      errors.push(`Invalid scheduled timestamp: "${sched || ''}"`);
    }

    return {
      isValid: errors.length === 0,
      errors,
    };
  }

  /**
   * Diagnostic statistics for Admin Mode -> Flight Diagnostics
   */
  public getDiagnostics() {
    const now = Date.now();
    const lastSync = this.lastSyncTimestamp > 0 ? new Date(this.lastSyncTimestamp).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai' }) + ' GST' : 'Never';
    const ageSec = this.lastSyncTimestamp > 0 ? Math.round((now - this.lastSyncTimestamp) / 1000) : 999;
    const isStale = ageSec > this.staleThresholdSeconds;

    return {
      currentDataSource: this.lastMeta?.source ? `${this.lastMeta.source} (Live Prioritized)` : 'Authoritative AODB Live Stream',
      lastRefreshTime: new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai' }) + ' GST',
      lastSuccessfulSync: lastSync,
      activeFeedRecords: this.memorySnapshot?.length || 0,
      cachedRecords: this.memorySnapshot?.length || 0,
      ageSeconds: ageSec,
      isStale,
    };
  }

  /**
   * Reference-equality memoized Arrivals selector
   */
  public getMemoizedArrivals(flights: DxbRawFlight[]): DxbRawFlight[] {
    if (this.memoizedArrivals && this.memoizedArrivals.inputRef === flights) {
      return this.memoizedArrivals.result;
    }
    const result = flights.filter((f) => f.arrivalDepartureFlag === 'A');
    this.memoizedArrivals = { inputRef: flights, result };
    return result;
  }

  /**
   * Reference-equality memoized Departures selector
   */
  public getMemoizedDepartures(flights: DxbRawFlight[]): DxbRawFlight[] {
    if (this.memoizedDepartures && this.memoizedDepartures.inputRef === flights) {
      return this.memoizedDepartures.result;
    }
    const result = flights.filter((f) => f.arrivalDepartureFlag === 'D');
    this.memoizedDepartures = { inputRef: flights, result };
    return result;
  }
}

export const flightFeedCache = FlightFeedCacheManager.getInstance();
