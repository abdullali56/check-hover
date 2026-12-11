/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useCallback } from 'react';
import { DxbRawFlight } from '../types/flight';
import { getCurrentDxbShift } from './flightUtils';

export interface FlightOperationalNote {
  flightKey: string;
  flightNumber: string;
  noteText: string;
  updatedAtGst: string;
  shift: 'MORNING' | 'NIGHT';
  shiftLabel: string;
}

export interface SharedFlightOperationalNote extends FlightOperationalNote {
  id: string;
  authorId: string;
  authorName: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
  history: FlightOperationalNoteVersion[];
}

export interface FlightOperationalNoteVersion {
  id: string;
  action: 'created' | 'edited' | 'deleted';
  noteText: string;
  actorId: string;
  actorName: string;
  timestamp: number;
}

export interface FlightNotesOperator {
  id: string;
  name: string;
}

const STORAGE_KEY_PREFIX = 'dxb_flight_ops_notes_';
const SESSION_NOTES_EVENT = 'dxb_flight_ops_notes_changed';

// In-memory fallback if sessionStorage is restricted or disabled
const memoryNotesCache: Record<string, FlightOperationalNote> = {};

/**
 * Returns a stable unique key for a flight record.
 * Uses aodbUniqueField if present, otherwise flightNumber + direction + scheduled time.
 */
export function getFlightOperationalKey(flight: DxbRawFlight | string): string {
  if (typeof flight === 'string') {
    return flight.trim().toUpperCase().replace(/\s+/g, '');
  }
  if (flight.aodbUniqueField) {
    return flight.aodbUniqueField.trim().toUpperCase();
  }
  const fNum = (flight.flightNumber || '').trim().toUpperCase().replace(/\s+/g, '');
  const dir = flight.arrivalDepartureFlag || flight.aviation || '';
  const schedTime = flight.arrivalDepartureFlag === 'A' ? flight.scheduledOnblockTime : flight.scheduledoffblockTime;
  return `${fNum}_${dir}_${schedTime || ''}`;
}

/**
 * Helper to get current GST formatted time string HH:mm (Asia/Dubai)
 */
export function getDubaiTimeHmString(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dubai',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '00';
    return `${getPart('hour')}:${getPart('minute')}`;
  } catch {
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }
}

/**
 * Reads the operational note for a flight from session storage.
 */
export function getFlightOperationalNote(flight: DxbRawFlight | string | null | undefined): FlightOperationalNote | null {
  if (!flight) return null;
  const key = getFlightOperationalKey(flight);
  if (!key) return null;

  // Check in-memory first
  if (memoryNotesCache[key]) {
    return memoryNotesCache[key];
  }

  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_KEY_PREFIX + key);
      if (raw) {
        const parsed = JSON.parse(raw) as FlightOperationalNote;
        memoryNotesCache[key] = parsed;
        return parsed;
      }
    } catch {
      // Ignore sessionStorage errors
    }
  }

  return null;
}

/**
 * Persists an operational note for a flight into session storage and notifies listeners.
 */
export function saveFlightOperationalNote(
  flight: DxbRawFlight | string,
  noteText: string
): FlightOperationalNote {
  const key = getFlightOperationalKey(flight);
  const fNum = typeof flight === 'string' ? flight : flight.flightNumber || key;
  const shift = getCurrentDxbShift();
  const shiftLabel = shift === 'MORNING' ? 'Morning Shift (05:00 - 17:00)' : 'Night Shift (17:00 - 05:00)';
  const nowHm = getDubaiTimeHmString();

  const record: FlightOperationalNote = {
    flightKey: key,
    flightNumber: fNum,
    noteText: noteText.trim(),
    updatedAtGst: nowHm,
    shift,
    shiftLabel,
  };

  memoryNotesCache[key] = record;

  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      if (record.noteText) {
        window.sessionStorage.setItem(STORAGE_KEY_PREFIX + key, JSON.stringify(record));
      } else {
        window.sessionStorage.removeItem(STORAGE_KEY_PREFIX + key);
      }
      window.dispatchEvent(new CustomEvent(SESSION_NOTES_EVENT, { detail: { key, record } }));
    } catch {
      // Ignore sessionStorage errors
    }
  }

  return record;
}

/**
 * Deletes the operational note for a flight from session storage.
 */
export function deleteFlightOperationalNote(flight: DxbRawFlight | string): void {
  const key = getFlightOperationalKey(flight);
  delete memoryNotesCache[key];
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      window.sessionStorage.removeItem(STORAGE_KEY_PREFIX + key);
      window.dispatchEvent(new CustomEvent(SESSION_NOTES_EVENT, { detail: { key, record: null } }));
    } catch {
      // Ignore
    }
  }
}

/**
 * React hook for shared, per-flight operational notes with owner-only edits.
 */
export function useFlightOperationalNote(
  flight: DxbRawFlight | null,
  operator: FlightNotesOperator
) {
  const flightKey = flight ? getFlightOperationalKey(flight) : null;
  const [notes, setNotes] = useState<SharedFlightOperationalNote[]>([]);
  const [draftText, setDraftText] = useState('');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saved'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(Boolean(flightKey));

  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (!flightKey) {
      setNotes([]);
      setIsLoading(false);
      return;
    }

    try {
      const response = await fetch(`/api/flight-operational-notes/${encodeURIComponent(flightKey)}`, {
        cache: 'no-store',
        signal,
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not load shared operational notes.');
      setNotes(Array.isArray(payload.notes) ? payload.notes : []);
      setError(null);
    } catch (requestError) {
      if (requestError instanceof DOMException && requestError.name === 'AbortError') return;
      setError(requestError instanceof Error ? requestError.message : 'Could not load shared operational notes.');
    } finally {
      setIsLoading(false);
    }
  }, [flightKey]);

  useEffect(() => {
    setNotes([]);
    setDraftText('');
    setError(null);
    setIsLoading(Boolean(flightKey));
    if (!flightKey) return;

    const controller = new AbortController();
    void refresh(controller.signal);
    const interval = window.setInterval(() => void refresh(), 3000);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [flightKey, refresh]);

  const sendMutation = useCallback(async (
    url: string,
    method: 'POST' | 'PUT' | 'DELETE',
    body?: Record<string, string>
  ): Promise<boolean> => {
    if (!operator.id || operator.id.startsWith('guest-') || !operator.name) {
      setError('Sign in as an operator to add or change shared notes.');
      return false;
    }
    try {
      const response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'x-operator-id': operator.id,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not update the shared note.');
      setError(null);
      await refresh();
      return true;
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not update the shared note.');
      return false;
    }
  }, [operator.id, operator.name, refresh]);

  const saveNote = useCallback(async (textToSave?: string) => {
    if (!flightKey) return false;
    const noteText = (textToSave ?? draftText).trim();
    if (!noteText) {
      setError('Enter a note before saving.');
      return false;
    }
    const saved = await sendMutation('/api/flight-operational-notes', 'POST', {
      flightKey,
      flightNumber: flight?.flightNumber || flightKey,
      noteText,
    });
    if (!saved) return false;
    setDraftText('');
    setSaveStatus('saved');
    window.setTimeout(() => setSaveStatus('idle'), 2500);
    return true;
  }, [draftText, flight, flightKey, sendMutation]);

  const updateNote = useCallback(async (noteId: string, noteText: string) => {
    const saved = await sendMutation(
      `/api/flight-operational-notes/${encodeURIComponent(noteId)}`,
      'PUT',
      { noteText }
    );
    if (saved) {
      setSaveStatus('saved');
      window.setTimeout(() => setSaveStatus('idle'), 2500);
    }
    return saved;
  }, [sendMutation]);

  const deleteNote = useCallback(
    (noteId: string) => sendMutation(`/api/flight-operational-notes/${encodeURIComponent(noteId)}`, 'DELETE'),
    [sendMutation]
  );
  const activeNotes = notes.filter((note) => !note.deletedAt);
  const currentNote = activeNotes[0] || null;

  return {
    flightKey,
    currentNote,
    notes,
    activeNotes,
    draftText,
    setDraftText,
    saveNote,
    updateNote,
    deleteNote,
    refresh,
    saveStatus,
    error,
    isLoading,
    hasNote: activeNotes.length > 0,
  };
}
