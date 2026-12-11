/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { APPROVED_DESTINATIONS, DestinationLookupService } from './DestinationLookupService';
import { FlightNormalizationLookupService } from './FlightNormalizationLookupService';
import type { FlightPlacardEntry } from '../types/placard';
import type { DxbRawFlight } from '../types/flight';

export type RoutingType = 'Single Destination' | 'Multi-Sector' | 'Seasonal' | 'Temporary Override';
export type RoutingSource = 'Authorized Live Feed' | 'Manual Control Settings Routing' | 'Seasonal Routing' | 'Temporary Override' | 'Approved Static Reference';

export interface FlightRoutingVersion {
  version: number;
  destinationSectors: string[];
  canonicalRouting: string;
  effectiveFrom?: string;
  effectiveUntil?: string;
  changedAt: string;
  changedBy: string;
  reason: string;
  source: RoutingSource;
}

export interface FlightRouting {
  id: string;
  airlineCode: string;
  flightNumber: string;
  canonicalFlightKey: string;
  routingType: RoutingType;
  destinationSectors: string[];
  canonicalRouting: string;
  active: boolean;
  effectiveFrom?: string; // YYYY-MM-DD
  effectiveUntil?: string; // YYYY-MM-DD
  source: RoutingSource;
  notes?: string;
  overrideReason?: string; // Required if unrecognized airport code override
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  version: number;
  versionHistory?: FlightRoutingVersion[];
}

export interface RoutingValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
}

export interface RoutingConflictReport {
  hasConflict: boolean;
  flightKey: string;
  conflictingRecords: FlightRouting[];
  message?: string;
}

/**
 * Standard Canonical Flight Routing Resolution Model
 */
export interface ResolvedFlightRouting {
  canonicalFlightKey: string;
  operationalDate: string;
  destinationSectors: string[];
  canonicalRouting: string;
  fullDestinationNames: string[];
  fullDestinationDisplay: string;
  source: RoutingSource | string;
  routingDataVersion: string;
  routingSchemaVersion: string;
  resolvedAt: string;
  cacheKey: string;
  hasConflict: boolean;
  conflictMessage?: string;
  diagnosticsWarning?: string;
  conflictingRecords?: FlightRouting[];
  // Backward compatibility alias for fullDestinationDisplay
  fullDestination: string;
}

export type FlightRoutingResolution = ResolvedFlightRouting;

interface PersistedRoutingCache {
  buildId: string;
  routingDataVersion: string;
  routingSchemaVersion: string;
  savedAt: string;
  expiresAt: number;
  routings: FlightRouting[];
  sourcePriority: RoutingSource[];
}

const CACHE_METADATA_KEY = 'dxb_ops_routing_cache_v3';
const ROUTING_SCHEMA_VERSION = 'schema-v3';
const BUILD_ID = 'DXB-OPS-20261207-PROD';

export const DEFAULT_SOURCE_PRIORITY: RoutingSource[] = [
  'Temporary Override',
  'Seasonal Routing',
  'Manual Control Settings Routing',
  'Authorized Live Feed',
  'Approved Static Reference',
];

export class FlightRoutingService {
  private static routingDataVersion = 'data-v1';
  private static routingSchemaVersion = ROUTING_SCHEMA_VERSION;
  private static buildId = BUILD_ID;
  private static isSyncActive = true;
  private static hasServerInitialized = false;
  private static syncWarning: string | null = null;

  private static memoryRoutings: FlightRouting[] | null = null;
  private static memorySourcePriority: RoutingSource[] | null = null;
  private static resolutionCache = new Map<string, ResolvedFlightRouting>();
  private static cacheVersion = 0;
  private static listeners = new Set<() => void>();
  private static processedEventIds = new Set<string>();

  private static parseRoutingVersionNumber(version?: string): number {
    const match = String(version || '').match(/data-v(\d+)/);
    return match ? parseInt(match[1], 10) : 0;
  }

  /**
   * Shared Flight Number Normalization Function
   * Accepts inputs such as: 652, EK652, EK0652, EK 652, ek652, ek 0652 -> EK0652
   * For FZ flights: FZ550, FZ0550, FZ 550, fz550 -> FZ0550
   * Does NOT convert FZ to EK and never infers airline from destination or gate.
   */
  public static normalizeFlightKey(
    flightInput: string,
    defaultAirline = 'EK'
  ): { airlineCode: string; flightNumber: string; canonicalFlightKey: string } {
    const res = FlightNormalizationLookupService.normalizeAndValidateFlight(flightInput, { defaultAirline, allowBareDigits: true });
    if (!res.isValid) {
      const fallbackAir = (defaultAirline || 'EK').toUpperCase();
      return {
        airlineCode: fallbackAir,
        flightNumber: '',
        canonicalFlightKey: `${fallbackAir}0000`,
      };
    }
    return {
      airlineCode: res.airlineCode,
      flightNumber: res.flightNumber,
      canonicalFlightKey: res.canonicalFlightKey,
    };
  }

  /**
   * Initial seed routing records including required EK652 = CMB/MLE
   */
  public static getInitialRoutings(): FlightRouting[] {
    const nowISO = new Date().toISOString();
    return [
      {
        id: 'rout-EK0652',
        airlineCode: 'EK',
        flightNumber: '652',
        canonicalFlightKey: 'EK0652',
        routingType: 'Multi-Sector',
        destinationSectors: ['CMB', 'MLE'],
        canonicalRouting: 'CMB/MLE',
        active: true,
        source: 'Manual Control Settings Routing',
        notes: 'Authoritative multi-sector configuration for EK652 (Colombo / Male).',
        createdAt: nowISO,
        createdBy: 'System AOCC',
        updatedAt: nowISO,
        updatedBy: 'System AOCC',
        version: 1,
        versionHistory: [
          {
            version: 1,
            destinationSectors: ['CMB', 'MLE'],
            canonicalRouting: 'CMB/MLE',
            changedAt: nowISO,
            changedBy: 'System AOCC',
            reason: 'Initial authoritative multi-sector setup',
            source: 'Manual Control Settings Routing',
          },
        ],
      },
      {
        id: 'rout-EK0338',
        airlineCode: 'EK',
        flightNumber: '338',
        canonicalFlightKey: 'EK0338',
        routingType: 'Multi-Sector',
        destinationSectors: ['CEB', 'CRK'],
        canonicalRouting: 'CEB/CRK',
        active: true,
        source: 'Manual Control Settings Routing',
        notes: 'Authoritative multi-sector configuration for EK338 (Cebu / Clark).',
        createdAt: nowISO,
        createdBy: 'System AOCC',
        updatedAt: nowISO,
        updatedBy: 'System AOCC',
        version: 1,
      },
      {
        id: 'rout-EK0348',
        airlineCode: 'EK',
        flightNumber: '348',
        canonicalFlightKey: 'EK0348',
        routingType: 'Multi-Sector',
        destinationSectors: ['SIN', 'PNH'],
        canonicalRouting: 'SIN/PNH',
        active: true,
        source: 'Manual Control Settings Routing',
        notes: 'Authoritative multi-sector configuration for EK348 (Singapore / Phnom Penh).',
        createdAt: nowISO,
        createdBy: 'System AOCC',
        updatedAt: nowISO,
        updatedBy: 'System AOCC',
        version: 1,
      },
      {
        id: 'rout-EK0384',
        airlineCode: 'EK',
        flightNumber: '384',
        canonicalFlightKey: 'EK0384',
        routingType: 'Multi-Sector',
        destinationSectors: ['BKK', 'HKG'],
        canonicalRouting: 'BKK/HKG',
        active: true,
        source: 'Manual Control Settings Routing',
        notes: 'Authoritative multi-sector configuration for EK384 (Bangkok / Hong Kong).',
        createdAt: nowISO,
        createdBy: 'System AOCC',
        updatedAt: nowISO,
        updatedBy: 'System AOCC',
        version: 1,
      },
      {
        id: 'rout-EK0412',
        airlineCode: 'EK',
        flightNumber: '412',
        canonicalFlightKey: 'EK0412',
        routingType: 'Multi-Sector',
        destinationSectors: ['SYD', 'CHC'],
        canonicalRouting: 'SYD/CHC',
        active: true,
        source: 'Manual Control Settings Routing',
        notes: 'Authoritative multi-sector configuration for EK412 (Sydney / Christchurch).',
        createdAt: nowISO,
        createdBy: 'System AOCC',
        updatedAt: nowISO,
        updatedBy: 'System AOCC',
        version: 1,
      },
      {
        id: 'rout-EK0414',
        airlineCode: 'EK',
        flightNumber: '414',
        canonicalFlightKey: 'EK0414',
        routingType: 'Multi-Sector',
        destinationSectors: ['SYD', 'CHC'],
        canonicalRouting: 'SYD/CHC',
        active: true,
        source: 'Manual Control Settings Routing',
        notes: 'Authoritative multi-sector configuration for EK414 (Sydney / Christchurch).',
        createdAt: nowISO,
        createdBy: 'System AOCC',
        updatedAt: nowISO,
        updatedBy: 'System AOCC',
        version: 1,
        versionHistory: [
          {
            version: 1,
            destinationSectors: ['SYD', 'CHC'],
            canonicalRouting: 'SYD/CHC',
            changedAt: nowISO,
            changedBy: 'System AOCC',
            reason: 'Initial authoritative multi-sector setup',
            source: 'Manual Control Settings Routing',
          },
        ],
      },
      {
        id: 'rout-EK0787',
        airlineCode: 'EK',
        flightNumber: '787',
        canonicalFlightKey: 'EK0787',
        routingType: 'Multi-Sector',
        destinationSectors: ['ACC', 'ABJ'],
        canonicalRouting: 'ACC/ABJ',
        active: true,
        source: 'Manual Control Settings Routing',
        notes: 'Authoritative multi-sector configuration for EK787 (Accra / Abidjan).',
        createdAt: nowISO,
        createdBy: 'System AOCC',
        updatedAt: nowISO,
        updatedBy: 'System AOCC',
        version: 1,
      },
      {
        id: 'rout-EK0797',
        airlineCode: 'EK',
        flightNumber: '797',
        canonicalFlightKey: 'EK0797',
        routingType: 'Multi-Sector',
        destinationSectors: ['CKY', 'DSS'],
        canonicalRouting: 'CKY/DSS',
        active: true,
        source: 'Manual Control Settings Routing',
        notes: 'Authoritative multi-sector configuration for EK797 (Conakry / Dakar).',
        createdAt: nowISO,
        createdBy: 'System AOCC',
        updatedAt: nowISO,
        updatedBy: 'System AOCC',
        version: 1,
      },
      {
        id: 'rout-EK0255',
        airlineCode: 'EK',
        flightNumber: '255',
        canonicalFlightKey: 'EK0255',
        routingType: 'Multi-Sector',
        destinationSectors: ['BCN', 'MEX'],
        canonicalRouting: 'BCN/MEX',
        active: true,
        source: 'Manual Control Settings Routing',
        notes: 'Authoritative multi-sector configuration for EK255 (Barcelona / Mexico City).',
        createdAt: nowISO,
        createdBy: 'System AOCC',
        updatedAt: nowISO,
        updatedBy: 'System AOCC',
        version: 1,
      },
      {
        id: 'rout-EK0600',
        airlineCode: 'EK',
        flightNumber: '600',
        canonicalFlightKey: 'EK0600',
        routingType: 'Single Destination',
        destinationSectors: ['KHI'],
        canonicalRouting: 'KHI',
        active: true,
        source: 'Manual Control Settings Routing',
        notes: 'Karachi operational routing',
        createdAt: nowISO,
        createdBy: 'System AOCC',
        updatedAt: nowISO,
        updatedBy: 'System AOCC',
        version: 1,
      },
      {
        id: 'rout-EK0585',
        airlineCode: 'EK',
        flightNumber: '585',
        canonicalFlightKey: 'EK0585',
        routingType: 'Single Destination',
        destinationSectors: ['DAC'],
        canonicalRouting: 'DAC',
        active: true,
        source: 'Manual Control Settings Routing',
        notes: 'Dhaka operational routing',
        createdAt: nowISO,
        createdBy: 'System AOCC',
        updatedAt: nowISO,
        updatedBy: 'System AOCC',
        version: 1,
      },
      {
        id: 'rout-FZ0501',
        airlineCode: 'FZ',
        flightNumber: '501',
        canonicalFlightKey: 'FZ0501',
        routingType: 'Single Destination',
        destinationSectors: ['KHI'],
        canonicalRouting: 'KHI',
        active: true,
        source: 'Manual Control Settings Routing',
        notes: 'flydubai Karachi routing',
        createdAt: nowISO,
        createdBy: 'System AOCC',
        updatedAt: nowISO,
        updatedBy: 'System AOCC',
        version: 1,
      },
    ];
  }

  public static getRoutingDataVersion(): string {
    return this.routingDataVersion;
  }

  public static getRoutingSchemaVersion(): string {
    return this.routingSchemaVersion;
  }

  public static getBuildId(): string {
    return this.buildId;
  }

  public static isSharedSyncActive(): boolean {
    return this.isSyncActive;
  }

  public static getSyncWarning(): string | null {
    return this.syncWarning;
  }

  public static clearResolutionCache(): void {
    this.resolutionCache.clear();
    this.cacheVersion += 1;
  }

  private static notifyListeners(): void {
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch {}
    });
  }

  private static dispatchWindowUpdate(affectedFlightKeys?: string[]): void {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('flight_routings:updated', {
          detail: {
            routings: this.getRoutings(),
            routingVersion: this.routingDataVersion,
            affectedFlightKeys,
          },
        })
      );
    }
  }

  public static subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    const windowHandler = () => {
      this.clearResolutionCache();
      listener();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('flight_routings:updated', windowHandler);
    }
    return () => {
      this.listeners.delete(listener);
      if (typeof window !== 'undefined') {
        window.removeEventListener('flight_routings:updated', windowHandler);
      }
    };
  }

  // Versioned temporary read cache (Strictly non-authoritative)
  private static readVersionedCache(): PersistedRoutingCache | null {
    try {
      if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(CACHE_METADATA_KEY);
        if (!raw) return null;
        const parsed: PersistedRoutingCache = JSON.parse(raw);
        if (
          parsed &&
          parsed.routingSchemaVersion === ROUTING_SCHEMA_VERSION &&
          Array.isArray(parsed.routings) &&
          Date.now() < (parsed.expiresAt || 0)
        ) {
          return parsed;
        }
      }
    } catch {}
    return null;
  }

  private static writeVersionedCache(): void {
    try {
      if (typeof window !== 'undefined' && typeof localStorage !== 'undefined' && this.memoryRoutings) {
        const payload: PersistedRoutingCache = {
          buildId: this.buildId,
          routingDataVersion: this.routingDataVersion,
          routingSchemaVersion: this.routingSchemaVersion,
          savedAt: new Date().toISOString(),
          expiresAt: Date.now() + 24 * 60 * 60 * 1000, // 24-hour cache limit
          routings: this.memoryRoutings,
          sourcePriority: this.memorySourcePriority || DEFAULT_SOURCE_PRIORITY,
        };
        localStorage.setItem(CACHE_METADATA_KEY, JSON.stringify(payload));
      }
    } catch {}
  }

  /**
   * Application Startup & Snapshot Hydration:
   * 1. Fetches server routing snapshot with cache: "no-store"
   * 2. Compares server version with local routing cache
   * 3. Replaces obsolete cache and initializes authoritative server data
   */
  public static async initialize(): Promise<void> {
    try {
      const res = await fetch('/api/flight-routings', {
        headers: { 'Cache-Control': 'no-store' },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.success && Array.isArray(data.routings)) {
          this.applySnapshot({
            routingVersion: data.routingVersion || 'data-v1',
            routingSchemaVersion: data.routingSchemaVersion || ROUTING_SCHEMA_VERSION,
            routings: data.routings,
            sourcePriority: data.sourcePriority || DEFAULT_SOURCE_PRIORITY,
            updatedAt: data.updatedAt || new Date().toISOString(),
          });
          this.isSyncActive = true;
          this.syncWarning = null;
          return;
        }
      }
    } catch (err: any) {
      console.warn('[FlightRoutingService] Server API unreachable during startup:', err);
    }

    // Fallback: Check if versioned local cache has verified server version
    const cached = this.readVersionedCache();
    if (cached) {
      this.memoryRoutings = cached.routings;
      this.memorySourcePriority = cached.sourcePriority;
      this.routingDataVersion = cached.routingDataVersion;
      this.isSyncActive = false;
      this.syncWarning = 'ROUTING SYNCHRONIZATION UNAVAILABLE — Displaying last verified server snapshot.';
    } else {
      this.memoryRoutings = this.getInitialRoutings();
      this.memorySourcePriority = [...DEFAULT_SOURCE_PRIORITY];
      this.isSyncActive = false;
      this.syncWarning = 'ROUTING SYNCHRONIZATION UNAVAILABLE — Offline default reference active.';
    }
    this.clearResolutionCache();
    this.notifyListeners();
  }

  /**
   * Applies authoritative snapshot from server API or WebSocket init payload
   */
  public static applySnapshot(snapshot: {
    routingVersion?: string;
    routingSchemaVersion?: string;
    routings?: FlightRouting[];
    sourcePriority?: RoutingSource[];
    updatedAt?: string;
  }): void {
    if (!snapshot) return;

    const currentVer = this.parseRoutingVersionNumber(this.routingDataVersion);
    const incomingVer = this.parseRoutingVersionNumber(snapshot.routingVersion);
    if (this.hasServerInitialized && currentVer > 0 && incomingVer > 0 && incomingVer < currentVer) {
      // Reject stale out-of-order snapshots from overwriting newer committed state
      return;
    }

    if (snapshot.routingVersion) {
      this.routingDataVersion = snapshot.routingVersion;
    }
    if (Array.isArray(snapshot.routings)) {
      const deduped = new Map<string, FlightRouting>();
      for (const r of snapshot.routings) {
        if (r && r.id) {
          deduped.set(r.id, r);
        }
      }
      this.memoryRoutings = Array.from(deduped.values());
    }
    if (Array.isArray(snapshot.sourcePriority) && snapshot.sourcePriority.length > 0) {
      this.memorySourcePriority = snapshot.sourcePriority;
    }
    this.hasServerInitialized = true;
    this.isSyncActive = true;
    this.syncWarning = null;
    this.writeVersionedCache();
    this.clearResolutionCache();
    this.notifyListeners();
    this.dispatchWindowUpdate();
  }

  /**
   * Real-time Multi-User WebSocket Event Handler:
   * Processes server broadcasts without requiring Ctrl+R or page reload.
   */
  public static handleRoutingWebSocketEvent(eventPayload: any): void {
    if (!eventPayload) return;
    const { eventId, eventType, routingVersion, updatedRecord, routings, sourcePriority } = eventPayload;

    if (eventId) {
      if (this.processedEventIds.has(eventId)) {
        return; // Deduplicate
      }
      this.processedEventIds.add(eventId);
      if (this.processedEventIds.size > 1000) {
        const first = this.processedEventIds.values().next().value;
        if (first) this.processedEventIds.delete(first);
      }
    }

    const currentVer = this.parseRoutingVersionNumber(this.routingDataVersion);
    const incomingVer = this.parseRoutingVersionNumber(routingVersion);
    if (this.hasServerInitialized && currentVer > 0 && incomingVer > 0 && incomingVer < currentVer) {
      // Ignore stale out-of-order WS events
      return;
    }

    if (routingVersion) {
      this.routingDataVersion = routingVersion;
    }

    if (eventType === 'routing:snapshot' || eventType === 'routing:imported' || (!eventType && Array.isArray(routings))) {
      if (Array.isArray(routings)) {
        const deduped = new Map<string, FlightRouting>();
        for (const r of routings) {
          if (r && r.id) deduped.set(r.id, r);
        }
        this.memoryRoutings = Array.from(deduped.values());
      }
      if (Array.isArray(sourcePriority)) {
        this.memorySourcePriority = sourcePriority;
      }
    } else if (
      eventType === 'routing:created' ||
      eventType === 'routing:updated' ||
      eventType === 'routing:restored' ||
      eventType === 'routing:activated' ||
      eventType === 'routing:deactivated'
    ) {
      if (updatedRecord && updatedRecord.id) {
        const baseList = this.memoryRoutings ? [...this.memoryRoutings] : [...this.getInitialRoutings()];
        const existingIdx = baseList.findIndex((r) => r.id === updatedRecord.id);
        const filtered = baseList.filter((r) => r.id !== updatedRecord.id);
        if (existingIdx !== -1) {
          filtered.splice(existingIdx, 0, updatedRecord);
          this.memoryRoutings = filtered;
        } else {
          this.memoryRoutings = [updatedRecord, ...filtered];
        }
      }
    } else if (eventType === 'routing:deleted') {
      if (updatedRecord && updatedRecord.id) {
        this.memoryRoutings = (this.memoryRoutings || []).filter((r) => r.id !== updatedRecord.id);
      }
    } else if (eventType === 'routing:version_changed') {
      if (Array.isArray(sourcePriority)) {
        this.memorySourcePriority = sourcePriority;
      }
    }

    this.hasServerInitialized = true;
    this.isSyncActive = true;
    this.syncWarning = null;
    this.writeVersionedCache();
    this.clearResolutionCache();
    this.notifyListeners();
    this.dispatchWindowUpdate(eventPayload.affectedCanonicalFlightKeys);
  }

  /**
   * Synchronous Getter: Returns active memory routings or versioned cache
   */
  public static getRoutings(): FlightRouting[] {
    if (this.hasServerInitialized && Array.isArray(this.memoryRoutings)) {
      return this.memoryRoutings;
    }
    if (this.memoryRoutings && this.memoryRoutings.length > 0) {
      return this.memoryRoutings;
    }
    const cached = this.readVersionedCache();
    if (cached && cached.routings.length > 0) {
      this.memoryRoutings = cached.routings;
      this.routingDataVersion = cached.routingDataVersion;
      return cached.routings;
    }
    const initial = this.getInitialRoutings();
    this.memoryRoutings = initial;
    return initial;
  }

  /**
   * Synchronous Getter: Returns source priority
   */
  public static getSourcePriority(): RoutingSource[] {
    if (this.memorySourcePriority && this.memorySourcePriority.length > 0) {
      return this.memorySourcePriority;
    }
    const cached = this.readVersionedCache();
    if (cached && cached.sourcePriority && cached.sourcePriority.length > 0) {
      this.memorySourcePriority = cached.sourcePriority;
      return cached.sourcePriority;
    }
    return [...DEFAULT_SOURCE_PRIORITY];
  }

  private static async parseErrorMessage(res: Response): Promise<string> {
    try {
      const errBody = await res.json();
      if (errBody?.error) return String(errBody.error);
    } catch {}
    return `HTTP ${res.status} ${res.statusText || 'Server error'}`;
  }

  /**
   * SHARED PERSISTENCE MUTATIONS:
   * Commits to server-side repository and ensures authoritative sync across all users.
   */
  public static async createRouting(record: Partial<FlightRouting>): Promise<{
    success: boolean;
    routingVersion: string;
    updatedRecord: FlightRouting;
  }> {
    const res = await fetch('/api/flight-routings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
      cache: 'no-store',
      body: JSON.stringify(record),
    });

    if (!res.ok) {
      const msg = await this.parseErrorMessage(res);
      throw new Error(`ROUTING SAVE FAILED — SHARED DATA WAS NOT UPDATED: ${msg}`);
    }
    const data = await res.json();
    if (!data.success || !data.routingVersion || !data.updatedRecord) {
      throw new Error(data.error || 'ROUTING SAVE FAILED — SHARED DATA WAS NOT UPDATED');
    }

    this.routingDataVersion = data.routingVersion;
    this.hasServerInitialized = true;
    this.isSyncActive = true;
    this.syncWarning = null;
    this.memoryRoutings = [
      data.updatedRecord,
      ...(this.memoryRoutings || []).filter((r) => r.id !== data.updatedRecord.id),
    ];
    this.writeVersionedCache();
    this.clearResolutionCache();
    this.notifyListeners();
    this.dispatchWindowUpdate(data.affectedCanonicalFlightKeys);

    return {
      success: true,
      routingVersion: data.routingVersion,
      updatedRecord: data.updatedRecord,
    };
  }

  public static async updateRouting(id: string, record: Partial<FlightRouting>): Promise<{
    success: boolean;
    routingVersion: string;
    updatedRecord: FlightRouting;
  }> {
    const res = await fetch(`/api/flight-routings/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
      cache: 'no-store',
      body: JSON.stringify(record),
    });

    if (!res.ok) {
      const msg = await this.parseErrorMessage(res);
      throw new Error(`ROUTING SAVE FAILED — SHARED DATA WAS NOT UPDATED: ${msg}`);
    }
    const data = await res.json();
    if (!data.success || !data.routingVersion || !data.updatedRecord) {
      throw new Error(data.error || 'ROUTING SAVE FAILED — SHARED DATA WAS NOT UPDATED');
    }

    this.routingDataVersion = data.routingVersion;
    this.hasServerInitialized = true;
    this.isSyncActive = true;
    this.syncWarning = null;
    const baseList = this.memoryRoutings || [];
    const existsInList = baseList.some((r) => r.id === id);
    this.memoryRoutings = existsInList
      ? baseList.map((r) => (r.id === id ? data.updatedRecord : r))
      : [data.updatedRecord, ...baseList];
    this.writeVersionedCache();
    this.clearResolutionCache();
    this.notifyListeners();
    this.dispatchWindowUpdate(data.affectedCanonicalFlightKeys);

    return {
      success: true,
      routingVersion: data.routingVersion,
      updatedRecord: data.updatedRecord,
    };
  }

  public static async toggleActiveRouting(id: string, active: boolean, updatedBy?: string): Promise<{
    success: boolean;
    routingVersion: string;
    updatedRecord: FlightRouting;
  }> {
    const endpoint = active ? 'activate' : 'deactivate';
    const res = await fetch(`/api/flight-routings/${encodeURIComponent(id)}/${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
      cache: 'no-store',
      body: JSON.stringify({ updatedBy }),
    });

    if (!res.ok) {
      const msg = await this.parseErrorMessage(res);
      throw new Error(`ROUTING SAVE FAILED — SHARED DATA WAS NOT UPDATED: ${msg}`);
    }
    const data = await res.json();
    if (!data.success || !data.routingVersion) {
      throw new Error(data.error || 'ROUTING SAVE FAILED — SHARED DATA WAS NOT UPDATED');
    }

    this.routingDataVersion = data.routingVersion;
    this.hasServerInitialized = true;
    this.isSyncActive = true;
    this.syncWarning = null;
    if (data.updatedRecord) {
      this.memoryRoutings = (this.memoryRoutings || []).map((r) =>
        r.id === id ? data.updatedRecord : r
      );
    }
    this.writeVersionedCache();
    this.clearResolutionCache();
    this.notifyListeners();
    this.dispatchWindowUpdate(data.affectedCanonicalFlightKeys);

    return {
      success: true,
      routingVersion: data.routingVersion,
      updatedRecord: data.updatedRecord,
    };
  }

  public static async deleteRouting(id: string): Promise<{
    success: boolean;
    routingVersion: string;
  }> {
    const res = await fetch(`/api/flight-routings/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: {
        'Cache-Control': 'no-store',
      },
      cache: 'no-store',
    });

    if (!res.ok) {
      const msg = await this.parseErrorMessage(res);
      throw new Error(`ROUTING SAVE FAILED — SHARED DATA WAS NOT UPDATED: ${msg}`);
    }
    const data = await res.json();
    if (!data.success || !data.routingVersion) {
      throw new Error(data.error || 'ROUTING SAVE FAILED — SHARED DATA WAS NOT UPDATED');
    }

    this.routingDataVersion = data.routingVersion;
    this.hasServerInitialized = true;
    this.isSyncActive = true;
    this.syncWarning = null;
    this.memoryRoutings = (this.memoryRoutings || []).filter((r) => r.id !== id);
    this.writeVersionedCache();
    this.clearResolutionCache();
    this.notifyListeners();
    this.dispatchWindowUpdate(data.affectedCanonicalFlightKeys);

    return {
      success: true,
      routingVersion: data.routingVersion,
    };
  }

  public static async restoreRoutingVersion(id: string, versionItem: any, updatedBy?: string): Promise<{
    success: boolean;
    routingVersion: string;
    updatedRecord: FlightRouting;
  }> {
    const res = await fetch(`/api/flight-routings/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
      cache: 'no-store',
      body: JSON.stringify({ versionItem, updatedBy }),
    });

    if (!res.ok) {
      const msg = await this.parseErrorMessage(res);
      throw new Error(`ROUTING SAVE FAILED — SHARED DATA WAS NOT UPDATED: ${msg}`);
    }
    const data = await res.json();
    if (!data.success || !data.routingVersion) {
      throw new Error(data.error || 'ROUTING SAVE FAILED — SHARED DATA WAS NOT UPDATED');
    }

    this.routingDataVersion = data.routingVersion;
    this.hasServerInitialized = true;
    this.isSyncActive = true;
    this.syncWarning = null;
    if (data.updatedRecord) {
      this.memoryRoutings = (this.memoryRoutings || []).map((r) =>
        r.id === id ? data.updatedRecord : r
      );
    }
    this.writeVersionedCache();
    this.clearResolutionCache();
    this.notifyListeners();
    this.dispatchWindowUpdate(data.affectedCanonicalFlightKeys);

    return {
      success: true,
      routingVersion: data.routingVersion,
      updatedRecord: data.updatedRecord,
    };
  }

  public static async importRoutings(routings: FlightRouting[]): Promise<{
    success: boolean;
    routingVersion: string;
  }> {
    const res = await fetch('/api/flight-routings/import', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
      cache: 'no-store',
      body: JSON.stringify({ routings }),
    });

    if (!res.ok) {
      const msg = await this.parseErrorMessage(res);
      throw new Error(`ROUTING SAVE FAILED — SHARED DATA WAS NOT UPDATED: ${msg}`);
    }
    const data = await res.json();
    if (!data.success || !data.routingVersion) {
      throw new Error(data.error || 'ROUTING SAVE FAILED — SHARED DATA WAS NOT UPDATED');
    }

    this.routingDataVersion = data.routingVersion;
    this.hasServerInitialized = true;
    this.isSyncActive = true;
    this.syncWarning = null;
    this.memoryRoutings = Array.isArray(data.routings) ? data.routings : routings;
    this.writeVersionedCache();
    this.clearResolutionCache();
    this.notifyListeners();
    this.dispatchWindowUpdate(data.affectedCanonicalFlightKeys);

    return {
      success: true,
      routingVersion: data.routingVersion,
    };
  }

  public static async saveSourcePriority(priority: RoutingSource[]): Promise<{
    success: boolean;
    routingVersion: string;
  }> {
    const prevPriority = this.memorySourcePriority;
    this.memorySourcePriority = [...priority];
    const res = await fetch('/api/flight-routings/source-priority', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
      cache: 'no-store',
      body: JSON.stringify({ priority }),
    });

    if (!res.ok) {
      this.memorySourcePriority = prevPriority;
      const msg = await this.parseErrorMessage(res);
      throw new Error(`ROUTING SAVE FAILED — SHARED DATA WAS NOT UPDATED: ${msg}`);
    }
    const data = await res.json();
    if (!data.success || !data.routingVersion) {
      this.memorySourcePriority = prevPriority;
      throw new Error(data.error || 'ROUTING SAVE FAILED — SHARED DATA WAS NOT UPDATED');
    }

    this.routingDataVersion = data.routingVersion;
    this.hasServerInitialized = true;
    this.isSyncActive = true;
    this.syncWarning = null;
    this.writeVersionedCache();
    this.clearResolutionCache();
    this.notifyListeners();
    this.dispatchWindowUpdate(data.affectedCanonicalFlightKeys);

    return {
      success: true,
      routingVersion: data.routingVersion,
    };
  }

  /**
   * Synchronous fallback saver: Updates in-memory state and attempts background server sync.
   * Note: UI should prefer async mutations (createRouting, updateRouting, etc.) to confirm sync.
   */
  public static saveRoutings(routings: FlightRouting[]): void {
    this.memoryRoutings = routings;
    this.clearResolutionCache();
    this.writeVersionedCache();
    this.notifyListeners();
    this.dispatchWindowUpdate();

    // Trigger shared background persistence
    fetch('/api/flight-routings/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      cache: 'no-store',
      body: JSON.stringify({ routings }),
    }).then(async (res) => {
      if (res.ok) {
        const data = await res.json();
        if (data.routingVersion) {
          this.routingDataVersion = data.routingVersion;
          this.hasServerInitialized = true;
          this.isSyncActive = true;
          this.syncWarning = null;
          this.writeVersionedCache();
        }
      } else {
        this.isSyncActive = false;
        this.syncWarning = 'ROUTING SYNCHRONIZATION UNAVAILABLE — Shared routing save failed.';
        this.notifyListeners();
      }
    }).catch(() => {
      this.isSyncActive = false;
      this.syncWarning = 'ROUTING SYNCHRONIZATION UNAVAILABLE — Shared routing save failed.';
      this.notifyListeners();
    });
  }

  public static resetForTesting(): void {
    this.memoryRoutings = null;
    this.memorySourcePriority = null;
    this.routingDataVersion = 'data-v1';
    this.hasServerInitialized = false;
    this.isSyncActive = true;
    this.syncWarning = null;
    this.processedEventIds.clear();
    try {
      if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
        localStorage.removeItem(CACHE_METADATA_KEY);
      }
    } catch {}
    this.clearResolutionCache();
  }

  private static getOperationalDateString(operationalDateStr?: string): string {
    if (operationalDateStr && typeof operationalDateStr === 'string') {
      const clean = operationalDateStr.trim();
      const isoMatch = clean.match(/^(\d{4}-\d{2}-\d{2})/);
      if (isoMatch) {
        return isoMatch[1];
      }
      const parsed = new Date(clean);
      if (!Number.isNaN(parsed.getTime())) {
        return new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Dubai',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(parsed);
      }
    }
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dubai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }

  private static isRecordActiveOnDate(record: FlightRouting, opDateStr: string): boolean {
    if (!record.active) return false;
    const from = (record.effectiveFrom || '').trim().slice(0, 10);
    const until = (record.effectiveUntil || '').trim().slice(0, 10);
    if (from && opDateStr < from) return false;
    if (until && opDateStr > until) return false;
    return true;
  }

  private static formatSectorsFullDestination(sectors: string[]): {
    fullDestination: string;
    resolvedNames: string[];
    diagnosticsWarning?: string;
  } {
    const missingCodes: string[] = [];
    const resolvedNames = sectors
      .map((sector) => {
        const cleanCode = (sector || '').trim().toUpperCase();
        if (!cleanCode) return '';
        const city = DestinationLookupService.lookupSingleSector(cleanCode);
        if (!city || city === 'Destination Not Available') {
          missingCodes.push(cleanCode);
          return cleanCode;
        }
        return city;
      })
      .filter(Boolean);

    const diagnosticsWarning =
      missingCodes.length > 0
        ? `City name missing in approved reference for ${missingCodes.join(', ')}; preserved airport code.`
        : undefined;

    return {
      fullDestination: resolvedNames.join(', '),
      resolvedNames,
      diagnosticsWarning,
    };
  }

  /**
   * Validate routing record before saving
   */
  public static validateRouting(record: Partial<FlightRouting>, existingRecords: FlightRouting[] = []): RoutingValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    const airlineCode = (record.airlineCode || '').trim().toUpperCase();
    const flightNumInput = (record.flightNumber || '').trim();
    const sectors = record.destinationSectors || [];

    if (!airlineCode) {
      errors.push('Airline code is required.');
    } else if (!/^[A-Z]{2,3}$/.test(airlineCode)) {
      errors.push('Invalid airline code format.');
    }

    if (!flightNumInput) {
      errors.push('Flight number is required.');
    }

    const normalized = this.normalizeFlightKey(`${airlineCode}${flightNumInput}`, airlineCode);
    if (!normalized.canonicalFlightKey) {
      errors.push('Canonical flight key is invalid.');
    }

    if (!sectors || sectors.length === 0) {
      errors.push('At least one destination sector is required.');
    }

    const combinedDests = DestinationLookupService.getCombinedDestinations();
    const uniqueSectors = new Set<string>();

    for (const s of sectors) {
      const cleanSector = (s || '').trim().toUpperCase();
      if (!cleanSector) {
        errors.push('Blank destination values are blocked.');
        continue;
      }
      if (uniqueSectors.has(cleanSector)) {
        errors.push(`Duplicate sector detected: ${cleanSector}. Duplicate sectors are blocked.`);
      }
      uniqueSectors.add(cleanSector);

      if (!combinedDests[cleanSector] && !APPROVED_DESTINATIONS[cleanSector]) {
        if (!record.overrideReason || !record.overrideReason.trim()) {
          errors.push(`Destination Code Not Found: '${cleanSector}' is not in approved destination reference. Authorized override with mandatory reason required.`);
        } else {
          warnings.push(`Unrecognized destination code '${cleanSector}' saved via authorized override.`);
        }
      }
    }

    if (record.effectiveFrom && record.effectiveUntil) {
      const fromStr = record.effectiveFrom.trim().slice(0, 10);
      const untilStr = record.effectiveUntil.trim().slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(fromStr) && /^\d{4}-\d{2}-\d{2}$/.test(untilStr)) {
        if (fromStr > untilStr) {
          errors.push('Effective From date cannot be after Effective Until date.');
        }
      } else if (new Date(record.effectiveFrom) > new Date(record.effectiveUntil)) {
        errors.push('Effective From date cannot be after Effective Until date.');
      }
    }

    // Check duplicate active records for same canonical key and overlapping dates/source
    const activeSame = existingRecords.filter(
      (r) => r.id !== record.id && r.canonicalFlightKey === normalized.canonicalFlightKey && r.active && r.source === record.source
    );
    if (activeSame.length > 0 && record.active) {
      errors.push(`Duplicate active routing record detected for ${normalized.canonicalFlightKey} with source ${record.source}.`);
    }

    return {
      isValid: errors.length === 0,
      errors,
      warnings,
    };
  }

  /**
   * Resolves only managed routings (Sources 1-3 + equal-priority conflict detection)
   */
  public static resolveManagedRoutingOnly(
    flightInput: string,
    operationalDateStr?: string
  ): ResolvedFlightRouting | null {
    if (!flightInput || typeof flightInput !== 'string') return null;
    const norm = this.normalizeFlightKey(flightInput);
    const routings = this.getRoutings();
    const sourcePriority = this.getSourcePriority();
    const opDateStr = this.getOperationalDateString(operationalDateStr);

    const activeRecords = routings.filter(
      (r) => r.canonicalFlightKey === norm.canonicalFlightKey && this.isRecordActiveOnDate(r, opDateStr)
    );

    for (const src of sourcePriority) {
      const matchesForSrc = activeRecords.filter((r) => r.source === src);
      if (matchesForSrc.length > 1) {
        const conflictMsg = `Routing Configuration Conflict: Multiple active records found for ${norm.canonicalFlightKey} with equal source priority (${src}).`;
        const cacheKey = `routing:${norm.canonicalFlightKey}:${opDateStr}:${this.routingDataVersion}:${this.routingSchemaVersion}:conflict`;
        return {
          canonicalFlightKey: norm.canonicalFlightKey,
          operationalDate: opDateStr,
          destinationSectors: [],
          canonicalRouting: 'CONFLICT',
          fullDestinationNames: ['Routing Configuration Conflict'],
          fullDestinationDisplay: conflictMsg,
          source: src,
          routingDataVersion: this.routingDataVersion,
          routingSchemaVersion: this.routingSchemaVersion,
          resolvedAt: new Date().toISOString(),
          cacheKey,
          hasConflict: true,
          conflictMessage: conflictMsg,
          conflictingRecords: matchesForSrc,
          fullDestination: conflictMsg,
        };
      }
      if (matchesForSrc.length === 1) {
        const match = matchesForSrc[0];
        const sectors = (match.destinationSectors || [])
          .map((s) => (s || '').trim().toUpperCase())
          .filter(Boolean);
        const canonical = match.canonicalRouting || sectors.join('/');
        const { fullDestination, resolvedNames, diagnosticsWarning } = this.formatSectorsFullDestination(sectors);
        const cacheKey = `routing:${norm.canonicalFlightKey}:${opDateStr}:${this.routingDataVersion}:${this.routingSchemaVersion}:managed`;

        return {
          canonicalFlightKey: norm.canonicalFlightKey,
          operationalDate: opDateStr,
          destinationSectors: sectors,
          canonicalRouting: canonical,
          fullDestinationNames: resolvedNames,
          fullDestinationDisplay: fullDestination || canonical,
          source: match.source,
          routingDataVersion: this.routingDataVersion,
          routingSchemaVersion: this.routingSchemaVersion,
          resolvedAt: new Date().toISOString(),
          cacheKey,
          hasConflict: false,
          diagnosticsWarning,
          fullDestination: fullDestination || canonical,
        };
      }
    }

    return null;
  }

  /**
   * Centralized Resolution Priority Service
   * Resolves routing in this order:
   * 1. Active temporary override valid for the operational date
   * 2. Active seasonal routing valid for the operational date
   * 3. Active manually maintained routing from Flight Routing Manager
   * 4. Authorized live operational feed routing
   * 5. Existing approved static routing reference
   * 6. Destination Not Available
   */
  public static resolveRouting(
    flightInput: string,
    operationalDateStr?: string,
    liveFeedDestination?: string
  ): ResolvedFlightRouting {
    const norm = this.normalizeFlightKey(flightInput);
    const opDateStr = this.getOperationalDateString(operationalDateStr);
    const cleanLiveInput = (liveFeedDestination || '').trim().toUpperCase();

    if (!norm.flightNumber) {
      return {
        canonicalFlightKey: norm.canonicalFlightKey,
        operationalDate: opDateStr,
        destinationSectors: [],
        canonicalRouting: '____',
        fullDestinationNames: ['Destination Not Available'],
        fullDestinationDisplay: 'Destination Not Available',
        source: 'Approved Static Reference',
        routingDataVersion: this.routingDataVersion,
        routingSchemaVersion: this.routingSchemaVersion,
        resolvedAt: new Date().toISOString(),
        cacheKey: `routing:invalid:${opDateStr}`,
        hasConflict: false,
        fullDestination: 'Destination Not Available',
      };
    }

    const cacheKey = `routing:${norm.canonicalFlightKey}:${opDateStr}:${this.routingDataVersion}:${this.routingSchemaVersion}:priority-v1:${cleanLiveInput}`;
    const cached = this.resolutionCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const compute = (): ResolvedFlightRouting => {
      // Steps 1-3 + Strict Conflict Blocking
      const managed = this.resolveManagedRoutingOnly(flightInput, opDateStr);
      if (managed) {
        return managed;
      }

      // 4. Authorized live operational feed routing
      if (
        cleanLiveInput &&
        cleanLiveInput !== '____' &&
        cleanLiveInput !== 'CONFLICT' &&
        cleanLiveInput !== 'DXB' &&
        cleanLiveInput !== 'DWC'
      ) {
        const sectors = cleanLiveInput.includes('/')
          ? cleanLiveInput.split('/').map((s) => s.trim()).filter(Boolean)
          : [cleanLiveInput];
        const { fullDestination, resolvedNames, diagnosticsWarning } = this.formatSectorsFullDestination(sectors);
        return {
          canonicalFlightKey: norm.canonicalFlightKey,
          operationalDate: opDateStr,
          destinationSectors: sectors,
          canonicalRouting: sectors.join('/'),
          fullDestinationNames: resolvedNames,
          fullDestinationDisplay: fullDestination || sectors.join(', '),
          source: 'Authorized Live Feed',
          routingDataVersion: this.routingDataVersion,
          routingSchemaVersion: this.routingSchemaVersion,
          resolvedAt: new Date().toISOString(),
          cacheKey,
          hasConflict: false,
          diagnosticsWarning,
          fullDestination: fullDestination || sectors.join(', '),
        };
      }

      // 5. Existing approved static routing reference
      const staticRef = DestinationLookupService.getStaticFlightReference(norm.canonicalFlightKey);
      if (staticRef && staticRef.code && staticRef.code !== '____' && staticRef.code !== 'CONFLICT') {
        const sectors = staticRef.code.includes('/')
          ? staticRef.code.split('/').map((s) => s.trim()).filter(Boolean)
          : [staticRef.code];
        const { fullDestination, resolvedNames, diagnosticsWarning } = this.formatSectorsFullDestination(sectors);
        return {
          canonicalFlightKey: norm.canonicalFlightKey,
          operationalDate: opDateStr,
          destinationSectors: sectors,
          canonicalRouting: sectors.join('/'),
          fullDestinationNames: resolvedNames,
          fullDestinationDisplay: fullDestination || staticRef.name || sectors.join(', '),
          source: 'Approved Static Reference',
          routingDataVersion: this.routingDataVersion,
          routingSchemaVersion: this.routingSchemaVersion,
          resolvedAt: new Date().toISOString(),
          cacheKey,
          hasConflict: false,
          diagnosticsWarning,
          fullDestination: fullDestination || staticRef.name || sectors.join(', '),
        };
      }

      // 6. Destination Not Available
      return {
        canonicalFlightKey: norm.canonicalFlightKey,
        operationalDate: opDateStr,
        destinationSectors: [],
        canonicalRouting: '____',
        fullDestinationNames: ['Destination Not Available'],
        fullDestinationDisplay: 'Destination Not Available',
        source: 'Approved Static Reference',
        routingDataVersion: this.routingDataVersion,
        routingSchemaVersion: this.routingSchemaVersion,
        resolvedAt: new Date().toISOString(),
        cacheKey,
        hasConflict: false,
        fullDestination: 'Destination Not Available',
      };
    };

    const resolved = compute();
    this.resolutionCache.set(cacheKey, resolved);
    return resolved;
  }

  public static getRouting(
    flightInput: string,
    operationalDateStr?: string,
    liveFeedDestination?: string
  ): ResolvedFlightRouting {
    return this.resolveRouting(flightInput, operationalDateStr, liveFeedDestination);
  }

  public static resolveFlightRecord(
    flight: DxbRawFlight,
    operationalDateStr?: string
  ): ResolvedFlightRouting {
    const rawFlt = (flight?.flightNumber || '').trim().toUpperCase();
    const airline = (flight?.airlineCode_iata || (rawFlt.startsWith('FZ') ? 'FZ' : 'EK')).toUpperCase();
    const norm = this.normalizeFlightKey(rawFlt, airline);
    const opDate =
      operationalDateStr ||
      (flight?.scheduledoffblockTime || flight?.estimatedOffBlockTime || flight?.actualOffBlockTime || '').slice(0, 10) ||
      undefined;
    const liveDest = (flight?.destination_iata || '').trim().toUpperCase();
    return this.resolveRouting(norm.canonicalFlightKey, opDate, liveDest);
  }

  /**
   * Re-resolves active Paging Placard flight entries against current FlightRoutingService state
   */
  public static reResolvePlacardEntries(
    entries: FlightPlacardEntry[],
    liveFlights?: DxbRawFlight[],
    operationalDateStr?: string
  ): FlightPlacardEntry[] {
    if (!Array.isArray(entries)) return [];
    const opDateStr = this.getOperationalDateString(operationalDateStr);

    const findLiveFeedDest = (airline: string, fltNum: string): string | undefined => {
      if (!liveFlights || liveFlights.length === 0 || !fltNum) return undefined;
      const match = liveFlights.find((f) => {
        const isDep = f.arrivalDepartureFlag === 'D' || f.aviation === 'departure' || !f.arrivalDepartureFlag;
        if (!isDep) return false;
        return DestinationLookupService.isExactFlightMatch(f, airline, fltNum);
      });
      if (!match) return undefined;
      const code = (match.destination_iata || '').trim().toUpperCase();
      return code && code !== 'DXB' && code !== 'DWC' ? code : undefined;
    };

    return entries.map((entry) => {
      if (!entry) return entry;

      // Paired misconnect entry (leftFlightNumber / rightFlightNumber)
      if (entry.leftFlightNumber && entry.rightFlightNumber) {
        const leftNorm = this.normalizeFlightKey(entry.leftFlightNumber, entry.airlineCode || 'EK');
        const rightNorm = this.normalizeFlightKey(entry.rightFlightNumber, entry.airlineCode || 'EK');
        const leftRes = this.resolveRouting(
          leftNorm.canonicalFlightKey,
          opDateStr,
          findLiveFeedDest(leftNorm.airlineCode, leftNorm.flightNumber)
        );
        const rightRes = this.resolveRouting(
          rightNorm.canonicalFlightKey,
          opDateStr,
          findLiveFeedDest(rightNorm.airlineCode, rightNorm.flightNumber)
        );
        if (leftRes.hasConflict || rightRes.hasConflict) {
          return {
            ...entry,
            destinationCode: 'CONFLICT',
            fullDestination: leftRes.conflictMessage || rightRes.conflictMessage || 'Routing Configuration Conflict',
          };
        }
        return {
          ...entry,
          destinationCode: `${leftRes.canonicalRouting}//${rightRes.canonicalRouting}`,
          fullDestination: `${leftRes.fullDestinationDisplay} // ${rightRes.fullDestinationDisplay}`,
        };
      }

      const rawNum = (entry.flightNumber || '').trim();
      if (!rawNum) return entry;

      const airline = (entry.airlineCode || 'EK').trim().toUpperCase();
      const norm = this.normalizeFlightKey(rawNum, airline);
      const liveDest = findLiveFeedDest(norm.airlineCode, norm.flightNumber);
      const resolved = this.resolveRouting(norm.canonicalFlightKey, opDateStr, liveDest);

      if (resolved.hasConflict) {
        return {
          ...entry,
          destinationCode: 'CONFLICT',
          fullDestination: resolved.conflictMessage || 'Routing Configuration Conflict',
        };
      }

      if (resolved.canonicalRouting && resolved.canonicalRouting !== '____') {
        return {
          ...entry,
          destinationCode: resolved.canonicalRouting,
          fullDestination: resolved.fullDestinationDisplay,
        };
      }

      return {
        ...entry,
        destinationCode: '____',
        fullDestination: 'Destination Not Available',
      };
    });
  }
}
