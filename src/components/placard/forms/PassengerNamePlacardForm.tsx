/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { PlacardFormState, FlightPlacardEntry } from '../../../types/placard';
import { DestinationLookupService } from '../../../services/DestinationLookupService';
import { FlightNormalizationLookupService } from '../../../services/FlightNormalizationLookupService';
import { useGlobalLiveFlights } from '../../../utils/liveFlightsStore';
import { ShieldCheck, RotateCw } from 'lucide-react';

interface PassengerNamePlacardFormProps {
  state: PlacardFormState;
  onChange: (newState: PlacardFormState) => void;
}

export const PassengerNamePlacardForm: React.FC<PassengerNamePlacardFormProps> = ({
  state,
  onChange,
}) => {
  const globalLiveFlights = useGlobalLiveFlights();
  const [outboundError, setOutboundError] = React.useState<string | null>(null);
  const [inboundError, setInboundError] = React.useState<string | null>(null);

  const isMisconnect = state.placardType === 'MISCONNECT';
  const showGateField = !isMisconnect;

  const updateField = (field: keyof PlacardFormState, value: any) => {
    onChange({
      ...state,
      [field]: value,
    });
  };

  const updateFlightField = (field: keyof FlightPlacardEntry, value: string) => {
    const updatedFlights = [...(Array.isArray(state?.flights) ? state.flights : [])];
    if (updatedFlights.length === 0) {
      updatedFlights.push({
        airlineCode: 'EK',
        flightNumber: '',
        destinationCode: '',
        fullDestination: '',
        gate: '',
        passengerInfo: '',
      });
    }

    const currentFlight = { ...updatedFlights[0] };
    if (field === 'destinationCode') {
      currentFlight.destinationCode = value.toUpperCase();
      currentFlight.fullDestination = DestinationLookupService.lookup(value);
      currentFlight.isManualDestinationOverride = false;
    } else if (field === 'flightNumber') {
      const prevFlightNumber = currentFlight.flightNumber || '';
      const activeAirline = (currentFlight.airlineCode || 'EK').toUpperCase();
      const sanitize = FlightNormalizationLookupService.sanitizePlacardFlightKeystroke(
        value,
        prevFlightNumber,
        activeAirline
      );
      if (!sanitize.accepted) {
        if (sanitize.error) setOutboundError(sanitize.error);
        return;
      }

      currentFlight.airlineCode = sanitize.airlineCode;
      currentFlight.flightNumber = sanitize.flightNumber;

      // Immediately clear previously resolved flight-derived fields before validating/resolving
      currentFlight.destinationCode = '';
      currentFlight.fullDestination = '';
      currentFlight.isManualDestinationOverride = false;
      if (!isMisconnect) {
        currentFlight.gate = '';
      }
      currentFlight.stand = undefined;
      currentFlight.etd = undefined;
      currentFlight.recordId = undefined;
      currentFlight.feedUtcTimestamp = undefined;
      currentFlight.feedDxbTimestamp = undefined;
      setOutboundError(null);

      if (sanitize.status === 'valid' && sanitize.canonicalFlightKey) {
        const lookupResult = DestinationLookupService.lookupFlightDetails(
          sanitize.canonicalFlightKey,
          globalLiveFlights,
          sanitize.airlineCode
        );
        if (lookupResult) {
          if (lookupResult.destinationCode && lookupResult.destinationCode !== '____') currentFlight.destinationCode = lookupResult.destinationCode;
          if (lookupResult.fullDestination) currentFlight.fullDestination = lookupResult.fullDestination;
          // Gate is intentionally NOT auto-updated on typing (Rule R-132); remains manual until user clicks Refresh Flight
          if (lookupResult.recordId) currentFlight.recordId = lookupResult.recordId;
          if (lookupResult.stand) currentFlight.stand = lookupResult.stand;
          if (lookupResult.etd) currentFlight.etd = lookupResult.etd;
          if (lookupResult.feedUtcTimestamp) currentFlight.feedUtcTimestamp = lookupResult.feedUtcTimestamp;
          if (lookupResult.feedDxbTimestamp) currentFlight.feedDxbTimestamp = lookupResult.feedDxbTimestamp;
        } else {
          currentFlight.fullDestination = 'Flight Not Found';
          setOutboundError('Flight Not Found');
        }
      } else if (sanitize.status === 'invalid') {
        currentFlight.fullDestination = 'Flight Not Found';
        setOutboundError(sanitize.error || 'Flight Not Found');
      }
    } else if (field === 'airlineCode') {
      const code = value.trim().toUpperCase();
      currentFlight.airlineCode = code;

      // Preserve existing numeric portion (DO NOT clear or slice numeric digits on airline change)
      const existingRaw = (currentFlight.flightNumber || '').trim().toUpperCase();
      let numericPart = '';
      if (/^\d+$/.test(existingRaw)) {
        numericPart = FlightNormalizationLookupService.formatDisplayNumericDigits(existingRaw, code);
      } else if (/^[A-Z0-9]{2}\d+$/.test(existingRaw) && FlightNormalizationLookupService.isValidAirlinePrefix(existingRaw.slice(0, 2))) {
        numericPart = FlightNormalizationLookupService.formatDisplayNumericDigits(existingRaw.slice(2), code);
      }
      currentFlight.flightNumber = numericPart;

      // Immediately clear previously resolved flight-derived fields
      currentFlight.destinationCode = '';
      currentFlight.fullDestination = '';
      currentFlight.isManualDestinationOverride = false;
      if (!isMisconnect) {
        currentFlight.gate = '';
      }
      currentFlight.stand = undefined;
      currentFlight.etd = undefined;
      currentFlight.recordId = undefined;
      currentFlight.feedUtcTimestamp = undefined;
      currentFlight.feedDxbTimestamp = undefined;
      setOutboundError(null);

      if (numericPart) {
        const validation = FlightNormalizationLookupService.validateFlightInput(`${code}${numericPart}`);
        if (validation.status === 'valid' && validation.canonicalFlightKey) {
          const lookupResult = DestinationLookupService.lookupFlightDetails(
            validation.canonicalFlightKey,
            globalLiveFlights,
            code
          );
          if (lookupResult) {
            if (lookupResult.destinationCode && lookupResult.destinationCode !== '____') currentFlight.destinationCode = lookupResult.destinationCode;
            if (lookupResult.fullDestination) currentFlight.fullDestination = lookupResult.fullDestination;
            if (lookupResult.recordId) currentFlight.recordId = lookupResult.recordId;
            if (lookupResult.stand) currentFlight.stand = lookupResult.stand;
            if (lookupResult.etd) currentFlight.etd = lookupResult.etd;
            if (lookupResult.feedUtcTimestamp) currentFlight.feedUtcTimestamp = lookupResult.feedUtcTimestamp;
            if (lookupResult.feedDxbTimestamp) currentFlight.feedDxbTimestamp = lookupResult.feedDxbTimestamp;
          } else {
            currentFlight.fullDestination = 'Flight Not Found';
            setOutboundError('Flight Not Found');
          }
        } else if (validation.status === 'invalid') {
          currentFlight.fullDestination = 'Flight Not Found';
          setOutboundError(validation.message || 'Flight Not Found');
        }
      }
    } else if (field === 'gate') {
      currentFlight.gate = DestinationLookupService.normalizeGate(value);
    } else if (field === 'fullDestination') {
      currentFlight.fullDestination = value.toUpperCase();
      currentFlight.isManualDestinationOverride = true;
    } else {
      (currentFlight as any)[field] = value.toUpperCase();
    }

    updatedFlights[0] = currentFlight;
    onChange({
      ...state,
      flights: updatedFlights,
    });
  };

  const flightsList = Array.isArray(state?.flights) ? state.flights : [];
  const flight = flightsList[0] || {
    airlineCode: 'EK',
    flightNumber: '',
    destinationCode: '',
    fullDestination: '',
    gate: '',
    passengerInfo: '',
  };

  const handleRefreshFlight = () => {
    const targetFlight = flightsList[0];
    if (!targetFlight || !targetFlight.flightNumber) return;
    const rawNum = targetFlight.flightNumber.trim().toUpperCase();
    const fullQuery = /^\d{1,4}$/.test(rawNum)
      ? `${targetFlight.airlineCode || 'EK'}${rawNum}`
      : rawNum.length >= 3 && FlightNormalizationLookupService.isValidAirlinePrefix(rawNum.slice(0, 2))
      ? rawNum
      : `${targetFlight.airlineCode || 'EK'}${rawNum}`;
    const validation = FlightNormalizationLookupService.validateFlightInput(fullQuery);
    if (validation.status !== 'valid' || !validation.canonicalFlightKey) {
      setOutboundError(validation.message || 'Use 2 airline-code characters followed by 1–4 digits.');
      return;
    }

    const lookupResult = DestinationLookupService.lookupFlightDetails(
      validation.canonicalFlightKey,
      globalLiveFlights,
      validation.airlineCode!
    );
    if (lookupResult) {
      setOutboundError(null);
      const updatedFlights = [...flightsList];
      const capturedGate = isMisconnect
        ? targetFlight.gate
        : (lookupResult.gate && lookupResult.gate !== 'Unassigned')
        ? lookupResult.gate
        : targetFlight.gate;
      const keepManualDest = targetFlight.isManualDestinationOverride === true;
      updatedFlights[0] = {
        ...targetFlight,
        destinationCode: keepManualDest
          ? targetFlight.destinationCode
          : (lookupResult.destinationCode || targetFlight.destinationCode),
        fullDestination: keepManualDest
          ? targetFlight.fullDestination
          : (lookupResult.fullDestination || targetFlight.fullDestination),
        isManualDestinationOverride: keepManualDest ? true : false,
        gate: capturedGate,
        recordId: lookupResult.recordId,
        stand: lookupResult.stand,
        etd: lookupResult.etd,
        feedUtcTimestamp: lookupResult.feedUtcTimestamp,
        feedDxbTimestamp: lookupResult.feedDxbTimestamp,
      };
      onChange({ ...state, flights: updatedFlights });
    } else {
      setOutboundError('Flight Not Found');
    }
  };

  return (
    <div className="flex flex-col gap-4 p-4 text-[var(--theme-text)] text-xs font-sans overflow-y-auto">
      {/* Privacy Notice Banner */}
      <div className="placard-card-container bg-emerald-500/10 border border-emerald-500/40 rounded-xl p-3 flex items-start gap-2.5 text-[var(--theme-text)] shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
        <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
        <div className="text-[11px] font-mono leading-relaxed">
          <strong className="text-emerald-500">PASSENGER DATA PRIVACY ACTIVE:</strong> Names entered here
          are kept exclusively in transient local widget memory. They are never saved to disk,
          databases, or logs, and are instantly discarded when this window is closed.
        </div>
      </div>

      {/* Passenger Name & Title */}
      <div className="placard-card-container bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-xl p-3.5 flex flex-col gap-3 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
        <h3 className="text-xs font-bold font-mono text-amber-400 uppercase tracking-wider">
          Passenger Information
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-mono text-[var(--theme-text-secondary)] font-semibold mb-1">
              Title / VIP Status (Optional)
            </label>
            <input
              type="text"
              value={state.passengerTitle || ''}
              onChange={(e) => updateField('passengerTitle', e.target.value)}
              placeholder="e.g. MR. / DR. / VIP"
              className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-amber-500 rounded-lg px-2.5 py-1.5 text-[var(--theme-text)] font-mono text-xs uppercase focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] font-mono text-[var(--theme-text-secondary)] font-semibold mb-1">
              Passenger Full Name
            </label>
            <input
              type="text"
              value={state.passengerName || ''}
              onChange={(e) => updateField('passengerName', e.target.value)}
              placeholder="Enter full name"
              autoComplete="off"
              spellCheck="false"
              className="w-full bg-[var(--theme-input)] border border-amber-500/60 focus:border-amber-400 rounded-lg px-3 py-2 text-[var(--theme-text)] font-mono text-sm font-bold uppercase focus:outline-none shadow-inner"
            />
          </div>
        </div>
      </div>

      {/* Associated Transfer Flight Details */}
      <div className="placard-card-container bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-xl p-3.5 flex flex-col gap-3 shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold font-mono text-cyan-400 uppercase tracking-wider">
            {isMisconnect ? 'Associated Flight' : 'Associated Flight & Gate'}
          </h3>
          <button
            type="button"
            onClick={handleRefreshFlight}
            className="placard-interactive flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 text-[11px] font-mono font-bold shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 ease-in-out cursor-pointer"
            title={isMisconnect ? 'Refresh flight details from live feed' : 'Refresh flight gate and details from live feed'}
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>Refresh Flights</span>
          </button>
        </div>

        <div className={`grid grid-cols-1 ${showGateField ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-3`}>
          <div>
            <label className="block text-[10px] font-mono text-[var(--theme-text-secondary)] mb-0.5">Inbound Flight</label>
            <input
              type="text"
              inputMode="text"
              maxLength={6}
              value={state.inboundFlight || ''}
              onChange={(e) => {
                const cur = state.inboundFlight || '';
                const res = FlightNormalizationLookupService.sanitizeFlightKeystroke(e.target.value, cur);
                if (res.accepted) {
                  setInboundError(null);
                  updateField('inboundFlight', res.value);
                } else if (res.error) {
                  setInboundError(res.error);
                }
              }}
              onPaste={(e) => {
                e.preventDefault();
                const cur = state.inboundFlight || '';
                const res = FlightNormalizationLookupService.handleFlightPaste(e.clipboardData.getData('text'), cur);
                if (res.accepted) {
                  setInboundError(null);
                  updateField('inboundFlight', res.value);
                } else {
                  setInboundError(res.error || 'Use 2 airline-code characters followed by 1–4 digits.');
                }
              }}
              placeholder="e.g. EK0256"
              className={`w-full bg-[var(--theme-input)] border ${
                inboundError ? 'border-rose-500 focus:border-rose-500' : 'border-[var(--theme-border)] focus:border-cyan-500'
              } rounded-lg px-2 py-1.5 text-[var(--theme-text)] font-mono text-xs uppercase focus:outline-none`}
            />
            {inboundError && (
              <span className="block text-[10px] font-mono text-rose-500 mt-0.5">{inboundError}</span>
            )}
          </div>

          <div>
            <label className="block text-[10px] font-mono text-[var(--theme-text-secondary)] mb-0.5">Outbound Flight</label>
            <div className="flex items-center gap-1">
              <select
                value={(flight.airlineCode || 'EK').toUpperCase()}
                onChange={(e) => updateFlightField('airlineCode', e.target.value)}
                className="bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-cyan-500 rounded-lg px-1.5 py-1.5 text-xs font-mono font-black text-amber-500 uppercase focus:outline-none cursor-pointer shrink-0"
                title="Airline Code (EK / FZ)"
              >
                <option value="EK">EK</option>
                <option value="FZ">FZ</option>
                {flight.airlineCode && !['EK', 'FZ'].includes(flight.airlineCode.toUpperCase()) && (
                  <option value={flight.airlineCode.toUpperCase()}>{flight.airlineCode.toUpperCase()}</option>
                )}
              </select>
              <input
                type="text"
                inputMode="text"
                maxLength={6}
                value={flight.flightNumber || ''}
                onChange={(e) => updateFlightField('flightNumber', e.target.value)}
                onPaste={(e) => {
                  e.preventDefault();
                  const cur = flight.flightNumber || '';
                  const curAirline = (flight.airlineCode || 'EK').toUpperCase();
                  const res = FlightNormalizationLookupService.handlePlacardFlightPaste(
                    e.clipboardData.getData('text'),
                    cur,
                    curAirline
                  );
                  if (res.accepted) {
                    updateFlightField('flightNumber', `${res.airlineCode}${res.flightNumber}`);
                  } else {
                    const updatedFlights = [...flightsList];
                    if (updatedFlights[0]) {
                      updatedFlights[0] = {
                        ...updatedFlights[0],
                        destinationCode: '',
                        fullDestination: 'Flight Not Found',
                        gate: isMisconnect ? updatedFlights[0].gate : '',
                        stand: undefined,
                        etd: undefined,
                        recordId: undefined,
                        feedUtcTimestamp: undefined,
                        feedDxbTimestamp: undefined,
                      };
                      onChange({ ...state, flights: updatedFlights });
                    }
                    setOutboundError(res.error || 'Use 1–4 digits or 2 airline-code characters followed by 1–4 digits.');
                  }
                }}
                placeholder="e.g. 501"
                className={`w-full min-w-0 bg-[var(--theme-input)] border ${
                  outboundError ? 'border-rose-500 focus:border-rose-500' : 'border-[var(--theme-border)] focus:border-cyan-500'
                } rounded-lg px-2 py-1.5 text-[var(--theme-text)] font-mono text-xs uppercase focus:outline-none`}
              />
            </div>
            {outboundError && (
              <span className="block text-[10px] font-mono text-rose-500 mt-0.5">{outboundError}</span>
            )}
          </div>

          <div>
            <label className="block text-[10px] font-mono text-[var(--theme-text-secondary)] mb-0.5">Destination Code</label>
            <input
              type="text"
              value={flight.destinationCode}
              onChange={(e) => updateFlightField('destinationCode', e.target.value)}
              placeholder="e.g. NRT"
              className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-cyan-500 rounded-lg px-2 py-1.5 text-[var(--theme-text)] font-mono text-xs uppercase focus:outline-none"
            />
          </div>

          {showGateField && (
            <div>
              <label className="block text-[10px] font-mono text-[var(--theme-text-secondary)] mb-0.5">Gate</label>
              <input
                type="text"
                value={flight.gate}
                onChange={(e) => updateFlightField('gate', e.target.value)}
                placeholder="e.g. A03"
                className="w-full bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-cyan-500 rounded-lg px-2 py-1.5 text-[var(--theme-text)] font-mono text-xs uppercase focus:outline-none"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
