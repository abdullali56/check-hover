import React, { useState, useEffect } from 'react';
import { ChatUser, UserStatus } from '../types/chat';
import { useAvailableDirectories } from '../utils/rolesAndStations';
import { OperatorQrSyncModal } from './OperatorQrSyncModal';
import { Radio, Shield, MapPin, User, ArrowRight, Sparkles, KeyRound, QrCode, Check, AlertCircle, Users } from 'lucide-react';
import { DEFAULT_OPERATIONAL_SHIFT, OPERATIONAL_SHIFTS, normalizeOperationalShift } from '../utils/shiftDirectory';

interface OperatorJoinGateProps {
  onJoin: (profile: {
    name: string;
    role: string;
    station: string;
    status: UserStatus;
    color: string;
    shift?: string;
  }) => void;
  initialProfile?: ChatUser | null;
  onlineCount: number;
  compact?: boolean;
}

const COLOR_OPTIONS = [
  '#10b981', '#38bdf8', '#f59e0b', '#ec4899', '#8b5cf6',
  '#06b6d4', '#f97316', '#84cc16', '#a855f7', '#14b8a6',
];

export const OperatorJoinGate: React.FC<OperatorJoinGateProps> = ({
  onJoin,
  initialProfile,
  onlineCount,
  compact = false,
}) => {
  const { roles: availableRoles, stations: availableStations } = useAvailableDirectories();

  const [name, setName] = useState(
    initialProfile?.name?.startsWith('AOCC Controller') ? '' : initialProfile?.name || ''
  );
  const [role, setRole] = useState(initialProfile?.role || availableRoles[0] || 'SUPERVISOR');
  const [isCustomRole, setIsCustomRole] = useState(false);
  const [customRoleText, setCustomRoleText] = useState('');

  const [station, setStation] = useState(initialProfile?.station || availableStations[0] || 'Terminal 3 Concourse A');
  const [isCustomStation, setIsCustomStation] = useState(false);
  const [customStationText, setCustomStationText] = useState('');

  const [shift, setShift] = useState<string>(normalizeOperationalShift(initialProfile?.shift) || DEFAULT_OPERATIONAL_SHIFT);
  const [status, setStatus] = useState<UserStatus>(initialProfile?.status || 'online');
  const [color, setColor] = useState(initialProfile?.color || '#10b981');
  const [error, setError] = useState('');

  // 6-Digit PIN Quick Sync State
  const [pinInput, setPinInput] = useState('');
  const [isPinLoading, setIsPinLoading] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);

  const handleRedeemPin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPin = pinInput.trim();
    if (!cleanPin) return;

    setIsPinLoading(true);
    setPinError(null);

    try {
      const res = await fetch(`/api/sync-code/${encodeURIComponent(cleanPin)}`);
      const data = await res.json();
      setIsPinLoading(false);

      if (data.success && data.profile) {
        onJoin(data.profile);
      } else {
        setPinError(data.error || 'Invalid or expired 6-Digit PIN.');
      }
    } catch {
      setIsPinLoading(false);
      setPinError('Failed to connect to sync server.');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter your Operator Name / Mobile or EXT. to continue');
      return;
    }
    const finalRole = isCustomRole ? customRoleText.trim() || role : role;
    const finalStation = isCustomStation ? customStationText.trim() || station : station;

    setError('');
    onJoin({
      name: name.trim(),
      role: finalRole,
      station: finalStation,
      status,
      color,
      shift: normalizeOperationalShift(shift) || DEFAULT_OPERATIONAL_SHIFT,
    });
  };

  return (
    <div
      className={`flex flex-col items-center justify-center w-full mx-auto animate-in fade-in duration-200 ${
        compact ? 'p-2 max-w-full' : 'p-4 sm:p-8 min-h-[500px] max-w-xl'
      }`}
    >
      <div
        className={`w-full bg-[var(--theme-card)]/95 border border-[var(--theme-border)] rounded-2xl shadow-2xl relative overflow-hidden flex flex-col ${
          compact ? 'p-4' : 'p-6 sm:p-8'
        }`}
      >
        {/* Glow accent */}
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-amber-500 via-emerald-500 to-sky-500" />

        {/* Header */}
        <div className={`flex items-center gap-3 ${compact ? 'mb-3.5' : 'mb-6'}`}>
          <div
            className={`rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0 ${
              compact ? 'w-9 h-9' : 'w-12 h-12'
            }`}
          >
            <Radio className={compact ? 'w-4 h-4 animate-pulse' : 'w-6 h-6 animate-pulse'} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className={`font-bold text-[var(--theme-text)] font-sans ${compact ? 'text-sm' : 'text-lg'}`}>
                DXB OPS Operator Sign-In
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-mono font-bold shrink-0">
                {onlineCount} {onlineCount === 1 ? 'ONLINE' : 'ONLINE'}
              </span>
            </div>
            <p className="text-[11px] text-[var(--theme-text-secondary)] font-mono mt-0.5 truncate">
              Configure your Callsign, Role & Station for live chat.
            </p>
          </div>
        </div>

        {/* Quick PIN / Mobile Sync Bar */}
        <div className="mb-4 bg-[var(--theme-bg)] border border-[var(--theme-border)]/90 rounded-xl p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="text-xs font-bold text-[var(--theme-text)] font-mono">
                Have a 6-Digit PIN or Link?
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsQrModalOpen(true)}
              className="px-2 py-1 rounded bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] font-mono text-[10px] border border-[var(--theme-border)] transition-colors flex items-center gap-1 shrink-0"
            >
              <QrCode className="w-3 h-3 text-emerald-400" />
              <span>Scan QR / Link</span>
            </button>
          </div>

          <form onSubmit={handleRedeemPin} className="flex gap-2">
            <input
              type="text"
              maxLength={6}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
              placeholder="Enter 6-Digit Sync PIN (e.g. 849203)"
              className="flex-1 bg-[var(--theme-input)] border border-[var(--theme-border)] rounded-lg px-3 py-1.5 text-xs font-mono font-bold text-[var(--theme-text)] placeholder-[var(--theme-text-secondary)]/60 focus:outline-none focus:border-amber-500 tracking-wider"
            />
            <button
              type="submit"
              disabled={pinInput.length < 6 || isPinLoading}
              className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[var(--theme-on-warning)] font-bold text-xs rounded-lg transition-colors shrink-0"
            >
              {isPinLoading ? 'Syncing...' : 'Sync PIN'}
            </button>
          </form>

          {pinError && (
            <p className="text-[11px] text-rose-400 font-mono flex items-center gap-1">
              <AlertCircle className="w-3 h-3 text-rose-400 shrink-0" />
              <span>{pinError}</span>
            </p>
          )}
        </div>

        {/* Modal for QR Scanner */}
        <OperatorQrSyncModal
          isOpen={isQrModalOpen}
          onClose={() => setIsQrModalOpen(false)}
          currentUser={initialProfile || null}
          onSyncProfile={(prof) => {
            onJoin(prof);
            setIsQrModalOpen(false);
          }}
          initialMode="link"
        />

        {/* Form */}
        <form onSubmit={handleSubmit} className={compact ? 'space-y-3' : 'space-y-4'}>
          {/* Operator Name / Mobile or EXT. */}
          <div>
            <label className="block text-xs font-mono font-bold text-[var(--theme-text-secondary)] mb-1 flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Operator Name / Mobile or EXT.</span>
              <span className="text-rose-400">*</span>
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              autoFocus
              placeholder="e.g. Abdullah Ali / Number"
              className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] rounded-xl px-3.5 py-2 text-xs sm:text-sm text-[var(--theme-text)] placeholder-[var(--theme-text-secondary)]/60 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all font-sans font-medium"
            />
            {error && (
              <p className="text-[11px] text-rose-400 font-mono mt-1 animate-pulse">
                ⚠ {error}
              </p>
            )}
          </div>

          {/* Shift Team Selection */}
          <div className="bg-[var(--theme-bg)]/60 p-2.5 rounded-xl border border-[var(--theme-border)]">
            <label className="text-xs font-mono text-[var(--theme-text-secondary)] flex items-center gap-1 font-semibold mb-1.5">
              <Users className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Shift Team</span>
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {OPERATIONAL_SHIFTS.map((sh) => {
                const isSelected = shift === sh.id;
                return (
                  <button
                    key={sh.id}
                    type="button"
                    onClick={() => setShift(sh.id)}
                    className={`py-1.5 px-1 rounded-lg border text-[11px] font-mono font-bold transition-all ${
                      isSelected
                        ? `${sh.badgeClass} shadow-sm`
                        : 'bg-[var(--theme-card)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                    }`}
                  >
                    {sh.id}
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] text-[var(--theme-text-secondary)] font-mono mt-1.5">
              You join the Shift {shift} team channel after sign-in.
            </p>
          </div>

          {/* Role & Station Grid (1 Column on compact / 2 columns on wide) */}
          <div className={`grid gap-2.5 ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
            {/* Operational Role */}
            <div className="bg-[var(--theme-bg)]/60 p-2.5 rounded-xl border border-[var(--theme-border)]">
              <div className="flex items-center justify-between mb-1.5 gap-2">
                <label className="text-xs font-mono text-[var(--theme-text-secondary)] flex items-center gap-1 font-semibold truncate">
                  <Shield className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span>Operational Role</span>
                </label>
                <button
                  type="button"
                  onClick={() => setIsCustomRole(!isCustomRole)}
                  className="text-[10px] text-amber-400 hover:text-amber-300 font-mono px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 shrink-0"
                >
                  {isCustomRole ? 'Preset List' : '+ Custom Role'}
                </button>
              </div>

              {isCustomRole ? (
                <input
                  type="text"
                  value={customRoleText}
                  onChange={(e) => setCustomRoleText(e.target.value)}
                  placeholder="e.g. De-icing Coordinator"
                  className="w-full bg-[var(--theme-card)] border border-amber-500/60 rounded-lg px-2.5 py-1.5 text-xs text-[var(--theme-text)] focus:outline-none font-sans"
                />
              ) : (
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="w-full bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--theme-text)] focus:outline-none focus:border-amber-500 font-sans truncate"
                >
                  {availableRoles.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Duty Station */}
            <div className="bg-[var(--theme-bg)]/60 p-2.5 rounded-xl border border-[var(--theme-border)]">
              <div className="flex items-center justify-between mb-1.5 gap-2">
                <label className="text-xs font-mono text-[var(--theme-text-secondary)] flex items-center gap-1 font-semibold truncate">
                  <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Duty Station Location</span>
                </label>
                <button
                  type="button"
                  onClick={() => setIsCustomStation(!isCustomStation)}
                  className="text-[10px] text-amber-400 hover:text-amber-300 font-mono px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 shrink-0"
                >
                  {isCustomStation ? 'Preset List' : '+ Custom Station'}
                </button>
              </div>

              {isCustomStation ? (
                <input
                  type="text"
                  value={customStationText}
                  onChange={(e) => setCustomStationText(e.target.value)}
                  placeholder="e.g. Apron Stand 502 Field Unit"
                  className="w-full bg-[var(--theme-card)] border border-amber-500/60 rounded-lg px-2.5 py-1.5 text-xs text-[var(--theme-text)] focus:outline-none font-sans"
                />
              ) : (
                <select
                  value={station}
                  onChange={(e) => setStation(e.target.value)}
                  className="w-full bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--theme-text)] focus:outline-none focus:border-amber-500 font-sans truncate"
                >
                  {availableStations.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Status & Color Selection */}
          <div className={`grid gap-2.5 ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
            {/* Status */}
            <div>
              <label className="block text-xs font-mono text-[var(--theme-text-secondary)] mb-1 font-semibold">
                Initial Duty Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as UserStatus)}
                className="w-full bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--theme-text)] focus:outline-none focus:border-amber-500 font-sans"
              >
                <option value="online">🟢 Active On Duty</option>
                <option value="at_gate">🟠 At Stand / Gate</option>
                <option value="busy">🔴 Busy / High Load</option>
                <option value="away">⚪ Away / On Break</option>
              </select>
            </div>

            {/* Avatar Color */}
            <div>
              <label className="block text-xs font-mono text-[var(--theme-text-secondary)] mb-1 font-semibold">
                Callsign Badge Color
              </label>
              <div className="flex items-center gap-1.5 pt-0.5 flex-wrap">
                {COLOR_OPTIONS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`w-5 h-5 rounded-full transition-transform ${
                      color === c
                        ? 'scale-125 ring-2 ring-[var(--theme-text)] ring-offset-2 ring-offset-[var(--theme-card)]'
                        : 'hover:scale-110'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Submit Button */}
          <div className="pt-1">
            <button
              type="submit"
              className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-[var(--theme-on-warning)] font-bold text-xs sm:text-sm transition-all duration-150 flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 font-sans cursor-pointer"
            >
              <span>Join Live Chat</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
