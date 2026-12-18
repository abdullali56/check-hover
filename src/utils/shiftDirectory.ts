export type OperationalShiftId = 'RB101' | 'RB102' | 'RB103' | 'RB104';

export interface OperationalShift {
  id: OperationalShiftId;
  name: string;
  description: string;
  channelId: string;
  color: string;
  badgeClass: string;
}

export const OPERATIONAL_SHIFTS: OperationalShift[] = [
  {
    id: 'RB101',
    name: 'RB101',
    description: 'Shift team RB101 operations channel',
    channelId: 'shift-RB101',
    color: '#f59e0b',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  },
  {
    id: 'RB102',
    name: 'RB102',
    description: 'Shift team RB102 operations channel',
    channelId: 'shift-RB102',
    color: '#38bdf8',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
  },
  {
    id: 'RB103',
    name: 'RB103',
    description: 'Shift team RB103 operations channel',
    channelId: 'shift-RB103',
    color: '#10b981',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  },
  {
    id: 'RB104',
    name: 'RB104',
    description: 'Shift team RB104 operations channel',
    channelId: 'shift-RB104',
    color: '#a855f7',
    badgeClass: 'bg-violet-500/15 text-violet-300 border-violet-500/40',
  },
];

export function getShiftChannelId(shift: string | undefined | null): string | null {
  const norm = normalizeOperationalShift(shift);
  return norm ? `shift-${norm}` : null;
}

export function normalizeOperationalShift(value: string | undefined | null): OperationalShiftId | null {
  const clean = String(value || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!clean) return null;
  const match = clean.match(/^RB10([1-4])$/);
  return match ? (clean as OperationalShiftId) : null;
}

export function getOperationalShift(shift: string | undefined | null): OperationalShift | null {
  const id = normalizeOperationalShift(shift);
  if (!id) return null;
  return OPERATIONAL_SHIFTS.find((s) => s.id === id) || null;
}

export function isShiftChannel(channelId: string): boolean {
  return OPERATIONAL_SHIFTS.some((s) => s.channelId === channelId);
}

export function getShiftChannel(channelId: string): OperationalShift | null {
  return OPERATIONAL_SHIFTS.find((s) => s.channelId === channelId) || null;
}

export const DEFAULT_OPERATIONAL_SHIFT: OperationalShiftId = 'RB101';
