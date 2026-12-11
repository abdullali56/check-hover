/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { useDXBTheme } from '../../utils/themeSystem';
import {
  CellRange,
  CellValidationRule,
  ConditionalFormatRule,
  SheetChartSpec,
  SheetModel,
} from '../../types/spreadsheet';
import {
  colIndexToLabel,
  FORMULA_COMPATIBILITY_REPORT,
  SpreadsheetFormulaEngine,
  cellKey,
} from '../../services/spreadsheetFormulaEngine';
import { normalizeRange } from '../../services/spreadsheetWorkbookService';
import { CloudFileConnectorRegistry } from '../../services/cloudFileConnectorService';
import { X, AlertTriangle, CheckCircle2, HelpCircle, CloudOff, BarChart3 } from 'lucide-react';

export const CompatibilityReportModal: React.FC<{
  onClose: () => void;
}> = ({ onClose }) => {
  useDXBTheme();
  const connectors = CloudFileConnectorRegistry.listConnectors();

  return (
    <div
      data-modal-dialog="true"
      className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-[var(--theme-overlay)] backdrop-blur-sm"
    >
      <div className="w-full max-w-2xl max-h-[85vh] bg-[var(--theme-modal)] border-2 border-[var(--theme-border)] rounded-2xl shadow-2xl flex flex-col overflow-hidden text-[var(--theme-text)]">
        <div className="px-4 py-3 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-mono font-bold">
            <HelpCircle className="w-4 h-4 text-sky-500" />
            <span>Formula & Cloud Connector Compatibility Report</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs font-mono">
          <div>
            <h4 className="font-bold text-emerald-500 mb-2">
              Formula Engine: fast-formula-parser (v1.0.19, MIT) + Custom Extensions
            </h4>
            <div className="border border-[var(--theme-border)] rounded-xl overflow-hidden">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead className="bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)]">
                  <tr>
                    <th className="px-2.5 py-1.5">Function</th>
                    <th className="px-2.5 py-1.5">Category</th>
                    <th className="px-2.5 py-1.5">Status</th>
                    <th className="px-2.5 py-1.5">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {FORMULA_COMPATIBILITY_REPORT.map((item) => (
                    <tr key={item.name} className="border-b border-[var(--theme-border)] last:border-b-0">
                      <td className="px-2.5 py-1.5 font-bold">{item.name}</td>
                      <td className="px-2.5 py-1.5 text-[var(--theme-text-secondary)]">{item.category}</td>
                      <td className="px-2.5 py-1.5">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            item.status === 'SUPPORTED'
                              ? 'bg-emerald-500/15 text-emerald-500'
                              : item.status === 'PARTIALLY_SUPPORTED'
                              ? 'bg-amber-500/15 text-amber-500'
                              : 'bg-rose-500/15 text-rose-500'
                          }`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="px-2.5 py-1.5 text-[var(--theme-text-secondary)] font-sans">
                        {item.notes}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <h4 className="font-bold text-amber-500 mb-2 flex items-center gap-1.5">
              <CloudOff className="w-4 h-4" />
              <span>Cloud File Connectors (Connector-Ready Layer — Not Yet Configured)</span>
            </h4>
            <p className="text-[11px] font-sans text-[var(--theme-text-secondary)] mb-2">
              Current verified workflow: Export <strong>.xlsx</strong> or <strong>.csv</strong> to open manually in
              Microsoft Excel or Google Sheets, or import downloaded <strong>.xlsx</strong>/<strong>.csv</strong> files here.
            </p>
            <div className="space-y-2">
              {connectors.map((c) => (
                <div
                  key={c.provider}
                  className="p-2.5 rounded-xl bg-[var(--theme-card)] border border-[var(--theme-border)]"
                >
                  <div className="flex items-center justify-between font-bold">
                    <span>{c.label}</span>
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 text-[10px]">
                      NOT CONFIGURED
                    </span>
                  </div>
                  <div className="text-[11px] font-sans text-[var(--theme-text-secondary)] mt-1">
                    {c.manualHandoffWorkflow}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const SortRangeModal: React.FC<{
  range: CellRange;
  onApply: (specs: { col: number; asc: boolean }[]) => void;
  onClose: () => void;
}> = ({ range, onApply, onClose }) => {
  useDXBTheme();
  const n = normalizeRange(range);
  const cols: number[] = [];
  for (let c = n.sCol; c <= n.eCol; c++) cols.push(c);

  const [specs, setSpecs] = useState<{ col: number; asc: boolean }[]>([
    { col: cols[0] ?? 0, asc: true },
  ]);

  return (
    <div
      data-modal-dialog="true"
      className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-[var(--theme-overlay)] backdrop-blur-sm"
    >
      <div className="w-full max-w-md bg-[var(--theme-modal)] border-2 border-[var(--theme-border)] rounded-2xl shadow-2xl overflow-hidden text-[var(--theme-text)]">
        <div className="px-4 py-3 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] flex items-center justify-between text-xs font-mono font-bold">
          <span>
            Sort Range ({cellKey(n.sCol, n.sRow)}:{cellKey(n.eCol, n.eRow)})
          </span>
          <button type="button" onClick={onClose} className="p-1 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-2.5 text-xs font-mono">
          {specs.map((sp, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <span className="w-16 text-[11px] text-[var(--theme-text-secondary)]">
                {idx === 0 ? 'Sort by' : 'Then by'}
              </span>
              <select
                value={sp.col}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setSpecs((prev) => prev.map((x, i) => (i === idx ? { ...x, col: v } : x)));
                }}
                className="flex-1 px-2 py-1.5 rounded-lg bg-[var(--theme-input)] border border-[var(--theme-border)] text-[var(--theme-text)]"
              >
                {cols.map((c) => (
                  <option key={c} value={c}>
                    Column {colIndexToLabel(c)}
                  </option>
                ))}
              </select>
              <select
                value={sp.asc ? 'asc' : 'desc'}
                onChange={(e) => {
                  const asc = e.target.value === 'asc';
                  setSpecs((prev) => prev.map((x, i) => (i === idx ? { ...x, asc } : x)));
                }}
                className="px-2 py-1.5 rounded-lg bg-[var(--theme-input)] border border-[var(--theme-border)] text-[var(--theme-text)]"
              >
                <option value="asc">A → Z / Low → High</option>
                <option value="desc">Z → A / High → Low</option>
              </select>
            </div>
          ))}
          {cols.length > 1 && specs.length < 3 && (
            <button
              type="button"
              onClick={() => setSpecs((prev) => [...prev, { col: cols[1] ?? cols[0], asc: true }])}
              className="text-[11px] text-sky-500 font-bold cursor-pointer"
            >
              + Add secondary sort column
            </button>
          )}
        </div>

        <div className="px-4 py-3 bg-[var(--theme-toolbar)] border-t border-[var(--theme-border)] flex justify-end gap-2 text-xs font-mono">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onApply(specs);
              onClose();
            }}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-[var(--theme-on-accent)] font-bold cursor-pointer"
          >
            Sort Range
          </button>
        </div>
      </div>
    </div>
  );
};

export const ConditionalFormatModal: React.FC<{
  range: CellRange;
  existingRules: ConditionalFormatRule[];
  onAddRule: (rule: ConditionalFormatRule) => void;
  onClearRules: () => void;
  onClose: () => void;
}> = ({ range, existingRules, onAddRule, onClearRules, onClose }) => {
  useDXBTheme();
  const n = normalizeRange(range);
  const [type, setType] = useState<ConditionalFormatRule['type']>('gt');
  const [value, setValue] = useState<string>('0');
  const [preset, setPreset] = useState<'emerald' | 'amber' | 'rose'>('rose');

  const presetColors = {
    emerald: { fill: '#D1FAE5', text: '#065F46' },
    amber: { fill: '#FEF3C7', text: '#92400E' },
    rose: { fill: '#FFE4E6', text: '#9F1239' },
  };

  return (
    <div
      data-modal-dialog="true"
      className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-[var(--theme-overlay)] backdrop-blur-sm"
    >
      <div className="w-full max-w-md bg-[var(--theme-modal)] border-2 border-[var(--theme-border)] rounded-2xl shadow-2xl overflow-hidden text-[var(--theme-text)]">
        <div className="px-4 py-3 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] flex items-center justify-between text-xs font-mono font-bold">
          <span>
            Conditional Formatting ({cellKey(n.sCol, n.sRow)}:{cellKey(n.eCol, n.eRow)})
          </span>
          <button type="button" onClick={onClose} className="p-1 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs font-mono">
          <div>
            <label className="block text-[11px] text-[var(--theme-text-secondary)] mb-1">Rule Type</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as ConditionalFormatRule['type'])}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--theme-input)] border border-[var(--theme-border)] text-[var(--theme-text)]"
            >
              <option value="gt">Greater than (&gt;)</option>
              <option value="lt">Less than (&lt;)</option>
              <option value="eq">Equals (=)</option>
              <option value="contains">Text contains</option>
              <option value="duplicates">Duplicate values</option>
            </select>
          </div>

          {type !== 'duplicates' && (
            <div>
              <label className="block text-[11px] text-[var(--theme-text-secondary)] mb-1">Value</label>
              <input
                type="text"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--theme-input)] border border-[var(--theme-border)] text-[var(--theme-text)]"
              />
            </div>
          )}

          <div>
            <label className="block text-[11px] text-[var(--theme-text-secondary)] mb-1">Highlight Style</label>
            <div className="flex gap-2">
              {(['rose', 'amber', 'emerald'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPreset(p)}
                  className={`px-3 py-1 rounded-lg border capitalize cursor-pointer ${
                    preset === p ? 'border-amber-500 font-bold' : 'border-[var(--theme-border)]'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          {existingRules.length > 0 && (
            <div className="pt-2 border-t border-[var(--theme-border)] flex items-center justify-between text-[11px]">
              <span className="text-[var(--theme-text-secondary)]">
                Active rules on sheet: {existingRules.length}
              </span>
              <button
                type="button"
                onClick={onClearRules}
                className="text-rose-500 font-bold cursor-pointer"
              >
                Clear All Rules
              </button>
            </div>
          )}
        </div>

        <div className="px-4 py-3 bg-[var(--theme-toolbar)] border-t border-[var(--theme-border)] flex justify-end gap-2 text-xs font-mono">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              onAddRule({
                id: `cf-${Date.now()}`,
                range: n,
                type,
                value,
                fillColor: presetColors[preset].fill,
                textColor: presetColors[preset].text,
                bold: true,
              });
              onClose();
            }}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-[var(--theme-on-accent)] font-bold cursor-pointer"
          >
            Add Rule
          </button>
        </div>
      </div>
    </div>
  );
};

export const DataValidationModal: React.FC<{
  range: CellRange;
  existingRule?: CellValidationRule;
  onSave: (rule?: CellValidationRule) => void;
  onClose: () => void;
}> = ({ range, existingRule, onSave, onClose }) => {
  useDXBTheme();
  const n = normalizeRange(range);
  const [type, setType] = useState<CellValidationRule['type']>(existingRule?.type || 'list');
  const [listItems, setListItems] = useState<string>(existingRule?.items?.join(', ') || 'ON TIME, DELAYED, BOARDING');
  const [minVal, setMinVal] = useState<string>(String(existingRule?.min ?? 0));
  const [maxVal, setMaxVal] = useState<string>(String(existingRule?.max ?? 1000));

  return (
    <div
      data-modal-dialog="true"
      className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-[var(--theme-overlay)] backdrop-blur-sm"
    >
      <div className="w-full max-w-md bg-[var(--theme-modal)] border-2 border-[var(--theme-border)] rounded-2xl shadow-2xl overflow-hidden text-[var(--theme-text)]">
        <div className="px-4 py-3 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] flex items-center justify-between text-xs font-mono font-bold">
          <span>
            Data Validation ({cellKey(n.sCol, n.sRow)}:{cellKey(n.eCol, n.eRow)})
          </span>
          <button type="button" onClick={onClose} className="p-1 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs font-mono">
          <div>
            <label className="block text-[11px] text-[var(--theme-text-secondary)] mb-1">Criteria</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as CellValidationRule['type'])}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--theme-input)] border border-[var(--theme-border)] text-[var(--theme-text)]"
            >
              <option value="list">Dropdown List (Comma-separated)</option>
              <option value="number_range">Number Range (Min – Max)</option>
              <option value="text_length">Text Length (Min – Max)</option>
            </select>
          </div>

          {type === 'list' ? (
            <div>
              <label className="block text-[11px] text-[var(--theme-text-secondary)] mb-1">
                Allowed Values (comma-separated)
              </label>
              <input
                type="text"
                value={listItems}
                onChange={(e) => setListItems(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--theme-input)] border border-[var(--theme-border)] text-[var(--theme-text)]"
              />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-[var(--theme-text-secondary)] mb-1">Min</label>
                <input
                  type="number"
                  value={minVal}
                  onChange={(e) => setMinVal(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--theme-input)] border border-[var(--theme-border)] text-[var(--theme-text)]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--theme-text-secondary)] mb-1">Max</label>
                <input
                  type="number"
                  value={maxVal}
                  onChange={(e) => setMaxVal(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--theme-input)] border border-[var(--theme-border)] text-[var(--theme-text)]"
                />
              </div>
            </div>
          )}
        </div>

        <div className="px-4 py-3 bg-[var(--theme-toolbar)] border-t border-[var(--theme-border)] flex justify-between gap-2 text-xs font-mono">
          <button
            type="button"
            onClick={() => {
              onSave(undefined);
              onClose();
            }}
            className="px-3 py-1.5 rounded-lg text-rose-500 border border-rose-500/40 cursor-pointer"
          >
            Remove Rule
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                if (type === 'list') {
                  const items = listItems
                    .split(',')
                    .map((x) => x.trim())
                    .filter(Boolean);
                  onSave({ type: 'list', items, allowBlank: true });
                } else {
                  onSave({
                    type,
                    min: Number(minVal),
                    max: Number(maxVal),
                    allowBlank: true,
                  });
                }
                onClose();
              }}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-[var(--theme-on-accent)] font-bold cursor-pointer"
            >
              Save Validation
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const ChartViewerModal: React.FC<{
  sheet: SheetModel;
  range: CellRange;
  engine: SpreadsheetFormulaEngine;
  onClose: () => void;
}> = ({ sheet, range, engine, onClose }) => {
  useDXBTheme();
  const n = normalizeRange(range);
  const [chartType, setChartType] = useState<SheetChartSpec['type']>('bar');

  // Extract label + numeric value series from selection (col 0 = label if 2+ cols, else row idx)
  const points: { label: string; value: number }[] = [];
  const labelCol = n.sCol;
  const valueCol = n.eCol > n.sCol ? n.eCol : n.sCol;

  for (let r = n.sRow; r <= n.eRow; r++) {
    const valRes = engine.evaluateCell(sheet.id, cellKey(valueCol, r));
    if (typeof valRes.value === 'number' && Number.isFinite(valRes.value)) {
      const labelRes =
        valueCol !== labelCol
          ? engine.evaluateCell(sheet.id, cellKey(labelCol, r)).display
          : `Row ${r + 1}`;
      points.push({ label: labelRes || `R${r + 1}`, value: valRes.value });
    }
  }

  const maxVal = Math.max(1, ...points.map((p) => Math.abs(p.value)));

  return (
    <div
      data-modal-dialog="true"
      className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-[var(--theme-overlay)] backdrop-blur-sm"
    >
      <div className="w-full max-w-xl bg-[var(--theme-modal)] border-2 border-[var(--theme-border)] rounded-2xl shadow-2xl overflow-hidden text-[var(--theme-text)]">
        <div className="px-4 py-3 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] flex items-center justify-between text-xs font-mono font-bold">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-emerald-500" />
            <span>
              Chart Preview ({cellKey(n.sCol, n.sRow)}:{cellKey(n.eCol, n.eRow)})
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setChartType('bar')}
              className={`px-2 py-0.5 rounded border cursor-pointer ${
                chartType === 'bar' ? 'bg-emerald-500/20 border-emerald-500 text-emerald-500' : 'border-[var(--theme-border)]'
              }`}
            >
              Bar
            </button>
            <button
              type="button"
              onClick={() => setChartType('line')}
              className={`px-2 py-0.5 rounded border cursor-pointer ${
                chartType === 'line' ? 'bg-sky-500/20 border-sky-500 text-sky-500' : 'border-[var(--theme-border)]'
              }`}
            >
              Line
            </button>
            <button type="button" onClick={onClose} className="p-1 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4">
          {points.length === 0 ? (
            <div className="py-10 text-center text-xs font-mono text-[var(--theme-text-secondary)]">
              Select a range containing numeric values in the rightmost column (e.g. A2:C4) to render a chart.
            </div>
          ) : (
            <div className="space-y-2">
              <svg viewBox="0 0 520 220" className="w-full h-56 bg-[var(--theme-card)] rounded-xl border border-[var(--theme-border)] p-2">
                {chartType === 'bar' ? (
                  points.map((pt, idx) => {
                    const barW = Math.max(12, Math.floor(460 / points.length) - 8);
                    const x = 35 + idx * (barW + 8);
                    const h = Math.max(4, Math.round((Math.abs(pt.value) / maxVal) * 150));
                    const y = 175 - h;
                    return (
                      <g key={idx}>
                        <rect x={x} y={y} width={barW} height={h} rx={4} className="fill-emerald-500/80" />
                        <text x={x + barW / 2} y={y - 4} textAnchor="middle" className="fill-current text-[10px] font-mono">
                          {pt.value}
                        </text>
                        <text x={x + barW / 2} y={195} textAnchor="middle" className="fill-current text-[9px] font-mono">
                          {pt.label.slice(0, 8)}
                        </text>
                      </g>
                    );
                  })
                ) : (
                  <>
                    <polyline
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.5}
                      className="text-sky-500"
                      points={points
                        .map((pt, idx) => {
                          const x =
                            points.length === 1
                              ? 260
                              : 45 + (idx / Math.max(1, points.length - 1)) * 430;
                          const y = 175 - (Math.abs(pt.value) / maxVal) * 150;
                          return `${x},${y}`;
                        })
                        .join(' ')}
                    />
                    {points.map((pt, idx) => {
                      const x =
                        points.length === 1
                          ? 260
                          : 45 + (idx / Math.max(1, points.length - 1)) * 430;
                      const y = 175 - (Math.abs(pt.value) / maxVal) * 150;
                      return (
                        <g key={idx}>
                          <circle cx={x} cy={y} r={4} className="fill-amber-500" />
                          <text x={x} y={y - 8} textAnchor="middle" className="fill-current text-[10px] font-mono">
                            {pt.value}
                          </text>
                          <text x={x} y={195} textAnchor="middle" className="fill-current text-[9px] font-mono">
                            {pt.label.slice(0, 8)}
                          </text>
                        </g>
                      );
                    })}
                  </>
                )}
              </svg>
              <div className="text-[11px] font-mono text-[var(--theme-text-secondary)] flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                <span>Rendered {points.length} numeric point(s) directly from evaluated cells.</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const CompatibilityWarningsModal: React.FC<{
  warnings: string[];
  onClose: () => void;
}> = ({ warnings, onClose }) => {
  useDXBTheme();
  return (
    <div
      data-modal-dialog="true"
      className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-[var(--theme-overlay)] backdrop-blur-sm"
    >
      <div className="w-full max-w-lg bg-[var(--theme-modal)] border-2 border-amber-500/60 rounded-2xl shadow-2xl overflow-hidden text-[var(--theme-text)]">
        <div className="px-4 py-3 bg-[var(--theme-toolbar)] border-b border-[var(--theme-border)] flex items-center justify-between text-xs font-mono font-bold text-amber-500">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" />
            <span>Unsupported Workbook Feature Warning</span>
          </div>
          <button type="button" onClick={onClose} className="p-1 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 space-y-2 text-xs font-sans">
          {warnings.map((w, i) => (
            <div key={i} className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30">
              {w}
            </div>
          ))}
        </div>
        <div className="px-4 py-3 bg-[var(--theme-toolbar)] border-t border-[var(--theme-border)] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg bg-amber-500 text-[var(--theme-on-warning)] text-xs font-mono font-bold cursor-pointer"
          >
            Acknowledge
          </button>
        </div>
      </div>
    </div>
  );
};
