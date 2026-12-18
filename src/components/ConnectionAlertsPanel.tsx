import React, { useMemo, useState } from 'react';
import { ConnectionAlertRecord, DxbRawFlight, ShiftType } from '../types/flight';
import { resolveArrivalMapping, resolveDepartureMapping } from '../utils/standGateMapping';
import { useStandGateStore } from '../utils/standGateStore';
import { cleanGateOrStand, formatFlightNumber, getFlightAfterShiftStatus } from '../utils/flightUtils';
import { normalizeFlightNumber } from '../services/eccOperationsService';
import { EmptyOrUnavailable } from './EmptyOrUnavailable';
import { AlertTriangle, ChevronDown, CheckCircle, PlaneTakeoff, PlaneLanding, MapPin } from 'lucide-react';
import { MobileFontScaleControl } from './MobileFontScaleControl';
import { useMobileFontScale } from '../utils/useMobileFontScale';
import { useDXBTheme } from '../utils/themeSystem';

interface ConnectionAlertsPanelProps {
  alerts: ConnectionAlertRecord[];
  feedUnavailable?: boolean;
  onRetry?: () => void;
  onQuickMap?: (stand?: string, gate?: string, direction?: 'Arrival' | 'Departure', flightNumber?: string) => void;
  afterShiftFlights?: DxbRawFlight[];
  shiftFilter?: ShiftType;
}

const ConnectionAlertsPanelComponent: React.FC<ConnectionAlertsPanelProps> = ({
  alerts,
  feedUnavailable,
  onRetry,
  onQuickMap,
  afterShiftFlights = [],
  shiftFilter = 'CURRENT',
}) => {
  const afterShiftByFlight = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of afterShiftFlights) {
      const status = getFlightAfterShiftStatus(f, shiftFilter);
      if (status.isAfterShift) {
        map.set(normalizeFlightNumber(f.flightNumber), status.boundaryClock);
      }
    }
    return map;
  }, [afterShiftFlights, shiftFilter]);

  const [displayCount, setDisplayCount] = useState<number>(50);
  const [filterSeverity, setFilterSeverity] = useState<'all' | 'critical' | 'warning' | 'info'>('all');
  const [directionFilter, setDirectionFilter] = useState<'ALL' | 'Departure' | 'Arrival'>('ALL');
  const [fontScale] = useMobileFontScale();
  useDXBTheme();

  // Reactively subscribe to Control Settings store so any custom mapping or remote stand edit updates instantly
  const store = useStandGateStore();

  if (feedUnavailable) {
    return <EmptyOrUnavailable mode="unavailable" onRetry={onRetry} />;
  }

  if (alerts.length === 0) {
    return (
      <div className="flight-card-container p-8 text-center flex flex-col items-center justify-center rounded-xl border shadow-lg bg-[var(--theme-card)] border-[var(--theme-border)] text-[var(--theme-text)]">
        <CheckCircle className="w-10 h-10 text-emerald-500 mb-3" />
        <h3 className="text-base font-bold tracking-tight text-[var(--theme-text)]">Nominal Transfer Operations</h3>
        <p className="text-xs max-w-sm mt-1 text-[var(--theme-text-secondary)]">
          No live connection disruptions, delays, or gate alerts detected for current active flights.
        </p>
      </div>
    );
  }

  const outboundCount = alerts.filter((a) => a.direction === 'Departure').length;
  const inboundCount = alerts.filter((a) => a.direction === 'Arrival').length;

  // Filter alerts by severity & direction
  const filteredAlerts = alerts.filter((a) => {
    if (directionFilter !== 'ALL' && a.direction !== directionFilter) {
      return false;
    }
    if (filterSeverity !== 'all' && a.severity !== filterSeverity) {
      return false;
    }
    return true;
  });

  const visibleAlerts = filteredAlerts.slice(0, displayCount);

  const getAlertBadge = (alert: ConnectionAlertRecord) => {
    switch (alert.severity) {
      case 'critical':
        return (
          <span className="font-semibold text-rose-600 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" aria-hidden="true" />
            {alert.alertType}
          </span>
        );
      case 'warning':
        return (
          <span className="font-semibold text-amber-600 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" aria-hidden="true" />
            {alert.alertType}
          </span>
        );
      case 'info':
      default:
        return (
          <span className="font-medium text-blue-600 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" aria-hidden="true" />
            {alert.alertType}
          </span>
        );
    }
  };

  /**
   * Helper to resolve BOTH Stand and Gate dynamically from Control Settings mappings
   * even if the raw feed only had one or neither!
   */
  const resolveAlertLocation = (alert: ConnectionAlertRecord) => {
    let stand = alert.parkingStand?.trim();
    let gate = alert.gateNumber?.trim();

    if (!gate) {
      if (alert.mappedGate) {
        gate = alert.mappedGate;
      } else if (stand) {
        if (alert.direction === 'Arrival') {
          const mapping = resolveArrivalMapping(stand, undefined);
          gate = mapping.mappedGate || mapping.gate;
        } else {
          const mapping = resolveDepartureMapping(undefined, stand);
          gate = mapping.mappedGate || mapping.gate;
        }
      }
    }

    if (!stand) {
      if (alert.mappedStand) {
        stand = alert.mappedStand;
      } else if (gate) {
        if (alert.direction === 'Arrival') {
          const mapping = resolveArrivalMapping(undefined, gate);
          stand = mapping.mappedStand || mapping.stand;
        } else {
          const mapping = resolveDepartureMapping(gate, undefined);
          stand = mapping.mappedStand || mapping.stand;
        }
      }
    }

    const isRemote = alert.isRemote || gate === 'Remote' || stand === 'Remote';

    return { stand, gate, isRemote };
  };

  return (
    <div
      data-design-id="connection-alerts-panel"
      data-design-name="Connection Widget"
      data-design-type="Panel"
      data-design-path="DXB OPS → Connections Module → Connection Widget"
      className="flight-card-container bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)] shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out overflow-hidden flex flex-col h-full w-full max-w-full min-w-0"
    >
      {/* Panel Header */}
      <div className="px-3 py-2.5 sm:px-6 sm:py-3.5 border-b border-[var(--theme-border)] bg-[var(--theme-header-bg)] flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-md bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-500">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-bold tracking-tight font-sans text-[var(--theme-text)]">
                  Connection Alerts Panel
                </h2>
                <MobileFontScaleControl />
              </div>
              <div className="text-[11px] font-mono text-[var(--theme-text-secondary)]">
                Live Hub Transfer & Disruption Feed · {alerts.length} total alerts · {store.arrivalMappings.length} Control Settings mappings active
              </div>
            </div>
          </div>

          {/* Direction Filter */}
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg border w-full sm:w-auto self-start sm:self-auto bg-[var(--theme-toolbar)] border-[var(--theme-border)]">
            <button
              onClick={() => setDirectionFilter('ALL')}
              className={`px-2 sm:px-2.5 py-1 text-xs font-semibold rounded transition-colors ${
                directionFilter === 'ALL'
                  ? 'bg-amber-500 text-[var(--theme-on-warning)] font-bold shadow-sm'
                  : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
              }`}
            >
              All <span className="hidden sm:inline">Alerts </span>({alerts.length})
            </button>
            <button
              onClick={() => setDirectionFilter('Departure')}
              className={`px-2 sm:px-2.5 py-1 text-xs font-semibold rounded transition-colors flex items-center gap-1.5 ${
                directionFilter === 'Departure'
                  ? 'bg-blue-600 text-[var(--theme-on-accent)] font-bold shadow-sm'
                  : 'text-[var(--theme-text-secondary)] hover:text-blue-500 hover:bg-[var(--theme-hover)]'
              }`}
            >
              <PlaneTakeoff className={`w-3 h-3 ${directionFilter === 'Departure' ? 'text-[var(--theme-on-accent)]' : 'text-sky-500'}`} />
              <span>Outbound<span className="hidden sm:inline"> / Departures</span> ({outboundCount})</span>
            </button>
            <button
              onClick={() => setDirectionFilter('Arrival')}
              className={`px-2 sm:px-2.5 py-1 text-xs font-semibold rounded transition-colors flex items-center gap-1.5 ${
                directionFilter === 'Arrival'
                  ? 'bg-emerald-600 text-[var(--theme-on-accent)] font-bold shadow-sm'
                  : 'text-[var(--theme-text-secondary)] hover:text-emerald-500 hover:bg-[var(--theme-hover)]'
              }`}
            >
              <PlaneLanding className={`w-3 h-3 ${directionFilter === 'Arrival' ? 'text-[var(--theme-on-accent)]' : 'text-emerald-500'}`} />
              <span>Inbound<span className="hidden sm:inline"> / Arrivals</span> ({inboundCount})</span>
            </button>
          </div>
        </div>

        {/* Severity filter & Count summary */}
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1">
            <span className="text-[10px] uppercase font-mono mr-1 text-[var(--theme-text-secondary)]">Severity:</span>
            <button
              onClick={() => setFilterSeverity('all')}
              className={`px-2 py-0.5 text-xs font-semibold rounded transition-colors ${
                filterSeverity === 'all'
                  ? 'bg-[var(--theme-selected)] text-[var(--theme-text)] font-bold'
                  : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
              }`}
            >
              All
            </button>
            <button
              onClick={() => setFilterSeverity('critical')}
              className={`px-2 py-0.5 text-xs font-semibold rounded transition-colors ${
                filterSeverity === 'critical'
                  ? 'bg-rose-500/20 text-rose-500 border border-rose-500/40 font-bold'
                  : 'text-[var(--theme-text-secondary)] hover:text-rose-500'
              }`}
            >
              Critical
            </button>
            <button
              onClick={() => setFilterSeverity('warning')}
              className={`px-2 py-0.5 text-xs font-semibold rounded transition-colors ${
                filterSeverity === 'warning'
                  ? 'bg-amber-500/20 text-amber-500 border border-amber-500/40 font-bold'
                  : 'text-[var(--theme-text-secondary)] hover:text-amber-500'
              }`}
            >
              Warning
            </button>
          </div>

          <span className="text-xs font-mono text-[var(--theme-text-secondary)]">
            Showing {visibleAlerts.length} of {filteredAlerts.length}
          </span>
        </div>
      </div>

      {/* DESKTOP / TABLET Table View */}
      <div className="hidden sm:block overflow-x-auto flex-1 scrollbar-thin">
        <table
          data-design-id="connection-alerts-table"
          data-design-name="Connection Alerts Table"
          data-design-type="Table"
          data-design-path="DXB OPS → Connections Module → Connection Widget → Connection Alerts Table"
          className="w-full text-left border-collapse min-w-[620px]"
        >
          <thead>
            <tr className="border-b text-[11px] uppercase tracking-wider font-semibold font-mono border-[var(--theme-border)] bg-[var(--theme-toolbar)] text-[var(--theme-text-secondary)]">
              <th className="py-2.5 px-2 sm:px-4">Flight</th>
              <th className="py-2.5 px-2 sm:px-4">Alert Type</th>
              <th className="py-2.5 px-2 sm:px-4">Stand &amp; Gate</th>
              <th className="py-2.5 px-2 sm:px-4">Impact / Detail</th>
              <th className="hidden lg:table-cell py-2.5 px-2 sm:px-4">Scheduled (GST)</th>
            </tr>
          </thead>
          <tbody className="divide-y text-xs font-sans divide-[var(--theme-border)] text-[var(--theme-text)]">
            {visibleAlerts.map((alert) => {
              const { stand, gate, isRemote } = resolveAlertLocation(alert);

              return (
                <tr key={alert.id} className="hover:bg-[var(--theme-hover)] transition-colors">
                  <td className="py-2.5 px-2 sm:px-4 font-mono font-bold text-[var(--theme-text)] whitespace-nowrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span>{formatFlightNumber(alert.flightNumber)}</span>
                      <span className="text-[10px] text-[var(--theme-text-secondary)] font-normal">({alert.airline})</span>
                      {afterShiftByFlight.get(normalizeFlightNumber(alert.flightNumber)) && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border border-amber-500/40 bg-amber-500/15 text-amber-500 whitespace-nowrap">
                          {alert.direction === 'Departure' ? 'Departs' : 'Arrives'} after{' '}
                          {afterShiftByFlight.get(normalizeFlightNumber(alert.flightNumber))}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 px-2 sm:px-4 whitespace-nowrap">
                    {getAlertBadge(alert)}
                  </td>
                  <td className="py-2.5 px-2 sm:px-4 font-mono whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      {stand && (
                        <span className="px-2 py-0.5 rounded bg-[var(--theme-badge-bg)] text-amber-500 font-bold border border-[var(--theme-border)]">
                          {stand === 'Remote' ? 'Remote Stand' : `Stand ${cleanGateOrStand(stand)}`}
                        </span>
                      )}
                      {gate ? (
                        <span className={`px-2 py-0.5 rounded font-bold border ${
                          gate === 'Remote' || isRemote
                            ? 'bg-amber-500/10 text-amber-500 border-amber-500/40'
                            : 'bg-sky-500/15 text-sky-500 border-sky-500/30'
                        }`}>
                          {gate === 'Remote' ? 'Remote Gate' : `Gate ${cleanGateOrStand(gate)}`}
                        </span>
                      ) : (
                        <span className="text-[var(--theme-text-secondary)] text-[11px] italic">Gate Pending</span>
                      )}

                      {onQuickMap && (stand || gate) && (
                        <button
                          onClick={() => onQuickMap(stand, gate, alert.direction, alert.flightNumber)}
                          title="View Stand/Gate on Apron Map"
                          className="p-1 rounded hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] hover:text-amber-500 transition-colors"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 px-2 sm:px-4 text-[var(--theme-text-secondary)]">
                    {alert.detail}
                  </td>
                  <td className="hidden lg:table-cell py-2.5 px-2 sm:px-4 font-mono text-[var(--theme-text-secondary)] whitespace-nowrap">
                    {alert.time}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* MOBILE Card View */}
      <div className="block sm:hidden p-2.5 space-y-2.5 overflow-y-auto flex-1">
        {visibleAlerts.map((alert) => {
          const { stand, gate, isRemote } = resolveAlertLocation(alert);

          return (
            <div
              key={alert.id}
              className={`flight-card-container flight-card-item flight-feed-interactive rounded-xl border border-[var(--theme-border)] bg-[var(--theme-card)] shadow-lg transition-all duration-200 ease-in-out hover:scale-105 ${
                fontScale === 'sm'
                  ? 'p-2.5 space-y-1.5'
                  : fontScale === 'lg'
                  ? 'p-4 space-y-3'
                  : 'p-3.5 space-y-2'
              } hover:bg-[var(--theme-hover)]`}
            >
              <div className="flex items-center justify-between">
                <div className={`font-mono text-[var(--theme-text)] bg-[var(--theme-card-secondary)] rounded border border-[var(--theme-border)] flex items-center gap-1.5 font-bold ${
                  fontScale === 'sm'
                    ? 'text-xs px-1.5 py-0.5'
                    : fontScale === 'lg'
                    ? 'text-base font-black px-2.5 py-1'
                    : 'text-sm px-2 py-0.5'
                }`}>
                  <span>{formatFlightNumber(alert.flightNumber)}</span>
                  <span className={`font-normal text-[var(--theme-text-secondary)] ${
                    fontScale === 'sm' ? 'text-[9px]' : fontScale === 'lg' ? 'text-xs' : 'text-[10px]'
                  }`}>({alert.airline})</span>
                </div>
                <div>{getAlertBadge(alert)}</div>
              </div>
              {afterShiftByFlight.get(normalizeFlightNumber(alert.flightNumber)) && (
                <div className="inline-flex px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border border-amber-500/40 bg-amber-500/15 text-amber-500">
                  {alert.direction === 'Departure' ? 'Departs' : 'Arrives'} after{' '}
                  {afterShiftByFlight.get(normalizeFlightNumber(alert.flightNumber))}
                </div>
              )}
              <div className={`text-[var(--theme-text-secondary)] ${
                fontScale === 'sm' ? 'text-[11px]' : fontScale === 'lg' ? 'text-sm font-medium' : 'text-xs'
              }`}>{alert.detail}</div>
              <div className={`flex items-center justify-between font-mono text-[var(--theme-text-secondary)] bg-[var(--theme-card-secondary)] rounded border border-[var(--theme-border)] ${
                fontScale === 'sm' ? 'p-1.5 text-[10px]' : fontScale === 'lg' ? 'p-2.5 text-xs' : 'p-2 text-[11px]'
              }`}>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {stand && (
                    <span className="text-amber-500 font-bold">
                      {stand === 'Remote'
                        ? 'Remote Stand'
                        : fontScale === 'sm'
                        ? cleanGateOrStand(stand)
                        : `Stand ${cleanGateOrStand(stand)}`}
                    </span>
                  )}
                  {stand && gate && <span className="text-[var(--theme-text-secondary)]">·</span>}
                  {gate ? (
                    <span className={gate === 'Remote' || isRemote ? 'text-amber-500 font-semibold' : 'text-sky-500 font-bold'}>
                      {gate === 'Remote'
                        ? 'Remote Gate'
                        : fontScale === 'sm'
                        ? cleanGateOrStand(gate)
                        : `Gate ${cleanGateOrStand(gate)}`}
                    </span>
                  ) : (
                    <span className="text-[var(--theme-text-secondary)] italic">Gate Pending</span>
                  )}
                </div>
                <div className="shrink-0">{alert.time}</div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer Load More */}
      {visibleAlerts.length < filteredAlerts.length && (
        <div className="p-3 border-t border-[var(--theme-border)] bg-[var(--theme-toolbar)] flex items-center justify-center">
          <button
            onClick={() => setDisplayCount((prev) => prev + 50)}
            className="flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] rounded-lg transition-colors border border-[var(--theme-border)]"
          >
            <ChevronDown className="w-3.5 h-3.5" />
            Show More Alerts ({filteredAlerts.length - visibleAlerts.length} remaining)
          </button>
        </div>
      )}
    </div>
  );
};

export const ConnectionAlertsPanel = React.memo(ConnectionAlertsPanelComponent);
