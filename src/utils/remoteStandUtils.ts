/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type RemoteStandAuditAction = 'ADD' | 'REMOVE';

export interface RemoteStandAuditEntry {
  id: string;
  action: RemoteStandAuditAction;
  stand: string;
  performedBy: string;
  timestamp: string;
  timestampMs: number;
}

export interface RemoteStandValidationResult {
  valid: boolean;
  normalized: string;
  error?: string;
}

/**
 * Normalize a stand identifier without stripping internal invalid characters.
 * Strips outer whitespace and optional leading "STAND " keyword, then uppercases.
 */
export function normalizeRemoteStandInput(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .trim()
    .replace(/^(?:stand\s*)+/i, '')
    .trim()
    .toUpperCase();
}

/**
 * Validate DXB Remote Arrival Stand format before saving.
 * Valid examples: C21, E22, G01, Q10, S102, TB20, B18L, A6B.
 */
export function validateRemoteStandFormat(raw?: string | null): RemoteStandValidationResult {
  const normalized = normalizeRemoteStandInput(raw);
  if (!normalized) {
    return {
      valid: false,
      normalized: '',
      error: 'Please enter a stand ID (e.g. C21, E22, S102, TB20).',
    };
  }

  if (normalized === 'REMOTE') {
    return {
      valid: false,
      normalized,
      error: '"REMOTE" is reserved. Enter a specific remote stand ID (e.g. C21, E22).',
    };
  }

  // Must be 1-3 letters followed by 1-3 digits and an optional single suffix letter (no spaces or special chars)
  if (!/^[A-Z]{1,3}\d{1,3}[A-Z]?$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: `Invalid stand format "${normalized}". Use 1-3 letters + 1-3 digits (e.g. C21, E22, TB20, B18L).`,
    };
  }

  return {
    valid: true,
    normalized,
  };
}

/**
 * Deduplicate, normalize, and sort Remote Arrival Stands alphabetically A-Z.
 */
export function sortRemoteStandsAlphabetically(stands: unknown[]): string[] {
  if (!Array.isArray(stands)) return [];
  const unique = new Set<string>();
  for (const item of stands) {
    if (typeof item !== 'string') continue;
    const normalized = normalizeRemoteStandInput(item);
    if (normalized && normalized !== 'REMOTE' && /^[A-Z]{1,3}\d{1,3}[A-Z]?$/.test(normalized)) {
      unique.add(normalized);
    }
  }
  return Array.from(unique).sort((a, b) => a.localeCompare(b, 'en'));
}

/**
 * Create a standardized audit entry recording who added or removed a stand and when.
 */
export function createRemoteStandAuditEntry(
  action: RemoteStandAuditAction,
  stand: string,
  performedBy?: string
): RemoteStandAuditEntry {
  const now = Date.now();
  const actor =
    performedBy && typeof performedBy === 'string' && performedBy.trim()
      ? performedBy.trim()
      : 'AOCC Operator';
  return {
    id: `rs-audit-${now}-${Math.random().toString(36).slice(2, 7)}`,
    action,
    stand: normalizeRemoteStandInput(stand),
    performedBy: actor,
    timestamp: new Date(now).toISOString(),
    timestampMs: now,
  };
}
