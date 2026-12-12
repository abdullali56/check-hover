import React, { useState, useEffect } from 'react';
import { ArrivalArea, DepartureConcourse } from '../types/flight';
import { StandGateStore, useStandGateStore } from '../utils/standGateStore';
import { normalizeIdentifier } from '../utils/standGateMapping';
import { AdminAuth, useAdminAuth } from '../utils/adminAuth';
import { updateGlobalFlightStandGate } from '../utils/liveFlightsStore';
import { useActiveUserId } from '../utils/userPreferencesStore';
import { X, Check, PlusCircle, AlertCircle, Lock, KeyRound, Radio, Sparkles, Plane } from 'lucide-react';

interface QuickMapModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialStand?: string;
  initialGate?: string;
  initialDirection?: 'Arrival' | 'Departure';
  flightNumber?: string;
  onFlightAssigned?: (flightNumber: string, stand: string, gate: string, area?: ArrivalArea) => void;
}

const ARRIVAL_AREAS: ArrivalArea[] = ['Alpha', 'Golf', 'H1', 'Juliet', 'Charlie', 'Remote'];
const REMOTE_STAND_PRESETS = ['Remote', 'C40', 'G19', 'E01', 'S102', 'TB20'];
const REMOTE_GATE_PRESETS = ['Remote', 'A6', 'A19', 'B01', 'C12A', 'C15'];

export const QuickMapModal: React.FC<QuickMapModalProps> = ({
  isOpen,
  onClose,
  initialStand = '',
  initialGate = '',
  initialDirection = 'Arrival',
  flightNumber,
  onFlightAssigned,
}) => {
  const store = useStandGateStore();
  const { isAuthorized } = useAdminAuth();
  const activeUserId = useActiveUserId();
  const operatorId = (activeUserId || '').trim();
  // Only a signed-in operator may add or edit a stand/gate. A guest (no
  // operator profile, or a guest-* id) sees this screen read-only.
  // Admin password holders keep the global-mapping path below.
  const isOperator = Boolean(operatorId && !operatorId.startsWith('guest') && !operatorId.startsWith('guest-'));
  const canEdit = isOperator || isAuthorized;
  const isReadOnly = !canEdit;
  const [stand, setStand] = useState<string>('');
  const [gate, setGate] = useState<string>('');
  const [direction, setDirection] = useState<'Arrival' | 'Departure'>('Arrival');
  const [selectedArea, setSelectedArea] = useState<ArrivalArea>('Alpha');
  const [isRemoteArrival, setIsRemoteArrival] = useState<boolean>(false);
  const [isRemoteDeparture, setIsRemoteDeparture] = useState<boolean>(false);
  const [addToRemoteStands, setAddToRemoteStands] = useState<boolean>(true);
  const [addToRemoteGates, setAddToRemoteGates] = useState<boolean>(true);
  const [password, setPassword] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isLiveFlightAssignment = Boolean(flightNumber && flightNumber.trim());

  useEffect(() => {
    if (isOpen) {
      const cleanStand = normalizeIdentifier(initialStand);
      const cleanGate = normalizeIdentifier(initialGate);
      setStand(cleanStand);
      setGate(cleanGate);
      setDirection(initialDirection);
      setPassword('');
      setError(null);
      setSuccessMessage(null);

      // Auto-detect initial state
      const isInitialRemote =
        cleanStand.toUpperCase() === 'REMOTE' ||
        cleanGate.toUpperCase() === 'REMOTE' ||
        store.remoteArrivalStands.includes(cleanStand) ||
        store.remoteDepartureGates.includes(cleanGate);

      if (isInitialRemote) {
        setSelectedArea('Remote');
        setIsRemoteArrival(true);
        if (initialDirection === 'Departure') setIsRemoteDeparture(true);
      } else if (cleanStand.startsWith('A') || cleanGate.startsWith('A') || cleanGate.startsWith('D')) {
        setSelectedArea('Alpha');
        setIsRemoteArrival(false);
      } else if (cleanStand.startsWith('C')) {
        setSelectedArea('Charlie');
        setIsRemoteArrival(false);
      } else {
        setSelectedArea('Golf');
        setIsRemoteArrival(false);
      }
    }
  }, [isOpen, initialStand, initialGate, initialDirection, store.remoteArrivalStands, store.remoteDepartureGates]);

  if (!isOpen) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isReadOnly) {
      setError('Sign in as an operator to add or change a stand or gate.');
      return;
    }

    // Password verification check ONLY required when NOT assigning a live operational flight
    if (!isLiveFlightAssignment && !isAuthorized) {
      const authResult = AdminAuth.verifyAndLogin(password);
      if (!authResult.success) {
        setError(authResult.error || 'Password required to modify global stand/gate mappings.');
        return;
      }
    }

    const normStand = normalizeIdentifier(stand);
    const normGate = normalizeIdentifier(gate);

    const isRemote = selectedArea === 'Remote' || isRemoteArrival || isRemoteDeparture;

    // Resolve final effective values
    let finalStand = normStand;
    let finalGate = normGate;

    if (isRemote) {
      if (!finalStand && (direction === 'Arrival' || !finalGate)) {
        finalStand = 'Remote';
      }
      if (!finalGate && direction === 'Departure' && !finalStand) {
        finalGate = 'Remote';
      }
      if (!finalStand && finalGate) {
        finalStand = 'Remote';
      }
      if (!finalGate && finalStand && direction === 'Arrival') {
        finalGate = 'Remote';
      }
    } else {
      if (!finalStand && !finalGate) {
        setError('Please specify at least a Stand number or Gate number.');
        return;
      }
      if (!finalStand && finalGate) {
        finalStand = finalGate;
      }
      if (!finalGate && finalStand) {
        finalGate = finalStand;
      }
    }

    // 1. If designated as Remote, register into Remote Stands and/or Remote Gates
    if (isRemote) {
      if (
        finalStand &&
        finalStand.toUpperCase() !== 'REMOTE' &&
        (addToRemoteStands || isRemoteArrival || selectedArea === 'Remote')
      ) {
        void StandGateStore.addRemoteArrivalStand(finalStand, 'QuickMap Operator');
      }
      if (finalGate && (addToRemoteGates || isRemoteDeparture)) {
        StandGateStore.addRemoteDepartureGate(finalGate);
      }
      if (finalStand && finalGate) {
        StandGateStore.addOrUpdateArrivalMapping({
          stand: finalStand,
          gate: finalGate,
          area: 'Remote',
        });
      }
    } else {
      // Standard Concourse/Area mapping
      if (finalStand && finalGate) {
        StandGateStore.addOrUpdateArrivalMapping({
          stand: finalStand,
          gate: finalGate,
          area: selectedArea,
        });
      }
    }

    // 2. If mapping an operational flight (from Arrivals or AOCC Overview), apply directly to flight
    if (flightNumber) {
      const cleanFltNum = flightNumber.trim();
      updateGlobalFlightStandGate(cleanFltNum, finalStand, finalGate);
      if (onFlightAssigned) {
        onFlightAssigned(cleanFltNum, finalStand, finalGate, selectedArea);
      }

      // Persist assignment to server (operator header lets the server verify a signed-in operator)
      fetch('/api/live-flights/assign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-operator-id': operatorId },
        body: JSON.stringify({
          flightNumber: cleanFltNum,
          stand: finalStand,
          gate: finalGate,
          area: selectedArea,
        }),
      }).then(async (response) => {
        if (!response.ok) {
          const payload = await response.json().catch(() => null);
          setError(payload?.error || 'The server refused this change. Sign in as an operator and try again.');
        }
      }).catch(() => {});
    }

    const remoteCountsMsg = isRemote
      ? ` · Remote Stands (${StandGateStore.getState().remoteArrivalStands.length}) & Remote Gates (${StandGateStore.getState().remoteDepartureGates.length}) updated!`
      : '';

    setSuccessMessage(
      flightNumber
        ? `Flight ${flightNumber} assigned to Stand ${finalStand || 'Remote'} / Gate ${finalGate || 'Remote'} (${selectedArea})${remoteCountsMsg}`
        : `Stand ${finalStand} & Gate ${finalGate} (${selectedArea}) mapped live!${remoteCountsMsg}`
    );

    setTimeout(() => {
      onClose();
    }, 600);
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[var(--theme-overlay)] backdrop-blur-sm p-4 animate-in fade-in duration-150">
      <div className="bg-[var(--theme-modal)] border border-[var(--theme-border)] rounded-xl shadow-2xl max-w-lg w-full overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--theme-border)] bg-[var(--theme-bg)]/80 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <PlusCircle className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-[var(--theme-text)] tracking-tight">
                  {flightNumber ? `Map Flight ${flightNumber}` : 'Map Stand & Gate Live'}
                </h3>
                {flightNumber && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 uppercase">
                    Direct Allocation
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[var(--theme-text-secondary)] font-mono">
                {flightNumber
                  ? `Assign aircraft parking & boarding gate to live flight feeds`
                  : `Instant Operational Stand <-> Gate Allocation`}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Form */}
        <form onSubmit={handleSave} className="p-5 space-y-4">
          {isReadOnly && (
            <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg flex items-start gap-2 text-amber-400 text-xs">
              <Lock className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Read-only. Only a signed-in operator can add or change a stand or gate. Sign in, then open Map Flight again to edit.</span>
            </div>
          )}
          {/* Direction Toggle */}
          <div>
            <label className="block text-[11px] font-mono font-semibold uppercase text-[var(--theme-text-secondary)] mb-1.5">
              Flight Direction
            </label>
            <div className="grid grid-cols-2 gap-2 bg-[var(--theme-bg)] p-1 rounded-lg border border-[var(--theme-border)]">
              <button
                type="button"
                disabled={isReadOnly}
                onClick={() => setDirection('Arrival')}
                className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  direction === 'Arrival'
                    ? 'bg-emerald-500 text-[var(--theme-on-accent)] font-bold shadow-sm'
                    : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                }`}
              >
                Arrival (Inbound)
              </button>
              <button
                type="button"
                disabled={isReadOnly}
                onClick={() => setDirection('Departure')}
                className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  direction === 'Departure'
                    ? 'bg-sky-500 text-[var(--theme-on-accent)] font-bold shadow-sm'
                    : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]'
                }`}
              >
                Departure (Outbound)
              </button>
            </div>
          </div>

          {/* Area Selection */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[11px] font-mono font-semibold uppercase text-[var(--theme-text-secondary)]">
                Terminal Area Allocation <span className="text-amber-400">*</span>
              </label>
              {selectedArea === 'Remote' && (
                <span className="text-[10px] font-mono text-amber-400 flex items-center gap-1">
                  <Radio className="w-3 h-3" />
                  Remote Stands ({store.remoteArrivalStands.length}) · Gates ({store.remoteDepartureGates.length})
                </span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {ARRIVAL_AREAS.map((area) => (
                <button
                  key={area}
                  type="button"
                  disabled={isReadOnly}
                  onClick={() => {
                    setSelectedArea(area);
                    if (area === 'Remote') {
                      setIsRemoteArrival(true);
                      if (!stand) setStand('Remote');
                    } else {
                      setIsRemoteArrival(false);
                      setIsRemoteDeparture(false);
                      if (stand === 'Remote') setStand('');
                    }
                  }}
                  className={`py-2 px-2 text-xs font-semibold rounded-lg border transition-all text-center ${
                    selectedArea === area
                      ? area === 'Remote'
                        ? 'bg-amber-500/20 border-amber-500 text-amber-300 font-bold shadow-sm'
                        : 'bg-emerald-500/20 border-emerald-500 text-emerald-300 font-bold shadow-sm'
                      : 'bg-[var(--theme-bg)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:border-[var(--theme-border)]'
                  }`}
                >
                  {area} {area === 'Remote' ? '⚡' : ''}
                </button>
              ))}
            </div>
          </div>

          {/* Stand Input */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-mono font-semibold uppercase text-[var(--theme-text-secondary)]">
                Parking Stand Number {selectedArea !== 'Remote' && <span className="text-amber-400">*</span>}
              </label>
              {selectedArea === 'Remote' && (
                <span className="text-[10px] text-[var(--theme-text-secondary)] font-mono">
                  Leave blank or 'Remote' for bus shuttle
                </span>
              )}
            </div>
            <input
              type="text"
              disabled={isReadOnly}
              value={stand}
              onChange={(e) => setStand(e.target.value)}
              placeholder={selectedArea === 'Remote' ? 'e.g. Remote, C40, G19, S102, TB20' : 'e.g. A09, A15, B06, C01, G04'}
              className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] rounded-lg px-3 py-2 text-sm text-[var(--theme-text)] placeholder-[var(--theme-text-secondary)]/60 focus:outline-none focus:border-amber-500 font-mono uppercase"
            />
            {/* Quick Stand Preset Chips */}
            {selectedArea === 'Remote' && (
              <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                <span className="text-[10px] text-[var(--theme-text-secondary)] font-mono">Preset Stands:</span>
                {REMOTE_STAND_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    disabled={isReadOnly}
                    onClick={() => setStand(p)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors ${
                      stand.toUpperCase() === p.toUpperCase()
                        ? 'bg-amber-500 text-[var(--theme-on-warning)] font-bold'
                        : 'bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] hover:bg-[var(--theme-hover)]'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Gate Input */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-mono font-semibold uppercase text-[var(--theme-text-secondary)]">
                Boarding Gate Number
              </label>
              {selectedArea === 'Remote' && (
                <span className="text-[10px] text-[var(--theme-text-secondary)] font-mono">
                  e.g. A6, B01, C12, C15, or Remote
                </span>
              )}
            </div>
            <input
              type="text"
              disabled={isReadOnly}
              value={gate}
              onChange={(e) => setGate(e.target.value)}
              placeholder="e.g. D02, B14, F02, A6, Remote"
              className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] rounded-lg px-3 py-2 text-sm text-[var(--theme-text)] placeholder-[var(--theme-text-secondary)]/60 focus:outline-none focus:border-amber-500 font-mono uppercase"
            />
            {/* Quick Gate Preset Chips */}
            {selectedArea === 'Remote' && (
              <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                <span className="text-[10px] text-[var(--theme-text-secondary)] font-mono">Preset Remote Gates:</span>
                {REMOTE_GATE_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    disabled={isReadOnly}
                    onClick={() => setGate(p)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors ${
                      gate.toUpperCase() === p.toUpperCase()
                        ? 'bg-sky-500 text-[var(--theme-on-accent)] font-bold'
                        : 'bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] hover:bg-[var(--theme-hover)]'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Remote Options Checkboxes */}
          {(selectedArea === 'Remote' || isRemoteArrival || isRemoteDeparture || direction === 'Departure') && (
            <div className="p-3 bg-[var(--theme-bg)] border border-amber-500/30 rounded-lg space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-[var(--theme-text)] flex items-center gap-1.5">
                    <Radio className="w-3.5 h-3.5 text-amber-400" />
                    <span>Register Stand into Remote Stands ({store.remoteArrivalStands.length})</span>
                  </div>
                  <div className="text-[10px] text-[var(--theme-text-secondary)]">
                    Saves stand to official Remote Stands list in Settings
                  </div>
                </div>
                <input
                  type="checkbox"
                  disabled={isReadOnly}
                  checked={addToRemoteStands}
                  onChange={(e) => setAddToRemoteStands(e.target.checked)}
                  className="w-4 h-4 rounded border-[var(--theme-border)] text-amber-500 focus:ring-0 focus:ring-offset-0 bg-[var(--theme-card)] cursor-pointer"
                />
              </div>

              <div className="flex items-center justify-between pt-1 border-t border-[var(--theme-border)]/80">
                <div>
                  <div className="text-xs font-semibold text-[var(--theme-text)] flex items-center gap-1.5">
                    <Radio className="w-3.5 h-3.5 text-sky-400" />
                    <span>Register Gate into Remote Departure Gates ({store.remoteDepartureGates.length})</span>
                  </div>
                  <div className="text-[10px] text-[var(--theme-text-secondary)]">
                    Saves gate to official Remote Gates (15) list in Settings
                  </div>
                </div>
                <input
                  type="checkbox"
                  disabled={isReadOnly}
                  checked={addToRemoteGates}
                  onChange={(e) => setAddToRemoteGates(e.target.checked)}
                  className="w-4 h-4 rounded border-[var(--theme-border)] text-sky-500 focus:ring-0 focus:ring-offset-0 bg-[var(--theme-card)] cursor-pointer"
                />
              </div>
            </div>
          )}

          {/* Password Protection Field - ONLY when NOT mapping a live operational flight */}
          {!isLiveFlightAssignment && !isAuthorized && (
            <div className="pt-2 border-t border-[var(--theme-border)]">
              <label className="block text-[11px] font-mono font-semibold uppercase text-amber-400 mb-1 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                Admin Password Required <span className="text-rose-400">*</span>
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[var(--theme-text-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder="Enter admin password (2026)"
                  className="w-full bg-[var(--theme-input)] border border-amber-500/50 rounded-lg pl-9 pr-4 py-2 text-sm text-[var(--theme-text)] placeholder-[var(--theme-text-secondary)]/60 focus:outline-none focus:border-amber-400 font-mono tracking-widest"
                />
              </div>
            </div>
          )}

          {/* Error & Success Feedback */}
          {error && (
            <div className="p-2.5 bg-rose-500/10 border border-rose-500/30 rounded-lg flex items-center gap-2 text-rose-400 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {successMessage && (
            <div className="p-2.5 bg-emerald-500/10 border border-emerald-500/30 rounded-lg flex items-center gap-2 text-emerald-400 text-xs font-semibold">
              <Check className="w-4 h-4 shrink-0" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--theme-border)]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isReadOnly}
              className="px-4 py-2 text-xs font-bold text-[var(--theme-on-warning)] bg-amber-500 hover:bg-amber-400 rounded-lg transition-colors shadow-sm flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Check className="w-3.5 h-3.5" />
              {flightNumber ? 'Assign Flight & Apply Live' : 'Save & Apply Live'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
