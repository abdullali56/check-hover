/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { PlacardFormState, PassengerDetailEntry, FlightPlacardEntry } from '../../types/placard';
import {
  UserPlus,
  Users,
  Trash2,
  FileText,
  Sparkles,
  Check,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

interface PassengerDetailsSectionProps {
  state: PlacardFormState;
  onChange: (newState: PlacardFormState) => void;
  onNotification?: (msg: string) => void;
}

export const PassengerDetailsSection: React.FC<PassengerDetailsSectionProps> = ({
  state,
  onChange,
  onNotification,
}) => {
  const [isOpen, setIsOpen] = useState<boolean>(true);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // New passenger form state
  const [name, setName] = useState<string>('');
  const [title, setTitle] = useState<string>('MR.');
  const [selectedFlightIdx, setSelectedFlightIdx] = useState<string>('0');
  const [seatNumber, setSeatNumber] = useState<string>('');
  const [cabinClass, setCabinClass] = useState<'F' | 'J' | 'W' | 'Y'>('J');
  const [ssr, setSsr] = useState<string>('VIP');
  const [customSsr, setCustomSsr] = useState<string>('');
  const [pnr, setPnr] = useState<string>('');
  const [remarks, setRemarks] = useState<string>('');

  const passengers: PassengerDetailEntry[] = Array.isArray(state.passengers)
    ? state.passengers
    : [];

  const flash = (msg: string) => {
    setToastMsg(msg);
    if (onNotification) onNotification(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  const handleAddPassenger = () => {
    const trimmedName = name.trim().toUpperCase();
    if (!trimmedName) {
      flash('Please enter a passenger full name');
      return;
    }

    const flightIdx = parseInt(selectedFlightIdx, 10);
    const flightsList = Array.isArray(state?.flights) ? state.flights : [];
    const assignedFlight: FlightPlacardEntry | undefined = flightsList[flightIdx];

    const flightStr = assignedFlight
      ? `${(assignedFlight.airlineCode || 'EK').toUpperCase()}${assignedFlight.flightNumber.replace(/^[A-Z]{2}\s*/i, '').trim()}`
      : state.inboundFlight
      ? `I/B ${state.inboundFlight.toUpperCase()}`
      : 'TRANSFER';

    const destStr = assignedFlight ? assignedFlight.destinationCode || '' : '';

    const newPassenger: PassengerDetailEntry = {
      id: `pax-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      name: trimmedName,
      title: title.trim().toUpperCase(),
      flightNumber: flightStr,
      destinationCode: destStr,
      seatNumber: seatNumber.trim().toUpperCase(),
      cabinClass: cabinClass,
      ssr: ssr === 'CUSTOM' ? customSsr.trim().toUpperCase() : ssr,
      pnr: pnr.trim().toUpperCase(),
      remarks: remarks.trim(),
    };

    const updated = [...passengers, newPassenger];

    // If this is the first passenger and state.passengerName is empty, also sync to passengerName
    const updatedState: PlacardFormState = {
      ...state,
      passengers: updated,
      passengerName: state.passengerName || trimmedName,
      passengerTitle: state.passengerTitle || title,
    };

    onChange(updatedState);
    flash(`Added passenger: ${title} ${trimmedName}`);

    // Reset input fields
    setName('');
    setSeatNumber('');
    setPnr('');
    setRemarks('');
  };

  const handleRemovePassenger = (id: string) => {
    const updated = passengers.filter((p) => p.id !== id);
    onChange({
      ...state,
      passengers: updated,
    });
    flash('Removed passenger');
  };

  // Quick Load Sample VIP Passengers
  // Sync to Placard Notes (Duplex Back Side) formatted cleanly
  const handleSyncToNotesManifest = () => {
    if (passengers.length === 0) {
      flash('No passengers to generate manifest from');
      return;
    }

    const header = `PASSENGER MANIFEST (VERIFICATION & OPERATIONAL REFERENCE)\n` +
      `================================================================================\n` +
      `#  NAME / TITLE                FLIGHT     DEST   SEAT  CLASS  SSR / REMARKS\n` +
      `--------------------------------------------------------------------------------\n`;

    const lines = passengers.map((p, idx) => {
      const numStr = String(idx + 1).padEnd(2, ' ');
      const nameStr = `${p.title || ''} ${p.name}`.trim().slice(0, 24).padEnd(25, ' ');
      const fltStr = (p.flightNumber || '---').slice(0, 9).padEnd(10, ' ');
      const destStr = (p.destinationCode || '---').slice(0, 5).padEnd(6, ' ');
      const seatStr = (p.seatNumber || '--').slice(0, 5).padEnd(6, ' ');
      const classStr = (p.cabinClass || 'Y').slice(0, 5).padEnd(6, ' ');
      const ssrNotes = [p.ssr, p.pnr ? `PNR:${p.pnr}` : '', p.remarks].filter(Boolean).join(' | ');

      return `${numStr} ${nameStr} ${fltStr} ${destStr} ${seatStr} ${classStr} ${ssrNotes}`;
    });

    const footer = `\n================================================================================\n` +
      `TOTAL PASSENGERS: ${passengers.length} · GENERATED AT: ${new Date().toLocaleTimeString('en-GB')} GST`;

    const generatedManifest = header + lines.join('\n') + footer;

    // Append or prepend to existing notes if notes exist
    const finalNotes = state.notes && state.notes.trim()
      ? `${state.notes.trim()}\n\n${generatedManifest}`
      : generatedManifest;

    onChange({
      ...state,
      notes: finalNotes,
    });
    flash('Synced passenger manifest to Notes (Back Side)!');
  };

  // Apply passenger counts to flight PAX INFO
  const handleApplyToFlightPax = () => {
    if (passengers.length === 0) {
      flash('No passengers to calculate');
      return;
    }

    const updatedFlights = state.flights.map((flight) => {
      const fltNumClean = (flight.flightNumber || '').replace(/^[A-Z]{2}\s*/i, '').trim().replace(/^0+/, '');
      if (!fltNumClean) return flight;

      const matchingPax = passengers.filter((p) => {
        if (!p.flightNumber) return false;
        const pFlt = p.flightNumber.replace(/^[A-Z]{2}\s*/i, '').trim().replace(/^0+/, '');
        return Boolean(pFlt) && pFlt === fltNumClean;
      });

      if (matchingPax.length === 0) return flight;

      const fCount = matchingPax.filter((p) => p.cabinClass === 'F').length;
      const jCount = matchingPax.filter((p) => p.cabinClass === 'J').length;
      const wCount = matchingPax.filter((p) => p.cabinClass === 'W').length;
      const yCount = matchingPax.filter((p) => p.cabinClass === 'Y').length;

      const parts: string[] = [];
      if (fCount) parts.push(`F${fCount}`);
      if (jCount) parts.push(`J${jCount}`);
      if (wCount) parts.push(`W${wCount}`);
      if (yCount) parts.push(`Y${yCount}`);

      const vipPax = matchingPax.find((p) => p.title === 'VIP' || p.ssr === 'VIP');
      const vipSuffix = vipPax ? ` (VIP: ${vipPax.name.split(' ').pop()})` : '';

      return {
        ...flight,
        passengerInfo: `PAX: ${parts.join(' ')}${vipSuffix}`,
      };
    });

    onChange({
      ...state,
      flights: updatedFlights,
    });
    flash('Updated flight PAX INFO badges with passenger details!');
  };

  return (
    <div className="placard-card-container bg-[var(--theme-card)] border-2 border-[var(--theme-border)] rounded-xl overflow-hidden shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">

      {isOpen && (
        <div className="p-3 sm:p-4 space-y-4">
          {/* Privacy Note */}
          <div className="placard-card-container bg-[var(--theme-card-secondary)] border border-cyan-500/30 rounded-lg p-2.5 flex items-center gap-2 text-[var(--theme-text-secondary)] text-[11px] font-mono shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
            <ShieldCheck className="w-4 h-4 text-cyan-500 shrink-0" />
            <span>
              Fill in passenger details below. You can assign each passenger to a flight, apply to placard badges, or sync directly to the back-side Notes manifest.
            </span>
          </div>

          {/* Input Grid Form */}
          <div className="placard-card-container bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] rounded-xl p-3 space-y-3 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
            <div className="font-mono text-[11px] font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
              <UserPlus className="w-3.5 h-3.5" />
              <span>Add New Passenger</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
              {/* Title / Honorific */}
              <div>
                <label className="block text-[10px] font-mono text-[var(--theme-text-secondary)] uppercase mb-1">
                  Title / Honorific
                </label>
                <select
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-amber-400 rounded px-2 py-1.5 text-xs font-mono font-bold text-amber-300 uppercase focus:outline-none cursor-pointer"
                >
                  <option value="MR.">MR.</option>
                  <option value="MRS.">MRS.</option>
                  <option value="MS.">MS.</option>
                  <option value="DR.">DR.</option>
                  <option value="VIP">VIP</option>
                  <option value="CIP">CIP</option>
                  <option value="SHEIKH">SHEIKH</option>
                  <option value="HRH">HRH</option>
                  <option value="CAPT.">CAPT.</option>
                </select>
              </div>

              {/* Passenger Full Name */}
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-mono text-[var(--theme-text-secondary)] uppercase mb-1">
                  Passenger Full Name <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. MOHAMMED AL RASHID"
                  className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-amber-400 rounded px-2.5 py-1.5 text-xs font-mono font-bold text-[var(--theme-text)] uppercase focus:outline-none"
                />
              </div>

              {/* Assigned Flight */}
              <div>
                <label className="block text-[10px] font-mono text-[var(--theme-text-secondary)] uppercase mb-1">
                  Assigned Flight
                </label>
                <select
                  value={selectedFlightIdx}
                  onChange={(e) => setSelectedFlightIdx(e.target.value)}
                  className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-amber-400 rounded px-2 py-1.5 text-xs font-mono font-bold text-cyan-300 uppercase focus:outline-none cursor-pointer"
                >
                  {state.flights.map((f, idx) => (
                    <option key={idx} value={String(idx)}>
                      #{idx + 1} {f.airlineCode || 'EK'}{f.flightNumber.replace(/^[A-Z]{2}\s*/i, '').trim()} ({f.destinationCode || 'DXB'})
                    </option>
                  ))}
                  <option value="-1">All Flights / Inbound</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {/* Seat Number */}
              <div>
                <label className="block text-[10px] font-mono text-[var(--theme-text-secondary)] uppercase mb-1">
                  Seat Number
                </label>
                <input
                  type="text"
                  value={seatNumber}
                  onChange={(e) => setSeatNumber(e.target.value.toUpperCase())}
                  placeholder="e.g. 02K"
                  className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-amber-400 rounded px-2 py-1.5 text-xs font-mono font-bold text-amber-300 uppercase focus:outline-none"
                />
              </div>

              {/* Cabin Class */}
              <div>
                <label className="block text-[10px] font-mono text-[var(--theme-text-secondary)] uppercase mb-1">
                  Cabin Class
                </label>
                <select
                  value={cabinClass}
                  onChange={(e) => setCabinClass(e.target.value as any)}
                  className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-amber-400 rounded px-2 py-1.5 text-xs font-mono font-bold text-emerald-300 uppercase focus:outline-none cursor-pointer"
                >
                  <option value="F">First Class (F)</option>
                  <option value="J">Business Class (J)</option>
                  <option value="W">Premium Economy (W)</option>
                  <option value="Y">Economy Class (Y)</option>
                </select>
              </div>

              {/* Special Service / SSR */}
              <div>
                <label className="block text-[10px] font-mono text-[var(--theme-text-secondary)] uppercase mb-1">
                  SSR / Service
                </label>
                <select
                  value={ssr}
                  onChange={(e) => setSsr(e.target.value)}
                  className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-amber-400 rounded px-2 py-1.5 text-xs font-mono font-bold text-amber-300 uppercase focus:outline-none cursor-pointer"
                >
                  <option value="VIP">VIP ESCORT</option>
                  <option value="CIP">CIP LOUNGE</option>
                  <option value="WCHR">WCHR (Wheelchair)</option>
                  <option value="UM">UM (Unaccompanied Minor)</option>
                  <option value="RUSH">RUSH (Tight Connection)</option>
                  <option value="MAAS">MAAS (Meet & Assist)</option>
                  <option value="MEDA">MEDA (Medical)</option>
                  <option value="CUSTOM">Custom Service...</option>
                </select>
              </div>

              {/* PNR / Ref */}
              <div>
                <label className="block text-[10px] font-mono text-[var(--theme-text-secondary)] uppercase mb-1">
                  PNR / Booking Ref
                </label>
                <input
                  type="text"
                  value={pnr}
                  onChange={(e) => setPnr(e.target.value.toUpperCase())}
                  placeholder="e.g. X7K9LP"
                  maxLength={10}
                  className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-amber-400 rounded px-2 py-1.5 text-xs font-mono font-bold text-[var(--theme-text)] uppercase focus:outline-none"
                />
              </div>
            </div>

            {ssr === 'CUSTOM' && (
              <div>
                <label className="block text-[10px] font-mono text-[var(--theme-text-secondary)] uppercase mb-1">
                  Custom SSR Specification
                </label>
                <input
                  type="text"
                  value={customSsr}
                  onChange={(e) => setCustomSsr(e.target.value.toUpperCase())}
                  placeholder="e.g. SPECIAL LANGUAGE ASSIST / STRETCHER"
                  className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-amber-400 rounded px-2.5 py-1.5 text-xs font-mono text-[var(--theme-text)] uppercase focus:outline-none"
                />
              </div>
            )}

            {/* Remarks */}
            <div>
              <label className="block text-[10px] font-mono text-[var(--theme-text-secondary)] uppercase mb-1">
                Operational Remarks / Notes
              </label>
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="e.g. Meet at aircraft bridge, transfer via terminal buggy"
                className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-amber-400 rounded px-2.5 py-1.5 text-xs font-mono text-[var(--theme-text)] focus:outline-none"
              />
            </div>

            {/* Add Button & Action Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--theme-border)]">
              <button
                type="button"
                onClick={handleAddPassenger}
                className="placard-interactive flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[var(--theme-text)] font-mono text-xs font-bold transition-all duration-200 ease-in-out hover:scale-105 shadow-lg hover:shadow-xl cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>+ Add Passenger to List</span>
              </button>

              <div className="flex items-center gap-2 flex-wrap">
                {passengers.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={handleApplyToFlightPax}
                      className="placard-interactive flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-900/60 hover:bg-blue-800 border border-blue-600/60 text-blue-200 font-mono text-[11px] font-bold transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer shadow-lg hover:shadow-xl"
                      title="Automatically update flight rows with F/J/Y counts and VIP badge"
                    >
                      <Users className="w-3 h-3 text-blue-300" />
                      <span>Apply to Flight PAX Info</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleSyncToNotesManifest}
                      className="placard-interactive flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] font-mono text-[11px] font-bold transition-all duration-200 ease-in-out hover:scale-105 cursor-pointer shadow-lg hover:shadow-xl"
                      title="Format and copy this manifest into Notes for duplex back-side printing"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Sync to Notes (Back Side)</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Passenger List Table */}
          {passengers.length > 0 ? (
            <div className="overflow-x-auto rounded-lg border border-[var(--theme-border)]">
              <table className="w-full text-left border-collapse text-xs font-mono">
                <thead>
                  <tr className="bg-[var(--theme-toolbar)] text-[var(--theme-text-secondary)] uppercase text-[10px] border-b border-[var(--theme-border)]">
                    <th className="py-2 px-2 text-center w-8">#</th>
                    <th className="py-2 px-3">Passenger Name</th>
                    <th className="py-2 px-2 text-center">Flight</th>
                    <th className="py-2 px-2 text-center">Seat</th>
                    <th className="py-2 px-2 text-center">Class</th>
                    <th className="py-2 px-3">SSR / Remarks</th>
                    <th className="py-2 px-2 text-center">PNR</th>
                    <th className="py-2 px-2 text-center w-12">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {passengers.map((p, idx) => (
                    <tr
                      key={p.id}
                      className="border-b border-[var(--theme-border)] bg-[var(--theme-table)] hover:bg-[var(--theme-hover)] transition-colors"
                    >
                      <td className="py-2 px-2 text-center font-bold text-[var(--theme-text-secondary)]">{idx + 1}</td>
                      <td className="py-2 px-3">
                        <div className="flex items-center gap-1.5">
                          {p.title && (
                            <span className="text-[10px] px-1 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold border border-amber-500/40">
                              {p.title}
                            </span>
                          )}
                          <span className="font-bold text-[var(--theme-text)] uppercase">{p.name}</span>
                        </div>
                      </td>
                      <td className="py-2 px-2 text-center font-bold text-cyan-300">
                        {p.flightNumber}
                      </td>
                      <td className="py-2 px-2 text-center font-bold text-amber-200">
                        {p.seatNumber || '---'}
                      </td>
                      <td className="py-2 px-2 text-center">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-black uppercase ${
                              p.cabinClass === 'F'
                              ? 'bg-amber-400 text-[var(--theme-on-warning)] border border-amber-300 font-black'
                              : p.cabinClass === 'J'
                              ? 'bg-blue-600 text-[var(--theme-on-accent)]'
                              : p.cabinClass === 'W'
                              ? 'bg-emerald-600 text-[var(--theme-on-accent)]'
                              : 'bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] text-[var(--theme-text)]'
                          }`}
                        >
                          {p.cabinClass === 'F'
                            ? 'First'
                            : p.cabinClass === 'J'
                            ? 'Busn'
                            : p.cabinClass === 'W'
                            ? 'Prem Y'
                            : 'Econ'}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-[var(--theme-text-secondary)] text-[11px]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {p.ssr && (
                            <span className="px-1 py-0.2 rounded bg-cyan-500/15 text-cyan-500 border border-cyan-500/30 text-[10px] font-bold">
                              {p.ssr}
                            </span>
                          )}
                          {p.remarks && <span className="truncate max-w-[220px]">{p.remarks}</span>}
                        </div>
                      </td>
                      <td className="py-2 px-2 text-center text-[10px] font-bold text-amber-300">
                        {p.pnr || '---'}
                      </td>
                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemovePassenger(p.id)}
                          className="p-1 rounded text-[var(--theme-text-secondary)] hover:text-rose-500 hover:bg-rose-500/15 transition-colors cursor-pointer"
                          title="Remove passenger"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-center py-6 px-4 border border-dashed border-[var(--theme-border)] rounded-xl bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] font-mono text-xs">
              <Users className="w-8 h-8 text-[var(--theme-text-secondary)] mx-auto mb-2" />
              <p className="font-bold text-[var(--theme-text-secondary)]">No passengers added to manifest yet</p>
              <p className="text-[11px] text-[var(--theme-text-secondary)] mt-1">
                Add passenger names, seats, and cabin classes above.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
