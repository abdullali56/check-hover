/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { ShieldCheck, Activity, Cpu, CheckCircle2, AlertTriangle, Layers, RefreshCw } from 'lucide-react';

interface PluginDefinition {
  id: string;
  name: string;
  version: string;
  category: 'Core' | 'Operations' | 'Analytics' | 'Diagnostics' | 'Security';
  status: 'ACTIVE' | 'STANDBY' | 'DEGRADED';
  health: number; // percentage
  dependencies: string[];
  description: string;
}

const INITIAL_PLUGINS: PluginDefinition[] = [
  {
    id: 'dxb-core-engine',
    name: 'DXB OPS Core Control Engine',
    version: '4.2.0',
    category: 'Core',
    status: 'ACTIVE',
    health: 100,
    dependencies: ['zustand', 'react', 'react-dom'],
    description: 'Centralized state orchestration and shift synchronization backbone.'
  },
  {
    id: 'aodb-live-stream',
    name: 'AODB Real-Time Flight Streamer',
    version: '3.8.1',
    category: 'Operations',
    status: 'ACTIVE',
    health: 99,
    dependencies: ['@tanstack/react-query', 'socket.io-client'],
    description: 'Handles live arrivals, departures, stand allocations, and gate changes.'
  },
  {
    id: 'paging-placard-studio',
    name: 'Paging Placard Studio & Printer',
    version: '3.5.0',
    category: 'Operations',
    status: 'ACTIVE',
    health: 100,
    dependencies: ['pdf-lib', 'react-rnd'],
    description: 'Generates passenger and destination boarding placards with AOCC print layout.'
  },
  {
    id: 'ecc-universal-engine',
    name: 'ECC Universal Operations & Incident Center',
    version: '2.9.4',
    category: 'Operations',
    status: 'ACTIVE',
    health: 100,
    dependencies: ['ecc-universal', '@tanstack/react-table'],
    description: 'Emergency Control Centre incident tracking and multi-agency coordination.'
  },
  {
    id: 'theme-enforcement-mesh',
    name: 'DXB Enterprise Theme Enforcement Mesh',
    version: '2.0.0',
    category: 'Security',
    status: 'ACTIVE',
    health: 100,
    dependencies: ['tailwind', 'css-variables'],
    description: 'Guarantees zero dark mode violations in light theme across all portals.'
  },
  {
    id: 'developer-terminal-studio',
    name: 'DXB Terminal & Coding Studio',
    version: '1.8.2',
    category: 'Diagnostics',
    status: 'ACTIVE',
    health: 100,
    dependencies: ['xterm', '@monaco-editor/react'],
    description: 'Live interactive developer terminal and JSON state inspector.'
  },
  {
    id: 'performance-telemetry',
    name: 'React Scan Performance Telemetry',
    version: '1.2.0',
    category: 'Diagnostics',
    status: 'ACTIVE',
    health: 98,
    dependencies: ['react-scan'],
    description: 'Monitors render counts, memory leaks, and DOM update speeds.'
  }
];

export const PluginManagerCenter: React.FC = () => {
  const [plugins, setPlugins] = useState<PluginDefinition[]>(INITIAL_PLUGINS);
  const [filter, setFilter] = useState<string>('ALL');

  const togglePluginStatus = (id: string) => {
    setPlugins((prev) =>
      prev.map((p) => {
        if (p.id === id) {
          const nextStatus = p.status === 'ACTIVE' ? 'STANDBY' : 'ACTIVE';
          return { ...p, status: nextStatus };
        }
        return p;
      })
    );
  };

  const filteredPlugins = filter === 'ALL' ? plugins : plugins.filter((p) => p.category === filter);

  return (
    <div className="flex flex-col h-full bg-[var(--theme-surface)] text-[var(--theme-text)] p-4 sm:p-6 overflow-y-auto space-y-6 select-none">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-[var(--theme-card)] border border-[var(--theme-border)] shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-500 flex items-center justify-center shrink-0">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold font-sans flex items-center gap-2">
              <span>DXB OPS Enterprise Plugin Manager</span>
              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-xs font-mono">
                {plugins.filter(p => p.status === 'ACTIVE').length} / {plugins.length} Active
              </span>
            </h2>
            <p className="text-xs text-[var(--theme-text-secondary)] font-mono">
              Manage installed core modules, operational pipelines, diagnostics tools, and telemetry engines.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {['ALL', 'Core', 'Operations', 'Diagnostics', 'Security'].map((cat) => (
            <button
              key={cat}
              onClick={() => setFilter(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold transition-colors cursor-pointer ${
                filter === cat
                  ? 'bg-amber-500 text-[var(--theme-on-warning)] shadow-sm'
                  : 'bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] border border-[var(--theme-border)]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Plugins Table / Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredPlugins.map((plugin) => (
          <div
            key={plugin.id}
            className="flex flex-col justify-between p-4 rounded-xl bg-[var(--theme-card)] border border-[var(--theme-border)] shadow-sm hover:border-amber-500/50 transition-all gap-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm font-sans">{plugin.name}</span>
                  <span className="px-1.5 py-0.5 rounded bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] font-mono text-[10px] border border-[var(--theme-border)]">
                    v{plugin.version}
                  </span>
                </div>
                <p className="text-xs text-[var(--theme-text-secondary)] mt-1 font-sans">
                  {plugin.description}
                </p>
              </div>

              <button
                onClick={() => togglePluginStatus(plugin.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold transition-colors cursor-pointer shrink-0 ${
                  plugin.status === 'ACTIVE'
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 hover:bg-emerald-500/30'
                    : 'bg-amber-500/20 text-amber-400 border border-amber-500/40 hover:bg-amber-500/30'
                }`}
              >
                {plugin.status}
              </button>
            </div>

            <div className="flex flex-col gap-2 pt-3 border-t border-[var(--theme-border)]">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-[var(--theme-text-secondary)]">Health & Stability:</span>
                <span className="font-bold text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> {plugin.health}%
                </span>
              </div>

              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-[var(--theme-text-secondary)]">Category:</span>
                <span className="text-amber-400 font-semibold">{plugin.category}</span>
              </div>

              <div className="flex items-center gap-1 flex-wrap pt-1">
                <span className="text-[10px] font-mono text-[var(--theme-text-secondary)] mr-1">Dependencies:</span>
                {plugin.dependencies.map((dep) => (
                  <span
                    key={dep}
                    className="px-1.5 py-0.5 rounded bg-[var(--theme-card-secondary)] text-[var(--theme-text-secondary)] font-mono text-[10px] border border-[var(--theme-border)]"
                  >
                    {dep}
                  </span>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
