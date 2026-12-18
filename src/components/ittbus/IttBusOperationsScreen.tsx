/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useState, useMemo, useCallback } from 'react';
import { Bus, Search, RotateCcw, Play, Clock, History } from 'lucide-react';
import { useActiveUserId } from '../../utils/userPreferencesStore';
import { useIttBusTrips, releaseTrip, arriveTrip } from '../../utils/ittBusTripStore';
import {
  activeTripsForBus,
  filterTrips,
  gstHmFromIso,
  journeyDurationMinutes,
  formatDuration,
  routeLabel,
  IttTripFilter,
} from '../../utils/ittBusTrips';
import type { IttBusTrip } from '../../utils/ittBusTrips';

const genKey = () => `rk-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const BOARD_FILTERS: { id: IttTripFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'intransit', label: 'In Transit' },
  { id: 'arrived', label: 'Arrived' },
  { id: 'alpha', label: 'Alpha' },
  { id: 'charlie', label: 'Charlie' },
];

const inputCls =
  'w-full border border-[var(--theme-border)] rounded-md px-2 py-1.5 text-xs bg-[var(--theme-bg)] text-[var(--theme-text)] focus:outline-none focus:border-blue-500';

function StatusChip({ status }: { status: IttBusTrip['status'] }) {
  const cls =
    status === 'Arrived'
      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
      : 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30';
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border whitespace-nowrap ${cls}`}>
      {status}
    </span>
  );
}

export default function IttBusOperationsScreen() {
  const operatorId = (useActiveUserId() || '').trim();
  const trips = useIttBusTrips();

  // Dispatch form
  const [busNumber, setBusNumber] = useState('');
  const [fromArea, setFromArea] = useState('A');
  const [toArea, setToArea] = useState('C');
  const [inboundFlight, setInboundFlight] = useState('');
  const [outboundFlight, setOutboundFlight] = useState('');
  const [destination, setDestination] = useState('');
  const [gate, setGate] = useState('');
  const [passengerCount, setPassengerCount] = useState('');
  const [pendingActive, setPendingActive] = useState<IttBusTrip | null>(null);
  const [releasing, setReleasing] = useState(false);
  const [releaseMsg, setReleaseMsg] = useState('');

  // Search & selection
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<IttTripFilter>('all');
  const [searchAll, setSearchAll] = useState(true);
  const [selectedTripId, setSelectedTripId] = useState<string>('');
  const [historyLimit, setHistoryLimit] = useState(50);

  // Arrival dialog
  const [arriveTarget, setArriveTarget] = useState<IttBusTrip | null>(null);
  const [arriving, setArriving] = useState(false);

  const activeForBus = useMemo(() => activeTripsForBus(trips, busNumber), [trips, busNumber]);

  const handleFromAreaChange = (v: string) => {
    setFromArea(v);
    setToArea(v === 'A' ? 'C' : 'A');
  };

  const filtered = useMemo(() => filterTrips(trips, filter, search), [trips, filter, search]);

  const boardTrips = useMemo(
    () => (filter === 'all' && !searchAll ? filtered.filter((t) => t.status === 'In Transit') : filtered),
    [filtered, filter, searchAll],
  );
  const historyTrips = useMemo(() => filtered.filter((t) => t.status === 'Arrived'), [filtered]);

  const selectedTrip = useMemo(
    () =>
      trips.find((t) => t.tripId === selectedTripId) ||
      boardTrips[0] ||
      historyTrips[0] ||
      null,
    [trips, selectedTripId, boardTrips, historyTrips],
  );

  const handleRelease = useCallback(
    async (force = false) => {
      setReleaseMsg('');
      if (!busNumber.trim()) {
        setReleaseMsg('Bus number is required.');
        return;
      }
      if (activeForBus.length > 0 && !force) {
        setPendingActive(activeForBus[0]);
        return;
      }
      setPendingActive(null);
      setReleasing(true);
      const res = await releaseTrip(operatorId, {
        busNumber: busNumber.trim(),
        fromArea,
        toArea,
        inboundFlight: inboundFlight.trim(),
        outboundFlight: outboundFlight.trim(),
        destination: destination.trim(),
        gate: gate.trim(),
        passengerCount: passengerCount ? Number(passengerCount) : 0,
        operationalDate: '',
        linkedConnectionIds: [],
        force,
        idempotencyKey: genKey(),
      });
      setReleasing(false);
      if (res.busActive) {
        setPendingActive(res.activeTrip || null);
        setReleaseMsg('Bus already has an active movement.');
        return;
      }
      if (!res.ok) {
        setReleaseMsg(res.error || 'Release failed.');
        return;
      }
      setReleaseMsg(`Released ${res.trip?.tripId || ''}.`);
      setBusNumber('');
      setInboundFlight('');
      setOutboundFlight('');
      setDestination('');
      setGate('');
      setPassengerCount('');
    },
    [operatorId, busNumber, fromArea, toArea, inboundFlight, outboundFlight, destination, gate, passengerCount, activeForBus],
  );

  const confirmForceRelease = useCallback(() => {
    setPendingActive(null);
    handleRelease(true);
  }, [handleRelease]);

  const confirmArrive = useCallback(async () => {
    if (!arriveTarget) return;
    setArriving(true);
    await arriveTrip(operatorId, arriveTarget.tripId, genKey(), arriveTarget.recordVersion);
    setArriving(false);
    setArriveTarget(null);
  }, [operatorId, arriveTarget]);

  const resetSearch = useCallback(() => {
    setSearch('');
    setFilter('all');
  }, []);

  const selectedRoute = selectedTrip
    ? `${routeLabel(selectedTrip.fromArea)} → ${routeLabel(selectedTrip.toArea)}`
    : '';

  return (
    <div
      data-design-id="itt-bus"
      data-design-name="ITT Bus"
      data-design-type="Panel"
      data-design-path="src/components/ittbus/IttBusOperationsScreen.tsx"
      className="itt-ops bg-[var(--theme-bg)] text-[var(--theme-text)] h-full overflow-y-auto p-2 flex flex-col gap-2 text-xs"
    >
      {/* ============ DISPATCH ============ */}
      <section className="shrink-0 border border-[var(--theme-border)] rounded-lg bg-[var(--theme-card)] px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <h2 className="flex items-center gap-1.5 text-sm font-bold tracking-wide">
            <Bus className="w-4 h-4 text-blue-600" />
            ITT BUS OPERATIONS — DISPATCH
          </h2>
          <p className="text-[11px] text-[var(--theme-text-secondary)]">
            Every release generates a unique Trip ID; reusing a bus number never overwrites previous trips.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 min-w-[120px] flex-1">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Bus Number</span>
            <input value={busNumber} onChange={(e) => setBusNumber(e.target.value)} className={inputCls} />
          </label>
          <label className="flex flex-col gap-1 min-w-[110px] flex-1">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">From</span>
            <select value={fromArea} onChange={(e) => handleFromAreaChange(e.target.value)} className={inputCls}>
              <option value="A">Alpha</option>
              <option value="C">Charlie</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 min-w-[110px] flex-1">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">To</span>
            <select value={toArea} onChange={(e) => setToArea(e.target.value)} className={inputCls}>
              <option value="A">Alpha</option>
              <option value="C">Charlie</option>
            </select>
          </label>
          <div className="flex flex-col gap-1 min-w-[180px] flex-[1.4]">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Flight (I/B · O/B)</span>
            <div className="flex gap-1">
              <input value={inboundFlight} onChange={(e) => setInboundFlight(e.target.value)} placeholder="Inbound" className={inputCls} />
              <input value={outboundFlight} onChange={(e) => setOutboundFlight(e.target.value)} placeholder="Outbound" className={inputCls} />
            </div>
          </div>
          <div className="flex flex-col gap-1 min-w-[170px] flex-[1.3]">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Dest / Gate</span>
            <div className="flex gap-1">
              <input value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Dest" className={inputCls} />
              <input value={gate} onChange={(e) => setGate(e.target.value)} placeholder="Gate" className={inputCls} />
            </div>
          </div>
          <label className="flex flex-col gap-1 min-w-[90px] flex-1">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">PAX Count</span>
            <input type="number" value={passengerCount} onChange={(e) => setPassengerCount(e.target.value)} className={inputCls} />
          </label>
          <button
            onClick={() => handleRelease()}
            disabled={releasing}
            className="h-[30px] px-4 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            Release Bus
          </button>
        </div>

        {(pendingActive || releaseMsg) && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
            {pendingActive && (
              <div className="flex-1 min-w-[240px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded px-2 py-1">
                Bus {pendingActive.busNumber} already has an active movement. Trip {pendingActive.tripId}, route{' '}
                {pendingActive.route}, released {gstHmFromIso(pendingActive.releaseTimestamp)}.
                <button onClick={confirmForceRelease} className="ml-2 underline font-semibold">Confirm override release</button>
                <button onClick={() => setPendingActive(null)} className="ml-2 underline">Cancel</button>
              </div>
            )}
            {releaseMsg && <span className="text-[var(--theme-text-secondary)]">{releaseMsg}</span>}
          </div>
        )}
      </section>

      {/* ============ SEARCH + LIVE BOARD + SELECTED TRIP ============ */}
      <section className="shrink-0 grid grid-cols-1 xl:grid-cols-[minmax(0,2.1fr)_minmax(280px,1fr)] gap-2">
        {/* Live movement board */}
        <div className="border border-[var(--theme-border)] rounded-lg bg-[var(--theme-card)] p-2.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--theme-text-secondary)]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search bus number, Trip ID, flight, destination, gate, or staff..."
                className="w-full border border-[var(--theme-border)] rounded-md pl-8 pr-2 py-1.5 text-xs bg-[var(--theme-bg)] text-[var(--theme-text)] focus:outline-none focus:border-blue-500"
              />
            </div>
            <label className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md border border-[var(--theme-border)] text-[11px] font-medium cursor-pointer whitespace-nowrap">
              <input type="checkbox" checked={searchAll} onChange={(e) => setSearchAll(e.target.checked)} className="accent-blue-600 w-3.5 h-3.5" />
              Search All Movements
            </label>
            <button onClick={resetSearch} className="px-2.5 py-1.5 rounded-md border border-[var(--theme-border)] text-[11px] font-medium hover:bg-[var(--theme-hover)] whitespace-nowrap">
              Reset Search
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {BOARD_FILTERS.map((f) => {
                const active = filter === f.id;
                return (
                  <button
                    key={f.id}
                    onClick={() => setFilter(f.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium border whitespace-nowrap ${
                      active
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'border-[var(--theme-border)] hover:bg-[var(--theme-hover)]'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
            <span className="text-[11px] text-[var(--theme-text-secondary)]">{boardTrips.length} matching trips</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-xs">
              <thead>
                <tr className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)] border-y border-[var(--theme-border)] bg-[var(--theme-bg)]">
                  <th className="px-2 py-1.5 text-left font-semibold">Trip ID</th>
                  <th className="px-2 py-1.5 text-left font-semibold">Bus</th>
                  <th className="px-2 py-1.5 text-left font-semibold">Route</th>
                  <th className="px-2 py-1.5 text-left font-semibold">Flights &amp; Gate</th>
                  <th className="px-2 py-1.5 text-left font-semibold">Released</th>
                  <th className="px-2 py-1.5 text-left font-semibold">Status</th>
                  <th className="px-2 py-1.5 text-left font-semibold">Action</th>
                </tr>
              </thead>
              <tbody>
                {boardTrips.map((t) => {
                  const isSelected = selectedTrip?.tripId === t.tripId;
                  return (
                    <tr
                      key={t.tripId}
                      onClick={() => setSelectedTripId(t.tripId)}
                      className={`border-b border-[var(--theme-border)]/60 cursor-pointer ${
                        isSelected ? 'bg-blue-500/10' : 'hover:bg-[var(--theme-hover)]'
                      }`}
                    >
                      <td className="px-2 py-1.5 font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">{t.tripId}</td>
                      <td className="px-2 py-1.5">{t.busNumber}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">
                        {routeLabel(t.fromArea)} → {routeLabel(t.toArea)}
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap">
                        {t.inboundFlight}/{t.outboundFlight} · {t.destination} ({t.gate})
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{gstHmFromIso(t.releaseTimestamp)}</td>
                      <td className="px-2 py-1.5"><StatusChip status={t.status} /></td>
                      <td className="px-2 py-1.5">
                        {t.status === 'In Transit' ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setArriveTarget(t);
                            }}
                            className="px-2.5 py-1 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold whitespace-nowrap"
                          >
                            Mark Arrived
                          </button>
                        ) : (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedTripId(t.tripId);
                            }}
                            className="px-2.5 py-1 rounded-md border border-[var(--theme-border)] text-[11px] hover:bg-[var(--theme-hover)]"
                          >
                            View
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {boardTrips.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-2 py-4 text-center text-[var(--theme-text-secondary)]">No matching trips</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Selected trip detail panel */}
        <div className="border border-[var(--theme-border)] rounded-lg bg-[var(--theme-card)] p-3 min-w-0 flex flex-col">
          {selectedTrip ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-blue-600 dark:text-blue-400">{selectedTrip.tripId}</span>
                <StatusChip status={selectedTrip.status} />
              </div>
              <div className="mt-1 font-bold text-[13px]">
                Bus {selectedTrip.busNumber} · {selectedRoute}
              </div>
              <div className="h-px bg-[var(--theme-border)] my-2.5" />
              <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Inbound / Outbound</div>
                  <div className="font-semibold">{selectedTrip.inboundFlight || '-'} / {selectedTrip.outboundFlight || '-'}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Dest / Gate</div>
                  <div className="font-semibold">{selectedTrip.destination || '-'} · {selectedTrip.gate || '-'}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Released</div>
                  <div className="font-semibold">{gstHmFromIso(selectedTrip.releaseTimestamp)} GST</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Arrival</div>
                  <div className="font-semibold">
                    {selectedTrip.status === 'Arrived' && selectedTrip.arrivalTimestamp
                      ? gstHmFromIso(selectedTrip.arrivalTimestamp)
                      : 'Pending'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Passengers</div>
                  <div className="font-semibold">{selectedTrip.passengerCount} Pax</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Released By</div>
                  <div className="font-semibold">{selectedTrip.releasedBy || '-'}</div>
                </div>
              </div>
              {selectedTrip.status === 'In Transit' && (
                <button
                  onClick={() => setArriveTarget(selectedTrip)}
                  className="mt-3 w-full py-2 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
                >
                  Confirm Arrival for Selected Trip
                </button>
              )}
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-center text-[11px] text-[var(--theme-text-secondary)] py-6">
              Select a trip to view details.
            </div>
          )}
        </div>
      </section>

      {/* ============ MOVEMENT HISTORY ============ */}
      <section className="shrink-0 border border-[var(--theme-border)] rounded-lg bg-[var(--theme-card)] p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide">
            <History className="w-3.5 h-3.5 text-[var(--theme-text-secondary)]" />
            Movement History (Completed Trips)
          </h3>
          <p className="text-[11px] text-[var(--theme-text-secondary)]">
            All completed trips remain permanently saved &amp; searchable
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-xs">
            <thead>
              <tr className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)] border-y border-[var(--theme-border)] bg-[var(--theme-bg)]">
                <th className="px-2 py-1.5 text-left font-semibold">Trip ID</th>
                <th className="px-2 py-1.5 text-left font-semibold">Bus</th>
                <th className="px-2 py-1.5 text-left font-semibold">Route</th>
                <th className="px-2 py-1.5 text-left font-semibold">Release Time</th>
                <th className="px-2 py-1.5 text-left font-semibold">Arrival Time</th>
                <th className="px-2 py-1.5 text-left font-semibold">Duration</th>
                <th className="px-2 py-1.5 text-left font-semibold">Responsible Staff</th>
              </tr>
            </thead>
            <tbody>
              {historyTrips.slice(0, historyLimit).map((t) => (
                <tr
                  key={t.tripId}
                  onClick={() => setSelectedTripId(t.tripId)}
                  className={`border-b border-[var(--theme-border)]/60 cursor-pointer ${
                    selectedTrip?.tripId === t.tripId ? 'bg-blue-500/10' : 'hover:bg-[var(--theme-hover)]'
                  }`}
                >
                  <td className="px-2 py-1.5 font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">{t.tripId}</td>
                  <td className="px-2 py-1.5">{t.busNumber}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap">
                    {routeLabel(t.fromArea)} → {routeLabel(t.toArea)}
                  </td>
                  <td className="px-2 py-1.5 whitespace-nowrap">{gstHmFromIso(t.releaseTimestamp)}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap">{t.arrivalTimestamp ? gstHmFromIso(t.arrivalTimestamp) : '-'}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap">
                    {formatDuration(journeyDurationMinutes(t.releaseTimestamp, t.arrivalTimestamp))}
                  </td>
                  <td className="px-2 py-1.5 whitespace-nowrap">{t.receivedBy || t.releasedBy || '-'}</td>
                </tr>
              ))}
              {historyTrips.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-2 py-4 text-center text-[var(--theme-text-secondary)]">No completed trips</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {historyTrips.length > historyLimit && (
          <button
            onClick={() => setHistoryLimit((l) => l + 50)}
            className="mt-2 px-2.5 py-1 rounded-md border border-[var(--theme-border)] text-[11px] hover:bg-[var(--theme-hover)]"
          >
            Load more
          </button>
        )}
      </section>

      {/* ============ ARRIVAL CONFIRMATION DIALOG ============ */}
      {arriveTarget && (
        <div
          className="fixed inset-0 bg-black/40 flex items-center justify-center z-[1000] p-4"
          onClick={() => setArriveTarget(null)}
        >
          <div
            className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg p-4 w-full max-w-[400px] text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="flex items-center gap-1.5 font-bold text-sm mb-2">
              <Clock className="w-4 h-4 text-teal-600" />
              Confirm Bus Arrival
            </h4>
            <div className="space-y-1">
              <div>Trip ID: {arriveTarget.tripId}</div>
              <div>Bus Number: {arriveTarget.busNumber}</div>
              <div>Route: {routeLabel(arriveTarget.fromArea)} → {routeLabel(arriveTarget.toArea)}</div>
              <div>Released: {gstHmFromIso(arriveTarget.releaseTimestamp)}</div>
              <div>Receiving area: {routeLabel(arriveTarget.toArea)}</div>
              <div>Current elapsed: {formatDuration(journeyDurationMinutes(arriveTarget.releaseTimestamp, new Date().toISOString()))}</div>
            </div>
            <div className="mt-3 flex gap-2">
              <button
                onClick={confirmArrive}
                disabled={arriving}
                className="px-3 py-1.5 rounded-md bg-teal-700 hover:bg-teal-800 text-white font-semibold disabled:opacity-50"
              >
                Confirm Arrival
              </button>
              <button
                onClick={() => setArriveTarget(null)}
                disabled={arriving}
                className="px-3 py-1.5 rounded-md border border-[var(--theme-border)] hover:bg-[var(--theme-hover)]"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
