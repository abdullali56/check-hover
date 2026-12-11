/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useCallback } from 'react';
import { DxbRawFlight } from '../../types/flight';
import {
  getLastTerminalDiagnostics,
  resolveFlightAirportAndTerminal,
  filterByTerminal,
  CanonicalTerminal,
  DxbTerminalDiagnostics,
} from '../../utils/flightUtils';
import { getGlobalLiveFlights } from '../../utils/liveFlightsStore';
import {
  Building2,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  Search,
  Filter,
  Copy,
  Download,
  Radio,
  Zap,
} from 'lucide-react';

interface TerminalFilterDebugViewProps {
  flightsOverride?: DxbRawFlight[];
  onClose?: () => void;
  activeTerminalFilter?: string;
  onSelectTerminalFilter?: (terminal: string) => void;
}

export interface FilterTestResultItem {
  terminalKey: CanonicalTerminal;
  label: string;
  expectedCount: number;
  returnedCount: number;
  bleedCount: number;
  status: 'PASS' | 'FAIL';
  reason: string;
}

export const TerminalFilterDebugView: React.FC<TerminalFilterDebugViewProps> = ({
  flightsOverride,
  onClose,
  activeTerminalFilter = 'ALL',
  onSelectTerminalFilter,
}) => {
  const [scanQuery, setScanQuery] = useState('');
  const [auditStatusFilter, setAuditStatusFilter] = useState<'ALL' | 'WARNING' | 'ERROR' | 'OK'>('ALL');
  const [testResults, setTestResults] = useState<FilterTestResultItem[] | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [selectedTerminalTab, setSelectedTerminalTab] = useState<CanonicalTerminal>(
    (activeTerminalFilter as CanonicalTerminal) || 'ALL'
  );

  const allFlights = useMemo(() => {
    return flightsOverride && flightsOverride.length > 0
      ? flightsOverride
      : getGlobalLiveFlights();
  }, [flightsOverride]);

  const showStatus = (msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => {
      setStatusMessage((prev) => (prev === msg ? null : prev));
    }, 4000);
  };

  // Full dataset scan and classification
  const auditedRecords = useMemo(() => {
    return allFlights.map((f) => {
      const { airport, terminal } = resolveFlightAirportAndTerminal(f);
      const isArr = f.arrivalDepartureFlag === 'A' || f.aviation === 'arrival';
      const flightNum = f.flightNumber || f.aodbUniqueField || 'Unknown';
      const rawTerm = f.aircraftTerminal ? String(f.aircraftTerminal).trim() : '';

      let status: 'OK' | 'WARNING' | 'ERROR' = 'OK';
      const issues: string[] = [];

      if (!terminal) {
        status = 'WARNING';
        issues.push(`Flight ${flightNum} has no terminal assignment.`);
      }

      // Check for Airport / Terminal mismatch (e.g. DWC flight assigned DXB T1 or vice-versa)
      if (airport === 'DWC' && terminal !== 'DWC') {
        status = 'ERROR';
        issues.push(`Airport Mismatch: DWC flight assigned DXB Terminal ${terminal}.`);
      } else if (airport === 'DXB' && terminal === 'DWC') {
        status = 'ERROR';
        issues.push(`Airport Mismatch: DXB flight assigned DWC terminal.`);
      }

      if (rawTerm && rawTerm !== '1' && rawTerm !== '2' && rawTerm !== '3' && rawTerm !== 'DWC' && !rawTerm.startsWith('T')) {
        if (status !== 'ERROR') status = 'WARNING';
        issues.push(`Non-canonical raw terminal string: "${rawTerm}".`);
      }

      return {
        flight: f,
        flightNum,
        airport,
        terminal: terminal || 'Missing',
        gateOrStand: f.gateNumber || f.aircraftParkingPosition || '—',
        direction: isArr ? 'Arrival' : 'Departure',
        scheduledTime: isArr ? (f.scheduledOnblockTime || '—') : (f.scheduledoffblockTime || '—'),
        status,
        issues,
      };
    });
  }, [allFlights]);

  // Aggregate distribution breakdown
  const breakdown = useMemo(() => {
    let t1Count = 0, t2Count = 0, t3Count = 0, dwcCount = 0, missingCount = 0;
    let t1Arrivals = 0, t1Departures = 0;
    let t2Arrivals = 0, t2Departures = 0;
    let t3Arrivals = 0, t3Departures = 0;
    let dwcArrivals = 0, dwcDepartures = 0;

    auditedRecords.forEach((item) => {
      const isArr = item.direction === 'Arrival';
      if (item.airport === 'DWC' || item.terminal === 'DWC') {
        dwcCount++;
        if (isArr) dwcArrivals++; else dwcDepartures++;
      } else if (item.terminal === '1') {
        t1Count++;
        if (isArr) t1Arrivals++; else t1Departures++;
      } else if (item.terminal === '2') {
        t2Count++;
        if (isArr) t2Arrivals++; else t2Departures++;
      } else if (item.terminal === '3') {
        t3Count++;
        if (isArr) t3Arrivals++; else t3Departures++;
      } else {
        missingCount++;
      }
    });

    return {
      total: allFlights.length,
      t1Count,
      t2Count,
      t3Count,
      dwcCount,
      missingCount,
      t1Arrivals,
      t1Departures,
      t2Arrivals,
      t2Departures,
      t3Arrivals,
      t3Departures,
      dwcArrivals,
      dwcDepartures,
    };
  }, [allFlights.length, auditedRecords]);

  // Evaluated filtered flights for currently selected debug terminal
  const currentFilteredFlights = useMemo(() => {
    return filterByTerminal(allFlights, selectedTerminalTab);
  }, [allFlights, selectedTerminalTab]);

  // Live filter validation logic
  const liveValidation = useMemo(() => {
    const expectedMap = {
      ALL: breakdown.total,
      '1': breakdown.t1Count,
      '2': breakdown.t2Count,
      '3': breakdown.t3Count,
      DWC: breakdown.dwcCount,
    };

    const expected = expectedMap[selectedTerminalTab];
    const visible = currentFilteredFlights.length;
    const filteredOut = Math.max(0, breakdown.total - visible);

    // Bleed check: Verify zero flights from other terminals appear in visible list
    let invalidBleedCount = 0;
    for (const f of currentFilteredFlights) {
      const { airport, terminal } = resolveFlightAirportAndTerminal(f);
      if (selectedTerminalTab === 'DWC') {
        if (airport !== 'DWC' && terminal !== 'DWC') invalidBleedCount++;
      } else if (selectedTerminalTab !== 'ALL') {
        if (airport !== 'DXB' || terminal !== selectedTerminalTab) invalidBleedCount++;
      }
    }

    const isPassed = visible === expected && invalidBleedCount === 0;

    let reason = 'Filter working correctly - 0 cross-terminal or cross-airport bleed.';
    if (visible !== expected) {
      reason = `Mismatch detected: Visible flights (${visible}) do not match expected terminal count (${expected}).`;
    } else if (invalidBleedCount > 0) {
      reason = `Cross-terminal bleed detected: ${invalidBleedCount} flights from other terminals/airports appeared.`;
    }

    return {
      selectedTerminal: selectedTerminalTab,
      expected,
      visible,
      filteredOut,
      invalidBleedCount,
      status: isPassed ? ('PASSED' as const) : ('FAILED' as const),
      reason,
    };
  }, [breakdown, currentFilteredFlights, selectedTerminalTab]);

  // Run automated 5-point live filter test
  const handleRunFilterTests = useCallback(() => {
    const tests: CanonicalTerminal[] = ['1', '2', '3', 'DWC', 'ALL'];
    const labels = {
      '1': 'DXB Terminal 1 Filter',
      '2': 'DXB Terminal 2 Filter',
      '3': 'DXB Terminal 3 Filter',
      DWC: 'DWC Airport Filter',
      ALL: 'ALL Terminals & Airports Filter',
    };

    const expectedMap = {
      ALL: breakdown.total,
      '1': breakdown.t1Count,
      '2': breakdown.t2Count,
      '3': breakdown.t3Count,
      DWC: breakdown.dwcCount,
    };

    const results: FilterTestResultItem[] = tests.map((termKey) => {
      const filtered = filterByTerminal(allFlights, termKey);
      const expectedCount = expectedMap[termKey];
      const returnedCount = filtered.length;

      let bleed = 0;
      for (const f of filtered) {
        const { airport, terminal } = resolveFlightAirportAndTerminal(f);
        if (termKey === 'DWC') {
          if (airport !== 'DWC' && terminal !== 'DWC') bleed++;
        } else if (termKey !== 'ALL') {
          if (airport !== 'DXB' || terminal !== termKey) bleed++;
        }
      }

      const pass = returnedCount === expectedCount && bleed === 0;
      return {
        terminalKey: termKey,
        label: labels[termKey],
        expectedCount,
        returnedCount,
        bleedCount: bleed,
        status: pass ? 'PASS' : 'FAIL',
        reason: pass
          ? 'Passed with 0 cross-terminal bleed'
          : bleed > 0
          ? `Bleed error: ${bleed} invalid flights returned`
          : `Count mismatch: expected ${expectedCount}, got ${returnedCount}`,
      };
    });

    setTestResults(results);
    const overallPass = results.every((r) => r.status === 'PASS');
    showStatus(overallPass ? '✓ Automated Filter Test Suite Passed (5/5 tests PASS).' : '⚠ Automated Filter Test Suite detected failures.');
  }, [allFlights, breakdown, showStatus]);

  // Copy diagnostics report to clipboard
  const handleCopyDiagnostics = () => {
    const reportText = `====================================================
DXB / DWC TERMINAL FILTER DIAGNOSTICS REPORT
====================================================
Evaluated At: ${new Date().toISOString()}
Total Flights: ${breakdown.total}

TERMINAL DISTRIBUTION:
- DXB Terminal 1: ${breakdown.t1Count} (Arr: ${breakdown.t1Arrivals}, Dep: ${breakdown.t1Departures})
- DXB Terminal 2: ${breakdown.t2Count} (Arr: ${breakdown.t2Arrivals}, Dep: ${breakdown.t2Departures})
- DXB Terminal 3: ${breakdown.t3Count} (Arr: ${breakdown.t3Arrivals}, Dep: ${breakdown.t3Departures})
- DWC Airport:    ${breakdown.dwcCount} (Arr: ${breakdown.dwcArrivals}, Dep: ${breakdown.dwcDepartures})
- Missing Terminal Assignment: ${breakdown.missingCount}

CURRENT ACTIVE FILTER: ${liveValidation.selectedTerminal}
Validation Status: ${liveValidation.status}
Reason: ${liveValidation.reason}
====================================================`;

    navigator.clipboard.writeText(reportText).then(() => {
      showStatus('✓ Diagnostics report copied to clipboard.');
    });
  };

  // Export report as downloadable file
  const handleExportReport = () => {
    const reportText = `====================================================
DXB / DWC TERMINAL FILTER DIAGNOSTICS REPORT
====================================================
Evaluated At: ${new Date().toISOString()}
Total Flights Scanned: ${breakdown.total}

TERMINAL DISTRIBUTION:
- DXB Terminal 1: ${breakdown.t1Count} (Arr: ${breakdown.t1Arrivals}, Dep: ${breakdown.t1Departures})
- DXB Terminal 2: ${breakdown.t2Count} (Arr: ${breakdown.t2Arrivals}, Dep: ${breakdown.t2Departures})
- DXB Terminal 3: ${breakdown.t3Count} (Arr: ${breakdown.t3Arrivals}, Dep: ${breakdown.t3Departures})
- DWC Airport:    ${breakdown.dwcCount} (Arr: ${breakdown.dwcArrivals}, Dep: ${breakdown.dwcDepartures})
- Missing Terminal Assignment: ${breakdown.missingCount}

CURRENT ACTIVE FILTER: ${liveValidation.selectedTerminal}
Validation Status: ${liveValidation.status}
Reason: ${liveValidation.reason}

RECORD ANOMALIES & AUDIT LOGS:
${auditedRecords
  .filter((r) => r.status !== 'OK')
  .map((r) => `[${r.status}] Flight: ${r.flightNum} | Airport: ${r.airport} | Terminal: ${r.terminal} | Issues: ${r.issues.join('; ')}`)
  .join('\n')}
====================================================`;

    const blob = new Blob([reportText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `dxb_dwc_terminal_filter_diagnostics_${Date.now()}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showStatus('✓ Exported diagnostics report file.');
  };

  // Filtered audit records table
  const filteredAuditRecords = useMemo(() => {
    return auditedRecords.filter((item) => {
      if (auditStatusFilter !== 'ALL' && item.status !== auditStatusFilter) return false;
      if (scanQuery.trim()) {
        const q = scanQuery.toLowerCase().trim();
        return (
          item.flightNum.toLowerCase().includes(q) ||
          item.airport.toLowerCase().includes(q) ||
          item.terminal.toLowerCase().includes(q) ||
          item.gateOrStand.toLowerCase().includes(q) ||
          item.issues.some((i) => i.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [auditedRecords, auditStatusFilter, scanQuery]);

  const overallVisualStatus = breakdown.missingCount > 0 ? 'AMBER' : 'GREEN';

  return (
    <div className="bg-[var(--theme-surface)] text-[var(--theme-text)] rounded-xl border border-[var(--theme-border)] p-4 sm:p-6 shadow-2xl font-mono space-y-6">
      {/* ==================================================================== */}
      {/* COCKPIT HEADER BAR                                                   */}
      {/* ==================================================================== */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-[var(--theme-border)]">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-amber-400 shrink-0">
            <Building2 className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-[var(--theme-text)] tracking-wide uppercase">
                TerminalFilterDebugView
              </h3>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-extrabold border ${
                  overallVisualStatus === 'GREEN'
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                }`}
              >
                ● {overallVisualStatus === 'GREEN' ? 'FILTER WORKING (GREEN)' : 'WARNINGS DETECTED (AMBER)'}
              </span>
            </div>
            <p className="text-[11px] text-[var(--theme-text-secondary)] font-sans mt-0.5">
              Real-time terminal & airport isolation diagnostics for DXB Terminals 1, 2, 3 and DWC Airport.
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={handleRunFilterTests}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[var(--theme-on-accent)] text-xs font-bold shadow transition-all cursor-pointer"
            title="Run automated 5-point live filter test matrix"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Test Filter Logic</span>
          </button>

          <button
            onClick={handleCopyDiagnostics}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[var(--theme-text)] text-xs font-bold transition-all cursor-pointer"
            title="Copy structured diagnostics report to clipboard"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Copy Diagnostics</span>
          </button>

          <button
            onClick={handleExportReport}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-amber-300 text-xs font-bold transition-all cursor-pointer"
            title="Export report file"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Report</span>
          </button>

          {onClose && (
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] transition-colors cursor-pointer text-xs"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Real-time Status Toast Alert */}
      {statusMessage && (
        <div className="bg-amber-500/20 border border-amber-500/40 px-4 py-2 rounded-lg text-xs font-mono text-amber-300 flex items-center justify-between animate-in fade-in">
          <span>{statusMessage}</span>
          <button onClick={() => setStatusMessage(null)} className="text-amber-400 hover:text-[var(--theme-text)] cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {/* ==================================================================== */}
      {/* DEBUG DASHBOARD (5 COUNTER CARDS)                                     */}
      {/* ==================================================================== */}
      <div>
        <div className="text-[11px] font-bold text-[var(--theme-text-secondary)] uppercase tracking-wider mb-2">
          Debug Dashboard — Total Flights Breakdown
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          <button
            onClick={() => {
              setSelectedTerminalTab('ALL');
              if (onSelectTerminalFilter) onSelectTerminalFilter('ALL');
            }}
            className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
              selectedTerminalTab === 'ALL'
                ? 'bg-amber-500/20 border-amber-400/80 ring-2 ring-amber-500/30'
                : 'bg-[var(--theme-card)]/90 border-[var(--theme-border)] hover:border-[var(--theme-border)]'
            }`}
          >
            <span className="text-[10px] text-[var(--theme-text-secondary)] block uppercase">All Flights</span>
            <span className="text-2xl font-bold text-[var(--theme-text)] mt-1 block">{breakdown.total}</span>
            <span className="text-[10px] text-[var(--theme-text-secondary)] block mt-0.5">DXB + DWC Combined</span>
          </button>

          <button
            onClick={() => {
              setSelectedTerminalTab('1');
              if (onSelectTerminalFilter) onSelectTerminalFilter('1');
            }}
            className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
              selectedTerminalTab === '1'
                ? 'bg-sky-500/20 border-sky-400/80 ring-2 ring-sky-500/30'
                : 'bg-[var(--theme-card)]/90 border-[var(--theme-border)] hover:border-[var(--theme-border)]'
            }`}
          >
            <span className="text-[10px] text-[var(--theme-text-secondary)] block uppercase">Terminal 1 Flights</span>
            <span className="text-2xl font-bold text-sky-400 mt-1 block">{breakdown.t1Count}</span>
            <span className="text-[10px] text-[var(--theme-text-secondary)] block mt-0.5">Concourse D</span>
          </button>

          <button
            onClick={() => {
              setSelectedTerminalTab('2');
              if (onSelectTerminalFilter) onSelectTerminalFilter('2');
            }}
            className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
              selectedTerminalTab === '2'
                ? 'bg-amber-500/20 border-amber-400/80 ring-2 ring-amber-500/30'
                : 'bg-[var(--theme-card)]/90 border-[var(--theme-border)] hover:border-[var(--theme-border)]'
            }`}
          >
            <span className="text-[10px] text-[var(--theme-text-secondary)] block uppercase">Terminal 2 Flights</span>
            <span className="text-2xl font-bold text-amber-300 mt-1 block">{breakdown.t2Count}</span>
            <span className="text-[10px] text-[var(--theme-text-secondary)] block mt-0.5">flydubai & Regional</span>
          </button>

          <button
            onClick={() => {
              setSelectedTerminalTab('3');
              if (onSelectTerminalFilter) onSelectTerminalFilter('3');
            }}
            className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
              selectedTerminalTab === '3'
                ? 'bg-emerald-500/20 border-emerald-400/80 ring-2 ring-emerald-500/30'
                : 'bg-[var(--theme-card)]/90 border-[var(--theme-border)] hover:border-[var(--theme-border)]'
            }`}
          >
            <span className="text-[10px] text-[var(--theme-text-secondary)] block uppercase">Terminal 3 Flights</span>
            <span className="text-2xl font-bold text-emerald-400 mt-1 block">{breakdown.t3Count}</span>
            <span className="text-[10px] text-[var(--theme-text-secondary)] block mt-0.5">Emirates Concourse A/B/C</span>
          </button>

          <button
            onClick={() => {
              setSelectedTerminalTab('DWC');
              if (onSelectTerminalFilter) onSelectTerminalFilter('DWC');
            }}
            className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
              selectedTerminalTab === 'DWC'
                ? 'bg-purple-500/20 border-purple-400/80 ring-2 ring-purple-500/30'
                : 'bg-[var(--theme-card)]/90 border-[var(--theme-border)] hover:border-[var(--theme-border)]'
            }`}
          >
            <span className="text-[10px] text-[var(--theme-text-secondary)] block uppercase">DWC Flights</span>
            <span className="text-2xl font-bold text-purple-300 mt-1 block">{breakdown.dwcCount}</span>
            <span className="text-[10px] text-purple-400/80 block mt-0.5">Al Maktoum Int Airport</span>
          </button>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* ACTIVE FILTER STATUS & VALIDATION CARD                                */}
      {/* ==================================================================== */}
      <div className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-xl p-5 shadow-lg space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-[var(--theme-border)] gap-2">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-emerald-400 animate-pulse" />
            <h4 className="font-bold text-[var(--theme-text)] text-xs uppercase tracking-wide">
              Active Terminal Filter Status & Validation
            </h4>
          </div>
          <span
            className={`px-2.5 py-1 rounded text-xs font-bold border ${
              liveValidation.status === 'PASSED'
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
            }`}
          >
            RESULT: {liveValidation.status}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="bg-[var(--theme-card)] p-3 rounded-lg border border-[var(--theme-border)]">
            <span className="text-[10px] text-[var(--theme-text-secondary)] block uppercase">Current Selected Filter</span>
            <span className="text-sm font-bold text-amber-300 mt-1 block">
              {liveValidation.selectedTerminal === '3'
                ? 'Terminal 3'
                : liveValidation.selectedTerminal === '2'
                ? 'Terminal 2'
                : liveValidation.selectedTerminal === '1'
                ? 'Terminal 1'
                : liveValidation.selectedTerminal === 'DWC'
                ? 'DWC Airport'
                : 'All Terminals & Airports'}
            </span>
          </div>

          <div className="bg-[var(--theme-card)] p-3 rounded-lg border border-[var(--theme-border)]">
            <span className="text-[10px] text-[var(--theme-text-secondary)] block uppercase">Expected Flights</span>
            <span className="text-sm font-bold text-[var(--theme-text)] mt-1 block">{liveValidation.expected}</span>
          </div>

          <div className="bg-[var(--theme-card)] p-3 rounded-lg border border-[var(--theme-border)]">
            <span className="text-[10px] text-[var(--theme-text-secondary)] block uppercase">Visible Flights</span>
            <span className="text-sm font-bold text-emerald-400 mt-1 block">{liveValidation.visible}</span>
          </div>

          <div className="bg-[var(--theme-card)] p-3 rounded-lg border border-[var(--theme-border)]">
            <span className="text-[10px] text-[var(--theme-text-secondary)] block uppercase">Filtered Out</span>
            <span className="text-sm font-bold text-rose-400 mt-1 block">{liveValidation.filteredOut}</span>
          </div>
        </div>

        <div
          className={`p-3 rounded-lg border text-xs ${
            liveValidation.status === 'PASSED'
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500'
              : 'bg-rose-500/15 border-rose-500/40 text-rose-500'
          }`}
        >
          <strong className="block font-bold mb-0.5">VALIDATION REASON / DIAGNOSIS:</strong>
          <span>{liveValidation.reason}</span>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* FLIGHT BREAKDOWN MATRIX                                              */}
      {/* ==================================================================== */}
      <div className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-xl p-5 shadow-lg space-y-3">
        <h4 className="font-bold text-[var(--theme-text)] text-xs uppercase tracking-wide pb-2 border-b border-[var(--theme-border)]">
          Flight Breakdown — Arrivals vs Departures Matrix
        </h4>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="bg-[var(--theme-card)] p-3 rounded-lg border border-[var(--theme-border)]">
            <span className="font-bold text-sky-300 block mb-1">Terminal 1 (Concourse D)</span>
            <div className="flex items-center justify-between text-[11px] text-[var(--theme-text-secondary)]">
              <span>Arrivals: <strong className="text-emerald-400">{breakdown.t1Arrivals}</strong></span>
              <span>Departures: <strong className="text-sky-400">{breakdown.t1Departures}</strong></span>
            </div>
          </div>

          <div className="bg-[var(--theme-card)] p-3 rounded-lg border border-[var(--theme-border)]">
            <span className="font-bold text-amber-300 block mb-1">Terminal 2 (flydubai)</span>
            <div className="flex items-center justify-between text-[11px] text-[var(--theme-text-secondary)]">
              <span>Arrivals: <strong className="text-emerald-400">{breakdown.t2Arrivals}</strong></span>
              <span>Departures: <strong className="text-sky-400">{breakdown.t2Departures}</strong></span>
            </div>
          </div>

          <div className="bg-[var(--theme-card)] p-3 rounded-lg border border-[var(--theme-border)]">
            <span className="font-bold text-emerald-300 block mb-1">Terminal 3 (Emirates A/B/C)</span>
            <div className="flex items-center justify-between text-[11px] text-[var(--theme-text-secondary)]">
              <span>Arrivals: <strong className="text-emerald-400">{breakdown.t3Arrivals}</strong></span>
              <span>Departures: <strong className="text-sky-400">{breakdown.t3Departures}</strong></span>
            </div>
          </div>

          <div className="bg-[var(--theme-card)] p-3 rounded-lg border border-[var(--theme-border)]">
            <span className="font-bold text-purple-300 block mb-1">DWC Airport (Al Maktoum)</span>
            <div className="flex items-center justify-between text-[11px] text-[var(--theme-text-secondary)]">
              <span>Arrivals: <strong className="text-emerald-400">{breakdown.dwcArrivals}</strong></span>
              <span>Departures: <strong className="text-sky-400">{breakdown.dwcDepartures}</strong></span>
            </div>
          </div>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* AUTOMATED TEST MATRIX RESULTS                                         */}
      {/* ==================================================================== */}
      {testResults && (
        <div className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-xl p-5 shadow-lg space-y-3 animate-in fade-in">
          <div className="flex items-center justify-between pb-2 border-b border-[var(--theme-border)]">
            <h4 className="font-bold text-[var(--theme-text)] text-xs uppercase tracking-wide flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-400" />
              <span>Automated 5-Point Filter Test Matrix Results</span>
            </h4>
            <span className="text-[10px] text-[var(--theme-text-secondary)]">Tested across T1, T2, T3, DWC, ALL</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs">
            {testResults.map((t) => (
              <div
                key={t.terminalKey}
                className={`p-3 rounded-lg border flex flex-col justify-between ${
                  t.status === 'PASS'
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500'
                    : 'bg-rose-500/15 border-rose-500/40 text-rose-500'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-[var(--theme-text)] text-[11px]">{t.label}</span>
                    <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold ${t.status === 'PASS' ? 'bg-emerald-500/30 text-emerald-300' : 'bg-rose-500/30 text-rose-300'}`}>
                      {t.status}
                    </span>
                  </div>
                  <div className="text-[10px] text-[var(--theme-text-secondary)]">Expected: {t.expectedCount} | Got: {t.returnedCount}</div>
                  <div className="text-[10px] text-[var(--theme-text-secondary)] mt-0.5">Bleed: {t.bleedCount}</div>
                </div>
                <div className="text-[9px] mt-2 text-[var(--theme-text-secondary)] truncate" title={t.reason}>
                  {t.reason}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TERMINAL DATA AUDIT TABLE                                             */}
      {/* ==================================================================== */}
      <div className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-xl p-5 shadow-lg space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between pb-3 border-b border-[var(--theme-border)] gap-3">
          <div className="flex items-center gap-2">
            <Search className="w-4 h-4 text-[var(--theme-text-secondary)] shrink-0" />
            <h4 className="font-bold text-[var(--theme-text)] text-xs uppercase tracking-wide">
              Terminal Data Audit Records
            </h4>
            <span className="px-2 py-0.5 rounded text-[10px] bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] border border-[var(--theme-border)]">
              {filteredAuditRecords.length} records
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <input
              type="text"
              value={scanQuery}
              onChange={(e) => setScanQuery(e.target.value)}
              placeholder="Filter flight number, gate, issue..."
              className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-3 py-1 text-xs text-[var(--theme-text)] placeholder:text-[var(--theme-text-secondary)] focus:outline-none focus:border-amber-500"
            />

            <select
              value={auditStatusFilter}
              onChange={(e) => setAuditStatusFilter(e.target.value as any)}
              className="bg-[var(--theme-card)] border border-[var(--theme-border)] text-[var(--theme-text-secondary)] text-xs rounded-lg px-2.5 py-1 focus:outline-none focus:border-amber-500"
            >
              <option value="ALL">All Audit Statuses</option>
              <option value="WARNING">Warnings Only</option>
              <option value="ERROR">Errors Only</option>
              <option value="OK">OK Only</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto max-h-80 overflow-y-auto scrollbar-thin">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--theme-border)] bg-[var(--theme-card)] text-[10px] text-[var(--theme-text-secondary)] uppercase">
                <th className="py-2 px-3">Flight Number</th>
                <th className="py-2 px-3">Airport</th>
                <th className="py-2 px-3">Assigned Terminal</th>
                <th className="py-2 px-3">Gate / Stand</th>
                <th className="py-2 px-3">Direction</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3">Audit Findings & Issues</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--theme-border)] font-mono">
              {filteredAuditRecords.slice(0, 100).map((r, idx) => (
                <tr
                  key={idx}
                  className={`hover:bg-[var(--theme-card-secondary)]/40 transition-colors ${
                    r.status === 'ERROR'
                      ? 'bg-rose-500/10'
                      : r.status === 'WARNING'
                      ? 'bg-amber-500/10'
                      : ''
                  }`}
                >
                  <td className="py-2 px-3 font-bold text-[var(--theme-text)]">{r.flightNum}</td>
                  <td className="py-2 px-3">
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${r.airport === 'DWC' ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40' : 'bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)]'}`}>
                      {r.airport}
                    </span>
                  </td>
                  <td className="py-2 px-3">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        r.terminal === 'Missing'
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                          : r.terminal === 'DWC'
                          ? 'bg-purple-500/20 text-purple-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {r.terminal === 'Missing' ? 'Missing' : r.terminal === 'DWC' ? 'DWC' : `T${r.terminal}`}
                    </span>
                  </td>
                  <td className="py-2 px-3 text-[var(--theme-text-secondary)]">{r.gateOrStand}</td>
                  <td className="py-2 px-3 text-[var(--theme-text-secondary)] text-[11px]">{r.direction}</td>
                  <td className="py-2 px-3">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        r.status === 'OK'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          : r.status === 'WARNING'
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      }`}
                    >
                      {r.status}
                    </span>
                  </td>
                  <td className="py-2 px-3 text-[11px] text-[var(--theme-text-secondary)] font-sans">
                    {r.issues.length > 0 ? (
                      <span className={r.status === 'ERROR' ? 'text-rose-300 font-bold' : 'text-amber-300'}>
                        {r.issues.join(' | ')}
                      </span>
                    ) : (
                      <span className="text-[var(--theme-text-secondary)]">✓ Valid record</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
